package com.prettylisavpn.android.auth

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonElement
import com.prettylisavpn.android.network.RoutedHttpClient
import com.prettylisavpn.android.diagnostics.*
import okhttp3.RequestBody
import java.io.IOException
import java.net.ConnectException
import java.net.UnknownHostException
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

/** Deliberately no server body, URL, credential or IOException message in user-facing errors. */
class AuthFailure(val code: String) : Exception(when (code) {
    "DEMO_UNAVAILABLE", "DEMO_RATE_LIMITED", "DEMO_QUOTA_EXHAUSTED", "DEMO_MIGRATION_CONFLICT", "DEMO_MIGRATION_FORBIDDEN", "DEMO_LEGACY_UPDATE_REQUIRED", "REGISTRATION_REQUIRED", "demo_identity_unavailable" -> code
    "BILLING_REVISION_CHANGED" -> "The price changed. Refresh and review the subscription before confirming again."
    "BILLING_ACTION_UNAVAILABLE", "BILLING_ROUTE_UNAVAILABLE", "BILLING_OFFER_UNAVAILABLE", "BILLING_CURRENCY_LOCKED", "BILLING_DISABLED" -> "This payment action is unavailable. Refresh subscription details."
    "BILLING_IDEMPOTENCY_CONFLICT", "IDEMPOTENCY_CONFLICT" -> "The saved request conflicts with the server record. Check its status before continuing."
    "BILLING_OPERATION_IN_PROGRESS" -> "Another billing operation is still pending. Refresh its status."
    "RATE_LIMITED" -> "Too many support requests. Please wait before trying again."
    "ATTACHMENT_REJECTED" -> "The selected image was rejected. Choose PNG, JPEG or WebP within the size limits."
    "INVALID_REQUEST" -> "Review the subject, description and reply address."
    "MESSAGE_NOT_FOUND" -> "This message changed or is no longer available. Refresh messages."
    "device_not_found" -> "This device is no longer available. Refresh the device list."
    "offline" -> "No network connection. Check your connection and retry."
    "otp_invalid_or_expired" -> "The code is invalid or expired. Request a new code."
    "otp_rate_limited" -> "Too many requests. Please wait before requesting another code."
    "device_limit_reached" -> "The account already has five active devices."
    "device_revoked" -> "This device has been revoked. Sign in again."
    "user_blocked" -> "Account access is blocked."
    "reauth_required", "invalid_refresh_token", "invalid_session" -> "Your session has ended. Sign in again."
    "storage_unavailable" -> "Secure storage is unavailable. Please retry."
    "rotation_uncertain" -> "Session renewal could not be confirmed. Sign in again to continue safely."
    else -> "The service is temporarily unavailable. Please retry."
})
data class Credentials(
    val sessionId: String,
    val refreshToken: String,
    val expiresAt: String,
    val rotationPending: Boolean = false,
    val rotationId: String? = null,
) {
    override fun toString() = "Credentials([redacted])"
}
data class Tokens(val access: String, val ttlSeconds: Long, val credentials: Credentials) {
    override fun toString() = "Tokens([redacted])"
}
data class Profile(val email: String, val plan: String, val activeDevices: Int, val id: String = "", val freeTime: FreeTime? = null, val deviceLimitReached: Boolean = false) {
    val isDemo get() = plan.equals("DEMO", ignoreCase = true)
}
interface AuthApi {
    suspend fun demo(deviceKey: String): Tokens = throw AuthFailure("DEMO_UNAVAILABLE")
    suspend fun migrateDemo(access: String, deviceKey: String): Unit = throw AuthFailure("DEMO_UNAVAILABLE")
    suspend fun requestOtp(email: String)
    suspend fun verifyOtp(email: String, code: String, installationId: String, deviceName: String): Tokens
    suspend fun refresh(credentials: Credentials): Tokens
    suspend fun me(access: String): Profile
    suspend fun logout(access: String)
}

