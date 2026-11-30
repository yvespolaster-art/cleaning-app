package com.yves.cleaningapp

import android.app.Activity
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.HourglassTop
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun LoginScreen(vm: AppViewModel) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Spacer(Modifier.height(32.dp))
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
            else -> Inloggen(vm)
        }
    }
}

@Composable
private fun Inloggen(vm: AppViewModel) {
    val context = LocalContext.current
    Text(
        "Log in met je Google-account. Nieuwe gebruikers moeten eerst toegelaten worden door de beheerder.",
        textAlign = TextAlign.Center, color = Grijs,
    )
    Spacer(Modifier.height(8.dp))
    Button(
        onClick = { (context as? Activity)?.let { vm.loginMetGoogle(it) } },
        enabled = !vm.bezig,
        modifier = Modifier.fillMaxWidth().height(56.dp),
        shape = RoundedCornerShape(14.dp),
    ) {
        if (vm.bezig) {
            CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = androidx.compose.ui.graphics.Color.White)
        } else {
            Icon(Icons.Filled.AccountCircle, contentDescription = null)
            Spacer(Modifier.width(10.dp))
            Text("Inloggen met Google", fontSize = 16.sp)
        }
    }
    Text(
        "Je blijft ingelogd, ook na een update van de app.",
        fontSize = 12.sp, color = Grijs, textAlign = TextAlign.Center,
    )
}

@Composable
private fun Wachten(vm: AppViewModel) {
    Icon(Icons.Filled.HourglassTop, contentDescription = null, tint = Teal, modifier = Modifier.size(40.dp))
    Text("Je aanvraag is verstuurd", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
    Text(
        "Ingelogd als ${Auth.email}. De beheerder moet je nog toelaten. Daarna kan je alles zien en doen in de app.",
        textAlign = TextAlign.Center, color = Grijs,
    )
    Button(onClick = { vm.controleerStatus() }, enabled = !vm.bezig, modifier = Modifier.fillMaxWidth().height(52.dp)) {
        Text(if (vm.bezig) "Bezig…" else "Opnieuw controleren")
    }
    TextButton(onClick = { vm.uitloggen() }) { Text("Ander account gebruiken") }
}

@Composable
private fun Geweigerd(vm: AppViewModel) {
    Text("Je aanvraag werd geweigerd", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Rood)
    Text("Neem contact op met de beheerder als dit een vergissing is.", textAlign = TextAlign.Center, color = Grijs)
    OutlinedButton(onClick = { vm.uitloggen() }, modifier = Modifier.fillMaxWidth()) { Text("Ander account gebruiken") }
}
