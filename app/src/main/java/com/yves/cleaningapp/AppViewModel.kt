package com.yves.cleaningapp

import android.app.Activity
import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URLEncoder

class AppViewModel(app: Application) : AndroidViewModel(app) {

    val prefs = Prefs(app)
    private val context get() = getApplication<Application>()

    // Login
    var toegang by mutableStateOf(prefs.toegang)
        private set
    var rol by mutableStateOf("")
        private set

    // Gegevens
    var openMeldingen by mutableStateOf(listOf<Melding>())
        private set
    var vandaag by mutableStateOf(listOf<Melding>())
        private set
    var archief by mutableStateOf(listOf<Melding>())
        private set
    var locaties by mutableStateOf(listOf<Locatie>())
        private set
    var gebruikers by mutableStateOf(listOf<Gebruiker>())
        private set
    var logboek by mutableStateOf(listOf<LogItem>())
        private set
    var voornaam by mutableStateOf(prefs.voornaam)
        private set
    var sheetUrl by mutableStateOf(prefs.sheetUrl)
        private set

    // Updates
    var update by mutableStateOf<Updater.Update?>(null)
        private set
    /** Voor het bolletje bij "Zoek naar updates": "ok" (groen), "update" (oranje) of null (nog niet bekend). */
    var updateStaat by mutableStateOf<String?>(null)
        private set
    var updateBezig by mutableStateOf(false)
        private set

    // Algemeen
    var bezig by mutableStateOf(false)
        private set
    var fout by mutableStateOf<String?>(null)
    var bericht by mutableStateOf<String?>(null)

    /** Magazijn van de gekozen site; null = nog niet geladen. */
    var magazijn by mutableStateOf<Magazijn?>(null)
        private set
    /** Verse stand van het magazijn onderweg (de knoppen blijven bruikbaar). */
    var magazijnLaadt by mutableStateOf(false)
        private set
    private var magazijnBeurt = 0

    init {
        HuidigeSite.naam = prefs.site
        HuidigeSite.soortenUit = prefs.soortenUit.split(',').filter { it.isNotBlank() }
        HuidigeSite.pakket = prefs.pakket
        HuidigeSite.uit = prefs.onderdelenUit.split(',').filter { it.isNotBlank() }
        // Meteen de laatst bekende meldingen tonen; de verse lijst komt erachteraan.
        toonMeldingen(leesCache())
        locaties = leesLocatiesCache()
        magazijn = leesMagazijnCache()
        // Nieuwe pushmelding terwijl de app open staat? Lijst meteen vernieuwen.
        viewModelScope.launch {
            Push.nieuw.collect { if (toegang == "Actief") stilVernieuwen() }
        }
    }

    private fun leesCache(): List<Melding> = try {
        val arr = org.json.JSONArray(prefs.meldingenCache)
        (0 until arr.length()).map { meldingUitJson(arr.getJSONObject(it)) }
    } catch (_: Exception) {
        emptyList()
    }

    /** Zet de lijst op het scherm, in de widget en in het geheugen van de gsm. */
    private fun toonMeldingen(lijst: List<Melding>, bewaren: Boolean = false) {
        val start = startVanVandaag()
        val relevant = lijst.filter { it.isOpen || it.tijd >= start }
        openMeldingen = relevant.filter { it.isOpen }.sortedByDescending { it.tijd }
        vandaag = relevant.filter { it.tijd >= start }.sortedByDescending { it.tijd }
        if (bewaren) {
            val arr = org.json.JSONArray()
            relevant.forEach { arr.put(it.naarJson()) }
            prefs.meldingenCache = arr.toString()
            WidgetData.bewaar(context, openMeldingen)
            viewModelScope.launch { try { WidgetData.bijwerken(context) } catch (_: Exception) { } }
            relevant.maxOfOrNull { it.id }?.let { if (it > prefs.laatstGezien) prefs.laatstGezien = it }
        }
    }

    private var laatstGeladen = 0L

    private fun stilVernieuwen() {
        viewModelScope.launch {
            try { vernieuwMeldingen() } catch (_: Exception) { }
        }
    }

