package com.prettylisavpn.android

import androidx.compose.ui.test.*
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.prettylisavpn.android.auth.*
import com.prettylisavpn.android.data.*
import java.io.File
import androidx.activity.compose.setContent
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AccountScreensTest {
    @get:Rule val compose=createAndroidComposeRule<MainActivity>()
    private val owner="30000000-0000-0000-0000-000000000001"
    private val device="30000000-0000-0000-0000-000000000002"
    private val current="30000000-0000-0000-0000-000000000004"
    private val message="30000000-0000-0000-0000-000000000003"
    private var mode="DISABLED"
    private var plan="Premium"
    private var freeSeconds=3600
    private var connections=0
    private var revision="r1"
    private var active=true
    private var limited=false
    private var limitReview=false
    private var billingFail=false
    private var packageCards = emptyList<NativeCard>()
    private var pendingPayment: String?=null
    private var renewalCanceled=false
    private var ackFail=false
    private var messages=false
    private var messageExpiry:String?=null
    private var mandatoryMessage=false
    private var messageMode=MessageDismissalMode.LEGACY
    private var starts=0
    private var portals=0
    private var portalFails=false
    private var billingReads=0
    private var offerRub=39900L
    private var lastIntent:BillingIntent?=null
    private var sends=0
    private var deviceReads=0
    private var profileReads=0
    private var countryReads=0
    private var uploadGate:kotlinx.coroutines.CompletableDeferred<Unit>?=null
    private var submitted:SupportSubmission?=null
    private var receipt:SupportReceipt?=null
    private lateinit var model:ScreenModel
    private val api=object:AuthApi {
        override suspend fun demo(deviceKey:String):Tokens { plan="Demo";return tokens() }
        override suspend fun requestOtp(email:String)=Unit
        override suspend fun verifyOtp(email:String,code:String,installationId:String,deviceName:String)=tokens()
        fun tokens()=Tokens("fake",900,Credentials(device,"fake","2030-01-01T00:00:00Z"))
        override suspend fun refresh(credentials:Credentials)=tokens()
        override suspend fun me(access:String):Profile { profileReads++; return Profile(if(plan=="Demo")"" else "screens@example.com",plan,if(limitReview)5 else if(plan=="Demo")1 else if(active)2 else 1,owner,
            if(plan in setOf("Free","Demo")) FreeTime(if(plan=="Demo")900 else freeSeconds,0,"2030-01-01T00:00:00Z",System.currentTimeMillis(),if(plan=="Demo")900 else 3600) else null, deviceLimitReached=limited) }
        override suspend fun logout(access:String)=Unit
    }
    private val accounts=object:AccountApi {
        override suspend fun trafficServices(token:String) = listOf(
            com.prettylisavpn.android.vpn.TrafficService("0bd811da-f080-4f25-887a-67bf534ac2c6", "youtube", "YouTube", "youtube", listOf("youtube.com", "*.youtube.com")),
            com.prettylisavpn.android.vpn.TrafficService("4e2b8d7c-289f-4c57-8f26-aeb680408cda", "instagram", "Instagram", "instagram", listOf("instagram.com", "*.instagram.com")))
        override suspend fun devices(token:String): List<Device> { deviceReads++; return (if(plan=="Demo")emptyList() else listOf(Device(device,"Other phone",false,"2026-10-20T00:00:00Z",null,active))) + listOf(Device(current,"Current phone",true,"2026-10-21T00:00:00Z",null,active=!limited,pending=limited)) +
            (if(limitReview)(5..8).map { Device("30000000-0000-0000-0000-00000000000$it","Existing phone $it",false,"2026-10-21T00:00:00Z",null) } else emptyList()) }
        override suspend fun revoke(token:String,id:String):Device { active=false;return devices(token).first() }
        override suspend fun activateDevice(token:String):Device {
            if(active)throw AuthFailure("device_limit_reached")
            limited=false
            return Device(current,"Current phone",true,"2026-10-21T00:00:00Z",null)
        }
        override suspend fun locations(token:String):LocationOptions { countryReads++; return LocationOptions(countries(token),80) }
        override suspend fun countries(token:String)=listOf(Country("DE","DE","80",true),Country("FR","FR","60",true))
        override suspend fun messages(token:String)=if(messages)listOf(AccountMessage(message,2,"Account notice","Synthetic test message",if(mandatoryMessage || messageMode == MessageDismissalMode.NEXT_VISIT)null else "SUBSCRIPTION",expiresAt=messageExpiry,dismissalMode=if(mandatoryMessage)MessageDismissalMode.REQUIRE_LINK else messageMode,links=listOf(MessageLink("Download update","https://prettylisavpn.com/"))))else emptyList()
        override suspend fun acknowledge(token:String,id:String,revision:Int) { if(ackFail)throw AuthFailure("offline");messages=false }
        override suspend fun overview(token:String): BillingOverview {
            billingReads++
            if(billingFail)throw AuthFailure("BILLING_UNAVAILABLE")
            val premium=plan=="Premium"
            return BillingOverview(revision,mode,true,plan.uppercase(java.util.Locale.ROOT),"ACTIVE","2030-01-01T00:00:00Z",premium,if(premium)"Test card" else null,if(premium)"RUB 100.00" else null,
                routeIds.map { PaymentRoute(it,it,if(mode=="LIVE"&&it=="MIR")setOf("RUB")else emptySet(),emptySet()) },
                listOf(AccountOffer("30000000-0000-0000-0000-000000000005",mapOf("RUB" to OfferPrice(offerRub,49900),"USD" to OfferPrice(500,700)))),
                if(premium && !renewalCanceled)billingActions else setOf("SUBSCRIBE"),pendingPayment,newContractRequired=!premium || renewalCanceled, cards=packageCards)
        }
        override suspend fun billingPortal(token:String, language:String, initialCountry:String?, card:String?):String {
            portals++;assertEquals("fake",token)
            if(portalFails)throw AuthFailure("BILLING_UNAVAILABLE")
            return "${BuildConfig.WEBSITE_BASE_URL}/account/#handoff="+"a".repeat(43)
        }
        override suspend fun start(token:String,intent:BillingIntent):OperationReceipt { starts++;lastIntent=intent;return OperationReceipt(device,"PENDING") }
        override suspend fun operation(token:String,id:String)=OperationReceipt(id,"PENDING")
        override suspend fun supportStatus(token:String,id:String)=receipt
        override suspend fun supportSubmit(token:String,report:SupportSubmission,progress:(Long,Long)->Unit):SupportReceipt {
            progress(50,100);uploadGate?.await();return supportSubmit(token,report)
        }
        override suspend fun supportSubmit(token:String,report:SupportSubmission):SupportReceipt { submitted=report;sends++;return SupportReceipt(report.requestId,"ACCEPTED").also { receipt=it } }
    }
    @Before fun launch() {
        compose.runOnUiThread { com.prettylisavpn.android.ui.PresentationStore.get(compose.activity).preference.choose(com.prettylisavpn.android.ui.AppLanguage.ENGLISH) }
        com.prettylisavpn.android.vpn.DeviceTrafficSelection.get(InstrumentationRegistry.getInstrumentation().targetContext).save(com.prettylisavpn.android.vpn.TrafficSelection())
        val vault=object:CredentialVault {
            var value:Credentials?=Credentials(device,"fake","2030-01-01T00:00:00Z")
            override fun read()=value
            override fun write(credentials:Credentials) { value=credentials }
            override fun clear() { value=null }
            override fun installationId()=owner
        }
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        compose.waitForIdle();instrumentation.waitForIdleSync();instrumentation.uiAutomation.waitForIdle(500,5_000)
        compose.waitUntil(10_000) { compose.activity.hasWindowFocus() }
        SourceFactory.sourceForTests=LiveSessionSource(SessionCoordinator(api,vault,"Test",demoIdentity={ "a".repeat(64) }),accounts,uploads={ readSupportImages(instrumentation.targetContext,it) })
        compose.runOnUiThread { compose.activity.viewModelStore.clear() };compose.activityRule.scenario.recreate()
        compose.runOnUiThread { model=compose.activity.screenModel };waitFor("live-account")
    }
    @After fun reset() {
        SourceFactory.sourceForTests=null
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        compose.runOnUiThread { com.prettylisavpn.android.ui.PresentationStore.get(context).preference.choose(com.prettylisavpn.android.ui.AppLanguage.ENGLISH) }
        com.prettylisavpn.android.vpn.DeviceTrafficSelection.get(context).save(com.prettylisavpn.android.vpn.TrafficSelection())
    }
    @Test fun billingReturnOpensSubscriptionAndReadsAccessWithoutGrantingPremium() {
        compose.waitUntil(10_000) { model.state.value.loads[Area.HOME]?.phase == LoadPhase.READY }
        val before=billingReads
        val activity=compose.activity
        val launchIntent=activity.intent
        try {
            compose.runOnUiThread {
                plan="Free"
                compose.activity.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,
                    android.net.Uri.parse("${BuildConfig.BILLING_RETURN_SCHEME}://billing/return"))
                    .setPackage(BuildConfig.APPLICATION_ID)
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP or android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP))
            }
            waitFor("live-subscription-screen")
            compose.waitUntil(10_000) { billingReads>before && model.state.value.data.billing?.plan=="FREE" }
            compose.onNodeWithTag("billing-current-plan").assertTextContains("FREE", substring=true)
            assertSame(activity,compose.activity)
            assertEquals(0,starts)
            screenshot("billing-return-server-owned-access")
        } finally {
            // ActivityScenario matches lifecycle callbacks against its launch intent.
            // Restore that identity only after exercising the real onNewIntent path.
            compose.runOnUiThread { activity.intent=launchIntent }
        }
    }
    @Test fun explicitPurchaseAddsAndroidIntentWithoutStartingNativePayment() {
        var opened:String?=null
        compose.runOnUiThread { model.openBillingPortal("ru", "RU", purchase=true) { opened=it } }
        compose.waitUntil(10_000) { opened!=null }
        assertTrue(opened!!.endsWith("&action=pay&client=android"))
        assertTrue(validBillingPortal(opened!!.substringBefore("&action=")))
        assertEquals(0,starts)
    }
    @Test fun automaticRoutingDefaultsOnAndKeepsOptOutAfterRecreation() {
        compose.onNodeWithTag("automatic-route").assertDoesNotExist()
        click("tab_SETTINGS");click("settings-advanced");waitFor("advanced-settings")
        compose.onNodeWithTag("automatic-route").performScrollTo().assertIsOn()
        screenshot("automatic-route-default")
        compose.onNodeWithTag("automatic-route").performClick()
        val store = com.prettylisavpn.android.vpn.DeviceTrafficSelection.get(InstrumentationRegistry.getInstrumentation().targetContext)
        compose.waitUntil(5_000) { store.current().automatic_route == false }
        compose.activityRule.scenario.recreate();waitFor("advanced-settings")
        compose.onNodeWithTag("automatic-route").performScrollTo().assertIsOff()
        screenshot("automatic-route-off")
    }
    private fun openWebsite(tag:String, demo:Boolean=false) {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val filter=android.content.IntentFilter(android.content.Intent.ACTION_VIEW).apply {
            addCategory(android.content.Intent.CATEGORY_BROWSABLE);addDataScheme("https")
            addDataAuthority(java.net.URI(BuildConfig.WEBSITE_BASE_URL).host,null)
            addDataPath("/account/",android.os.PatternMatcher.PATTERN_LITERAL)
        }
        val monitor=instrumentation.addMonitor(filter,null,true)
        val before=portals
        try {
            click(tag)
            compose.waitUntil(10_000) { monitor.hits==1 && !model.state.value.busy }
            assertEquals(before+(if(demo)0 else 1),portals)
            assertEquals(0,starts)
            compose.onNodeWithTag("confirmation-dialog").assertDoesNotExist()
            compose.onNodeWithTag("purchase-unavailable").assertDoesNotExist()
        } finally { instrumentation.removeMonitor(monitor) }
    }
    // onNewIntent briefly detaches Compose roots while the existing activity resumes.
    private fun waitFor(tag:String)=compose.waitUntil(10_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
    private fun click(tag:String) {
        if(compose.onAllNodes(hasTestTag(tag) and hasAnyAncestor(hasScrollAction())).fetchSemanticsNodes().isNotEmpty()) compose.onNodeWithTag(tag).performScrollTo()
        compose.waitForIdle();InstrumentationRegistry.getInstrumentation().uiAutomation.waitForIdle(300,5000)
        compose.onNodeWithTag(tag).performClick()
    }
    private fun idle()=compose.waitUntil(10_000) { !model.state.value.busy }
    private fun enterAuth(tag:String,value:String) {
        compose.waitUntil(10_000) { compose.activity.hasWindowFocus() }
        val field=compose.onNodeWithTag(tag).performScrollTo()
        val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
        automation.waitForIdle(500,5_000)
        fun keyboardVisible()=androidx.core.view.ViewCompat.getRootWindowInsets(compose.activity.window.decorView)?.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime()) == true
        field.performTouchInput { click() }
        compose.waitUntil(5_000) { field.fetchSemanticsNode().config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Focused) == true }
        compose.waitUntil(10_000) { keyboardVisible() }
        automation.waitForIdle(500,5_000);field.performTextInput(value);field.assertTextEquals(value)
        automation.waitForIdle(500,5_000)
        if(keyboardVisible()) androidx.test.espresso.Espresso.closeSoftKeyboard()
        compose.waitUntil(10_000) { !keyboardVisible() }
        automation.waitForIdle(500,5_000)
    }
    private fun screenshot(name:String) {
        compose.runOnUiThread { compose.activity.window.decorView.invalidate() }
        compose.waitForIdle();val i=InstrumentationRegistry.getInstrumentation();i.uiAutomation.waitForIdle(500,5000)
        val dir=File(i.targetContext.getExternalFilesDir(null),"acceptance/account-api");check(dir.mkdirs()||dir.isDirectory)
        val file=File(dir,"$name.png")
        android.os.ParcelFileDescriptor.AutoCloseInputStream(i.uiAutomation.executeShellCommand("screencap -p")).use { input -> file.outputStream().use { input.copyTo(it) } }
        val header=ByteArray(8)
        java.io.DataInputStream(file.inputStream()).use { it.readFully(header) }
        check(header.contentEquals(byteArrayOf(0x89.toByte(),0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a)))
    }
    @Test fun pendingDeviceCabinetDisablesFeaturesAndUnlocksAfterRevocation() {
        limitReview=true;limited=true
        compose.runOnUiThread { model.load(Area.HOME) }
        waitFor("device-limit-banner")
        compose.onNodeWithTag("limit-connect").assertIsNotEnabled()
        val beforeCountries=countryReads;val beforeBilling=billingReads
        screenshot("device-limit-cabinet")
        click("limit-manage-devices")
        waitFor("live-devices-screen")
        compose.waitUntil(10_000) { model.state.value.loads[Area.DEVICES]?.phase==LoadPhase.READY }
        assertEquals(beforeCountries,countryReads);assertEquals(beforeBilling,billingReads)
        screenshot("device-limit-devices")
        click("live-revoke-$device")
        click("confirm-dialog")
        compose.waitUntil(10_000) { !model.state.value.data.deviceLimitReached && !model.state.value.busy }
        waitFor("live-account")
        compose.onNodeWithTag("device-limit-banner").assertDoesNotExist()
    }
    @Test fun planBadgesAndFreeUpgradeFollowTheCurrentAccount() {
        compose.waitUntil(10_000) { model.state.value.loads[Area.HOME]?.phase == LoadPhase.READY }
        compose.onNodeWithText("PREMIUM ⭐").assertExists()
        compose.onNodeWithTag("home-upgrade").assertDoesNotExist()
        screenshot("home-premium-plan")
        compose.runOnUiThread { plan="Free"; model.load(Area.HOME) }
        waitFor("home-upgrade")
        compose.onNodeWithText("FREE 🕊️").assertExists()
        screenshot("home-free-upgrade")
        click("home-upgrade"); waitFor("provider-mode")
        compose.onNodeWithTag("live-subscription-screen").assertExists()
        compose.onNodeWithTag("live-pay-SUBSCRIBE").assertDoesNotExist()
        assertEquals(0, starts)
        screenshot("home-upgrade-subscription")
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitFor("live-account")
        compose.runOnUiThread { plan="Platinum"; model.load(Area.HOME) }
        compose.waitUntil(10_000) { model.state.value.data.plan == "Platinum" }
        compose.onNodeWithText("PLATINUM 💎").assertExists()
        compose.onNodeWithTag("home-upgrade").assertDoesNotExist()
        screenshot("home-platinum-plan")
    }

    @Test fun documentsAreReadableInAboutAndQuietBelowSignIn() {
        click("tab_ABOUT");compose.onNodeWithTag("about-documents").performScrollTo();screenshot("about-documents")
        for(key in listOf("terms","privacy","refunds","payments")) compose.onNodeWithTag("about-document-$key").assertExists()
        compose.runOnUiThread { model.perform(Command.Logout) };waitFor("screen_LOGIN")
        compose.onNodeWithTag("auth-submit").assertExists()
        compose.onNodeWithTag("auth-documents").performScrollTo();screenshot("auth-documents-demo")
        for(key in listOf("terms","privacy","refunds","payments")) compose.onNodeWithTag("auth-document-$key").assertExists()
        click("auth-demo");waitFor("demo-traffic")
        compose.onNodeWithText("DEMO ⏳").assertExists()
        compose.onNodeWithText("15:00").assertExists()
        screenshot("demo-home")
    }

    @Test fun demoLocksLeadToRegistrationAndFreeHasItsFullHour() {
        compose.runOnUiThread { plan="Demo";model.load(Area.HOME) };waitFor("demo-traffic")
        compose.onNodeWithTag("demo-traffic").performScrollTo();screenshot("demo-locked-traffic")
        compose.onNodeWithTag("demo-locked-include").assertExists()
        compose.onNodeWithTag("demo-locked-exclude").assertExists()
        click("tab_SETTINGS");screenshot("demo-settings")
        compose.onNodeWithTag("demo-locked-methods").assertDoesNotExist()
        click("settings-devices");waitFor("current-device-badge");screenshot("demo-devices")
        compose.onNodeWithTag("device-$device").assertDoesNotExist()
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() };waitFor("live-settings")
        click("settings-advanced");waitFor("advanced-settings");screenshot("demo-advanced")
        click("method-wireguard");compose.onNodeWithTag("method-wireguard").assertIsOff()
        click("all-methods");compose.onNodeWithTag("method-wireguard").assertIsOn()
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() };waitFor("live-settings")
        click("tab_HOME");click("home-country");screenshot("demo-countries")
        click("home-country-DE");waitFor("screen_LOGIN")
        assertEquals(0,billingReads)
        enterAuth("login-email","registered@example.com");click("auth-submit");waitFor("screen_OTP")
        enterAuth("otp","123456")
        compose.runOnUiThread { plan="Free" };click("auth-submit")
        try { waitFor("live-account") } catch(error:ComposeTimeoutException) {
            screenshot("demo-registration-transition-failed")
            throw AssertionError("DEMO registration transition: signedIn=${model.state.value.data.signedIn}, plan=${model.state.value.data.plan}, pendingNavigation=${model.afterLoginSubscription}",error)
        }
        compose.onNodeWithText("FREE 🕊️").assertExists()
        compose.onNodeWithText("60:00").assertExists()
        compose.onNodeWithTag("demo-traffic").assertDoesNotExist()
        screenshot("demo-upgraded-free")
    }

    @Test fun guestComparisonAndBuyReturnToSubscriptionAfterRegistration() {
        click("language-picker");click("language-ru")
        compose.runOnUiThread { model.perform(Command.Logout) };waitFor("screen_LOGIN")
        compose.onNodeWithText("15 минут в день на этом устройстве.",substring=true).assertDoesNotExist()
        compose.onNodeWithTag("auth-documents").performScrollTo();screenshot("plan-polish-login-ru")
        click("auth-demo");waitFor("demo-traffic")
        compose.onNodeWithTag("vpn-reset-methods").assertDoesNotExist()
        screenshot("plan-polish-demo-home-ru")
        click("home-country");waitFor("home-top-DE");screenshot("plan-polish-demo-countries-ru")
        click("home-country-AUTO")
        click("home-upgrade");waitFor("plan-buy")
        compose.onNodeWithTag("live-subscription-screen").assertExists()
        compose.onNodeWithTag("billing-price").assertTextEquals("399 ₽")
        compose.onNodeWithTag("billing-offer").performScrollTo();screenshot("plan-polish-demo-premium-ru")
        compose.onNodeWithTag("plan-tier-FREE").performScrollTo()
        compose.onNodeWithTag("plan-registration-FREE").assertTextEquals("после регистрации")
        screenshot("plan-polish-demo-free-ru")
        compose.onNodeWithTag("current-plan-DEMO").assertExists()
        compose.onNodeWithTag("plan-tier-DEMO").performScrollTo()
        compose.onNodeWithTag("plan-registration-DEMO").assertTextEquals("без регистрации")
        screenshot("plan-polish-demo-current-ru")
        assertEquals(0,billingReads)
        openWebsite("plan-buy",demo=true)
        assertTrue(model.state.value.data.plan.equals("DEMO",ignoreCase=true))
        compose.onNodeWithTag("screen_LOGIN").assertDoesNotExist()
        screenshot("demo-buy-opens-website")
        assertEquals(0,starts)
    }

    @Test fun exhaustedFreeConnectOpensPremiumWithoutStartingVpnOrPayment() {
        val liveSource=requireNotNull(SourceFactory.sourceForTests)
        SourceFactory.sourceForTests=object:ScreenSource by liveSource {
            override val vpn=object:com.prettylisavpn.android.vpn.VpnActions {
                override val status=kotlinx.coroutines.flow.MutableStateFlow(com.prettylisavpn.android.vpn.VpnStatus())
                override fun connect(country:String) { connections++ }
                override fun disconnect() {}
            }
        }
        compose.runOnUiThread { plan="Free";freeSeconds=0;compose.activity.viewModelStore.clear() }
        compose.activityRule.scenario.recreate()
        compose.runOnUiThread { model=compose.activity.screenModel };waitFor("live-account")
        click("language-picker");click("language-ru")
        compose.runOnUiThread { model.load(Area.HOME) };idle()
        waitFor("free-quota-notice")
        compose.onNodeWithTag("free-quota-notice").performScrollTo();screenshot("free-exhausted-home-ru")
        click("home-connect");waitFor("plan-buy")
        compose.onNodeWithTag("billing-offer").performScrollTo();screenshot("free-exhausted-premium-ru")
        compose.onNodeWithTag("current-plan-FREE").assertExists()
        assertEquals(0,connections);assertEquals(0,starts)
    }

    @Test fun remoteSettingsAppearAfterFirstSyncAndSaveOnlyTargetRules() {
        val services = kotlinx.coroutines.runBlocking { accounts.trafficServices("fake") }
        var reads = 0
        val initial = RemoteRules("include", listOf(services.first().id), listOf(services.last().id), true, emptyList())
        var saved: Pair<Int, RemoteRules>? = null
        compose.runOnUiThread {
            compose.activity.setContent {
                com.prettylisavpn.android.ui.PrettyLisaTheme {
                    com.prettylisavpn.android.ui.LocalizedApp {
                        com.prettylisavpn.android.ui.RemoteDeviceScreen("Windows device", {}, {
                            com.google.gson.JsonObject().apply {
                                addProperty("revision", if (reads++ == 0) 0 else 7)
                                addProperty("pending", false)
                                add("available", com.google.gson.Gson().toJsonTree(listOf("wireguard", "sstp")))
                                add("rules", com.google.gson.Gson().toJsonTree(initial))
                            }
                        }, { services }) { revision, rules -> saved = revision to rules }
                    }
                }
            }
        }
        waitFor("remote-refresh")
        compose.onNodeWithTag("remote-save").assertDoesNotExist()
        compose.mainClock.advanceTimeBy(10_500)
        waitFor("traffic-mode-menu")
        compose.onNodeWithTag("remote-save").assertIsNotEnabled()
        screenshot("remote-device-settings")
        click("traffic-services")
        compose.onNodeWithTag("traffic-add-service").assertDoesNotExist()
        compose.onNodeWithTag("traffic-search").performScrollTo().performTextInput("insta")
        compose.onNodeWithTag("traffic-service-youtube").assertDoesNotExist()
        click("traffic-service-instagram")
        click("remote-method-sstp")
        compose.onNodeWithTag("remote-method-wireguard").assertIsNotEnabled()
        click("remote-save")
        compose.runOnIdle {
            assertEquals(7 to initial.copy(include = services.map { it.id }, methods = listOf("wireguard")), saved)
        }
    }

    @Test fun devicesRevokeUpdatesHomeAndBack() {
        click("tab_SETTINGS");screenshot("settings-windows");click("settings-devices");waitFor("live-revoke-$device")
        val scan = compose.onNodeWithTag("scan-qr").assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        val back = compose.onNodeWithTag("support-back").fetchSemanticsNode().boundsInRoot
        val screen = compose.onNodeWithTag("live-devices-screen").fetchSemanticsNode().boundsInRoot
        val icon = compose.onNodeWithTag("scan-qr-icon", useUnmergedTree = true)
            .assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        assertTrue(icon.left > scan.left && icon.right < scan.center.x)
        assertTrue(kotlin.math.abs(icon.center.y - scan.center.y) < 2f)
        assertTrue(scan.left > screen.center.x && scan.width < screen.width / 2)
        assertTrue(kotlin.math.abs(scan.center.y - back.center.y) < 2f)
        val activity = android.content.ComponentName(compose.activity, "com.journeyapps.barcodescanner.CaptureActivity")
        @Suppress("DEPRECATION")
        val info = compose.activity.packageManager.getActivityInfo(activity, 0)
        assertEquals(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, info.screenOrientation)
        assertFalse(info.exported)
        screenshot("devices-scan-qr")
        click("device-$current")
        waitFor("remote-editor")
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitFor("live-devices-screen")
        compose.onNodeWithTag("live-refresh-DEVICES").assertDoesNotExist()
        compose.onNodeWithText("2026-10-20T00:00:00Z", substring=true).assertDoesNotExist()
        val reads=deviceReads
        compose.onNodeWithTag("live-devices-screen").performTouchInput { swipeDown() }
        compose.waitUntil(10_000) { deviceReads>reads && model.state.value.loads[Area.DEVICES]?.phase==LoadPhase.READY }
        compose.onNodeWithTag("live-revoke-$device").performScrollTo()
        val afterDown=deviceReads
        compose.onNodeWithTag("live-devices-screen").performTouchInput { swipeUp() }
        compose.waitUntil(10_000) { deviceReads>afterDown && model.state.value.loads[Area.DEVICES]?.phase==LoadPhase.READY }
        val badge=compose.onNodeWithTag("current-device-badge", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val other=compose.onNodeWithTag("device-$device").fetchSemanticsNode().boundsInRoot
        assertTrue("current device must be first",badge.top < other.top)
        compose.onNodeWithTag("device-$current").performScrollTo()
        screenshot("devices-current-first")
        click("live-revoke-$device")
        click("confirm-dialog");idle()
        compose.onNodeWithTag("device-$device").assertDoesNotExist();compose.onNodeWithTag("current-device-badge", useUnmergedTree = true).assertExists();screenshot("devices-revoked")
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() };waitFor("live-settings")
        click("tab_HOME");compose.onNodeWithText("1 / 5").assertExists()
    }

    @Test fun homePullDownRefreshesAccountAndCountriesWithoutNavigation() {
        waitFor("live-account")
        compose.waitUntil(10_000) { model.state.value.loads[Area.HOME]?.phase==LoadPhase.READY && model.state.value.loads[Area.COUNTRIES]?.phase==LoadPhase.READY }
        val profiles = profileReads
        val countries = countryReads
        compose.onNodeWithTag("live-account").performTouchInput { swipeDown() }
        compose.waitUntil(10_000) { profileReads>profiles && countryReads>countries }
        compose.onNodeWithTag("live-account").assertExists()
        compose.onNodeWithTag("account-summary").assertExists()
        screenshot("home-refreshed")
    }

    @Test fun splitSelectionWithoutConnectedMetadataHasNoSecondLocation() {
        compose.onNodeWithTag("vpn-location").assertDoesNotExist()
        val store = com.prettylisavpn.android.vpn.DeviceTrafficSelection.get(InstrumentationRegistry.getInstrumentation().targetContext)
        val list = com.prettylisavpn.android.vpn.TrafficList(
            services = kotlinx.coroutines.runBlocking { accounts.trafficServices("fake") },
            masks = (0..31).map { "site$it.example.com" })
        compose.onNodeWithTag("traffic-services").assertDoesNotExist()
        compose.onNodeWithTag("traffic-selected-strip").assertDoesNotExist()
        compose.runOnUiThread { store.save(store.current().copy(include = list, exclude = list)) }
        for (mode in listOf("include", "exclude")) {
            click("traffic-mode-menu"); click("traffic-mode-$mode")
            compose.onNodeWithTag("traffic-services").assertExists()
            compose.onNodeWithTag("traffic-mode-description").assertDoesNotExist()
            compose.onNodeWithTag("vpn-location").assertDoesNotExist()
            compose.onNodeWithTag("vpn-location-divider").assertDoesNotExist()
            compose.onNodeWithTag("traffic-services").performScrollTo()
            compose.onNodeWithTag("traffic-selected-more").assertIsDisplayed()
            val custom = compose.onNodeWithContentDescription("site0.example.com")
            custom.assertIsDisplayed()
            val original = compose.onNodeWithContentDescription("YouTube")
            assertTrue(original.fetchSemanticsNode().boundsInRoot.left < custom.fetchSemanticsNode().boundsInRoot.left)
            val strip = compose.onNodeWithTag("traffic-selected-strip").fetchSemanticsNode().boundsInRoot
            val picker = compose.onNodeWithTag("traffic-services").fetchSemanticsNode().boundsInRoot
            assertTrue(strip.bottom <= picker.top)
            assertEquals(32, store.current().include.masks.size)
            assertEquals(32, store.current().exclude.masks.size)
            screenshot("split-selection-$mode")
            compose.onNodeWithTag("home-network").assertExists()
        }
        click("traffic-mode-menu"); click("traffic-mode-all")
        compose.onNodeWithTag("traffic-services").assertDoesNotExist()
        compose.onNodeWithTag("traffic-selected-strip").assertDoesNotExist()
        compose.onNodeWithTag("vpn-location").assertDoesNotExist()
        compose.onNodeWithTag("home-network").assertExists()
    }

    @Test fun secondaryLocationKeepsExpectedMetadataVisibleAndRecovers() {
        val location=androidx.compose.runtime.mutableStateOf<com.prettylisavpn.android.ui.PublicLocation?>(null)
        val connected=androidx.compose.runtime.mutableStateOf(true)
        val mode=androidx.compose.runtime.mutableStateOf("include")
        val egress=androidx.compose.runtime.mutableStateOf<com.prettylisavpn.android.vpn.VpnEgress?>(
            com.prettylisavpn.android.vpn.VpnEgress("allocated-nl","NL","198.51.100.42"))
        val direct=com.prettylisavpn.android.ui.PublicLocation("203.0.113.7","RU","Moscow")
        compose.runOnUiThread {
            compose.activity.setContent {
                com.prettylisavpn.android.ui.PrettyLisaTheme {
                    com.prettylisavpn.android.ui.LocalizedApp {
                        com.prettylisavpn.android.ui.PhoneScreen("secondary-location-test") {
                            com.prettylisavpn.android.ui.BrandCard {
                                androidx.compose.material3.Text("Protected traffic")
                                com.prettylisavpn.android.ui.SecondaryLocation(mode.value,connected.value,
                                    com.prettylisavpn.android.ui.secondaryLocation(mode.value,location.value,egress.value,direct),false)
                            }
                        }
                    }
                }
            }
        }
        waitFor("secondary-location-test")
        compose.onNodeWithTag("vpn-location").assertIsDisplayed()
        compose.onNodeWithTag("vpn-location-divider").assertIsDisplayed()
        compose.onNodeWithText("expected VPN location:").assertIsDisplayed()
        compose.onNodeWithText("Netherlands",substring=true).assertIsDisplayed()
        compose.onNodeWithText("IP: 198.51.100.42").assertIsDisplayed()
        screenshot("vpn-location-expected-include")
        compose.runOnUiThread { location.value=com.prettylisavpn.android.ui.PublicLocation("198.51.100.42",null,null) }
        compose.onNodeWithText("IP: 198.51.100.42").assertIsDisplayed()
        compose.onNodeWithText("unavailable").assertDoesNotExist()
        screenshot("vpn-location-ip-only")
        compose.runOnUiThread { location.value=com.prettylisavpn.android.ui.PublicLocation("198.51.100.42","DE","Berlin") }
        compose.onNodeWithText("Berlin, Germany",substring=true).assertIsDisplayed()
        compose.onNodeWithText("expected VPN location:").assertDoesNotExist()
        screenshot("vpn-location-observed")
        compose.runOnUiThread { connected.value=false }
        compose.onNodeWithTag("vpn-location").assertDoesNotExist()
        compose.runOnUiThread { connected.value=true;mode.value="all" }
        compose.onNodeWithTag("vpn-location").assertDoesNotExist()
        compose.runOnUiThread { mode.value="exclude";location.value=null }
        compose.onNodeWithText("expected location without VPN:").assertIsDisplayed()
        compose.onNodeWithText("Moscow, Russia",substring=true).assertIsDisplayed()
        compose.onNodeWithText("IP: 203.0.113.7").assertIsDisplayed()
        compose.onNodeWithText("IP: 198.51.100.42").assertDoesNotExist()
        screenshot("vpn-location-expected-exclude")
        compose.runOnUiThread { mode.value="include";egress.value=null }
        compose.onNodeWithTag("vpn-location").assertIsDisplayed()
        compose.onNodeWithText("unavailable").assertIsDisplayed()
        compose.onNodeWithText("IP:",substring=true).assertDoesNotExist()
    }

    @Test fun trafficListsAreIndependentAndPersistAfterRecreation() {
        click("traffic-mode-menu"); click("traffic-mode-include")
        click("traffic-services"); waitFor("traffic-service-youtube")
        click("traffic-service-youtube")
        compose.onNodeWithTag("traffic-service-youtube").assertIsOn()
        screenshot("traffic-include")
        compose.onNodeWithTag("traffic-tab-exclude").assertDoesNotExist()
        click("traffic-save")
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("traffic-dialog").fetchSemanticsNodes().isEmpty() }
        click("traffic-mode-menu"); click("traffic-mode-exclude")
        click("traffic-services"); waitFor("traffic-service-youtube")
        compose.onNodeWithTag("traffic-service-youtube").assertIsOff()
        click("traffic-service-instagram")
        screenshot("traffic-exclude")
        click("traffic-save")
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("traffic-dialog").fetchSemanticsNodes().isEmpty() }
        compose.activityRule.scenario.recreate(); waitFor("live-account")
        click("traffic-services"); waitFor("traffic-service-youtube")
        compose.onNodeWithTag("traffic-service-instagram").assertIsOn()
        compose.onNodeWithTag("traffic-service-youtube").assertIsOff()
        click("traffic-save")
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("traffic-dialog").fetchSemanticsNodes().isEmpty() }
        click("traffic-mode-menu"); click("traffic-mode-include")
        click("traffic-services"); waitFor("traffic-service-youtube")
        compose.onNodeWithTag("traffic-service-youtube").assertIsOn()
        compose.onNodeWithTag("traffic-service-instagram").assertIsOff()
    }
    @Test fun mandatoryMessageCannotCloseOnBackAndSurvivesRecreation() {
        messages=true;mandatoryMessage=true
        compose.runOnUiThread { model.load(Area.MESSAGES) };waitFor("account-message-popup")
        compose.onNodeWithTag("messages-later").assertDoesNotExist()
        compose.onNodeWithTag("live-ack-$message").assertDoesNotExist()
        compose.onNodeWithTag("message-link-0").assertExists()
        screenshot("message-mandatory")
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
        compose.onNodeWithTag("account-message-popup").assertExists();assertTrue(messages)
        compose.activityRule.scenario.recreate();waitFor("account-message-popup")
        assertTrue(messages)
        // Intercept ACTION_VIEW at the instrumentation boundary, without relying on an installed browser.
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val filter=android.content.IntentFilter(android.content.Intent.ACTION_VIEW).apply { addCategory(android.content.Intent.CATEGORY_BROWSABLE);addDataScheme("https") }
        val monitor=instrumentation.addMonitor(filter,null,true)
        try { click("message-link-0");waitFor("live-ack-$message");assertEquals(1,monitor.hits) }
        finally { instrumentation.removeMonitor(monitor) }
        screenshot("message-link-opened")
        click("live-ack-$message");assertTrue("repeat mode must not ACK",messages)
        compose.onNodeWithTag("account-message-popup").assertDoesNotExist()
        compose.runOnUiThread { model.messageVisit.reset() };waitFor("account-message-popup")
        compose.onNodeWithTag("live-ack-$message").assertDoesNotExist()
        messages=false;compose.runOnUiThread { model.load(Area.MESSAGES) }
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("account-message-popup").fetchSemanticsNodes().isEmpty() }
    }
    @Test fun messagesPopupOnlyNavigatesAfterSuccessfulAck() {
        messages=true;messageMode=MessageDismissalMode.ONCE;ackFail=true
        compose.runOnUiThread { model.load(Area.MESSAGES) };waitFor("account-message-popup")
        screenshot("message-popup")
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
        idle();compose.onNodeWithTag("account-message-popup").assertExists();assertTrue(messages)
        click("message-action-$message");idle()
        compose.onNodeWithTag("account-message-popup").assertExists();assertTrue(messages)
        compose.onNodeWithTag("provider-mode").assertDoesNotExist()
        ackFail=false;click("message-action-$message");waitFor("provider-mode");assertFalse(messages)
        compose.onNodeWithTag("account-message-popup").assertDoesNotExist()
    }
    @Test fun messageLaterDoesNotAckOrCreateAnInboxAndSurvivesRotation() {
        click("tab_SETTINGS");compose.onNodeWithTag("settings-messages").assertDoesNotExist()
        messages=true;messageMode=MessageDismissalMode.NEXT_VISIT;compose.runOnUiThread { model.load(Area.MESSAGES) };waitFor("account-message-popup")
        click("live-ack-$message");assertTrue(messages)
        compose.onNodeWithTag("account-message-popup").assertDoesNotExist()
        compose.activityRule.scenario.recreate();waitFor("live-settings")
        compose.onNodeWithTag("account-message-popup").assertDoesNotExist()
        click("tab_SETTINGS");compose.onNodeWithTag("settings-messages").assertDoesNotExist()
        screenshot("settings-without-inbox")
        compose.runOnUiThread { model.messageVisit.reset() };waitFor("account-message-popup")
        screenshot("message-repeating")
        click("live-ack-$message");assertTrue(messages)
    }
    @Test fun popupWaitsForAnotherConfirmationDialog() {
        click("tab_SETTINGS");click("settings-logout");waitFor("confirmation-dialog")
        messages=true;compose.runOnUiThread { model.load(Area.MESSAGES) };idle()
        compose.onNodeWithTag("account-message-popup").assertDoesNotExist()
        click("dismiss-dialog");waitFor("account-message-popup");click("messages-later")
        assertTrue(model.state.value.data.signedIn)
    }
    @Test fun expiredPopupDoesNotReturnFromBackground() {
        messages=true;messageExpiry=java.time.Instant.now().plusSeconds(3).toString()
        compose.runOnUiThread { model.load(Area.MESSAGES) };waitFor("account-message-popup")
        compose.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
        Thread.sleep(3_500)
        compose.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
        waitFor("live-account")
        compose.onNodeWithTag("account-message-popup").assertDoesNotExist()
        assertTrue("expiry must not send ACK",messages)
    }
    @Test fun unavailableBillingShowsReferencePricesWithoutPaymentActions() {
        compose.runOnUiThread { plan="Free";model.load(Area.HOME) };waitFor("home-upgrade")
        billingFail=true
        click("tab_SETTINGS");click("settings-subscription");waitFor("billing-reference-prices")
        compose.onNodeWithTag("billing-price").assertTextEquals("${'$'}5")
        compose.onNodeWithTag("plan-buy").assertIsEnabled()
        compose.onNodeWithTag("billing-currency-USD").assertDoesNotExist()
        click("language-picker");click("language-ru")
        compose.onNodeWithTag("billing-price").assertTextEquals("399 ₽")
        for(kind in billingActions)compose.onNodeWithTag("live-pay-$kind").assertDoesNotExist()
        openWebsite("plan-buy");assertEquals(0,starts);screenshot("billing-reference-prices")
    }
    @Test fun disabledAndSandboxActionsAreHiddenAndPullRefreshes() {
        click("tab_SETTINGS");click("settings-subscription");waitFor("provider-mode")
        for(kind in billingActions)compose.onNodeWithTag("live-pay-$kind").assertDoesNotExist()
        for(route in routeIds)compose.onNodeWithTag("live-route-$route").assertDoesNotExist()
        compose.onNodeWithTag("live-refresh-BILLING").assertDoesNotExist()
        val reads=billingReads
        mode="SANDBOX"
        compose.onNodeWithTag("live-subscription-screen").performTouchInput { swipeDown(startY=height*0.25f,endY=height*0.9f,durationMillis=700) }
        compose.waitUntil(10_000) { billingReads>reads && model.state.value.data.billing?.mode=="SANDBOX" }
        for(kind in billingActions)compose.onNodeWithTag("live-pay-$kind").assertDoesNotExist()
        assertEquals(0,starts);screenshot("sandbox-read-only")
    }
    private fun tvNavigationWithRemote() {
        val remote = InstrumentationRegistry.getInstrumentation()
        fun press(key: Int) {
            remote.sendKeyDownUpSync(key)
            compose.waitForIdle()
        }
        compose.onNodeWithTag("tv-tab-SUBSCRIPTION").assertDoesNotExist()
        compose.onNodeWithTag("tv-tab-DEVICES").assertDoesNotExist()
        compose.onNodeWithTag("tv-tab-HOME").assertIsSelected()
            .performSemanticsAction(SemanticsActions.RequestFocus)
        press(android.view.KeyEvent.KEYCODE_DPAD_DOWN)
        val settings = compose.onNodeWithTag("tv-tab-SETTINGS")
        settings.assertIsFocused().assertIsNotSelected()
        press(android.view.KeyEvent.KEYCODE_DPAD_CENTER)
        waitFor("live-settings")
        settings.assertIsSelected()
        screenshot("tv-settings")
        click("settings-devices")
        waitFor("live-devices-screen")
        settings.assertIsSelected()
        press(android.view.KeyEvent.KEYCODE_BACK)
        waitFor("live-settings")
        click("tv-tab-ABOUT")
        waitFor("live-about")
        compose.onNodeWithTag("tv-tab-ABOUT").assertIsSelected()
        click("tv-tab-HOME")
        waitFor("live-account")
    }

    @Test fun packageSelectionDoesNotLaunchCheckout() {
        mode = "LIVE"
        plan = "Premium"
        pendingPayment = "50000000-0000-0000-0000-000000000005"
        packageCards = listOf(1,3,12).mapIndexed { i, months ->
            val total = listOf(39900L,99900L,349900L)[i]
            NativeCard("a".repeat(32)+".$i.$total.RUB", mapOf("en" to "$months months",
                "ru" to listOf("1 месяц","3 месяца","12 месяцев")[i]), total,"RUB",months==12,months,
                49900L*months,listOf(39900L,33300L,29200L)[i],
                PackagePrice(OfferPrice(listOf(499L,1199L,4399L)[i],700L*months),listOf(500L,400L,370L)[i]))
        }
        compose.runOnUiThread {
            com.prettylisavpn.android.ui.PresentationStore.get(compose.activity).preference
                .choose(com.prettylisavpn.android.ui.AppLanguage.RUSSIAN)
        }
        if (BuildConfig.TELEVISION) tvNavigationWithRemote()
        click(if (BuildConfig.TELEVISION) "tv-tab-SETTINGS" else "tab_SETTINGS")
        click("settings-subscription")
        waitFor("billing-package-pay")
        if (BuildConfig.TELEVISION) compose.onNodeWithTag("tv-tab-SETTINGS").assertIsSelected()
        compose.onNodeWithTag("billing-package-pay").performScrollTo()
        val pay = compose.onNodeWithTag("billing-package-pay").fetchSemanticsNode()
        val account = compose.onNodeWithTag("billing-access").fetchSemanticsNode()
        assertTrue(pay.positionInRoot.y < account.positionInRoot.y)
        screenshot("packages-rub")
        compose.onAllNodesWithTag("billing-package")[1].performScrollTo().performClick()
        compose.onNodeWithTag("billing-package-pay").assertTextContains("999", substring = true)
        compose.onNodeWithText("USD").performScrollTo().performClick()
        compose.onNodeWithTag("billing-package-pay").assertDoesNotExist()
        screenshot("packages-usd")
        assertEquals(0,starts)
    }

    @Test fun platinumShowsPaidSummaryAndNoFakeContract() {
        plan="Platinum"
        click("tab_SETTINGS");click("settings-subscription");waitFor("billing-access")
        click("language-picker");click("language-ru")
        compose.onNodeWithTag("billing-contract-price").assertDoesNotExist()
        compose.onNodeWithTag("billing-offer").assertDoesNotExist()
        compose.onNodeWithTag("billing-payment-details").assertDoesNotExist()
        compose.onNodeWithTag("billing-cancel").assertDoesNotExist()
        compose.onNode(hasText("399 ₽") and hasAnyAncestor(hasTestTag("billing-summary-price"))).assertExists()
        compose.onNodeWithTag("live-paid-until").assertExists()
        compose.onNodeWithTag("billing-days-left").assertExists()
        compose.onNodeWithTag("billing-currency-USD").assertDoesNotExist()
        compose.onNodeWithTag("plan-buy").assertTextEquals("купить")
        compose.onNodeWithTag("billing-access").performScrollTo();screenshot("subscription-platinum-summary")
        compose.onNodeWithTag("billing-management").assertDoesNotExist()
        openWebsite("plan-buy");screenshot("subscription-buy-website")
        assertEquals(0,starts)
        click("language-picker");click("language-en")
    }
    @Test fun subscriptionPriceRemainsReadableAtDoubleFontScale() {
        compose.runOnUiThread {
            compose.activity.setContent {
                com.prettylisavpn.android.ui.PrettyLisaTheme {
                    com.prettylisavpn.android.ui.LocalizedApp {
                        val density=androidx.compose.ui.platform.LocalDensity.current
                        androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.platform.LocalDensity provides androidx.compose.ui.unit.Density(density.density,2f)) {
                            androidx.compose.material3.Surface(color=com.prettylisavpn.android.ui.Brand.PurpleHeart) {
                                com.prettylisavpn.android.ui.PhoneScreen("subscription-large-text") {
                                    com.prettylisavpn.android.ui.SubscriptionPriceCard("PREMIUM ⭐",mapOf("RUB" to OfferPrice(39900,49900),"USD" to OfferPrice(500,700)),
                                        "RUB",java.util.Locale.forLanguageTag("ru"),{},true,featured=true)
                                }
                            }
                        }
                    }
                }
            }
        }
        waitFor("billing-price")
        screenshot("subscription-large-text")
        val layouts=mutableListOf<TextLayoutResult>()
        compose.onNodeWithTag("billing-price").performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
        assertTrue(layouts.isNotEmpty())
        layouts.forEach { assertFalse("Price overflows: width=${it.didOverflowWidth}, height=${it.didOverflowHeight}, size=${it.size}",it.hasVisualOverflow) }
        compose.onNodeWithTag("billing-currency-RUB").assertIsSelected()
        compose.onNodeWithTag("billing-currency-USD").performScrollTo().assertIsDisplayed()
    }
    @Test fun agreedPriceAndManagementStayOnWebsiteWithoutChangingPaidAccess() {
        mode="LIVE";click("tab_SETTINGS");click("settings-subscription");waitFor("billing-access")
        click("language-picker");click("language-ru")
        compose.onNode(hasText("100 ₽") and hasAnyAncestor(hasTestTag("billing-summary-price"))).assertExists()
        compose.onNodeWithTag("billing-contract-price").assertDoesNotExist()
        compose.onNodeWithTag("billing-days-left").assertExists()
        compose.onNodeWithTag("live-paid-until").assertExists()
        compose.onNodeWithTag("billing-currency-USD").assertDoesNotExist()
        val paid=model.state.value.data.billing?.paidUntil
        openWebsite("plan-buy")
        openWebsite("billing-cancel")
        assertEquals(paid,model.state.value.data.billing?.paidUntil)
        for(kind in billingActions)compose.onNodeWithTag("live-pay-$kind").assertDoesNotExist()
        screenshot("subscription-management-website")
        compose.runOnUiThread { renewalCanceled=true;model.load(Area.BILLING) }
        compose.waitUntil(10_000) { model.state.value.data.billing?.newContractRequired==true && model.state.value.loads[Area.BILLING]?.phase==LoadPhase.READY }
        compose.onNodeWithTag("plan-buy").assertTextEquals("продлить")
        compose.onNodeWithTag("billing-cancel").assertDoesNotExist()
        compose.onNodeWithTag("billing-management").assertDoesNotExist()
        assertEquals(paid,model.state.value.data.billing?.paidUntil)
        screenshot("subscription-canceled-buy")
        click("language-picker");click("language-en")
    }
    @Test fun pendingPaymentKeepsRenewEnabledWithoutOldCheckoutAction() {
        pendingPayment=device
        click("language-picker");click("language-ru")
        click("tab_SETTINGS");click("settings-subscription");waitFor("plan-buy")
        compose.onNodeWithTag("plan-buy").assertIsEnabled()
        compose.onNodeWithTag("live-check-payment").assertDoesNotExist()
        openWebsite("plan-buy")
        assertEquals(0,starts)
    }
    @Test fun freeBuyOpensWebsiteForEveryProviderModeWithoutStartingPayment() {
        click("language-picker");click("language-ru")
        plan="Free"
        click("tab_SETTINGS");click("settings-subscription");waitFor("plan-buy")
        for(provider in listOf("DISABLED","SANDBOX","LIVE")) {
            mode=provider;compose.runOnUiThread { model.load(Area.BILLING) }
            compose.waitUntil(10_000) { model.state.value.data.billing?.mode==provider && model.state.value.loads[Area.BILLING]?.phase==LoadPhase.READY }
            openWebsite("plan-buy")
            for(route in routeIds)compose.onNodeWithTag("live-route-$route").assertDoesNotExist()
        }
        screenshot("free-buy-website")
    }
    @Test fun failedPortalCanRetryWithoutNativeCheckout() {
        click("language-picker");click("language-ru")
        plan="Free";portalFails=true
        click("tab_SETTINGS");click("settings-subscription");waitFor("plan-buy")
        click("plan-buy");idle()
        assertEquals(1,portals);assertEquals(0,starts)
        assertEquals("BILLING_UNAVAILABLE",model.state.value.error)
        portalFails=false;openWebsite("plan-buy")
        assertNull(model.state.value.error)
    }
    @Test fun supportAcceptedReceiptSurvivesRecreationWithoutResending() {
        click("tab_ABOUT");click("about-support");waitFor("live-support-screen")
        compose.runOnUiThread { model.perform(Command.Support(device,"Synthetic test","No real email","reply@example.com",0)) };idle();waitFor("live-support-receipt")
        compose.activityRule.scenario.recreate();waitFor("live-support-receipt");assertEquals(1,sends)
        click("live-support-status");idle();assertEquals(1,sends);screenshot("support-accepted")
    }
    @Test fun supportDraftBackRequiresConfirmation() {
        click("tab_ABOUT");waitFor("live-about")
        compose.onNodeWithTag("about-frontend-version").assertTextEquals(BuildConfig.VERSION_NAME)
        compose.onNodeWithTag("about-backend-version").assertTextEquals(compose.activity.getString(R.string.unavailable))
        compose.onNodeWithTag("about-faq-title").assertTextEquals("FAQ")
        compose.onNodeWithTag("build-source").assertDoesNotExist()
        compose.onNodeWithTag("about-dedication").performScrollTo().assertTextEquals("inspired by love of my life, Lisa")
        screenshot("about-windows-content")
        click("about-support");waitFor("live-support-screen")
        // A test-only semantics edit; the real platform picker remains user initiated.
        val field=compose.onNodeWithTag("live-support-subject").performScrollTo()
        compose.waitUntil(10_000) { compose.activity.hasWindowFocus() }
        field.performTouchInput { click() }
        compose.waitUntil(10_000) { androidx.core.view.ViewCompat.getRootWindowInsets(compose.activity.window.decorView)?.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime())==true }
        InstrumentationRegistry.getInstrumentation().uiAutomation.waitForIdle(500,5000)
        field.performTextInput("Draft");field.assertTextEquals("Draft")
        androidx.test.espresso.Espresso.closeSoftKeyboard()
        InstrumentationRegistry.getInstrumentation().uiAutomation.waitForIdle(500,5000)
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() };waitFor("confirmation-dialog")
        click("dismiss-dialog");compose.onNodeWithTag("live-support-screen").assertExists();assertEquals(0,sends)
    }
    @Test fun faqSelectionShowsSharedParagraphsAndOpensSupport() {
        click("tab_ABOUT"); waitFor("live-about")
        click("faq-select"); click("faq-option-1")
        compose.onNodeWithTag("faq-answer").assertTextEquals(compose.activity.getString(R.string.faq_free_a))
        screenshot("about-faq-free")
        compose.onNodeWithTag("faq-link").assertDoesNotExist()
        click("faq-select"); click("faq-option-7")
        val split = compose.activity.getString(R.string.faq_split_a)
            .replace("[", "").replace("]", "")
        compose.onNodeWithTag("faq-answer").assertTextEquals(split)
        screenshot("about-faq-split")
        click("faq-select"); click("faq-option-4")
        screenshot("about-faq-troubleshoot")
        click("faq-select"); click("faq-option-8")
        val answer = compose.onNodeWithTag("faq-answer").performScrollTo()
        val layouts = mutableListOf<TextLayoutResult>()
        answer.performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
        val source = compose.activity.getString(R.string.faq_support_a)
        val linkStart = source.indexOf('[')
        val linkEnd = source.indexOf(']') - 1
        val linkCenter = layouts.single().getBoundingBox((linkStart + linkEnd) / 2).center
        answer.performTouchInput { click(linkCenter) }
        waitFor("live-support-screen")
        assertEquals(0, starts)
    }
    @Test fun homeMatchesWindowsAndMissingVpnPortCannotConnect() {
        compose.onNodeWithTag("account-email").assertTextEquals("screens@example.com")
        for(tag in listOf("live-devices","live-subscription","live-messages","live-support","account-refresh","live-logout")) compose.onNodeWithTag(tag).assertDoesNotExist()
        screenshot("home-account-summary")
        compose.onNodeWithTag("home-connect").performScrollTo().assertIsNotEnabled()
        assertFalse(model.state.value.data.simulatedConnection)
        assertEquals(0,starts)
        compose.onNodeWithTag("home-manual").assertDoesNotExist()
        click("home-country")
        compose.onNodeWithTag("home-country-AUTO").assertExists()
        compose.onNodeWithTag("home-top-DE").assertExists()
        compose.onAllNodesWithContentDescription("availability 80 out of 100").assertAny(hasText("80"))
        screenshot("home-location-dropdown")
        compose.waitUntil(10_000) { model.state.value.data.countries.size==2 }
        click("home-country-DE")
        compose.onNodeWithTag("home-country").assertTextContains("Germany", substring=true)
        screenshot("home-windows-connection")
        compose.onNodeWithTag("home-network").performScrollTo();screenshot("home-current-network")
    }

    @Test fun supportPreparesNamedAttachmentAndRemovesItWithACross() {
        val uri="content://com.prettylisavpn.android.test.images/sample"
        val info=kotlinx.coroutines.runBlocking { supportImageInfo(compose.activity,uri) }
        assertEquals("test-screen.png",info.name)
        val draft=androidx.lifecycle.SavedStateHandle(mapOf("subject" to "Synthetic report", "description" to "No email will be sent", "selected" to arrayListOf("content://com.prettylisavpn.android.test.images/sample")))
        compose.runOnUiThread {
            compose.activity.setContent {
                com.prettylisavpn.android.ui.PrettyLisaTheme {
                    com.prettylisavpn.android.ui.LocalizedApp {
                        androidx.compose.material3.Surface(color=com.prettylisavpn.android.ui.Brand.PurpleHeart,contentColor=com.prettylisavpn.android.ui.Brand.Mercury) {
                        androidx.compose.foundation.layout.Column {
                            com.prettylisavpn.android.ui.AppHeader(false)
                            androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.weight(1f)) {
                                com.prettylisavpn.android.ui.LiveSupport(model,draft) {}
                            }
                            com.prettylisavpn.android.ui.AppVersionFooter()
                        }
                        }
                    }
                }
            }
        }
        waitFor("support-image-0")
        compose.waitUntil(10_000) { compose.onAllNodesWithText("test-screen.png").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("support-image-0").performScrollTo()
        compose.onNodeWithText("test-screen.png").assertExists()
        compose.onNodeWithText("ready to send",substring=true).assertExists()
        screenshot("support-named-attachment")
        compose.onNodeWithTag("support-diagnostics").assertIsOn()
        click("support-diagnostics");compose.onNodeWithTag("support-diagnostics").assertIsOff()
        click("support-diagnostics");compose.onNodeWithTag("support-diagnostics").assertIsOn()
        compose.onNodeWithText("technical diagnostics are unavailable for Android.").assertDoesNotExist()
        compose.onNodeWithText("done").assertDoesNotExist()
        val report=androidDiagnostics(compose.activity,"0.10.0","en","PREMIUM")
        val json=report
        assertEquals("ANDROID",json.get("platform").asString)
        assertEquals(2,json.get("schema_version").asInt)
        assertTrue(json.has("device"));assertTrue(json.has("logs"))
        assertFalse(report.toString().contains("screens@example.com"));assertFalse(report.toString().contains(device));assertFalse(report.toString().contains("fake"))
        click("support-diagnostics-toggle");waitFor("support-diagnostics-preview");screenshot("support-diagnostics-preview")
        click("support-diagnostics-toggle")
        click("support-remove-0")
        compose.onNodeWithTag("support-image-0").assertDoesNotExist()
        assertEquals(0,sends)
        compose.runOnUiThread { draft["selected"]=arrayListOf(uri) }
        compose.waitUntil(10_000) { compose.onAllNodesWithText("ready to send",substring=true).fetchSemanticsNodes().isNotEmpty() }
        uploadGate=kotlinx.coroutines.CompletableDeferred()
        try {
            click("live-support-send")
            compose.waitUntil(10_000) { model.state.value.busy && compose.onAllNodesWithText("sending: 50%").fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithTag("support-remove-0").assertIsNotEnabled()
            compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
            compose.onNodeWithTag("confirmation-dialog").assertDoesNotExist()
            compose.onNodeWithTag("live-support-screen").assertExists()
            screenshot("support-upload-progress")
        } finally { uploadGate?.complete(Unit) }
        waitFor("live-support-receipt");idle()
        assertEquals(1,sends)
        assertEquals(1,submitted!!.uploads.size)
        assertFalse(submitted!!.description.contains("Android diagnostics"))
        assertEquals("ANDROID",submitted!!.diagnostics!!.get("platform").asString)
        compose.onNodeWithText("done").assertDoesNotExist()
        screenshot("support-attachment-accepted")
    }

}
