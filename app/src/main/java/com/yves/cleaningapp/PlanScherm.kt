package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val PLANNEN = listOf("basic", "pro", "unlimited")
private fun planNaam(p: String) = p.replaceFirstChar { it.uppercase() }

/** Functie met het laagste plan waar ze in zit (zelfde indeling als het dashboard, pakketten.js). */
private class Functie(val sleutel: String, val plan: String, @StringRes val naam: Int)

private val FUNCTIES = listOf(
    Functie("c.qr", "basic", R.string.plan_c_qr),
    Functie("c.meldingen", "basic", R.string.plan_c_meldingen),
    Functie("c.app", "basic", R.string.plan_c_app),
    Functie("c.push", "basic", R.string.plan_c_push),
    Functie("c.overzicht", "basic", R.string.plan_c_overzicht),
    Functie("c.nfc", "basic", R.string.plan_c_nfc),
    Functie("c.talen", "pro", R.string.plan_c_talen),
    Functie("c.dashboard", "pro", R.string.plan_c_dashboard),
    Functie("c.personen", "pro", R.string.plan_c_personen),
    Functie("c.voorraad", "pro", R.string.plan_c_voorraad),
    Functie("c.registraties", "pro", R.string.plan_c_registraties),
    Functie("c.logos", "unlimited", R.string.plan_c_logos),
    Functie("c.sites", "unlimited", R.string.plan_c_sites),
    Functie("c.verbruik", "unlimited", R.string.plan_c_verbruik),
    Functie("c.pdf", "unlimited", R.string.plan_c_pdf),
)

/** Wat zit er in je plan, wat komt erbij met een hoger plan, en (voor een beheerder) een upgrade aanvragen. */
@Composable
fun PlanScherm(vm: AppViewModel, terug: () -> Unit) {
    BackHandler(onBack = terug)
    val plan = HuidigeSite.pakket
    val hoger = PLANNEN.drop(PLANNEN.indexOf(plan) + 1)
    var vraag by remember { mutableStateOf(false) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = terug) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.terug)) }
                Text(stringResource(R.string.pakket) + ": " + planNaam(plan), fontSize = 24.sp, fontWeight = FontWeight.Bold)
            }
        }
        item { Lijst(stringResource(R.string.plan_van_je_site, planNaam(plan)), FUNCTIES.filter { HuidigeSite.aan(it.sleutel) }, true) }
        hoger.forEach { p ->
            val extra = FUNCTIES.filter { it.plan == p && !HuidigeSite.aan(it.sleutel) }
            if (extra.isNotEmpty()) item { Lijst(stringResource(R.string.plan_erbij_met, planNaam(p)), extra, false) }
        }
        if (hoger.isNotEmpty() && HuidigeSite.magUpgrade) item {
            if (HuidigeSite.upgrade.isNotBlank()) Text(stringResource(R.string.plan_aangevraagd, planNaam(HuidigeSite.upgrade)), color = Groen, fontWeight = FontWeight.SemiBold)
            else Button(onClick = { vraag = true }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = RoundedCornerShape(12.dp)) {
                Text(stringResource(R.string.plan_upgrade_aanvragen), fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
    if (vraag) AlertDialog(
        onDismissRequest = { vraag = false },
        title = { Text(stringResource(R.string.plan_upgrade_aanvragen)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.plan_enkel_aanvraag))
                hoger.forEach { p ->
                    Button(onClick = { vraag = false; vm.vraagUpgrade(p) }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
                        Text(stringResource(R.string.plan_x_aanvragen, planNaam(p)))
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { vraag = false }) { Text(stringResource(R.string.annuleren)) } },
    )
}

@Composable
private fun Lijst(titel: String, functies: List<Functie>, erin: Boolean) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SectieTitel(titel)
        Kaart {
            functies.forEach { f ->
                Row(Modifier.padding(vertical = 3.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(if (erin) "✓" else "+", color = if (erin) Groen else Grijs, fontWeight = FontWeight.Bold)
                    Text(stringResource(f.naam), Modifier.weight(1f), color = if (erin) MaterialTheme.colorScheme.onSurface else Grijs)
                }
            }
        }
    }
}
