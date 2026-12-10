package com.yves.cleaningapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Wijzigingen per versie. Nieuwste bovenaan. Bij elke nieuwe versie hier een regel toevoegen. */
data class Versie(val nummer: String, val datum: String, val wijzigingen: List<String>)

val versies = listOf(
    Versie(
        "2.0", "10 december 2026", listOf(
            "Wachtwoord vergeten? Je krijgt nu een Nederlandse mail van Sodexo met een link om een nieuw wachtwoord te kiezen",
            "Nieuwe gebruiker: voornaam, achternaam en uitbatingsnummer; je aanvraag gaat naar de beheerder van je site",
            "Bovenaan elk scherm staat je site, bv. Duracell Aarschot",
            "Privacyverklaring (NL/FR/EN) bij Registreren, Inloggen en Over de app",
            "Updates komen automatisch via Firebase App Distribution",
        ),
    ),
)

@Composable
fun OverScherm(vm: AppViewModel, terug: () -> Unit) {
    BackHandler(onBack = terug)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = terug) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Terug") }
                Text("Over de app", fontSize = 24.sp, fontWeight = FontWeight.Bold)
            }
        }
        item {
            Kaart {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Image(painterResource(R.drawable.ic_logo_volledig), contentDescription = "Logo Cleaning Melding", modifier = Modifier.size(84.dp))
                    Spacer(Modifier.height(10.dp))
                    Woordmerk()
                    Text("Versie ${Updater.naam()}", color = Grijs, fontSize = 14.sp)
                    Spacer(Modifier.height(12.dp))
                    Image(
                        painterResource(R.drawable.yp_logo), contentDescription = "YP Software Solutions",
                        modifier = Modifier.fillMaxWidth(0.85f).aspectRatio(3f)
                            .clip(RoundedCornerShape(12.dp)),
                    )
                    Spacer(Modifier.height(8.dp))
                    Text("Ontwikkeld door Yves Polaster", fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                    Text("In samenwerking met Sodexo en Duracell", color = Grijs, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(12.dp))
                    OutlinedButton(onClick = { vm.zoekUpdate(handmatig = true) }, shape = RoundedCornerShape(10.dp)) {
                        Text("Zoek naar updates")
                    }
                    PrivacyLink(vm)
                }
            }
        }
        item { SectieTitel("Wat is er nieuw") }
        items(versies) { v ->
            Kaart {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Versie ${v.nummer}", fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.weight(1f))
                    Text(v.datum, color = Grijs, fontSize = 12.sp)
                }
                v.wijzigingen.forEach { w ->
                    Row {
                        Text("•  ", color = Teal, fontWeight = FontWeight.Bold)
                        Text(w, fontSize = 14.sp)
                    }
                }
            }
        }
        item {
            Text(
                "© 2026 Yves Polaster · Gratis app op basis van Google Sheets en Firebase",
                fontSize = 12.sp, color = Grijs, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
            )
        }
    }
}

/** Logo van de maker: "YP" in een cirkel met een glinster, in de kleuren van de app. */
@Composable
fun MakerLogo() {
    Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
        Box(
            Modifier.size(60.dp).clip(androidx.compose.foundation.shape.CircleShape)
                .background(androidx.compose.ui.graphics.Color(0xFF17202A)),
            contentAlignment = Alignment.Center,
        ) {
            Text("YP", color = androidx.compose.ui.graphics.Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
        }
        Text(
            "✦", color = androidx.compose.ui.graphics.Color(0xFF99F6E4), fontSize = 16.sp,
            modifier = Modifier.align(Alignment.TopEnd),
        )
    }
}
