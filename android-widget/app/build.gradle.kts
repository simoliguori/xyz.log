plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "dev.simol.xyzlog"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.simol.xyzlog"
        minSdk = 26
        targetSdk = 35
        // CI injects these from the release tag (VERSION_NAME) and run number
        // (VERSION_CODE); local builds fall back to the baseline below.
        versionCode = System.getenv("VERSION_CODE")?.toIntOrNull() ?: 4
        versionName = System.getenv("VERSION_NAME") ?: "0.3.2"
    }

    // Release signing is driven by env vars (set in CI from repo secrets). When
    // they're absent (local debug builds) the release config is simply not created,
    // so `assembleDebug` never needs a keystore.
    val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
    if (ksPath != null) {
        signingConfigs {
            create("release") {
                storeFile = file(ksPath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // no keystore: the key of the computer it is built on, the same as its debug builds
            signingConfig = signingConfigs.getByName(if (ksPath != null) "release" else "debug")
        }
    }

    // fonts that may not be given to others stay out of the app
    androidResources {
        ignoreAssetsPatterns.add("!*.otf")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.09.03"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.9.2")

    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("androidx.core:core-ktx:1.13.1")
    // widget lists sent with the update itself, no list service to rebind
    implementation("androidx.core:core-remoteviews:1.1.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    // hosts the shared web UI full-screen (WebViewAssetLoader serves it over https)
    implementation("androidx.webkit:webkit:1.11.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
