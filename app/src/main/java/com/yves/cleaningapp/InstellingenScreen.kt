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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun InstellingenScreen(vm: AppViewModel) {
    var toonLogboek by remember { mutableStateOf(false) }
    var toonOver by remember { mutableStateOf(false) }
    var toonPlan by remember { mutableStateOf(false) }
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
    if (toonPlan) {
        PlanScherm(vm) { toonPlan = false }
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
        Kop(stringResource(R.string.tab_instellingen), vm.bezig) { if (beheerder) vm.laadGebruikers() }

        // Taal van de app: Nederlands (standaard), Français, English of Volg telefoon
        SectieTitel(stringResource(R.string.taal_titel))
        Kaart {
            TaalKeuze(Modifier.fillMaxWidth())
            Text(stringResource(R.string.taal_meldingen_nl), color = Grijs, fontSize = 12.sp)
        }

        SectieTitel(stringResource(R.string.mijn_gegevens))
        Kaart {
            OutlinedTextField(
                voornaam, { voornaam = it }, label = { Text(stringResource(R.string.voornaam) + " *") }, singleLine = true,
                // Naam is verplicht: rood met uitleg zolang het vak leeg is
                isError = voornaam.isBlank(),
                supportingText = if (voornaam.isBlank()) ({ Text(stringResource(R.string.fout_naam_verplicht)) }) else null,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
            )
            OutlinedTextField(
                achternaam, { achternaam = it }, label = { Text(stringResource(R.string.naam_achternaam)) }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
            )
            Text(Auth.email, color = Grijs, fontSize = 13.sp)
            // Op welke site zit je? bv. Duracell Heist · 1460
            Text(stringResource(if (HuidigeSite.sites.size > 1) R.string.jouw_sites else R.string.jouw_site), fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            if (HuidigeSite.sites.isEmpty()) {
                Text(HuidigeSite.naam.ifBlank { stringResource(R.string.geen_site) }, color = Grijs, fontSize = 14.sp)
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
                ) { Text(stringResource(R.string.opslaan)) }
                OutlinedButton(
                    onClick = { uitloggen = true }, shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Rood),
                ) { Text(stringResource(R.string.uitloggen)) }
            }
        }

        if (beheerder) {
        SectieTitel(stringResource(R.string.toegangsaanvragen))
        if (wachtend.isEmpty()) Text(stringResource(R.string.geen_aanvragen), color = Grijs, fontSize = 14.sp)
        wachtend.forEach { g ->
            Kaart {
                Text(g.naam, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                Text(stringResource(R.string.aangevraagd, g.email, tijdTekst(g.aangevraagd)), color = Grijs, fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { vm.gebruikerZetten(g, "Actief") }, shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.toestaan)) }
                    OutlinedButton(
                        onClick = { vm.gebruikerZetten(g, "Geweigerd") }, shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Rood),
                    ) { Text(stringResource(R.string.weigeren)) }
                }
            }
        }

        SectieTitel(stringResource(R.string.gebruikers_toegang, actief.size))
        Kaart {
            if (actief.isEmpty()) Text(stringResource(R.string.nog_niemand), color = Grijs)
            actief.forEach { g ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(if (g.rol == "Beheerder") stringResource(R.string.naam_beheerder, g.naam) else g.naam, fontSize = 15.sp)
                        Text(
                            if (g.laatstGezien > 0) stringResource(R.string.actief_tijd, g.email, tijdTekst(g.laatstGezien)) else g.email,
                            color = Grijs, fontSize = 12.sp,
                        )
                    }
                    if (g.rol != "Beheerder") Vuilbak(stringResource(R.string.wis_gebruiker, g.naam)) { vm.gebruikerZetten(g, "Verwijderd") }
                }
                if (g.rol != "Beheerder") {
                    Row(Modifier.padding(start = 4.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(stringResource(R.string.mag_registraties), fontSize = 13.sp, color = Grijs, modifier = Modifier.weight(1f))
                        Switch(checked = g.registraties, onCheckedChange = { vm.gebruikerRegistraties(g, it) })
                    }
                }
            }
        }

        }

        if (vm.rol == "Beheerder") SectieTitel(stringResource(R.string.logboek))
        if (vm.rol == "Beheerder") Kaart(Modifier.clickable { toonLogboek = true }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.History, contentDescription = null, tint = Teal)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.wie_logt), fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text(stringResource(R.string.wie_logt_uitleg), color = Grijs, fontSize = 12.sp)
                }
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
            }
        }

        SectieTitel(stringResource(R.string.qr_instellingen))
        Kaart {
            Text(stringResource(R.string.qr_instellingen_uitleg), color = Grijs, fontSize = 12.sp)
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
                    Text(stringResource(R.string.kleur_per_afdeling), fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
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
                    Text(stringResource(s.labelRes), fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Text(stringResource(R.string.keuzes), color = Grijs, fontSize = 13.sp)
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
                }
            }
        }

        if (HuidigeSite.aan("c.dashboard")) {
            SectieTitel(stringResource(R.string.online_dashboard))
            Kaart {
                Text(stringResource(R.string.dashboard_uitleg), fontSize = 14.sp)
                Text(stringResource(R.string.dashboard_login), color = Grijs, fontSize = 12.sp)
                if (vm.rol == "Beheerder") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.dash_reg_tonen), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            Text(stringResource(R.string.dash_reg_uitleg), color = Grijs, fontSize = 12.sp)
                        }
                        Switch(checked = vm.dashRegistraties, onCheckedChange = { vm.zetDashRegistraties(it) })
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { vm.openDashboard(kopieer = false) }, enabled = !vm.bezig, shape = RoundedCornerShape(10.dp)) {
                        Text(stringResource(R.string.dashboard_openen))
                    }
                    OutlinedButton(onClick = { vm.openDashboard(kopieer = true) }, enabled = !vm.bezig, shape = RoundedCornerShape(10.dp)) {
                        Text(stringResource(R.string.link_kopieren))
                    }
                }
            }
        }

        SectieTitel(stringResource(R.string.sectie_notificaties))
        Kaart {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.push_bij_melding), Modifier.weight(1f))
                Switch(checked = meldingenAan, onCheckedChange = { meldingenAan = it; vm.prefs.meldingenAan = it })
            }
            Text(stringResource(R.string.push_uitleg), color = Grijs, fontSize = 12.sp)
            val pm = context.getSystemService(android.os.PowerManager::class.java)
            val batterijVrij = pm?.isIgnoringBatteryOptimizations(context.packageName) == true
            HorizontalDivider()
            if (batterijVrij) {
                Text(stringResource(R.string.batterij_ok), color = Teal, fontSize = 13.sp)
            } else {
                Text(stringResource(R.string.batterij_te_laat), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                Text(
                    stringResource(R.string.batterij_uitleg),
                    // tekst: batterij_uitleg in strings.xml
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
                ) { Text(stringResource(R.string.batterij_openen)) }
            }
        }

        SectieTitel("Google Sheet")
        Kaart {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { vm.testVerbinding() }, shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.verbinding_testen)) }
                if (vm.sheetUrl.isNotBlank()) {
                    OutlinedButton(onClick = { openLink(context, vm.sheetUrl) }, shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.open_sheet)) }
                }
            }
        }

        SectieTitel(stringResource(R.string.sectie_app))
        if (HuidigeSite.pakket in listOf("basic", "pro", "unlimited")) Kaart(Modifier.clickable { toonPlan = true }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.pakket), fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text(HuidigeSite.pakket.replaceFirstChar { it.uppercase() }, color = Teal, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
            }
        }
        Kaart(Modifier.clickable { toonOver = true }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Info, contentDescription = null, tint = Teal)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.over_de_app), fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text(stringResource(R.string.over_app_sub, Updater.naam()), color = Grijs, fontSize = 12.sp)
                }
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
            }
        }
        Spacer(Modifier.height(16.dp))
    }

    if (uitloggen) {
        AlertDialog(
            onDismissRequest = { uitloggen = false },
            title = { Text(stringResource(R.string.uitloggen_vraag)) },
            text = { Text(stringResource(R.string.uitloggen_tekst)) },
            confirmButton = { TextButton(onClick = { uitloggen = false; vm.uitloggen() }) { Text(stringResource(R.string.uitloggen), color = Rood) } },
            dismissButton = { TextButton(onClick = { uitloggen = false }) { Text(stringResource(R.string.annuleren)) } },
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
                IconButton(onClick = terug) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.terug)) }
                Text(stringResource(R.string.logboek), fontSize = 24.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                if (vm.bezig) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
                else TextButton(onClick = { wissen = true }, enabled = vm.logboek.isNotEmpty()) { Text(stringResource(R.string.wissen), color = Rood) }
            }
        }
        if (vm.logboek.isEmpty() && !vm.bezig) {
            item { Text(stringResource(R.string.logboek_leeg), color = Grijs, modifier = Modifier.padding(16.dp)) }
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
                    Vuilbak(stringResource(R.string.wis_logregel)) { vm.logboekRegelVerwijderen(l) }
                }
            }
        }
    }

    if (wissen) {
        AlertDialog(
            onDismissRequest = { wissen = false },
            title = { Text(stringResource(R.string.logboek_wissen_vraag)) },
            text = { Text(stringResource(R.string.logboek_wissen_tekst)) },
            confirmButton = { TextButton(onClick = { wissen = false; vm.logboekWissen() }) { Text(stringResource(R.string.wissen), color = Rood) } },
            dismissButton = { TextButton(onClick = { wissen = false }) { Text(stringResource(R.string.annuleren)) } },
        )
    }
}
