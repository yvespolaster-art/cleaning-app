package com.yves.cleaningapp

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class Melding(
    val id: Long,
    val tijd: Long,
    val locatieId: String,
    val locatie: String,
    val soort: String,
    val probleem: String,
    val opmerking: String,
    val naam: String,
    val internNr: String,
    val telefoon: String,
    val status: String,
    val opgelostDoor: String,
    val opgelostOp: Long,
    /** Naam van de site, bv. "Duracell Aarschot" (leeg bij een oude server). */
    val site: String = "",
) {
    val isPositief: Boolean get() = soort == "Blij"
    val isOpen: Boolean get() = status == "Open"
}

data class Locatie(
    val id: String,
    val gebouw: String,
    val verdieping: String,
    val ruimte: String,
    val plaats: String,
    val nummer: String,
    val naam: String,
    val soort: QrSoort = QrSoort.Sanitair,
    /** Eigen keuzes voor deze ene QR; leeg = die van de afdeling. */
    val keuzes: List<String> = emptyList(),
    /** Eigen schermkleur van deze QR (#RRGGBB); leeg = kleur van de afdeling. */
    val kleur: String = "",
)

data class Gebruiker(
    val id: String,
    val naam: String,
    val email: String,
    val status: String,
    val rol: String,
    val aangevraagd: Long,
    val laatstGezien: Long,
    /** Mag registraties zien (app en dashboard). */
    val registraties: Boolean = true,
)

data class LoginStatus(
    val status: String,
    val rol: String,
    val naam: String,
    val voornaam: String = "",
    val email: String = "",
    val registraties: Boolean = true,
    /** Open meldingen die meteen meekomen (sneller opstarten); null bij een oude server. */
    val meldingen: List<Melding>? = null,
    /** Site van deze gebruiker, bv. "Duracell Solutions Heist-op-den-Berg" of "Alle sites". */
    val site: String = "",
    /** Ziet deze gebruiker meldingen van meer dan één site? Dan staat de site bij elke melding. */
    val meerdereSites: Boolean = false,
    /** De sites van deze gebruiker met hun code, bv. Duracell Heist · 1460. */
    val sites: List<Pair<String, String>> = emptyList(),
    /** Soorten QR-codes die voor je bedrijf uit staan (dashboard › Bedrijven); null bij een oude server. */
    val soortenUit: List<String>? = null,
    /** Onderdelen die voor je site uit staan (dashboard › Aan/uit), bv. "c.push"; null bij een oude server. */
    val uit: List<String>? = null,
    /** basic, pro of unlimited; leeg = niet tonen, null bij een oude server. */
    val pakket: String? = null,
    /** Al aangevraagd hoger pakket, of leeg. */
    val upgrade: String = "",
    val magUpgrade: Boolean = false,
)

fun Melding.naarJson(): JSONObject = JSONObject()
    .put("id", id).put("tijd", tijd).put("locatieId", locatieId).put("locatie", locatie)
    .put("soort", soort).put("probleem", probleem).put("opmerking", opmerking).put("naam", naam)
    .put("internNr", internNr).put("telefoon", telefoon).put("status", status)
    .put("opgelostDoor", opgelostDoor).put("opgelostOp", opgelostOp).put("site", site)

private fun JSONObject.tekstVan(k: String): String = if (isNull(k)) "" else optString(k, "")

fun locatieUitJson(o: JSONObject) = Locatie(
    id = o.tekstVan("id"), gebouw = o.tekstVan("gebouw"), verdieping = o.tekstVan("verdieping"),
    ruimte = o.tekstVan("ruimte"), plaats = o.tekstVan("plaats"), nummer = o.tekstVan("nummer"),
    naam = o.tekstVan("naam"), soort = QrSoort.van(o.tekstVan("soort")),
    keuzes = o.optJSONArray("keuzes")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList(),
    kleur = o.optString("kleur", ""),
)

fun meldingUitJson(o: JSONObject) = Melding(
    id = o.optLong("id"), tijd = o.optLong("tijd"), locatieId = o.tekstVan("locatieId"),
    locatie = o.tekstVan("locatie"), soort = o.tekstVan("soort"), probleem = o.tekstVan("probleem"),
    opmerking = o.tekstVan("opmerking"), naam = o.tekstVan("naam"), internNr = o.tekstVan("internNr"),
    telefoon = o.tekstVan("telefoon"), status = o.tekstVan("status"),
    opgelostDoor = o.tekstVan("opgelostDoor"), opgelostOp = o.optLong("opgelostOp"),
    site = o.optString("site", ""),
)

