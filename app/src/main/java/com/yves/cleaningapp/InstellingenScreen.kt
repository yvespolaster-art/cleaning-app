package com.yves.cleaningapp

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun InstellingenScreen(vm: AppViewModel) {
    val context = LocalContext.current
    LaunchedEffect(Unit) { vm.laadGebruikers() }

    var meldingenAan by remember { mutableStateOf(vm.prefs.meldingenAan) }
    var link by remember { mutableStateOf(vm.prefs.url) }
    var uitloggen by remember { mutableStateOf(false) }
    var teVerwijderen by remember { mutableStateOf<Gebruiker?>(null) }

    val wachtend = vm.gebruikers.filter { it.status == "Wacht" }
    val actief = vm.gebruikers.filter { it.status == "Actief" }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Kop("Instellingen", vm.bezig, vm::laadGebruikers)

        SectieTitel("Ingelogd als")
        Kaart {
            Text(vm.prefs.naam.ifBlank { "Onbekend" }, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            if (vm.prefs.email.isNotBlank()) Text(vm.prefs.email, color = Grijs, fontSize = 13.sp)
            TextButton(onClick = { uitloggen = true }, contentPadding = PaddingValues(0.dp)) { Text("Uitloggen", color = Rood) }
        }

        SectieTitel("Toegangsaanvragen")
        if (wachtend.isEmpty()) {
            Text("Geen nieuwe aanvragen.", color = Grijs, fontSize = 14.sp)
        }
        wachtend.forEach { g ->
            Kaart {
                Text(g.naam, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                Text(listOf(g.email, "aangevraagd ${tijdTekst(g.aangevraagd)}").filter { it.isNotBlank() }.joinToString(" · "), color = Grijs, fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { vm.gebruikerZetten(g, "Actief") }, shape = RoundedCornerShape(10.dp)) { Text("Toestaan") }
                    OutlinedButton(
                        onClick = { vm.gebruikerZetten(g, "Geweigerd") }, shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Rood),
                    ) { Text("Weigeren") }
                }
            }
        }

        SectieTitel("Gebruikers met toegang (${actief.size})")
        Kaart {
            if (actief.isEmpty()) Text("Nog niemand.", color = Grijs)
            actief.forEach { g ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(g.naam + if (g.rol == "Beheerder") " (beheerder)" else "", fontSize = 15.sp)
                        if (g.laatstGezien > 0) Text("Laatst actief ${tijdTekst(g.laatstGezien)}", color = Grijs, fontSize = 12.sp)
                    }
                    TextButton(onClick = { teVerwijderen = g }) { Text("Verwijderen", color = Rood) }
                }
            }
        }

        SectieTitel("Meldingen")
        Kaart {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Melding bij een nieuw probleem", Modifier.weight(1f))
                Switch(checked = meldingenAan, onCheckedChange = { meldingenAan = it; vm.prefs.meldingenAan = it })
            }
            Text("De app kijkt ongeveer elke 15 minuten of er iets nieuw is.", color = Grijs, fontSize = 12.sp)
        }

        SectieTitel("Google Sheet")
        Kaart {
            OutlinedTextField(
                link, { link = it }, label = { Text("Web-app-link") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { vm.zetUrl(link); vm.testVerbinding() }, shape = RoundedCornerShape(10.dp)) { Text("Testen") }
                if (vm.sheetUrl.isNotBlank()) {
                    OutlinedButton(onClick = { openLink(context, vm.sheetUrl) }, shape = RoundedCornerShape(10.dp)) { Text("Open Sheet") }
                }
            }
        }

        SectieTitel("App")
        Kaart {
            Text("Cleaning app · versie 1.${Updater.huidigeVersie}", fontSize = 15.sp)
            OutlinedButton(onClick = { vm.zoekUpdate(handmatig = true) }, shape = RoundedCornerShape(10.dp)) { Text("Zoek naar updates") }
        }
        Spacer(Modifier.height(16.dp))
    }

    if (uitloggen) {
        AlertDialog(
            onDismissRequest = { uitloggen = false },
            title = { Text("Uitloggen?") },
            text = { Text("Daarna moet je opnieuw toegang vragen (of inloggen met de beheerderscode).") },
            confirmButton = { TextButton(onClick = { uitloggen = false; vm.uitloggen() }) { Text("Uitloggen", color = Rood) } },
            dismissButton = { TextButton(onClick = { uitloggen = false }) { Text("Annuleren") } },
        )
    }

    teVerwijderen?.let { g ->
        AlertDialog(
            onDismissRequest = { teVerwijderen = null },
            title = { Text("${g.naam} verwijderen?") },
            text = { Text("Deze persoon kan de app daarna niet meer gebruiken.") },
            confirmButton = {
                TextButton(onClick = { vm.gebruikerZetten(g, "Verwijderd"); teVerwijderen = null }) { Text("Verwijderen", color = Rood) }
            },
            dismissButton = { TextButton(onClick = { teVerwijderen = null }) { Text("Annuleren") } },
        )
    }
}
