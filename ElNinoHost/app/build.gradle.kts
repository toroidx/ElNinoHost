import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

val allowStubBuild: Boolean = providers
    .gradleProperty("elnino.allowStubBuild")
    .map { it.equals("true", ignoreCase = true) }
    .orElse(false)
    .get()

val defaultEntryFile: String = providers
    .gradleProperty("elnino.entryFile")
    .orElse(providers.environmentVariable("ELNINO_DEFAULT_ENTRY_FILE"))
    .orElse("tools/host.js")
    .get()
    .trim()
    .replace('\\', '/')
    .removePrefix("./")
    .removePrefix("/")

val libNodeSoFile = file("src/main/jniLibs/arm64-v8a/libnode.so")
val nodeHeaderFile = file("src/main/cpp/include/node/node.h")
val packagedEntryFile = file("src/main/assets/elnino-host/$defaultEntryFile")
val hasEmbeddedNode = libNodeSoFile.exists() && nodeHeaderFile.exists()
val isStubBuild = !hasEmbeddedNode

// Release signing is strictly environment-driven so no private keys or passwords live in Git.
val keystorePath = System.getenv("ELNINO_KEYSTORE_PATH")
val keystorePassword = System.getenv("ELNINO_KEYSTORE_PASSWORD")
val keyAliasEnv = System.getenv("ELNINO_KEY_ALIAS")
val keyPasswordEnv = System.getenv("ELNINO_KEY_PASSWORD")
val hasReleaseSigning =
    !keystorePath.isNullOrBlank() &&
    !keystorePassword.isNullOrBlank() &&
    !keyAliasEnv.isNullOrBlank() &&
    !keyPasswordEnv.isNullOrBlank() &&
    file(keystorePath).exists()

android {
    namespace = "com.elnino.host"
    compileSdk = 36
    ndkVersion = "27.2.12479018"

    defaultConfig {
        applicationId = "com.elnino.host"
        minSdk = 26 // Android 8.0 Oreo
        targetSdk = 36
        versionCode = 3
        versionName = "2.1.0"

        buildConfigField("boolean", "IS_STUB_BUILD", isStubBuild.toString())
        buildConfigField("boolean", "ALLOW_STUB_BUILD", allowStubBuild.toString())
        buildConfigField("String", "ELNINO_DEFAULT_ENTRY_FILE", "\"$defaultEntryFile\"")

        ndk {
            // Standalone ARM64-only APK targeting OnePlus 13R.
            abiFilters += listOf("arm64-v8a")
        }

        externalNativeBuild {
            cmake {
                arguments += listOf(
                    "-DANDROID_STL=c++_shared",
                    "-DELNINO_ALLOW_STUB_BUILD=${if (allowStubBuild) "ON" else "OFF"}",
                    "-DCMAKE_SHARED_LINKER_FLAGS=-Wl,-z,max-page-size=16384"
                )
            }
        }
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = keystorePassword
                keyAlias = keyAliasEnv
                keyPassword = keyPasswordEnv
                enableV1Signing = false
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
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

    buildFeatures {
        compose = true
        buildConfig = true
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }

    packaging {
        jniLibs {
            // Extract native libs cleanly to support ARM64 prebuilt libnode.so.
            useLegacyPackaging = true
            pickFirsts += listOf("lib/arm64-v8a/libc++_shared.so")
        }
        resources {
            excludes += listOf(
                "/META-INF/{AL2.0,LGPL2.1}",
                "META-INF/versions/9/OSGI-INF/MANIFEST.MF"
            )
        }
    }

    androidResources {
        noCompress += listOf("pem", "key", "crt", "elf", "bin", "wasm", "gz")
    }
}

val verifyStandaloneReleaseInputs = tasks.register("verifyStandaloneReleaseInputs") {
    group = "verification"
    description = "Verifies ARM64 libnode.so, Node headers, and all required offline ElNino runtime files before release build."
    doLast {
        if (allowStubBuild) {
            throw GradleException(
                "Refusing to build a release APK with elnino.allowStubBuild=true. " +
                    "A standalone release must embed real ARM64 libnode.so."
            )
        }
        val assetsRoot = file("src/main/assets/elnino-host")
        val requiredAssets = listOf(
            defaultEntryFile,
            "android-bridge.js",
            "index.html",
            "styles.css",
            "project-logo.png",
            "certs/localhost.pem",
            "elfldr.elf",
            "payloads/pldmgr_v0.6.6.elf",
            "src/main.js",
            "src/core.js",
            "src/userland.js",
            "src/firmware/supported.js",
            "src/firmware/impl.js"
        )
        val missing = mutableListOf<String>()
        if (!libNodeSoFile.exists()) missing += libNodeSoFile.path
        if (!nodeHeaderFile.exists()) missing += nodeHeaderFile.path
        requiredAssets.forEach { rel ->
            val f = file("${assetsRoot.path}/$rel")
            if (!f.exists() || f.length() <= 0L) missing += f.path
        }
        if (missing.isNotEmpty()) {
            throw GradleException(
                "Standalone release APK aborted — missing required packaged files:\n" +
                    missing.joinToString("\n") { "  - $it" }
            )
        }
    }
}

tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    dependsOn(verifyStandaloneReleaseInputs)
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.documentfile)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.bouncycastle.bcpkix)
}