/** Een registratie van de kuisploeg (Registratie Sodexo). */
data class Registratie(
    val id: Long, val tijd: Long, val locatieId: String, val locatie: String, val naam: String, val taken: List<String>,
)

/** Wat er op de registratie kan aangevinkt worden (zelfde volgorde als de papieren lijst). */
val REG_TAKEN = listOf(
    "handpapier" to "Handpapier", "zeep" to "Zeep", "toiletpapier" to "Toiletpapier",
    "sanitair" to "Sanitair/douche", "vloer" to "Vloer", "wekelijks" to "1x per week",
)

/** Zelfde taken, maar om op het scherm te tonen in de taal van de app (de PDF en de Sheet blijven Nederlands). */
val REG_TAKEN_TEKST = mapOf(
    "handpapier" to R.string.taak_handpapier, "zeep" to R.string.taak_zeep, "toiletpapier" to R.string.taak_toiletpapier,
    "sanitair" to R.string.taak_sanitair, "vloer" to R.string.taak_vloer, "wekelijks" to R.string.taak_wekelijks,
)

data class LogItem(val tijd: Long, val email: String, val naam: String, val actie: String)

class ApiFout(bericht: String, val code: String = "") : Exception(bericht)

/** Praat met het Google Apps Script achter de Google Sheet. */
class Api(private val basisUrl: String, private val tokenBron: suspend () -> String) {

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    private suspend fun vraag(params: Map<String, String>): JSONObject {
        val token = tokenBron()
        return vraagMetToken(params, token)
    }

    private suspend fun vraagMetToken(params: Map<String, String>, token: String): JSONObject = withContext(Dispatchers.IO) {
        if (basisUrl.isBlank()) throw ApiFout(Taal.s(R.string.fout_link_ontbreekt))
        val alle = params + ("token" to token)
        val query = alle.entries.joinToString("&") { "${enc(it.key)}=${enc(it.value)}" }
        val scheiding = if (basisUrl.contains("?")) "&" else "?"
        val verbinding = openVerbinding(URL(basisUrl.trim() + scheiding + query))
        val code = verbinding.responseCode
        val tekst = try {
            (if (code in 200..299) verbinding.inputStream else verbinding.errorStream)
                ?.bufferedReader()?.use { it.readText() } ?: ""
        } finally {
            verbinding.disconnect()
        }
        if (code !in 200..299) throw ApiFout(Taal.s(R.string.fout_google_code, code), "HTTP")
        val json = try {
            JSONObject(tekst)
        } catch (e: Exception) {
            throw ApiFout(Taal.s(R.string.fout_onverwacht_antwoord))
        }
        if (!json.optBoolean("ok")) {
            throw ApiFout(json.optString("error", Taal.s(R.string.fout_onbekend)), json.optString("code", ""))
        }
        json
    }

    /** Google stuurt eerst door naar een andere link; die volgen we zelf. */
    private fun openVerbinding(start: URL): HttpURLConnection {
        var url = start
        repeat(6) {
            val c = url.openConnection() as HttpURLConnection
            c.connectTimeout = 15_000
            c.readTimeout = 30_000
            c.instanceFollowRedirects = false
            val code = c.responseCode
            val volgende = c.getHeaderField("Location")
            if (code in 300..399 && volgende != null) {
                c.disconnect()
                url = URL(url, volgende)
            } else {
                return c
            }
        }
        throw ApiFout(Taal.s(R.string.fout_doorverwijzingen))
    }

    private fun JSONObject.tekst(k: String): String = if (isNull(k)) "" else optString(k, "")

    private fun melding(o: JSONObject) = meldingUitJson(o)

    private fun locatie(o: JSONObject) = locatieUitJson(o)

    private fun loginStatus(o: JSONObject) = LoginStatus(
        o.tekst("status"), o.tekst("rol"), o.tekst("naam"), o.tekst("voornaam"), o.tekst("email"),
        o.optBoolean("registraties", true),
        o.optJSONArray("meldingen")?.let { arr -> (0 until arr.length()).map { melding(arr.getJSONObject(it)) } },
        o.optString("site", ""), o.optBoolean("meerdereSites", false),
        o.optJSONArray("sites")?.let { arr ->
            (0 until arr.length()).map { arr.getJSONObject(it).let { s -> s.optString("code") to s.optString("naam") } }
        } ?: emptyList(),
        o.optJSONArray("soortenUit")?.let { arr -> (0 until arr.length()).map { arr.optString(it) } },
        o.optJSONArray("uit")?.let { arr -> (0 until arr.length()).map { arr.optString(it) } },
        if (o.has("pakket")) o.tekst("pakket") else null,
        o.tekst("upgrade"), o.optBoolean("magUpgrade", false),
    )

