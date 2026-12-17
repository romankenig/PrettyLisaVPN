package com.prettylisavpn.android.data

import com.prettylisavpn.android.BuildConfig

import com.google.gson.*
import com.prettylisavpn.android.auth.AuthFailure
import com.prettylisavpn.android.auth.HttpAuthApi
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.time.Instant
import java.util.UUID
import okio.buffer

val routeIds = setOf("MIR", "BANK_CARD", "ALIPAY_WECHAT", "CRYPTO")
val billingActions = setOf("SUBSCRIBE", "RENEW", "CHANGE_METHOD", "CANCEL")
data class OfferPrice(val amount: Long, val original: Long? = null)
data class AccountOffer(val id: String, val prices: Map<String, OfferPrice>)
data class PackagePrice(val price: OfferPrice, val monthly: Long?)
data class NativeCard(
    val id: String, val titles: Map<String, String>, val amount: Long, val currency: String,
    val recommended: Boolean, val term: Int = 0, val original: Long? = null,
    val monthly: Long? = null, val usdPreview: PackagePrice? = null,
)
data class BillingOverview(
    val revision: String, val mode: String, val available: Boolean, val plan: String,
    val status: String, val paidUntil: String?, val autoRenew: Boolean,
    val method: String?, val currentPrice: String?, val routes: List<PaymentRoute>,
    val offers: List<AccountOffer>, val actions: Set<String>, val pendingId: String?,
    val nextChargeAt: String? = null, val nextChargePrice: String? = null,
    val newContractRequired: Boolean = false,
    val methodKind: String? = null,
    val cards: List<NativeCard> = emptyList(),
) {
    fun permits(action: String) = mode == "LIVE" && available && routes.map { it.id }.toSet() == routeIds && action in actions && pendingId == null
}
data class BillingIntent(val request_id: String, val action: String, val expected_revision: String, val offer_id: String?, val payment_route: String?, val currency: String)
data class OperationReceipt(val id: String, val status: String, val redirect: String? = null)
data class SupportUpload(val media: String, val base64: String) {
    fun bytes(): ByteArray = java.util.Base64.getDecoder().decode(base64)
    override fun toString() = "SupportUpload([redacted])"
}
data class SupportSubmission(val requestId: String, val subject: String, val description: String, val email: String, val uploads: List<SupportUpload>, val diagnostics: JsonObject? = null) {
    override fun toString() = "SupportSubmission([redacted])"
}
data class SupportReceipt(val id: String, val status: String)
/** Display fallback only. A real purchase always obtains a fresh server quote. */
fun referenceOffers() = listOf(AccountOffer("reference", mapOf("RUB" to OfferPrice(39900,49900), "USD" to OfferPrice(500,700))))

interface AccountApi {
    suspend fun catalog(): List<AccountOffer> = referenceOffers()
    suspend fun trafficServices(token: String): List<com.prettylisavpn.android.vpn.TrafficService> = emptyList()
    suspend fun countries(token: String): List<Country> = emptyList()
    suspend fun locations(token: String): LocationOptions = LocationOptions(countries(token))
    suspend fun supportSubmit(token: String, report: SupportSubmission, progress: (Long, Long) -> Unit): SupportReceipt = supportSubmit(token, report)
    suspend fun devices(token: String): List<Device>
    suspend fun activateDevice(token: String): Device = throw AuthFailure("service_unavailable")
    suspend fun revoke(token: String, id: String): Device
    suspend fun replaceDevice(token: String, id: String): Device = throw AuthFailure("service_unavailable")
    suspend fun messages(token: String): List<AccountMessage>
    suspend fun targetAction(token: String, id: String, revision: Int, kind: String) {}
    suspend fun acknowledge(token: String, id: String, revision: Int)
    suspend fun billingPortal(token: String, language: String = "en", initialCountry: String? = null, card: String? = null): String = throw AuthFailure("BILLING_UNAVAILABLE")
    suspend fun overview(token: String): BillingOverview
    suspend fun start(token: String, intent: BillingIntent): OperationReceipt
    suspend fun operation(token: String, id: String): OperationReceipt
    suspend fun supportStatus(token: String, id: String): SupportReceipt?
    suspend fun supportSubmit(token: String, report: SupportSubmission): SupportReceipt
}

