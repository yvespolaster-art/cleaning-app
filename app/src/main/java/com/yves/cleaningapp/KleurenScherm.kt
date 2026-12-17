package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Aparte pagina: kleur per afdeling (alleen beheerder). Tik op een afdeling om de kleuren te tonen. */
@Composable
fun KleurenScherm(vm: AppViewModel, terug: () -> Unit) {
    BackHandler(onBack = terug)
    var open by remember { mutableStateOf<QrSoort?>(null) }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = terug) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.terug)) }
            Text(stringResource(R.string.kleur_per_afdeling), fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        Text(
            stringResource(R.string.kleuren_uitleg),
            // tekst: kleuren_uitleg in strings.xml
            color = Grijs, fontSize = 12.sp,
        )
        Kaart {
            QrSoort.entries.forEachIndexed { i, s ->
                if (i > 0) HorizontalDivider()
                val k = vm.qrKleuren.getValue(s)
                val naam = stringResource(KLEURPALET.firstOrNull { it.second == k }?.first ?: R.string.eigen_kleur)
                Row(
                    Modifier.fillMaxWidth().clickable { open = if (open == s) null else s }.padding(vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(22.dp).background(Color(k), CircleShape))
                    Spacer(Modifier.width(12.dp))
                    Text(stringResource(s.labelRes), fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Text(naam, color = Grijs, fontSize = 13.sp)
                    Icon(
                        if (open == s) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
                        contentDescription = stringResource(if (open == s) R.string.dichtklappen else R.string.kleuren_tonen), tint = Grijs,
                    )
                }
                if (open == s) {
                    Box(Modifier.padding(bottom = 12.dp)) {
                        KleurVakjes(k) { vm.qrKleurOpslaan(s, it); open = null }
                    }
                }
            }
        }
    }
}
