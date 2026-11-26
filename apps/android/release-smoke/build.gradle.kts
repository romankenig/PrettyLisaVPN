plugins { alias(libs.plugins.android.application) }

android {
    namespace = "com.prettylisavpn.releasecheck"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.prettylisavpn.releasecheck"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "verification-only"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
dependencies {
    implementation(libs.junit)
    implementation(libs.androidx.test.runner)
    implementation(libs.androidx.test.junit)
    implementation(libs.gson)
}
