package com.yves.cleaningapp

import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** QR-codes maken en PDF's opslaan in Downloads. */
object QrPdf {

    private const val A4_B = 595
    private const val A4_H = 842
    private val TEAL = Color.rgb(11, 110, 120)
    private val GRIJS = Color.rgb(86, 96, 107)

    /** QR-code; met [logo] komt dat in het midden (extra foutcorrectie zodat hij toch scant). */
    fun qr(tekst: String, grootte: Int = 600, logo: Bitmap? = null, kleur: Int = Color.BLACK): Bitmap {
        val hints = mapOf(
            EncodeHintType.MARGIN to 1,
            EncodeHintType.ERROR_CORRECTION to if (logo != null) ErrorCorrectionLevel.H else ErrorCorrectionLevel.M,
            EncodeHintType.CHARACTER_SET to "UTF-8",
        )
        val m = QRCodeWriter().encode(tekst, BarcodeFormat.QR_CODE, grootte, grootte, hints)
        val px = IntArray(grootte * grootte)
        for (y in 0 until grootte) {
            for (x in 0 until grootte) {
                px[y * grootte + x] = if (m.get(x, y)) kleur else Color.WHITE
            }
        }
        val bmp = Bitmap.createBitmap(px, grootte, grootte, Bitmap.Config.ARGB_8888)
        if (logo == null) return bmp
        val uit = bmp.copy(Bitmap.Config.ARGB_8888, true)
        val c = Canvas(uit)
        val lw = grootte * 0.30f
        val lh = lw * logo.height / logo.width
        val vak = RectF((grootte - lw) / 2f - grootte * 0.025f, (grootte - lh) / 2f - grootte * 0.02f,
            (grootte + lw) / 2f + grootte * 0.025f, (grootte + lh) / 2f + grootte * 0.02f)
        c.drawRoundRect(vak, grootte * 0.02f, grootte * 0.02f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE })
        c.drawBitmap(logo, null, RectF((grootte - lw) / 2f, (grootte - lh) / 2f, (grootte + lw) / 2f, (grootte + lh) / 2f),
            Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
        return uit
    }

