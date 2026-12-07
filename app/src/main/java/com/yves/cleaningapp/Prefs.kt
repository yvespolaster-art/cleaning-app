package com.yves.cleaningapp

import android.content.Context

/** Kleine instellingen die op de gsm bewaard worden. */
class Prefs(context: Context) {
    private val sp = context.applicationContext.getSharedPreferences("cleaning", Context.MODE_PRIVATE)

    private fun tekst(k: String, standaard: String = "") = sp.getString(k, standaard) ?: standaard
    private fun zet(k: String, v: String) = sp.edit().putString(k, v).apply()

    /** Eigen link, anders de link die bij het bouwen werd ingesteld. */
    var url: String
        get() = tekst("url").ifBlank { BuildConfig.WEB_APP_URL }
        set(v) = zet("url", v.trim())


    var toegang: String
        get() = tekst("toegang", "Onbekend")
        set(v) = zet("toegang", v)

    var naam: String
        get() = tekst("naam")
        set(v) = zet("naam", v.trim())

    var voornaam: String
        get() = tekst("voornaam")
        set(v) = zet("voornaam", v.trim())

    var email: String
        get() = tekst("email")
        set(v) = zet("email", v.trim())

    /** Sitenummer dat bij het registreren werd ingevuld (bv. 1460 of 0438). */
    var sitenr: String
        get() = tekst("sitenr")
        set(v) = zet("sitenr", v.trim())

    /** De site waarin je werkt (bv. heist-1460), zoals de server die doorgeeft. */
    var site: String
        get() = tekst("site")
        set(v) = zet("site", v)

    var sheetUrl: String
        get() = tekst("sheetUrl")
        set(v) = zet("sheetUrl", v)

    var meldingenAan: Boolean
        get() = sp.getBoolean("notif", true)
        set(v) = sp.edit().putBoolean("notif", v).apply()

    fun qrKleur(soort: QrSoort): Int = sp.getInt("qr_kleur_${soort.code}", soort.kleurInt)

    fun qrKleurOpslaan(soort: QrSoort, kleur: Int) {
        sp.edit().putInt("qr_kleur_${soort.code}", kleur).apply()
    }

    var laatstGezien: Long
        get() = sp.getLong("laatst", 0L)
        set(v) = sp.edit().putLong("laatst", v).apply()

    /** Laatst bekende meldingen, zodat de app meteen iets toont bij het openen. */
    var meldingenCache: String
        get() = tekst("cacheMeldingen", "[]")
        set(v) = zet("cacheMeldingen", v)

    fun api() = Api(url) { Auth.idToken() }
}
