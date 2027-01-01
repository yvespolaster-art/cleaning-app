package com.yves.cleaningapp

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.repeatOnLifecycle

@Composable
fun MeldingenScreen(vm: AppViewModel, naarArchief: (() -> Unit)? = null) {
    val context = LocalContext.current
    // Zolang dit scherm zichtbaar is: bij het openen en daarna elke minuut stil bijwerken (geen knop nodig).
    val levenscyclus = androidx.compose.ui.platform.LocalLifecycleOwner.current
    LaunchedEffect(levenscyclus) {
        levenscyclus.lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED) {
            vm.naarVoorgrond()
            while (true) {
                kotlinx.coroutines.delay(60_000)
                vm.verversStil()
            }
        }
    }

    val blij = vm.vandaag.count { it.isPositief }
    val problemen = vm.vandaag.count { !it.isPositief }
    val complimenten = vm.vandaag.filter { it.isPositief && it.opmerking.isNotBlank() }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "${groet()}${if (vm.voornaam.isNotBlank()) ", ${vm.voornaam}" else ""} 👋",
                        fontSize = 15.sp, color = Teal, fontWeight = FontWeight.SemiBold,
                    )
                    Text(stringResource(R.string.tab_meldingen), fontSize = 28.sp, fontWeight = FontWeight.Bold)
                    if (HuidigeSite.naam.isNotBlank()) {
                        Text("📍 " + HuidigeSite.naam, fontSize = 14.sp, color = Grijs, fontWeight = FontWeight.Medium)
                    }
                }
                if (vm.bezig) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                else IconButton(onClick = { vm.laadMeldingen() }) {
                    Icon(androidx.compose.material.icons.Icons.Filled.Refresh, contentDescription = stringResource(R.string.vernieuwen))
                }
            }
        }

        item {
            Kaart {
                @OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
                // Bij grote letters schuift een stuk naar de volgende lijn in plaats van af te breken.
                androidx.compose.foundation.layout.FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(stringResource(R.string.vandaag), fontWeight = FontWeight.SemiBold)
                    Row(verticalAlignment = Alignment.CenterVertically) { Gezicht(true); Text(" " + pluralStringResource(R.plurals.aantal_tevreden, blij, blij), fontWeight = FontWeight.SemiBold) }
                    Row(verticalAlignment = Alignment.CenterVertically) { Gezicht(false); Text(" " + pluralStringResource(R.plurals.aantal_problemen, problemen, problemen), fontWeight = FontWeight.SemiBold) }
                }
            }
        }

        items(complimenten, key = { "c${it.id}" }) { m ->
            Kaart(kleur = Color(0xFFF0FBF5)) {
                Row(verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f)) {
                        Text("\"${m.opmerking}\"", color = Color(0xFF1B6B4A), fontWeight = FontWeight.SemiBold)
                        Text(
                            listOf(m.naam, m.locatie, tijdTekst(m.tijd)).filter { it.isNotBlank() }.joinToString(" · "),
                            fontSize = 12.sp, color = Grijs,
                        )
                    }
                    Vuilbak(stringResource(R.string.wis_compliment)) { vm.meldingVerwijderen(m) }
                }
            }
        }

        item {
            Surface(shape = RoundedCornerShape(16.dp), color = Color(0xFF17202A), modifier = Modifier.padding(top = 6.dp)) {
                Text(
                    pluralStringResource(R.plurals.open_meldingen, vm.openMeldingen.size, vm.openMeldingen.size),
                    color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                )
            }
        }

        if (vm.openMeldingen.isEmpty() && !vm.bezig) {
            item {
                Text(
                    stringResource(R.string.niets_open), color = Grijs, textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(24.dp),
                )
            }
        }

        items(vm.openMeldingen, key = { it.id }) { m ->
            OpenKaart(
                m, vm.soortVan(m), vm.kleurVan(m),
                onOpgelost = { vm.oplossen(m) }, onBel = { bel(context, m.telefoon) }, onVerwijder = { vm.meldingVerwijderen(m) },
            )
        }

        val opgelost = vm.vandaag.filter { !it.isPositief && it.status == "Opgelost" }.sortedByDescending { it.opgelostOp }
        if (opgelost.isNotEmpty()) {
            item {
                Text(
                    stringResource(R.string.vandaag_opgelost, opgelost.size), fontWeight = FontWeight.SemiBold, fontSize = 15.sp,
                    modifier = Modifier.padding(top = 10.dp),
                )
            }
            items(opgelost, key = { "o${it.id}" }) { m ->
                Kaart(kleur = Color(0xFFF0FBF5)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Check, contentDescription = null, tint = Color(0xFF22A06B), modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)) {
                            Text("${Taal.probleem(m.probleem).ifBlank { stringResource(R.string.probleem) }} · ${m.locatie}", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(
                                listOf(
                                    stringResource(R.string.door_wie, m.opgelostDoor.ifBlank { "?" }),
                                    if (m.opgelostOp > 0) stringResource(R.string.om_tijd, tijdTekst(m.opgelostOp)) else "",
                                ).filter { it.isNotBlank() }.joinToString(" "),
                                fontSize = 12.sp, color = Color(0xFF1B6B4A),
                            )
                        }
                    }
                }
            }
        }

        item {
            if (naarArchief != null) OutlinedButton(
                onClick = naarArchief, modifier = Modifier.fillMaxWidth().padding(top = 8.dp).heightIn(min = 48.dp), shape = RoundedCornerShape(12.dp),
            ) { Text(stringResource(R.string.tab_archief)) }
            else Text(
                stringResource(R.string.naar_archief),
                fontSize = 13.sp, color = Grijs, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            )
        }
    }
}

