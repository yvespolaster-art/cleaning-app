package com.yves.cleaningapp

import android.content.Context
import com.google.firebase.appdistribution.FirebaseAppDistribution
import com.google.firebase.appdistribution.FirebaseAppDistributionException
import kotlinx.coroutines.tasks.await

/**
 * Updates via Firebase App Distribution (gratis).
 *
 * GitHub bouwt elke nieuwe versie en zet ze in App Distribution (zie .github/workflows/apk.yml).
 * Alleen wie uitgenodigd is (Firebase-console > App Distribution > Testers) kan updaten.
 * De eerste keer meldt de gebruiker zich één keer aan met zijn Google-account ("Updates aanzetten").
 */
object Updater {

    /** [aanmelden] = nog niet aangemeld bij App Distribution: de balk vraagt om updates aan te zetten. */
    data class Update(val versie: Int, val titel: String, val aanmelden: Boolean = false)

    val huidigeVersie: Int get() = BuildConfig.VERSION_CODE

    /** Versienummer zoals de gebruiker het ziet: build 95 = 3.0, 96 = 3.1, ... (73 t/m 94: 2.x, ouder: 1.<build>). */
    fun naam(build: Int = huidigeVersie): String =
        when {
            build >= BuildConfig.VERSIE3_START -> "3.${build - BuildConfig.VERSIE3_START}"
            build >= BuildConfig.VERSIE2_START -> "2.${build - BuildConfig.VERSIE2_START}"
            else -> "1.$build"
        }

    private const val PREFS = "updates"
    private const val NIET_NU = "aanmelden_niet_nu_versie"

    private val distributie get() = FirebaseAppDistribution.getInstance()

    /** Zoekt een nieuwe versie. Geeft een "aanmelden"-update terug zolang updates nog niet aan staan. */
    suspend fun zoek(context: Context, handmatig: Boolean = false): Update? {
        val d = distributie
        if (!d.isTesterSignedIn) {
            val overgeslagen = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getInt(NIET_NU, 0) == huidigeVersie
            return if (handmatig || !overgeslagen) Update(0, "Updates aanzetten", aanmelden = true) else null
        }
        return try {
            val release = d.checkForNewRelease().await() ?: return null
            val versie = release.versionCode.toInt()
            if (versie <= huidigeVersie) null else Update(versie, "Versie ${release.displayVersion}")
        } catch (e: Exception) {
            null
        }
    }

    /** Aangemeld voor updates (dan weet de app of er een nieuwe versie is). */
    fun aangemeld(): Boolean = try { distributie.isTesterSignedIn } catch (e: Exception) { false }

    /** "Niet nu" op de aanmeldbalk: tot de volgende versie niet meer vragen. */
    fun nietNu(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt(NIET_NU, huidigeVersie).apply()
    }

    /** Eén keer aanmelden met Google. Geeft een foutmelding terug, of null als het gelukt is. */
    suspend fun aanmelden(): String? = try {
        distributie.signInTester().await()
        null
    } catch (e: Exception) {
        foutTekst(e)
    }

    /**
     * Downloadt en installeert de nieuwe versie. Android vraagt daarna zelf om te bevestigen.
     * Geeft een foutmelding terug, of null als het gelukt is.
     */
    suspend fun installeer(voortgang: (Float) -> Unit = {}): String? = try {
        distributie.updateApp()
            .addOnProgressListener { p ->
                if (p.apkFileTotalBytes > 0) voortgang(p.apkBytesDownloaded.toFloat() / p.apkFileTotalBytes)
            }
            .await()
        null
    } catch (e: Exception) {
        foutTekst(e)
    }

    private fun foutTekst(e: Exception): String =
        when ((e as? FirebaseAppDistributionException)?.errorCode) {
            FirebaseAppDistributionException.Status.NETWORK_FAILURE -> Taal.s(R.string.upd_fout_internet)
            FirebaseAppDistributionException.Status.AUTHENTICATION_CANCELED -> Taal.s(R.string.upd_fout_geannuleerd)
            FirebaseAppDistributionException.Status.AUTHENTICATION_FAILURE ->
                Taal.s(R.string.upd_fout_auth)
            FirebaseAppDistributionException.Status.INSTALLATION_CANCELED ->
                Taal.s(R.string.upd_fout_install)
            FirebaseAppDistributionException.Status.API_DISABLED ->
                Taal.s(R.string.upd_fout_api)
            else -> Taal.s(R.string.upd_fout_algemeen)
        }
}
