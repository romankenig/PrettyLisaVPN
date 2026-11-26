package com.prettylisavpn.android.auth

import java.security.MessageDigest

internal const val RELEASE_PACKAGE = "com.prettylisavpn.android"
internal const val LEGACY_PACKAGE = "com.prettylisavpn.android.dev"
internal const val RELEASE_CERTIFICATE = "7d75136bb5ed069dbaa46b5f6f8c899d0063faa22f73b7420c1aaabd47d57679"
internal const val LEGACY_CERTIFICATE = "5511544a2a08d3ad0cd10ca7990d809b7962bbab6778d0493b4c469ebb424942"

internal fun certificateDigest(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256")
    .digest(bytes).joinToString("") { "%02x".format(it) }

internal fun permittedDemoBridgeCaller(packageName: String, certificate: String): Boolean =
    packageName == RELEASE_PACKAGE && certificate == RELEASE_CERTIFICATE
