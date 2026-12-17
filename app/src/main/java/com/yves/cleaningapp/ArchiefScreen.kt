package com.yves.cleaningapp

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.SentimentDissatisfied
import androidx.compose.material.icons.filled.SentimentSatisfied
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ArchiefScreen(vm: AppViewModel) {
    var zoek by rememberSaveable { mutableStateOf("") }
    var periode by rememberSaveable { mutableIntStateOf(0) }
    var soort by rememberSaveable { mutableIntStateOf(0) }
    var tijdspanne by rememberSaveable { mutableStateOf(false) }

    val sinds = when (periode) {
        0 -> startVanMaand(0)
        1 -> startVanMaand(1)
        else -> 0L
    }
    val tot = if (periode == 1) startVanMaand(0) else Long.MAX_VALUE
    LaunchedEffect(periode) { vm.laadArchief(sinds) }
    val maandNaam = remember(periode) {
        val c = java.util.Calendar.getInstance()
        if (periode == 1) c.add(java.util.Calendar.MONTH, -1)
        java.text.SimpleDateFormat("MMMM yyyy", Taal.locale()).format(c.time)
            .replaceFirstChar { it.uppercase() }
    }

    val q = zoek.trim()
    val lijst = vm.archief.filter { m ->
        m.tijd < tot && (soort == 0 || (soort == 1) == m.isPositief) &&
            (q.isEmpty() || listOf(m.locatie, m.naam, m.internNr, m.probleem, Taal.probleem(m.probleem), m.opmerking, m.telefoon)
                .any { it.contains(q, ignoreCase = true) })
    }
    val blij = lijst.count { it.isPositief }
    val opgelost = lijst.filter { it.status == "Opgelost" && it.opgelostOp > it.tijd }
    val gemiddeld = if (opgelost.isEmpty()) null else opgelost.map { it.opgelostOp - it.tijd }.average().toLong() / 60_000

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item { Kop(stringResource(R.string.tab_archief), vm.bezig) { vm.laadArchief(sinds) } }
        item {
            OutlinedTextField(
                zoek, { zoek = it }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                placeholder = { Text(stringResource(R.string.zoek_archief)) },
                leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                shape = RoundedCornerShape(12.dp),
            )
        }
        item {
            // Alles op één rij die de volle breedte vult (afgestemd op ±412dp breed, zoals de S25 Ultra):
            // korte namen voor de periode, icoontjes voor de rest. De knoppen verdelen de breedte onderling.
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                listOf(R.string.periode_deze, R.string.periode_vorige, R.string.periode_alles).map { stringResource(it) }.forEachIndexed { i, t ->
                    KleinChip(periode == i, { periode = i }, Modifier.weight(1.4f)) {
                        Text(t, style = MaterialTheme.typography.labelLarge, maxLines = 1, softWrap = false)
                    }
                }
                Spacer(Modifier.width(4.dp))
                // Toont de tabel Oplostijd voor de gekozen periode
                KleinChip(tijdspanne, { tijdspanne = !tijdspanne }, Modifier.weight(1f)) {
                    Icon(Icons.Filled.Timer, contentDescription = stringResource(R.string.tijdspanne), modifier = Modifier.size(20.dp))
                }
                // Tik = alleen die soort tonen, nog eens tikken = terug alle meldingen
                KleinChip(soort == 1, { soort = if (soort == 1) 0 else 1 }, Modifier.weight(1f)) {
                    Icon(Icons.Filled.SentimentSatisfied, contentDescription = stringResource(R.string.gezicht_tevreden), modifier = Modifier.size(20.dp))
                }
                KleinChip(soort == 2, { soort = if (soort == 2) 0 else 2 }, Modifier.weight(1f)) {
                    Icon(Icons.Filled.SentimentDissatisfied, contentDescription = stringResource(R.string.problemen), modifier = Modifier.size(20.dp))
                }
            }
        }
        item {
            Kaart {
                Text(if (periode == 2) stringResource(R.string.alle_meldingen) else maandNaam, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Gezicht(true)
                    Text(" " + pluralStringResource(R.plurals.aantal_tevreden, blij, blij), fontWeight = FontWeight.SemiBold)
                    Spacer(Modifier.width(14.dp))
                    Gezicht(false)
                    Text(" " + pluralStringResource(R.plurals.aantal_problemen, lijst.size - blij, lijst.size - blij), fontWeight = FontWeight.SemiBold)
                }
                gemiddeld?.let { Text(stringResource(R.string.gemiddeld_opgelost, duurTekst(it)), fontSize = 13.sp, color = Grijs) }
                if (periode == 0) {
                    Text(
                        stringResource(R.string.archief_uitleg),
                            // tekst: archief_uitleg in strings.xml
                        fontSize = 12.sp, color = Grijs,
                    )
                }
            }
        }
        if (tijdspanne) {
            item {
                if (opgelost.isNotEmpty()) OplostijdTabel(opgelost)
                else Kaart { Text(stringResource(R.string.geen_opgelost_periode), fontSize = 13.sp, color = Grijs) }
            }
        }
        item {
            OutlinedButton(onClick = { vm.exportArchief(lijst) }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.export_pdf))
            }
        }
        if (lijst.isEmpty() && !vm.bezig) {
            item { Text(stringResource(R.string.geen_meldingen_gevonden), color = Grijs, modifier = Modifier.padding(16.dp)) }
        }
        var vorigeDag = ""
        lijst.forEach { m ->
            val dag = datumTekst(m.tijd)
            if (dag != vorigeDag) {
                vorigeDag = dag
                item(key = "d_${m.id}") { SectieTitel(dag) }
            }
            item(key = m.id) { ArchiefRij(m) { vm.meldingVerwijderen(m) } }
        }
    }
}

