package com.prettylisavpn.android.data

/** UI boundary. Credentials stay inside the auth coordinator, never in a Snapshot. */
enum class Area { SESSION, HOME, COUNTRIES, LOCATION, DEVICES, BILLING, MESSAGES, SUPPORT, TRAFFIC }
enum class Scenario { STANDARD, SLOW, FREE, EXPIRED, PLATINUM, EMPTY, DEVICE_LIMIT, STALE, OFFLINE, FAIL_NEXT, PAYMENT_PENDING }
data class Device(val id: String, val name: String, val current: Boolean, val added: String, val lastLogin: String?, val active: Boolean = true, val pending: Boolean = false, val platform: String? = null)
data class Country(val code: String, val name: String, val quality: String, val available: Boolean)
data class LocationOptions(val countries: List<Country>, val autopilotQuality: Int? = null)
data class PaymentRoute(val id: String, val label: String, val currencies: Set<String>, val recurring: Set<String>)
enum class MessageDismissalMode { REQUIRE_LINK, NEXT_VISIT, ONCE, LEGACY }
data class AccountMessage(val id: String, val revision: Int, val title: String, val body: String, val destination: String?, val actionLabel: String? = null, val dismissLabel: String = "understood", val expiresAt: String? = null, val dismissalMode: MessageDismissalMode = MessageDismissalMode.LEGACY, val links: List<MessageLink> = emptyList())
data class MessageLink(val label: String, val url: String)
data class Snapshot(
    val trafficServices: List<com.prettylisavpn.android.vpn.TrafficService> = emptyList(),
    val operationsReady: Boolean = true,
    val billing: BillingOverview? = null,
    val billingRetryAvailable: Boolean = false,
    val billingOperation: OperationReceipt? = null,
    val supportStatus: String? = null,
    val supportFrozen: Boolean = false,
    val supportAwaiting: Boolean = false,
    val refreshWarning: String? = null,
    val activeDeviceCount: Int = 0,
    val deviceLimitReached: Boolean = false,
    val freeTime: com.prettylisavpn.android.auth.FreeTime? = null,
    val signedIn: Boolean = false,
    val email: String = "",
    val plan: String = "Free",
    val paidUntil: String? = null,
    val autoRenew: Boolean = false,
    val paymentMethod: String? = null,
    val selectedCountry: String = "AUTO",
    val simulatedConnection: Boolean = false,
    val devices: List<Device> = emptyList(),
    val countries: List<Country> = emptyList(),
    val autopilotQuality: Int? = null,
    val routes: List<PaymentRoute> = emptyList(),
    val messages: List<AccountMessage> = emptyList(),
    val stale: Boolean = false,
    val paymentPending: Boolean = false,
    val supportReceipt: String? = null,
    val supportDelivered: Boolean = false,
)
sealed interface Command {
    data object TryDemo : Command
    data class RequestOtp(val email: String) : Command
    data class VerifyOtp(val code: String) : Command
    data object Logout : Command
    data object ForgetLocalSession : Command
    data class SelectCountry(val code: String) : Command
    data object ToggleConnection : Command
    data class Revoke(val id: String) : Command
    data class ReplaceDevice(val id: String) : Command
    data class Acknowledge(val id: String, val revision: Int, val target: Boolean = false) : Command
    data class Payment(val id: String, val kind: String, val route: String, val currency: String, val expectedRevision: String? = null) : Command
    data object ConfirmPayment : Command
    data class Support(val id: String, val subject: String, val description: String, val email: String, val attachments: Int, val uris: List<String> = emptyList(), val diagnostics: com.google.gson.JsonObject? = null) : Command
    data object SupportStatus : Command
    data object NewSupport : Command
}
class SourceFailure(message: String) : Exception(message)
data class SupportTransfer(val phase: String = "IDLE", val fraction: Float = 0f)
interface ScreenSource {
    suspend fun messageTarget(id: String, revision: Int, kind: String) {}
    suspend fun billingPortal(language: String = "en", initialCountry: String? = null, card: String? = null): String = error("BILLING_UNAVAILABLE")
    val vpn: com.prettylisavpn.android.vpn.VpnActions? get() = null
    val supportTransfer: kotlinx.coroutines.flow.Flow<SupportTransfer> get() = kotlinx.coroutines.flow.flowOf(SupportTransfer())
    val recoveryRequired: Boolean get() = false
    val fixture: Boolean get() = true
    val enabled: Boolean
    val initial: Snapshot
    suspend fun read(area: Area): Snapshot
    suspend fun execute(command: Command): Snapshot
    fun configure(scenario: Scenario)
}
