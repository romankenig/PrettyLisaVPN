package com.prettylisavpn.android.network

import okhttp3.Request
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import org.junit.Assert.*
import org.junit.Test
import org.junit.Before
import okio.Buffer
import java.io.IOException

class ApiFailoverTest {
    @Before fun resetSelection() {
        ApiEntries.hosts.forEach { ApiEntries.accepted(it) }
        ApiEntries.accepted(ApiEntries.hosts.first())
    }
    private fun response(request: Request, code: Int, body: String) = Response.Builder()
        .request(request).protocol(Protocol.HTTP_1_1).code(code).message("fixture")
        .body(body.toResponseBody("application/json".toMediaType())).build()
    private fun post(path: String, body: String) = Request.Builder().url("https://api.prettylisavpn.com$path")
        .post(body.toRequestBody("application/json".toMediaType())).build()
    @Test fun onlyDurableContractsMayReplay() {
        val body = """{"request_id":"718c0460-6418-4e51-9566-dca8f6cc4bbc"}"""
        assertTrue(ApiEntries.replayable(post("/billing/operations", body)))
        assertFalse(ApiEntries.replayable(post("/auth/verify-otp", body)))
        assertFalse(ApiEntries.replayable(post("/auth/request-otp", body)))
        assertFalse(ApiEntries.replayable(post("/auth/refresh", "{}")))
        assertTrue(ApiEntries.replayable(post("/auth/refresh", body.replace("request_id", "rotation_id"))))
    }
    @Test fun fixedEntriesAndCooldown() {
        assertFalse(ApiEntries.hosts.contains("evil.example"))
        ApiEntries.accepted("api-b.prettylisavpn.com")
        assertEquals("api-b.prettylisavpn.com", ApiEntries.candidates().first())
        ApiEntries.failed("api-b.prettylisavpn.com")
        assertFalse(ApiEntries.candidates().contains("api-b.prettylisavpn.com"))
        ApiEntries.accepted("api-a.prettylisavpn.com")
    }
    @Test fun ambiguousDurablePostRetainsExactBodyAndCredentialsSequentially() {
        val requests = mutableListOf<Request>()
        val client = OkHttpClient.Builder().addInterceptor(ApiFailover()).addInterceptor { chain ->
            val request = chain.request(); requests.add(request)
            if (request.url.host == ApiEntries.hosts.first()) throw IOException("lost response")
            response(request, 200, "{}")
        }.build()
        val body = """{"request_id":"718c0460-6418-4e51-9566-dca8f6cc4bbc"}"""
        val request = post("/billing/operations", body).newBuilder().header("Authorization", "Bearer fixture").build()
        client.newCall(request).execute().use { assertEquals(200, it.code) }
        assertEquals(ApiEntries.hosts.take(2), requests.map { it.url.host })
        for (sent in requests) {
            val buffer = Buffer(); sent.body!!.writeTo(buffer)
            assertEquals(body, buffer.readUtf8())
            assertEquals("Bearer fixture", sent.header("Authorization"))
        }
    }
    @Test fun authenticationRateLimitAndBusinessErrorsDoNotIterateEntries() {
        for (code in listOf(401, 403, 429, 503)) {
            resetSelection()
            var requests = 0
            val client = OkHttpClient.Builder().addInterceptor(ApiFailover()).addInterceptor { chain ->
                requests += 1
                response(chain.request(), code, """{"error":{"code":"BUSINESS_ERROR"}}""")
            }.build()
            client.newCall(Request.Builder().url("https://api.prettylisavpn.com/me").build()).execute().use { assertEquals(code, it.code) }
            assertEquals(1, requests)
        }
    }
    @Test fun otpUsesCredentialFreeProbeAndIsNeverReplayedAfterLostResponse() {
        ApiEntries.failed(ApiEntries.hosts.first())
        val requests = mutableListOf<Request>()
        val client = OkHttpClient.Builder().addInterceptor(ApiFailover()).addInterceptor { chain ->
            val request = chain.request(); requests.add(request)
            if (request.url.encodedPath == "/ready") response(request, 200,
                """{"status":"ready","dependencies":{"postgresql":true,"valkey":true}}""")
            else throw IOException("lost OTP response")
        }.build()
        val request = post("/auth/verify-otp", "{}").newBuilder().header("Authorization", "Bearer fixture").build()
        assertThrows(IOException::class.java) { client.newCall(request).execute().close() }
        assertEquals(listOf("/ready", "/auth/verify-otp"), requests.map { it.url.encodedPath })
        assertNull(requests.first().header("Authorization"))
        assertNull(requests.first().body)
    }
}
