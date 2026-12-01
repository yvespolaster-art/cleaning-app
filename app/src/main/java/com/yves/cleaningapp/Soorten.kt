package com.yves.cleaningapp

import androidx.compose.ui.graphics.Color

/** De soorten QR-codes, elk met een eigen kleur en eigen scanpagina. */
enum class QrSoort(
    val code: String,
    val label: String,
    val kleurInt: Int,
    val ruimtes: List<String>,
    val ruimteLabel: String,
    val plaatsen: List<String>,
    val stickerTitel: String,
    val stickerTekst: String,
) {
    Sanitair(
        "Sanitair", "Sanitaire blokken", 0xFF1B8A4B.toInt(),
        listOf("WC dames", "WC heren", "Douche"), "Welke ruimte? (bv. WC productie)",
        listOf("Wasbak", "Toilet", "Ingang"),
        "Scan mij", "Bij een probleem of een compliment",
    ),
    Registratie(
        "Registratie", "Registratie", 0xFFC62828.toInt(),
        listOf("WC dames", "WC heren", "Douche"), "Welke ruimte? (bv. WC productie)",
        listOf("Ingang", "Deur"),
        "Registratie Sodexo", "Kuisploeg: scan na het kuisen en vink aan wat je gedaan hebt",
    ),
    Vergaderzaal(
        "Vergaderzaal", "Vergaderzalen", 0xFF1E5BB8.toInt(),
        emptyList(), "Naam van de vergaderzaal (bv. Zaal Brussel)",
        listOf("Deur", "Tafel"),
        "Scan mij", "Vergaderzaal niet in orde? Laat het ons weten",
    ),
    Bureau(
        "Bureau", "Bureau's", 0xFF17202A.toInt(),
        emptyList(), "Welk bureau? (bv. Bureau HR)",
        listOf("Deur", "Bureau"),
        "Scan mij", "Bureau niet in orde? Laat het ons weten",
    ),
    ;

    val kleur: Color get() = Color(kleurInt)

    companion object {
        fun van(code: String): QrSoort = entries.firstOrNull { it.code.equals(code, true) } ?: Sanitair
    }
}
