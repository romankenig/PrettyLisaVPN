package com.prettylisavpn.android.analytics

import android.content.Context
import com.google.firebase.analytics.FirebaseAnalytics

/** App lifecycle statistics only; no account, VPN or browsing data is supplied. */
object AppAnalytics {
    fun start(context: Context) {
        // Analytics availability must never prevent access to the VPN UI.
        runCatching {
            FirebaseAnalytics.getInstance(context).apply {
                setConsent(mapOf(
                    FirebaseAnalytics.ConsentType.AD_STORAGE to FirebaseAnalytics.ConsentStatus.DENIED,
                    FirebaseAnalytics.ConsentType.AD_USER_DATA to FirebaseAnalytics.ConsentStatus.DENIED,
                    FirebaseAnalytics.ConsentType.AD_PERSONALIZATION to FirebaseAnalytics.ConsentStatus.DENIED,
                ))
                setAnalyticsCollectionEnabled(true)
            }
        }
    }
}
