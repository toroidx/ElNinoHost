#include <jni.h>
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
            buf[count] = '\0';
            while (count > 0 && (buf[count - 1] == '\n' || buf[count - 1] == '\r')) {
                buf[--count] = '\0';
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
