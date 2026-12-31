package com.yves.cleaningapp

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import org.json.JSONArray
import org.json.JSONObject

/** Een melding zoals de widget ze bewaart. */
data class WidgetMelding(val id: Long, val probleem: String, val locatie: String, val tijd: Long)

/** Bewaart de open meldingen voor de widget en haalt ze op. */
object WidgetData {
    private fun sp(c: Context) = c.applicationContext.getSharedPreferences("widget", Context.MODE_PRIVATE)

    fun bewaar(c: Context, lijst: List<Melding>) {
        val arr = JSONArray()
        lijst.filter { it.isOpen }.sortedByDescending { it.tijd }.forEach {
            arr.put(JSONObject().put("id", it.id).put("p", it.probleem).put("l", it.locatie).put("t", it.tijd))
        }
        sp(c).edit().putString("lijst", arr.toString()).apply()
    }

    fun lees(c: Context): List<WidgetMelding> = try {
        val arr = JSONArray(sp(c).getString("lijst", "[]"))
        (0 until arr.length()).map {
            val o = arr.getJSONObject(it)
            WidgetMelding(o.optLong("id"), o.optString("p"), o.optString("l"), o.optLong("t"))
        }
    } catch (_: Exception) {
        emptyList()
    }

    private fun verwijder(c: Context, id: Long) {
        val rest = lees(c).filter { it.id != id }
        val arr = JSONArray()
        rest.forEach { arr.put(JSONObject().put("id", it.id).put("p", it.probleem).put("l", it.locatie).put("t", it.tijd)) }
        sp(c).edit().putString("lijst", arr.toString()).apply()
    }

    /** Probeert de nieuwste stand op te halen; lukt dat niet, dan de bewaarde lijst. */
    suspend fun ververs(c: Context): List<WidgetMelding> {
        val prefs = Prefs(c)
        if (prefs.toegang == "Actief" && Auth.ingelogd) {
            try {
                bewaar(c, prefs.api().meldingen(alleenOpen = true, sinds = 0))
            } catch (_: Exception) {
            }
        }
        return lees(c)
    }

    suspend fun oplossen(c: Context, id: Long) {
        verwijder(c, id)
        MeldingenWidget().updateAll(c)
        try {
            Prefs(c).api().oplossen(id)
        } catch (_: Exception) {
        }
        MeldingenWidget().updateAll(c)
    }

    suspend fun bijwerken(c: Context) {
        try {
            MeldingenWidget().updateAll(c)
        } catch (_: Exception) {
        }
    }
}

val MeldingIdSleutel = ActionParameters.Key<Long>("melding_id")

/** Groen vinkje: melding opgelost. */
class OplossenActie : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val id = parameters[MeldingIdSleutel] ?: return
        WidgetData.oplossen(context, id)
    }
}

class VernieuwActie : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        MeldingenWidget().updateAll(context)
    }
}

class MeldingenWidget : GlanceAppWidget() {
    // De widget past zich aan aan de grootte die je kiest.
    override val sizeMode = SizeMode.Exact

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val lijst = WidgetData.ververs(context)
        val ingelogd = Prefs(context).toegang == "Actief"
        val aan = Prefs(context).aan("c.nfc")   // onderdeel "NFC-tags en widget"
        provideContent { WidgetInhoud(if (aan) lijst else emptyList(), ingelogd, aan) }
    }
}

class MeldingenWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = MeldingenWidget()
}

private val donker = ColorProvider(Color(0xFF17202A))
private val grijs = ColorProvider(Color(0xFF56606B))
private val teal = ColorProvider(Color(0xFF0B6E78))

@Composable
private fun WidgetInhoud(lijst: List<WidgetMelding>, ingelogd: Boolean, aan: Boolean) {
    Column(
        GlanceModifier.fillMaxSize().background(Color(0xFFF5F6F7)).cornerRadius(18.dp).padding(12.dp),
    ) {
        Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (lijst.isEmpty()) "Cleaning" else Taal.s(R.string.widget_titel_open, lijst.size),
                style = TextStyle(fontWeight = FontWeight.Bold, fontSize = 16.sp, color = donker),
                modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity<MainActivity>()),
            )
            Image(
                ImageProvider(R.drawable.ic_widget_vernieuwen), contentDescription = Taal.s(R.string.vernieuwen),
                modifier = GlanceModifier.size(28.dp).padding(2.dp).clickable(actionRunCallback<VernieuwActie>()),
            )
        }
        Spacer(GlanceModifier.height(8.dp))
        when {
            !ingelogd -> Text(
                Taal.s(R.string.widget_inloggen),
                style = TextStyle(fontSize = 14.sp, color = grijs),
                modifier = GlanceModifier.clickable(actionStartActivity<MainActivity>()),
            )
            !aan -> Text(Taal.s(R.string.niet_actief), style = TextStyle(fontSize = 14.sp, color = grijs))
            lijst.isEmpty() -> Text(Taal.s(R.string.widget_leeg), style = TextStyle(fontSize = 14.sp, color = teal))
            else -> LazyColumn(GlanceModifier.fillMaxSize()) {
                items(lijst, itemId = { it.id }) { m -> WidgetRij(m) }
            }
        }
    }
}

@Composable
private fun WidgetRij(m: WidgetMelding) {
    Column(GlanceModifier.fillMaxWidth().padding(bottom = 6.dp)) {
        Row(
            GlanceModifier.fillMaxWidth().background(Color.White).cornerRadius(12.dp).padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(GlanceModifier.defaultWeight()) {
                Text(Taal.probleem(m.probleem).ifBlank { Taal.s(R.string.probleem) }, style = TextStyle(fontWeight = FontWeight.Bold, fontSize = 14.sp, color = donker), maxLines = 1)
                Text("${m.locatie} · ${geledenTekst(m.tijd)}", style = TextStyle(fontSize = 12.sp, color = grijs), maxLines = 2)
            }
            Spacer(GlanceModifier.width(6.dp))
            Box(contentAlignment = Alignment.Center) {
                Image(
                    ImageProvider(R.drawable.ic_widget_vinkje), contentDescription = Taal.s(R.string.opgelost),
                    modifier = GlanceModifier.size(34.dp).clickable(
                        actionRunCallback<OplossenActie>(actionParametersOf(MeldingIdSleutel to m.id)),
                    ),
                )
            }
            Spacer(GlanceModifier.width(6.dp))
            Image(
                ImageProvider(R.drawable.ic_widget_vraag), contentDescription = Taal.s(R.string.widget_details),
                modifier = GlanceModifier.size(34.dp).clickable(actionStartActivity<MainActivity>()),
            )
        }
    }
}
