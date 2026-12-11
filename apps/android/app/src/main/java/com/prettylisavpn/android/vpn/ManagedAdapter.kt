package com.prettylisavpn.android.vpn

import com.prettylisavpn.android.BuildConfig

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.google.gson.JsonParser
import com.prettylisavpn.android.auth.AuthFailure
import com.prettylisavpn.android.auth.HttpAuthApi
import com.prettylisavpn.android.auth.SessionCoordinator
import com.prettylisavpn.android.network.HttpRoutes
import com.wireguard.crypto.KeyPair
import kotlinx.coroutines.*
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.Proxy
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit

internal val managedMethods = linkedMapOf("amneziawg" to "AMNEZIA", "vless_reality" to "VLESS_REALITY", "vless" to "VLESS_TLS",
    "vmess" to "VMESS_TLS", "shadowsocks2022" to "SHADOWSOCKS_2022",
    "sstp" to "SSTP",
    "softether" to "SOFTETHER",
    "hysteria" to "HYSTERIA1_TLS",
    "hysteria2" to "HYSTERIA2_TLS", "hysteria2_salamander" to "HYSTERIA2_SALAMANDER")

internal class ManagedAdapter(private val context: Context, private val sessions: SessionCoordinator,
    http: HttpAuthApi, override val method: VpnMethod, private val transportLost: (() -> Unit)? = null, private val lost: () -> Unit) : ConnectionAdapter {
    private val api = ManagedApi(http, sessions)
    private val runtime = ManagedRuntime(context) { (transportLost ?: lost)() }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var heartbeat: Job? = null
    private var deadline: Job? = null
    private var lease: ManagedLease? = null
    override val egress get() = lease?.let { VpnEgress(it.id, it.country, it.configuration?.expected_egress_ips?.firstOrNull()) }
    private var acquired = false
    @Volatile private var stage = "IDLE"
        set(value) {
            field = value
            com.prettylisavpn.android.diagnostics.AppDiagnostics.get(context).record(
                com.prettylisavpn.android.diagnostics.DiagnosticKind.VPN_STAGE, method = method.id,
                country = lease?.country?.takeIf { Regex("[A-Z]{2}").matches(it) },
                stage = com.prettylisavpn.android.diagnostics.DiagnosticStage.entries.find { it.name == value }
                    ?: com.prettylisavpn.android.diagnostics.DiagnosticStage.OTHER)
        }
    @Volatile private var failure: String? = null
    @Volatile private var httpStatus: Int? = null
    @Volatile private var verificationAttempts = 0
    val isRunning get() = runtime.isOwned
    fun diagnostic(): Map<String, Any?> = mapOf("stage" to stage, "failure_type" to failure,
        "http_status" to httpStatus, "verification_attempts" to verificationAttempts)

    override suspend fun connect(country: String): ConnectionResult = try {
        failure = null; httpStatus = null; verificationAttempts = 0
        connectChecked(country)
    } catch (error: Exception) {
        // Class and fixed stage only: no exception text, credentials or destinations.
        failure = error.javaClass.simpleName
        throw error
    }
    private suspend fun connectChecked(country: String): ConnectionResult {
        val selection = DeviceTrafficSelection.get(context).current()
        val routing = routingForPlan(sessions.profile?.isDemo == true, selection)
        stage = "PERMISSION"
        if (!VpnPermission.request(context)) return ConnectionResult.Failed
        stage = "RECOVERY"
        closeRemote()
        // The existing request binding remains a fresh public key; its private
        // half is unused by these protocols and never leaves this process.
        val publicKey = KeyPair().publicKey.toBase64()
        acquired = true
        stage = "ADMISSION"
        lease = api.connect(country, publicKey, UUID.randomUUID().toString(), method.id, routing.mode, selection.analytics(routing.mode))
        armDeadline(requireNotNull(lease))
        heartbeat = scope.launch {
            maintainLeaseHeartbeat(renew = {
                val row = api.heartbeat(requireNotNull(lease).id)
                lease = row; armDeadline(row)
                row.status in setOf("PROVISIONING", "READY") && Instant.parse(row.expires_at).isAfter(Instant.now())
            }, lost = lost, heartbeatRequired = lease?.heartbeat_required != false)
        }
        stage = "PROVISIONING"
        val ready = vpnDeadline(15_000) {
            while (true) {
                val row = api.get(requireNotNull(lease).id)
                if (row.status == "READY") return@vpnDeadline row
                check(row.status == "PROVISIONING"); delay(1_000)
            }
            @Suppress("UNREACHABLE_CODE") error("VPN_SETUP_FAILED")
        }
        lease = ready
        armDeadline(ready)
        val config = requireNotNull(ready.configuration)
        val profile = config.engine_profile
        require(ready.method == method.id && profile.get("session").asString == ready.id)
        require(profile.get("country").asString == ready.country && profile.get("method").asString == managedMethods[method.id.removeSuffix("_relay")])
        require(config.expected_egress_ips.isNotEmpty())
        stage = "ENGINE"
        val localProfile = profile.deepCopy()
        localProfile.add("routing", com.google.gson.Gson().toJsonTree(routing))
        runtime.start(localProfile.toString())
        context.startForegroundService(Intent(context, TunnelForegroundService::class.java))
        stage = "NETWORK"
        val network = vpnDeadline(4_000) {
            while (true) { vpnNetwork()?.let { return@vpnDeadline it }; delay(100) }
            @Suppress("UNREACHABLE_CODE") error("VPN_NETWORK_MISSING")
        }
        HttpRoutes.vpn(network)
        val verified = verifyConnection(isUp = runtime::isUp) { verify(network, ready, config) }
        return if (verified && runtime.isUp()) {
            stage = "VERIFIED"; ConnectionResult.Verified
        } else { stage = "VERIFICATION_FAILED"; ConnectionResult.Failed }
    }
    private suspend fun verify(network: Network, row: ManagedLease, config: ManagedConfiguration): Boolean =
        sessions.request { token -> withContext(Dispatchers.IO) {
            verificationAttempts++
            val client = OkHttpClient.Builder().addInterceptor(com.prettylisavpn.android.network.ApiFailover()).addInterceptor(com.prettylisavpn.android.diagnostics.HttpRequestTrace()).socketFactory(network.socketFactory).proxy(Proxy.NO_PROXY)
                .dns(object : okhttp3.Dns { override fun lookup(hostname: String): List<java.net.InetAddress> {
                    stage = "DNS"
                    return network.getAllByName(hostname).toList().also { stage = "HTTPS" }
                } })
                .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
                .connectTimeout(3, TimeUnit.SECONDS).readTimeout(3, TimeUnit.SECONDS).callTimeout(4, TimeUnit.SECONDS).build()
            try {
                client.newCall(Request.Builder().url("${BuildConfig.API_BASE_URL}/vpn/sessions/${row.id}/probe")
                    .header("Authorization", "Bearer $token").header("Cache-Control", "no-store").build()).probeExchange().let { response ->
                    httpStatus = response.code
                    check(response.code in 200..299)
                    val body = response.body
                    val json = JsonParser.parseString(body).asJsonObject
                    json.get("verified").asBoolean && json.get("ip").asString in config.expected_egress_ips
                }
            } finally { client.connectionPool.evictAll(); client.dispatcher.executorService.shutdown() }
        } }
    @Suppress("DEPRECATION")
    private fun vpnNetwork(): Network? {
        val networks = context.getSystemService(ConnectivityManager::class.java)
        return networks.allNetworks.firstOrNull { network ->
            networks.getNetworkCapabilities(network)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true &&
                networks.getLinkProperties(network)?.linkAddresses?.any { it.address.hostAddress == "172.30.255.1" } == true
        }
    }
    private fun armDeadline(row: ManagedLease) {
        deadline?.cancel()
        deadline = scope.launch {
            delay((Instant.parse(row.expires_at).toEpochMilli() - System.currentTimeMillis()).coerceAtLeast(0)); lost()
        }
    }
    override suspend fun health(): TunnelHealth {
        val row = lease ?: return TunnelHealth.UNKNOWN
        val config = row.configuration ?: return TunnelHealth.UNKNOWN
        val network = vpnNetwork()
        val result = checkTunnelNetwork(context, network, config.expected_egress_ips, runtime::isUp)
        if (lease?.id != row.id) return TunnelHealth.UNKNOWN
        if (result == TunnelHealth.HEALTHY && network != null) HttpRoutes.vpn(network)
        return result
    }
    private suspend fun closeRemote() {
        val current = lease ?: api.current() ?: run { acquired = false; return }
        lease = current
        if (current.status != "CLOSED") {
            try {
                api.revoke(current.id)
                vpnDeadline(30_000) { while (api.get(current.id).status != "CLOSED") delay(1_000) }
            } catch (failure: AuthFailure) {
                if (failure.code != "VPN_SESSION_NOT_FOUND") throw failure
            }
        }
        lease = null; acquired = false
    }
    override suspend fun disconnect() {
        heartbeat?.cancel(); heartbeat = null; deadline?.cancel(); deadline = null
        withContext(NonCancellable) {
            disconnectCleanup(stopLocal = { try { runtime.stop() } finally { HttpRoutes.default() } },
                revokeRemote = { if (acquired || lease != null) closeRemote() })
            // AndroidVpnHost retains the foreground service across recovery/fallback.
        }
    }
}
