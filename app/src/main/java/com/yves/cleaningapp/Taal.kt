package com.yves.cleaningapp

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.LocaleList
import androidx.annotation.PluralsRes
import androidx.annotation.StringRes
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Language
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.os.LocaleListCompat
import java.util.Locale

/**
 * Taal van de app: Nederlands (standaard), Frans, Engels of "Volg telefoon".
 *
 * Werkt met de taal per app van Android (AppCompatDelegate.setApplicationLocales): de keuze geldt meteen
 * en blijft bewaard, ook na het herstarten. Op Android 13+ staat ze ook bij Instellingen > Apps > Cleaning Melding > Taal.
 *
 * Alleen wat op het scherm staat wordt vertaald. Wat naar de Google Sheet, Firebase, de beheerders (mail, push)
 * of op de stickers gaat, blijft altijd in het Nederlands: daar gebruikt de app nooit deze vertalingen.
 */
object Taal {
    /** Codes zoals ze bewaard worden; "" = volg de taal van de telefoon. */
    const val NL = "nl"
    const val FR = "fr"
    const val EN = "en"
    const val TELEFOON = ""
    val KEUZES = listOf(NL, FR, EN, TELEFOON)

    private const val PREFS = "taal"
    private const val SLEUTEL = "gekozen"
    private const val INGESTELD = "ingesteld"

    private lateinit var app: Application

    fun init(application: Application) {
        app = application
    }

