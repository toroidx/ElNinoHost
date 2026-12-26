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
    description: 'AndroidX, Kotlin style, heap size, and explicit stub-build guard (default false = fail fast if libnode.so is missing).',
    content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true

# Set to true ONLY to compile a diagnostics-only APK without embedded libnode.so.
# Default false fails fast so a stub is never mistaken for a functional Node.js build.
elnino.allowStubBuild=false
`,
  },
  {
    path: 'gradle/libs.versions.toml',
    category: 'Gradle & Native',
    language: 'toml',
    description: 'Version catalog targeting Android Studio Meerkat+, Kotlin 2.1, Compose Material 3, DocumentFile, DataStore, and BouncyCastle.',
    content: `[versions]
agp = "8.9.1"
kotlin = "2.1.10"
coreKtx = "1.15.0"
lifecycle = "2.8.7"
activityCompose = "1.10.1"
composeBom = "2025.02.00"
coroutines = "1.10.1"
datastore = "1.1.3"
documentfile = "1.0.1"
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
androidx-datastore-preferences = { group = "androidx.datastore", name = "datastore-preferences", version.ref = "datastore" }
androidx-documentfile = { group = "androidx.documentfile", name = "documentfile", version.ref = "documentfile" }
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
    description: 'Standalone ARM64 release config with Kotlin 2.1 top-level compilerOptions, env-var-only release signing, pinned NDK r27c, fail-fast libnode.so & tools/host.js guards, and 16 KB alignment.',
    content: `import org.jetbrains.kotlin.gradle.dsl.JvmTarget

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
    .replace('\\\\', '/')
    .removePrefix("./")
    .removePrefix("/")

val libNodeSoFile = file("src/main/jniLibs/arm64-v8a/libnode.so")
val nodeHeaderFile = file("src/main/cpp/include/node/node.h")
val packagedEntryFile = file("src/main/assets/elnino-host/\$defaultEntryFile")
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
    // Use API 36 until Android 17 (API 37) SDK platform is installed in SDK Manager.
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
        buildConfigField("String", "ELNINO_DEFAULT_ENTRY_FILE", "\\"\$defaultEntryFile\\"")

        ndk {
            // Standalone ARM64-only APK targeting OnePlus 13R.
            abiFilters += listOf("arm64-v8a")
        }

        externalNativeBuild {
            cmake {
                arguments += listOf(
                    "-DANDROID_STL=c++_shared",
                    "-DELNINO_ALLOW_STUB_BUILD=\${if (allowStubBuild) "ON" else "OFF"}",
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
            // Keep true until libnode.so is verified 16 KB page-aligned via llvm-readelf (LOAD align >= 0x4000).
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
        // Keep JS, cert, and payload files intact without accidental re-compression surprises.
        noCompress += listOf("pem", "key", "crt", "bin", "wasm", "gz")
    }
}

// Fail fast on release builds if embedded Node.js or the original ElNino entry file is missing.
val verifyStandaloneReleaseInputs = tasks.register("verifyStandaloneReleaseInputs") {
    group = "verification"
    description = "Verifies ARM64 libnode.so, Node headers, and packaged original ElNino entry file before release build."
    doLast {
        if (allowStubBuild) {
            throw GradleException(
                "Refusing to build a release APK with elnino.allowStubBuild=true. " +
                    "A standalone release must embed real ARM64 libnode.so."
            )
        }
        val missing = mutableListOf<String>()
        if (!libNodeSoFile.exists()) missing += libNodeSoFile.path
        if (!nodeHeaderFile.exists()) missing += nodeHeaderFile.path
        if (!packagedEntryFile.exists()) missing += packagedEntryFile.path
        if (missing.isNotEmpty()) {
            throw GradleException(
                "Standalone release APK aborted — missing required packaged files:\\n" +
                    missing.joinToString("\\n") { "  - \$it" } +
                    "\\nSee BUILD_INSTRUCTIONS.md for exact setup steps."
            )
        }
    }
}

tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    dependsOn(verifyStandaloneReleaseInputs)
}

// Kotlin 2.1 compilerOptions MUST live outside the android { } block.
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
    description: 'Fail-fast CMake build that refuses to silently emit a stub unless ELNINO_ALLOW_STUB_BUILD=ON is passed explicitly.',
    content: `cmake_minimum_required(VERSION 3.22.1)
