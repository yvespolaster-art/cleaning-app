package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material3.*
import androidx.compose.material3.TabRowDefaults.tabIndicatorOffset
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun LocatiesScreen(vm: AppViewModel) {
    LaunchedEffect(Unit) { vm.laadLocaties() }

    var nieuw by remember { mutableStateOf(false) }
    var bewerk by remember { mutableStateOf<Locatie?>(null) }
    var gekozenId by remember { mutableStateOf<String?>(null) }
    var verwijder by remember { mutableStateOf<Locatie?>(null) }
    var soortNr by rememberSaveable { mutableIntStateOf(0) }
    val soort = QrSoort.entries[soortNr]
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
            onOpslaan = { g, v, r, p, n, keuzes, pdf ->
                vm.locatieOpslaan(bestaand?.id, g, v, r, p, n, bestaand?.soort ?: soort, keuzes, pdf) { nieuw = false; bewerk = null }
            },
        )
        return
    }

    val gesorteerd = vm.locaties.filter { it.soort == soort }
        .sortedWith(compareBy({ it.gebouw }, { it.verdieping }, { it.naam }))
    val gekozen = gesorteerd.find { it.id == gekozenId } ?: gesorteerd.firstOrNull()
    val groepen = gesorteerd.groupBy { l ->
        listOf(l.gebouw, l.verdieping).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { "Overige" }
    }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { Kop("QR-codes", vm.bezig, vm::laadLocaties) }
        item {
            Text(
                "Vink QR-codes aan om ze samen als PDF te maken: 2 per A4-blad (formaat A6), met snijlijnen.",
                fontSize = 12.sp, color = Grijs,
            )
        }

        item {
            ScrollableTabRow(
                selectedTabIndex = soortNr, edgePadding = 0.dp, containerColor = Color.Transparent,
                indicator = { pos ->
                    TabRowDefaults.SecondaryIndicator(Modifier.tabIndicatorOffset(pos[soortNr]), color = soort.kleur, height = 3.dp)
                },
                divider = {},
            ) {
                QrSoort.entries.forEachIndexed { i, s ->
                    val aantal = vm.locaties.count { it.soort == s }
                    Tab(
                        selected = i == soortNr,
                        onClick = { soortNr = i; gekozenId = null; aangevinkt.clear() },
                        text = {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(10.dp).background(s.kleur, CircleShape))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    "${s.label} ($aantal)", fontSize = 14.sp,
                                    fontWeight = if (i == soortNr) FontWeight.SemiBold else FontWeight.Normal,
                                    color = if (i == soortNr) s.kleur else Grijs,
                                )
                            }
                        },
                    )
                }
            }
        }

        if (gekozen != null) {
            item(key = "gekozen_${gekozen.id}") {
                val link = vm.scanLink(gekozen.id)
                val beeld = remember(link) { QrPdf.qr(link, 480, kleur = gekozen.soort.kleurInt).asImageBitmap() }
                Kaart(Modifier.border(2.dp, gekozen.soort.kleur, RoundedCornerShape(16.dp))) {
                    Text(gekozen.soort.stickerTitel, color = gekozen.soort.kleur, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Image(
                            beeld, contentDescription = "QR-code voor ${gekozen.naam}",
                            modifier = Modifier.size(110.dp), filterQuality = FilterQuality.None,
                        )
                        Spacer(Modifier.width(14.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(gekozen.naam, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Button(
                                onClick = { vm.qrPdf(listOf(gekozen), groot = true) },
                                colors = ButtonDefaults.buttonColors(containerColor = gekozen.soort.kleur),
                                shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth(),
                                contentPadding = PaddingValues(horizontal = 8.dp),
                            ) {
                                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Download PDF")
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(
                                    onClick = { bewerk = gekozen }, shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 4.dp),
                                ) { Text("Wijzigen", fontSize = 13.sp) }
                                OutlinedButton(
                                    onClick = { verwijder = gekozen }, shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 4.dp),
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Rood),
                                ) { Text("Verwijderen", fontSize = 13.sp) }
                            }
                        }
                    }
                }
            }
        }

        if (vm.locaties.isEmpty() && !vm.bezig) {
            item {
                Text(
                    if (soort == QrSoort.Registratie)
                        "Nog geen Registratie-QR's. Maak er één per sanitair blok: de kuisploeg scant hem na het kuisen en vinkt aan wat ze gedaan hebben."
                    else "Nog geen QR-codes bij ${soort.label}. Tik op '+ QR toevoegen' om te beginnen.",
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
                                    colors = CheckboxDefaults.colors(checkedColor = l.soort.kleur),
                                )
                                Column(Modifier.weight(1f)) {
                                    Text(l.naam, fontSize = 15.sp)
                                    if (l.keuzes.isNotEmpty()) Text("Eigen keuzes", fontSize = 12.sp, color = l.soort.kleur, fontWeight = FontWeight.SemiBold)
                                }
                                if (isGekozen) Text("Getoond", color = Teal, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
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
                ) { Text("Keuzes bij het scannen aanpassen (${soort.label})", fontSize = 13.sp) }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
                Button(
                    onClick = { nieuw = true }, modifier = Modifier.weight(1f).height(50.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = soort.kleur),
                    shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(horizontal = 6.dp),
                ) { Text("+ QR toevoegen", fontSize = 13.sp) }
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
                        if (keuze.isEmpty()) "Alle (PDF, 2 per blad)" else "${keuze.size} aangevinkt (PDF)",
                        fontSize = 12.sp, maxLines = 1,
                    )
                }
            }
        }
    }

    verwijder?.let { l ->
        AlertDialog(
            onDismissRequest = { verwijder = null },
            title = { Text("QR-code verwijderen?") },
            text = { Text("\"${l.naam}\" wordt verwijderd. De sticker die er hangt werkt daarna niet meer. Oude meldingen blijven in het archief.") },
            confirmButton = {
                TextButton(onClick = { vm.locatieVerwijderen(l); verwijder = null; gekozenId = null }) {
                    Text("Verwijderen", color = Rood, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = { TextButton(onClick = { verwijder = null }) { Text("Annuleren") } },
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
    onOpslaan: (String, String, String, String, String, List<String>, Boolean) -> Unit,
) {
    BackHandler(onBack = onAnnuleer)
    val ruimtes = soort.ruimtes
    val plaatsen = soort.plaatsen

    var gebouw by remember { mutableStateOf(bestaand?.gebouw ?: "") }
    var verdieping by remember { mutableStateOf(bestaand?.verdieping ?: "Gelijkvloers") }
    var ruimte by remember { mutableStateOf(bestaand?.ruimte ?: ruimtes.firstOrNull() ?: "") }
    var plaats by remember { mutableStateOf(bestaand?.plaats ?: plaatsen.first()) }
    var nummer by remember { mutableStateOf(bestaand?.nummer ?: "") }
    var ruimteAnders by remember { mutableStateOf(ruimte !in ruimtes) }
    var plaatsAnders by remember { mutableStateOf(plaats !in plaatsen) }
    val naam = maakNaam(gebouw, verdieping, ruimte, plaats, nummer)
    var eigen by remember { mutableStateOf(bestaand?.keuzes?.isNotEmpty() == true) }
    val eigenLijst = remember { mutableStateListOf<String>().apply { addAll(bestaand?.keuzes ?: emptyList()) } }
    LaunchedEffect(Unit) { if (soort != QrSoort.Registratie && vm.keuzes.isEmpty()) vm.laadKeuzes() }
    val keuzesVoorOpslaan = { if (eigen && soort != QrSoort.Registratie) eigenLijst.map { it.trim() }.filter { it.isNotBlank() } else emptyList() }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onAnnuleer) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Terug") }
            Text(if (bestaand == null) "QR-code toevoegen" else "QR-code wijzigen", fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        Surface(shape = RoundedCornerShape(999.dp), color = soort.kleur) {
            Text(
                soort.stickerTitel.takeIf { soort == QrSoort.Registratie } ?: soort.label,
                color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp),
            )
        }
        OutlinedTextField(
            gebouw, { gebouw = it }, label = { Text("Gebouw / hal (niet verplicht)") }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )
        OutlinedTextField(
            verdieping, { verdieping = it }, label = { Text("Verdieping") }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )

        if (ruimtes.isNotEmpty()) Text("Ruimte", fontWeight = FontWeight.SemiBold)
        if (ruimtes.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ruimtes.forEach { r ->
                FilterChip(selected = !ruimteAnders && ruimte == r, onClick = { ruimte = r; ruimteAnders = false }, label = { Text(r) })
            }
            FilterChip(
                selected = ruimteAnders,
                onClick = { if (!ruimteAnders) { ruimteAnders = true; ruimte = "" } },
                label = { Text("Andere") },
            )
        }
        if (ruimteAnders) {
            OutlinedTextField(
                ruimte, { ruimte = it }, label = { Text(soort.ruimteLabel) }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
            )
        }

        Text("Waar hangt de QR-code?", fontWeight = FontWeight.SemiBold)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            plaatsen.forEach { p ->
                FilterChip(selected = !plaatsAnders && plaats == p, onClick = { plaats = p; plaatsAnders = false }, label = { Text(p) })
            }
            FilterChip(
                selected = plaatsAnders,
                onClick = { if (!plaatsAnders) { plaatsAnders = true; plaats = "" } },
                label = { Text("Andere") },
            )
        }
        if (plaatsAnders) {
            OutlinedTextField(
                plaats, { plaats = it }, label = { Text("Waar precies?") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
            )
        }

        OutlinedTextField(
            nummer, { nummer = it }, label = { Text("Nummer of extra info (niet verplicht)") }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )

        Kaart {
            Text("Zo komt het op de sticker", fontSize = 12.sp, color = Grijs)
            Text(naam.ifBlank { "…" }, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Text(soort.stickerTitel, fontSize = 12.sp, color = soort.kleur, fontWeight = FontWeight.SemiBold)
            Text(soort.stickerTekst, fontSize = 12.sp, color = Grijs)
        }

        if (soort != QrSoort.Registratie) {
            Text("Keuzes bij het scannen", fontWeight = FontWeight.SemiBold)
            Kaart {
                Row(Modifier.fillMaxWidth().clickable { eigen = false }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = !eigen, onClick = { eigen = false })
                    Column {
                        Text("Zoals de afdeling (alle ${soort.label} tegelijk)", fontSize = 14.sp)
                        val afd = vm.keuzes[soort.code]?.filter { it != "Iets anders" }
                        if (afd != null) Text(afd.joinToString(" · "), color = Grijs, fontSize = 12.sp)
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
                    Text("Eigen keuzes voor deze QR (apart)", fontSize = 14.sp)
                }
            }
            if (eigen) KeuzeLijst(eigenLijst, soort.kleur)
        }

        val ok = ruimte.isNotBlank() && !bezig && (!eigen || eigenLijst.any { it.isNotBlank() } || soort == QrSoort.Registratie)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(
                onClick = { onOpslaan(gebouw.trim(), verdieping.trim(), ruimte.trim(), plaats.trim(), nummer.trim(), keuzesVoorOpslaan(), false) },
                enabled = ok, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp),
            ) { Text("Opslaan") }
            Button(
                onClick = { onOpslaan(gebouw.trim(), verdieping.trim(), ruimte.trim(), plaats.trim(), nummer.trim(), keuzesVoorOpslaan(), true) },
                colors = ButtonDefaults.buttonColors(containerColor = soort.kleur),
                enabled = ok, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp),
            ) { Text("Opslaan & PDF") }
        }
    }
}
