package com.prettylisavpn.android

import com.google.gson.Gson
import com.prettylisavpn.android.data.report
import com.prettylisavpn.android.vpn.TrafficList
import com.prettylisavpn.android.vpn.TrafficSelection
import org.junit.Assert.*
import org.junit.Test

class RemoteTest {
    @Test fun onlyCatalogIdsAreShared() {
        val local = TrafficSelection(include = TrafficList(masks = listOf("private.example")))
        val report = local.report(listOf("wireguard"))
        assertFalse(Gson().toJson(report).contains("private.example"))
        assertEquals(local.include, report.resolve(local, emptyList()).include)
        assertTrue(runCatching { report.copy(include = listOf("missing")).resolve(local, emptyList()) }.isFailure)
    }
}
