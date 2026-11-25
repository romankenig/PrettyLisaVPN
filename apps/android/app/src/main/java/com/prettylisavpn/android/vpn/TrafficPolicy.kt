package com.prettylisavpn.android.vpn

import com.google.gson.Gson
import java.net.IDN
import java.util.Locale
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout

data class TrafficService(val id: String, val slug: String, val name: String, val icon: String, val domains: List<String>, val category: String? = null, val ipv4_cidrs: List<String>? = null, val popularity_rank: Int? = null)
data class TrafficList(val services: List<TrafficService> = emptyList(), val masks: List<String> = emptyList())
data class TrafficSelection(val mode: String = "all", val include: TrafficList = TrafficList(), val exclude: TrafficList = TrafficList(), val preset_defaults: Boolean = false, val automatic_route: Boolean? = null)
data class RoutingPolicy(val mode: String, val domains: List<String>, val ipv4_cidrs: List<String> = emptyList(), val automatic_route: Boolean = true)

fun TrafficSelection.analytics(mode: String): Map<String, Any> = if (mode == "include") mapOf(
    "service_ids" to include.services.map { it.id }.distinct(),
    "custom_rules" to include.masks.map(::normalizeTrafficMask).distinct(),
) else emptyMap()

fun normalizeServiceNetwork(value: String): String {
    val match = Regex("([0-9]{1,3})\\.([0-9]{1,3})\\.([0-9]{1,3})\\.([0-9]{1,3})/([0-9]{1,2})").matchEntire(value)
    require(match != null)
    val octets = match.groupValues.drop(1).take(4).map(String::toLong)
    val bits = match.groupValues[5].toInt()
    require(octets.all { it in 0..255 } && bits in 8..32 && "${octets.joinToString(".")}/$bits" == value)
    val address = octets.fold(0L) { n, byte -> n * 256 + byte }
    val size = 1L shl (32 - bits)
    require(address % size == 0L)
    val end = address + size - 1
    for (cidr in listOf("0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3")) {
        val (ip, prefix) = cidr.split('/')
        val first = ip.split('.').fold(0L) { n, part -> n * 256 + part.toLong() }
        val last = first + (1L shl (32 - prefix.toInt())) - 1
        require(address > last || end < first)
    }
    return value
}

fun TrafficSelection.refreshServices(catalog: List<TrafficService>): TrafficSelection {
    fun refresh(list: TrafficList) = list.copy(services = list.services.map { saved -> catalog.find { it.id == saved.id } ?: saved })
    return copy(include = refresh(include), exclude = refresh(exclude))
}

fun TrafficSelection.seedDefaults(catalog: List<TrafficService>): TrafficSelection {
    if (!preset_defaults) return this
    val available = validateTrafficServices(catalog)
    val includeServices = listOf("youtube", "telegram").map { slug -> available.find { it.slug == slug } }
    val excludeServices = listOf("vk", "gosuslugi", "dzen", "ok", "mail", "yandex", "max", "ozon", "rutube", "wildberries")
        .map { slug -> available.find { it.slug == slug } }
    if ((includeServices + excludeServices).any { it == null }) return this
    return copy(include = TrafficList(includeServices.filterNotNull()), exclude = TrafficList(excludeServices.filterNotNull()), preset_defaults = false)
}

fun normalizeTrafficMask(input: String): String {
    val raw = input.trim().lowercase(Locale.ROOT)
    val wildcard = raw.startsWith("*.")
    val value = raw.removePrefix("*.")
    require(value.isNotEmpty() && !value.any { it.isWhitespace() || it in "/:@?#\\*%" })
    val host = IDN.toASCII(value, IDN.USE_STD3_ASCII_RULES).lowercase(Locale.ROOT)
    val parts = host.split('.')
    require(host.length <= 253 && parts.size >= 2 && parts.last().any { it in 'a'..'z' })
    require(parts.all { it.matches(Regex("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")) })
    return (if (wildcard) "*." else "") + host
}
fun validateTrafficServices(values: List<TrafficService>): List<TrafficService> {
    require(values.size <= 64 && values.map { it.id }.distinct().size == values.size)
    return values.map { value ->
        require(value.id.matches(Regex("[0-9a-f-]{36}")) && value.slug.matches(Regex("[a-z][a-z0-9-]{0,39}")) && value.icon.matches(Regex("[a-z][a-z0-9-]{0,39}")))
        require(value.category == null || value.category in setOf("popular", "whitelist"))
        require(value.popularity_rank == null || value.popularity_rank in 1..1000)
        require(value.name.length in 1..80 && value.domains.size in 1..64)
        require((value.ipv4_cidrs?.size ?: 0) <= 64)
        value.copy(domains = value.domains.map(::normalizeTrafficMask).distinct(), ipv4_cidrs = value.ipv4_cidrs?.map(::normalizeServiceNetwork)?.distinct())
    }
}
fun routingForPlan(demo: Boolean, selection: TrafficSelection): RoutingPolicy =
    if (demo) RoutingPolicy("all", emptyList(), automatic_route = selection.automatic_route != false) else selection.policy()

fun TrafficSelection.policy(): RoutingPolicy {
    require(mode in setOf("all", "include", "exclude"))
    if (mode == "all") return RoutingPolicy(mode, emptyList(), automatic_route = automatic_route != false)
    val list = if (mode == "include") include else exclude
    require(list.masks.size <= 256)
    val domains = (list.masks.map(::normalizeTrafficMask) + validateTrafficServices(list.services).flatMap { it.domains }).distinct()
    require(domains.size <= 1024)
    val networks = validateTrafficServices(list.services).flatMap { it.ipv4_cidrs ?: emptyList() }.distinct()
    require(networks.size <= 256)
    return RoutingPolicy(mode, domains, networks, automatic_route != false)
}
class TrafficPreference(read: () -> String? = { null }, private val write: (String) -> Unit = {}) {
    private val gson = Gson()
    private fun checked(value: TrafficSelection): TrafficSelection {
        value.policy(); value.copy(mode = "include").policy(); value.copy(mode = "exclude").policy()
        return value
    }
    private val mutable = MutableStateFlow(runCatching { read()?.let { checked(gson.fromJson(it, TrafficSelection::class.java)) } }.getOrNull() ?: TrafficSelection(preset_defaults = true))
    val selected = mutable.asStateFlow()
    fun current() = mutable.value
    fun save(value: TrafficSelection) { checked(value); write(gson.toJson(value)); mutable.value = value }
}

/** Saving never reconnects and cannot commit rules before confirmed cleanup. */
suspend fun applyTrafficSelection(next: TrafficSelection, store: TrafficPreference, vpn: VpnActions?) {
    next.policy(); next.copy(mode = "include").policy(); next.copy(mode = "exclude").policy()
    if (vpn != null && vpn.status.value.phase != VpnPhase.DISCONNECTED) {
        vpn.disconnect()
        val stopped = withTimeout(45_000) { vpn.status.first { it.phase == VpnPhase.DISCONNECTED || it.phase == VpnPhase.FAILED } }
        check(stopped.phase == VpnPhase.DISCONNECTED && stopped.error != VpnError.CLEANUP)
    }
    store.save(next)
}
