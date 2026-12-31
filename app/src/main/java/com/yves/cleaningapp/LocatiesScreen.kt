package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.AssignmentTurnedIn
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Computer
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Nfc
import androidx.compose.material.icons.filled.Shower
import androidx.compose.material.icons.filled.Wc
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val qrAfdelingen = listOf(
    QrSoort.Registratie to Icons.Filled.AssignmentTurnedIn,
    QrSoort.Sanitair to Icons.Filled.Wc,
    QrSoort.Bureau to Icons.Filled.Computer,
    QrSoort.Vergaderzaal to Icons.Filled.Groups,
    QrSoort.Douche to Icons.Filled.Shower,
)

/** Pictogram van de afdeling (zelfde als in de balk bovenaan het QR-scherm). */
fun QrSoort.icoonVoorMelding() = qrAfdelingen.first { it.first == this }.second

@Composable
fun LocatiesScreen(vm: AppViewModel) {
    LaunchedEffect(Unit) { vm.laadLocaties() }

    var nieuw by remember { mutableStateOf(false) }
    var bewerk by remember { mutableStateOf<Locatie?>(null) }
    var gekozenId by remember { mutableStateOf<String?>(null) }
    var nfc by remember { mutableStateOf<Pair<String, String>?>(null) }   // (titel, link)
    var verwijder by remember { mutableStateOf<Locatie?>(null) }
    var soort by rememberSaveable { mutableStateOf(QrSoort.Registratie) }
    // Alleen de soorten die voor dit bedrijf aan staan (dashboard › Bedrijven)
    val afdelingen = qrAfdelingen.filter { it.first.zichtbaar() }.ifEmpty { qrAfdelingen }
    LaunchedEffect(afdelingen) { if (afdelingen.none { it.first == soort }) soort = afdelingen.first().first }
    val kleurInt = vm.qrKleuren.getValue(soort)
    val kleur = Color(kleurInt)
    var keuzesVoor by remember { mutableStateOf<QrSoort?>(null) }
    val aangevinkt = remember { mutableStateListOf<String>() }
    keuzesVoor?.let { s ->
        KeuzesScherm(vm, s) { keuzesVoor = null }
        return
    }

    if (nieuw || bewerk != null) {
        val bestaand = bewerk
        LocatieFormulier(
            bestaand = bestaand,
            soort = bestaand?.soort ?: soort,
            bezig = vm.bezig,
            onAnnuleer = { nieuw = false; bewerk = null },
            vm = vm,
            onOpslaan = { g, v, r, p, n, keuzes, kl, metReg, pdf, nm ->
                vm.locatieOpslaan(bestaand?.id, g, v, r, p, n, bestaand?.soort ?: soort, keuzes, pdf, { nieuw = false; bewerk = null }, kl, metReg, nm)
            },
        )
        return
    }

    val gesorteerd = vm.locaties.filter { it.soort == soort }
        .sortedWith(compareBy({ it.gebouw }, { it.verdieping }, { it.naam }))
    val gekozen = gesorteerd.find { it.id == gekozenId } ?: gesorteerd.firstOrNull()
    val overige = stringResource(R.string.overige)
    val kuisploegTitel = stringResource(R.string.kuisploeg_nfc_titel)
    val groepen = gesorteerd.groupBy { l ->
        listOf(l.gebouw, l.verdieping).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { overige }
    }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { Kop(stringResource(R.string.qr_codes), vm.bezig, vm::vernieuwLocaties) }
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    modifier = Modifier.selectableGroup(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    afdelingen.forEach { (afdeling, pictogram) ->
                        val geselecteerd = soort == afdeling
                        val afdelingNaam = stringResource(afdeling.labelRes)
                        Surface(
                            modifier = Modifier.size(48.dp),
                            shape = RoundedCornerShape(8.dp),
                            color = if (geselecteerd) kleur else Color.White,
                            contentColor = if (geselecteerd) Color.White else Grijs,
                            border = if (geselecteerd) null else BorderStroke(1.dp, Color(0xFFD5D9DE)),
                        ) {
                            Box(
                                Modifier.fillMaxSize()
                                    .semantics { contentDescription = afdelingNaam }
                                    .selectable(
                                        selected = geselecteerd,
                                        role = Role.Tab,
                                        onClick = {
                                            if (soort != afdeling) {
                                                soort = afdeling
                                                gekozenId = null
                                                aangevinkt.clear()
                                            }
                                        },
                                    ),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(pictogram, contentDescription = null)
                            }
                        }
                    }
                }
            }
        }
        item {
            Text(
                stringResource(R.string.qr_pdf_uitleg),
                fontSize = 12.sp, color = Grijs,
            )
        }

        if (gekozen != null) {
            item(key = "gekozen_${gekozen.id}") {
                val link = vm.scanLink(gekozen.id)
                val beeld = remember(link) { QrPdf.qr(link, 480).asImageBitmap() }   // QR altijd zwart (om af te drukken)
                Kaart(Modifier.border(2.dp, kleur, RoundedCornerShape(16.dp))) {
                    Text(gekozen.soort.stickerTitel, color = kleur, fontWeight = FontWeight.Bold, fontSize = 13.sp)   // zoals op de sticker (Nederlands)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Image(
                            beeld, contentDescription = stringResource(R.string.qr_cd, gekozen.naam),
                            modifier = Modifier.size(110.dp), filterQuality = FilterQuality.None,
                        )
                        Spacer(Modifier.width(14.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(gekozen.naam, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Button(
                                onClick = { vm.qrPdf(listOf(gekozen), groot = true) },
                                colors = ButtonDefaults.buttonColors(containerColor = kleur, contentColor = Color.White),
                                shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth(),
                                contentPadding = PaddingValues(horizontal = 8.dp),
                            ) {
                                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(stringResource(R.string.download_pdf))
                            }
                            if (HuidigeSite.aan("c.nfc")) OutlinedButton(
                                onClick = { nfc = gekozen.naam to link },
                                shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth(),
                                contentPadding = PaddingValues(horizontal = 8.dp),
                            ) {
                                Icon(Icons.Filled.Nfc, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(stringResource(R.string.nfc_zetten), fontSize = 13.sp)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(
                                    onClick = { bewerk = gekozen }, shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 4.dp),
                                ) { Text(stringResource(R.string.wijzigen), fontSize = 13.sp) }
                                OutlinedButton(
                                    onClick = { verwijder = gekozen }, shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 4.dp),
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Rood),
                                ) { Text(stringResource(R.string.verwijderen), fontSize = 13.sp) }
                            }
                        }
                    }
                }
            }
        }

        if (gesorteerd.isEmpty() && !vm.bezig) {
            item {
                Text(
                    if (soort == QrSoort.Registratie)
                        stringResource(R.string.geen_reg_qr)
                    else stringResource(R.string.geen_qr_soort, stringResource(soort.labelRes)),
                    color = Grijs, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(24.dp),
                )
            }
        }

        groepen.forEach { (groep, lijst) ->
            item(key = "g_$groep") { SectieTitel(groep) }
            item(key = "lijst_$groep") {
                Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp), color = Color.White, shadowElevation = 1.dp) {
                    Column {
                        lijst.forEachIndexed { i, l ->
                            val isGekozen = l.id == gekozen?.id
                            Row(
                                Modifier.fillMaxWidth().clickable { gekozenId = l.id }
                                    .padding(start = 4.dp, end = 16.dp, top = 4.dp, bottom = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Checkbox(
                                    checked = l.id in aangevinkt,
                                    onCheckedChange = { if (it) aangevinkt.add(l.id) else aangevinkt.remove(l.id) },
                                    colors = CheckboxDefaults.colors(checkedColor = kleur),
                                )
                                Column(Modifier.weight(1f)) {
                                    Text(l.naam, fontSize = 15.sp)
                                    if (l.keuzes.isNotEmpty()) Text(stringResource(R.string.eigen_keuzes), fontSize = 12.sp, color = kleur, fontWeight = FontWeight.SemiBold)
                                }
                                if (isGekozen) Text(stringResource(R.string.getoond), color = Teal, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                else Text("QR ›", color = Grijs, fontSize = 13.sp)
                            }
                            if (i < lijst.lastIndex) HorizontalDivider(color = Color(0xFFEEF0F2))
                        }
                    }
                }
            }
        }

        if (soort != QrSoort.Registratie) {
            item {
                OutlinedButton(
                    onClick = { keuzesVoor = soort }, modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(12.dp),
                ) { Text(stringResource(R.string.keuzes_aanpassen), fontSize = 13.sp) }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
                Button(
                    onClick = { nieuw = true }, modifier = Modifier.weight(1f).height(50.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = kleur, contentColor = Color.White),
                    shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(horizontal = 6.dp),
                ) { Text(stringResource(R.string.qr_toevoegen_knop), fontSize = 13.sp) }
                val keuze = gesorteerd.filter { it.id in aangevinkt }
                OutlinedButton(
                    onClick = { vm.qrPdf(keuze.ifEmpty { gesorteerd }, groot = false) },
                    enabled = gesorteerd.isNotEmpty(),
                    modifier = Modifier.weight(1f).height(50.dp), shape = RoundedCornerShape(12.dp),
                    contentPadding = PaddingValues(horizontal = 6.dp),
                ) {
                    Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(
                        if (keuze.isEmpty()) stringResource(R.string.alle_pdf) else stringResource(R.string.aangevinkt_pdf, keuze.size),
                        fontSize = 12.sp, maxLines = 1,
                    )
                }
            }
        }

        if (HuidigeSite.aan("c.overzicht")) item {
            OutlinedButton(
                onClick = { vm.overzichtPdf() }, modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text(stringResource(R.string.overzicht_qr_pdf), fontSize = 13.sp)
            }
            if (HuidigeSite.aan("c.nfc")) OutlinedButton(
                onClick = { nfc = kuisploegTitel to vm.overzichtLink() },
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp).height(48.dp), shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Filled.Nfc, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text(stringResource(R.string.kuisploeg_nfc), fontSize = 13.sp)
            }
            Text(
                stringResource(R.string.kuisploeg_uitleg),
                fontSize = 12.sp, color = Grijs, modifier = Modifier.padding(top = 4.dp),
            )
        }
    }

    nfc?.let { (titel, link) -> NfcDialoog(titel, link) { nfc = null } }

    verwijder?.let { l ->
        AlertDialog(
            onDismissRequest = { verwijder = null },
            title = { Text(stringResource(R.string.qr_verwijderen_vraag)) },
            text = { Text(stringResource(R.string.qr_verwijderen_tekst, l.naam)) },
            confirmButton = {
                TextButton(onClick = { vm.locatieVerwijderen(l); verwijder = null; gekozenId = null }) {
                    Text(stringResource(R.string.verwijderen), color = Rood, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = { TextButton(onClick = { verwijder = null }) { Text(stringResource(R.string.annuleren)) } },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun LocatieFormulier(
    bestaand: Locatie?,
    soort: QrSoort,
    bezig: Boolean,
    onAnnuleer: () -> Unit,
    vm: AppViewModel,
    onOpslaan: (String, String, String, String, String, List<String>, String, Boolean, Boolean, String) -> Unit,
) {
    BackHandler(onBack = onAnnuleer)
    val ruimtes = soort.ruimtes
    val kleur = Color(vm.qrKleuren.getValue(soort))

    var gebouw by remember { mutableStateOf(bestaand?.gebouw ?: "") }
    var verdieping by remember { mutableStateOf(bestaand?.verdieping ?: "Gelijkvloers") }
    var ruimte by remember { mutableStateOf(bestaand?.ruimte ?: ruimtes.firstOrNull() ?: "") }
    val plaats = ""   // plaats (wasbak, deur, ...) wordt niet meer gevraagd
    var nummer by remember { mutableStateOf(bestaand?.nummer ?: "") }
    var ruimteAnders by remember { mutableStateOf(ruimte !in ruimtes) }
    val autoNaam = maakNaam(gebouw, verdieping, ruimte, plaats, nummer)
    // Zelf gekozen naam (null = automatisch). Een bestaande QR met een afwijkende naam houdt die naam.
    var eigenNaam by remember {
        mutableStateOf(bestaand?.let { b -> b.naam.takeIf { it != maakNaam(b.gebouw, b.verdieping, b.ruimte, b.plaats, b.nummer) } })
    }
    val naam = eigenNaam ?: autoNaam
    // Gekoppeld: bij een nieuwe QR van een sanitair blok meteen ook een Registratie-QR voor dezelfde ruimte
    val kanKoppelen = bestaand == null && soort == QrSoort.Sanitair && QrSoort.Registratie.zichtbaar()
    var metRegistratie by remember { mutableStateOf(true) }
    val zelfde = { a: String, b: String -> a.trim().equals(b.trim(), ignoreCase = true) }
    val regBestaat = vm.locaties.any {
        it.soort == QrSoort.Registratie && zelfde(it.gebouw, gebouw) && zelfde(it.verdieping, verdieping) && zelfde(it.ruimte, ruimte)
    }
    var eigen by remember { mutableStateOf(bestaand?.keuzes?.isNotEmpty() == true) }
    var eigenKleur by remember { mutableStateOf(kleurUitHex(bestaand?.kleur ?: "")) }
    val eigenKleurHex = { eigenKleur?.let { kleurHex(it) } ?: "" }
    val eigenLijst = remember { mutableStateListOf<String>().apply { addAll(bestaand?.keuzes ?: emptyList()) } }
    LaunchedEffect(Unit) { if (soort != QrSoort.Registratie && vm.keuzes.isEmpty()) vm.laadKeuzes() }
    val keuzesVoorOpslaan = { if (eigen && soort != QrSoort.Registratie) eigenLijst.map { it.trim() }.filter { it.isNotBlank() } else emptyList() }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onAnnuleer) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.terug)) }
            Text(stringResource(if (bestaand == null) R.string.qr_toevoegen_titel else R.string.qr_wijzigen_titel), fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        Surface(shape = RoundedCornerShape(999.dp), color = kleur) {
            Text(
                soort.stickerTitel.takeIf { soort == QrSoort.Registratie } ?: stringResource(soort.labelRes),
                color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp),
            )
        }
        OutlinedTextField(
            gebouw, { gebouw = it }, label = { Text(stringResource(R.string.gebouw)) }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )
        OutlinedTextField(
            verdieping, { verdieping = it }, label = { Text(stringResource(R.string.verdieping)) }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )

        if (ruimtes.isNotEmpty()) Text(stringResource(R.string.ruimte), fontWeight = FontWeight.SemiBold)
        if (ruimtes.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ruimtes.forEach { r ->
                FilterChip(selected = !ruimteAnders && ruimte == r, onClick = { ruimte = r; ruimteAnders = false }, label = { Text(r) })
            }
            FilterChip(
                selected = ruimteAnders,
                onClick = { if (!ruimteAnders) { ruimteAnders = true; ruimte = "" } },
                label = { Text(stringResource(R.string.andere)) },
            )
        }
        if (ruimteAnders) {
            OutlinedTextField(
                ruimte, { ruimte = it }, label = { Text(stringResource(soort.ruimteLabelRes)) }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
            )
        }

        OutlinedTextField(
            nummer, { nummer = it }, label = { Text(stringResource(R.string.nummer_info)) }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )

        Kaart {
            Text(stringResource(R.string.qr_naam_uitleg), fontSize = 12.sp, color = Grijs)
            OutlinedTextField(
                naam, { eigenNaam = it.take(100) },
                singleLine = true, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
                placeholder = { Text(stringResource(R.string.qr_naam_vb)) },
                supportingText = {
                    Text(stringResource(if (eigenNaam == null) R.string.naam_auto else R.string.eigen_naam))
                },
            )
            if (eigenNaam != null) {
                TextButton(onClick = { eigenNaam = null }) { Text(stringResource(R.string.auto_naam_terug)) }
            }
            if (Taal.actief() != Taal.NL) Text(stringResource(R.string.sticker_nl), fontSize = 12.sp, color = Grijs)
            Text(soort.stickerTitel, fontSize = 12.sp, color = kleur, fontWeight = FontWeight.SemiBold)
            Text(soort.stickerTekst, fontSize = 12.sp, color = Grijs)
        }

        if (kanKoppelen) {
            val rood = Color(vm.qrKleuren.getValue(QrSoort.Registratie))
            Kaart {
                Row(
                    Modifier.fillMaxWidth().toggleable(value = metRegistratie, role = Role.Checkbox, onValueChange = { metRegistratie = it }),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = metRegistratie, onCheckedChange = null, colors = CheckboxDefaults.colors(checkedColor = rood))
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.ook_reg_qr), fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                }
                if (metRegistratie) {
                    if (regBestaat) {
                        Text(stringResource(R.string.reg_bestaat, ruimte.ifBlank { stringResource(R.string.deze_ruimte) }), color = Grijs, fontSize = 12.sp)
                    } else {
                        Text(stringResource(R.string.wordt_mee_gemaakt), color = Grijs, fontSize = 12.sp)
                        Text(maakNaam(gebouw, verdieping, ruimte, "", "").ifBlank { "…" }, fontWeight = FontWeight.SemiBold, color = rood, fontSize = 14.sp)
                    }
                }
            }
        }

        Text(stringResource(R.string.kleur_scherm), fontWeight = FontWeight.SemiBold)
        Kaart {
            Row(Modifier.fillMaxWidth().clickable { eigenKleur = null }, verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = eigenKleur == null, onClick = { eigenKleur = null })
                Box(Modifier.size(16.dp).background(Color(vm.qrKleuren.getValue(soort)), CircleShape))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.zoals_afdeling, stringResource(soort.labelRes)), fontSize = 14.sp)
            }
            Row(Modifier.fillMaxWidth().clickable { if (eigenKleur == null) eigenKleur = KLEURPALET.first().second }, verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = eigenKleur != null, onClick = { if (eigenKleur == null) eigenKleur = KLEURPALET.first().second })
                Text(stringResource(R.string.eigen_kleur_qr), fontSize = 14.sp)
            }
            if (eigenKleur != null) KleurVakjes(eigenKleur!!) { eigenKleur = it }
            Text(stringResource(R.string.kleur_uitleg), color = Grijs, fontSize = 12.sp)
        }

        if (soort != QrSoort.Registratie) {
            Text(stringResource(R.string.keuzes_scannen), fontWeight = FontWeight.SemiBold)
            Kaart {
                Row(Modifier.fillMaxWidth().clickable { eigen = false }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = !eigen, onClick = { eigen = false })
                    Column {
                        Text(stringResource(R.string.zoals_afdeling, stringResource(soort.labelRes)), fontSize = 14.sp)
                        val afd = vm.keuzes[soort.code]?.filter { it != "Iets anders" }
                        if (afd != null) Text(afd.joinToString(" · ") { Taal.probleem(it) }, color = Grijs, fontSize = 12.sp)
                    }
                }
                Row(Modifier.fillMaxWidth().clickable {
                    if (!eigen && eigenLijst.isEmpty()) eigenLijst.addAll(vm.keuzes[soort.code]?.filter { it != "Iets anders" } ?: emptyList())
                    eigen = true
                }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = eigen, onClick = {
                        if (!eigen && eigenLijst.isEmpty()) eigenLijst.addAll(vm.keuzes[soort.code]?.filter { it != "Iets anders" } ?: emptyList())
                        eigen = true
                    })
                    Text(stringResource(R.string.eigen_keuzes_qr), fontSize = 14.sp)
                }
            }
            if (eigen) KeuzeLijst(eigenLijst, kleur)
        }

        val ok = ruimte.isNotBlank() && !bezig && (!eigen || eigenLijst.any { it.isNotBlank() } || soort == QrSoort.Registratie)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(
                onClick = { onOpslaan(gebouw.trim(), verdieping.trim(), ruimte.trim(), plaats.trim(), nummer.trim(), keuzesVoorOpslaan(), eigenKleurHex(), metRegistratie && kanKoppelen, false, eigenNaam ?: "") },
                enabled = ok, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp),
            ) { Text(stringResource(R.string.opslaan)) }
            Button(
                onClick = { onOpslaan(gebouw.trim(), verdieping.trim(), ruimte.trim(), plaats.trim(), nummer.trim(), keuzesVoorOpslaan(), eigenKleurHex(), metRegistratie && kanKoppelen, true, eigenNaam ?: "") },
                colors = ButtonDefaults.buttonColors(containerColor = kleur, contentColor = Color.White),
                enabled = ok, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp),
            ) { Text(stringResource(R.string.opslaan_pdf)) }
        }
    }
}

/** 8 grote kleurvakjes met naam eronder. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun KleurVakjes(gekozen: Int, onKies: (Int) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        KLEURPALET.forEach { (naamRes, k) ->
            val naam = stringResource(naamRes)
            val aan = k == gekozen
            Column(
                Modifier.width(64.dp).selectable(selected = aan, role = Role.RadioButton, onClick = { onKies(k) }),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    Modifier.size(44.dp).background(Color(k), RoundedCornerShape(10.dp))
                        .then(if (aan) Modifier.border(3.dp, Color(0xFF17202A), RoundedCornerShape(10.dp)) else Modifier),
                    contentAlignment = Alignment.Center,
                ) { if (aan) Icon(Icons.Filled.Check, contentDescription = null, tint = Color.White) }
                Text(naam, fontSize = 11.sp, color = if (aan) Color(0xFF17202A) else Grijs, fontWeight = if (aan) FontWeight.Bold else FontWeight.Normal)
            }
        }
    }
}
