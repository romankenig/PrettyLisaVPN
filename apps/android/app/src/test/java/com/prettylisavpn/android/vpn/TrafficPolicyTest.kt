package com.prettylisavpn.android.vpn

import org.junit.Assert.*
import org.junit.Test
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.flow.MutableStateFlow

class TrafficPolicyTest {
    @Test fun automaticRouteDefaultsOnAndPersistsExplicitOptOut() {
        var disk: String? = """{"mode":"all","include":{"services":[],"masks":[]},"exclude":{"services":[],"masks":[]}}"""
        val store = TrafficPreference({ disk }, { disk = it })
        assertTrue(store.current().policy().automatic_route)
        store.save(store.current().copy(automatic_route = false))
        assertFalse(TrafficPreference({ disk }).current().policy().automatic_route)
        assertFalse(routingForPlan(true, store.current().copy(mode = "include")).automatic_route)
        assertEquals("all", routingForPlan(true, store.current().copy(mode = "include")).mode)
        assertTrue(TrafficSelection().policy().automatic_route)
    }
    @Test fun selectionAnalyticsContainsConfiguredRulesOnly() {
        val selection = TrafficSelection("include", TrafficList(masks = listOf("*.Example.com", "*.example.com")), TrafficList(masks = listOf("private.example.org")))
        assertEquals(mapOf("service_ids" to emptyList<String>(), "custom_rules" to listOf("*.example.com")), selection.analytics("include"))
        assertEquals(emptyMap<String, Any>(), selection.analytics("all"))
        assertEquals(emptyMap<String, Any>(), selection.analytics("exclude"))
    }

