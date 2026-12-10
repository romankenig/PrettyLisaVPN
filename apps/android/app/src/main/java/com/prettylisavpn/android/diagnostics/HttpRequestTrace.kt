package com.prettylisavpn.android.diagnostics

import android.os.SystemClock
import com.prettylisavpn.android.BuildConfig
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.Response
import java.time.Instant

/** Fixed operation labels only. Never retain URLs, query strings, IDs, headers or bodies. */
internal fun diagnosticEndpoint(url: HttpUrl, verb: String): DiagnosticEndpoint {
    if (url.host == "ifconfig.me") return DiagnosticEndpoint.PUBLIC_IP
    if (url.host in setOf("ipwho.is", "ipinfo.io")) return DiagnosticEndpoint.PUBLIC_LOCATION
    if (url.host != BuildConfig.API_BASE_URL.toHttpUrl().host &&
        !(BuildConfig.API_BASE_URL == "https://api.prettylisavpn.com" && url.host in com.prettylisavpn.android.network.ApiEntries.hosts)) return DiagnosticEndpoint.OTHER
    val parts = url.pathSegments
    if (parts.take(2) == listOf("vpn", "traffic")) return DiagnosticEndpoint.TRAFFIC
    return when (parts.firstOrNull()) {
        "version" -> DiagnosticEndpoint.API_VERSION
        "me" -> DiagnosticEndpoint.PROFILE
        "auth" -> DiagnosticEndpoint.AUTH
        "devices" -> if (parts.last() == "replace") DiagnosticEndpoint.DEVICE_REPLACE else DiagnosticEndpoint.DEVICES
        "billing" -> DiagnosticEndpoint.BILLING
        "messages" -> DiagnosticEndpoint.MESSAGES
        "support" -> DiagnosticEndpoint.SUPPORT
        "traffic" -> DiagnosticEndpoint.TRAFFIC
        "vpn" -> when (parts.last()) {
            "countries" -> DiagnosticEndpoint.COUNTRIES
            "current" -> DiagnosticEndpoint.VPN_CURRENT
            "heartbeat" -> DiagnosticEndpoint.VPN_HEARTBEAT
            "probe" -> DiagnosticEndpoint.VPN_PROBE
            "sessions" -> if (verb == "POST") DiagnosticEndpoint.VPN_CREATE else DiagnosticEndpoint.VPN_SESSION
            else -> DiagnosticEndpoint.VPN_SESSION
        }
        else -> DiagnosticEndpoint.OTHER
    }
}

/** Completion timing ends at response headers; response bodies remain with the caller. */
internal class HttpRequestTrace(
    private val enabled: () -> Boolean = AppDiagnostics::httpEnabled,
    private val elapsed: () -> Long = SystemClock::elapsedRealtime,
    private val record: (DiagnosticEvent) -> Unit = AppDiagnostics::http,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (!runCatching { enabled() }.getOrDefault(false)) return chain.proceed(request)
        val started = runCatching { elapsed() }.getOrNull() ?: return chain.proceed(request)
        val verb = DiagnosticHttpMethod.entries.find { it.name == request.method }
        val endpoint = diagnosticEndpoint(request.url, request.method)
        var status: Int? = null
        var failure: DiagnosticFailure? = null
        try {
            return chain.proceed(request).also { status = it.code }
        } catch (error: Exception) {
            failure = diagnosticFailure(error)
            throw error
        } finally {
            // Local diagnostics must never turn a successful request into a transport failure.
            runCatching {
                val now = elapsed()
                record(DiagnosticEvent(Instant.now().toString(), now, DiagnosticKind.API_RESULT,
                    duration_ms = (now - started).coerceAtLeast(0), http_status = status,
                    failure = failure, http_method = verb, endpoint = endpoint,
                    outcome = if (failure == null && status?.let { it in 200..299 } == true) DiagnosticOutcome.SUCCESS else DiagnosticOutcome.FAILED))
            }
        }
    }
}
