package com.prettylisavpn.android.data

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.prettylisavpn.android.vpn.*

internal data class RemoteRules(
    val mode: String,
    val include: List<String>,
    val exclude: List<String>,
    val automatic: Boolean,
    val methods: List<String>,
) {
    fun resolve(local: TrafficSelection, catalog: List<TrafficService>): TrafficSelection {
        fun lookup(ids: List<String>) = ids.map { id -> catalog.single { it.id == id } }
        return local.copy(mode = mode, automatic_route = automatic, preset_defaults = false,
            include = local.include.copy(services = lookup(include)),
            exclude = local.exclude.copy(services = lookup(exclude))).also { it.policy() }
    }
}

internal fun TrafficSelection.report(methods: List<String>?) = RemoteRules(
    mode, include.services.map { it.id }, exclude.services.map { it.id }, automatic_route != false, methods.orEmpty()
)

internal fun JsonObject.rules() = Gson().fromJson(get("rules"), RemoteRules::class.java)
