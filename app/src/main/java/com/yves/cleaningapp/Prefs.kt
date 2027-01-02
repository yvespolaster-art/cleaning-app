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

    /** Laatst gekende site (bv. "Duracell Aarschot"), zodat ze meteen bovenaan staat bij het opstarten. */
    var site: String
        get() = tekst("site")
        set(v) = zet("site", v.trim())

    /** Uitbatingsnummer dat bij het registreren werd ingevuld; gaat mee met de eerste aanmelding bij de Sheet. */
    var aangevraagdeSite: String
        get() = tekst("aangevraagdeSite")
        set(v) = zet("aangevraagdeSite", v.trim())

    /** Vinkje "Onthoud mijn wachtwoord" op het aanmeldscherm. */
    var onthouden: Boolean
        get() = sp.getBoolean("onthouden", false)
        set(v) = sp.edit().putBoolean("onthouden", v).apply()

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

    /** Laatst bekende QR-codes, zodat het QR-scherm meteen iets toont. */
    var locatiesCache: String
        get() = tekst("cacheLocaties", "[]")
        set(v) = zet("cacheLocaties", v)

    /** Laatst bekende stand van het magazijn (antwoord van het script), zodat het scherm meteen iets toont. */
    var magazijnCache: String
        get() = tekst("cacheMagazijn", "")
        set(v) = zet("cacheMagazijn", v)

    /** Soorten QR-codes die uit staan voor dit bedrijf (komma's ertussen). */
    var soortenUit: String
        get() = tekst("soortenUit", "")
        set(v) = zet("soortenUit", v)

    /** Pakket van deze site, om in Instellingen te tonen. */
    var pakket: String
        get() = tekst("pakket", "")
        set(v) = zet("pakket", v)

    /** Onderdelen die voor deze site uit staan, met komma's (dashboard › Aan/uit). */
    var onderdelenUit: String
        get() = tekst("onderdelenUit", "")
        set(v) = zet("onderdelenUit", v)

    fun aan(onderdeel: String): Boolean = onderdeel !in onderdelenUit.split(',')

    fun api() = Api(url) { Auth.idToken() }
}
