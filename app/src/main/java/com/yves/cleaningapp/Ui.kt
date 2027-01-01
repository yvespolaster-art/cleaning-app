package com.yves.cleaningapp

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SentimentDissatisfied
import androidx.compose.material.icons.filled.SentimentSatisfied
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.FactCheck
import androidx.compose.material.icons.outlined.Warehouse
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

val Teal = Color(0xFF0B6E78)
val Groen = Color(0xFF22A06B)
val Oranje = Color(0xFFE8590C)
val Rood = Color(0xFFB42318)
val Grijs = Color(0xFF56606B)
val Achtergrond = Color(0xFFF5F6F7)

@Composable
fun CleaningTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = Teal,
            onPrimary = Color.White,
            primaryContainer = Color(0xFFCCFBF1),
            onPrimaryContainer = Color(0xFF134E4A),
            secondaryContainer = Color(0xFFCCFBF1),
            onSecondaryContainer = Color(0xFF134E4A),
            background = Achtergrond,
            surface = Color.White,
        ),
        content = content,
    )
}

/** [sleutel] blijft Nederlands (zo kiest de app het scherm); [label] is de tekst in de gekozen taal. */
private data class Tab(val sleutel: String, @androidx.annotation.StringRes val label: Int, val icoon: ImageVector)

private val tabs = listOf(
    Tab("Meldingen", R.string.tab_meldingen, Icons.AutoMirrored.Filled.List),
    Tab("Archief", R.string.tab_archief, Icons.Outlined.Inventory2),
    Tab("Registratie", R.string.tab_registratie, Icons.Outlined.FactCheck),
    Tab("Magazijn", R.string.tab_magazijn, Icons.Outlined.Warehouse),
    Tab("QR", R.string.tab_qr, Icons.Outlined.QrCode2),
    Tab("Instellingen", R.string.tab_instellingen, Icons.Outlined.Settings),
)

@Composable
fun App(vm: AppViewModel = viewModel()) {
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(Unit) { vm.opstart() }
    LaunchedEffect(vm.fout) {
        vm.fout?.let { snackbar.showSnackbar(it, withDismissAction = true); vm.fout = null }
    }
    LaunchedEffect(vm.bericht) {
        vm.bericht?.let { snackbar.showSnackbar(it); vm.bericht = null }
    }

    var tab by rememberSaveable { mutableIntStateOf(0) }
    // Registratie-knop weg als de gebruiker ze niet mag zien, of als Registratie uit staat voor dit bedrijf (dashboard › Bedrijven)
    val aan = tabs.filter {
        when (it.sleutel) {
            "Registratie" -> vm.magRegistraties && QrSoort.Registratie.zichtbaar()
            "Magazijn" -> HuidigeSite.aan("c.voorraad")
            else -> true
        }
    }
    // Zes knoppen passen niet onderaan (zeker niet met grote letters): het archief staat dan onder de meldingen.
    val zichtbaar = if (aan.size > 5) aan.filter { it.sleutel != "Archief" } else aan
    // Verdwijnt of verschijnt er een knop, dan blijf je op je scherm; is dat scherm zelf weg, dan naar Meldingen.
    val sleutels = zichtbaar.map { it.sleutel }
    var vorige by remember { mutableStateOf(sleutels) }
    if (vorige != sleutels) {
        tab = sleutels.indexOf(vorige.getOrNull(tab)).coerceAtLeast(0)
        vorige = sleutels
    }
    if (tab > zichtbaar.lastIndex) tab = 0
    var archiefOpen by rememberSaveable { mutableStateOf(false) }
    // Overzichts-QR gescand: meteen naar de open meldingen en vers ophalen
    var linkVerwerkt by rememberSaveable { mutableIntStateOf(0) }
    LaunchedEffect(Link.naarMeldingen) {
        if (Link.naarMeldingen != linkVerwerkt) {
            linkVerwerkt = Link.naarMeldingen
            tab = 0
            if (vm.toegang == "Actief") vm.laadMeldingen()
        }
    }

    Scaffold(
        containerColor = Achtergrond,
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            if (vm.toegang == "Actief") {
                NavigationBar(containerColor = Color.White) {
                    zichtbaar.forEachIndexed { i, t ->
                        NavigationBarItem(
                            selected = tab == i,
                            onClick = { tab = i; archiefOpen = false },
                            icon = { Icon(t.icoon, contentDescription = null) },
                            // Vijf knoppen: het woord groeit hier niet mee met grote letters, anders valt het einde weg.
                            label = { Text(stringResource(t.label), fontSize = (11f / androidx.compose.ui.platform.LocalDensity.current.fontScale.coerceAtLeast(1f)).sp, letterSpacing = 0.sp, maxLines = 1) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = Teal,
                                selectedTextColor = Teal,
                                indicatorColor = Color.Transparent,
                                unselectedIconColor = Grijs,
                                unselectedTextColor = Grijs,
                            ),
                        )
                    }
                }
            }
        },
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            vm.update?.let { UpdateBalk(it, vm.updateBezig, vm::installeerUpdate, vm::updateNietNu) }
            Box(Modifier.weight(1f)) {
                if (vm.toegang != "Actief") {
                    LoginScreen(vm)
                } else {
                    when (zichtbaar[tab].sleutel) {
                        "Meldingen" -> if (archiefOpen && zichtbaar.size < aan.size) {
                            androidx.activity.compose.BackHandler { archiefOpen = false }
                            ArchiefScreen(vm)
                        } else MeldingenScreen(vm, if (zichtbaar.size < aan.size) ({ archiefOpen = true }) else null)
                        "Archief" -> ArchiefScreen(vm)
                        "Registratie" -> RegistratieScreen(vm)
                        "Magazijn" -> MagazijnScreen(vm)
                        "QR" -> LocatiesScreen(vm)
                        else -> InstellingenScreen(vm)
                    }
                }
            }
        }
    }
}

