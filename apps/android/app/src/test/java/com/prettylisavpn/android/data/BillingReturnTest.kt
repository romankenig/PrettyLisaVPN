package com.prettylisavpn.android.data

import com.prettylisavpn.android.BuildConfig
import java.time.Instant
import org.junit.Assert.*
import org.junit.Test

class BillingReturnTest {
    @Test fun externalReturnIsOnlyNavigationAndRejectsInjectedState() {
        val url = "${BuildConfig.BILLING_RETURN_SCHEME}://billing/return"
        assertTrue(validBillingReturn(url))
        for (raw in listOf(null, "$url?status=SUCCEEDED", "$url#token=secret", "$url/", url.replace("billing", "evil"))) {
            assertFalse(validBillingReturn(raw))
        }
    }
    @Test fun renewLabelRequiresCurrentlyActivePremiumEvenWithCanceledContract() {
        val now = Instant.parse("2026-11-27T00:00:00Z")
        assertTrue(activePremium("PREMIUM", "2026-12-01T00:00:00Z", now))
        assertFalse(activePremium("PREMIUM", now.toString(), now))
        assertFalse(activePremium("PREMIUM", null, now))
        assertFalse(activePremium("FREE", "2026-12-01T00:00:00Z", now))
        assertFalse(activePremium("PLATINUM", "2026-12-01T00:00:00Z", now))
    }
}
