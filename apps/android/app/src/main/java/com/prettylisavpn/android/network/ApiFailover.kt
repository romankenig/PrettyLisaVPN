package com.prettylisavpn.android.network

import android.content.Context
import androidx.core.content.edit
import com.google.gson.JsonParser
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response
import okio.Buffer
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Fixed trusted control-plane identities; test builds keep their isolated API. */
internal object ApiEntries {
    val hosts = listOf("api-a.prettylisavpn.com", "api-b.prettylisavpn.com", "api.prettylisavpn.com")
    private var selected = hosts.first()
    private var readyUntil = 0L
    private val failures = mutableMapOf<String, Pair<Int, Long>>()
    private var save: (String) -> Unit = {}
    @Synchronized fun initialize(context: Context) {
        val prefs = context.getSharedPreferences("api-entry", Context.MODE_PRIVATE)
        prefs.getString("host", null)?.takeIf { it in hosts }?.let { selected = it }
        save = { host -> prefs.edit { putString("host", host) } }
    }
    @Synchronized fun candidates(now: Long = System.nanoTime()): List<String> =
        (listOf(selected) + hosts.filter { it != selected }).filter { (failures[it]?.second ?: 0L) <= now }
    @Synchronized fun current(): String = selected
    @Synchronized fun ready(): Boolean = System.nanoTime() < readyUntil
    @Synchronized fun accepted(host: String) {
        require(host in hosts); selected = host; failures.remove(host)
        readyUntil = System.nanoTime() + TimeUnit.SECONDS.toNanos(30); save(host)
    }
    @Synchronized fun failed(host: String) {
        val count = minOf(5, (failures[host]?.first ?: 0) + 1)
        failures[host] = count to (System.nanoTime() + TimeUnit.SECONDS.toNanos(minOf(300, 15L shl (count - 1))))
        if (selected == host) readyUntil = 0L
    }
    fun replayable(request: Request): Boolean {
        if (request.method in setOf("GET", "HEAD")) return true
        if (request.method != "POST" || request.body?.isOneShot() == true || request.body?.isDuplex() == true) return false
        fun valid(value: String?) = value != null && runCatching { UUID.fromString(value).toString().equals(value, true) }.getOrDefault(false)
        val path = request.url.encodedPath
        if (path in setOf("/vpn/sessions", "/vpn/wireguard/sessions")) return valid(request.header("Idempotency-Key"))
        if (path !in setOf("/auth/refresh", "/billing/operations", "/support/requests")) return false
        return runCatching {
            if (request.body?.contentLength()?.let { it < 0 || it > 65536 } != false) return false
            val buffer = Buffer(); request.body!!.writeTo(buffer)
            val body = JsonParser.parseString(buffer.readUtf8()).asJsonObject
            valid(body.get(if (path == "/auth/refresh") "rotation_id" else "request_id")?.asString)
        }.getOrDefault(false)
    }
}

internal class ApiFailover : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        if (original.url.scheme != "https" || original.url.host != "api.prettylisavpn.com" || original.url.port != 443) return chain.proceed(original)
        val retry = ApiEntries.replayable(original)
        if (!retry && !ApiEntries.ready()) {
            var found = false
            for (host in ApiEntries.candidates()) {
                if (chain.call().isCanceled()) throw IOException("API_CANCELLED")
                // Never send the original token/body in an entry readiness probe.
                val probe = Request.Builder().url(original.url.newBuilder().host(host).encodedPath("/ready").query(null).build()).build()
                try {
                    chain.withConnectTimeout(2, TimeUnit.SECONDS).withReadTimeout(2, TimeUnit.SECONDS).proceed(probe).use { response ->
                        if (response.code in setOf(401, 403, 429)) throw EntryRejected()
                        val ready = runCatching {
                            val body = JsonParser.parseString(response.peekBody(65536).string()).asJsonObject
                            val dependencies = body.getAsJsonObject("dependencies")
                            response.code == 200 && body.get("status")?.asString == "ready" &&
                                dependencies?.get("postgresql")?.asBoolean == true &&
                                dependencies.get("valkey")?.asBoolean == true
                        }.getOrDefault(false)
                        if (ready) {
                            ApiEntries.accepted(host); found = true
                        }
                    }
                } catch (e: EntryRejected) { throw e
                } catch (_: IOException) { }
                if (found) break
                ApiEntries.failed(host)
            }
            if (!found) throw IOException("API_UNAVAILABLE")
        }
        val entries = if (retry) ApiEntries.candidates() else listOf(ApiEntries.current())
        for ((index, host) in entries.withIndex()) {
            if (chain.call().isCanceled()) throw IOException("API_CANCELLED")
            try {
                val response = chain.proceed(original.newBuilder().url(original.url.newBuilder().host(host).build()).build())
                if (response.code !in setOf(502, 503, 504)) {
                    if (response.isSuccessful) ApiEntries.accepted(host)
                    return response
                }
                val businessError = runCatching { JsonParser.parseString(response.peekBody(65536).string()).asJsonObject.has("error") }.getOrDefault(false)
                if (businessError) return response
                ApiEntries.failed(host)
                if (index == entries.lastIndex) return response
                response.close()
            } catch (e: IOException) {
                if (chain.call().isCanceled()) throw e
                ApiEntries.failed(host)
                if (index == entries.lastIndex) throw e
            }
        }
        throw IOException("API_UNAVAILABLE")
    }
    private class EntryRejected : IOException("API_ENTRY_REJECTED")
}
