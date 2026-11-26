package com.prettylisavpn.android.diagnostics

import com.prettylisavpn.android.BuildConfig
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Test

class HttpRequestTraceTest {
    @Test fun labelsNeverContainTokensIdentifiersOrBrowsingDestinations() {
        val base = BuildConfig.API_BASE_URL
        assertEquals(DiagnosticEndpoint.VPN_PROBE, diagnosticEndpoint("$base/vpn/sessions/private-id/probe?token=secret".toHttpUrl(), "GET"))
        assertEquals(DiagnosticEndpoint.VPN_CREATE, diagnosticEndpoint("$base/vpn/wireguard/sessions".toHttpUrl(), "POST"))
        assertEquals(DiagnosticEndpoint.DEVICE_REPLACE, diagnosticEndpoint("$base/devices/private-id/replace".toHttpUrl(), "POST"))
        assertEquals(DiagnosticEndpoint.OTHER, diagnosticEndpoint("https://private.example/visited?secret=value".toHttpUrl(), "GET"))
        assertEquals(DiagnosticEndpoint.PUBLIC_IP, diagnosticEndpoint("https://ifconfig.me/all.json".toHttpUrl(), "GET"))
    }
}
