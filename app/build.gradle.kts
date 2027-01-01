plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.gms.google-services")
}

// Op GitHub krijgt elke build automatisch een hoger versienummer (ook nodig voor App Distribution).
val buildNummer = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
// Versie 3: build 95 = 3.0, 96 = 3.1, ... Versie 2: build 73 = 2.0, 74 = 2.1, ... (oudere builds heetten 1.<build>). Zelfde regel in .github/workflows/apk.yml.
val versie2Start = 73
val versie3Start = 95
val versieNaam = if (buildNummer >= versie3Start) "3.${buildNummer - versie3Start}" else if (buildNummer >= versie2Start) "2.${buildNummer - versie2Start}" else "1.$buildNummer"
val githubRepo = System.getenv("GITHUB_REPOSITORY") ?: ""
val webAppUrl = System.getenv("WEB_APP_URL")?.takeIf { it.isNotBlank() }
    ?: "https://script.google.com/macros/s/AKfycbzF0MFCIRiDOEi1-A5j4P00APBKe4PDUEojaTAy1AOC3NZdGHDCxAUrwdtL0qe_7P3QEg/exec"
val keystoreBestand = System.getenv("KEYSTORE_FILE")

android {
    namespace = "com.yves.cleaningapp"
    compileSdk = 35

    defaultConfig {
        // Zelfde pakketnaam als de Android-app in het Firebase-project "Cleaning melding app".
        applicationId = "be.cleaning.meldingen"
        minSdk = 29
        targetSdk = 35
        versionCode = buildNummer
        versionName = versieNaam
        buildConfigField("int", "VERSIE2_START", "$versie2Start")
        buildConfigField("int", "VERSIE3_START", "$versie3Start")
        buildConfigField("String", "GITHUB_REPO", "\"$githubRepo\"")
        buildConfigField("String", "WEB_APP_URL", "\"$webAppUrl\"")
    }

    signingConfigs {
        create("release") {
            if (keystoreBestand != null) {
                storeFile = file(keystoreBestand)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (keystoreBestand != null) signingConfigs.getByName("release")
            else signingConfigs.getByName("debug")
        }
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
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("com.google.zxing:core:3.5.3")
    implementation("androidx.glance:glance-appwidget:1.1.1")
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-messaging")
    implementation("com.google.firebase:firebase-auth")
    // Updates via Firebase App Distribution (gratis); de app wordt niet via de Play Store verdeeld.
    implementation("com.google.firebase:firebase-appdistribution:16.0.0-beta17")
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")
    implementation("androidx.fragment:fragment-ktx:1.8.5")
    // Taalkeuze per app (Nederlands, Frans, Engels): AppCompatDelegate.setApplicationLocales, ook op Android 10-12.
    implementation("androidx.appcompat:appcompat:1.7.0")
}
