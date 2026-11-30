package com.yves.cleaningapp

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun MeldingenScreen(vm: AppViewModel) {
    val context = LocalContext.current
    LaunchedEffect(Unit) { vm.laadMeldingen() }

    val blij = vm.vandaag.count { it.isPositief }
    val problemen = vm.vandaag.count { !it.isPositief }
    val complimenten = vm.vandaag.filter { it.isPositief && it.opmerking.isNotBlank() }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { Kop("Meldingen", vm.bezig, vm::laadMeldingen) }

        item {
            Kaart {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Vandaag", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Gezicht(true)
                    Text(" $blij tevreden", fontWeight = FontWeight.SemiBold)
                    Spacer(Modifier.width(14.dp))
                    Gezicht(false)
                    Text(" $problemen problemen", fontWeight = FontWeight.SemiBold)
                }
            }
        }

        items(complimenten, key = { "c${it.id}" }) { m ->
            Kaart(kleur = Color(0xFFF0FBF5)) {
                Text("\"${m.opmerking}\"", color = Color(0xFF1B6B4A), fontWeight = FontWeight.SemiBold)
                Text(
                    listOf(m.naam, m.locatie, tijdTekst(m.tijd)).filter { it.isNotBlank() }.joinToString(" · "),
                    fontSize = 12.sp, color = Grijs,
                )
            }
        }

        item {
            Text(
                "${vm.openMeldingen.size} open meldingen",
                fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.padding(top = 6.dp),
            )
        }

        if (vm.openMeldingen.isEmpty() && !vm.bezig) {
            item {
                Text(
                    "Niets open. Alles is in orde!", color = Grijs, textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(24.dp),
                )
            }
        }

        items(vm.openMeldingen, key = { it.id }) { m ->
            OpenKaart(m, onOpgelost = { vm.oplossen(m) }, onBel = { bel(context, m.telefoon) })
        }

        item {
            Text(
                "Opgeloste meldingen gaan meteen naar het Archief.",
                fontSize = 13.sp, color = Grijs, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            )
        }
    }
}

@Composable
private fun OpenKaart(m: Melding, onOpgelost: () -> Unit, onBel: () -> Unit) {
    Kaart {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Gezicht(false, 20.dp)
            Spacer(Modifier.width(8.dp))
            Text(m.probleem.ifBlank { "Probleem" }, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.weight(1f))
            Text(geledenTekst(m.tijd), fontSize = 12.sp, color = Grijs)
        }
        Text(m.locatie, fontSize = 14.sp)
        if (m.opmerking.isNotBlank()) Text("\"${m.opmerking}\"", fontSize = 13.sp, color = Grijs)
        val wie = listOf(m.naam, if (m.internNr.isNotBlank()) "nr ${m.internNr}" else "").filter { it.isNotBlank() }
        if (wie.isNotEmpty()) Text("Gemeld door " + wie.joinToString(" · "), fontSize = 13.sp, color = Grijs)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
            Button(onClick = onOpgelost, shape = RoundedCornerShape(10.dp)) {
                Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Opgelost")
            }
            if (m.telefoon.isNotBlank()) {
                OutlinedButton(onClick = onBel, shape = RoundedCornerShape(10.dp)) {
                    Icon(Icons.Filled.Phone, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (m.naam.isNotBlank()) "Bel ${m.naam.substringBefore(' ')}" else "Bellen")
                }
            }
        }
    }
}
