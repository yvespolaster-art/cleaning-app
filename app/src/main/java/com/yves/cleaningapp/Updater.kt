package com.yves.cleaningapp

import android.content.Context
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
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

    /** Opent de download van de nieuwe versie in de browser; daarna installeer je zelf het bestand. */
    fun openDownload(context: Context, update: Update) {
        val i = Intent(Intent.ACTION_VIEW, Uri.parse(update.apkUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(i)
        } catch (_: Exception) {
        }
    }
}
