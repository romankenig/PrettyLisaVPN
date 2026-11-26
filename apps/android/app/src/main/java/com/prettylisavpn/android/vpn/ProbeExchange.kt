package com.prettylisavpn.android.vpn

import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Response

internal data class ProbeExchange(val code: Int, val body: String)

/** Await bounded response bytes; cancel the call without waiting for a blocking DNS lookup. */
internal suspend fun Call.probeExchange(): ProbeExchange = suspendCancellableCoroutine { continuation ->
    continuation.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onFailure(call: Call, error: IOException) { continuation.resumeWithException(error) }
        override fun onResponse(call: Call, response: Response) {
            val result = runCatching {
                response.use {
                    val source = it.body?.source() ?: throw IOException("PROBE_BODY_MISSING")
                    if (source.request(4096)) throw IOException("PROBE_BODY_TOO_LARGE")
                    ProbeExchange(it.code, source.readUtf8())
                }
            }
            result.fold({ continuation.resume(it) }, { continuation.resumeWithException(it) })
        }
    })
}
