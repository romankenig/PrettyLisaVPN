package com.prettylisavpn.android.diagnostics

import com.prettylisavpn.android.BuildConfig
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Test

class HttpRequestTraceTest {
    @Test fun uninitializedDiagnosticsDoesNotTouchAndroidClockOrBreakHttp() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody("ok"))
            val client = OkHttpClient.Builder().addInterceptor(HttpRequestTrace()).build()
            client.newCall(Request.Builder().url(server.url("/version")).build()).execute().use {
                assertEquals(200, it.code)
                assertEquals("ok", it.body!!.string())
            }
        }
    }

    @Test fun recordsMethodStatusAndDurationWithoutConsumingBody() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setResponseCode(201).setBody("ok"))
            val events = mutableListOf<DiagnosticEvent>()
            var clock = 100L
            val trace = HttpRequestTrace({ true }, { clock.also { clock += 25 } }, { events.add(it) })
            val client = OkHttpClient.Builder().addInterceptor(trace).build()
            client.newCall(Request.Builder().url(server.url("/private?token=secret")).build()).execute().use {
                assertEquals("ok", it.body!!.string())
            }
            val event = events.single()
            assertEquals(DiagnosticHttpMethod.GET, event.http_method)
            assertEquals(DiagnosticEndpoint.OTHER, event.endpoint)
            assertEquals(201, event.http_status)
            assertEquals(25L, event.duration_ms)
            assertEquals(DiagnosticOutcome.SUCCESS, event.outcome)
        }
    }

    @Test fun failingDiagnosticWriterCannotReplaceSuccessfulResponse() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody("ok"))
            val trace = HttpRequestTrace({ true }, { 100L }, { error("journal unavailable") })
            val client = OkHttpClient.Builder().addInterceptor(trace).build()
            client.newCall(Request.Builder().url(server.url("/")).build()).execute().use {
                assertEquals(200, it.code)
                assertEquals("ok", it.body!!.string())
            }
        }
    }

    @Test fun labelsNeverContainTokensIdentifiersOrBrowsingDestinations() {
        val base = BuildConfig.API_BASE_URL
        assertEquals(DiagnosticEndpoint.VPN_PROBE, diagnosticEndpoint("$base/vpn/sessions/private-id/probe?token=secret".toHttpUrl(), "GET"))
        assertEquals(DiagnosticEndpoint.VPN_CREATE, diagnosticEndpoint("$base/vpn/wireguard/sessions".toHttpUrl(), "POST"))
        assertEquals(DiagnosticEndpoint.TRAFFIC, diagnosticEndpoint("$base/vpn/traffic/services".toHttpUrl(), "GET"))
        assertEquals(DiagnosticEndpoint.DEVICE_REPLACE, diagnosticEndpoint("$base/devices/private-id/replace".toHttpUrl(), "POST"))
        assertEquals(DiagnosticEndpoint.OTHER, diagnosticEndpoint("https://private.example/visited?secret=value".toHttpUrl(), "GET"))
        assertEquals(DiagnosticEndpoint.PUBLIC_IP, diagnosticEndpoint("https://ifconfig.me/all.json".toHttpUrl(), "GET"))
    }
}
