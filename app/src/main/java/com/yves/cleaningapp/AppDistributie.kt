package com.yves.cleaningapp

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.google.firebase.FirebaseApp

/**
 * Updates via Firebase App Distribution.
 * Staat de app "App Tester" van Firebase op de telefoon, dan opent die meteen.
 * Anders opent de downloadpagina van App Distribution in de browser.
 */
object AppDistributie {

    private const val APP_TESTER = "dev.firebase.appdistribution"

    fun open(context: Context): Boolean {
        val tester = context.packageManager.getLaunchIntentForPackage(APP_TESTER)
        if (tester != null) {
            return start(context, tester)
        }
        val appId = runCatching { FirebaseApp.getInstance().options.applicationId }.getOrNull()
        val url = if (appId.isNullOrBlank()) "https://appdistribution.firebase.google.com/testerapps"
        else "https://appdistribution.firebase.google.com/testerapps/$appId"
        return start(context, Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    }

    private fun start(context: Context, intent: Intent): Boolean = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: Exception) {
        false
    }
}
