package com.prettylisavpn.android.auth

import android.content.Context
import android.content.pm.PackageManager
import androidx.core.net.toUri
import com.prettylisavpn.android.BuildConfig

/** Explicit guest login only. Existing legacy install must not silently get a new quota. */
@Suppress("DEPRECATION")
internal fun legacyDemoDeviceKey(context: Context): String? {
    if (BuildConfig.APPLICATION_ID != RELEASE_PACKAGE) return null
    val manager = context.packageManager
    val installed = try { manager.getPackageInfo(LEGACY_PACKAGE, PackageManager.GET_SIGNATURES) }
        catch (_: PackageManager.NameNotFoundException) { return null }
    val trusted = installed.signatures?.singleOrNull()?.let { certificateDigest(it.toByteArray()) } == LEGACY_CERTIFICATE
    val provider = manager.resolveContentProvider("$LEGACY_PACKAGE.demo-migration", 0)
    if (!trusted || provider?.packageName != LEGACY_PACKAGE)
        throw AuthFailure("DEMO_LEGACY_UPDATE_REQUIRED")
    return try {
        val value = context.contentResolver.call("content://$LEGACY_PACKAGE.demo-migration".toUri(), "device-key", null, null)
            ?.getString("device_key")
        value?.takeIf { it.matches(Regex("[0-9a-f]{64}")) } ?: throw AuthFailure("demo_identity_unavailable")
    } catch (failure: AuthFailure) { throw failure }
    catch (_: Exception) { throw AuthFailure("demo_identity_unavailable") }
}
