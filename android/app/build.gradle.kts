plugins { id("com.android.application") }

val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
// The family's own app id, from family.json at the top of the repository
val familyAppId = Regex("\"app_id\"\\s*:\\s*\"([^\"]+)\"")
    .find(rootProject.file("../family.json").readText())?.groupValues?.get(1) ?: "org.familytree.app"

android {
    namespace = "org.familytree.app"
    compileSdk = 35

    defaultConfig {
        applicationId = familyAppId
        minSdk = 24          // Android 7 and newer
        targetSdk = 35       // Android 15
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
    }

    signingConfigs {
        // One fixed key so every new version installs over the old one.
        // The first build makes it (see .github/workflows/android.yml) and keeps it in the repository.
        create("family") {
            storeFile = file("family-release.jks")
            storePassword = "family-tree"
            keyAlias = "family"
            keyPassword = "family-tree"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("family")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // keeps the Kotlin libraries pulled in by AndroidX on one version
    implementation(platform("org.jetbrains.kotlin:kotlin-bom:1.8.22"))
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.core:core:1.13.1")
    implementation("androidx.activity:activity:1.9.3")
}
