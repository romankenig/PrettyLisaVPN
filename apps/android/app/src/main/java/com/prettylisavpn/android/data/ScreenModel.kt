package com.prettylisavpn.android.data

import com.prettylisavpn.android.BuildConfig

import androidx.lifecycle.ViewModel
import com.prettylisavpn.android.auth.AuthFailure
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class LoadPhase { IDLE, LOADING, READY, ERROR }
data class Load(val phase: LoadPhase = LoadPhase.IDLE, val error: String? = null)
data class ScreenState(val data: Snapshot, val loads: Map<Area, Load> = emptyMap(), val busy: Boolean = false, val error: String? = null, val resendAtMillis: Long = 0L)

/** Activity ViewModel owns operations, so rotation never repeats a mutation. Process death resets fixtures. */
class ScreenModel(private val source: ScreenSource) : ViewModel() {
    internal val remote = (source as? LiveSessionSource)?.sessions
    val enabled = source.enabled
    val fixture = source.fixture
    val vpn = source.vpn
    val supportTransfer = source.supportTransfer
    val messageVisit = MessageVisit()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val mutable = MutableStateFlow(ScreenState(source.initial))
    val state = mutable.asStateFlow()
    private var epoch = 0
    var emailDraft = ""
    var afterLoginSubscription = false
    private val billingReturn = MutableStateFlow(false)
    val billingReturnRequested = billingReturn.asStateFlow()
    fun requestBillingReturn() { billingReturn.value = true }
    fun consumeBillingReturn() { billingReturn.value = false; load(Area.BILLING) }
    val resendAtMillis: Long get() = mutable.value.resendAtMillis
    init { if (!fixture) load(Area.SESSION) }
    fun load(area: Area): kotlinx.coroutines.Job? {
        if (!enabled || mutable.value.loads[area]?.phase == LoadPhase.LOADING) return null
        val owner = epoch
        mutable.value = mutable.value.copy(loads = mutable.value.loads + (area to Load(LoadPhase.LOADING)))
        return scope.launch {
            try {
                val data = if (area in setOf(Area.HOME, Area.COUNTRIES)) readWithNetworkGrace {
                    if (owner != epoch) throw CancellationException()
                    source.read(area)
                } else source.read(area)
                if (owner == epoch) {
                    val changed = data.signedIn != mutable.value.data.signedIn
                    if (changed) { epoch++; messageVisit.reset() }
                    mutable.value = mutable.value.copy(data = data, loads = if (changed) mapOf(Area.SESSION to Load(LoadPhase.READY)) else mutable.value.loads + (area to Load(LoadPhase.READY)))
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (owner == epoch) {
                    val data = if (fixture) mutable.value.data else source.initial
                    val ended = !fixture && failure is AuthFailure && failure.code in setOf("reauth_required", "invalid_refresh_token", "invalid_session", "device_revoked", "user_blocked")
                    val changed = data.signedIn != mutable.value.data.signedIn
                    if (changed) { epoch++; messageVisit.reset() }
                    mutable.value = mutable.value.copy(data = data, busy = if (changed) false else mutable.value.busy,
                        error = if (!fixture && !data.signedIn) failure.message else mutable.value.error,
                        loads = (if (changed) mapOf(Area.SESSION to Load(LoadPhase.READY)) else mutable.value.loads) + (area to Load(if (ended) LoadPhase.READY else LoadPhase.ERROR, failure.message)))
                }
            }
        }
    }
    fun messageTarget(id: String, revision: Int) {
        if (!enabled) return
        val owner = epoch
        scope.launch {
            if (owner != epoch) return@launch
            try { source.messageTarget(id, revision, "LINK") }
            catch (e: CancellationException) { throw e } catch (_: Exception) { /* Delivery is best effort. */ }
        }
    }
    fun perform(command: Command, onSuccess: () -> Unit = {}) {
        if (!enabled || mutable.value.busy) return
        val owner = epoch
        mutable.value = mutable.value.copy(busy = true, error = null)
        scope.launch {
            try {
                val data = source.execute(command)
                if (owner == epoch) {
                    val changed = data.signedIn != mutable.value.data.signedIn
                    if (changed) { epoch++; messageVisit.reset() }
                    val completedArea = when (command) {
                        is Command.Support, Command.SupportStatus, Command.NewSupport -> Area.SUPPORT
                        is Command.Payment, Command.ConfirmPayment -> Area.BILLING
                        is Command.Revoke, is Command.ReplaceDevice -> Area.DEVICES
                        is Command.Acknowledge -> Area.MESSAGES
                        else -> null
                    }
                    val loads = if (changed) mapOf(Area.SESSION to Load(LoadPhase.READY)) else mutable.value.loads
                    mutable.value = mutable.value.copy(data = data, loads = if (completedArea == null) loads else loads + (completedArea to Load(LoadPhase.READY)), busy = false, error = null,
                        resendAtMillis = if (command is Command.RequestOtp) android.os.SystemClock.elapsedRealtime() + 60_000 else mutable.value.resendAtMillis)
                    onSuccess()
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (owner == epoch) {
                    mutable.value = mutable.value.copy(data = if (fixture) mutable.value.data else source.initial, busy = false, error = failure.message ?: "Service unavailable.")
                    if (source.recoveryRequired) mutable.value = mutable.value.copy(loads = mutable.value.loads + (Area.SESSION to Load(LoadPhase.ERROR, failure.message)))
                }
            }
        }
    }
    fun openBillingPortal(language: String = "en", initialCountry: String? = null, cancel: Boolean = false, purchase: Boolean = false, card: String? = null, open: (String) -> Unit) {
        if (fixture || mutable.value.busy) return
        val owner = epoch
        mutable.value = mutable.value.copy(busy = true, error = null)
        scope.launch {
            try {
                val demo = mutable.value.data.plan.equals("DEMO", ignoreCase = true)
                require(language in setOf("ru", "en", "de", "fr", "es", "zh"))
                val publicEntry = "${BuildConfig.WEBSITE_BASE_URL}/account/#language=$language" + (initialCountry?.takeIf { it.matches(Regex("[A-Z]{2}")) }?.let { "&initial_country=$it" } ?: "")
                val url = if (demo) publicEntry else source.billingPortal(language, initialCountry, card)
                require(if (demo) url == publicEntry else validBillingPortal(url))
                val action = if (cancel && !demo) "&action=cancel" else if (purchase && card == null) "&action=pay" else ""
                if (owner == epoch) open(url + action + "&client=android")
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (owner == epoch) {
                    val data = source.initial
                    val changed = data.signedIn != mutable.value.data.signedIn
                    if (changed) { epoch++; messageVisit.reset() }
                    mutable.value = mutable.value.copy(data = data, busy = false,
                        loads = if (changed) mapOf(Area.SESSION to Load(LoadPhase.READY)) else mutable.value.loads,
                        error = (failure as? AuthFailure)?.code ?: "BILLING_UNAVAILABLE")
                }
            } finally { if (owner == epoch) mutable.value = mutable.value.copy(busy = false) }
        }
    }
    fun clearError() { mutable.value = mutable.value.copy(error = null) }
    fun configure(scenario: Scenario) {
        if (mutable.value.busy) return
        if (scenario == Scenario.FAIL_NEXT) {
            source.configure(scenario)
            clearError()
            return
        }
        epoch++
        source.configure(scenario)
        mutable.value = ScreenState(source.initial)
    }
    override fun onCleared() { scope.cancel() }
}
