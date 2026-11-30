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
    var updateBezig by mutableStateOf(false)
        private set

    // Algemeen
    var bezig by mutableStateOf(false)
        private set
    var fout by mutableStateOf<String?>(null)
    var bericht by mutableStateOf<String?>(null)

    private fun doe(taak: suspend () -> Unit) {
        viewModelScope.launch {
            bezig = true
            try {
                taak()
            } catch (e: ApiFout) {
                if (e.code == "NIET_GEVERIFIEERD") bevestigMail = true
                if (e.code == "GEEN_TOEGANG" || e.code == "NIET_INGELOGD") {
                    zetToegang(if (Auth.ingelogd && e.code == "GEEN_TOEGANG") "Wacht" else "Onbekend")
                }
                fout = e.message
            } catch (e: Exception) {
                fout = when (e) {
                    is java.net.UnknownHostException, is java.net.SocketTimeoutException ->
                        "Geen internet of Google reageert niet. Probeer opnieuw."
                    else -> e.message ?: "Er ging iets mis"
                }
            } finally {
                bezig = false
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
        viewModelScope.launch { update = Updater.zoek() }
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

    private fun bewaarProfiel(s: LoginStatus) {
        rol = s.rol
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
        val s = prefs.api().status()
        bewaarProfiel(s)
        zetToegang(if (s.status == "Onbekend") "Wacht" else s.status)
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

    private suspend fun naInloggen() {
        if (!Auth.isBevestigd()) {
            bevestigMail = true
            return
        }
        bevestigMail = false
        val s = prefs.api().aanmelden()
        bewaarProfiel(s)
        zetToegang(s.status)
        if (s.status == "Actief") bericht = "Welkom, ${voornaam.ifBlank { s.naam }}!"
    }

    fun loginMetWachtwoord(activity: Activity, email: String, wachtwoord: String, onthouden: Boolean) = doe {
        if (email.isBlank() || wachtwoord.isBlank()) throw ApiFout("Vul je e-mail en wachtwoord in")
        Auth.loginMetWachtwoord(email, wachtwoord)
        if (onthouden) Auth.onthoud(activity, email, wachtwoord)
        naInloggen()
    }

    fun registreer(
        activity: Activity, voornaam: String, naam: String, email: String,
        wachtwoord: String, herhaal: String, onthouden: Boolean,
    ) = doe {
        if (voornaam.isBlank() || naam.isBlank()) throw ApiFout("Vul je voornaam en naam in")
        if (!email.contains("@")) throw ApiFout("Vul een geldig e-mailadres in")
        if (wachtwoord.length < 6) throw ApiFout("Wachtwoord moet minstens 6 tekens hebben")
        if (wachtwoord != herhaal) throw ApiFout("De twee wachtwoorden zijn niet hetzelfde")
        Auth.registreer(email, wachtwoord, voornaam, naam)
        if (onthouden) Auth.onthoud(activity, email, wachtwoord)
        bevestigMail = true
        bericht = "Bevestigingsmail verstuurd naar ${email.trim()}"
    }

    fun ikHebBevestigd() = doe {
        if (!Auth.isBevestigd()) throw ApiFout("Je e-mailadres is nog niet bevestigd. Klik eerst op de link in de mail.")
        naInloggen()
    }

    fun stuurBevestigingOpnieuw() = doe {
        Auth.stuurBevestigingOpnieuw()
        bericht = "Nieuwe bevestigingsmail verstuurd"
    }

    fun wachtwoordVergeten(email: String) = doe {
        if (!email.contains("@")) throw ApiFout("Vul eerst je e-mailadres in")
        Auth.wachtwoordVergeten(email)
        bericht = "Je krijgt een mail om een nieuw wachtwoord te kiezen"
    }

    fun opgeslagenLogin(activity: Activity) = doe {
        val l = Auth.opgeslagenLogin(activity) ?: throw ApiFout("Geen opgeslagen wachtwoord gevonden")
        opgeslagenEmail = l.first
        opgeslagenWachtwoord = l.second
        Auth.loginMetWachtwoord(l.first, l.second)
        naInloggen()
    }

    fun profielOpslaan(vn: String, naam: String) = doe {
        val s = prefs.api().profiel(vn, naam)
        bewaarProfiel(s)
        bericht = "Je naam is opgeslagen"
    }

    fun uitloggen() {
        bevestigMail = false
        viewModelScope.launch {
            try { prefs.api().afmelden() } catch (_: Exception) { }
            Auth.uitloggen(context)
        }
        zetToegang("Onbekend")
        openMeldingen = emptyList(); vandaag = emptyList(); archief = emptyList(); gebruikers = emptyList()
    }

    /* ---------- Meldingen ---------- */

    fun laadMeldingen() = doe { vernieuwMeldingen() }

    private suspend fun vernieuwMeldingen() {
        val start = startVanVandaag()
        val lijst = prefs.api().meldingen(alleenOpen = true, sinds = start)
        openMeldingen = lijst.filter { it.isOpen }.sortedByDescending { it.tijd }
        WidgetData.bewaar(context, openMeldingen)
        WidgetData.bijwerken(context)
        vandaag = lijst.filter { it.tijd >= start }.sortedByDescending { it.tijd }
        lijst.maxOfOrNull { it.id }?.let { if (it > prefs.laatstGezien) prefs.laatstGezien = it }
    }

    fun oplossen(m: Melding) = doe {
        openMeldingen = openMeldingen - m
        prefs.api().oplossen(m.id)
        vernieuwMeldingen()
    }

    fun meldingVerwijderen(m: Melding) = doe {
        prefs.api().meldingVerwijderen(m.id)
        openMeldingen = openMeldingen - m
        vandaag = vandaag - m
        archief = archief - m
        bericht = "Melding verwijderd"
    }

    fun laadLogboek() = doe { logboek = prefs.api().logboek() }

    fun logboekWissen() = doe {
        prefs.api().logboekWissen()
        logboek = emptyList()
        bericht = "Logboek gewist"
    }

    fun laadArchief(sinds: Long) = doe {
        archief = prefs.api().meldingen(alleenOpen = false, sinds = sinds).sortedByDescending { it.tijd }
    }

    fun exportArchief(lijst: List<Melding>) = doe {
        if (lijst.isEmpty()) throw ApiFout("Er zijn geen meldingen om te exporteren")
        val uri = withContext(Dispatchers.IO) {
            QrPdf.bewaar(context, QrPdf.archief(lijst, "Archief cleaning – Duracell"), "Archief cleaning")
        }
        bericht = "PDF opgeslagen in Downloads"
        QrPdf.open(context, uri)
    }

    /* ---------- Locaties / QR ---------- */

    fun laadLocaties() = doe { locaties = prefs.api().locaties() }

    fun scanLink(id: String): String {
        val basis = prefs.url.trim()
        return basis + (if (basis.contains("?")) "&" else "?") + "loc=" + URLEncoder.encode(id, "UTF-8")
    }

    fun locatieOpslaan(
        id: String?, gebouw: String, verdieping: String, ruimte: String, plaats: String,
        nummer: String, metPdf: Boolean, klaar: () -> Unit,
    ) = doe {
        val naam = maakNaam(gebouw, verdieping, ruimte, plaats, nummer)
        val l = prefs.api().locatieOpslaan(id, gebouw, verdieping, ruimte, plaats, nummer, naam)
        locaties = prefs.api().locaties()
        klaar()
        bericht = if (id == null) "QR-code toegevoegd" else "QR-code gewijzigd"
        if (metPdf) maakQrPdf(listOf(l), groot = true)
    }

    fun locatieVerwijderen(l: Locatie) = doe {
        prefs.api().locatieVerwijderen(l.id)
        locaties = locaties - l
        bericht = "QR-code verwijderd"
    }

    fun qrPdf(lijst: List<Locatie>, groot: Boolean) = doe { maakQrPdf(lijst, groot) }

    private suspend fun maakQrPdf(lijst: List<Locatie>, groot: Boolean) {
        if (lijst.isEmpty()) throw ApiFout("Er zijn nog geen QR-codes")
        val items = lijst.map { it.naam to scanLink(it.id) }
        val uri = withContext(Dispatchers.IO) {
            QrPdf.bewaar(
                context, QrPdf.stickers(items, groot),
                if (lijst.size == 1) "QR ${lijst[0].naam}" else "Alle QR-codes",
            )
        }
        bericht = "PDF opgeslagen in Downloads"
        QrPdf.open(context, uri)
    }

    /* ---------- Gebruikers ---------- */

    fun laadGebruikers() = doe { gebruikers = prefs.api().gebruikers() }

    fun gebruikerZetten(g: Gebruiker, status: String) = doe {
        prefs.api().gebruikerZetten(g.id, status)
        gebruikers = prefs.api().gebruikers()
        bericht = when (status) {
            "Actief" -> "${g.naam} heeft nu toegang"
            "Geweigerd" -> "Aanvraag van ${g.naam} geweigerd"
            else -> "${g.naam} verwijderd"
        }
    }

    /* ---------- Instellingen ---------- */

    fun testVerbinding() = doe {
        val s = prefs.api().ping()
        prefs.sheetUrl = s
        sheetUrl = s
        bericht = "Verbinding met de Google Sheet is in orde"
    }

    fun zetUrl(url: String) {
        prefs.url = url
    }

    /* ---------- Updates ---------- */

    fun zoekUpdate(handmatig: Boolean) {
        viewModelScope.launch {
            update = Updater.zoek()
            if (handmatig && update == null) bericht = "Je hebt de nieuwste versie (1.${Updater.huidigeVersie})"
        }
    }

    fun installeerUpdate() {
        val u = update ?: return
        if (!Updater.magInstalleren(context)) {
            bericht = "Sta eerst 'Apps installeren' toe voor Cleaning en tik dan opnieuw op Installeren"
            Updater.openToestemming(context)
            return
        }
        viewModelScope.launch {
            updateBezig = true
            try {
                Updater.downloadEnInstalleer(context, u)
            } catch (e: Exception) {
                fout = "Update mislukt: ${e.message}"
            } finally {
                updateBezig = false
            }
        }
    }
}

fun maakNaam(gebouw: String, verdieping: String, ruimte: String, plaats: String, nummer: String): String =
    listOf(ruimte, gebouw, verdieping, listOf(plaats, nummer).filter { it.isNotBlank() }.joinToString(" "))
        .map { it.trim() }
        .filter { it.isNotBlank() }
        .joinToString(" · ")
