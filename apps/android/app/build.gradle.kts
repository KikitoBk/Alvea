import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
}

// The same public values as the site, read where they are.
val site = Properties().apply { rootDir.resolve("../web/.env").reader().use(::load) }
val page = rootDir.resolve("../web/dist-widget")
val signing: String? = System.getenv("ALVEA_KEYSTORE")

android {
    namespace = "alvea.widget"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.kikitobk.alvea"
        minSdk = 26
        targetSdk = 36
        versionCode = (System.getenv("ALVEA_VERSION") ?: "1").toInt()
        versionName = "1.$versionCode"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "SUPABASE_URL", "\"${site.getProperty("VITE_SUPABASE_URL")}\"")
        buildConfigField("String", "SUPABASE_KEY", "\"${site.getProperty("VITE_SUPABASE_ANON_KEY")}\"")
        buildConfigField("String", "SITE", "\"https://kikitobk.github.io/Alvea/\"")
    }

    buildFeatures.buildConfig = true
    sourceSets["main"].assets.srcDir(page)

    // An update only installs over an app signed with the same key: it is kept out of the repository.
    if (signing != null) signingConfigs.create("alvea") {
        storeFile = file(signing)
        storePassword = System.getenv("ALVEA_KEYSTORE_PASSWORD")
        keyAlias = "alvea"
        keyPassword = System.getenv("ALVEA_KEYSTORE_PASSWORD")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("alvea") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions.unitTests.isIncludeAndroidResources = true
    lint.disable += setOf("SetTextI18n", "UseKtx", "GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
}

dependencies {
    implementation(project(":core"))
    implementation(libs.androidx.core)
    implementation(libs.androidx.webkit)
    testImplementation(testFixtures(project(":core")))
    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    androidTestImplementation(testFixtures(project(":core")))
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.junit)
}

// The page that opens over the Home screen is built with the site's own tools.
val pageIsThere = tasks.register("pageIsThere") {
    val html = page.resolve("widget.html")
    doLast { check(html.exists()) { "First, at the root of the repository: pnpm --filter @alvea/web widget" } }
}
tasks.named("preBuild") { dependsOn(pageIsThere) }
