package com.prettylisavpn.android.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.runtime.Composable
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions

@Composable
internal fun rememberCameraScan(result: (String?) -> Unit): (() -> Unit)? {
    val scanner = rememberLauncherForActivityResult(ScanContract()) { result(it.contents) }
    return {
        scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setOrientationLocked(true).setBeepEnabled(false).setBarcodeImageEnabled(false))
    }
}