@Composable
private fun UpdateBalk(u: Updater.Update, bezig: Boolean, installeer: () -> Unit, nietNu: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().background(Color(0xFFCCFBF1)).padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.SystemUpdate, contentDescription = null, tint = Teal)
        Spacer(Modifier.width(10.dp))
        val tekst = if (u.aanmelden) stringResource(R.string.update_aanzetten_balk)
        else stringResource(R.string.update_nieuw, Updater.naam(u.versie))
        Text(tekst, Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        if (bezig) {
            CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
        } else {
            if (u.aanmelden) TextButton(onClick = nietNu) { Text(stringResource(R.string.niet_nu)) }
            Button(onClick = installeer, contentPadding = PaddingValues(horizontal = 14.dp)) {
                Text(stringResource(if (u.aanmelden) R.string.aanzetten else R.string.installeren))
            }
        }
    }
}

/* ---------- Gedeelde bouwstenen ---------- */

/** Welke site bovenaan elk scherm staat (bv. "Duracell Aarschot"); komt van de server bij het inloggen. */
object HuidigeSite {
    var naam by mutableStateOf("")
    /** Meerdere sites zichtbaar: dan staat de site ook bij elke melding. */
    var meerdere by mutableStateOf(false)
    /** Code + naam van elke site van deze gebruiker (voor Instellingen). */
    var sites by mutableStateOf<List<Pair<String, String>>>(emptyList())
    /** Soorten QR-codes die voor dit bedrijf uit staan (in te stellen in het dashboard › Bedrijven). */
    var soortenUit by mutableStateOf<List<String>>(emptyList())
    /** Onderdelen die uit staan (dashboard › Aan/uit). */
    var uit by mutableStateOf<List<String>>(emptyList())
    fun aan(onderdeel: String): Boolean = onderdeel !in uit
    /** basic, pro of unlimited; leeg = niet tonen. */
    var pakket by mutableStateOf("")
    /** Al aangevraagd hoger pakket, of leeg. */
    var upgrade by mutableStateOf("")
    var magUpgrade by mutableStateOf(false)
}

/** Staat deze soort QR-code aan voor het bedrijf van deze gebruiker? */
fun QrSoort.zichtbaar(): Boolean = code !in HuidigeSite.soortenUit

@Composable
fun Kop(titel: String, bezig: Boolean = false, onVernieuw: (() -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(
                listOf("Cleaning Melding", HuidigeSite.naam).filter { it.isNotBlank() }.joinToString(" · "),
                fontSize = 13.sp, color = Grijs, fontWeight = FontWeight.Medium, maxLines = 1,
                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
            )
            Text(titel, fontSize = 28.sp, fontWeight = FontWeight.Bold)
        }
        if (bezig) {
            CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
        } else if (onVernieuw != null) {
            IconButton(onClick = onVernieuw) { Icon(Icons.Filled.Refresh, contentDescription = stringResource(R.string.vernieuwen)) }
        }
    }
}

@Composable
fun Kaart(
    modifier: Modifier = Modifier,
    kleur: Color = Color.White,
    inhoud: @Composable ColumnScope.() -> Unit,
) {
    Surface(modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp), color = kleur, shadowElevation = 1.dp) {
        Column(
            Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            content = inhoud,
        )
    }
}

@Composable
fun SectieTitel(tekst: String) {
    Text(
        tekst.uppercase(), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Grijs,
        letterSpacing = 0.5.sp, modifier = Modifier.padding(top = 8.dp),
    )
}

@Composable
fun Gezicht(blij: Boolean, grootte: Dp = 22.dp) {
    Icon(
        if (blij) Icons.Filled.SentimentSatisfied else Icons.Filled.SentimentDissatisfied,
        contentDescription = stringResource(if (blij) R.string.gezicht_tevreden else R.string.gezicht_probleem),
        tint = if (blij) Groen else Oranje,
        modifier = Modifier.size(grootte),
    )
}

