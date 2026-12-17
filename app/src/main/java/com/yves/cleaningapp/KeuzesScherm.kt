package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** De keuzes (vakken) die mensen zien als ze een QR van deze soort scannen. "Iets anders" staat er altijd bij. */
@Composable
fun KeuzesScherm(vm: AppViewModel, soort: QrSoort, terug: () -> Unit) {
    BackHandler(onBack = terug)
    LaunchedEffect(Unit) { vm.laadKeuzes() }
    val lijst: SnapshotStateList<String> = remember { mutableStateListOf() }
    var geladen by remember { mutableStateOf(false) }
    LaunchedEffect(vm.keuzes) {
        val k = vm.keuzes[soort.code]
        if (k != null && !geladen) {
            lijst.clear(); lijst.addAll(k.filter { it != "Iets anders" }); geladen = true
        }
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = terug) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.terug)) }
            Text(stringResource(R.string.keuzes_scannen), fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        Surface(shape = RoundedCornerShape(999.dp), color = soort.kleur) {
            Text(stringResource(soort.labelRes), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
        }
        Text(
            stringResource(R.string.keuzes_uitleg, stringResource(soort.labelRes)) +
                if (Taal.actief() != Taal.NL) "\n" + stringResource(R.string.keuzes_data_nl) else "",
                // tekst: keuzes_uitleg in strings.xml
            color = Grijs, fontSize = 13.sp,
        )

        if (!geladen) {
            Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else {
            KeuzeLijst(lijst, soort.kleur)
            Button(
                onClick = { vm.keuzesOpslaan(soort, lijst.map { it.trim() }.filter { it.isNotBlank() }, terug) },
                enabled = !vm.bezig && lijst.any { it.isNotBlank() },
                modifier = Modifier.fillMaxWidth().height(52.dp), shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = soort.kleur),
            ) { Text(stringResource(R.string.opslaan)) }
        }
    }
}

/** Bewerkbare lijst met keuzes (wijzigen, verplaatsen, verwijderen, toevoegen). "Iets anders" staat er altijd bij. */
@Composable
fun KeuzeLijst(lijst: SnapshotStateList<String>, kleur: Color) {
    var nieuw by remember { mutableStateOf("") }
    Kaart {
        lijst.forEachIndexed { i, k ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    k, { lijst[i] = it.take(40) }, singleLine = true, modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp),
                )
                IconButton(onClick = { val x = lijst.removeAt(i); lijst.add(i - 1, x) }, enabled = i > 0) {
                    Icon(Icons.Filled.KeyboardArrowUp, contentDescription = stringResource(R.string.hoger))
                }
                IconButton(onClick = { val x = lijst.removeAt(i); lijst.add(i + 1, x) }, enabled = i < lijst.lastIndex) {
                    Icon(Icons.Filled.KeyboardArrowDown, contentDescription = stringResource(R.string.lager))
                }
                IconButton(onClick = { lijst.removeAt(i) }) {
                    Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.verwijderen), tint = Rood)
                }
            }
        }
        Text(stringResource(R.string.iets_anders_altijd), color = Grijs, fontSize = 14.sp, modifier = Modifier.padding(start = 4.dp, top = 4.dp))
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            nieuw, { nieuw = it.take(40) }, label = { Text(stringResource(R.string.nieuwe_keuze)) },
            singleLine = true, modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp),
        )
        Button(
            onClick = { if (nieuw.isNotBlank()) { lijst.add(nieuw.trim()); nieuw = "" } },
            enabled = nieuw.isNotBlank() && lijst.size < 9, shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = kleur),
        ) { Text(stringResource(R.string.toevoegen)) }
    }
}
