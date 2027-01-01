package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Wijzigingen per versie. Nieuwste bovenaan. Bij elke nieuwe versie hier een regel toevoegen. */
data class Versie(val nummer: String, val datum: String, val wijzigingen: List<String>)

val versies = listOf(
    Versie(
        // Nummer = deze build (GitHub-run). Bij de volgende versie vervangen door het vaste nummer.
        Updater.naam(), "1 januari 2027", listOf(
            "Nieuw: Magazijn voor wc-papier, zeep, handdoekrollen, vuilzakken en kuisproducten, met bestellijst, per site",
            "Plan: onder Instellingen zie je welk pakket je site heeft en welke functies erbij horen. Een beheerder kan er een upgrade aanvragen",
            "Onderdelen kunnen per site aan of uit staan. Wat uit staat, zie je niet meer. De gegevens blijven bewaard",
        ),
    ),
    Versie(
        "2.18", "17 december 2026", listOf(
            "Taalkeuze bij Instellingen en op het aanmeldscherm: Nederlands, Français, English of Volg telefoon",
            "Meldingen en registraties komen altijd in het Nederlands binnen, welke taal je ook kiest",
        ),
    ),
    Versie(
        "2.17", "16 december 2026", listOf(
            "Over de app: groen bolletje bij Zoek naar updates als je de nieuwste versie hebt, oranje als er een update klaarstaat",
            "Het dashboard ziet welke versie van de app je gebruikt",
        ),
    ),
    Versie(
        "2.6", "10 december 2026", listOf(
            "Archief: knop Tijdspanne naast Deze maand, Vorige maand en Alles toont de tabel Oplostijd",
            "Archief: bij elke melding staat hoelang ze open stond (of al open staat)",
        ),
    ),
    Versie(
        "2.5", "10 december 2026", listOf(
            "Archief: nieuwe tabel Oplostijd - hoeveel problemen binnen welke tijdspanne opgelost werden en hoe lang dat gemiddeld duurde",
        ),
    ),
    Versie(
        "2.4", "10 december 2026", listOf(
            "Opgelost: de app sloot zichzelf af bij het updaten",
        ),
    ),
    Versie(
        "2.2", "10 december 2026", listOf(
            "Staat de app tijdelijk buiten gebruik (door de beheerder), dan zie je dat meteen bij het openen",
            "De tekst van de wachtwoordmail kan de beheerder nu zelf aanpassen",
        ),
    ),
    Versie(
        "2.0", "10 december 2026", listOf(
            "Wachtwoord vergeten? Je krijgt nu een Nederlandse mail van Sodexo met een link om een nieuw wachtwoord te kiezen",
            "Nieuwe gebruiker: voornaam, achternaam en uitbatingsnummer; je aanvraag gaat naar de beheerder van je site",
            "Bovenaan elk scherm staat je site, bv. Duracell Aarschot",
            "Privacyverklaring (NL/FR/EN) bij Registreren, Inloggen en Over de app",
            "Updates komen automatisch via Firebase App Distribution",
        ),
    ),
    Versie(
        "1.72", "8 december 2026", listOf(
            "Bovenaan elk scherm staat nu je site, bv. Duracell Aarschot; zie je meerdere sites, dan staat de site ook bij elke melding",
            "In Instellingen zie je op welke site je zit, met de sitecode (bv. Duracell Heist · 1460)",
        ),
    ),
    Versie(
        "1.59", "8 december 2026", listOf(
            "Privacyverklaring (NL/FR/EN): link bij Registreren, Inloggen en Over de app, en onderaan alle QR-pagina's",
            "Bij Registreren moet je aanvinken dat je de privacyverklaring gelezen hebt",
            "Op de QR-pagina's staat waarom je naam verplicht is",
            "Oude gegevens worden automatisch opgeruimd volgens de bewaartermijnen in de privacyverklaring",
        ),
    ),
    Versie(
        "1.57", "6 december 2026", listOf(
            "Overzichts-QR voor de kuisploeg: één pagina met alle meldingen (open, vandaag opgelost, complimenten), afvinken met je naam, zonder app (QR → Overzichts-QR voor de kuisploeg)",
            "NFC-tags: bij elke QR-code en voor de kuisploeg-pagina kan je de link op een NFC-tag zetten (QR → Op NFC-tag zetten); gsm ertegen houden opent de pagina",
            "Bij Meldingen zie je nu ook 'Vandaag opgelost' met wie het opgelost heeft en om hoe laat",
        ),
    ),
    Versie(
        "1.52", "1 december 2026", listOf(
            "Nieuw logo van YP Software Solutions bij Over de app",
            "Kleur per afdeling kiezen in Instellingen (voor iedereen), of een eigen kleur per QR bij Wijzigen; meldingen en Opgelost krijgen die kleur",
            "QR-codes en stickers zwart om af te drukken, alleen het Sodexo-logo in kleur",
            "Nieuwe QR voor een sanitair blok maakt meteen ook de Registratie-QR voor die ruimte (vinkje)",
            "Kleur per afdeling staat nu op een aparte pagina in Instellingen",
            "Bij een nieuwe QR-code wordt niet meer gevraagd waar ze hangt (wasbak, deur, ...)",
            "Zelf de naam van een QR-code kiezen (of automatisch laten maken)",
            "Op de QR-stickers staat alleen nog het Sodexo-logo",
            "Nieuw tabblad QR met 4 soorten, elk in een eigen kleur: Sanitaire blokken (groen), Registratie (rood), Vergaderzalen (blauw) en Bureau's (zwart)",
            "Registratie Sodexo: de kuisploeg scant, vult enkel de naam in en vinkt aan wat er gedaan is (zoals de papieren lijst)",
            "Vergaderzalen en bureau's krijgen een eigen scanpagina; de keuzes pas je zelf aan: voor de hele afdeling tegelijk (Instellingen → QR-code instellingen) of apart per QR (Wijzigen)",
            "Vuilbakje bij complimenten op het beginscherm",
            "Alleen de beheerder ziet het logboek (met vuilbakje per regel) en kan mensen toelaten of verwijderen",
            "Pushmelding als iemand het dashboard opent, vernieuwt of het lang open laat staan (om het half uur)",
            "Ook een pushmelding als iemand laat weten dat alles in orde is (😊)",
            "Nieuw tabblad Registratie: registraties per week bekijken, wissen en als PDF bewaren; oudere weken in het archief",
            "Online dashboard met login en per week, met 2 tabellen: meldingen en registraties",
            "Sodexo-logo onderaan de QR-stickers en onderaan het scanformulier",
            "QR-codes in de kleur van hun afdeling (groen, rood, blauw, zwart)",
            "QR-codes apart aanvinken en als PDF maken: 2 per blad (A6) met snijlijnen",
            "Beheerder kiest per gebruiker of die de registraties mag zien",
            "Dashboard: meldingen en registraties per week; registraties op het dashboard aan/uit in de app (Instellingen)",
            "Sneller: de app toont meteen de laatste meldingen en haalt de nieuwe in één keer op",
            "Sneller inloggen (één stap minder, wachtwoord bewaren pas achteraf)",
            "Opgelost en vuilbakje: de melding verdwijnt meteen",
            "Nieuwe pushmelding terwijl de app open staat? De lijst vernieuwt vanzelf",
            "Knop in Instellingen om de batterijbesparing uit te zetten, zodat meldingen meteen binnenkomen",
            "Scanformulier zegt meteen 'Bedankt!' na versturen",
        ),
    ),
    Versie(
        "1.11", "30 november 2026", listOf(
            "Updates worden nu via de browser gedownload, zodat Google Play Protect de app niet meer blokkeert",
            "Juiste versienummers en volgorde in 'Wat is er nieuw'",
        ),
    ),
    Versie(
        "1.8", "30 november 2026", listOf(
            "Widget voor je beginscherm: open meldingen met groen vinkje (opgelost) en ? (details), grootte aanpasbaar",
            "Nieuw logo en nieuwe naam: Cleaning Melding",
        ),
    ),
    Versie(
        "1.7", "30 november 2026", listOf(
            "Registreren en inloggen met e-mail en wachtwoord (ook met je Sodexo-adres)",
            "Wachtwoord onthouden via de wachtwoordmanager van je gsm",
            "Knop 'Wachtwoord vergeten?'",
            "E-mailadres bevestigen via een link, voor extra veiligheid",
        ),
    ),
    Versie(
        "1.6", "30 november 2026", listOf(
            "Logo van de maker in \"Over de app\"",
            "Archief begint elke maand opnieuw op 0, met maandoverzicht (alles blijft bewaard in de Google Sheet)",
            "Filter \"Vorige maand\" in het archief",
        ),
    ),
    Versie(
        "1.5", "30 november 2026", listOf(
            "Nieuw scherm \"Over de app\" met versie, makers en wijzigingen per versie",
        ),
    ),
    Versie(
        "1.4", "30 november 2026", listOf(
            "Inloggen met je Google-account (Firebase), geen code meer nodig",
            "Beheerders worden automatisch herkend",
            "Begroeting op het beginscherm met je voornaam",
            "Voornaam en naam aanpassen in Instellingen",
            "Logboek: zien wie inlogt, uitlogt en toegang vraagt",
            "Vuilbakjes om meldingen en gebruikers te verwijderen",
            "Terugknoppen in de schermen",
            "Naam is verplicht bij een melding via QR-code",
            "Nieuw ontwerp van Meldingen en Locaties & QR",
        ),
    ),
    Versie(
        "1.3", "30 november 2026", listOf(
            "Directe pushmeldingen via Firebase bij een nieuw probleem",
            "Pushmelding bij een nieuwe toegangsaanvraag",
            "Vaste ondertekening zodat updates vanuit de app werken",
        ),
    ),
    Versie(
        "1.2", "30 november 2026", listOf(
            "Eerste versie",
            "Meldingen via QR-codes aan WC's en wasbakken, met blij en minder blij gezichtje",
            "Archief met zoeken, filters en export naar PDF",
            "QR-codes toevoegen, wijzigen, verwijderen en als PDF downloaden",
            "Geen dubbele meldingen voor hetzelfde probleem",
            "Alles gratis opgeslagen in een Google Sheet",
            "Updates rechtstreeks vanuit de app via GitHub",
        ),
    ),
)

