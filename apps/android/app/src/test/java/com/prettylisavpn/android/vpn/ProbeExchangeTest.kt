package com.prettylisavpn.android.vpn

import java.io.IOException
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.Assert.*
import org.junit.Test

class ProbeExchangeTest {
    @Test fun readsResponseBytesAndRejectsOversizedBodies() = runBlocking {
        val server = MockWebServer()
        val client = OkHttpClient()
        try {
            server.enqueue(MockResponse().setBody("{\"verified\":true}"))
            server.enqueue(MockResponse().setBody("x".repeat(4096)))
            val request = Request.Builder().url(server.url("/probe")).build()
            val result = client.newCall(request).probeExchange()
            assertEquals(200, result.code)
            assertEquals("{\"verified\":true}", result.body)
            try { client.newCall(request).probeExchange(); fail("Unbounded body accepted") }
            catch (_: IOException) { }
        } finally {
            client.connectionPool.evictAll(); client.dispatcher.executorService.shutdown(); server.close()
        }
    }
    @Test fun silentPeerDoesNotKeepCancelledAttemptAlive() = runBlocking {
        val server = MockWebServer()
        val client = OkHttpClient()
        try {
            server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE))
            val call = client.newCall(Request.Builder().url(server.url("/probe")).build())
            assertNull(withTimeoutOrNull(250) { call.probeExchange() })
            assertTrue(call.isCanceled())
        } finally {
            client.connectionPool.evictAll(); client.dispatcher.executorService.shutdown(); server.close()
        }
    }
}
