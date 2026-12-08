package com.yves.cleaningapp

import android.app.Activity
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.HourglassTop
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.MarkEmailRead
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun LoginScreen(vm: AppViewModel) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Spacer(Modifier.height(16.dp))
        Image(painterResource(R.drawable.ic_logo_volledig), contentDescription = "Logo Cleaning Melding", modifier = Modifier.size(88.dp))
        Woordmerk()

        when {
            vm.bevestigMail -> MailBevestigen(vm)
            vm.toegang == "Wacht" -> Wachten(vm)
            vm.toegang == "Geweigerd" -> Geweigerd(vm)
            else -> Inloggen(vm)
        }
    }
}

@Composable
private fun WachtwoordVeld(waarde: String, onWijzig: (String) -> Unit, label: String) {
    var zichtbaar by remember { mutableStateOf(false) }
    OutlinedTextField(
        waarde, onWijzig, label = { Text(label) }, singleLine = true,
        visualTransformation = if (zichtbaar) VisualTransformation.None else PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        trailingIcon = {
            IconButton(onClick = { zichtbaar = !zichtbaar }) {
                Icon(
                    if (zichtbaar) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                    contentDescription = if (zichtbaar) "Wachtwoord verbergen" else "Wachtwoord tonen",
                )
            }
        },
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
    )
}

@Composable
private fun Inloggen(vm: AppViewModel) {
    val activity = LocalContext.current as? Activity
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var voornaam by rememberSaveable { mutableStateOf("") }
    var naam by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf(vm.prefs.email) }
    var wachtwoord by remember { mutableStateOf("") }
    var herhaal by remember { mutableStateOf("") }
    var onthouden by rememberSaveable { mutableStateOf(true) }
    var privacyGelezen by rememberSaveable { mutableStateOf(false) }
    var code by rememberSaveable { mutableStateOf("") }

    TabRow(selectedTabIndex = tab, containerColor = Color.Transparent, contentColor = Teal) {
        Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("Inloggen", fontWeight = FontWeight.SemiBold) })
        Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("Registreren", fontWeight = FontWeight.SemiBold) })
    }

    if (tab == 1) {
        Text("Maak een account met je e-mailadres (bv. je Sodexo-adres).", color = Grijs, textAlign = TextAlign.Center, fontSize = 14.sp)
        OutlinedTextField(voornaam, { voornaam = it }, label = { Text("Voornaam") }, singleLine = true, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp))
        OutlinedTextField(naam, { naam = it }, label = { Text("Naam") }, singleLine = true, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp))
    }
    OutlinedTextField(
        email, { email = it }, label = { Text("E-mail") }, singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
    )
    WachtwoordVeld(wachtwoord, { wachtwoord = it }, if (tab == 1) "Kies een wachtwoord (min. 6 tekens)" else "Wachtwoord")
    if (tab == 1) WachtwoordVeld(herhaal, { herhaal = it }, "Herhaal wachtwoord")
    SiteOfCodeVeld(code, verplicht = tab == 1) { code = it }

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked = onthouden, onCheckedChange = { onthouden = it })
        Text("Wachtwoord onthouden", modifier = Modifier.weight(1f))
        if (tab == 0) TextButton(onClick = { vm.wachtwoordVergeten(email) }) { Text("Wachtwoord vergeten?", fontSize = 13.sp) }
    }

    if (tab == 1) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = privacyGelezen, onCheckedChange = { privacyGelezen = it })
            Text("Ik heb de privacyverklaring gelezen", modifier = Modifier.weight(1f), fontSize = 14.sp)
        }
        PrivacyLink(vm)
    }

    Button(
        onClick = {
            if (activity == null) return@Button
            if (code.isNotBlank()) vm.prefs.code = code   // wordt bij het aanmelden doorgegeven
            if (tab == 0) vm.loginMetWachtwoord(activity, email, wachtwoord, onthouden)
            else vm.registreer(activity, voornaam, naam, email, wachtwoord, herhaal, onthouden, code)
        },
        enabled = !vm.bezig && (tab == 0 || privacyGelezen),
        modifier = Modifier.fillMaxWidth().height(54.dp),
        shape = RoundedCornerShape(14.dp),
    ) {
        if (vm.bezig) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
        else Text(if (tab == 0) "Inloggen" else "Registreren", fontSize = 16.sp)
    }

    if (tab == 0) {
        OutlinedButton(
            onClick = { activity?.let { vm.opgeslagenLogin(it) } },
            enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(14.dp),
        ) {
            Icon(Icons.Filled.Key, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text("Opgeslagen wachtwoord gebruiken")
        }
    }

    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 4.dp)) {
        HorizontalDivider(Modifier.weight(1f))
        Text("  of  ", color = Grijs, fontSize = 13.sp)
        HorizontalDivider(Modifier.weight(1f))
    }
    OutlinedButton(
        onClick = { if (code.isNotBlank()) vm.prefs.code = code; activity?.let { vm.loginMetGoogle(it) } },
        enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(14.dp),
    ) {
        Icon(Icons.Filled.AccountCircle, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text("Inloggen met Google")
    }
    Text(
        "Nieuwe gebruikers worden pas toegelaten na goedkeuring door de beheerder. Je blijft ingelogd tot je zelf uitlogt. " +
            "Door in te loggen met Google ga je akkoord met de privacyverklaring.",
        fontSize = 12.sp, color = Grijs, textAlign = TextAlign.Center,
    )
    if (tab == 0) PrivacyLink(vm)
}

