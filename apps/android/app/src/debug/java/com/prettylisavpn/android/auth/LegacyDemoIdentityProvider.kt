package com.prettylisavpn.android.auth

import android.content.ContentProvider
import android.content.ContentValues
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.os.Binder
import android.os.Bundle

/** Transition build only. The permanent private release signer is the sole reader. */
class LegacyDemoIdentityProvider : ContentProvider() {
    override fun onCreate() = true

    @Suppress("DEPRECATION")
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
        val app = requireNotNull(context)
        val manager = app.packageManager
        val uid = Binder.getCallingUid()
        val trusted = manager.getPackagesForUid(uid).orEmpty().any { name ->
            if (name != RELEASE_PACKAGE) false else {
                val info = manager.getPackageInfo(name, PackageManager.GET_SIGNATURES)
                info.applicationInfo?.uid == uid && info.signatures?.singleOrNull()?.let {
                    permittedDemoBridgeCaller(name, certificateDigest(it.toByteArray()))
                } == true
            }
        }
        if (!trusted || method != "device-key") throw SecurityException("DEMO_BRIDGE_DENIED")
        val identity = Binder.clearCallingIdentity()
        return try { Bundle().apply { putString("device_key", demoDeviceKey(app)) } }
        finally { Binder.restoreCallingIdentity(identity) }
    }
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = throw SecurityException("DEMO_BRIDGE_DENIED")
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = throw SecurityException("DEMO_BRIDGE_DENIED")
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = throw SecurityException("DEMO_BRIDGE_DENIED")
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = throw SecurityException("DEMO_BRIDGE_DENIED")
}