    /** Inloggen; geeft meteen ook de open meldingen (en die sinds [sinds]) mee. [site] = uitbatingsnummer van een nieuwe aanvraag. */
    suspend fun aanmelden(sinds: Long = 0, site: String = ""): LoginStatus = loginStatus(
        vraag(
            mapOf("action" to "aanmelden", "met" to "meldingen", "since" to sinds.toString()) +
                (if (site.isNotBlank()) mapOf("site" to site) else emptyMap()),
        ).getJSONObject("data"),
    )

    /**
     * Bestaat dit uitbatingsnummer? (vóór het registreren, zonder login)
     * null = de Sheet kent deze vraag nog niet (oudere versie van het script): dan niet tegenhouden.
     */
    suspend fun siteBestaat(code: String): Boolean? = try {
        vraagMetToken(mapOf("action" to "siteCheck", "code" to code), "").getJSONObject("data").optBoolean("geldig", false)
    } catch (e: ApiFout) {
        if (e.code == "HTTP") throw e else null
    }

    /** Wachtwoord vergeten: het script mailt een Nederlandse link (afzender Sodexo). Geeft de tekst voor de gebruiker. */
    suspend fun wachtwoordReset(email: String): String =
        vraagMetToken(mapOf("action" to "wachtwoordReset", "email" to email.trim()), "").optString("data", "")

    suspend fun status(sinds: Long = 0): LoginStatus = loginStatus(
        // versie: het dashboard toont per gebruiker welke versie van de app op zijn gsm staat.
        vraag(mapOf("action" to "status", "met" to "meldingen", "since" to sinds.toString(), "versie" to Updater.naam())).getJSONObject("data"),
    )

    suspend fun afmelden() {
        vraag(mapOf("action" to "afmelden"))
    }

    suspend fun profiel(voornaam: String, naam: String): LoginStatus = loginStatus(
        vraag(mapOf("action" to "profiel", "voornaam" to voornaam, "naam" to naam)).getJSONObject("data"),
    )

    suspend fun meldingVerwijderen(id: Long) {
        vraag(mapOf("action" to "meldingVerwijderen", "id" to id.toString()))
    }

    suspend fun logboek(): List<LogItem> {
        val arr = vraag(mapOf("action" to "logboek")).getJSONArray("data")
        return (0 until arr.length()).map {
            val o = arr.getJSONObject(it)
            LogItem(o.optLong("tijd"), o.tekst("email"), o.tekst("naam"), o.tekst("actie"))
        }
    }

    suspend fun logboekVerwijderen(l: LogItem) {
        vraag(mapOf("action" to "logboekVerwijderen", "tijd" to l.tijd.toString(), "email" to l.email, "actie" to l.actie))
    }

    suspend fun logboekWissen() {
        vraag(mapOf("action" to "logboekWissen"))
    }

    suspend fun ping(): String = vraag(mapOf("action" to "ping")).getJSONObject("data").tekst("sheetUrl")

    suspend fun meldingen(alleenOpen: Boolean, sinds: Long): List<Melding> {
        val p = mutableMapOf("action" to "meldingen")
        if (alleenOpen) p["open"] = "1"
        if (sinds > 0) p["since"] = sinds.toString()
        val arr = vraag(p).getJSONArray("data")
        return (0 until arr.length()).map { melding(arr.getJSONObject(it)) }
    }

    suspend fun oplossen(id: Long) {
        vraag(mapOf("action" to "oplossen", "id" to id.toString()))
    }

    suspend fun locaties(): List<Locatie> = locatiesRuw().first

    /** QR-codes plus de ruwe tekst, om ze op de gsm te bewaren (sneller openen). */
    suspend fun locatiesRuw(): Pair<List<Locatie>, String> {
        val arr = vraag(mapOf("action" to "locaties")).getJSONArray("data")
        return (0 until arr.length()).map { locatie(arr.getJSONObject(it)) } to arr.toString()
    }

    suspend fun locatieOpslaan(
        id: String?, gebouw: String, verdieping: String, ruimte: String,
        plaats: String, nummer: String, naam: String, soort: QrSoort, keuzes: List<String> = emptyList(),
        kleur: String = "", ookRegistratie: Boolean = true,
    ): Pair<Locatie, Boolean> {
        val p = mutableMapOf(
            "action" to "locatieOpslaan", "gebouw" to gebouw, "verdieping" to verdieping,
            "ruimte" to ruimte, "plaats" to plaats, "nummer" to nummer, "naam" to naam, "soort" to soort.code,
            "keuzes" to if (keuzes.isEmpty()) "" else org.json.JSONArray(keuzes).toString(),
            "kleur" to kleur, "ookRegistratie" to if (ookRegistratie) "1" else "0",
        )
        if (id != null) p["id"] = id
        val d = vraag(p).getJSONObject("data")
        // true = er werd meteen ook een gekoppelde Registratie-QR gemaakt
        return locatie(d) to (d.optJSONObject("registratie") != null)
    }