/** Strict transport projection: unknown account fields are tolerated, invalid capabilities fail closed. */
class HttpAccountApi(private val http: HttpAuthApi, private val version: String, private val messageLanguage: () -> String = { "en" }) : AccountApi {
    private var lastCatalog: List<AccountOffer> = referenceOffers()
    private fun price(p: JsonObject): OfferPrice {
        val amount = p.get("amount_minor").asBigDecimal.longValueExact(); require(amount in 1..1_000_000_000_000)
        val original = p.get("original_amount_minor")?.takeUnless { it.isJsonNull }?.asBigDecimal?.longValueExact()
        require(original == null || original > amount); return OfferPrice(amount, original)
    }
    private fun offers(v: JsonObject): List<AccountOffer> = v.getAsJsonArray("offers").map { item ->
        val offer = item.asJsonObject
        require(offer.text("plan") == "PREMIUM" && offer.text("period") == "MONTH")
        AccountOffer(uuid(offer.text("id")), setOf("RUB", "USD").associateWith { price(offer.getAsJsonObject("prices").getAsJsonObject(it)) })
    }.also { require(it.map { offer -> offer.id }.distinct().size == it.size) }
    override suspend fun catalog(): List<AccountOffer> = try {
        val raw = http.request("billing/catalog") // Public prices; never send guest credentials.
        parse { offers(raw.asJsonObject).also { require(it.isNotEmpty()) } }.also { lastCatalog = it }
    } catch (e: kotlinx.coroutines.CancellationException) { throw e }
    catch (_: Exception) { lastCatalog }

