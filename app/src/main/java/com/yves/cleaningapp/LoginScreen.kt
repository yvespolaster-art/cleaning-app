package com.yves.cleaningapp

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.HourglassTop
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.background

@Composable
fun LoginScreen(vm: AppViewModel) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Spacer(Modifier.height(24.dp))
        Box(
            Modifier.size(96.dp).clip(RoundedCornerShape(24.dp)).background(Teal),
            contentAlignment = Alignment.Center,
        ) {
            Image(painterResource(R.drawable.ic_logo_voorgrond), contentDescription = null, modifier = Modifier.size(96.dp))
        }
        Text("Cleaning · Duracell", fontSize = 26.sp, fontWeight = FontWeight.Bold)

        when (vm.toegang) {
            "Wacht" -> Wachten(vm)
            "Geweigerd" -> Geweigerd(vm)
            else -> Aanvraag(vm)
        }
    }
}

@Composable
private fun Wachten(vm: AppViewModel) {
    Icon(Icons.Filled.HourglassTop, contentDescription = null, tint = Teal, modifier = Modifier.size(40.dp))
    Text("Je aanvraag is verstuurd", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
    Text(
        "De beheerder moet je nog toelaten. Daarna kan je alles zien en doen in de app.",
        textAlign = TextAlign.Center, color = Grijs,
    )
    Button(onClick = { vm.controleerStatus() }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(52.dp)) {
        Text(if (vm.bezig) "Bezig…" else "Opnieuw controleren")
    }
    TextButton(onClick = { vm.uitloggen() }) { Text("Opnieuw aanvragen met een andere naam") }
}

@Composable
private fun Geweigerd(vm: AppViewModel) {
    Text("Je aanvraag werd geweigerd", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Rood)
    Text("Neem contact op met de beheerder als dit een vergissing is.", textAlign = TextAlign.Center, color = Grijs)
    OutlinedButton(onClick = { vm.uitloggen() }, modifier = Modifier.fillMaxWidth()) { Text("Opnieuw aanvragen") }
}

@Composable
private fun Aanvraag(vm: AppViewModel) {
    var naam by rememberSaveable { mutableStateOf(vm.prefs.naam) }
    var email by rememberSaveable { mutableStateOf(vm.prefs.email) }
    var beheerder by rememberSaveable { mutableStateOf(false) }
    var code by rememberSaveable { mutableStateOf("") }
    val linkNodig = BuildConfig.WEB_APP_URL.isBlank()
    var link by rememberSaveable { mutableStateOf(vm.prefs.url) }

    Text(
        "Vraag toegang aan. Zodra de beheerder je toelaat, kan je de app gebruiken.",
        textAlign = TextAlign.Center, color = Grijs,
    )
    OutlinedTextField(
        naam, { naam = it }, label = { Text("Je naam") }, singleLine = true,
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
    )
    OutlinedTextField(
        email, { email = it }, label = { Text("E-mail (niet verplicht)") }, singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
    )
    if (linkNodig) {
        OutlinedTextField(
            link, { link = it }, label = { Text("Web-app-link (eindigt op /exec)") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked = beheerder, onCheckedChange = { beheerder = it })
        Text("Ik ben de beheerder")
    }
    if (beheerder) {
        OutlinedTextField(
            code, { code = it }, label = { Text("Beheerderscode (staat in de Google Sheet)") }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
        )
    }
    Button(
        onClick = { vm.aanvragen(naam, email, if (beheerder) code else "", if (linkNodig) link else "") },
        enabled = naam.isNotBlank() && !vm.bezig && (!beheerder || code.isNotBlank()),
        modifier = Modifier.fillMaxWidth().height(52.dp),
        shape = RoundedCornerShape(14.dp),
    ) {
        Text(if (vm.bezig) "Bezig…" else if (beheerder) "Inloggen als beheerder" else "Toegang vragen", fontSize = 16.sp)
    }
}
