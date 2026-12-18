package com.prettylisavpn.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

@Composable
internal fun TvNavigation(route: String, navigate: (Destination) -> Unit) {
    val section = when (route) {
        "SUBSCRIPTION", "DEVICES", "ADVANCED" -> Destination.SETTINGS.name
        "SUPPORT" -> Destination.ABOUT.name
        else -> route
    }
    Column(
        Modifier.width(208.dp).verticalScroll(rememberScrollState()).selectableGroup().padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Destination.entries.forEach { destination ->
            val selected = section == destination.name
            var focused by remember { mutableStateOf(false) }
            val shape = MaterialTheme.shapes.medium
            val tint = if (selected) Brand.Viking else Brand.Mercury
            Row(
                Modifier.fillMaxWidth().heightIn(min = 52.dp)
                    .clip(shape)
                    .background(if (selected) Brand.Christalle else Color.Transparent)
                    .then(if (focused) Modifier.border(2.dp, Brand.Mercury, shape) else Modifier)
                    .onFocusChanged { focused = it.isFocused }
                    .selectable(selected, role = Role.Tab, onClick = { navigate(destination) })
                    .testTag("tv-tab-${destination.name}")
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(destination.icon, null, Modifier.size(24.dp), tint = tint)
                Text(appString(destination.label), Modifier.weight(1f), color = tint,
                    style = MaterialTheme.typography.titleSmall)
            }
        }
    }
}
