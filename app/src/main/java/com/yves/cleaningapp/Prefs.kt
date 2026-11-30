package com.yves.cleaningapp

import android.content.Context
import java.util.UUID

/** Kleine instellingen die op de gsm bewaard worden. */
class Prefs(context: Context) {
    private val sp = context.applicationContext.getSharedPreferences("cleaning", Context.MODE_PRIVATE)

    private fun tekst(k: String, standaard: String = "") = sp.getString(k, standaard) ?: standaard
    private fun zet(k: String, v: String) = sp.edit().putString(k, v).apply()

    /** Eigen link, anders de link die bij het bouwen werd ingesteld. */
    var url: String
        get() = tekst("url").ifBlank { BuildConfig.WEB_APP_URL }
        set(v) = zet("url", v.trim())

    /** Geheime sleutel van deze gsm; wordt aangemaakt bij het eerste gebruik. */
    val token: String
        get() {
            val t = tekst("token")
            if (t.isNotBlank()) return t
            val nieuw = UUID.randomUUID().toString().replace("-", "")
            zet("token", nieuw)
            return nieuw
        }

    fun nieuwToken() = sp.edit().remove("token").apply()

    var toegang: String
        get() = tekst("toegang", "Onbekend")
        set(v) = zet("toegang", v)

    var naam: String
        get() = tekst("naam")
        set(v) = zet("naam", v.trim())

    var email: String
        get() = tekst("email")
        set(v) = zet("email", v.trim())

    var sheetUrl: String
        get() = tekst("sheetUrl")
        set(v) = zet("sheetUrl", v)

    var meldingenAan: Boolean
        get() = sp.getBoolean("notif", true)
        set(v) = sp.edit().putBoolean("notif", v).apply()

    var laatstGezien: Long
        get() = sp.getLong("laatst", 0L)
        set(v) = sp.edit().putLong("laatst", v).apply()

    fun api() = Api(url, token)
}
