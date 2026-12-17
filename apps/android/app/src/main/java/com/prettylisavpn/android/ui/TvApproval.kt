package com.prettylisavpn.android.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.prettylisavpn.android.R
import com.prettylisavpn.android.data.ScreenModel
import kotlinx.coroutines.launch

@Composable
internal fun DevicesScanHeading(model: ScreenModel, back: () -> Unit) {
    val sessions = model.remote ?: return
    val tr = strings()
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    val scan = rememberCameraScan { raw ->
        code = raw?.let { Regex("PrettyLisaVPN:tv:1:([a-f0-9]{64})").matchEntire(it)?.groupValues?.get(1) }
        message = if (raw != null && code == null) R.string.tv_problem else 0
    } ?: return
    NavigationHeading(tr(R.string.ui_devices), back) {
        FilledTonalButton(
            onClick = scan, enabled = !busy, modifier = Modifier.testTag("scan-qr"),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
            colors = ButtonDefaults.filledTonalButtonColors(containerColor = Brand.Viking, contentColor = Brand.Black),
        ) {
            Icon(
                painterResource(R.drawable.scan_qr),
                contentDescription = null,
                modifier = Modifier.size(18.dp).testTag("scan-qr-icon"),
            )
            Spacer(Modifier.width(6.dp))
            Text(tr(R.string.tv_scan), style = MaterialTheme.typography.labelMedium)
        }
    }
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