    /** [stil] = zonder [bezig]: de knoppen blijven bruikbaar terwijl er op de achtergrond geladen wordt. */
    private fun doe(stil: Boolean = false, taak: suspend () -> Unit) {
        viewModelScope.launch {
            if (!stil) bezig = true
            try {
                taak()
            } catch (e: ApiFout) {
                if (e.code == "NIET_GEVERIFIEERD") bevestigMail = true
                if (e.code == "ONBEKENDE_SITE") prefs.aangevraagdeSite = ""
                if (e.code == "GEEN_TOEGANG" || e.code == "NIET_INGELOGD") {
                    zetToegang(if (Auth.ingelogd && e.code == "GEEN_TOEGANG") "Wacht" else "Onbekend")
                }
                // Hoofdknop of bedrijf uit (dashboard van de beheerder): scherm "Tijdelijk buiten gebruik"
                if (e.code == "BUITEN_GEBRUIK") zetToegang("Buiten")
                fout = if (e.code == "BUITEN_GEBRUIK") null else Taal.fout(e)
                // Dit onderdeel werd intussen uitgezet: de knoppen meteen aanpassen
                if (e.code == "NIET_ACTIEF") controleerStatus()
            } catch (e: Exception) {
                fout = when (e) {
                    is java.net.UnknownHostException, is java.net.SocketTimeoutException ->
                        Taal.s(R.string.fout_google_reageert)
                    else -> e.message ?: Taal.s(R.string.fout_algemeen)
                }
            } finally {
                if (!stil) bezig = false
            }
        }
    }

    private fun zetToegang(s: String) {
        val wasActief = toegang == "Actief"
        toegang = s
        prefs.toegang = s
        if (s == "Actief" && !wasActief) Push.registreer(context)
    }

    /* ---------- Opstarten, login ---------- */

    fun opstart() {
        zoekUpdate(handmatig = false)
        if (!Auth.ingelogd) {
            zetToegang("Onbekend")
            return
        }
        if (toegang != "Actief") {
            viewModelScope.launch {
                try { if (!Auth.isBevestigd()) bevestigMail = true } catch (_: Exception) { }
            }
        }
        if (toegang == "Actief") Push.registreer(context)
        controleerStatus()
    }

    /** Mag deze gebruiker de registraties zien? (in te stellen door de beheerder) */
    var magRegistraties by mutableStateOf(true)
        private set

    private fun bewaarProfiel(s: LoginStatus) {
        rol = s.rol
        magRegistraties = s.registraties
        if (s.site.isNotBlank()) { HuidigeSite.naam = s.site; prefs.site = s.site }
        HuidigeSite.meerdere = s.meerdereSites
        if (s.sites.isNotEmpty()) HuidigeSite.sites = s.sites
        s.soortenUit?.let { HuidigeSite.soortenUit = it; prefs.soortenUit = it.joinToString(",") }
        s.pakket?.let { HuidigeSite.pakket = it; prefs.pakket = it }
        HuidigeSite.upgrade = s.upgrade
        HuidigeSite.magUpgrade = s.magUpgrade
        s.uit?.let { HuidigeSite.uit = it; prefs.onderdelenUit = it.joinToString(",") }
        if (s.naam.isNotBlank()) prefs.naam = s.naam
        if (s.email.isNotBlank()) prefs.email = s.email
        val vn = s.voornaam.ifBlank { s.naam.substringBefore(' ') }
        prefs.voornaam = vn
        voornaam = vn
    }

    fun controleerStatus() = doe {
        if (!Auth.ingelogd) {
            zetToegang("Onbekend")
            return@doe
        }
        laatstGeladen = System.currentTimeMillis()
        val s = prefs.api().status(startVanVandaag())
        bewaarProfiel(s)
        zetToegang(if (s.status == "Onbekend") "Wacht" else s.status)
        verwerkMeegestuurd(s)
    }

    fun loginMetGoogle(activity: Activity) = doe {
        Auth.loginMetGoogle(activity)
        naInloggen()
    }

    var bevestigMail by mutableStateOf(false)
        private set
    var opgeslagenEmail by mutableStateOf("")
        private set
    var opgeslagenWachtwoord by mutableStateOf("")
        private set

    /** Meteen aanmelden bij de Sheet: die controleert zelf of het e-mailadres bevestigd is (1 stap minder). */
    private suspend fun naInloggen() {
        vergeetMagazijn()   // misschien logt iemand anders in op deze gsm
        laatstGeladen = System.currentTimeMillis()
        val s = prefs.api().aanmelden(startVanVandaag(), prefs.aangevraagdeSite)
        prefs.aangevraagdeSite = ""   // aanvraag met uitbatingsnummer is ingediend
        bevestigMail = false
        bewaarProfiel(s)
        zetToegang(s.status)
        verwerkMeegestuurd(s)
        if (s.status == "Actief") bericht = Taal.s(R.string.welkom, voornaam.ifBlank { s.naam })
    }

