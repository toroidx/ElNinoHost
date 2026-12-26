package com.elnino.host.core

import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import com.elnino.host.BuildConfig
import com.elnino.host.data.LogStore
import com.elnino.host.model.ElNinoBundleInfo
import com.elnino.host.model.HostMode
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class AssetExtractor(private val context: Context) {

    val targetRoot: File
        get() = File(context.filesDir, "elnino-host")

    private val stampFile: File
        get() = File(targetRoot, ".extract_version")

    private val bridgeFiles = setOf("android-bridge.js", "bridge-selftest.js", "DROP_ELNINO_FILES_HERE.txt")

    private val requiredOfflineFiles = listOf(
        "android-bridge.js",
        "tools/host.js",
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

    fun findMissingRequiredFiles(): List<String> {
        return requiredOfflineFiles.filter { rel ->
            val f = File(targetRoot, rel)
            !f.exists() || !f.isFile || f.length() <= 0L
        }
    }

    fun ensureExtracted(configuredEntry: String, activeMode: HostMode): ElNinoBundleInfo {
        val currentVersion = "${BuildConfig.VERSION_CODE}-${BuildConfig.VERSION_NAME}"
        val missingBefore = findMissingRequiredFiles()
        val needsExtract = !targetRoot.exists() ||
            !stampFile.exists() ||
            stampFile.readText().trim() != currentVersion ||
            missingBefore.isNotEmpty()

        if (needsExtract) {
            targetRoot.mkdirs()
            val copied = copyAssetTree("elnino-host", targetRoot)
            val missingAfter = findMissingRequiredFiles()
            if (missingAfter.isEmpty()) {
                stampFile.writeText(currentVersion)
                LogStore.info("Assets", "Extracted and verified $copied offline files in ${targetRoot.absolutePath}")
            } else {
                LogStore.error("Assets", "Offline asset verification failed after extraction. Missing: ${missingAfter.joinToString(", ")}")
            }
        }

        return inspect(configuredEntry, activeMode)
    }

    fun inspect(configuredEntry: String, activeMode: HostMode): ElNinoBundleInfo {
        targetRoot.mkdirs()
        val resolvedRaw = resolveEntryFileName(configuredEntry)
        val normalized = normalizeRelativePath(resolvedRaw)
        val discoveredJs = targetRoot.walkTopDown()
            .filter { it.isFile && it.extension.equals("js", ignoreCase = true) }
            .map { it.relativeTo(targetRoot).path.replace('\\', '/') }
            .filter { !bridgeFiles.contains(it) }
            .sorted()
            .toList()

        val totalFiles = targetRoot.walkTopDown()
            .filter { it.isFile && !it.name.startsWith(".") }
            .count()

        val missing = findMissingRequiredFiles()
        val (valid, error) = validateEntry(normalized)
        return ElNinoBundleInfo(
            extractedDirPath = targetRoot.absolutePath,
            entryFileFound = valid,
            entryFileName = normalized,
            entryValidationError = error,
            discoveredJsFiles = discoveredJs,
            fileCount = totalFiles,
            activeHostMode = activeMode,
            offlineAssetsVerified = missing.isEmpty() && valid,
            missingRequiredFiles = missing
        )
    }

    fun validateEntry(relativePath: String): Pair<Boolean, String?> {
        val clean = normalizeRelativePath(relativePath)
        if (clean.isBlank()) {
            return false to "No entry file configured. Set a relative path such as tools/host.js or import your ElNino folder."
        }
        if (clean.contains("..")) {
            return false to "Invalid entry path '$clean': parent traversal (..) is not permitted."
        }
        val rootCanonical = targetRoot.canonicalFile
        val targetFile = File(targetRoot, clean).canonicalFile
        if (!targetFile.path.startsWith(rootCanonical.path + File.separator)) {
            return false to "Entry path '$clean' escapes elnino-host directory."
        }
        if (!targetFile.exists()) {
            return false to "Entry file not found: elnino-host/$clean"
        }
        if (!targetFile.isFile) {
            return false to "Entry path is a directory, not a file: elnino-host/$clean"
        }
        return true to null
    }

    /**
     * Imports an entire original ElNino directory selected via Android Storage Access Framework
     * (ActivityResultContracts.OpenDocumentTree) into filesDir/elnino-host/ without overwriting bridge scripts.
     */
    fun importDirectoryFromUri(treeUri: Uri): Int {
        val docRoot = DocumentFile.fromTreeUri(context, treeUri)
            ?: throw IllegalArgumentException("Could not open selected directory URI.")
        targetRoot.mkdirs()
        return copyDocumentTree(docRoot, targetRoot, "")
    }

    private fun copyDocumentTree(node: DocumentFile, destDir: File, relPrefix: String): Int {
        var count = 0
        for (child in node.listFiles()) {
            val name = child.name ?: continue
            val relPath = if (relPrefix.isEmpty()) name else "$relPrefix/$name"
            if (child.isDirectory) {
                if (name == ".git" || name == "node_modules") continue
                val subDir = File(destDir, name).apply { mkdirs() }
                count += copyDocumentTree(child, subDir, relPath)
            } else if (child.isFile) {
                if (bridgeFiles.contains(relPath)) continue
                val outFile = File(destDir, name)
                outFile.parentFile?.mkdirs()
                context.contentResolver.openInputStream(child.uri)?.use { input ->
                    FileOutputStream(outFile).use { output -> input.copyTo(output) }
                }
                count++
            }
        }
        return count
    }

    fun normalizeRelativePath(raw: String): String {
        return raw.trim()
            .replace('\\', '/')
            .removePrefix("./")
            .removePrefix("/")
    }

    private fun resolveEntryFileName(configured: String): String {
        if (configured.isNotBlank()) return configured
        val cfg = File(targetRoot, "elnino.config.json")
        if (!cfg.exists()) return ""
        return try {
            val json = JSONObject(cfg.readText())
            json.optString("entryFile", "")
        } catch (_: Exception) {
            ""
        }
    }

    private fun copyAssetTree(assetPath: String, destDir: File): Int {
        val children = context.assets.list(assetPath) ?: return 0
        if (children.isEmpty()) {
            destDir.parentFile?.mkdirs()
            context.assets.open(assetPath).use { input ->
                FileOutputStream(destDir).use { output -> input.copyTo(output) }
            }
            return 1
        }
        destDir.mkdirs()
        var count = 0
        for (child in children) {
            count += copyAssetTree("$assetPath/$child", File(destDir, child))
        }
        return count
    }
}
