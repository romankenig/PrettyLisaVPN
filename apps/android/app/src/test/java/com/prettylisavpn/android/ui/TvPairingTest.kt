package com.prettylisavpn.android.ui

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class TvPairingTest {
    @Test fun rotatesAndDropsExpiredSecretsOnAnIdleScreen() = runTest {
        val shown = mutableListOf<String?>()
        val calls = mutableListOf<Pair<Long, String>>()
        val job = launch {
            awaitTvApproval(
                { currentTime },
                { TvGrant("qr$currentTime", "secret$currentTime") },
                { calls += currentTime to it; false },
                { shown += it },
            )
        }
        advanceTimeBy(90_000)
        assertEquals(listOf("qr0"), shown)
        runCurrent()
        assertEquals(listOf("qr0", "qr90000"), shown)
        advanceTimeBy(90_001)
        assertEquals(listOf("qr0", "qr90000", "qr180000"), shown)
        assertFalse(calls.any { it.second == "secret0" && it.first >= 120_000L })
        job.cancelAndJoin()
        val count = calls.size
        advanceTimeBy(90_000)
        assertEquals(count, calls.size)
    }

    @Test fun approvalOfJustScannedCodeWinsOnceAfterRotation() = runTest {
        val shown = mutableListOf<String?>()
        awaitTvApproval(
            { currentTime },
            { TvGrant("qr$currentTime", "secret$currentTime") },
            { currentTime >= 92_000 && it == "secret0" },
            { shown += it },
        )
        assertEquals(92_000L, currentTime)
        assertEquals(listOf("qr0", "qr90000"), shown)
    }

    @Test fun retriesWithoutBlankingValidCodeOrStoppingOnPollFailure() = runTest {
        val shown = mutableListOf<String?>()
        awaitTvApproval(
            { currentTime },
            {
                if (currentTime == 90_000L) error("offline")
                TvGrant("qr$currentTime", "secret$currentTime")
            },
            {
                if (currentTime == 2_000L) error("offline")
                it == "secret100000"
            },
            { shown += it },
        )
        assertEquals(listOf("qr0", "qr100000"), shown)
    }

    @Test fun automaticallyRecoversFromOfflineStart() = runTest {
        val shown = mutableListOf<String?>()
        awaitTvApproval(
            { currentTime },
            { if (currentTime == 0L) error("offline") else TvGrant("qr", "secret") },
            { true },
            { shown += it },
        )
        assertEquals(listOf(null, "qr"), shown)
        assertEquals(10_000L, currentTime)
    }
}
