package com.prettylisavpn.android.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

// Do not persist, log or include either value in a generated toString().
internal class TvGrant(val challenge: String, val secret: String)

private const val REFRESH_MS = 90_000L
private const val TTL_MS = 120_000L
private const val RETRY_MS = 10_000L

private suspend fun <T> attemptPairing(block: suspend () -> T): T? = try {
    block()
} catch (cancel: CancellationException) {
    throw cancel
} catch (_: Exception) {
    null
}

// One poller for both grants. Stop at the first successful exchange so a
// confirmation during rotation cannot overwrite the accepted session.
internal suspend fun awaitTvApproval(
    now: () -> Long,
    start: suspend () -> TvGrant,
    poll: suspend (String) -> Boolean,
    display: (String?) -> Unit,
) {
    var current: TvGrant? = null
    var previous: TvGrant? = null
    var expires = 0L
    var previousExpires = 0L
    var refresh = now()
    while (true) {
        val requested = now()
        if (requested >= refresh) {
            val next = attemptPairing(start)
            if (next != null) {
                previous = current
                previousExpires = expires
                current = next
                expires = requested + TTL_MS
                refresh = requested + REFRESH_MS
                display(next.challenge)
            } else {
                refresh = now() + RETRY_MS
                if (current == null) display(null)
            }
        }
        if (current != null && now() >= expires) {
            current = null
            display(null)
        }
        if (now() >= previousExpires) previous = null
        for (grant in listOfNotNull(previous, current)) {
            if (attemptPairing { poll(grant.secret) } == true) return
        }
        delay((refresh - now()).coerceIn(1L, 2_000L))
    }
}
