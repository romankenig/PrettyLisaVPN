package com.prettylisavpn.android.data

import com.prettylisavpn.android.BuildConfig
import java.time.Instant

/** Navigation only: external links never grant access or carry account credentials. */
fun validBillingReturn(value: String?): Boolean =
    value == "${BuildConfig.BILLING_RETURN_SCHEME}://billing/return"

fun activePremium(plan: String, paidUntil: String?, now: Instant): Boolean =
    plan == "PREMIUM" && runCatching { Instant.parse(paidUntil).isAfter(now) }.getOrDefault(false)