project("elnino_node_bridge")

option(ELNINO_ALLOW_STUB_BUILD "Allow building diagnostics-only stub without libnode.so" OFF)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(LIBNODE_DIR "\${CMAKE_SOURCE_DIR}/../jniLibs/\${ANDROID_ABI}")
set(LIBNODE_SO "\${LIBNODE_DIR}/libnode.so")
set(NODE_INCLUDE_DIR "\${CMAKE_SOURCE_DIR}/include/node")

add_library(elnino-node-bridge SHARED native-node-bridge.cpp)

# Android 15/16/17 16 KB memory page ELF alignment.
target_link_options(elnino-node-bridge PRIVATE "-Wl,-z,max-page-size=16384")

if(EXISTS "\${LIBNODE_SO}" AND EXISTS "\${NODE_INCLUDE_DIR}/node.h")
    message(STATUS "ElNino Host: Linking prebuilt libnode.so from \${LIBNODE_SO} (ABI=\${ANDROID_ABI})")
    add_library(libnode SHARED IMPORTED)
    set_target_properties(libnode PROPERTIES IMPORTED_LOCATION "\${LIBNODE_SO}")

    target_include_directories(elnino-node-bridge PRIVATE "\${NODE_INCLUDE_DIR}")
    target_compile_definitions(elnino-node-bridge PRIVATE ELNINO_HAS_LIBNODE=1)
    target_link_libraries(elnino-node-bridge libnode log)
elseif(ELNINO_ALLOW_STUB_BUILD)
    message(WARNING "ElNino Host: ELNINO_ALLOW_STUB_BUILD=ON — compiling DIAGNOSTICS-ONLY STUB (Node.js will NOT run).")
    target_compile_definitions(elnino-node-bridge PRIVATE ELNINO_HAS_LIBNODE=0)
    target_link_libraries(elnino-node-bridge log)
else()
    message(FATAL_ERROR
        "ElNino Host build aborted: missing embedded Node.js runtime dependencies for ABI '\${ANDROID_ABI}'.\\n"
        "Required files:\\n"
        "  1. \${LIBNODE_SO}\\n"
        "  2. \${NODE_INCLUDE_DIR}/node.h (plus companion include/node headers)\\n"
        "See BUILD_INSTRUCTIONS.md. To build a diagnostics-only APK without Node.js, pass -Pelnino.allowStubBuild=true.")
endif()
`,
  },
  {
    path: 'app/src/main/cpp/native-node-bridge.cpp',
    category: 'Gradle & Native',
    language: 'cpp',
    description: 'Hardened JNI bridge with EINTR-safe native stdout/stderr pipe redirection, single-isolate state queries, and contiguous argv memory.',
    content: `#include <jni.h>
#include <string>
#include <vector>
#include <cstdlib>
#include <cstdio>
#include <cerrno>
#include <cstring>
#include <atomic>
#include <thread>
#include <unistd.h>
#include <android/log.h>

#if ELNINO_HAS_LIBNODE
#include "node.h"
#endif

#define LOG_TAG "ElNinoNodeJNI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

static std::atomic<bool> gNodeStarted(false);
static std::atomic<bool> gNodeExited(false);
static std::atomic<bool> gStdioRedirected(false);

static void pipeReaderThread(int readFd, int priority, const char* tag) {
    char buf[1024];
    for (;;) {
        ssize_t count = read(readFd, buf, sizeof(buf) - 1);
        if (count > 0) {
            buf[count] = '\\0';
            while (count > 0 && (buf[count - 1] == '\\n' || buf[count - 1] == '\\r')) {
                buf[--count] = '\\0';
            }
            if (count > 0) {
                __android_log_print(priority, tag, "%s", buf);
            }
        } else if (count < 0 && errno == EINTR) {
            continue;
        } else {
            break;
        }
    }
    close(readFd);
}