    /** De server stuurde de meldingen mee? Dan meteen tonen, anders apart ophalen (oude server). */
    private suspend fun verwerkMeegestuurd(s: LoginStatus) {
        if (s.status != "Actief") return
        laadLocatiesStil()
        laadKleuren()
        val lijst = s.meldingen
        if (lijst != null) toonMeldingen(lijst, bewaren = true) else vernieuwMeldingen()
    }

    fun loginMetWachtwoord(activity: Activity, email: String, wachtwoord: String, onthouden: Boolean) = doe {
        if (!android.util.Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches()) throw ApiFout(Taal.s(R.string.fout_email_ongeldig))
        if (wachtwoord.isEmpty()) throw ApiFout(Taal.s(R.string.fout_ww_leeg))
        prefs.onthouden = onthouden
        Auth.loginMetWachtwoord(email, wachtwoord)
        naInloggen()
        // Pas daarna vragen om het wachtwoord te bewaren, zodat inloggen niet hoeft te wachten
        if (onthouden) viewModelScope.launch { Auth.onthoud(activity, email, wachtwoord) }
    }

    /** Nieuwe gebruiker: zelfde velden en volgorde van controles als in Automatenbeheer. */
    fun registreer(
        activity: Activity, voornaam: String, achternaam: String, email: String, wachtwoord: String, herhaal: String,
        siteCode: String, privacyGelezen: Boolean, onthouden: Boolean,
    ) = doe {
        val code = siteCode.trim().uppercase()
        if (voornaam.isBlank() || achternaam.isBlank()) throw ApiFout(Taal.s(R.string.fout_naam_leeg))
        if (!android.util.Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches()) throw ApiFout(Taal.s(R.string.fout_email_ongeldig))
        if (wachtwoord.length < 6) throw ApiFout(Taal.s(R.string.fout_ww_kort))
        if (wachtwoord != herhaal) throw ApiFout(Taal.s(R.string.fout_ww_niet_gelijk))
        if (!Regex("^[A-Z0-9]{2,12}$").matches(code)) {
            throw ApiFout(Taal.s(R.string.fout_site_leeg))
        }
        if (!privacyGelezen) throw ApiFout(Taal.s(R.string.fout_privacy))
        // Eerst nakijken of het uitbatingsnummer bestaat, zodat er geen account zonder geldige site ontstaat.
        if (prefs.api().siteBestaat(code) == false) throw ApiFout(Taal.s(R.string.fout_site_onbekend))
        prefs.onthouden = onthouden
        prefs.aangevraagdeSite = code   // gaat mee met de eerste aanmelding bij de Sheet (na het bevestigen van de mail)
        Auth.registreer(email, wachtwoord, voornaam, achternaam)   // naam komt zo in de kolom Naam van de Sheet
        if (onthouden) Auth.onthoud(activity, email, wachtwoord)
        bevestigMail = true
        bericht = Taal.s(R.string.bevestigingsmail_verstuurd, email.trim())
    }

    /** Opgeslagen e-mail en wachtwoord uit de wachtwoordmanager invullen (zonder meteen aan te melden). */
    fun vulOpgeslagenLogin(activity: Activity, vul: (String, String) -> Unit) {
        viewModelScope.launch { Auth.opgeslagenLogin(activity)?.let { vul(it.first, it.second) } }
    }

    fun ikHebBevestigd() = doe {
        if (!Auth.isBevestigd()) throw ApiFout(Taal.s(R.string.fout_nog_niet_bevestigd))
        naInloggen()
    }

    fun stuurBevestigingOpnieuw() = doe {
        Auth.stuurBevestigingOpnieuw()
        bericht = Taal.s(R.string.bevestigingsmail_opnieuw)
    }

