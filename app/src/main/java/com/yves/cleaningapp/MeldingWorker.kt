package com.yves.cleaningapp

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Reserve: kijkt op de achtergrond (± elke 15 minuten) of er een melding gemist werd. Normaal komen ze meteen via Firebase. */
class MeldingWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val prefs = Prefs(applicationContext)
        if (!prefs.meldingenAan || prefs.toegang != "Actief" || prefs.url.isBlank()) return Result.success()
        return try {
            // De status brengt de open meldingen mee en zegt meteen welke onderdelen uit staan
            val status = prefs.api().status()
            status.uit?.let { prefs.onderdelenUit = it.joinToString(",") }
            val openLijst = status.meldingen?.filter { it.isOpen } ?: prefs.api().meldingen(alleenOpen = true, sinds = 0)
            WidgetData.bewaar(applicationContext, openLijst)
            WidgetData.bijwerken(applicationContext)
            val nieuw = openLijst.filter { it.id > prefs.laatstGezien }
            if (nieuw.isNotEmpty()) {
                if (prefs.aan("c.push")) Notificaties.toon(applicationContext, nieuw)
                prefs.laatstGezien = nieuw.maxOf { it.id }
            }
            Result.success()
        } catch (e: Exception) {
            Result.retry()
        }
    }

    companion object {
        fun plan(context: Context) {
            val werk = PeriodicWorkRequestBuilder<MeldingWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork("nieuwe-meldingen", ExistingPeriodicWorkPolicy.KEEP, werk)
        }
    }
}

object Notificaties {
    // Nieuw kanaal: Android laat een bestaand kanaal niet meer wijzigen. Dit kanaal trilt en speelt het meldingsgeluid af.
    const val KANAAL = "meldingen_v2"
    private const val OUD_KANAAL = "meldingen"

    fun maakKanaal(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        runCatching { nm.deleteNotificationChannel(OUD_KANAAL) }
        nm.createNotificationChannel(
            NotificationChannel(KANAAL, Taal.context(context).getString(R.string.kanaal_naam), NotificationManager.IMPORTANCE_HIGH).apply {
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 450, 200, 450)
                enableLights(true)
                setSound(
                    android.provider.Settings.System.DEFAULT_NOTIFICATION_URI,
                    android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
            }
        )
    }

    /** Melding op de gsm van deze gebruiker, in de taal van de app. De meldingen zelf blijven in de Sheet in het Nederlands. */
    fun toon(context: Context, nieuw: List<Melding>) {
        val t = Taal.context(context)
        val titel = if (nieuw.size == 1) Taal.probleem(nieuw[0].probleem).ifBlank { t.getString(R.string.nieuwe_melding) }
        else t.getString(R.string.x_nieuwe_meldingen, nieuw.size)
        val tekst = nieuw.take(6).joinToString("\n") { "${Taal.probleem(it.probleem)} – ${it.locatie}" }
        toon(context, titel, tekst, 1)
    }

    fun toon(context: Context, titel: String, tekst: String, nummer: Int) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val nm = context.getSystemService(NotificationManager::class.java)
        maakKanaal(context)
        val tikActie = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(context, KANAAL)
            .setSmallIcon(R.drawable.ic_notificatie)
            .setColor(0xFF0B6E78.toInt())
            .setContentTitle(titel)
            .setContentText(tekst)
            .setStyle(NotificationCompat.BigTextStyle().bigText(tekst))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(tikActie)
            .setAutoCancel(true)
            .build()
        nm.notify(nummer, n)
    }
}