static void ensureStdioRedirected() {
    if (gStdioRedirected.exchange(true)) {
        return;
    }
    int stdoutPipe[2] = {-1, -1};
    int stderrPipe[2] = {-1, -1};

    if (pipe(stdoutPipe) == 0) {
        setvbuf(stdout, nullptr, _IOLBF, 0);
        if (stdoutPipe[1] != STDOUT_FILENO) {
            dup2(stdoutPipe[1], STDOUT_FILENO);
            close(stdoutPipe[1]);
        }
        std::thread(pipeReaderThread, stdoutPipe[0], ANDROID_LOG_INFO, "ElNinoNodeOut").detach();
    }
    if (pipe(stderrPipe) == 0) {
        setvbuf(stderr, nullptr, _IONBF, 0);
        if (stderrPipe[1] != STDERR_FILENO) {
            dup2(stderrPipe[1], STDERR_FILENO);
            close(stderrPipe[1]);
        }
        std::thread(pipeReaderThread, stderrPipe[0], ANDROID_LOG_ERROR, "ElNinoNodeErr").detach();
    }
}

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

extern "C" JNIEXPORT jboolean JNICALL
Java_com_elnino_host_runtime_NodeRuntimeBridge_hasNodeBeenStarted(
        JNIEnv* /*env*/,
        jobject /*thiz*/) {
    return gNodeStarted.load() ? JNI_TRUE : JNI_FALSE;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_elnino_host_runtime_NodeRuntimeBridge_hasNodeExited(
        JNIEnv* /*env*/,
        jobject /*thiz*/) {
    return gNodeExited.load() ? JNI_TRUE : JNI_FALSE;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_elnino_host_runtime_NodeRuntimeBridge_getNativeAbiInfo(
        JNIEnv* env,
        jobject /*thiz*/) {
#if defined(__aarch64__)
    const char* abi = "arm64-v8a";
#else
    const char* abi = "unsupported-abi";
#endif
    return env->NewStringUTF(abi);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_elnino_host_runtime_NodeRuntimeBridge_startNodeWithArguments(
        JNIEnv* env,
        jobject /*thiz*/,
        jobjectArray arguments) {
#if !ELNINO_HAS_LIBNODE
    (void)env;
    (void)arguments;
    LOGE("Stub build: libnode.so was not linked. Rebuild with arm64-v8a/libnode.so and include/node/node.h.");
    return -1001;
#else
    if (gNodeStarted.exchange(true)) {
        // V8/Node.js cannot be re-initialized in the same OS process lifetime.
        LOGE("Node.js runtime was already started in this process; restart app process to reboot Node.");
        return -1002;
    }

    ensureStdioRedirected();

    jsize argument_count = env->GetArrayLength(arguments);
    if (argument_count <= 0) {
        gNodeStarted.store(false);
        return -1004;
    }

    size_t c_arguments_size = 0;
    for (jsize i = 0; i < argument_count; i++) {
        jstring arg = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char* str = env->GetStringUTFChars(arg, nullptr);
        c_arguments_size += strlen(str) + 1;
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
    for (jsize i = 0; i < argument_count; i++) {
        jstring arg = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char* str = env->GetStringUTFChars(arg, nullptr);
        size_t len = strlen(str);
        memcpy(current, str, len + 1);
        argv[i] = current;
        current += len + 1;
        env->ReleaseStringUTFChars(arg, str);
        env->DeleteLocalRef(arg);
    }

    LOGI("Starting embedded Node.js runtime (%d args)", static_cast<int>(argument_count));
    int result = node::Start(static_cast<int>(argument_count), argv.data());
    LOGI("Embedded Node.js runtime exited with code %d", result);

    gNodeExited.store(true);
    free(args_buffer);
    return result;
#endif
}
`,
  },
];