    fun wachtwoordVergeten(email: String) = doe {
        if (!email.contains("@")) throw ApiFout(Taal.s(R.string.fout_email_eerst))
        bericht = try {
            // Nederlandse mail via het script (afzender Sodexo). Lukt dat niet (oud script, geen verbinding
            // met Google), dan toch de standaardmail van Firebase.
            // De mail zelf blijft Nederlands (script). Antwoord van het script alleen tonen als de app in het Nederlands staat.
            prefs.api().wachtwoordReset(email).takeIf { it.isNotBlank() && Taal.actief() == Taal.NL } ?: Taal.s(R.string.reset_mail)
        } catch (e: ApiFout) {
            val tekst = e.message ?: ""
            // Deze teksten komen van het script (altijd Nederlands), daarom hier in het Nederlands vergelijken.
            if (tekst.startsWith("Er zijn nu te veel") || tekst.startsWith("Vul een geldig") || tekst.startsWith("Tijdelijk buiten gebruik")) throw e
            Auth.wachtwoordVergeten(email)
            Taal.s(R.string.reset_mail)
        }
    }

    fun opgeslagenLogin(activity: Activity) = doe {
        val l = Auth.opgeslagenLogin(activity) ?: throw ApiFout(Taal.s(R.string.fout_geen_opgeslagen))
        opgeslagenEmail = l.first
        opgeslagenWachtwoord = l.second
        Auth.loginMetWachtwoord(l.first, l.second)
        naInloggen()
    }

    fun profielOpslaan(vn: String, naam: String) = doe {
        // Naam blijft verplicht (zoals op de QR-pagina's), met een foutmelding in de taal van de app
        if (vn.isBlank()) throw ApiFout(Taal.s(R.string.fout_naam_verplicht))
        val s = prefs.api().profiel(vn, naam)
        bewaarProfiel(s)
        bericht = Taal.s(R.string.naam_opgeslagen)
    }

    fun uitloggen() {
        vergeetMagazijn()
        bevestigMail = false
        viewModelScope.launch {
            try { prefs.api().afmelden() } catch (_: Exception) { }
            Auth.uitloggen(context)
        }
        zetToegang("Onbekend")
        openMeldingen = emptyList(); vandaag = emptyList(); archief = emptyList(); gebruikers = emptyList()
        prefs.meldingenCache = "[]"
        prefs.locatiesCache = "[]"
        locaties = emptyList()
    }

    /* ---------- Meldingen ---------- */

    fun laadMeldingen() = doe { vernieuwMeldingen() }

    /** Bij het openen van het tabblad: niet opnieuw laden als dat net al gebeurde. */
    fun laadMeldingenAlsNodig() {
        if (System.currentTimeMillis() - laatstGeladen > 20_000) laadMeldingen()
    }

    /**
     * App komt (terug) op het scherm: de lijst blijft staan, nieuwe meldingen die al via een pushmelding
     * binnenkwamen meteen tonen, en daarna stil (zonder draaiend wieltje) bijwerken.
     */
    fun naarVoorgrond() {
        if (toegang != "Actief") return
        val bekend = (openMeldingen + vandaag).map { it.id }.toSet()
        val hoogste = bekend.maxOrNull() ?: 0L
        val nieuw = leesCache().filter { it.id !in bekend && it.id > hoogste }
        if (nieuw.isNotEmpty()) toonMeldingen(openMeldingen + vandaag + nieuw)
        if (System.currentTimeMillis() - laatstGeladen > 20_000) stilVernieuwen()
    }

    /** Elke minuut zolang de meldingen open staan: stil bijwerken; lukt het niet, dan blijft de lijst gewoon staan. */
    fun verversStil() {
        if (toegang == "Actief" && !bezig) stilVernieuwen()
    }

    private suspend fun vernieuwMeldingen() {
        laatstGeladen = System.currentTimeMillis()
        // Via de status: die zegt meteen ook welke onderdelen intussen aan of uit gezet zijn.
        val s = prefs.api().status(startVanVandaag())
        if (s.status == "Actief") bewaarProfiel(s)
        toonMeldingen(s.meldingen ?: prefs.api().meldingen(alleenOpen = true, sinds = startVanVandaag()), bewaren = true)
    }

    /** Verdwijnt meteen uit de lijst; het opslaan in de Sheet gebeurt op de achtergrond. */
    fun oplossen(m: Melding) {
        openMeldingen = openMeldingen - m
        WidgetData.bewaar(context, openMeldingen)
        doe {
            try {
                prefs.api().oplossen(m.id)
            } catch (e: Exception) {
                stilVernieuwen()   // mislukt: de melding komt terug
                throw e
            }
            val door = prefs.naam.ifBlank { voornaam }
            vandaag = vandaag.map {
                if (it.id == m.id) it.copy(status = "Opgelost", opgelostDoor = door, opgelostOp = System.currentTimeMillis()) else it
            }
            toonMeldingen(vandaag + openMeldingen, bewaren = true)
            if (door.isNotBlank()) bericht = Taal.s(R.string.opgelost_door, door)
        }
    }