    override suspend fun trafficServices(token: String): List<com.prettylisavpn.android.vpn.TrafficService> {
        val raw = json("vpn/traffic/services", token)
        return parse {
            val values = raw.asJsonObject.getAsJsonArray("services").map {
                gson.fromJson(it, com.prettylisavpn.android.vpn.TrafficService::class.java)
            }
            com.prettylisavpn.android.vpn.validateTrafficServices(values)
        }
    }
    private val gson = GsonBuilder().serializeNulls().create()
    private fun JsonObject.text(key: String) = get(key)?.takeUnless { it.isJsonNull }?.asString ?: throw AuthFailure("invalid_response")
    private fun JsonObject.optional(key: String) = get(key)?.takeUnless { it.isJsonNull }?.asString
    private fun JsonObject.flag(key: String, default: Boolean? = null): Boolean {
        val value = get(key) ?: return default ?: throw AuthFailure("invalid_response")
        require(value.isJsonPrimitive && value.asJsonPrimitive.isBoolean); return value.asBoolean
    }
    private fun uuid(value: String) = value.also { UUID.fromString(it) }
    private fun date(value: String?) = value?.also { Instant.parse(it) }
    private fun <T> parse(block: () -> T): T = try { block() } catch (_: Exception) { throw AuthFailure("invalid_response") }
    private suspend fun json(path: String, token: String, body: Any? = null, method: String = if (body == null) "GET" else "POST", query: Map<String,String> = emptyMap()) =
        http.request(path, method, body?.let { gson.toJson(it).toRequestBody("application/json".toMediaType()) }, token, query)
    private fun device(v: JsonObject) = Device(uuid(v.text("id")), v.text("device_name"), v.flag("is_current"), date(v.text("created_at"))!!, date(v.optional("last_login_at")), v.text("status").also { require(it in setOf("ACTIVE", "PENDING", "REVOKED")) } == "ACTIVE", v.text("status") == "PENDING", v.optional("platform"))
    override suspend fun activateDevice(token: String): Device {
        val raw = json("devices/activate", token, emptyMap<String, String>())
        return parse { device(raw.asJsonObject).also { require(it.active && it.current) } }
    }
    override suspend fun countries(token: String): List<Country> = locations(token).countries
    override suspend fun locations(token: String): LocationOptions {
        val raw = json("vpn/countries", token)
        return parse {
            val auto = raw.asJsonObject.getAsJsonObject("autopilot")
            val autoQuality = auto.get("quality").asBigDecimal.intValueExact().also { require(it in 0..100) }
            require(auto.flag("available") == (autoQuality > 0))
            val countries = raw.asJsonObject.getAsJsonArray("countries").map {
                val v = it.asJsonObject
                val code = v.text("country_code").also { c -> require(c.matches(Regex("[A-Z]{2}"))) }
                val quality = v.get("quality").asBigDecimal.intValueExact().also { q -> require(q in 0..100) }
                val available = v.flag("available").also { a -> require(a == (quality > 0)) }
                Country(code, code, quality.toString(), available)
            }.also { require(it.map { c -> c.code }.distinct().size == it.size) }
            LocationOptions(countries, autoQuality)
        }
    }
    override suspend fun devices(token: String): List<Device> { val v = json("devices", token); return parse { v.asJsonArray.map { device(it.asJsonObject) }.also { require(it.map { d -> d.id }.distinct().size == it.size) } } }
    override suspend fun revoke(token: String, id: String): Device {
        uuid(id); val v = json("devices/$id", token, method = "DELETE")
        return parse { val o = v.asJsonObject; require(o.text("status") == "revoked"); device(o.getAsJsonObject("device")).also { require(it.id == id && !it.active) } }
    }
    override suspend fun replaceDevice(token: String, id: String): Device {
        uuid(id)
        val raw = json("devices/$id/replace", token, mapOf("confirm_same_device" to true))
        return parse { device(raw.asJsonObject).also { require(it.active && it.current) } }
    }
    override suspend fun messages(token: String): List<AccountMessage> {
        val context = mapOf("platform" to if (com.prettylisavpn.android.BuildConfig.TELEVISION) "ANDROID_TV" else "ANDROID", "app_version" to version, "locale" to messageLanguage(), "schema_version" to "2")
        val v = try { json("messages", token, query = context) } catch (failure: AuthFailure) {
            if (failure.code != "MESSAGE_SCHEMA_UNSUPPORTED") throw failure
            json("messages", token, query = context + ("schema_version" to "1"))
        }
        return parse {
            val o = v.asJsonObject; val schema = o.get("schema_version").asInt; require(schema in 1..2)
            o.getAsJsonArray("messages").also { require(it.size() <= 10) }.map { raw ->
                val m = raw.asJsonObject; val action = m.get("primary_action")?.takeUnless { it.isJsonNull }?.asJsonObject
                val mode = if (schema == 2) MessageDismissalMode.valueOf(m.text("dismissal_mode")).also { require(it != MessageDismissalMode.LEGACY) } else MessageDismissalMode.LEGACY
                val links = if (schema == 2) m.getAsJsonArray("links").also { require(it.size() <= 4) }.map { link ->
                    val item = link.asJsonObject
                    MessageLink(item.text("label").also { require(it.length <= 60) }, item.text("url").also { require(validMessageUrl(it)) })
                } else emptyList()
                require(mode != MessageDismissalMode.REQUIRE_LINK || links.isNotEmpty())
                require(mode in listOf(MessageDismissalMode.ONCE, MessageDismissalMode.LEGACY) || action == null)
                val blocks = m.getAsJsonArray("blocks").map { b ->
                    val block = b.asJsonObject
                    when (block.text("type")) {
                        "paragraph" -> block.text("text")
                        "list" -> block.getAsJsonArray("items").joinToString("\n") { "• ${it.asString}" }
                        else -> m.text("fallback_text")
                    }
                }.joinToString("\n\n")
                AccountMessage(uuid(m.text("id")), m.get("revision").asBigDecimal.intValueExact().also { require(it > 0) }, m.text("title"), blocks,
                    when (action?.optional("type")) { "OPEN_SUBSCRIPTION" -> "SUBSCRIPTION"; "OPEN_SETTINGS" -> "SETTINGS"; "OPEN_ABOUT" -> "ABOUT"; else -> null },
                    action?.optional("label"), m.optional("dismiss_label") ?: "understood", date(m.optional("expires_at")), mode, links)
            }.also { require(it.map { m -> m.id }.distinct().size == it.size) }
        }
    }
    override suspend fun targetAction(token: String, id: String, revision: Int, kind: String) {
        uuid(id); require(kind in listOf("LINK", "PRIMARY"))
        val raw = json("messages/$id/actions", token, mapOf("revision" to revision, "kind" to kind))
        parse { val v = raw.asJsonObject; require(v.text("id") == id && v.get("revision").asBigDecimal.intValueExact() == revision && v.flag("acted")) }
    }
    override suspend fun acknowledge(token: String, id: String, revision: Int) {
        uuid(id); val raw = json("messages/$id/acknowledgements", token, mapOf("revision" to revision))
        parse { val v = raw.asJsonObject; require(v.text("id") == id && v.get("revision").asBigDecimal.intValueExact() == revision && v.flag("acknowledged")) }
    }
    override suspend fun billingPortal(token: String, language: String, initialCountry: String?, card: String?): String {
        val raw = json("billing/portal", token, mapOf("language" to language, "initial_country" to initialCountry) + if (card == null) emptyMap() else mapOf("card" to card))
        return parse { raw.asJsonObject.text("url").also { require(validBillingPortal(it)) } }
    }
    override suspend fun overview(token: String): BillingOverview {
        val raw = json("billing/overview", token)
        return parse {
            val v = raw.asJsonObject
            val mode = (v.optional("provider_mode") ?: "DISABLED").also { require(it in setOf("DISABLED", "SANDBOX", "LIVE")) }
            val routes = v.getAsJsonArray("payment_routes")?.map { item ->
                val r = item.asJsonObject; val id = r.text("id"); require(id in routeIds)
                fun currencies(key: String): Set<String> { val a = r.getAsJsonArray(key).map { it.asString }; require(a.distinct().size == a.size && a.all { it in setOf("RUB", "USD") }); return a.toSet() }
                val allowed = currencies("currencies"); val recurring = currencies("recurring_currencies")
                require(allowed.containsAll(recurring) && (id !in setOf("CRYPTO", "ALIPAY_WECHAT") || recurring.isEmpty()))
                PaymentRoute(id, id, allowed, recurring)
            } ?: emptyList()
            require(routes.isEmpty() || (routes.size == 4 && routes.map { it.id }.toSet() == routeIds))
            val offers = offers(v)
            val actions = v.getAsJsonArray("actions").map { it.asString }.toSet(); require(billingActions.containsAll(actions))
            val plan = v.text("plan").also { require(it in setOf("FREE", "PREMIUM", "PLATINUM")) }
            val status = v.text("status").also { require(it in setOf("FREE", "ACTIVE", "CANCELED", "EXPIRED")) }
            val paid = date(v.optional("paid_until")); val renew = v.flag("auto_renew")
            require(status !in setOf("ACTIVE", "CANCELED") || paid != null)
            require(!renew || status !in setOf("FREE", "CANCELED"))
            val method = v.get("payment_method")?.takeUnless { it.isJsonNull }?.asJsonObject?.let { m ->
                val label = m.text("label").also { require(it.count(Char::isDigit) <= 4) }
                val kind = m.optional("kind") ?: "UNKNOWN"
                require(kind in setOf("CARD", "SBP", "UNKNOWN"))
                if (kind == "CARD") {
                    val last4 = m.text("card_last4").also { require(it.matches(Regex("[0-9]{4}"))) }
                    val brand = mapOf("visa" to "Visa", "mastercard" to "Mastercard", "mir" to "МИР", "unknown" to "")
                    val name = brand[m.text("card_brand")] ?: throw AuthFailure("invalid_response")
                    "$name •••• $last4".trim()
                } else {
                    require(m.optional("card_last4") == null && m.optional("card_brand") == null)
                    label
                }
            }
            require(status != "CANCELED" || (!renew && method == null))
            val current = v.get("current_price")?.takeUnless { it.isJsonNull }?.asJsonObject?.let { p ->
                val currency = p.text("currency"); require(currency in setOf("RUB", "USD")); "$currency ${java.math.BigDecimal.valueOf(price(p).amount, 2).toPlainString()}"
            }
            val nextAt = date(v.optional("next_charge_at"))
            val nextPrice = v.get("next_charge_price")?.takeUnless { it.isJsonNull }?.asJsonObject?.let { p ->
                val currency = p.text("currency"); require(currency in setOf("RUB", "USD"))
                "$currency ${java.math.BigDecimal.valueOf(price(p).amount, 2).toPlainString()}"
            }
            require((nextAt == null && nextPrice == null) || (nextAt != null && nextPrice != null && renew && method != null && nextPrice == current))
            val cards = v.getAsJsonArray("cards")?.map { rawCard ->
                val item = rawCard.asJsonObject
                val id = item.text("id")
                val currency = item.text("currency")
                val amount = price(item).amount
                require(currency in setOf("RUB", "USD") && id.endsWith(".$amount.$currency"))
                val titles = item.getAsJsonObject("titles").entrySet().associate { it.key to it.value.asString }
                require(!titles["en"].isNullOrBlank())
                fun monthly(value: JsonObject) = value.get("monthly_minor")?.takeUnless { it.isJsonNull }
                    ?.asBigDecimal?.longValueExact()?.also { require(it in 1..1_000_000_000_000) }
                val usd = item.get("usd_preview")?.takeUnless { it.isJsonNull }?.asJsonObject?.let {
                    require(currency == "RUB")
                    PackagePrice(price(it), monthly(it))
                }
                NativeCard(id, titles, amount, currency, item.flag("recommended", false),
                    item.get("term")?.asBigDecimal?.intValueExact() ?: 0, price(item).original, monthly(item), usd)
            }.orEmpty()
            BillingOverview(v.text("revision").also { require(it.isNotBlank() && it.length <= 128) }, mode, v.flag("payment_operations_available", false), plan, status, paid, renew, method, current, routes, offers, actions, v.optional("pending_operation_id")?.let(::uuid), nextAt, nextPrice, v.flag("new_contract_required", plan != "PREMIUM"), v.get("payment_method")?.takeUnless { it.isJsonNull }?.asJsonObject?.optional("kind"), cards)
        }
    }
    private fun operation(raw: JsonElement) = parse { val o = raw.asJsonObject
        OperationReceipt(uuid(o.text("id")), o.text("status").also { require(it in setOf("PENDING", "SUCCEEDED", "FAILED", "CANCELED")) }, o.optional("redirect_url"))
    }
    override suspend fun start(token: String, intent: BillingIntent) = operation(json("billing/operations", token, intent))
    override suspend fun operation(token: String, id: String): OperationReceipt { uuid(id); return operation(json("billing/operations/$id", token)).also { require(it.id == id) } }
    private fun support(raw: JsonElement, id: String) = parse { val v = raw.asJsonObject
        SupportReceipt(v.text("request_id").also { require(it == id) }, v.text("status").also { require(it in setOf("ACCEPTED", "RETRYING", "SENT", "FAILED", "EXPIRED")) })
    }
    override suspend fun supportStatus(token: String, id: String): SupportReceipt? {
        uuid(id); return try { support(json("support/requests/$id", token), id) } catch (e: AuthFailure) { if (e.code == "SUPPORT_NOT_FOUND") null else throw e }
    }
    override suspend fun supportSubmit(token: String, report: SupportSubmission): SupportReceipt = supportSubmit(token, report) { _, _ -> }
    override suspend fun supportSubmit(token: String, report: SupportSubmission, progress: (Long, Long) -> Unit): SupportReceipt {
        val value = mapOf("request_id" to report.requestId, "subject" to report.subject, "description" to report.description, "reply_email" to report.email, "diagnostics" to report.diagnostics)
        val form = MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("report", gson.toJson(value)).apply {
            report.uploads.forEachIndexed { i, upload -> addFormDataPart("screenshots", "screenshot-${i+1}", upload.bytes().toRequestBody(upload.media.toMediaType())) }
        }.build()
        return support(http.request("support/requests", "POST", ProgressBody(form, progress), token), report.requestId)
    }
}

/** Reports bytes actually written, including multipart metadata; no content is logged. */
private class ProgressBody(private val body: okhttp3.RequestBody, private val progress: (Long, Long) -> Unit) : okhttp3.RequestBody() {
    override fun contentType() = body.contentType()
    override fun contentLength() = body.contentLength()
    override fun writeTo(sink: okio.BufferedSink) {
        val total = contentLength()
        var written = 0L
        progress(0, total)
        val counting = object : okio.ForwardingSink(sink) {
            override fun write(source: okio.Buffer, byteCount: Long) {
                super.write(source, byteCount)
                written += byteCount
                progress(written, total)
            }
        }.buffer()
        body.writeTo(counting)
        counting.flush()
    }
}

fun validBillingPortal(value: String): Boolean = Regex(Regex.escape(BuildConfig.WEBSITE_BASE_URL) + "/account/#handoff=[A-Za-z0-9_-]{43}").matches(value)
