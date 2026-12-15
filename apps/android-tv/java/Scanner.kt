package com.prettylisavpn.android.ui

/** The television displays a challenge and never requests camera access. */
@androidx.compose.runtime.Composable
internal fun rememberCameraScan(result: (String?) -> Unit): (() -> Unit)? = null