    @Test fun newDeviceDefaultsWaitForCatalogAndNeverReplaceSavedChoices() {
        var disk: String? = null
        val store = TrafficPreference({ disk }, { disk = it })
        val exclusions = listOf("vk", "gosuslugi", "dzen", "ok", "mail", "yandex", "max", "ozon", "rutube", "wildberries")
        val catalog = (listOf("youtube", "telegram") + exclusions).mapIndexed { index, slug -> TrafficService("00000000-0000-4000-8000-${index.toString().padStart(12, '0')}", slug, slug, slug, listOf("$slug.example.com")) }
        assertTrue(store.current().preset_defaults)
        assertEquals(store.current(), store.current().seedDefaults(catalog.take(2)))
        assertEquals(store.current(), store.current().seedDefaults(catalog.dropLast(1)))
        val seeded = store.current().copy(mode = "include").seedDefaults(catalog)
        assertEquals(listOf("youtube", "telegram"), seeded.include.services.map { it.slug })
        assertEquals(exclusions, seeded.exclude.services.map { it.slug })
        store.save(seeded)
        assertEquals(seeded, TrafficPreference({ disk }).current())
        val cleared = seeded.copy(include = TrafficList(), exclude = TrafficList())
        store.save(cleared)
        assertEquals(cleared, TrafficPreference({ disk }).current().seedDefaults(catalog))
        val customized = seeded.copy(exclude = TrafficList(seeded.exclude.services.take(1), listOf("custom.example.com")))
        store.save(customized)
        assertEquals(customized, TrafficPreference({ disk }).current().seedDefaults(catalog.reversed()))
        disk = """{"mode":"all","include":{"services":[],"masks":[]},"exclude":{"services":[],"masks":[]}}"""
        assertEquals(TrafficSelection(), TrafficPreference({ disk }).current().seedDefaults(catalog))
    }
    @Test fun expandedPresetsAndManualMasksFitBothSavedModes() {
        val services = List(12) { i -> TrafficService("00000000-0000-4000-8000-${i.toString().padStart(12, '0')}", "service-$i", "Service $i", "generic", List(64) { j -> "s$i-$j.example.com" }) }
        val masks = List(256) { "m$it.example.com" }
        val list = TrafficList(services, masks)
        val value = TrafficSelection("include", list, list)
        var disk: String? = null
        TrafficPreference({ disk }, { disk = it }).save(value)
        val restored = TrafficPreference({ disk }).current()
        for (mode in listOf("include", "exclude")) assertEquals(1024, restored.copy(mode = mode).policy().domains.size)
        assertTrue(runCatching { value.copy(include = list.copy(masks = masks + "extra.com")).policy() }.isFailure)
        val extra = services.first().copy(id = "00000000-0000-4000-8000-999999999999", domains = listOf("extra.com"))
        assertTrue(runCatching { value.copy(include = list.copy(services = services + extra)).policy() }.isFailure)
    }
    @Test fun serviceNetworksPersistIndependentlyAndRejectUnsafeRanges() {
        val service = TrafficService("6cbb9213-108e-5bf7-b4f9-5f10a42d2b0c", "telegram", "Telegram", "telegram", listOf("telegram.org"), ipv4_cidrs = listOf("91.108.4.0/22"))
        val value = TrafficSelection("include", TrafficList(services = listOf(service)))
        var raw: String? = null
        TrafficPreference({ raw }, { raw = it }).save(value)
        assertEquals(service.ipv4_cidrs, TrafficPreference({ raw }).current().policy().ipv4_cidrs)
        assertTrue(value.copy(mode = "exclude").policy().ipv4_cidrs.isEmpty())
        assertTrue(value.copy(mode = "all").policy().ipv4_cidrs.isEmpty())
        for (cidr in listOf("91.108.4.1/22", "91.108.4.0", "091.108.4.0/22", "0.0.0.0/0", "127.0.0.1/32", "10.0.0.0/8", "100.64.0.0/10", "198.18.0.0/15", "198.0.0.0/8", "224.0.0.0/4", "2001:b28:f23d::/48")) {
            assertTrue(runCatching { normalizeServiceNetwork(cidr) }.isFailure)
        }
        assertTrue(runCatching { validateTrafficServices(listOf(service.copy(ipv4_cidrs = List(65) { "91.108.4.0/22" }))) }.isFailure)
    }
    @Test fun categoriesRetainLegacySavedListsAndAcceptWhitelist() {
        val legacy = """{"mode":"include","include":{"services":[{"id":"0bd811da-f080-4f25-887a-67bf534ac2c6","slug":"youtube","name":"YouTube","icon":"youtube","domains":["youtube.com"]}],"masks":["ifconfig.me"]},"exclude":{"services":[],"masks":["example.com"]}}"""
        val saved = TrafficPreference({ legacy }).current()
        assertEquals(listOf("ifconfig.me", "youtube.com"), saved.policy().domains)
        assertEquals(listOf("example.com"), saved.copy(mode = "exclude").policy().domains)
        assertEquals("whitelist", validateTrafficServices(listOf(saved.include.services.single().copy(category = "whitelist"))).single().category)
        assertTrue(runCatching { validateTrafficServices(listOf(saved.include.services.single().copy(category = "unknown"))) }.isFailure)
    }
    @Test fun applyingRulesWaitsForCleanupAndNeverReconnects() = runBlocking {
        for (phase in listOf(VpnPhase.CONNECTING, VpnPhase.CONNECTED, VpnPhase.CHECKING, VpnPhase.WAITING_NETWORK, VpnPhase.RECONNECTING)) {
            val state = MutableStateFlow(VpnStatus(phase))
            var stops = 0
            val vpn = object : VpnActions {
                override val status = state
                override fun connect(country: String) { error("Unexpected reconnect") }
                override fun disconnect() { stops++; state.value = VpnStatus(VpnPhase.DISCONNECTING) }
            }
            val store = TrafficPreference()
            val operation = launch(start = CoroutineStart.UNDISPATCHED) { applyTrafficSelection(TrafficSelection("include"), store, vpn) }
            assertEquals(1, stops)
            assertEquals("all", store.current().mode)
            state.value = VpnStatus(VpnPhase.DISCONNECTED)
            operation.join()
            assertEquals("include", store.current().mode)
        }
    }
    @Test fun failedCleanupKeepsPreviousRules() = runBlocking {
        val state = MutableStateFlow(VpnStatus(VpnPhase.CONNECTED))
        val vpn = object : VpnActions {
            override val status = state
            override fun connect(country: String) { error("Unexpected reconnect") }
            override fun disconnect() { state.value = VpnStatus(VpnPhase.FAILED, VpnError.CLEANUP) }
        }
        val store = TrafficPreference()
        assertTrue(runCatching { applyTrafficSelection(TrafficSelection("include"), store, vpn) }.isFailure)
        assertEquals("all", store.current().mode)
    }
    @Test fun explicitSaveRefreshesOnlySelectedPresetsAndRetainsOfflineChoices() {
        val old = TrafficService("0bd811da-f080-4f25-887a-67bf534ac2c6", "youtube", "YouTube", "youtube", listOf("youtube.com"))
        val updated = old.copy(domains = listOf("youtube.com", "*.googlevideo.com"))
        val value = TrafficSelection(include = TrafficList(services = listOf(old), masks = listOf("manual.example.com")))
        assertEquals(listOf(old), value.refreshServices(emptyList()).include.services)
        assertEquals(listOf(updated), value.refreshServices(listOf(updated)).include.services)
        assertEquals(listOf(old), value.include.services)
        assertEquals(TrafficList(), value.refreshServices(listOf(updated)).exclude)
        assertEquals(listOf("manual.example.com"), value.refreshServices(listOf(updated)).include.masks)
    }
    @Test fun masksAreExactOrWildcardAndNormalized() {
        assertEquals("youtube.com", normalizeTrafficMask(" YouTube.com "))
        assertEquals("*.youtube.com", normalizeTrafficMask("*.YouTube.com"))
        assertEquals("xn--e1afmkfd.xn--p1ai", normalizeTrafficMask("пример.рф"))
        listOf("https://a.com", "a.com/path", "a.com:443", "a.*.com", "*.com", "127.0.0.1", "a..com", "-a.com").forEach { mask ->
            assertTrue(mask, runCatching { normalizeTrafficMask(mask) }.isFailure)
        }
    }
    @Test fun listsRemainIndependentAcrossRestartAndModeChange() {
        var disk: String? = null
        val store = TrafficPreference({ disk }, { disk = it })
        val selection = TrafficSelection("include", TrafficList(masks = listOf("youtube.com", "*.youtube.com")), TrafficList(masks = listOf("instagram.com")))
        store.save(selection)
        assertEquals(selection, TrafficPreference({ disk }).current())
        assertEquals(listOf("youtube.com", "*.youtube.com"), selection.policy().domains)
        assertEquals(listOf("instagram.com"), selection.copy(mode = "exclude").policy().domains)
        assertTrue(selection.copy(mode = "all").policy().domains.isEmpty())
        assertTrue(runCatching { TrafficSelection("include", TrafficList(masks = (1..257).map { "s$it.example.com" })).policy() }.isFailure)
    }
}