    fun meldingVerwijderen(m: Melding) {
        openMeldingen = openMeldingen - m
        vandaag = vandaag - m
        archief = archief - m
        doe {
            try {
                prefs.api().meldingVerwijderen(m.id)
            } catch (e: Exception) {
                stilVernieuwen()
                throw e
            }
            toonMeldingen(vandaag + openMeldingen, bewaren = true)
            bericht = Taal.s(R.string.melding_verwijderd)
        }
    }

    private fun leesMagazijnCache(): Magazijn? = try {
        prefs.magazijnCache.takeIf { it.isNotBlank() }?.let { magazijnUitJson(org.json.JSONObject(it)) }
    } catch (_: Exception) {
        null
    }

    private fun toonMagazijn(o: org.json.JSONObject) {
        magazijn = magazijnUitJson(o)
        prefs.magazijnCache = o.toString()
    }

    private fun vergeetMagazijn() {
        magazijnBeurt++
        magazijnLaadt = false
        magazijn = null
        prefs.magazijnCache = ""
    }

    /**
     * De laatst bekende lijst blijft staan terwijl de verse stand opgehaald wordt. [site] = zelf gekozen site;
     * zonder keuze de site van de vorige keer, of de eigen site als die intussen niet meer mag.
     */
    fun laadMagazijn(site: String? = null) = doe(stil = true) {
        val beurt = ++magazijnBeurt
        magazijnLaadt = true
        try {
            val vorige = magazijn?.site ?: ""
            val o = try {
                prefs.api().voorraad("lezen", mapOf("site" to (site ?: vorige)))
            } catch (e: ApiFout) {
                if (site != null || vorige.isBlank() || e.code.isNotBlank()) throw e
                prefs.api().voorraad("lezen")
            }
            if (beurt == magazijnBeurt) toonMagazijn(o)
        } finally {
            if (beurt == magazijnBeurt) magazijnLaadt = false
        }
    }

    /** Boeking of wijziging in het magazijn; [klaar] pas als het script ze bevestigd heeft. */
    fun magazijnActie(wat: String, params: Map<String, String> = emptyMap(), klaar: () -> Unit = {}) {
        if (bezig) return
        doe {
            // Een lijst die nu nog onderweg is, kan ouder zijn dan deze boeking: die niet meer tonen.
            magazijnBeurt++
            magazijnLaadt = false
            val o = prefs.api().voorraad(wat, params + ("site" to (magazijn?.site ?: "")))
            magazijnBeurt++
            magazijnLaadt = false
            toonMagazijn(o)
            klaar()
        }
    }

    fun laadLogboek() = doe { logboek = prefs.api().logboek() }

    fun logboekRegelVerwijderen(l: LogItem) {
        logboek = logboek - l
        doe {
            try {
                prefs.api().logboekVerwijderen(l)
            } catch (e: Exception) {
                logboek = prefs.api().logboek(); throw e
            }
        }
    }

    fun logboekWissen() = doe {
        prefs.api().logboekWissen()
        logboek = emptyList()
        bericht = Taal.s(R.string.logboek_gewist)
    }

    fun laadArchief(sinds: Long) = doe {
        archief = prefs.api().meldingen(alleenOpen = false, sinds = sinds).sortedByDescending { it.tijd }
    }

    fun exportArchief(lijst: List<Melding>) = doe {
        if (lijst.isEmpty()) throw ApiFout(Taal.s(R.string.fout_geen_export))
        val uri = withContext(Dispatchers.IO) {
            QrPdf.bewaar(context, QrPdf.archief(lijst, "Archief cleaning – Duracell"), "Archief cleaning")
        }
        bericht = Taal.s(R.string.pdf_opgeslagen)
        QrPdf.open(context, uri)
    }

    /* ---------- Locaties / QR ---------- */

    var qrKleuren by mutableStateOf(QrSoort.entries.associateWith(prefs::qrKleur))
        private set

