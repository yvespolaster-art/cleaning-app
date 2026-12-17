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
import androidx.compose.material.icons.filled.HourglassTop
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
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
        // Taalkeuze ook vóór het aanmelden (Nederlands, Français, English, Volg telefoon)
        TaalKeuze()

        when {
            vm.toegang == "Buiten" -> BuitenGebruik(vm)
            vm.bevestigMail -> MailBevestigen(vm)
            vm.toegang == "Wacht" -> Wachten(vm)
            vm.toegang == "Geweigerd" -> Geweigerd(vm)
            else -> Inloggen(vm)
        }

        // Logo YP Software Solutions onderaan (zelfde als in Automatenbeheer)
        Spacer(Modifier.height(12.dp))
        Image(
            painterResource(R.drawable.yp_logo), contentDescription = "YP Software Solutions",
            modifier = Modifier.widthIn(max = 240.dp).fillMaxWidth().aspectRatio(3f).clip(RoundedCornerShape(14.dp)),
        )
    }
}

@Composable
private fun WachtwoordVeld(waarde: String, onWijzig: (String) -> Unit, label: String, ondertekst: String? = null) {
    var zichtbaar by remember { mutableStateOf(false) }
    OutlinedTextField(
        waarde, onWijzig, label = { Text(label) }, singleLine = true,
        supportingText = if (ondertekst != null) ({ Text(ondertekst) }) else null,
        visualTransformation = if (zichtbaar) VisualTransformation.None else PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        trailingIcon = {
            IconButton(onClick = { zichtbaar = !zichtbaar }) {
                Icon(
                    if (zichtbaar) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                    contentDescription = stringResource(if (zichtbaar) R.string.wachtwoord_verbergen else R.string.wachtwoord_tonen),
                )
            }
        },
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
    )
}

/** Zelfde opbouw als in Automatenbeheer: aanmelden met e-mail + wachtwoord, of een nieuwe gebruiker registreren. */
@Composable
private fun Inloggen(vm: AppViewModel) {
    val activity = LocalContext.current as? Activity
    var registreren by rememberSaveable { mutableStateOf(false) }
    var voornaam by rememberSaveable { mutableStateOf("") }
    var achternaam by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf(vm.prefs.email) }
    var wachtwoord by remember { mutableStateOf("") }
    var herhaal by remember { mutableStateOf("") }
    var siteCode by rememberSaveable { mutableStateOf("") }
    var onthouden by rememberSaveable { mutableStateOf(vm.prefs.onthouden) }
    var privacyGelezen by rememberSaveable { mutableStateOf(false) }
    var opgeslagenGevraagd by rememberSaveable { mutableStateOf(false) }

    // Wachtwoord eerder onthouden? Dan biedt de gsm het opgeslagen wachtwoord meteen aan om in te vullen.
    LaunchedEffect(Unit) {
        if (!opgeslagenGevraagd && vm.prefs.onthouden && activity != null) {
            opgeslagenGevraagd = true
            vm.vulOpgeslagenLogin(activity) { e, w -> email = e; wachtwoord = w }
        }
    }

    fun wissel(naarRegistreren: Boolean) {
        registreren = naarRegistreren
        wachtwoord = ""
        herhaal = ""
    }

    Text(stringResource(if (registreren) R.string.nieuwe_gebruiker else R.string.aanmelden), fontSize = 22.sp, fontWeight = FontWeight.Bold)
    if (registreren) {
        Text(
            stringResource(R.string.registreren_uitleg),
            color = Grijs, textAlign = TextAlign.Center, fontSize = 14.sp,
        )
        OutlinedTextField(
            voornaam, { voornaam = it.take(40) }, label = { Text(stringResource(R.string.voornaam)) }, singleLine = true, enabled = !vm.bezig,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )
        OutlinedTextField(
            achternaam, { achternaam = it.take(60) }, label = { Text(stringResource(R.string.achternaam)) }, singleLine = true, enabled = !vm.bezig,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )
    }

    OutlinedTextField(
        email, { email = it }, label = { Text(stringResource(R.string.email)) }, singleLine = true, enabled = !vm.bezig,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
    )
    WachtwoordVeld(wachtwoord, { wachtwoord = it }, stringResource(R.string.wachtwoord), if (registreren) stringResource(R.string.wachtwoord_min) else null)
    if (registreren) {
        WachtwoordVeld(herhaal, { herhaal = it }, stringResource(R.string.wachtwoord_herhaal))
        OutlinedTextField(
            siteCode, { siteCode = it.uppercase().filter { c -> c.isLetterOrDigit() }.take(12) },
            label = { Text(stringResource(R.string.uitbatingsnummer)) }, singleLine = true, enabled = !vm.bezig,
            supportingText = { Text(stringResource(R.string.uitbatingsnummer_vb)) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )
    }

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked = onthouden, onCheckedChange = { onthouden = it }, enabled = !vm.bezig)
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.onthoud_ww))
            Text(stringResource(R.string.onthoud_ww_uitleg), fontSize = 12.sp, color = Grijs)
        }
    }

    if (registreren) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = privacyGelezen, onCheckedChange = { privacyGelezen = it }, enabled = !vm.bezig)
            Text(stringResource(R.string.privacy_gelezen), modifier = Modifier.weight(1f))
        }
        PrivacyLink(vm)
    }

    Button(
        onClick = {
            if (activity == null) return@Button
            if (registreren) vm.registreer(activity, voornaam, achternaam, email, wachtwoord, herhaal, siteCode, privacyGelezen, onthouden)
            else vm.loginMetWachtwoord(activity, email, wachtwoord, onthouden)
        },
        enabled = !vm.bezig,
        modifier = Modifier.fillMaxWidth().height(54.dp),
        shape = RoundedCornerShape(14.dp),
    ) {
        if (vm.bezig) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
        else Text(stringResource(if (registreren) R.string.registreren else R.string.aanmelden), fontSize = 16.sp)
    }
    OutlinedButton(
        onClick = { wissel(!registreren) },
        enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(14.dp),
    ) {
        Text(stringResource(if (registreren) R.string.terug_naar_aanmelden else R.string.nieuwe_gebruiker), fontSize = 16.sp)
    }
    if (!registreren) {
        TextButton(onClick = { vm.wachtwoordVergeten(email) }, enabled = !vm.bezig) {
            Text(stringResource(R.string.wachtwoord_vergeten), fontSize = 13.sp, color = Teal)
        }
    }
}

