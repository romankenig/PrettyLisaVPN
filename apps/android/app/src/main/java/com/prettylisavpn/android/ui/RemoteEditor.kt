package com.prettylisavpn.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.prettylisavpn.android.R
import com.prettylisavpn.android.data.*
import com.prettylisavpn.android.vpn.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
internal fun SyncPreferences(model: ScreenModel) {
    val sessions = model.remote ?: return
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(model, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            val traffic = DeviceTrafficSelection.get(context)
            val methods = DeviceMethodSelection.get(context)
            val available = connectionMethods.map { it.id }
            while (true) {
                try {
                    val owner = sessions.profile?.id
                    val local = traffic.current()
                    val report = local.report(methods.current())
                    val result = sessions.remote("devices/preferences/sync", mapOf("available" to available, "rules" to report))
                    if (result.get("pending").asBoolean && model.vpn?.status?.value?.phase == VpnPhase.DISCONNECTED) {
                        val rules = result.rules()
                        val next = rules.resolve(local, sessions.catalog())
                        check(owner != null && sessions.profile?.id == owner && available.containsAll(rules.methods))
                        if (traffic.current() == local && methods.current().orEmpty() == report.methods &&
                            model.vpn?.status?.value?.phase == VpnPhase.DISCONNECTED) {
                            traffic.save(next)
                            methods.replace(rules.methods)
                        }
                    }
                } catch (cancel: CancellationException) { throw cancel }
                catch (_: Exception) { /* Offline / older backend: keep the current local rules. */ }
                delay(15000)
            }
        }
    }
}

@Composable
internal fun RemoteEditor(model: ScreenModel, device: Device, back: () -> Unit) {
    val sessions = model.remote ?: return
    val tr = strings()
    val scope = rememberCoroutineScope()
    val path = "devices/" + device.id + "/preferences"
    var edit by remember { mutableStateOf<RemoteRules?>(null) }
    var revision by remember { mutableIntStateOf(0) }
    var methods by remember { mutableStateOf(emptyList<String>()) }
    var catalog by remember { mutableStateOf(emptyList<TrafficService>()) }
    var status by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }
    BackHandler { back() }
    LaunchedEffect(refresh) {
        busy = true
        status = 0
        edit = null
        try {
            val result = sessions.remote(path)
            revision = result.get("revision").asInt
            if (revision == 0) status = R.string.remote_none
            else {
                catalog = sessions.catalog()
                methods = result.getAsJsonArray("available").map { it.asString }
                edit = result.rules()
                status = if (result.get("pending").asBoolean) R.string.remote_wait else R.string.remote_applied
            }
        } catch (_: Exception) { status = R.string.traffic_save_failed }
        finally { busy = false }
    }
    PhoneScreen("remote-editor") {
        ScreenHeading(device.name, back)
        if (status != 0) Text(tr(status))
        BrandActionButton(tr(R.string.ui_refresh), { refresh++ }, enabled = !busy)
        edit?.let { rules ->
            fun save() {
                busy = true
                scope.launch {
                    try {
                        rules.resolve(TrafficSelection(), catalog)
                        sessions.remote(path, mapOf("revision" to revision, "rules" to rules))
                        refresh++
                    } catch (_: Exception) { status = R.string.traffic_save_failed }
                    finally { busy = false }
                }
            }
            Text(tr(R.string.remote_info))
            BrandCard {
                listOf("all" to R.string.traffic_all_short, "include" to R.string.traffic_include_short,
                    "exclude" to R.string.traffic_exclude_short).forEach { (mode, label) ->
                    FilterChip(rules.mode == mode, { edit = rules.copy(mode = mode) }, { Text(tr(label)) }, enabled = !busy)
                }
                Text(tr(when (rules.mode) {
                    "include" -> R.string.remote_include
                    "exclude" -> R.string.remote_exclude
                    else -> R.string.remote_all
                }))
                if (rules.mode != "all") {
                    val selected = if (rules.mode == "include") rules.include else rules.exclude
                    val names = catalog.filter { it.id in selected }.joinToString(", ") { it.name }
                    Text(tr(R.string.remote_selected) + " (" + selected.size + ") · " + names.ifEmpty { "—" })
                }
            }
            BrandActionButton(tr(R.string.traffic_save), ::save, enabled = !busy)
            if (rules.mode != "all") {
                BrandCard {
                    Text(tr(R.string.traffic_services))
                    val selected = if (rules.mode == "include") rules.include else rules.exclude
                    catalog.forEach { service ->
                        FilterChip(service.id in selected, {
                            val next = if (service.id in selected) selected - service.id else selected + service.id
                            edit = if (rules.mode == "include") rules.copy(include = next) else rules.copy(exclude = next)
                        }, { Text(service.name) }, enabled = !busy && (service.id in selected || selected.size < 64))
                    }
                }
            }
            BrandCard {
                FilterChip(rules.automatic, { edit = rules.copy(automatic = !rules.automatic) },
                    { Text(tr(R.string.automatic_route)) }, enabled = !busy)
                Text(tr(R.string.remote_direct))
                Text(tr(R.string.connection_methods))
                val selected = rules.methods.ifEmpty { methods }
                methods.forEach { id ->
                    val index = selected.indexOf(id)
                    FilterChip(index >= 0, {
                        val next = if (index >= 0) selected - id else selected + id
                        if (next.isNotEmpty()) edit = rules.copy(methods = next)
                    }, { Text((if (index >= 0) (index + 1).toString() + " · " else "") +
                        (connectionMethods.find { it.id == id }?.label ?: if (id == "https_proxy") "HTTPS proxy" else id)) }, enabled = !busy && (index < 0 || selected.size > 1))
                }
            }
            BrandActionButton(tr(R.string.traffic_save), ::save, enabled = !busy)
        }
    }
}