    /** Kleur van een afdeling kiezen (voor iedereen, via de server). */
    fun qrKleurOpslaan(soort: QrSoort, kleur: Int) {
        val oud = qrKleuren.getValue(soort)
        prefs.qrKleurOpslaan(soort, kleur)
        qrKleuren = qrKleuren + (soort to kleur)
        doe {
            try {
                zetKleurenVanServer(prefs.api().kleuren(soort, kleurHex(kleur)))
            } catch (e: Exception) {
                prefs.qrKleurOpslaan(soort, oud); qrKleuren = qrKleuren + (soort to oud); throw e
            }
            val kleurNaam = KLEURPALET.firstOrNull { it.second == kleur }?.let { Taal.s(it.first).lowercase(Taal.locale()) }
            bericht = Taal.s(R.string.kleur_gewijzigd, Taal.s(soort.labelRes), kleurNaam ?: Taal.s(R.string.kleur_nieuw))
        }
    }

    private fun zetKleurenVanServer(m: Map<String, String>) {
        QrSoort.entries.forEach { s ->
            kleurUitHex(m[s.code] ?: "")?.let { k -> prefs.qrKleurOpslaan(s, k); qrKleuren = qrKleuren + (s to k) }
        }
    }

    fun laadKleuren() = viewModelScope.launch {
        try { zetKleurenVanServer(prefs.api().kleuren()) } catch (_: Exception) { }
    }

    /** QR-scherm: de bewaarde lijst staat er al; vers ophalen gebeurt stil op de achtergrond. */
    fun laadLocaties() {
        if (locaties.isEmpty()) doe { haalLocaties() }
        else viewModelScope.launch { try { haalLocaties() } catch (_: Exception) { } }
    }

    /** Vernieuwen-knop op het QR-scherm (met draaiend wieltje). */
    fun vernieuwLocaties() = doe { haalLocaties() }

    private suspend fun haalLocaties() {
        val (lijst, ruw) = prefs.api().locatiesRuw()
        locaties = lijst
        prefs.locatiesCache = ruw
    }

    private fun leesLocatiesCache(): List<Locatie> = try {
        val arr = org.json.JSONArray(prefs.locatiesCache)
        (0 until arr.length()).map { locatieUitJson(arr.getJSONObject(it)) }
    } catch (_: Exception) {
        emptyList()
    }

    /** Soort (afdeling) van de QR-code waar de melding vandaan komt, als we die kennen. */
    fun soortVan(m: Melding): QrSoort? = locaties.firstOrNull { it.id == m.locatieId }?.soort

    /** Kleur van de melding = de gekozen QR-kleur van die afdeling (alleen op het scherm). */
    fun kleurVan(m: Melding): Int? {
        val l = locaties.firstOrNull { it.id == m.locatieId } ?: return null
        return kleurUitHex(l.kleur) ?: qrKleuren[l.soort]
    }

    private var locatiesGeladen = false
    private fun laadLocatiesStil() {
        if (locatiesGeladen) return
        locatiesGeladen = true
        viewModelScope.launch { try { haalLocaties() } catch (_: Exception) { locatiesGeladen = false } }
    }

    /** QR-codes openen de scanpagina op Firebase Hosting (zonder Google-balk). */
    private val qrBasis = "https://sodexo-meldingen.web.app/cleaning/"

    fun scanLink(id: String): String {
        val basis = qrBasis
        return basis + (if (basis.contains("?")) "&" else "?") + "loc=" + URLEncoder.encode(id, "UTF-8")
    }

    fun locatieOpslaan(
        id: String?, gebouw: String, verdieping: String, ruimte: String, plaats: String,
        nummer: String, soort: QrSoort, keuzes: List<String>, metPdf: Boolean, klaar: () -> Unit,
        kleur: String = "", ookRegistratie: Boolean = true, eigenNaam: String = "",
    ) = doe {
        // Zelf gekozen naam gaat voor; anders automatisch uit ruimte, gebouw, verdieping, nummer
        val naam = eigenNaam.trim().ifBlank { maakNaam(gebouw, verdieping, ruimte, plaats, nummer) }
        val (l, metReg) = prefs.api().locatieOpslaan(id, gebouw, verdieping, ruimte, plaats, nummer, naam, soort, keuzes, kleur, ookRegistratie)
        locaties = prefs.api().locaties()
        klaar()
        bericht = when {
            id != null -> Taal.s(R.string.qr_gewijzigd)
            metReg -> Taal.s(R.string.qr_toegevoegd_reg)
            else -> Taal.s(R.string.qr_toegevoegd)
        }
        if (metPdf) maakQrPdf(listOf(l), groot = true)
    }