    private fun sp(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /**
     * Eerste keer opstarten: Nederlands is de standaard (ook als de gsm in een andere taal staat).
     * Aanroepen in MainActivity.onCreate, vóór super.onCreate.
     */
    fun standaardInstellen(activity: Activity) {
        val p = sp(activity)
        if (p.getBoolean(INGESTELD, false)) return
        p.edit().putBoolean(INGESTELD, true).apply()
        if (AppCompatDelegate.getApplicationLocales().isEmpty) kies(activity, NL)
    }

    /** De gekozen taal: "nl", "fr", "en" of "" (volg telefoon). */
    fun gekozen(c: Context): String {
        val tags = AppCompatDelegate.getApplicationLocales()
        val taal = if (!tags.isEmpty) tags[0]?.language.orEmpty()
        // Android 12 of ouder, buiten het scherm (pushmelding, widget): AppCompat heeft de keuze dan nog niet ingelezen.
        else if (Build.VERSION.SDK_INT < 33) sp(c).getString(SLEUTEL, TELEFOON).orEmpty()
        else TELEFOON
        return if (taal in KEUZES) taal else TELEFOON
    }

    /** Taal kiezen: geldt meteen (het scherm wordt opnieuw opgebouwd) en blijft bewaard. */
    fun kies(c: Context, code: String) {
        sp(c).edit().putString(SLEUTEL, code).apply()
        AppCompatDelegate.setApplicationLocales(
            if (code == TELEFOON) LocaleListCompat.getEmptyLocaleList() else LocaleListCompat.forLanguageTags(code),
        )
    }

    private var cacheTaal: String? = null
    private var cacheContext: Context? = null

    /** Context in de gekozen taal, ook buiten een scherm (ViewModel, pushmelding, widget, worker). */
    fun context(c: Context = app): Context {
        val taal = gekozen(c)
        if (taal == TELEFOON) return c.applicationContext
        if (taal == cacheTaal) cacheContext?.let { return it }
        val conf = Configuration(c.applicationContext.resources.configuration)
        conf.setLocales(LocaleList.forLanguageTags(taal))
        return c.applicationContext.createConfigurationContext(conf).also { cacheTaal = taal; cacheContext = it }
    }

    /** Tekst in de gekozen taal, voor code buiten Compose. */
    fun s(@StringRes id: Int, vararg args: Any): String = context().getString(id, *args)

    fun aantal(@PluralsRes id: Int, n: Int): String = context().resources.getQuantityString(id, n, n)

    /** Taal die echt getoond wordt ("nl", "fr" of "en"), ook bij "Volg telefoon". */
    fun actief(): String = s(R.string.taal_code)

    /** Voor datums en maanden: nl-BE, fr-BE of en-GB. */
    fun locale(): Locale = when (actief()) {
        FR -> Locale.forLanguageTag("fr-BE")
        EN -> Locale.forLanguageTag("en-GB")
        else -> Locale.forLanguageTag("nl-BE")
    }

    /**
     * Probleem van een melding tonen in de gekozen taal. In de Sheet blijft het Nederlands staan.
     * Alleen de standaardkeuzes (dezelfde lijst als de scanpagina); zelf getypte keuzes blijven zoals ze zijn.
     */
    fun probleem(nl: String): String {
        val id = PROBLEMEN[nl.trim()] ?: return nl
        return s(id)
    }

    private val PROBLEMEN = mapOf(
        "Zeep op" to R.string.pr_zeep_op, "Handdoekrol op" to R.string.pr_handdoekrol_op,
        "WC-papier op" to R.string.pr_wc_papier_op, "Papier op" to R.string.pr_papier_op,
        "Vuil" to R.string.pr_vuil, "Iets anders" to R.string.pr_iets_anders,
        "Niet opgeruimd" to R.string.pr_niet_opgeruimd, "Vuilbak vol" to R.string.pr_vuilbak_vol,
        "Tafel niet proper" to R.string.pr_tafel_niet_proper, "Vloer vuil" to R.string.pr_vloer_vuil,
        "Bureau stoffig" to R.string.pr_bureau_stoffig, "Ramen vuil" to R.string.pr_ramen_vuil,
        "Toilet verstopt" to R.string.pr_toilet_verstopt, "Lavabo verstopt" to R.string.pr_lavabo_verstopt,
        "Lek" to R.string.pr_lek, "Geurhinder" to R.string.pr_geurhinder,
    )

    /**
     * Foutmelding van de server (Google Sheet) tonen. De server antwoordt in het Nederlands;
     * de bekende fouten krijgen een vertaling, de rest blijft zoals de server ze stuurt.
     */
    fun fout(e: ApiFout): String {
        val tekst = e.message ?: s(R.string.fout_onbekend)
        if (actief() == NL) return tekst
        val id = when (e.code) {
            "GEEN_TOEGANG" -> R.string.fout_geen_toegang
            "NIET_INGELOGD" -> R.string.fout_login_verlopen
            "NIET_GEVERIFIEERD" -> R.string.fout_niet_geverifieerd
            "ONBEKENDE_SITE" -> R.string.fout_site_onbekend
            "GEEN_BEHEERDER" -> R.string.fout_geen_beheerder
            "NIET_ACTIEF" -> R.string.niet_actief
            "MAX_QR" -> R.string.fout_max_qr
            else -> null
        }
        return if (id != null) s(id) else tekst
    }

    @StringRes
    fun naamRes(code: String): Int = when (code) {
        NL -> R.string.taal_nl
        FR -> R.string.taal_fr
        EN -> R.string.taal_en
        else -> R.string.taal_volg_telefoon
    }
}

/** Taal kiezen: rij die een venster opent met Nederlands, Français, English en Volg telefoon. */
@Composable
fun TaalKeuze(modifier: Modifier = Modifier) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var open by remember { mutableStateOf(false) }
    val huidig = remember { Taal.gekozen(context) }
    OutlinedButton(
        onClick = { open = true }, modifier = modifier, shape = RoundedCornerShape(12.dp),
    ) {
        Icon(Icons.Filled.Language, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(stringResource(R.string.taal_titel) + ": " + stringResource(Taal.naamRes(huidig)), fontSize = 14.sp)
    }
    if (open) {
        AlertDialog(
            onDismissRequest = { open = false },
            icon = { Icon(Icons.Filled.Language, contentDescription = null) },
            title = { Text(stringResource(R.string.taal_titel)) },
            text = {
                Column(Modifier.selectableGroup()) {
                    Taal.KEUZES.forEach { code ->
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable(role = Role.RadioButton) { open = false; if (code != huidig) Taal.kies(context, code) }
                                .padding(vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            RadioButton(selected = code == huidig, onClick = null)
                            Spacer(Modifier.width(10.dp))
                            Column {
                                Text(stringResource(Taal.naamRes(code)), fontSize = 16.sp, fontWeight = FontWeight.Medium)
                                if (code == Taal.TELEFOON) {
                                    Text(stringResource(R.string.taal_volg_telefoon_uitleg), fontSize = 12.sp, color = Grijs)
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(stringResource(R.string.taal_meldingen_nl), fontSize = 12.sp, color = Grijs)
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { open = false }) { Text(stringResource(R.string.annuleren)) } },
        )
    }
}
