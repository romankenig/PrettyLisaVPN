package com.prettylisavpn.android.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import androidx.core.graphics.createBitmap
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import com.prettylisavpn.android.R
import com.prettylisavpn.android.data.Area
import com.prettylisavpn.android.data.ScreenModel

@Composable
internal fun QrImage(value: String, height: Dp = 246.dp) {
    val bitmap = remember(value) {
        val matrix = QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, 600, 600)
        val pixels = IntArray(600 * 600) { if (matrix[it % 600, it / 600]) android.graphics.Color.BLACK else android.graphics.Color.WHITE }
        createBitmap(600, 600).apply { setPixels(pixels, 0, 600, 0, 0, 600, 600) }.asImageBitmap()
    }
    Image(bitmap, "QR", Modifier.fillMaxWidth().height(height))
}

@Composable
internal fun TvLoginHeading(title: String) {
    Text(title, Modifier.fillMaxWidth(), style = MaterialTheme.typography.headlineSmall,
        color = Brand.Mercury, textAlign = TextAlign.Center)
}

@Composable
internal fun TvLogin(model: ScreenModel) {
    val sessions = model.remote ?: return
    val tr = strings()
    val state by model.state.collectAsState()
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
    var retry by remember { mutableIntStateOf(0) }
    var challenge by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(retry, state.busy, lifecycle) {
        challenge = null
        failed = false
        if (state.busy || lifecycle != Lifecycle.State.RESUMED) return@LaunchedEffect
        awaitTvApproval(
            now = android.os.SystemClock::elapsedRealtime,
            start = {
                val grant = sessions.startTv()
                TvGrant(grant.get("challenge").asString, grant.get("secret").asString)
            },
            poll = sessions::pollTv,
            display = { value -> challenge = value; failed = value == null },
        )
        challenge = null
        model.load(Area.SESSION)
    }
    PhoneScreen("tv-login") {
        TvLoginHeading(tr(R.string.tv_login_title))
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val value = challenge
            if (value != null) {
                QrImage("PrettyLisaVPN:tv:1:" + value, height = 204.dp)
                Text(value.take(8), style = MaterialTheme.typography.titleLarge)
            } else if (failed) {
                Text(tr(R.string.tv_problem), textAlign = TextAlign.Center)
                BrandActionButton(tr(R.string.ui_retry), { retry++ })
            } else {
                Box(Modifier.height(240.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = Brand.Viking)
                }
            }
        }
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            val body = MaterialTheme.typography.bodyMedium
            Text(tr(R.string.tv_instructions), style = body, textAlign = TextAlign.Center)
            Text(tr(R.string.ui_devices) + " → " + tr(R.string.tv_scan),
                style = body, fontStyle = FontStyle.Italic, textAlign = TextAlign.Center)
            Text(tr(R.string.tv_login_explanation), Modifier.padding(top = 6.dp),
                style = body, textAlign = TextAlign.Center)
        }
    }
}
