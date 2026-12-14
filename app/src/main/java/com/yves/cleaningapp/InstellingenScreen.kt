package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Login
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun InstellingenScreen(vm: AppViewModel) {
    var toonLogboek by remember { mutableStateOf(false) }
    var toonOver by remember { mutableStateOf(false) }
    var keuzesVoor by remember { mutableStateOf<QrSoort?>(null) }
    var toonKleuren by remember { mutableStateOf(false) }
    if (toonKleuren) {
        KleurenScherm(vm) { toonKleuren = false }
        return
    }
    keuzesVoor?.let { s ->
        KeuzesScherm(vm, s) { keuzesVoor = null }
        return
    }
    if (toonLogboek) {
        LogboekScherm(vm) { toonLogboek = false }
        return
    }
    if (toonOver) {
        OverScherm(vm) { toonOver = false }
        return
    }

    val context = LocalContext.current
    val beheerder = vm.rol == "Beheerder"
    LaunchedEffect(beheerder) { if (beheerder) { vm.laadGebruikers(); vm.laadDashInstelling() } }

    val volledigeNaam = vm.prefs.naam
    var voornaam by remember { mutableStateOf(vm.voornaam) }
    var achternaam by remember {
        mutableStateOf(volledigeNaam.removePrefix(vm.voornaam).trim())
    }
    var meldingenAan by remember { mutableStateOf(vm.prefs.meldingenAan) }
    var uitloggen by remember { mutableStateOf(false) }

    val wachtend = vm.gebruikers.filter { it.status == "Wacht" }
    val actief = vm.gebruikers.filter { it.status == "Actief" }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Kop("Instellingen", vm.bezig) { if (beheerder) vm.laadGebruikers() }

        SectieTitel("Mijn gegevens")
        Kaart {
            OutlinedTextField(
                voornaam, { voornaam = it }, label = { Text("Voornaam") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
            )
            OutlinedTextField(
                achternaam, { achternaam = it }, label = { Text("Naam") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
            )
            Text(Auth.email, color = Grijs, fontSize = 13.sp)
            // Op welke site zit je? bv. Duracell Heist · 1460
            Text(if (HuidigeSite.sites.size > 1) "Jouw sites" else "Jouw site", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            if (HuidigeSite.sites.isEmpty()) {
                Text(HuidigeSite.naam.ifBlank { "Nog geen site gekoppeld" }, color = Grijs, fontSize = 14.sp)
            }
            HuidigeSite.sites.forEach { (code, naam) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("📍 $naam", fontSize = 15.sp, modifier = Modifier.weight(1f))
                    Text(
                        code, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Teal,
                        modifier = Modifier.background(Teal.copy(alpha = 0.12f), RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 3.dp),
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { vm.profielOpslaan(voornaam, achternaam) },
                    enabled = voornaam.isNotBlank() && !vm.bezig, shape = RoundedCornerShape(10.dp),
                ) { Text("Opslaan") }
                OutlinedButton(
                    onClick = { uitloggen = true }, shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Rood),
                ) { Text("Uitloggen") }
            }
        }

        if (beheerder) {
        SectieTitel("Toegangsaanvragen")
        if (wachtend.isEmpty()) Text("Geen nieuwe aanvragen.", color = Grijs, fontSize = 14.sp)
        wachtend.forEach { g ->
            Kaart {
                Text(g.naam, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                Text("${g.email} · aangevraagd ${tijdTekst(g.aangevraagd)}", color = Grijs, fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { vm.gebruikerZetten(g, "Actief") }, shape = RoundedCornerShape(10.dp)) { Text("Toestaan") }
                    OutlinedButton(
                        onClick = { vm.gebruikerZetten(g, "Geweigerd") }, shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Rood),
                    ) { Text("Weigeren") }
                }
            }
        }

        SectieTitel("Gebruikers met toegang (${actief.size})")
        Kaart {
            if (actief.isEmpty()) Text("Nog niemand.", color = Grijs)
            actief.forEach { g ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(g.naam + if (g.rol == "Beheerder") " (beheerder)" else "", fontSize = 15.sp)
                        Text(
                            g.email + if (g.laatstGezien > 0) " · actief ${tijdTekst(g.laatstGezien)}" else "",
                            color = Grijs, fontSize = 12.sp,
                        )
                    }
                    if (g.rol != "Beheerder") Vuilbak("${g.naam} (toegang tot de app)") { vm.gebruikerZetten(g, "Verwijderd") }
                }
                if (g.rol != "Beheerder") {
                    Row(Modifier.padding(start = 4.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Mag registraties zien", fontSize = 13.sp, color = Grijs, modifier = Modifier.weight(1f))
                        Switch(checked = g.registraties, onCheckedChange = { vm.gebruikerRegistraties(g, it) })
                    }
                }
            }
        }

        }

        if (vm.rol == "Beheerder") SectieTitel("Logboek")
        if (vm.rol == "Beheerder") Kaart(Modifier.clickable { toonLogboek = true }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.History, contentDescription = null, tint = Teal)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("Wie logt in en uit", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text("Overzicht van alle logins, uitlogs en toegangen", color = Grijs, fontSize = 12.sp)
                }
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
            }
        }

        SectieTitel("QR-code instellingen")
        Kaart {
            Text("Tik op een afdeling om de keuzes te veranderen die mensen zien na het scannen.", color = Grijs, fontSize = 12.sp)
            if (beheerder) {
                Row(
                    Modifier.fillMaxWidth().clickable { toonKleuren = true }.padding(vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(Modifier.width(48.dp), horizontalArrangement = Arrangement.spacedBy((-4).dp)) {
                        QrSoort.entries.forEach { s ->
                            Box(Modifier.size(14.dp).background(Color(vm.qrKleuren.getValue(s)), androidx.compose.foundation.shape.CircleShape))
                        }
                    }
                    Text("Kleur per afdeling", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
                }
                HorizontalDivider()
            }
            QrSoort.entries.filter { it != QrSoort.Registratie && it.zichtbaar() }.forEach { s ->
                Row(
                    Modifier.fillMaxWidth().clickable { keuzesVoor = s }.padding(vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(12.dp).background(Color(vm.qrKleuren.getValue(s)), androidx.compose.foundation.shape.CircleShape))
                    Spacer(Modifier.width(12.dp))
                    Text(s.label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Text("Keuzes", color = Grijs, fontSize = 13.sp)
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
                }
            }
        }

        SectieTitel("Online dashboard")
        Kaart {
            Text("Bekijk op je pc alle binnenkomende meldingen en wie wat waar gekuist heeft (Registratie Sodexo).", fontSize = 14.sp)
            Text("Inloggen met je account van de app. Wie er inlogt, staat in het logboek.", color = Grijs, fontSize = 12.sp)
            if (vm.rol == "Beheerder") {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Registraties tonen op het dashboard", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        Text("Uit = niemand ziet de registraties op het dashboard (in de app blijven ze)", color = Grijs, fontSize = 12.sp)
                    }
                    Switch(checked = vm.dashRegistraties, onCheckedChange = { vm.zetDashRegistraties(it) })
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { vm.openDashboard(kopieer = false) }, enabled = !vm.bezig, shape = RoundedCornerShape(10.dp)) {
                    Text("Dashboard openen")
                }
                OutlinedButton(onClick = { vm.openDashboard(kopieer = true) }, enabled = !vm.bezig, shape = RoundedCornerShape(10.dp)) {
                    Text("Link kopiëren")
                }
            }
        }

        SectieTitel("Meldingen")
        Kaart {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Pushmelding bij elke nieuwe melding", Modifier.weight(1f))
                Switch(checked = meldingenAan, onCheckedChange = { meldingenAan = it; vm.prefs.meldingenAan = it })
            }
            Text("Je krijgt meteen een melding op je gsm zodra iemand iets meldt (probleem of 😊) of toegang vraagt.", color = Grijs, fontSize = 12.sp)
            val pm = context.getSystemService(android.os.PowerManager::class.java)
            val batterijVrij = pm?.isIgnoringBatteryOptimizations(context.packageName) == true
            HorizontalDivider()
            if (batterijVrij) {
                Text("✓ Batterijbesparing staat uit voor deze app: meldingen komen meteen binnen.", color = Teal, fontSize = 13.sp)
            } else {
                Text("Meldingen komen soms te laat?", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                Text(
                    "De gsm houdt de app in slaap om batterij te sparen. Zet de batterij voor Cleaning Melding op " +
                        "'Onbeperkt' (of 'Niet optimaliseren'), dan komen meldingen meteen binnen.",
                    color = Grijs, fontSize = 12.sp,
                )
                OutlinedButton(
                    onClick = {
                        try {
                            context.startActivity(
                                android.content.Intent(
                                    android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                    android.net.Uri.fromParts("package", context.packageName, null),
                                ),
                            )
                        } catch (_: Exception) { }
                    },
                    shape = RoundedCornerShape(10.dp),
                ) { Text("Batterij-instelling openen") }
            }
        }

        SectieTitel("Google Sheet")
        Kaart {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { vm.testVerbinding() }, shape = RoundedCornerShape(10.dp)) { Text("Verbinding testen") }
                if (vm.sheetUrl.isNotBlank()) {
                    OutlinedButton(onClick = { openLink(context, vm.sheetUrl) }, shape = RoundedCornerShape(10.dp)) { Text("Open Sheet") }
                }
            }
        }

        SectieTitel("App")
        Kaart(Modifier.clickable { toonOver = true }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Info, contentDescription = null, tint = Teal)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("Over de app", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text("Versie ${Updater.naam()} · makers · wat is er nieuw", color = Grijs, fontSize = 12.sp)
                }
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
            }
        }
        Spacer(Modifier.height(16.dp))
    }

    if (uitloggen) {
        AlertDialog(
            onDismissRequest = { uitloggen = false },
            title = { Text("Uitloggen?") },
            text = { Text("Je kan daarna opnieuw inloggen met Google.") },
            confirmButton = { TextButton(onClick = { uitloggen = false; vm.uitloggen() }) { Text("Uitloggen", color = Rood) } },
            dismissButton = { TextButton(onClick = { uitloggen = false }) { Text("Annuleren") } },
        )
    }
}

