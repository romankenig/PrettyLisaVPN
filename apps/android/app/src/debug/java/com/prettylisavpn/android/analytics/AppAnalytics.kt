package com.prettylisavpn.android.analytics

import android.content.Context

/** Debug/fixture builds never initialize or include the production analytics SDK. */
object AppAnalytics {
    fun start(@Suppress("UNUSED_PARAMETER") context: Context) = Unit
}
