package com.yves.cleaningapp

import androidx.compose.ui.graphics.Color

/**
 * De soorten QR-codes, elk met een eigen kleur en eigen scanpagina.
 * [label], [ruimtes], [stickerTitel] en [stickerTekst] blijven Nederlands: ze gaan naar de Sheet en op de sticker.
 * [labelRes] en [ruimteLabelRes] zijn de teksten op het scherm, in de taal van de app.
 */
enum class QrSoort(
    val code: String,
    val label: String,
    val kleurInt: Int,
    val ruimtes: List<String>,
    val ruimteLabel: String,
    val plaatsen: List<String>,
    val stickerTitel: String,
    val stickerTekst: String,
    @androidx.annotation.StringRes val labelRes: Int,
    @androidx.annotation.StringRes val ruimteLabelRes: Int,
) {
    Sanitair(
        "Sanitair", "Sanitaire blokken", 0xFF1B8A4B.toInt(),
        listOf("WC dames", "WC heren", "Douche"), "Welke ruimte? (bv. WC productie)",
        listOf("Wasbak", "Toilet", "Ingang"),
        "Scan mij", "Bij een probleem of een compliment", R.string.soort_sanitair, R.string.ruimte_sanitair,
    ),
    Registratie(
        "Registratie", "Registratie", 0xFFC62828.toInt(),
        listOf("WC dames", "WC heren", "Douche"), "Welke ruimte? (bv. WC productie)",
        listOf("Ingang", "Deur"),
        "Registratie Sodexo", "Kuisploeg: scan na het kuisen en vink aan wat je gedaan hebt", R.string.soort_registratie, R.string.ruimte_sanitair,
    ),
    Vergaderzaal(
        "Vergaderzaal", "Vergaderzalen", 0xFF1E5BB8.toInt(),
        emptyList(), "Naam van de vergaderzaal (bv. Zaal Brussel)",
        listOf("Deur", "Tafel"),
        "Scan mij", "Vergaderzaal niet in orde? Laat het ons weten", R.string.soort_vergaderzaal, R.string.ruimte_vergaderzaal,
    ),
    Bureau(
        "Bureau", "Bureau's", 0xFF17202A.toInt(),
        emptyList(), "Welk bureau? (bv. Bureau HR)",
        listOf("Deur", "Bureau"),
        "Scan mij", "Bureau niet in orde? Laat het ons weten", R.string.soort_bureau, R.string.ruimte_bureau,
    ),
    Douche(
        "Douche", "Douches", 0xFF0E7490.toInt(),
        listOf("Douche dames", "Douche heren"), "Welke douche? (bv. Douche heren productie)",
        listOf("Ingang", "Deur"),
        "Scan mij", "Papier op, zeep op of vuil? Laat het ons weten", R.string.soort_douche, R.string.ruimte_douche,
    ),
    ;

    val kleur: Color get() = Color(kleurInt)

    companion object {
        fun van(code: String): QrSoort = entries.firstOrNull { it.code.equals(code, true) } ?: Sanitair
    }
}

/** De 8 kleuren om uit te kiezen (alleen voor het scherm; afdrukken blijft zwart). Naam = tekst in de taal van de app. */
val KLEURPALET: List<Pair<Int, Int>> = listOf(
    R.string.kleur_groen to 0xFF1B8A4B.toInt(), R.string.kleur_blauw to 0xFF1E5BB8.toInt(), R.string.kleur_rood to 0xFFC62828.toInt(),
    R.string.kleur_oranje to 0xFFE8590C.toInt(), R.string.kleur_paars to 0xFF6D3FB5.toInt(), R.string.kleur_roze to 0xFFC2185B.toInt(),
    R.string.kleur_bruin to 0xFF795548.toInt(), R.string.kleur_zwart to 0xFF17202A.toInt(),
)

fun kleurHex(k: Int) = String.format("#%06X", 0xFFFFFF and k)
fun kleurUitHex(h: String): Int? = try { if (h.isBlank()) null else android.graphics.Color.parseColor(h) } catch (_: Exception) { null }