    fun locatieVerwijderen(l: Locatie) = doe {
        prefs.api().locatieVerwijderen(l.id)
        locaties = locaties - l
        bericht = Taal.s(R.string.qr_verwijderd)
    }

    fun qrPdf(lijst: List<Locatie>, groot: Boolean) = doe { maakQrPdf(lijst, groot) }

    private suspend fun maakQrPdf(lijst: List<Locatie>, groot: Boolean) {
        if (lijst.isEmpty()) throw ApiFout(Taal.s(R.string.fout_geen_qr))
        val items = lijst.map { Triple(it.naam, scanLink(it.id), it.soort) }
        val uri = withContext(Dispatchers.IO) {
            val sodexoLogo = android.graphics.BitmapFactory.decodeResource(context.resources, R.drawable.sodexo_logo)
            QrPdf.bewaar(
                context, QrPdf.stickers(items, groot, null, sodexoLogo),
                if (lijst.size == 1) "QR ${lijst[0].naam}" else "QR ${lijst[0].soort.label}",
            )
        }
        bericht = Taal.s(R.string.pdf_opgeslagen)
        QrPdf.open(context, uri)
    }

    /** Link voor de overzichts-QR (bv. in het bureau): opent de open meldingen in de app. */
    fun overzichtLink(): String {
        val basis = qrBasis
        return basis + (if (basis.contains("?")) "&" else "?") + "overzicht=1"
    }

    fun overzichtPdf() = doe {
        val uri = withContext(Dispatchers.IO) {
            val sodexoLogo = android.graphics.BitmapFactory.decodeResource(context.resources, R.drawable.sodexo_logo)
            QrPdf.bewaar(context, QrPdf.overzichtSticker(overzichtLink(), sodexoLogo), "QR Overzicht meldingen")
        }
        bericht = Taal.s(R.string.pdf_opgeslagen)
        QrPdf.open(context, uri)
    }

    /* ---------- Registraties Sodexo (per week) ---------- */

    var registraties by mutableStateOf(listOf<Registratie>())
        private set
    var regWeek by mutableStateOf(maandagVan(System.currentTimeMillis()))
        private set
    val regWeekTot: Long get() = java.util.Calendar.getInstance().apply { timeInMillis = regWeek; add(java.util.Calendar.DAY_OF_YEAR, 7) }.timeInMillis
    val regIsDezeWeek: Boolean get() = regWeek == maandagVan(System.currentTimeMillis())

    fun laadRegistraties() = doe {
        registraties = prefs.api().registraties(regWeek, regWeekTot).sortedByDescending { it.tijd }
    }

    fun regWeekVerschuiven(weken: Int) {
        regWeek = if (weken == 0) maandagVan(System.currentTimeMillis())
        else java.util.Calendar.getInstance().apply { timeInMillis = regWeek; add(java.util.Calendar.DAY_OF_YEAR, 7 * weken) }.timeInMillis
        registraties = emptyList()
        laadRegistraties()
    }

    fun registratieVerwijderen(r: Registratie) {
        registraties = registraties - r
        doe {
            try {
                prefs.api().registratieVerwijderen(r.id)
            } catch (e: Exception) {
                laadRegistraties(); throw e
            }
            bericht = Taal.s(R.string.registratie_verwijderd)
        }
    }

    fun registratiesPdf() = doe {
        val lijst = registraties.sortedBy { it.tijd }
        if (lijst.isEmpty()) throw ApiFout(Taal.s(R.string.fout_geen_registraties))
        val titel = "Registratie Sodexo – ${weekTekst(regWeek, nederlands = true)}"   // PDF blijft Nederlands
        val uri = withContext(Dispatchers.IO) {
            val logo = android.graphics.BitmapFactory.decodeResource(context.resources, R.drawable.sodexo_logo)
            QrPdf.bewaar(context, QrPdf.registraties(lijst, titel, logo), "Registratie week ${weekNummer(regWeek)}")
        }
        bericht = Taal.s(R.string.pdf_opgeslagen)
        QrPdf.open(context, uri)
    }

    /* ---------- Keuzes op de scanpagina ---------- */

    var keuzes by mutableStateOf(mapOf<String, List<String>>())
        private set

    fun laadKeuzes() = doe { keuzes = prefs.api().keuzes() }

    fun keuzesOpslaan(soort: QrSoort, lijst: List<String>, klaar: () -> Unit) = doe {
        keuzes = prefs.api().keuzesOpslaan(soort, lijst)
        klaar()
        bericht = Taal.s(R.string.keuzes_opgeslagen, Taal.s(soort.labelRes))
    }

