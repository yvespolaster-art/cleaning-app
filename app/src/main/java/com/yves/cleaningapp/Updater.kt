package com.yves.cleaningapp

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Zoekt nieuwe versies op GitHub (Releases) en installeert ze. */
object Updater {

    data class Update(val versie: Int, val titel: String, val apkUrl: String)

    val huidigeVersie: Int get() = BuildConfig.VERSION_CODE

    suspend fun zoek(): Update? = withContext(Dispatchers.IO) {
        val repo = BuildConfig.GITHUB_REPO
        if (repo.isBlank()) return@withContext null
        try {
            val c = URL("https://api.github.com/repos/$repo/releases/latest").openConnection() as HttpURLConnection
            c.setRequestProperty("Accept", "application/vnd.github+json")
            c.connectTimeout = 10_000
            c.readTimeout = 15_000
            if (c.responseCode != 200) return@withContext null
            val j = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            c.disconnect()
            val versie = j.optString("tag_name").filter { it.isDigit() }.toIntOrNull() ?: return@withContext null
            if (versie <= huidigeVersie) return@withContext null
            val assets = j.optJSONArray("assets") ?: return@withContext null
            for (i in 0 until assets.length()) {
                val a = assets.getJSONObject(i)
                if (a.optString("name").endsWith(".apk")) {
                    return@withContext Update(versie, j.optString("name", "Versie 1.$versie"), a.optString("browser_download_url"))
                }
            }
            null
        } catch (e: Exception) {
            null
        }
    }

    /** Mag deze app andere apps (updates) installeren? */
    fun magInstalleren(context: Context) = context.packageManager.canRequestPackageInstalls()

    fun openToestemming(context: Context) {
        val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(i)
    }

    suspend fun downloadEnInstalleer(context: Context, update: Update) {
        val bestand = withContext(Dispatchers.IO) {
            val map = File(context.cacheDir, "updates").apply { mkdirs() }
            map.listFiles()?.forEach { it.delete() }
            val doel = File(map, "cleaning-${update.versie}.apk")
            var url = URL(update.apkUrl)
            var c = url.openConnection() as HttpURLConnection
            var stappen = 0
            while (c.responseCode in 300..399 && stappen < 6) {
                val volgende = c.getHeaderField("Location") ?: break
                c.disconnect()
                url = URL(url, volgende)
                c = url.openConnection() as HttpURLConnection
                stappen++
            }
            if (c.responseCode != 200) throw ApiFout("Download mislukt (${c.responseCode})")
            c.inputStream.use { inp -> doel.outputStream().use { inp.copyTo(it) } }
            c.disconnect()
            doel
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", bestand)
        val i = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(i)
    }
}
