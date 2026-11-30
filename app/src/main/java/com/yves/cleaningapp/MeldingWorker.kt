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
            val openLijst = prefs.api().meldingen(alleenOpen = true, sinds = 0)
            WidgetData.bewaar(applicationContext, openLijst)
            WidgetData.bijwerken(applicationContext)
            val nieuw = openLijst.filter { it.id > prefs.laatstGezien }
            if (nieuw.isNotEmpty()) {
                Notificaties.toon(applicationContext, nieuw)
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
    const val KANAAL = "meldingen"

    fun toon(context: Context, nieuw: List<Melding>) {
        val titel = if (nieuw.size == 1) nieuw[0].probleem.ifBlank { "Nieuwe melding" } else "${nieuw.size} nieuwe meldingen"
        val tekst = nieuw.take(6).joinToString("\n") { "${it.probleem} – ${it.locatie}" }
        toon(context, titel, tekst, 1)
    }

    fun toon(context: Context, titel: String, tekst: String, nummer: Int) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(KANAAL, "Nieuwe meldingen", NotificationManager.IMPORTANCE_HIGH))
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
