cmake_minimum_required(VERSION 3.22.1)
project("elnino_node_bridge")

option(ELNINO_ALLOW_STUB_BUILD "Allow building diagnostics-only stub without libnode.so" OFF)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(LIBNODE_DIR "${CMAKE_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}")
set(LIBNODE_SO "${LIBNODE_DIR}/libnode.so")
set(NODE_INCLUDE_DIR "${CMAKE_SOURCE_DIR}/include/node")

add_library(elnino-node-bridge SHARED native-node-bridge.cpp)

# Android 15/16/17 16 KB memory page ELF alignment.
target_link_options(elnino-node-bridge PRIVATE "-Wl,-z,max-page-size=16384")

if(EXISTS "${LIBNODE_SO}" AND EXISTS "${NODE_INCLUDE_DIR}/node.h")
    message(STATUS "ElNino Host: Linking prebuilt libnode.so from ${LIBNODE_SO} (ABI=${ANDROID_ABI})")
    add_library(libnode SHARED IMPORTED)
    set_target_properties(libnode PROPERTIES IMPORTED_LOCATION "${LIBNODE_SO}")

    target_include_directories(elnino-node-bridge PRIVATE "${NODE_INCLUDE_DIR}")
    target_compile_definitions(elnino-node-bridge PRIVATE ELNINO_HAS_LIBNODE=1)
    target_link_libraries(elnino-node-bridge libnode log)
elseif(ELNINO_ALLOW_STUB_BUILD)
    message(WARNING "ElNino Host: ELNINO_ALLOW_STUB_BUILD=ON — compiling DIAGNOSTICS-ONLY STUB (Node.js will NOT run).")
    target_compile_definitions(elnino-node-bridge PRIVATE ELNINO_HAS_LIBNODE=0)
    target_link_libraries(elnino-node-bridge log)
else()
    message(FATAL_ERROR
        "ElNino Host build aborted: missing embedded Node.js runtime dependencies for ABI '${ANDROID_ABI}'.\n"
        "Required files:\n"
        "  1. ${LIBNODE_SO}\n"
        "  2. ${NODE_INCLUDE_DIR}/node.h (plus companion include/node headers)\n"
        "See BUILD_INSTRUCTIONS.md. To build a diagnostics-only APK without Node.js, pass -Pelnino.allowStubBuild=true.")
endif()
