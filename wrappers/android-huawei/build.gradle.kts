// Versions checked for compileSdk/targetSdk 36 (Google Play requirement since 31 Aug 2026).
// Kotlin 2.3.21 is in the range Kotlin tests with AGP 8.13 (8.2.2–9.0.0), and the R8 of AGP 8.13.2 supports Kotlin 2.3.
plugins {
    id("com.android.application") version "8.13.2" apply false
    id("org.jetbrains.kotlin.android") version "2.3.21" apply false
    id("com.google.gms.google-services") version "4.6.0" apply false
}