/* ---------- Hulpfuncties ---------- */

private val nl: Locale = Locale.forLanguageTag("nl-BE")

fun tijdTekst(ms: Long): String {
    if (ms <= 0) return ""
    val vandaag = ms >= startVanVandaag()
    return SimpleDateFormat(if (vandaag) "HH:mm" else "d MMM HH:mm", Taal.locale()).format(Date(ms))
}

fun datumTekst(ms: Long): String = SimpleDateFormat("EEEE d MMMM", Taal.locale()).format(Date(ms))

fun geledenTekst(ms: Long): String {
    val min = (System.currentTimeMillis() - ms) / 60_000
    return when {
        min < 1 -> Taal.s(R.string.net_nu)
        min < 60 -> Taal.s(R.string.min_geleden, min.toInt())
        min < 24 * 60 -> Taal.s(R.string.uur_geleden, (min / 60).toInt())
        else -> Taal.s(R.string.dag_geleden, (min / (24 * 60)).toInt())
    }
}

fun groet(): String = when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
    in 5..11 -> Taal.s(R.string.groet_morgen)
    in 12..17 -> Taal.s(R.string.groet_dag)
    in 18..22 -> Taal.s(R.string.groet_avond)
    else -> Taal.s(R.string.groet_nacht)
}

/** "Cleaning" in donker en "Melding" in teal, zoals in het logo. */
@Composable
fun Woordmerk(grootte: androidx.compose.ui.unit.TextUnit = 26.sp) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Cleaning ", fontSize = grootte, fontWeight = FontWeight.Bold, color = Color(0xFF12292B))
        Text("Melding", fontSize = grootte, fontWeight = FontWeight.Medium, color = Teal)
    }
}

/** Vuilbakje met bevestiging. [vraagTekst] = volledige zin, bv. "Deze melding wordt definitief verwijderd." */
@Composable
fun Vuilbak(vraagTekst: String, onBevestigd: () -> Unit) {
    var vraag by remember { mutableStateOf(false) }
    IconButton(onClick = { vraag = true }, modifier = Modifier.size(40.dp)) {
        Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.verwijderen), tint = Grijs)
    }
    if (vraag) {
        AlertDialog(
            onDismissRequest = { vraag = false },
            title = { Text(stringResource(R.string.verwijderen_vraag)) },
            text = { Text(vraagTekst) },
            confirmButton = {
                TextButton(onClick = { vraag = false; onBevestigd() }) {
                    Text(stringResource(R.string.verwijderen), color = Rood, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = { TextButton(onClick = { vraag = false }) { Text(stringResource(R.string.annuleren)) } },
        )
    }
}

fun startVanVandaag(): Long = Calendar.getInstance().apply {
    set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
}.timeInMillis

fun startVanMaand(maandenTerug: Int): Long = Calendar.getInstance().apply {
    add(Calendar.MONTH, -maandenTerug)
    set(Calendar.DAY_OF_MONTH, 1)
    set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
}.timeInMillis

fun bel(context: Context, nummer: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(nummer.trim()))))
    } catch (_: ActivityNotFoundException) {
    }
}

fun openLink(context: Context, url: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    } catch (_: ActivityNotFoundException) {
    }
}

/** Maandag 00:00 van de week waarin [ms] valt. */
fun maandagVan(ms: Long): Long = Calendar.getInstance().apply {
    timeInMillis = ms
    set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    val terug = (get(Calendar.DAY_OF_WEEK) + 5) % 7   // maandag = 0
    add(Calendar.DAY_OF_YEAR, -terug)
}.timeInMillis

fun weekNummer(ms: Long): Int = Calendar.getInstance(java.util.Locale.forLanguageTag("nl-BE")).apply {
    firstDayOfWeek = Calendar.MONDAY; minimalDaysInFirstWeek = 4; timeInMillis = ms
}.get(Calendar.WEEK_OF_YEAR)

/** Bv. "week 49 · 30 nov – 6 dec 2026" */
/** [nederlands] = true voor de PDF (blijft Nederlands), anders in de taal van de app. */
fun weekTekst(maandag: Long, nederlands: Boolean = false): String {
    val f = java.text.SimpleDateFormat("d MMM", if (nederlands) java.util.Locale.forLanguageTag("nl-BE") else Taal.locale())
    val zondag = maandag + 6L * 86_400_000L + 3_600_000L
    val jaar = Calendar.getInstance().apply { timeInMillis = zondag }.get(Calendar.YEAR)
    if (nederlands) return "week ${weekNummer(maandag)} · ${f.format(java.util.Date(maandag))} – ${f.format(java.util.Date(zondag))} $jaar"
    return Taal.s(R.string.week_tekst, weekNummer(maandag), f.format(java.util.Date(maandag)), f.format(java.util.Date(zondag)), jaar)
}
