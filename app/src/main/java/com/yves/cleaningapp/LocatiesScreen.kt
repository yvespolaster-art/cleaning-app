package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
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
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
    var gekozen by remember { mutableStateOf<Locatie?>(null) }
    var verwijder by remember { mutableStateOf<Locatie?>(null) }

    if (nieuw || bewerk != null) {
        val bestaand = bewerk
        LocatieFormulier(
            bestaand = bestaand,
            bezig = vm.bezig,
            onAnnuleer = { nieuw = false; bewerk = null },
            onOpslaan = { g, v, r, p, n, pdf ->
                vm.locatieOpslaan(bestaand?.id, g, v, r, p, n, pdf) { nieuw = false; bewerk = null }
            },
        )
        return
    }

    val groepen = vm.locaties
        .sortedWith(compareBy({ it.gebouw }, { it.verdieping }, { it.naam }))
        .groupBy { l -> listOf(l.gebouw, l.verdieping).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { "Overige" } }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item { Kop("QR-codes", vm.bezig, vm::laadLocaties) }
        item {
            Button(onClick = { nieuw = true }, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(12.dp)) {
                Icon(Icons.Filled.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("QR-code toevoegen")
            }
        }
        item {
            OutlinedButton(
                onClick = { vm.qrPdf(vm.locaties, groot = false) },
                enabled = vm.locaties.isNotEmpty(),
                modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Filled.Download, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Alle QR-codes downloaden (PDF)")
            }
        }
        if (vm.locaties.isEmpty() && !vm.bezig) {
            item {
                Text(
                    "Nog geen QR-codes. Tik op 'QR-code toevoegen' om te beginnen.",
                    color = Grijs, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(24.dp),
                )
            }
        }
        groepen.forEach { (groep, lijst) ->
            item(key = "g_$groep") { SectieTitel(groep) }
            items(lijst, key = { it.id }) { l ->
                Kaart(Modifier.clickable { gekozen = l }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.QrCode2, contentDescription = null, tint = Teal)
                        Spacer(Modifier.width(12.dp))
                        Text(l.naam, modifier = Modifier.weight(1f), fontSize = 15.sp)
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Grijs)
                    }
                }
            }
        }
    }

    gekozen?.let { l ->
        val link = vm.scanLink(l.id)
        val beeld = remember(link) { QrPdf.qr(link, 480).asImageBitmap() }
        AlertDialog(
            onDismissRequest = { gekozen = null },
            title = { Text(l.naam, fontSize = 18.sp) },
            text = {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Image(beeld, contentDescription = "QR-code", modifier = Modifier.size(220.dp), filterQuality = FilterQuality.None)
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { bewerk = l; gekozen = null }) { Text("Wijzigen") }
                        OutlinedButton(
                            onClick = { verwijder = l; gekozen = null },
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = Rood),
                        ) { Text("Verwijderen") }
                    }
                }
            },
            confirmButton = {
                Button(onClick = { vm.qrPdf(listOf(l), groot = true) }) {
                    Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Download PDF")
                }
            },
            dismissButton = { TextButton(onClick = { gekozen = null }) { Text("Sluiten") } },
        )
    }

    verwijder?.let { l ->
        AlertDialog(
            onDismissRequest = { verwijder = null },
            title = { Text("QR-code verwijderen?") },
            text = { Text("\"${l.naam}\" wordt verwijderd. De sticker die er hangt werkt daarna niet meer. Oude meldingen blijven in het archief.") },
            confirmButton = {
                TextButton(onClick = { vm.locatieVerwijderen(l); verwijder = null }) {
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
    bezig: Boolean,
    onAnnuleer: () -> Unit,
    onOpslaan: (String, String, String, String, String, Boolean) -> Unit,
) {
    BackHandler(onBack = onAnnuleer)
    val ruimtes = listOf("WC dames", "WC heren")
    val plaatsen = listOf("Wasbak", "Toilet", "Ingang")

    var gebouw by remember { mutableStateOf(bestaand?.gebouw ?: "") }
    var verdieping by remember { mutableStateOf(bestaand?.verdieping ?: "Gelijkvloers") }
    var ruimte by remember { mutableStateOf(bestaand?.ruimte ?: "WC dames") }
    var plaats by remember { mutableStateOf(bestaand?.plaats ?: "Wasbak") }
    var nummer by remember { mutableStateOf(bestaand?.nummer ?: "") }
    var ruimteAnders by remember { mutableStateOf(ruimte !in ruimtes) }
    var plaatsAnders by remember { mutableStateOf(plaats !in plaatsen) }
    val naam = maakNaam(gebouw, verdieping, ruimte, plaats, nummer)

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onAnnuleer) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Terug") }
            Text(if (bestaand == null) "QR-code toevoegen" else "QR-code wijzigen", fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        OutlinedTextField(
            gebouw, { gebouw = it }, label = { Text("Gebouw / hal (niet verplicht)") }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )
        OutlinedTextField(
            verdieping, { verdieping = it }, label = { Text("Verdieping") }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )

        Text("Ruimte", fontWeight = FontWeight.SemiBold)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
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
                ruimte, { ruimte = it }, label = { Text("Welke ruimte? (bv. WC productie)") }, singleLine = true,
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
            Text("Scan mij bij een probleem of compliment", fontSize = 12.sp, color = Grijs)
        }

        val ok = ruimte.isNotBlank() && !bezig
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(
                onClick = { onOpslaan(gebouw.trim(), verdieping.trim(), ruimte.trim(), plaats.trim(), nummer.trim(), false) },
                enabled = ok, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp),
            ) { Text("Opslaan") }
            Button(
                onClick = { onOpslaan(gebouw.trim(), verdieping.trim(), ruimte.trim(), plaats.trim(), nummer.trim(), true) },
                enabled = ok, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp),
            ) { Text("Opslaan & PDF") }
        }
    }
}