/** Uitbatingsnummer (bv. 1460 Heist, 0438 Aarschot) of de uitnodigingslink/-code die je kreeg. */
@Composable
private fun SiteOfCodeVeld(waarde: String, verplicht: Boolean = false, onWijzig: (String) -> Unit) {
    OutlinedTextField(
        waarde, onWijzig, label = { Text("Uitbatingsnummer" + if (verplicht) "" else " (nieuwe gebruikers)") }, singleLine = true,
        supportingText = {
            Text("Bv. 1460 (Heist) of 0438 (Aarschot). Kreeg je een uitnodiging? Plak de link of code: dan heb je meteen toegang.")
        },
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
    )
}

/** Link naar de privacyverklaring (webpagina in NL/FR/EN). */
@Composable
fun PrivacyLink(vm: AppViewModel) {
    val uri = LocalUriHandler.current
    TextButton(onClick = { runCatching { uri.openUri(privacyUrl(vm)) } }) {
        Text("Privacyverklaring lezen", fontSize = 13.sp, color = Teal)
    }
}

fun privacyUrl(vm: AppViewModel): String = vm.prefs.url.trim().substringBefore("?") + "?privacy=1&taal=nl"


@Composable
private fun MailBevestigen(vm: AppViewModel) {
    Icon(Icons.Filled.MarkEmailRead, contentDescription = null, tint = Teal, modifier = Modifier.size(44.dp))
    Text("Bevestig je e-mailadres", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
    Text(
        "We stuurden een mail naar ${Auth.email}. Klik op de link in die mail (kijk ook bij spam) en tik dan hieronder op 'Ik heb bevestigd'.",
        textAlign = TextAlign.Center, color = Grijs,
    )
    Button(onClick = { vm.ikHebBevestigd() }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(52.dp)) {
        Text(if (vm.bezig) "Bezig…" else "Ik heb bevestigd")
    }
    OutlinedButton(onClick = { vm.stuurBevestigingOpnieuw() }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth()) {
        Text("Mail opnieuw sturen")
    }
    TextButton(onClick = { vm.uitloggen() }) { Text("Ander account gebruiken") }
}

@Composable
private fun Wachten(vm: AppViewModel) {
    Icon(Icons.Filled.HourglassTop, contentDescription = null, tint = Teal, modifier = Modifier.size(40.dp))
    Text("Je aanvraag is verstuurd", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
    Text(
        "Ingelogd als ${Auth.email}" + (if (vm.siteNaam.isNotBlank()) " voor ${vm.siteNaam}" else "") +
            ". De beheerder moet je nog toelaten. Daarna kan je alles zien en doen in de app.",
        textAlign = TextAlign.Center, color = Grijs,
    )
    Button(onClick = { vm.controleerStatus() }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(52.dp)) {
        Text(if (vm.bezig) "Bezig…" else "Opnieuw controleren")
    }
    var code by rememberSaveable { mutableStateOf("") }
    HorizontalDivider(Modifier.padding(vertical = 4.dp))
    Text(
        if (vm.siteNaam.isBlank()) "Geef je uitbatingsnummer door, of plak de uitnodiging die je kreeg:"
        else "Kreeg je een uitnodiging? Plak de link of code:",
        fontSize = 14.sp, textAlign = TextAlign.Center,
    )
    SiteOfCodeVeld(code) { code = it }
    OutlinedButton(
        onClick = { vm.uitnodigingGebruiken(code) },
        enabled = !vm.bezig && code.isNotBlank(), modifier = Modifier.fillMaxWidth().height(50.dp),
    ) { Text("Doorgeven") }
    TextButton(onClick = { vm.uitloggen() }) { Text("Ander account gebruiken") }
}

@Composable
private fun Geweigerd(vm: AppViewModel) {
    Text("Je aanvraag werd geweigerd", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Rood)
    Text("Neem contact op met de beheerder als dit een vergissing is.", textAlign = TextAlign.Center, color = Grijs)
    OutlinedButton(onClick = { vm.uitloggen() }, modifier = Modifier.fillMaxWidth()) { Text("Ander account gebruiken") }
}