@Composable
private fun ArchiefRij(m: Melding, onVerwijder: () -> Unit) {
    Kaart {
        Row(verticalAlignment = Alignment.Top) {
            Gezicht(m.isPositief, 24.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(if (m.isPositief) stringResource(R.string.alles_in_orde) else Taal.probleem(m.probleem), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                Text(if (HuidigeSite.meerdere && m.site.isNotBlank()) "${m.locatie} · ${m.site}" else m.locatie, fontSize = 13.sp)
                val wie = listOf(m.naam, if (m.internNr.isNotBlank()) stringResource(R.string.intern_nr, m.internNr) else "", m.telefoon)
                    .filter { it.isNotBlank() }.joinToString(" · ")
                val regel = listOf(tijdTekst(m.tijd), wie.ifBlank { stringResource(R.string.anoniem) }).joinToString(" · ")
                Text(regel, fontSize = 12.sp, color = Grijs)
                if (m.opmerking.isNotBlank()) Text("\"${m.opmerking}\"", fontSize = 13.sp, color = Grijs)
                if (m.status == "Opgelost") {
                    val duur = ((m.opgelostOp - m.tijd) / 60_000).coerceAtLeast(0)
                    Text(stringResource(R.string.stond_open, duurTekst(duur), m.opgelostDoor), fontSize = 12.sp, color = Teal)
                } else if (m.isOpen) {
                    val duur = ((System.currentTimeMillis() - m.tijd) / 60_000).coerceAtLeast(0)
                    Text(stringResource(R.string.staat_open, duurTekst(duur)), fontSize = 12.sp, color = Oranje)
                }
            }
            Vuilbak(stringResource(R.string.wis_melding), onVerwijder)
        }
    }
}

/** Minuten als leesbare duur: 45 min, 1 u 20 min, 3 u, 2 d 5 u. */
private fun duurTekst(minuten: Long): String = when {
    minuten < 60 -> Taal.s(R.string.duur_min, minuten.toInt())
    minuten >= 1440 -> if (minuten % 1440 < 60) Taal.s(R.string.duur_d, (minuten / 1440).toInt())
    else Taal.s(R.string.duur_d_u, (minuten / 1440).toInt(), (minuten % 1440 / 60).toInt())
    minuten % 60 == 0L -> Taal.s(R.string.duur_u, (minuten / 60).toInt())
    else -> Taal.s(R.string.duur_u_min, (minuten / 60).toInt(), (minuten % 60).toInt())
}

/** Tijdspannes voor de tabel: titel en bovengrens in minuten (de laatste heeft geen grens). */
private val TIJDSPANNES = listOf<Pair<Int, Long>>(
    R.string.spanne_15 to 15L,
    R.string.spanne_30 to 30L,
    R.string.spanne_60 to 60L,
    R.string.spanne_120 to 120L,
    R.string.spanne_meer to Long.MAX_VALUE,
)

/** Tabel: hoeveel problemen binnen welke tijdspanne opgelost werden, en hoe lang dat gemiddeld duurde. */
@Composable
private fun OplostijdTabel(opgelost: List<Melding>) {
    val minuten = opgelost.map { (it.opgelostOp - it.tijd) / 60_000 }
    Kaart {
        Text(stringResource(R.string.oplostijd), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        Row {
            Text(stringResource(R.string.tijdspanne), Modifier.weight(1f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Grijs)
            Text(stringResource(R.string.aantal), Modifier.width(56.dp), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Grijs, textAlign = TextAlign.End)
            Text(stringResource(R.string.gemiddeld), Modifier.width(92.dp), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Grijs, textAlign = TextAlign.End)
        }
        HorizontalDivider()
        var ondergrens = 0L
        TIJDSPANNES.forEach { (titel, bovengrens) ->
            val van = ondergrens
            val groep = minuten.filter { it >= van && it < bovengrens }
            ondergrens = bovengrens
            Row {
                Text(stringResource(titel), Modifier.weight(1f), fontSize = 14.sp)
                Text("${groep.size}", Modifier.width(56.dp), fontSize = 14.sp, textAlign = TextAlign.End)
                Text(
                    if (groep.isEmpty()) "–" else duurTekst(groep.average().toLong()),
                    Modifier.width(92.dp), fontSize = 14.sp, textAlign = TextAlign.End,
                )
            }
        }
        HorizontalDivider()
        Row {
            Text(stringResource(R.string.totaal), Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            Text("${minuten.size}", Modifier.width(56.dp), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.End)
            Text(
                duurTekst(minuten.average().toLong()),
                Modifier.width(92.dp), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.End,
            )
        }
    }
}

/** Filterknop zonder vaste zijmarge: krijgt zijn breedte van de rij, zodat de balk mooi gevuld is. */
@Composable
private fun KleinChip(gekozen: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, inhoud: @Composable () -> Unit) {
    Surface(
        selected = gekozen,
        onClick = onClick,
        modifier = modifier,
        shape = RoundedCornerShape(8.dp),
        color = if (gekozen) MaterialTheme.colorScheme.secondaryContainer else androidx.compose.ui.graphics.Color.Transparent,
        contentColor = if (gekozen) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant,
        border = if (gekozen) null else androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Box(Modifier.fillMaxWidth().height(36.dp).padding(horizontal = 4.dp), contentAlignment = Alignment.Center) { inhoud() }
    }
}
