package com.prettylisavpn.android.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.material3.*
import androidx.compose.runtime.*
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.prettylisavpn.android.R
import com.prettylisavpn.android.data.ScreenModel
import kotlinx.coroutines.launch

@Composable
internal fun Scanner(model: ScreenModel) {
    val sessions = model.remote ?: return
    val tr = strings()
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    val scanner = rememberLauncherForActivityResult(ScanContract()) { result ->
        val raw = result.contents
        code = raw?.let { Regex("PrettyLisaVPN:tv:1:([a-f0-9]{64})").matchEntire(it)?.groupValues?.get(1) }
        message = if (code == null) R.string.tv_problem else 0
    }
    BrandActionButton(tr(R.string.tv_scan), {
        scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setBeepEnabled(false).setBarcodeImageEnabled(false))
    }, enabled = !busy)
    if (message != 0) Text(tr(message))
    code?.let { value ->
        AlertDialog(onDismissRequest = { code = null }, title = { Text("Android TV · " + value.take(8)) },
            text = { Text(tr(R.string.tv_confirm)) },
            dismissButton = { TextButton({ code = null }) { Text(tr(R.string.ui_cancel)) } },
            confirmButton = { TextButton({
                code = null
                busy = true
                scope.launch {
                    message = try {
                        check(sessions.remote("auth/tv/approve", mapOf("challenge" to value)).get("approved").asBoolean)
                        R.string.tv_done
                    } catch (_: Exception) { R.string.tv_problem }
                    busy = false
                }
            }) { Text(tr(R.string.ui_sign_in)) } })
    }
}
