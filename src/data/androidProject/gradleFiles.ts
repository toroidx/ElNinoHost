import { ProjectFile } from './types';

export const gradleFiles: ProjectFile[] = [
  {
    path: 'settings.gradle.kts',
    category: 'Gradle & Native',
    language: 'gradle',
    description: 'Root Gradle settings with Maven Central and Google repositories.',
    content: `pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\\\.android.*")
                includeGroupByRegex("com\\\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "ElNinoHost"
include(":app")
`,
  },
  {
    path: 'build.gradle.kts',
    category: 'Gradle & Native',
    language: 'gradle',
    description: 'Top-level Gradle Kotlin DSL plugin declarations.',
    content: `plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
}
`,
  },
  {
    path: 'gradle.properties',
    category: 'Gradle & Native',
    language: 'properties',
    description: 'AndroidX, Kotlin code style, and JVM heap settings.',
    content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
  },
  {
    path: 'gradle/libs.versions.toml',
    category: 'Gradle & Native',
    language: 'toml',
    description: 'Version catalog targeting modern Android Studio, Kotlin 2.1, Compose Material 3, DataStore, and BouncyCastle.',
    content: `[versions]
agp = "8.9.1"
kotlin = "2.1.10"
coreKtx = "1.15.0"
lifecycle = "2.8.7"
activityCompose = "1.10.1"
composeBom = "2025.02.00"
navigationCompose = "2.8.8"
coroutines = "1.10.1"
datastore = "1.1.3"
bouncycastle = "1.80"

[libraries]
androidx-core-ktx = { group = "androidx.core", name = "core-ktx", version.ref = "coreKtx" }
androidx-lifecycle-runtime-ktx = { group = "androidx.lifecycle", name = "lifecycle-runtime-ktx", version.ref = "lifecycle" }
androidx-lifecycle-viewmodel-compose = { group = "androidx.lifecycle", name = "lifecycle-viewmodel-compose", version.ref = "lifecycle" }
androidx-activity-compose = { group = "androidx.activity", name = "activity-compose", version.ref = "activityCompose" }
androidx-compose-bom = { group = "androidx.compose", name = "compose-bom", version.ref = "composeBom" }
androidx-compose-ui = { group = "androidx.compose.ui", name = "ui" }
androidx-compose-ui-graphics = { group = "androidx.compose.ui", name = "ui-graphics" }
androidx-compose-ui-tooling-preview = { group = "androidx.compose.ui", name = "ui-tooling-preview" }
androidx-compose-material3 = { group = "androidx.compose.material3", name = "material3" }
androidx-compose-material-icons = { group = "androidx.compose.material", name = "material-icons-extended" }
androidx-navigation-compose = { group = "androidx.navigation", name = "navigation-compose", version.ref = "navigationCompose" }
androidx-datastore-preferences = { group = "androidx.datastore", name = "datastore-preferences", version.ref = "datastore" }
kotlinx-coroutines-android = { group = "org.jetbrains.kotlinx", name = "kotlinx-coroutines-android", version.ref = "coroutines" }
bouncycastle-bcpkix = { group = "org.bouncycastle", name = "bcpkix-jdk18on", version.ref = "bouncycastle" }

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }
kotlin-compose = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }
`,
  },
  {
    path: 'app/build.gradle.kts',
    category: 'Gradle & Native',
    language: 'gradle',
    description: 'App module config targeting arm64-v8a (OnePlus 13R), minSdk 26 (Android 8.0), compileSdk/targetSdk 36 (bump to 37 when Android 17 SDK is installed).',
    content: `plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.elnino.host"
    // Use 36 if Android 17 (API 37) SDK platform is not yet installed in your Android Studio SDK Manager.
    compileSdk = 36

    defaultConfig {
        applicationId = "com.elnino.host"
        minSdk = 26 // Android 8.0 Oreo
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"

        ndk {
            // Target OnePlus 13R ARM64 exclusively to minimize APK size.
            abiFilters += listOf("arm64-v8a")
        }

        externalNativeBuild {
            cmake {
                arguments += listOf(
                    "-DANDROID_STL=c++_shared",
                    // Required for 16 KB memory page devices on Android 15/16/17.
                    "-DCMAKE_SHARED_LINKER_FLAGS=-Wl,-z,max-page-size=16384"
                )
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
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
            // Set false when libnode.so is 16 KB page-aligned for direct mmap loading on Android 15+.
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
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.bouncycastle.bcpkix)
}
`,
  },
  {
    path: 'app/proguard-rules.pro',
    category: 'Gradle & Native',
    language: 'properties',
    description: 'Keep rules for JNI native Node bridge and BouncyCastle ASN.1 providers.',
    content: `-keepclasseswithmembernames class com.elnino.host.runtime.NodeRuntimeBridge {
    native <methods>;
}
-keep class org.bouncycastle.** { *; }
-dontwarn org.bouncycastle.**
`,
  },
  {
    path: 'app/src/main/cpp/CMakeLists.txt',
    category: 'Gradle & Native',
    language: 'cpp',
    description: 'CMake script that builds libelnino-node-bridge.so and links prebuilt arm64-v8a libnode.so when present.',
    content: `cmake_minimum_required(VERSION 3.22.1)
project("elnino_node_bridge")

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(LIBNODE_DIR "\${CMAKE_SOURCE_DIR}/../jniLibs/\${ANDROID_ABI}")
set(LIBNODE_SO "\${LIBNODE_DIR}/libnode.so")
set(NODE_INCLUDE_DIR "\${CMAKE_SOURCE_DIR}/include/node")

add_library(elnino-node-bridge SHARED native-node-bridge.cpp)

if(EXISTS "\${LIBNODE_SO}" AND EXISTS "\${NODE_INCLUDE_DIR}/node.h")
    message(STATUS "ElNino Host: Linking prebuilt libnode.so from \${LIBNODE_SO}")
    add_library(libnode SHARED IMPORTED)
    set_target_properties(libnode PROPERTIES IMPORTED_LOCATION "\${LIBNODE_SO}")

    target_include_directories(elnino-node-bridge PRIVATE "\${NODE_INCLUDE_DIR}")
    target_compile_definitions(elnino-node-bridge PRIVATE ELNINO_HAS_LIBNODE=1)
    target_link_libraries(elnino-node-bridge libnode log)
else()
    message(WARNING "ElNino Host: Prebuilt libnode.so or include/node/node.h not found yet. Building stub bridge that reports MISSING_LIBNODE at runtime.")
    target_compile_definitions(elnino-node-bridge PRIVATE ELNINO_HAS_LIBNODE=0)
    target_link_libraries(elnino-node-bridge log)
endif()
`,
  },
  {
    path: 'app/src/main/cpp/native-node-bridge.cpp',
    category: 'Gradle & Native',
    language: 'cpp',
    description: 'JNI wrapper that invokes node::Start(argc, argv) with contiguous argument memory on a dedicated native thread.',
    content: `#include <jni.h>
#include <string>
#include <vector>
#include <cstdlib>
#include <cstring>
#include <atomic>
#include <android/log.h>

#if ELNINO_HAS_LIBNODE
#include "node.h"
#endif

#define LOG_TAG "ElNinoNodeJNI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

static std::atomic<bool> gNodeStarted(false);

extern "C" JNIEXPORT jboolean JNICALL
Java_com_elnino_host_runtime_NodeRuntimeBridge_isEmbeddedNodeCompiled(
        JNIEnv* /*env*/,
        jobject /*thiz*/) {
#if ELNINO_HAS_LIBNODE
    return JNI_TRUE;
#else
    return JNI_FALSE;
#endif
}

extern "C" JNIEXPORT jint JNICALL
Java_com_elnino_host_runtime_NodeRuntimeBridge_startNodeWithArguments(
        JNIEnv* env,
        jobject /*thiz*/,
        jobjectArray arguments) {
#if !ELNINO_HAS_LIBNODE
    (void)env;
    (void)arguments;
    LOGE("libnode.so was not bundled at build time. Follow BUILD_INSTRUCTIONS.md to add arm64-v8a/libnode.so.");
    return -1001;
#else
    if (gNodeStarted.exchange(true)) {
        // Node.js / V8 isolate can only be initialized once per Android process.
        LOGE("Node.js runtime has already been started in this process.");
        return -1002;
    }

    jsize argument_count = env->GetArrayLength(arguments);
    int c_arguments_size = 0;

    for (int i = 0; i < argument_count; i++) {
        jstring arg = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char* str = env->GetStringUTFChars(arg, nullptr);
        c_arguments_size += static_cast<int>(strlen(str)) + 1;
        env->ReleaseStringUTFChars(arg, str);
        env->DeleteLocalRef(arg);
    }

    // Node.js/libuv requires argv strings to occupy one contiguous buffer.
    char* args_buffer = static_cast<char*>(calloc(c_arguments_size, sizeof(char)));
    if (!args_buffer) {
        gNodeStarted.store(false);
        return -1003;
    }

    std::vector<char*> argv(argument_count);
    char* current = args_buffer;

    for (int i = 0; i < argument_count; i++) {
        jstring arg = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char* str = env->GetStringUTFChars(arg, nullptr);
        size_t len = strlen(str);
        memcpy(current, str, len + 1);
        argv[i] = current;
        current += len + 1;
        env->ReleaseStringUTFChars(arg, str);
        env->DeleteLocalRef(arg);
    }

    LOGI("Starting embedded Node.js runtime with %d arguments", static_cast<int>(argument_count));
    int result = node::Start(static_cast<int>(argument_count), argv.data());
    LOGI("Embedded Node.js runtime exited with code %d", result);

    free(args_buffer);
    return result;
#endif
}
`,
  },
];
