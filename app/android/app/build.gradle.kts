plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "dev.dshsolo.dsh_solo"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        // flutter_local_notifications 依赖 java.time 等 API 的低版本回退
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "dev.dshsolo.dsh_solo"
        manifestPlaceholders["appLabel"] = "DSH-SOLO"
        if (System.getenv("DSH_LOCAL_PREVIEW") == "1") {
            applicationIdSuffix = ".preview"
            manifestPlaceholders["appLabel"] = "DSH-SOLO Preview"
        }
        if (System.getenv("DSH_LOCAL_E2EE") == "1") {
            ndk { abiFilters.clear(); abiFilters.add("arm64-v8a") }
        }
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        create("release") {
            val keyPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (!keyPath.isNullOrBlank()) {
                storeFile = file(keyPath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            // Local E2EE validation may coexist with the installed stable app.
            if (System.getenv("DSH_LOCAL_E2EE") == "1") {
                applicationIdSuffix = ".e2ee"
                manifestPlaceholders["appLabel"] = "DSH-SOLO E2EE"
            }
        }
        release {
            // Production releases require the persistent signing key from environment variables.
            signingConfig = signingConfigs.getByName(
                if (System.getenv("DSH_LOCAL_PREVIEW") == "1") "debug" else "release"
            )
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")
}