    /* ---------- Online dashboard ---------- */

    var dashRegistraties by mutableStateOf(true)
        private set

    fun laadDashInstelling() = doe { dashRegistraties = prefs.api().dashRegistraties() }

    fun zetDashRegistraties(aan: Boolean) {
        dashRegistraties = aan
        doe {
            try {
                dashRegistraties = prefs.api().dashRegistraties(aan)
            } catch (e: Exception) {
                dashRegistraties = !aan; throw e
            }
            bericht = Taal.s(if (aan) R.string.dash_reg_aan else R.string.dash_reg_uit)
        }
    }

    fun openDashboard(kopieer: Boolean) = doe {
        // Eén dashboard voor alles (automaten, koffie, meldingen, registraties, QR-codes)
        val url = "https://sodexo-meldingen.web.app/dashboard/"
        if (kopieer) {
            val cm = context.getSystemService(android.content.ClipboardManager::class.java)
            cm.setPrimaryClip(android.content.ClipData.newPlainText("Dashboard", url))
            bericht = Taal.s(R.string.link_gekopieerd)
        } else {
            context.startActivity(
                android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url))
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
    }

    /* ---------- Gebruikers ---------- */

    fun laadGebruikers() = doe { gebruikers = prefs.api().gebruikers() }

    fun gebruikerRegistraties(g: Gebruiker, aan: Boolean) {
        gebruikers = gebruikers.map { if (it.email == g.email) it.copy(registraties = aan) else it }
        doe {
            try {
                prefs.api().gebruikerRegistraties(g.email, aan)
            } catch (e: Exception) {
                gebruikers = prefs.api().gebruikers(); throw e
            }
            bericht = Taal.s(if (aan) R.string.gebruiker_reg_aan else R.string.gebruiker_reg_uit, g.naam)
        }
    }

    fun gebruikerZetten(g: Gebruiker, status: String) = doe {
        prefs.api().gebruikerZetten(g.id, status)
        gebruikers = prefs.api().gebruikers()
        bericht = when (status) {
            "Actief" -> Taal.s(R.string.gebruiker_toegang, g.naam)
            "Geweigerd" -> Taal.s(R.string.gebruiker_geweigerd, g.naam)
            else -> Taal.s(R.string.gebruiker_verwijderd, g.naam)
        }
    }

    /* ---------- Instellingen ---------- */

    fun vraagUpgrade(wens: String) = doe { HuidigeSite.upgrade = prefs.api().upgrade(wens) }

    fun testVerbinding() = doe {
        val s = prefs.api().ping()
        prefs.sheetUrl = s
        sheetUrl = s
        bericht = Taal.s(R.string.verbinding_ok)
    }

    fun zetUrl(url: String) {
        prefs.url = url
    }

    /* ---------- Updates ---------- */

    fun zoekUpdate(handmatig: Boolean) {
        viewModelScope.launch {
            update = Updater.zoek(context, handmatig)
            updateStaat = when {
                update?.aanmelden == true -> null
                update != null -> "update"
                Updater.aangemeld() -> "ok"
                else -> null
            }
            if (handmatig && update == null) bericht = Taal.s(R.string.nieuwste_versie, Updater.naam())
        }
    }

    fun installeerUpdate() {
        val u = update ?: return
        if (updateBezig) return
        updateBezig = true
        viewModelScope.launch {
            if (u.aanmelden) {
                // Eén keer aanmelden met Google; daarna meteen kijken of er een nieuwe versie is.
                val fout = Updater.aanmelden()
                if (fout != null) {
                    bericht = fout
                } else {
                    update = Updater.zoek(context)
                    if (update == null) bericht = Taal.s(R.string.updates_aan)
                }
            } else {
                val fout = Updater.installeer()
                if (fout != null) bericht = fout
            }
            updateBezig = false
        }
    }

    fun updateNietNu() {
        if (update?.aanmelden == true) Updater.nietNu(context)
        update = null
    }
}

fun maakNaam(gebouw: String, verdieping: String, ruimte: String, plaats: String, nummer: String): String =
    listOf(ruimte, gebouw, verdieping, listOf(plaats, nummer).filter { it.isNotBlank() }.joinToString(" "))
        .map { it.trim() }
        .filter { it.isNotBlank() }
        .joinToString(" · ")