@Composable
fun OverScherm(vm: AppViewModel, terug: () -> Unit) {
    BackHandler(onBack = terug)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = terug) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.terug)) }
                Text(stringResource(R.string.over_de_app), fontSize = 24.sp, fontWeight = FontWeight.Bold)
            }
        }
        item {
            Kaart {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Image(painterResource(R.drawable.ic_logo_volledig), contentDescription = "Logo Cleaning Melding", modifier = Modifier.size(84.dp))
                    Spacer(Modifier.height(10.dp))
                    Woordmerk()
                    Text(stringResource(R.string.versie, Updater.naam()), color = Grijs, fontSize = 14.sp)
                    Spacer(Modifier.height(12.dp))
                    Image(
                        painterResource(R.drawable.yp_logo), contentDescription = "YP Software Solutions",
                        modifier = Modifier.fillMaxWidth(0.85f).aspectRatio(3f)
                            .clip(RoundedCornerShape(12.dp)),
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(stringResource(R.string.ontwikkeld_door), fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                    Text(stringResource(R.string.samenwerking), color = Grijs, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(12.dp))
                    // Groen bolletje = nieuwste versie, oranje = er staat een update klaar (wens van Yves).
                    val staat = vm.updateStaat
                    val kleur = when (staat) { "ok" -> Groen; "update" -> Oranje; else -> null }
                    OutlinedButton(onClick = { vm.zoekUpdate(handmatig = true) }, shape = RoundedCornerShape(10.dp)) {
                        if (kleur != null) {
                            Box(Modifier.size(12.dp).clip(CircleShape).background(kleur))
                            Spacer(Modifier.width(8.dp))
                        }
                        Text(stringResource(R.string.zoek_updates))
                    }
                    when (staat) {
                        "ok" -> Text(stringResource(R.string.versie_ok, Updater.naam()), color = Groen, fontSize = 13.sp)
                        "update" -> Text(stringResource(R.string.update_klaar), color = Oranje, fontSize = 13.sp)
                    }
                    PrivacyLink(vm)
                }
            }
        }
        item { SectieTitel(stringResource(R.string.wat_nieuw)) }
        // De lijst met wijzigingen blijft Nederlands; in FR/EN staat er één regel uitleg boven.
        if (Taal.actief() != Taal.NL) item { Text(stringResource(R.string.wat_nieuw_nl), fontSize = 12.sp, color = Grijs) }
        // Alleen de laatste 4 updates tonen (de oudere lijst blijft in de code, maar is niet meer zichtbaar).
        items(versies.take(4)) { v ->
            Kaart {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.versie, v.nummer), fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.weight(1f))
                    Text(v.datum, color = Grijs, fontSize = 12.sp)
                }
                v.wijzigingen.forEach { w ->
                    Row {
                        Text("•  ", color = Teal, fontWeight = FontWeight.Bold)
                        Text(w, fontSize = 14.sp)
                    }
                }
            }
        }
        item {
            Text(
                stringResource(R.string.copyright),
                fontSize = 12.sp, color = Grijs, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
            )
        }
    }
}

/** Logo van de maker: "YP" in een cirkel met een glinster, in de kleuren van de app. */
@Composable
fun MakerLogo() {
    Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
        Box(
            Modifier.size(60.dp).clip(androidx.compose.foundation.shape.CircleShape)
                .background(androidx.compose.ui.graphics.Color(0xFF17202A)),
            contentAlignment = Alignment.Center,
        ) {
            Text("YP", color = androidx.compose.ui.graphics.Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
        }
        Text(
            "✦", color = androidx.compose.ui.graphics.Color(0xFF99F6E4), fontSize = 16.sp,
            modifier = Modifier.align(Alignment.TopEnd),
        )
    }
}