class HttpAuthApi(baseUrl: String, allowLoopbackForTests: Boolean = false, private val elapsedMillis: () -> Long = { System.nanoTime() / 1_000_000 }, private val diagnostics: (DiagnosticEvent) -> Unit = {}) : AuthApi {
    private val base = baseUrl.toHttpUrl().also {
        require(it.username.isEmpty() && it.password.isEmpty() && it.query == null && it.fragment == null)
        require(it.isHttps || (allowLoopbackForTests && it.host in setOf("localhost", "127.0.0.1", "::1")))
    }
    private val client = RoutedHttpClient(OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS).callTimeout(15, TimeUnit.SECONDS).build())
    private val gson = Gson()
    internal suspend fun call(path: String, body: Map<String, Any>? = null, access: String? = null): JsonObject {
        val value = request(path, if (body == null) "GET" else "POST", body?.let { gson.toJson(it).toRequestBody("application/json".toMediaType()) }, access)
        return try { value.asJsonObject } catch (_: Exception) { throw AuthFailure("invalid_response") }
    }
    internal suspend fun request(path: String, method: String = "GET", body: RequestBody? = null, access: String? = null, query: Map<String,String> = emptyMap(), headers: Map<String,String> = emptyMap()): JsonElement = withContext(Dispatchers.IO) {
        val started = elapsedMillis()
        var httpStatus: Int? = null
        var failure: DiagnosticFailure? = null
        var apiCode: DiagnosticApiCode? = null
        val url = base.newBuilder().addPathSegments(path).apply { query.forEach { (k,v) -> addQueryParameter(k,v) } }.build()
        val request = Request.Builder().url(url).method(method, body).apply {
            header("Accept", "application/json"); header("Cache-Control", "no-store")
            headers.forEach { (name, value) -> header(name, value) }
            if (access != null) header("Authorization", "Bearer $access")
        }.build()
        try {
            val routed = client.current()
            val requestClient = if (path.startsWith("support/")) routed.newBuilder().readTimeout(30, TimeUnit.SECONDS).callTimeout(30, TimeUnit.SECONDS).build() else routed
            requestClient.newCall(request).execute().use { response ->
                httpStatus = response.code
                val responseBody = response.body ?: throw AuthFailure("invalid_response")
                val bytes = responseBody.source().apply { request(65_537) }.buffer
                if (bytes.size > 65_536) throw AuthFailure("invalid_response")
                val json = runCatching { gson.fromJson(bytes.readUtf8(), JsonElement::class.java) }.getOrNull()
                if (!response.isSuccessful) {
                    val code = runCatching { json?.asJsonObject?.getAsJsonObject("error")?.get("code")?.asString }.getOrNull()
                    throw AuthFailure(when {
                        path == "messages" && response.code == 422 -> "MESSAGE_SCHEMA_UNSUPPORTED"
                        path !in setOf("auth/request-otp", "auth/verify-otp", "auth/refresh", "auth/logout", "me") && response.code == 401 -> "invalid_access_token"
                        code == "AUTH_INVALID" || code == "account_unavailable" -> "invalid_session"
                        code in setOf("VPN_SESSION_NOT_FOUND", "VPN_SESSION_ALREADY_ACTIVE", "VPN_UNAVAILABLE", "COUNTRY_UNAVAILABLE", "FREE_DAILY_LIMIT_REACHED", "FREE_QUOTA_EXHAUSTED", "FREE_QUOTA_RESERVED", "VPN_ADDRESS_POOL_EXHAUSTED", "VPN_SETUP_FAILED", "VPN_TERMINATION_UNAVAILABLE", "VPN_SESSION_STATUS_UNAVAILABLE") -> code!!
                        code in setOf("SUPPORT_NOT_FOUND", "IDEMPOTENCY_CONFLICT", "RATE_LIMITED", "ATTACHMENT_REJECTED", "INVALID_REQUEST", "MESSAGE_NOT_FOUND", "BILLING_DISABLED", "BILLING_REVISION_CHANGED", "BILLING_ACTION_UNAVAILABLE", "BILLING_ROUTE_UNAVAILABLE", "BILLING_OFFER_UNAVAILABLE", "BILLING_CURRENCY_LOCKED", "BILLING_IDEMPOTENCY_CONFLICT", "BILLING_OPERATION_IN_PROGRESS", "BILLING_OPERATION_NOT_FOUND", "device_not_found") -> code!!
                        code in setOf("DEMO_UNAVAILABLE", "DEMO_RATE_LIMITED", "DEMO_QUOTA_EXHAUSTED", "DEMO_MIGRATION_CONFLICT", "DEMO_MIGRATION_FORBIDDEN", "REGISTRATION_REQUIRED", "otp_invalid_or_expired", "otp_rate_limited", "device_limit_reached", "device_revoked", "user_blocked", "invalid_refresh_token", "invalid_access_token", "invalid_session", "authentication_required") -> code!!
                        response.code in 500..599 -> "service_unavailable"
                        else -> "http_error"
                    })
                }
                json ?: throw AuthFailure("invalid_response")
            }
        } catch (error: UnknownHostException) { failure = diagnosticFailure(error); apiCode = DiagnosticApiCode.OFFLINE; throw AuthFailure("offline")
        } catch (error: ConnectException) { failure = diagnosticFailure(error); apiCode = DiagnosticApiCode.OFFLINE; throw AuthFailure("offline")
        } catch (error: IOException) { failure = diagnosticFailure(error); apiCode = DiagnosticApiCode.NETWORK_UNCERTAIN; throw AuthFailure("network_uncertain")
        } catch (error: Exception) { failure = diagnosticFailure(error); apiCode = (error as? AuthFailure)?.code?.let(::diagnosticApiCode); throw error
        } finally {
            val elapsed = elapsedMillis()
            runCatching { diagnostics(DiagnosticEvent(Instant.now().toString(), elapsed, DiagnosticKind.API_RESULT,
                operation = diagnosticOperation(path), http_status = httpStatus, failure = failure, api_code = apiCode,
                duration_ms = (elapsed - started).coerceAtLeast(0),
                outcome = if (failure == DiagnosticFailure.CANCELLED) DiagnosticOutcome.CANCELLED else if (failure == null) DiagnosticOutcome.SUCCESS else DiagnosticOutcome.FAILED)) }
        }
    }
    private fun JsonObject.text(key: String): String = runCatching { get(key).asString }.getOrNull()?.takeIf { it.isNotBlank() } ?: throw AuthFailure("invalid_response")
    internal fun tokens(json: JsonObject): Tokens = try {
        require(json.text("token_type") == "bearer")
        val session = json.text("session_id"); UUID.fromString(session)
        val expiry = json.text("refresh_token_expires_at"); Instant.parse(expiry)
        val ttl = json.get("access_token_expires_in").asLong; require(ttl > 0)
        val refresh = json.text("refresh_token"); require(refresh.length <= 512)
        Tokens(json.text("access_token"), ttl, Credentials(session, refresh, expiry))
    } catch (_: Exception) { throw AuthFailure("invalid_response") }
    override suspend fun requestOtp(email: String) {
        if (call("auth/request-otp", mapOf("email" to email)).text("status") != "accepted") throw AuthFailure("invalid_response")
    }
    override suspend fun verifyOtp(email: String, code: String, installationId: String, deviceName: String) = tokens(call("auth/verify-otp", mapOf("email" to email, "code" to code, "installation_id" to installationId, "platform" to if (com.prettylisavpn.android.BuildConfig.TELEVISION) "ANDROID_TV" else "ANDROID", "device_name" to deviceName, "allow_device_management" to true)))
    override suspend fun refresh(credentials: Credentials): Tokens {
        val body = mutableMapOf("session_id" to credentials.sessionId, "refresh_token" to credentials.refreshToken)
        credentials.rotationId?.let { body["rotation_id"] = it }
        return tokens(call("auth/refresh", body))
    }
    override suspend fun demo(deviceKey: String) = tokens(call("auth/demo", if (com.prettylisavpn.android.BuildConfig.TELEVISION) mapOf("device_key" to deviceKey, "platform" to "ANDROID_TV") else mapOf("device_key" to deviceKey)))
    override suspend fun migrateDemo(access: String, deviceKey: String) {
        if (call("auth/demo/migrate-identity", mapOf("device_key" to deviceKey), access).text("status") != "linked")
            throw AuthFailure("invalid_response")
    }
    override suspend fun me(access: String): Profile {
        val json = call("me", access = access)
        return try {
            val count = json.get("active_device_count").asInt; require(count in 0..5)
            val plan = json.text("plan"); require(plan in setOf("DEMO", "FREE", "PREMIUM", "PLATINUM"))
            val limited = json.get("device_limit_reached")?.let { require(it.isJsonPrimitive && it.asJsonPrimitive.isBoolean); it.asBoolean } ?: false
            Profile(if (plan == "DEMO") "" else json.text("email"), plan.lowercase().replaceFirstChar { it.uppercase() }, count, json.text("id").also { UUID.fromString(it) },
                if (plan in setOf("DEMO", "FREE")) readFreeTime(json) else null, limited)
        } catch (_: Exception) { throw AuthFailure("invalid_response") }
    }
    override suspend fun logout(access: String) {
        if (call("auth/logout", emptyMap(), access).text("status") != "logged_out") throw AuthFailure("invalid_response")
    }
}
