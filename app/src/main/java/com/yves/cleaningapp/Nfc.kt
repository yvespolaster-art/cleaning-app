package com.yves.cleaningapp

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.Ndef
import android.nfc.tech.NdefFormatable
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Nfc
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

/** Een link op een NFC-tag zetten (NTAG213/215/216 en andere NDEF-tags). */
object NfcSchrijver {

    /** Schrijft [link] op de tag. Met [vergrendelen] kan niemand de tag nog wijzigen (ook jij niet). */
    fun schrijf(tag: Tag, link: String, vergrendelen: Boolean) {
        val bericht = NdefMessage(arrayOf(NdefRecord.createUri(link)))
        val ndef = Ndef.get(tag)
        if (ndef != null) {
            ndef.use {
                it.connect()
                if (!it.isWritable) throw Exception("Deze tag is vergrendeld en kan niet meer beschreven worden.")
                if (bericht.byteArrayLength > it.maxSize) {
                    throw Exception("De link past niet op deze tag (${it.maxSize} bytes). Gebruik een NTAG215 of NTAG216.")
                }
                it.writeNdefMessage(bericht)
                if (vergrendelen) {
                    if (!it.canMakeReadOnly()) throw Exception("Link staat erop, maar deze tag kan niet vergrendeld worden.")
                    it.makeReadOnly()
                }
            }
            return
        }
        val leeg = NdefFormatable.get(tag) ?: throw Exception("Deze tag wordt niet ondersteund. Gebruik een NTAG213, 215 of 216.")
        leeg.use {
            it.connect()
            if (vergrendelen) it.formatReadOnly(bericht) else it.format(bericht)
        }
    }
}

private fun Context.activity(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}

/** Venster: "Houd de NFC-tag tegen je gsm". Schrijft [link] zodra er een tag tegen gehouden wordt. */
@Composable
fun NfcDialoog(titel: String, link: String, onSluit: () -> Unit) {
    val context = LocalContext.current
    val activity = remember(context) { context.activity() }
    val adapter = remember(context) { NfcAdapter.getDefaultAdapter(context) }
    var vergrendelen by remember { mutableStateOf(false) }
    var gelukt by remember { mutableStateOf(false) }
    var fout by remember { mutableStateOf<String?>(null) }
    var aan by remember { mutableStateOf(adapter?.isEnabled == true) }

    // Na terugkomen uit de NFC-instellingen opnieuw kijken of NFC aanstaat
    LaunchedEffect(Unit) {
        while (true) {
            aan = adapter?.isEnabled == true
            kotlinx.coroutines.delay(1000)
        }
    }

    val huidigVergrendelen by rememberUpdatedState(vergrendelen)
    DisposableEffect(adapter, activity, aan, gelukt) {
        if (adapter != null && activity != null && aan && !gelukt) {
            val vlaggen = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
                NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V
            adapter.enableReaderMode(activity, { tag ->
                val resultaat = try {
                    NfcSchrijver.schrijf(tag, link, huidigVergrendelen); null
                } catch (e: Exception) {
                    e.message ?: "Schrijven mislukt. Houd de tag stil tegen je gsm en probeer opnieuw."
                }
                activity.runOnUiThread {
                    if (resultaat == null) { gelukt = true; fout = null } else fout = resultaat
                }
            }, vlaggen, null)
        }
        onDispose { try { if (activity != null) adapter?.disableReaderMode(activity) } catch (_: Exception) { } }
    }

    AlertDialog(
        onDismissRequest = onSluit,
        icon = {
            Icon(
                if (gelukt) Icons.Filled.CheckCircle else Icons.Filled.Nfc, contentDescription = null,
                tint = if (gelukt) Color(0xFF22A06B) else Teal, modifier = Modifier.size(40.dp),
            )
        },
        title = { Text(if (gelukt) "Op de NFC-tag gezet" else "Op NFC-tag zetten", textAlign = TextAlign.Center) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(titel, fontWeight = FontWeight.SemiBold)
                when {
                    adapter == null -> Text("Deze gsm heeft geen NFC.", color = Rood)
                    gelukt -> Text(
                        "Klaar! Wie zijn gsm tegen deze tag houdt, opent dezelfde pagina als met de QR-code." +
                            if (vergrendelen) " De tag is vergrendeld." else "",
                    )
                    !aan -> {
                        Text("NFC staat uit op je gsm. Zet het aan en kom dan terug.")
                        OutlinedButton(onClick = {
                            try { context.startActivity(Intent(Settings.ACTION_NFC_SETTINGS)) } catch (_: Exception) { }
                        }) { Text("NFC aanzetten") }
                    }
                    else -> {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                            Spacer(Modifier.width(10.dp))
                            Text("Houd de NFC-tag nu tegen de achterkant van je gsm…")
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked = vergrendelen, onCheckedChange = { vergrendelen = it })
                            Text("Tag vergrendelen, zodat niemand de link kan veranderen", fontSize = 13.sp)
                        }
                        if (vergrendelen) {
                            Text("Let op: een vergrendelde tag kan je zelf ook nooit meer wijzigen.", fontSize = 12.sp, color = Grijs)
                        }
                    }
                }
                fout?.let { Text(it, color = Rood, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            if (gelukt) {
                TextButton(onClick = { gelukt = false; fout = null }) { Text("Nog een tag") }
            }
        },
        dismissButton = { TextButton(onClick = onSluit) { Text(if (gelukt) "Sluiten" else "Annuleren") } },
    )
}
