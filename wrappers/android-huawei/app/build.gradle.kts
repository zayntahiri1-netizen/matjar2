plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    // reads app/google-services.json (Firebase project matjar1-a6721, app com.matjar1.app)
    id("com.google.gms.google-services")
}

// Release signing comes from GitHub secrets (see .github/workflows/build.yml).
// Without them the build is still installable: it is signed with the debug key.
val releaseKeystore: String? = System.getenv("TAHIRO_KEYSTORE")
val hasReleaseKey = releaseKeystore != null && file(releaseKeystore).exists()

android {
    // Kotlin package of MainActivity; the store identity is applicationId below
    namespace = "com.tahiro.pos"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.matjar1.app"
        minSdk = 24            // Android 7.0 — covers every Huawei phone from 2019 (EMUI 9+)
        targetSdk = 36         // required by Google Play for new apps and updates since 31 Aug 2026
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "1.0.0"
        // the admin site on Firebase Hosting — same data as the website and the desktop program
        buildConfigField("String", "TAHIRO_URL", "\"https://matjar1-a6721.web.app/\"")
        vectorDrawables.useSupportLibrary = true
        resourceConfigurations += listOf("ar", "en", "fr", "es", "pt", "tr")
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = file(releaseKeystore!!)
                storeType = "pkcs12"
                storePassword = System.getenv("TAHIRO_STORE_PASSWORD")
                keyAlias = System.getenv("TAHIRO_KEY_ALIAS") ?: "upload"
                keyPassword = System.getenv("TAHIRO_KEY_PASSWORD") ?: System.getenv("TAHIRO_STORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName(if (hasReleaseKey) "release" else "debug")
        }
        debug {
            buildConfigField("String", "TAHIRO_URL", "\"http://10.0.2.2:3000/\"")
        }
    }

    buildFeatures {
        viewBinding = false
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("androidx.webkit:webkit:1.11.0")   // service workers + force dark on EMUI/HarmonyOS
    implementation("com.google.android.material:material:1.12.0") // UI kit only

    // Firebase (as given by the Firebase console for com.matjar1.app). Analytics needs Google Play
    // services to report; on Huawei phones without them the app works the same, it just sends no stats.
    implementation(platform("com.google.firebase:firebase-bom:35.3.0"))
    implementation("com.google.firebase:firebase-analytics")
}