/** Link naar de privacyverklaring (webpagina in NL/FR/EN), in de taal van de app. */
@Composable
fun PrivacyLink(vm: AppViewModel) {
    val uri = LocalUriHandler.current
    TextButton(onClick = { runCatching { uri.openUri(privacyUrl(vm)) } }) {
        Text(stringResource(R.string.privacy_lezen), fontSize = 13.sp, color = Teal)
    }
}

fun privacyUrl(vm: AppViewModel): String = vm.prefs.url.trim().substringBefore("?") + "?privacy=1&taal=" + Taal.actief()


@Composable
private fun MailBevestigen(vm: AppViewModel) {
    Icon(Icons.Filled.MarkEmailRead, contentDescription = null, tint = Teal, modifier = Modifier.size(44.dp))
    Text(stringResource(R.string.bevestig_mail_titel), fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
    Text(
        stringResource(R.string.bevestig_mail_tekst, Auth.email),
        textAlign = TextAlign.Center, color = Grijs,
    )
    Button(onClick = { vm.ikHebBevestigd() }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(52.dp)) {
        Text(stringResource(if (vm.bezig) R.string.bezig else R.string.ik_heb_bevestigd))
    }
    OutlinedButton(onClick = { vm.stuurBevestigingOpnieuw() }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth()) {
        Text(stringResource(R.string.mail_opnieuw))
    }
    OutlinedButton(onClick = { vm.uitloggen() }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(stringResource(R.string.terug_naar_aanmelden)) }
}

@Composable
private fun Wachten(vm: AppViewModel) {
    Icon(Icons.Filled.HourglassTop, contentDescription = null, tint = Teal, modifier = Modifier.size(40.dp))
    Text(stringResource(R.string.aanvraag_verstuurd), fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
    Text(stringResource(R.string.wacht_beheerder), fontSize = 16.sp, textAlign = TextAlign.Center)
    Text(stringResource(R.string.aangemeld_als, Auth.email), textAlign = TextAlign.Center, color = Grijs, fontSize = 14.sp)
    Button(onClick = { vm.controleerStatus() }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(52.dp)) {
        Text(stringResource(if (vm.bezig) R.string.bezig else R.string.opnieuw_controleren))
    }
    OutlinedButton(onClick = { vm.uitloggen() }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(stringResource(R.string.terug_naar_aanmelden)) }
}

@Composable
private fun BuitenGebruik(vm: AppViewModel) {
    Text(stringResource(R.string.buiten_gebruik_titel), fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Rood)
    Text(stringResource(R.string.buiten_gebruik_tekst), textAlign = TextAlign.Center, color = Grijs)
    Button(onClick = { vm.controleerStatus() }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(stringResource(R.string.opnieuw_proberen)) }
    OutlinedButton(onClick = { vm.uitloggen() }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(stringResource(R.string.afmelden)) }
}

@Composable
private fun Geweigerd(vm: AppViewModel) {
    Text(stringResource(R.string.geweigerd_titel), fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Rood)
    Text(stringResource(R.string.geweigerd_tekst), textAlign = TextAlign.Center, color = Grijs)
    OutlinedButton(onClick = { vm.uitloggen() }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(stringResource(R.string.terug_naar_aanmelden)) }
}