@Composable
private fun OpenKaart(
    m: Melding, soort: QrSoort?, kleurInt: Int?,
    onOpgelost: () -> Unit, onBel: () -> Unit, onVerwijder: () -> Unit,
) {
    // Kleur van de afdeling (QR-kleur): rand, lichte achtergrond en een labeltje
    val kleur = kleurInt?.let { Color(it) }
    Kaart(
        modifier = if (kleur != null) Modifier.border(2.dp, kleur, RoundedCornerShape(14.dp)) else Modifier,
        kleur = kleur?.copy(alpha = 0.07f)?.compositeOver(Color.White) ?: Color.White,
    ) {
        if (soort != null && kleur != null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(soort.icoonVoorMelding(), contentDescription = null, tint = kleur, modifier = Modifier.size(18.dp))
                Text(stringResource(soort.labelRes), color = kleur, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(Taal.probleem(m.probleem).ifBlank { stringResource(R.string.probleem) }, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.weight(1f))
            Text(geledenTekst(m.tijd), fontSize = 12.sp, color = Grijs)
            Vuilbak(stringResource(R.string.wis_melding), onVerwijder)
        }
        Text(m.locatie, fontSize = 14.sp)
        if (HuidigeSite.meerdere && m.site.isNotBlank()) Text("📍 " + m.site, fontSize = 12.sp, color = Grijs)
        if (m.opmerking.isNotBlank()) Text("\"${m.opmerking}\"", fontSize = 13.sp, color = Grijs)
        val nr = if (m.internNr.isNotBlank()) stringResource(R.string.intern_nr, m.internNr) else ""
        val wie = listOf(m.naam, nr).filter { it.isNotBlank() }
        if (wie.isNotEmpty()) Text(stringResource(R.string.gemeld_door, wie.joinToString(" · ")), fontSize = 13.sp, color = Grijs)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
            Button(
                onClick = onOpgelost, shape = RoundedCornerShape(10.dp),
                colors = if (kleur != null) ButtonDefaults.buttonColors(containerColor = kleur, contentColor = Color.White)
                else ButtonDefaults.buttonColors(),
            ) {
                Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(stringResource(R.string.opgelost))
            }
            if (m.telefoon.isNotBlank()) {
                OutlinedButton(onClick = onBel, shape = RoundedCornerShape(10.dp)) {
                    Icon(Icons.Filled.Phone, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (m.naam.isNotBlank()) stringResource(R.string.bel_naam, m.naam.substringBefore(' ')) else stringResource(R.string.bellen))
                }
            }
        }
    }
}
