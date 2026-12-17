package com.prettylisavpn.android.auth

import com.prettylisavpn.android.data.*
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.*
import org.junit.Assert.*

class AccountHttpTest {
    @Test fun followsApplicationLanguageOnEveryMessageRequest() = runBlocking {
        var selected = "ru"
        val client = HttpAccountApi(HttpAuthApi(server.url("/").toString(), true), "1.1.2") { selected }
        for (code in listOf("ru", "fr", "es", "de", "en", "zh")) {
            selected = code
            server.enqueue(MockResponse().setBody("""{"schema_version":2,"messages":[]}"""))
            client.messages("synthetic")
            assertEquals(code, server.takeRequest().requestUrl?.queryParameter("locale"))
        }
    }
    @Test fun billingHandoffCarriesSelectedLanguageAndInitialCountry()=runBlocking {
        val url="${com.prettylisavpn.android.BuildConfig.WEBSITE_BASE_URL}/account/#handoff=" + "a".repeat(43)
        server.enqueue(MockResponse().setBody("""{"url":"$url"}"""))
        val selected = "a".repeat(32) + ".1.99900.RUB"
        assertEquals(url, api.billingPortal("synthetic", "en", "RU", selected))
        val request=server.takeRequest()
        val body=com.google.gson.JsonParser.parseString(request.body.readUtf8()).asJsonObject
        assertEquals(selected, body.get("card").asString)
        assertEquals("en", body.get("language").asString)
        assertEquals("RU", body.get("initial_country").asString)
        assertEquals("Bearer synthetic", request.getHeader("Authorization"))
    }
    @Test fun v2LinksRequiredAndLegacyNegotiation()=runBlocking {
        val id="20000000-0000-0000-0000-000000000003"
        val message="""{"id":"$id","revision":1,"title":"Update","blocks":[{"type":"paragraph","text":"Install update"}],"fallback_text":"Install update","dismiss_label":"OK","expires_at":null,"primary_action":null,"dismissal_mode":"REQUIRE_LINK","links":[{"label":"Download","url":"https://prettylisavpn.com/#latest"}]}"""
        server.enqueue(MockResponse().setBody("""{"schema_version":2,"messages":[$message]}"""))
        val parsed=api.messages("synthetic").single()
        assertEquals(com.prettylisavpn.android.data.MessageDismissalMode.REQUIRE_LINK,parsed.dismissalMode);assertEquals("Download",parsed.links.single().label)
        assertEquals("2",server.takeRequest().requestUrl!!.queryParameter("schema_version"))
        for(mode in listOf("NEXT_VISIT","ONCE")) {
            server.enqueue(MockResponse().setBody("""{"schema_version":2,"messages":[${message.replace("REQUIRE_LINK",mode)}]}"""))
            assertEquals(MessageDismissalMode.valueOf(mode),api.messages("synthetic").single().dismissalMode)
            server.takeRequest()
        }
        for(mode in listOf("UNKNOWN","LEGACY")) {
            server.enqueue(MockResponse().setBody("""{"schema_version":2,"messages":[${message.replace("REQUIRE_LINK",mode)}]}"""))
            try { api.messages("synthetic");fail() } catch(e:AuthFailure) { assertEquals("invalid_response",e.code) }
            server.takeRequest()
        }
        server.enqueue(MockResponse().setResponseCode(422))
        server.enqueue(MockResponse().setBody("""{"schema_version":1,"messages":[]}"""))
        assertTrue(api.messages("synthetic").isEmpty())
        assertEquals("2",server.takeRequest().requestUrl!!.queryParameter("schema_version"))
        assertEquals("1",server.takeRequest().requestUrl!!.queryParameter("schema_version"))
        server.enqueue(MockResponse().setBody("""{"schema_version":2,"messages":[${message.replace("https://prettylisavpn.com/#latest","javascript:alert(1)")}]}"""))
        try { api.messages("synthetic");fail() } catch(e:AuthFailure) { assertEquals("invalid_response",e.code) }
    }
    private val server=MockWebServer()
    private lateinit var api: HttpAccountApi
    @Before fun start() { server.start();api=HttpAccountApi(HttpAuthApi(server.url("/").toString(),true),"0.5.0") }
    @After fun stop() { server.shutdown() }
    @Test fun diagnosticObserverReceivesOnlySafeApiMetadata()=runBlocking {
        val events=mutableListOf<com.prettylisavpn.android.diagnostics.DiagnosticEvent>()
        val http=HttpAuthApi(server.url("/").toString(),true) { events.add(it); throw IllegalStateException("diagnostic disk error") }
        server.enqueue(MockResponse().setResponseCode(429).setBody("""{"error":{"code":"otp_rate_limited","detail":"OTP=123456 refresh=private-secret"}}"""))
        try { http.requestOtp("private@example.com");fail() } catch (e:AuthFailure) { assertEquals("otp_rate_limited",e.code) }
        val event=events.single()
        assertEquals(429,event.http_status)
        assertEquals(com.prettylisavpn.android.diagnostics.DiagnosticApiCode.OTP_RATE_LIMITED,event.api_code)
        val json=com.google.gson.Gson().toJson(event)
        for(secret in listOf("private@example.com","123456","private-secret",server.hostName)) assertFalse(json.contains(secret))
        assertEquals(com.prettylisavpn.android.diagnostics.DiagnosticApiCode.OTHER,com.prettylisavpn.android.diagnostics.diagnosticApiCode("private-secret"))
    }
    @Test fun publicCatalogUsesServerPricesAndKeepsLastKnownPricesWithoutCredentials()=runBlocking {
        server.enqueue(MockResponse().setResponseCode(503))
        assertEquals(39900L,api.catalog().single().prices["RUB"]!!.amount)
        val body="""{"offers":[{"id":"20000000-0000-0000-0000-000000000004","plan":"PREMIUM","period":"MONTH","prices":{"RUB":{"amount_minor":42900,"original_amount_minor":49900},"USD":{"amount_minor":600,"original_amount_minor":700}}}]}"""
        server.enqueue(MockResponse().setBody(body))
        assertEquals(42900L,api.catalog().single().prices["RUB"]!!.amount)
        for(response in listOf(MockResponse().setResponseCode(503),MockResponse().setBody("{}"))) {
            server.enqueue(response)
            assertEquals(42900L,api.catalog().single().prices["RUB"]!!.amount)
        }
        repeat(4) { val request=server.takeRequest();assertEquals("/billing/catalog",request.path);assertNull(request.getHeader("Authorization")) }
    }
    @Test fun invalidAutopilotScoresFailClosed()=runBlocking {
        for(auto in listOf("{\"quality\":101,\"available\":true}", "{\"quality\":80,\"available\":false}", "{\"quality\":0.5,\"available\":true}", "{}")) {
            server.enqueue(MockResponse().setBody("{\"autopilot\":$auto,\"countries\":[]}"))
            try { api.locations("synthetic");fail("invalid availability accepted") } catch(e:AuthFailure) { assertEquals("invalid_response",e.code) }
        }
    }
    @Test fun deviceArrayAndRevokeTransport()=runBlocking {
        val id="20000000-0000-0000-0000-000000000002"
        val device="""{"id":"$id","device_name":"Phone","is_current":false,"created_at":"2026-10-20T00:00:00Z","last_login_at":null,"status":"ACTIVE"}"""
        server.enqueue(MockResponse().setBody("[$device]"));server.enqueue(MockResponse().setBody("""{"status":"revoked","device":${device.replace("ACTIVE","REVOKED")}}"""))
        assertNull(api.devices("synthetic").single().lastLogin);assertFalse(api.revoke("synthetic",id).active)
        assertEquals("Bearer synthetic",server.takeRequest().getHeader("Authorization"));assertEquals("DELETE",server.takeRequest().method)
    }
    @Test fun messagesContextBlocksAndAckReceipt()=runBlocking {
        val id="20000000-0000-0000-0000-000000000003"
        server.enqueue(MockResponse().setBody("""{"schema_version":1,"messages":[{"id":"$id","revision":3,"title":"Title","blocks":[{"type":"paragraph","text":"Body"},{"type":"list","items":["One"]}],"fallback_text":"Fallback","primary_action":{"type":"OPEN_SUBSCRIPTION","label":"Details"},"dismiss_label":"OK","expires_at":"2030-01-01T00:00:00Z"}]}"""))
        server.enqueue(MockResponse().setBody("""{"id":"$id","revision":3,"acknowledged":true}"""))
        val m=api.messages("synthetic").single();assertEquals("2030-01-01T00:00:00Z",m.expiresAt);assertEquals("SUBSCRIPTION",m.destination);assertTrue(m.body.contains("• One"));api.acknowledge("synthetic",id,3)
        val request=server.takeRequest().requestUrl!!
        assertEquals("ANDROID",request.queryParameter("platform"));assertEquals("0.5.0",request.queryParameter("app_version"));assertEquals("2",request.queryParameter("schema_version"));assertTrue(server.takeRequest().body.readUtf8().contains("\"revision\":3"))
    }
    @Test fun supportMultipartOmitsUnsupportedDiagnosticsAndLooksUpStatus()=runBlocking {
        val id="20000000-0000-0000-0000-000000000005"
        server.enqueue(MockResponse().setResponseCode(404).setBody("""{"error":{"code":"SUPPORT_NOT_FOUND"}}"""))
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"request_id":"$id","status":"ACCEPTED"}"""))
        assertNull(api.supportStatus("synthetic",id));api.supportSubmit("synthetic",SupportSubmission(id,"Subject","Body","reply@example.com",emptyList()))
        assertEquals("GET",server.takeRequest().method)
        val request=server.takeRequest();assertTrue(request.getHeader("Content-Type")!!.startsWith("multipart/form-data"))
        val body=request.body.readUtf8();assertTrue(body.contains("\"diagnostics\":null"));assertFalse(body.contains("WINDOWS"));assertTrue(body.contains("\"request_id\":\"$id\""))
    }
    @Test fun mismatchedAckReceiptFailsClosed()=runBlocking {
        server.enqueue(MockResponse().setBody("""{"id":"wrong","revision":3,"acknowledged":true}"""))
        try { api.acknowledge("synthetic","20000000-0000-0000-0000-000000000003",3);fail() } catch(e:AuthFailure) { assertEquals("invalid_response",e.code) }
    }
    @Test fun messagesUnauthorizedUsesBoundedSessionRecovery()=runBlocking {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":{"code":"invalid_session"}}"""))
        try { api.messages("synthetic");fail() } catch(e:AuthFailure) { assertEquals("invalid_access_token",e.code) }
    }
    @Test fun countryAvailabilityAndUploadProgressUseExistingApi()=runBlocking {
        server.enqueue(MockResponse().setBody("""{"autopilot":{"quality":80,"available":true},"countries":[{"country_code":"DE","quality":80,"available":true}]}"""))
        val options=api.locations("synthetic");assertEquals("DE",options.countries.single().code);assertEquals(80,options.autopilotQuality)
        assertEquals("/vpn/countries",server.takeRequest().path)
        val id="20000000-0000-0000-0000-000000000005"
        server.enqueue(MockResponse().setBody("""{"request_id":"$id","status":"ACCEPTED"}"""))
        val events=mutableListOf<Pair<Long,Long>>()
        val diagnostics=javaClass.getResourceAsStream("/support-android-v2.json")!!.bufferedReader().use { com.google.gson.JsonParser.parseString(it.readText()).asJsonObject }
        val report=SupportSubmission(id,"Synthetic","Body","reply@example.com",listOf(SupportUpload("image/png",java.util.Base64.getEncoder().encodeToString(ByteArray(8192)))),diagnostics)
        api.supportSubmit("synthetic",report) { sent,total -> events.add(sent to total) }
        assertEquals(0L,events.first().first);assertTrue(events.last().first>8192);assertEquals(events.last().second,events.last().first)
        val body=server.takeRequest().body.readUtf8();assertTrue(body.contains("\"description\":\"Body\""));assertTrue(body.contains("\"diagnostics\":{\"schema_version\":2"));assertTrue(body.contains("\"platform\":\"ANDROID\""));assertFalse(body.contains("WINDOWS"))
    }

}
