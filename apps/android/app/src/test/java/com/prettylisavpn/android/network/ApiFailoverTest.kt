package com.prettylisavpn.android.network

import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import org.junit.Assert.*
import org.junit.Test

class ApiFailoverTest {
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
}
