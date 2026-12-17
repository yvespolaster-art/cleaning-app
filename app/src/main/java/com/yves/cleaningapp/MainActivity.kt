package com.yves.cleaningapp

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat

/** AppCompatActivity (geen ComponentActivity): nodig zodat de taalkeuze ook op Android 10-12 meteen geldt. */
class MainActivity : AppCompatActivity() {

    private val vraagToestemming =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        Taal.standaardInstellen(this)   // eerste keer: Nederlands
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            vraagToestemming.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        MeldingWorker.plan(this)
        if (savedInstanceState == null) volgLink(intent)
        setContent {
            CleaningTheme {
                App()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        volgLink(intent)
    }

    /** Link van de overzichts-QR (cleaningmelding://meldingen): ga naar de open meldingen. */
    private fun volgLink(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "cleaningmelding" && data.host == "meldingen") Link.naarMeldingen++
    }
}

/** Telt hoe vaak er een link naar de meldingen binnenkwam; de app springt dan naar dat tabblad. */
object Link {
    var naarMeldingen by mutableIntStateOf(0)
}
