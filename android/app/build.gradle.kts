plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "com.gami13.gamimediaharvester"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    androidResources {
        generateLocaleConfig = true
    }

    defaultConfig {
        applicationId = "com.gami13.gamimediaharvester"
        minSdk = 33
        targetSdk = 35
        versionCode = 2
        versionName = "0.2.4"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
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
    }
}

val localeTask = tasks.register<GenerateLocaleCodeEnumTask>("generateLanguageList") {
    resourcesDir.set(project.file("./src/main/res"))
    outputFile.set(project.file("./src/main/java/com/gami13/gamimediaharvester/locales/LanguageList.kt"))
}

tasks.named("preBuild").configure {
    dependsOn(localeTask)
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.material.icons.extended)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    debugImplementation(libs.androidx.ui.tooling)
    testImplementation(libs.junit)
}