@Composable
private fun LogboekScherm(vm: AppViewModel, terug: () -> Unit) {
    BackHandler(onBack = terug)
    LaunchedEffect(Unit) { vm.laadLogboek() }
    var wissen by remember { mutableStateOf(false) }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = terug) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Terug") }
                Text("Logboek", fontSize = 24.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                if (vm.bezig) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
                else TextButton(onClick = { wissen = true }, enabled = vm.logboek.isNotEmpty()) { Text("Wissen", color = Rood) }
            }
        }
        if (vm.logboek.isEmpty() && !vm.bezig) {
            item { Text("Nog niets in het logboek.", color = Grijs, modifier = Modifier.padding(16.dp)) }
        }
        items(vm.logboek) { l ->
            Kaart {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val icoon = when {
                        l.actie.startsWith("Uitgelogd") -> Icons.AutoMirrored.Filled.Logout
                        l.actie.startsWith("Toegang gevraagd") -> Icons.Filled.PersonAdd
                        else -> Icons.AutoMirrored.Filled.Login
                    }
                    Icon(icoon, contentDescription = null, tint = if (l.actie.startsWith("Uitgelogd")) Grijs else Teal)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text("${l.naam.ifBlank { l.email }} · ${l.actie}", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        Text("${l.email} · ${tijdTekst(l.tijd)}", fontSize = 12.sp, color = Grijs)
                    }
                    Vuilbak("Deze regel uit het logboek") { vm.logboekRegelVerwijderen(l) }
                }
            }
        }
    }

    if (wissen) {
        AlertDialog(
            onDismissRequest = { wissen = false },
            title = { Text("Logboek wissen?") },
            text = { Text("Alle regels in het logboek worden definitief verwijderd.") },
            confirmButton = { TextButton(onClick = { wissen = false; vm.logboekWissen() }) { Text("Wissen", color = Rood) } },
            dismissButton = { TextButton(onClick = { wissen = false }) { Text("Annuleren") } },
        )
    }
}