    /** Magazijn: [wat] = lezen, erbij, eraf, tellen, geleverd, ... Geeft altijd de nieuwe stand terug (zie magazijnUitJson). */
    suspend fun voorraad(wat: String, params: Map<String, String> = emptyMap()): JSONObject =
        vraag(params + mapOf("action" to "voorraad", "wat" to wat)).getJSONObject("data")

    /** Vraagt een hoger pakket aan; geeft het aangevraagde pakket terug. */
    suspend fun upgrade(wens: String): String = vraag(mapOf("action" to "upgrade", "wens" to wens)).optString("data")

    /** Registraties op het dashboard tonen: opvragen (aan = null) of zetten. */
    suspend fun dashRegistraties(aan: Boolean? = null): Boolean {
        val p = mutableMapOf("action" to "dashRegistraties")
        if (aan != null) p["aan"] = if (aan) "1" else "0"
        return vraag(p).optBoolean("data", true)
    }

    /** Link naar het online dashboard (met geheime sleutel). */
    suspend fun dashboard(): String = vraag(mapOf("action" to "dashboard")).getJSONObject("data").tekst("url")

    suspend fun registraties(sinds: Long, tot: Long): List<Registratie> {
        val arr = vraag(mapOf("action" to "registraties", "since" to sinds.toString(), "tot" to tot.toString())).getJSONArray("data")
        return (0 until arr.length()).map {
            val o = arr.getJSONObject(it)
            val t = o.optJSONArray("taken")
            Registratie(
                o.optLong("id"), o.optLong("tijd"), o.tekst("locatieId"), o.tekst("locatie"), o.tekst("naam"),
                if (t == null) emptyList() else (0 until t.length()).map { i -> t.getString(i) },
            )
        }
    }

    /** Kleuren per afdeling: opvragen, of (met soort en kleur) zetten. */
    suspend fun kleuren(soort: QrSoort? = null, kleur: String? = null): Map<String, String> {
        val p = mutableMapOf("action" to "kleuren")
        if (soort != null && kleur != null) { p["soort"] = soort.code; p["kleur"] = kleur }
        val o = vraag(p).getJSONObject("data")
        return o.keys().asSequence().associateWith { o.getString(it) }
    }

    /** De keuzes op de scanpagina per soort (Sanitair, Vergaderzaal, Bureau). */
    suspend fun keuzes(): Map<String, List<String>> = leesKeuzes(vraag(mapOf("action" to "keuzes")).getJSONObject("data"))

    suspend fun keuzesOpslaan(soort: QrSoort, lijst: List<String>): Map<String, List<String>> = leesKeuzes(
        vraag(mapOf("action" to "keuzesOpslaan", "soort" to soort.code, "lijst" to org.json.JSONArray(lijst).toString()))
            .getJSONObject("data"),
    )

    private fun leesKeuzes(o: JSONObject): Map<String, List<String>> = o.keys().asSequence().associateWith { k ->
        val a = o.getJSONArray(k)
        (0 until a.length()).map { a.getString(it) }
    }

    suspend fun registratieVerwijderen(id: Long) {
        vraag(mapOf("action" to "registratieVerwijderen", "id" to id.toString()))
    }

    suspend fun locatieVerwijderen(id: String) {
        vraag(mapOf("action" to "locatieVerwijderen", "id" to id))
    }

    suspend fun gebruikers(): List<Gebruiker> {
        val arr = vraag(mapOf("action" to "gebruikers")).getJSONArray("data")
        return (0 until arr.length()).map {
            val o = arr.getJSONObject(it)
            Gebruiker(
                o.tekst("id"), o.tekst("naam"), o.tekst("email"), o.tekst("status"),
                o.tekst("rol"), o.optLong("aangevraagd"), o.optLong("laatstGezien"),
                o.optBoolean("registraties", true),
            )
        }
    }

    suspend fun pushToken(push: String) {
        vraag(mapOf("action" to "pushToken", "push" to push))
    }

    suspend fun gebruikerRegistraties(email: String, aan: Boolean) {
        vraag(mapOf("action" to "gebruikerRegistraties", "doel" to email, "aan" to if (aan) "1" else "0"))
    }

    suspend fun gebruikerZetten(id: String, status: String) {
        vraag(mapOf("action" to "gebruikerZetten", "doel" to id, "status" to status))
    }
}
