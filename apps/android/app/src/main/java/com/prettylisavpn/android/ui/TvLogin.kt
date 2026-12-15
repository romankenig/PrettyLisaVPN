package com.prettylisavpn.android.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import com.prettylisavpn.android.R
import com.prettylisavpn.android.data.Area
import com.prettylisavpn.android.data.ScreenModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

@Composable
internal fun QrImage(value: String) {
    val bitmap = remember(value) {
        val matrix = QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, 600, 600)
        val pixels = IntArray(600 * 600) { if (matrix[it % 600, it / 600]) android.graphics.Color.BLACK else android.graphics.Color.WHITE }
        createBitmap(600, 600).apply { setPixels(pixels, 0, 600, 0, 0, 600, 600) }.asImageBitmap()
    }
    Image(bitmap, "QR", Modifier.fillMaxWidth().height(246.dp))
}

@Composable
internal fun TvLogin(model: ScreenModel) {
    val sessions = model.remote ?: return
    val tr = strings()
    var retry by remember { mutableIntStateOf(0) }
    var challenge by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    val state by model.state.collectAsState()
    LaunchedEffect(retry, state.busy) {
        challenge = null
        if (state.busy) return@LaunchedEffect
        failed = false
        try {
            val grant = sessions.startTv()
            challenge = grant.get("challenge").asString
            repeat(60) {
                delay(2000)
                if (sessions.pollTv(grant.get("secret").asString)) {
                    model.load(Area.SESSION)
                    return@LaunchedEffect
                }
            }
        } catch (cancel: CancellationException) { throw cancel }
        catch (_: Exception) { /* Never display a raw pairing response. */ }
        challenge = null
        failed = true
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(tr(R.string.tv_instructions), style = MaterialTheme.typography.titleMedium)
        challenge?.let {
            QrImage("PrettyLisaVPN:tv:1:" + it)
            Text(it.take(8), style = MaterialTheme.typography.headlineMedium)
        }
        if (failed) {
            Text(tr(R.string.tv_problem))
            BrandActionButton(tr(R.string.ui_retry), { retry++ })
        }
    }
}
