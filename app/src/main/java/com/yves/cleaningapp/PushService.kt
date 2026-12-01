package com.yves.cleaningapp

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** Maakt bij het opstarten het meldingskanaal aan. */
class CleaningApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(Notificaties.KANAAL, "Nieuwe meldingen", NotificationManager.IMPORTANCE_HIGH),
        )
    }
}

/** Ontvangt directe pushmeldingen van Firebase. */
class PushService : FirebaseMessagingService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewToken(token: String) {
        Push.stuurTokenNaarServer(applicationContext, token)
    }

    override fun onMessageReceived(bericht: RemoteMessage) {
        val data = bericht.data
        val titel = data["titel"] ?: bericht.notification?.title ?: "Nieuwe melding"
        val tekst = data["tekst"] ?: bericht.notification?.body ?: ""
        val id = data["id"]?.toLongOrNull() ?: 0L
        Push.nieuw.tryEmit(id)   // staat de app open? dan vernieuwt de lijst meteen
        val prefs = Prefs(applicationContext)
        if (!prefs.meldingenAan) return
        if (id > 0) {
            if (id <= prefs.laatstGezien) return          // al getoond
            prefs.laatstGezien = id
        }
        Notificaties.toon(applicationContext, titel, tekst, if (id > 0) (id % Int.MAX_VALUE).toInt() else 2)
        if (id > 0) scope.launch { WidgetData.bijwerken(applicationContext) }
    }
}

object Push {
    /** Seintje aan de open app dat er een nieuwe melding is. */
    val nieuw = kotlinx.coroutines.flow.MutableSharedFlow<Long>(extraBufferCapacity = 4)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Vraagt het push-adres van deze gsm op en geeft het door aan de Google Sheet. */
    fun registreer(context: android.content.Context) {
        try {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                stuurTokenNaarServer(context, token)
            }
        } catch (_: Exception) {
        }
    }

    fun stuurTokenNaarServer(context: android.content.Context, token: String) {
        val prefs = Prefs(context)
        if (prefs.toegang != "Actief" || prefs.url.isBlank()) return
        scope.launch {
            try {
                prefs.api().pushToken(token)
            } catch (_: Exception) {
            }
        }
    }
}
