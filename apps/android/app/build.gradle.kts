import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.cert.X509Certificate

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

val television = providers.gradleProperty("androidTv").orNull == "true"
val sourceSha = providers.gradleProperty("sourceSha").orElse("local").get()
require(sourceSha == "local" || sourceSha.matches(Regex("[0-9a-f]{40}")))

val apiBaseUrl = providers.gradleProperty("apiBaseUrl").orElse("https://api.prettylisavpn.com").get()
require(apiBaseUrl in listOf("https://api.prettylisavpn.com", "https://api.test.prettylisavpn.com"))
val websiteBaseUrl = if (apiBaseUrl == "https://api.test.prettylisavpn.com") "https://test.prettylisavpn.com" else "https://prettylisavpn.com"
// Unsigned artifacts are permitted only for CI verification, never for delivery.
val releaseVerificationOnly = providers.gradleProperty("releaseVerificationOnly").orElse("false").get().toBooleanStrict()
val releaseOptimize = providers.gradleProperty("releaseOptimize").orElse("true").get().toBooleanStrict()
val releaseStore = providers.environmentVariable("PRETTYLISA_RELEASE_STORE").orNull
val releasePassword = providers.environmentVariable("PRETTYLISA_RELEASE_PASSWORD").orNull
val releaseAlias = providers.environmentVariable("PRETTYLISA_RELEASE_ALIAS").orElse("prettylisavpn-android-release").get()
val validateReleaseIdentity = tasks.register("validateReleaseIdentity") {
    doLast {
        if (!releaseVerificationOnly) {
            require(sourceSha.matches(Regex("[0-9a-f]{40}"))) { "Release requires a full source SHA" }
            require(!releaseStore.isNullOrBlank() && !releasePassword.isNullOrBlank()) { "Release signing credentials are required" }
            val valid = runCatching {
                val store = KeyStore.getInstance("PKCS12")
                file(releaseStore!!).inputStream().use { store.load(it, releasePassword!!.toCharArray()) }
                val certificate = store.getCertificate(releaseAlias) as X509Certificate
                certificate.checkValidity()
                val fingerprint = MessageDigest.getInstance("SHA-256").digest(certificate.encoded)
                    .joinToString("") { "%02x".format(it) }
                require(fingerprint != "5511544a2a08d3ad0cd10ca7990d809b7962bbab6778d0493b4c469ebb424942")
                require(store.getKey(releaseAlias, releasePassword!!.toCharArray()) is PrivateKey)
            }.isSuccess
            require(valid) { "Invalid release signing identity (public debug identity is forbidden)" }
        }
    }
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach { dependsOn(validateReleaseIdentity) }

android {
    namespace = "com.prettylisavpn.android"
    compileSdk = 36

    sourceSets["main"].apply {
        if (television) {
            manifest.srcFile("../../android-tv/AndroidManifest.xml")
            java.srcDir("../../android-tv/java")
            res.srcDir("../../android-tv/res")
        } else java.srcDir("src/mobile/java")
    }
    defaultConfig {
        buildConfigField("boolean", "TELEVISION", television.toString())
        applicationId = if (television) "com.prettylisavpn.tv" else "com.prettylisavpn.android"
        minSdk = 26
        targetSdk = 36
        versionCode = if (television) 1 else 82
        versionName = if (television) "0.1.0" else "1.1.2"
        testInstrumentationRunner = "com.prettylisavpn.android.AcceptanceRunner"
        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        buildConfigField("String", "WEBSITE_BASE_URL", "\"$websiteBaseUrl\"")
        buildConfigField("String", "SOURCE_SHA", "\"$sourceSha\"")
        buildConfigField("String", "BILLING_RETURN_SCHEME", "\"prettylisavpn-test\"")
        manifestPlaceholders["billingReturnScheme"] = "prettylisavpn-test"
    }
    // Public development key only. Never use this identity for release signing.
    signingConfigs {
        create("privateRelease") {
            storeFile = releaseStore?.let { file(it) }
            storePassword = releasePassword
            keyAlias = releaseAlias
            keyPassword = releasePassword
            storeType = "PKCS12"
        }
        getByName("debug") {
            storeFile = rootProject.file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".dev"
        }
        release {
            isDebuggable = false
            buildConfigField("String", "BILLING_RETURN_SCHEME", "\"prettylisavpn\"")
            manifestPlaceholders["billingReturnScheme"] = "prettylisavpn"
            buildConfigField("String", "API_BASE_URL", "\"https://api.prettylisavpn.com\"")
            buildConfigField("String", "WEBSITE_BASE_URL", "\"https://prettylisavpn.com\"")
            if (!releaseVerificationOnly) signingConfig = signingConfigs.getByName("privateRelease")
            isMinifyEnabled = releaseOptimize
            isShrinkResources = releaseOptimize
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    bundle { language { enableSplit = false } } // All six locales work offline, including future AAB installs.
    // A standalone APK per CPU, never several APKs installed on one device.
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a", "x86", "x86_64")
            isUniversalApk = false
        }
    }
    buildFeatures {
        aidl = true
        compose = true
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        warningsAsErrors = true
        checkDependencies = false
        // Keep online update notices visible without making a pinned build time-dependent.
        // API compatibility, resource and security warnings still fail CI.
        informational += setOf("GradleDependency", "AndroidGradlePluginVersion", "NewerVersionAvailable")
    }
    packaging {
        // Direct APK downloads: compress native code and let Android extract it.
        jniLibs.useLegacyPackaging = true
        // Use the Apache-2.0 wrapper and MIT wireguard-go; exclude GPL command-line utilities.
        jniLibs.excludes += setOf("**/libwg.so", "**/libwg-quick.so")
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

dependencies {
    implementation("com.google.zxing:core:3.5.3")
    if (!television) {
        implementation("com.journeyapps:zxing-android-embedded:4.3.0")
        implementation(libs.androidx.fragment)
    }
    releaseImplementation(platform(libs.firebase.bom))
    releaseImplementation(libs.firebase.analytics)
    // Play Services' transitive Fragment 1.0 cannot support Activity Result APIs.
    releaseImplementation(libs.androidx.fragment)
    implementation(files("libs/managed.aar"))
    implementation(libs.wireguard.tunnel)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.icons)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.navigation.compose)

    implementation(libs.okhttp.core)
    implementation(libs.gson)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)

    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.test)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.test.espresso)
    androidTestImplementation(libs.androidx.test.uiautomator)
}