    private fun tekst(
        c: Canvas, s: String, midden: Float, boven: Float, breedte: Int,
        grootte: Float, vet: Boolean, kleur: Int = Color.BLACK, maxRegels: Int = Int.MAX_VALUE,
    ): Float {
        val p = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = grootte
            color = kleur
            typeface = if (vet) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        }
        val l = StaticLayout.Builder.obtain(s, 0, s.length, p, breedte)
            .setAlignment(Layout.Alignment.ALIGN_CENTER)
            .setMaxLines(maxRegels)
            .setEllipsize(TextUtils.TruncateAt.END)
            .build()
        c.save()
        c.translate(midden - breedte / 2f, boven)
        l.draw(c)
        c.restore()
        return boven + l.height
    }

    private val scherp = Paint().apply { isFilterBitmap = false; isAntiAlias = false }

    private fun stickerLogos(
        canvas: Canvas, duracell: Bitmap?, sodexo: Bitmap?,
        links: Float, rechts: Float, middenY: Float, maxBreedte: Float, maxHoogte: Float,
    ) {
        fun teken(logo: Bitmap, anker: Float, rechtsUitlijnen: Boolean, verf: Paint) {
            val schaal = minOf(maxBreedte / logo.width, maxHoogte / logo.height)
            val breedte = logo.width * schaal
            val hoogte = logo.height * schaal
            val x = if (rechtsUitlijnen) anker - breedte else anker
            canvas.drawBitmap(logo, null, RectF(x, middenY - hoogte / 2, x + breedte, middenY + hoogte / 2), verf)
        }
        duracell?.let {
            val verf = Paint(Paint.FILTER_BITMAP_FLAG).apply {
                colorFilter = PorterDuffColorFilter(Color.BLACK, PorterDuff.Mode.SRC_IN)
            }
            teken(it, links, false, verf)
        }
        sodexo?.let {
            val verf = Paint(Paint.FILTER_BITMAP_FLAG)   // Sodexo-logo in kleur, de rest zwart
            if (duracell == null) {
                // alleen Sodexo: mooi in het midden
                val schaal = minOf(maxBreedte / it.width, maxHoogte / it.height)
                val b = it.width * schaal; val h = it.height * schaal; val mid = (links + rechts) / 2f
                canvas.drawBitmap(it, null, RectF(mid - b / 2, middenY - h / 2, mid + b / 2, middenY + h / 2), verf)
            } else {
                teken(it, rechts, true, verf)
            }
        }
    }

    /**
     * Stickers met QR-code. [groot] = één grote sticker per blad, anders 2 per A4 (formaat A6) om te knippen.
     * [items] = (naam, link, soort). De QR-code en beide logo's worden in zwart-wit afgedrukt.
     */
    fun stickers(
        items: List<Triple<String, String, QrSoort>>,
        groot: Boolean,
        duracellLogo: Bitmap?,
        sodexoLogo: Bitmap?,
    ): PdfDocument {
        val doc = PdfDocument()
        val vol = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK }
        if (groot) {
            items.forEachIndexed { i, (naam, link, soort) ->
                val pagina = doc.startPage(PdfDocument.PageInfo.Builder(A4_B, A4_H, i + 1).create())
                val c = pagina.canvas
                val rand = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 6f; color = Color.BLACK }
                c.drawRoundRect(RectF(50f, 60f, A4_B - 50f, A4_H - 60f), 28f, 28f, rand)
                c.drawRoundRect(RectF(50f, 60f, A4_B - 50f, 150f), 28f, 28f, vol)
                c.drawRect(50f, 120f, A4_B - 50f, 150f, vol)
                tekst(c, soort.stickerTitel, A4_B / 2f, 84f, 460, 32f, true, Color.WHITE)
                c.drawBitmap(qr(link, 720), null, RectF(117f, 185f, 478f, 546f), scherp)
                val y = tekst(c, naam, A4_B / 2f, 566f, 460, 24f, true, maxRegels = 2)
                tekst(c, soort.stickerTekst, A4_B / 2f, y + 8f, 460, 17f, false)
                tekst(c, "Geen app nodig – richt gewoon je camera op de code", A4_B / 2f, A4_H - 154f, 460, 13f, false)
                stickerLogos(c, duracellLogo, sodexoLogo, 73f, A4_B - 73f, A4_H - 99f, 162f, 39f)
                doc.finishPage(pagina)
            }
        } else {
            // 2 stickers per A4 (elk ongeveer A6, iets kleiner) met snijlijnen: makkelijk te knippen
            val sb = 280f; val sh = 396f
            val x = (A4_B - sb) / 2f
            val ys = floatArrayOf(14f, A4_H - 14f - sh)
            val snijlijn = Paint().apply {
                style = Paint.Style.STROKE; strokeWidth = 0.8f; color = Color.GRAY
                pathEffect = DashPathEffect(floatArrayOf(5f, 4f), 0f)
            }
            items.chunked(2).forEachIndexed { p, groep ->
                val pagina = doc.startPage(PdfDocument.PageInfo.Builder(A4_B, A4_H, p + 1).create())
                val c = pagina.canvas
                // snijlijnen over de hele breedte en hoogte
                c.drawLine(0f, A4_H / 2f, A4_B.toFloat(), A4_H / 2f, snijlijn)
                c.drawLine(x - 8f, 0f, x - 8f, A4_H.toFloat(), snijlijn)
                c.drawLine(x + sb + 8f, 0f, x + sb + 8f, A4_H.toFloat(), snijlijn)
                groep.forEachIndexed { i, (naam, link, soort) ->
                    val y = ys[i]
                    val rand = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 4f; color = Color.BLACK }
                    c.drawRoundRect(RectF(x, y, x + sb, y + sh), 16f, 16f, rand)
                    c.drawRoundRect(RectF(x, y, x + sb, y + 52f), 16f, 16f, vol)
                    c.drawRect(x, y + 30f, x + sb, y + 52f, vol)
                    val mid = x + sb / 2f
                    tekst(c, soort.stickerTitel, mid, y + 13f, (sb - 20).toInt(), 21f, true, Color.WHITE)
                    val q = 200f
                    c.drawBitmap(qr(link, 600), null, RectF(mid - q / 2, y + 66f, mid + q / 2, y + 66f + q), scherp)
                    val y2 = tekst(c, naam, mid, y + 276f, (sb - 24).toInt(), 15f, true, maxRegels = 2)
                    tekst(c, soort.stickerTekst, mid, y2 + 5f, (sb - 24).toInt(), 10.5f, false)
                    stickerLogos(c, duracellLogo, sodexoLogo, x + 14f, x + sb - 14f, y + sh - 24f, 94f, 25f)
                }
                doc.finishPage(pagina)
            }
        }
        return doc
    }

    /**
     * Sticker voor de overzichts-QR (bv. in het bureau): het cleaning-team scant hem
     * en ziet meteen alle open meldingen in de app.
     */
    fun overzichtSticker(link: String, sodexoLogo: Bitmap?): PdfDocument {
        val doc = PdfDocument()
        val vol = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK }
        val pagina = doc.startPage(PdfDocument.PageInfo.Builder(A4_B, A4_H, 1).create())
        val c = pagina.canvas
        val rand = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 6f; color = Color.BLACK }
        c.drawRoundRect(RectF(50f, 60f, A4_B - 50f, A4_H - 60f), 28f, 28f, rand)
        c.drawRoundRect(RectF(50f, 60f, A4_B - 50f, 150f), 28f, 28f, vol)
        c.drawRect(50f, 120f, A4_B - 50f, 150f, vol)
        tekst(c, "Openstaande meldingen", A4_B / 2f, 84f, 460, 30f, true, Color.WHITE)
        c.drawBitmap(qr(link, 720), null, RectF(117f, 185f, 478f, 546f), scherp)
        val y = tekst(c, "Cleaning-team: scan mij", A4_B / 2f, 566f, 460, 24f, true)
        tekst(
            c, "Je ziet meteen wat er binnengekomen is. Tik op Opgelost als het in orde is: je naam wordt automatisch bewaard.",
            A4_B / 2f, y + 8f, 440, 16f, false,
        )
        tekst(c, "Werkt met de Cleaning app (ingelogd)", A4_B / 2f, A4_H - 154f, 460, 13f, false, GRIJS)
        stickerLogos(c, null, sodexoLogo, 73f, A4_B - 73f, A4_H - 99f, 162f, 39f)
        doc.finishPage(pagina)
        return doc
    }

    /** Lijst van meldingen als PDF (voor het archief). */
    fun archief(meldingen: List<Melding>, titel: String): PdfDocument {
        val doc = PdfDocument()
        val fmt = SimpleDateFormat("d MMM yyyy HH:mm", Locale.forLanguageTag("nl-BE"))
        var paginaNr = 1
        var pagina = doc.startPage(PdfDocument.PageInfo.Builder(A4_B, A4_H, paginaNr).create())
        var c = pagina.canvas
        val x0 = 40f
        val breedte = A4_B - 80
        var y = 40f
        y = links(c, titel, x0, y, breedte, 18f, true, Color.BLACK) + 4f
        val blij = meldingen.count { it.isPositief }
        y = links(c, "$blij tevreden · ${meldingen.size - blij} problemen · gemaakt op ${fmt.format(Date())}",
            x0, y, breedte, 10f, false, GRIJS) + 14f

        for (m in meldingen) {
            val kop = "${fmt.format(Date(m.tijd))}   ${if (m.isPositief) "☺ Alles in orde" else "☹ ${m.probleem}"}"
            val details = buildList {
                add(m.locatie)
                val wie = listOf(m.naam, m.internNr.takeIf { it.isNotBlank() }?.let { "nr $it" } ?: "", m.telefoon)
                    .filter { it.isNotBlank() }.joinToString(" · ")
                if (wie.isNotBlank()) add(wie)
                if (m.opmerking.isNotBlank()) add("\"${m.opmerking}\"")
                if (m.status == "Opgelost") add("Opgelost door ${m.opgelostDoor} op ${fmt.format(Date(m.opgelostOp))}")
            }.joinToString("\n")
            if (y > A4_H - 110) {
                doc.finishPage(pagina)
                paginaNr++
                pagina = doc.startPage(PdfDocument.PageInfo.Builder(A4_B, A4_H, paginaNr).create())
                c = pagina.canvas
                y = 40f
            }
            y = links(c, kop, x0, y, breedte, 11f, true, if (m.isPositief) Color.rgb(27, 107, 74) else Color.rgb(180, 35, 24))
            y = links(c, details, x0, y + 2f, breedte, 10f, false, Color.DKGRAY) + 10f
        }
        doc.finishPage(pagina)
        return doc
    }

    /** Registraties als tabel, zoals de papieren lijst (A4 liggend). */
    fun registraties(lijst: List<Registratie>, titel: String, sodexoLogo: Bitmap?): PdfDocument {
        val doc = PdfDocument()
        val b = A4_H; val h = A4_B        // liggend
        val rood = Color.rgb(198, 40, 40)
        val dagF = SimpleDateFormat("EEE d/MM", Locale.forLanguageTag("nl-BE"))
        val uurF = SimpleDateFormat("HH:mm", Locale.forLanguageTag("nl-BE"))
        val x0 = 30f
        val kol = floatArrayOf(70f, 46f, 140f, 190f) + FloatArray(REG_TAKEN.size) { 56f }
        val lijn = Paint().apply { color = Color.rgb(200, 205, 210); strokeWidth = 0.7f }
        val kopVlak = Paint().apply { color = Color.rgb(238, 240, 242) }
        val rijH = 22f
        var nr = 0
        var pagina: PdfDocument.Page? = null
        var y = 0f

        fun nieuwePagina() {
            pagina?.let { doc.finishPage(it) }
            nr++
            val p = doc.startPage(PdfDocument.PageInfo.Builder(b, h, nr).create())
            pagina = p
            val c = p.canvas
            Paint().apply { color = rood }.let { c.drawRect(0f, 0f, b.toFloat(), 8f, it) }
            links(c, titel, x0, 22f, 600, 17f, true, Color.BLACK)
            links(c, "${lijst.size} registraties · gemaakt op ${SimpleDateFormat("d MMM yyyy HH:mm", Locale.forLanguageTag("nl-BE")).format(Date())} · blad $nr",
                x0, 46f, 600, 9f, false, GRIJS)
            if (sodexoLogo != null) {
                val lh = 30f; val lw = lh * sodexoLogo.width / sodexoLogo.height
                c.drawBitmap(sodexoLogo, null, RectF(b - 30f - lw, 18f, b - 30f, 18f + lh), Paint(Paint.FILTER_BITMAP_FLAG))
            }
            y = 70f
            c.drawRect(x0, y, x0 + kol.sum(), y + 28f, kopVlak)
            val koppen = listOf("Datum", "Uur", "Naam", "Locatie") + REG_TAKEN.map { it.second }
            var x = x0
            koppen.forEachIndexed { i, k ->
                if (i < 4) links(c, k, x + 4f, y + 8f, kol[i].toInt() - 6, 9f, true, Color.BLACK)
                else tekst(c, k, x + kol[i] / 2f, y + 3f, kol[i].toInt() - 4, 8.5f, true, Color.BLACK)
                x += kol[i]
            }
            y += 28f
            c.drawLine(x0, y, x0 + kol.sum(), y, lijn)
        }

        nieuwePagina()
        for (r in lijst) {
            if (y + rijH > h - 30f) nieuwePagina()
            val c = pagina!!.canvas
            val cellen = listOf(dagF.format(Date(r.tijd)), uurF.format(Date(r.tijd)), r.naam, r.locatie)
            var x = x0
            cellen.forEachIndexed { i, t ->
                val kort = TextUtils.ellipsize(t, TextPaint().apply { textSize = 9.5f }, kol[i] - 8f, TextUtils.TruncateAt.END).toString()
                links(c, kort, x + 4f, y + 6f, kol[i].toInt() - 6, 9.5f, false, Color.BLACK)
                x += kol[i]
            }
            REG_TAKEN.forEachIndexed { j, (k, _) ->
                val i = 4 + j
                if (k in r.taken) tekst(c, "✓", x + kol[i] / 2f, y + 3f, kol[i].toInt(), 13f, true, Color.rgb(15, 118, 110))
                x += kol[i]
            }
            y += rijH
            c.drawLine(x0, y, x0 + kol.sum(), y, lijn)
        }
        pagina?.let { doc.finishPage(it) }
        return doc
    }

    private fun links(
        c: Canvas, s: String, x: Float, y: Float, breedte: Int,
        grootte: Float, vet: Boolean, kleur: Int,
    ): Float {
        val p = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = grootte; color = kleur
            typeface = if (vet) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        }
        val l = StaticLayout.Builder.obtain(s, 0, s.length, p, breedte).build()
        c.save(); c.translate(x, y); l.draw(c); c.restore()
        return y + l.height
    }

    /** Bewaart de PDF in de map Downloads en geeft de link terug. */
    fun bewaar(context: Context, doc: PdfDocument, naam: String): Uri {
        val bestand = naam.replace(Regex("[^A-Za-z0-9 _-]"), "_").trim().take(60) + ".pdf"
        val r = context.contentResolver
        val v = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, bestand)
            put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf")
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        try {
            val uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v)
                ?: throw IOException("Kon de PDF niet opslaan")
            val stroom = r.openOutputStream(uri) ?: throw IOException("Kon de PDF niet opslaan")
            stroom.use { doc.writeTo(it) }
            v.clear()
            v.put(MediaStore.MediaColumns.IS_PENDING, 0)
            r.update(uri, v, null, null)
            return uri
        } finally {
            doc.close()
        }
    }

    fun open(context: Context, uri: Uri) {
        val i = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/pdf")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(i)
        } catch (_: ActivityNotFoundException) {
        }
    }
}
