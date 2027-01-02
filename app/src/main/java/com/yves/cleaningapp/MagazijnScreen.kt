package com.yves.cleaningapp

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject
import java.util.UUID

/** Een product in het magazijn. [aantal] = null: nog niet geteld. [stand]: tellen, weinig, bijna of orde (berekend door het script). */
data class MagazijnProduct(
    val id: String, val naam: String, val soort: String, val eenheid: String,
    val minimum: Double, val aantal: Double?, val stand: String,
)

/** Een regel op de bestellijst: een product onder het minimum, of iets wat iemand zelf toevoegde. */
data class BestelRegel(
    val id: String, val isProduct: Boolean, val tekst: String, val aantal: Double?, val eenheid: String,
    val nu: Double?, val minimum: Double?,
)

data class Magazijn(
    val site: String, val siteNaam: String, val beheer: Boolean,
    val producten: List<MagazijnProduct>, val bestellijst: List<BestelRegel>, val sites: List<Pair<String, String>>,
)

private fun JSONObject.getal(k: String): Double? = if (isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }

fun magazijnUitJson(o: JSONObject): Magazijn {
    fun lijst(k: String) = o.optJSONArray(k)?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } } ?: emptyList()
    return Magazijn(
        o.optString("site"), o.optString("siteNaam"), o.optBoolean("beheer"),
        lijst("producten").map {
            MagazijnProduct(
                it.optString("id"), it.optString("naam"), it.optString("soort"), it.optString("eenheid"),
                it.getal("minimum") ?: 0.0, it.getal("aantal"), it.optString("stand"),
            )
        },
        lijst("bestellijst").map {
            BestelRegel(
                it.optString("id"), it.optBoolean("product"), it.optString("tekst"), it.getal("aantal"),
                it.optString("eenheid"), it.getal("nu"), it.getal("minimum"),
            )
        },
        lijst("sites").map { it.optString("code") to it.optString("naam") },
    )
}

/** 9.0 wordt "9", 4.5 wordt "4,5". */
fun getalTekst(n: Double): String =
    if (n == Math.floor(n)) n.toLong().toString() else n.toString().replace('.', ',')

private val ENKELVOUD = mapOf("rollen" to "rol", "flessen" to "fles", "bidons" to "bidon", "stuks" to "stuk", "dozen" to "doos", "pakken" to "pak", "zakken" to "zak")

/** "1 bidon", "3 flessen". De eenheid is vrije tekst van de beheerder en wordt niet vertaald. */
fun aantalTekst(n: Double, eenheid: String): String =
    (getalTekst(n) + " " + if (n == 1.0) ENKELVOUD[eenheid.lowercase()] ?: eenheid else eenheid).trim()

private val ICOON = mapOf("papier" to "🧻", "zeep" to "🧴", "handdoek" to "🧻", "zak" to "🗑️", "reiniger" to "🧽", "ander" to "📦")
private val SOORT_TEKST = listOf(
    "papier" to R.string.mag_soort_papier, "zeep" to R.string.mag_soort_zeep, "handdoek" to R.string.mag_soort_handdoek,
    "zak" to R.string.mag_soort_zak, "reiniger" to R.string.mag_soort_reiniger, "ander" to R.string.mag_soort_ander,
)
private val ACTIES = listOf("erbij" to R.string.mag_erbij, "eraf" to R.string.mag_eraf, "tellen" to R.string.mag_tellen)

/** Deelbare tekst van de bestellijst. Blijft Nederlands, zoals alles wat de app buiten het scherm stuurt. */
fun bestellijstTekst(m: Magazijn): String = "Bestellijst " + m.siteNaam + "\n" + m.bestellijst.joinToString("\n") { r ->
    "- " + r.tekst + (r.aantal?.let { ": " + aantalTekst(it, r.eenheid) } ?: "")
}

@Composable
fun MagazijnScreen(vm: AppViewModel) {
    LaunchedEffect(Unit) { vm.laadMagazijn() }
    val m = vm.magazijn
    val context = LocalContext.current
    var bestel by rememberSaveable { mutableStateOf(false) }
    var actie by rememberSaveable { mutableStateOf("") }          // gekozen knop onderaan: wacht op een product
    var boekId by rememberSaveable { mutableStateOf("") }         // product waarvoor het boekingsscherm open staat
    var bewerk by remember { mutableStateOf<MagazijnProduct?>(null) }
    var nieuw by remember { mutableStateOf(false) }
    var geleverd by remember { mutableStateOf<BestelRegel?>(null) }
    var zelf by remember { mutableStateOf(false) }

    val boekProduct = m?.producten?.firstOrNull { it.id == boekId }
    if (m != null && boekProduct != null) {
        BackHandler { boekId = ""; actie = "" }
        Boeken(vm, m, boekProduct, actie.ifBlank { if (boekProduct.aantal == null) "tellen" else "eraf" }, { bewerk = boekProduct }) { boekId = ""; actie = "" }
    } else {
        Column(Modifier.fillMaxSize()) {
            LazyColumn(
                Modifier.weight(1f), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                item { Kop(stringResource(R.string.tab_magazijn), vm.bezig || vm.magazijnLaadt) { vm.laadMagazijn() } }
                if (m == null) {
                    if (!vm.magazijnLaadt) item { Leeg(stringResource(R.string.mag_niet_geladen)) }
                    return@LazyColumn
                }
                if (m.sites.size > 1) item { SiteKeuze(m) { actie = ""; vm.laadMagazijn(it) } }
                item { Schakelaar(bestel, m.bestellijst.size) { bestel = it; actie = "" } }
                if (!bestel) {
                    if (actie.isNotBlank()) item {
                        Text(
                            stringResource(R.string.mag_kies_product, stringResource(ACTIES.first { it.first == actie }.second)),
                            Modifier.fillMaxWidth().background(Color(0xFFFFF4E0), RoundedCornerShape(12.dp)).padding(14.dp), fontSize = 15.sp,
                        )
                    }
                    if (m.producten.isEmpty()) item {
                        Leeg(stringResource(if (m.beheer) R.string.mag_leeg_beheer else R.string.mag_leeg))
                        if (m.beheer) Button(
                            onClick = { vm.magazijnActie("standaard") }, enabled = !vm.bezig,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp), shape = RoundedCornerShape(12.dp),
                        ) { Text(stringResource(R.string.mag_standaard)) }
                    }
                    items(m.producten, key = { it.id }) { p -> ProductKaart(p) { boekId = p.id } }
                    if (m.beheer) item {
                        OutlinedButton(
                            onClick = { nieuw = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = RoundedCornerShape(12.dp),
                        ) { Text("+ " + stringResource(R.string.mag_product_nieuw)) }
                    }
                } else {
                    item { Text(stringResource(R.string.mag_bestel_uitleg), fontSize = 14.sp, color = Grijs) }
                    if (m.bestellijst.isEmpty()) item { Leeg(stringResource(R.string.mag_bestel_leeg)) }
                    items(m.bestellijst, key = { it.id }) { r -> BestelKaart(r, vm.bezig, { geleverd = r }) { vm.magazijnActie("bestelWeg", mapOf("id" to r.id)) } }
                    item {
                        OutlinedButton(
                            onClick = { zelf = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp), shape = RoundedCornerShape(12.dp),
                        ) { Text("+ " + stringResource(R.string.mag_zelf)) }
                    }
                    item {
                        Button(
                            onClick = {
                                val deel = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, bestellijstTekst(m))
                                context.startActivity(Intent.createChooser(deel, null))
                            },
                            enabled = m.bestellijst.isNotEmpty(),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp), shape = RoundedCornerShape(12.dp),
                        ) { Text(stringResource(R.string.mag_delen)) }
                    }
                    item {
                        Text(
                            stringResource(R.string.mag_geleverd_uitleg), fontSize = 13.sp, color = Grijs, textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
            if (m != null && !bestel && m.producten.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().padding(16.dp, 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ACTIES.forEach { (code, tekst) ->
                        val knop = Modifier.weight(1f).heightIn(min = 50.dp)
                        val label: @Composable RowScope.() -> Unit = { Text(stringResource(tekst), textAlign = TextAlign.Center) }
                        val klik = { actie = if (actie == code) "" else code }
                        if (code == "tellen") OutlinedButton(klik, knop, shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(6.dp), content = label)
                        else Button(klik, knop, shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(6.dp), content = label)
                    }
                }
            }
        }
    }

    if (nieuw || bewerk != null) ProductVenster(vm, bewerk, { nieuw = false; bewerk = null }) { boekId = ""; nieuw = false; bewerk = null }
    geleverd?.let { r -> GeleverdVenster(vm, r) { geleverd = null } }
    if (zelf) ZelfVenster(vm) { zelf = false }
}

@Composable
private fun Leeg(tekst: String) {
    Text(tekst, color = Grijs, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(24.dp))
}

@Composable
private fun SiteKeuze(m: Magazijn, kies: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { open = true }, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) { Text("📍 " + m.siteNaam + "  ▾") }
        DropdownMenu(open, { open = false }) {
            m.sites.forEach { (code, naam) -> DropdownMenuItem({ Text("$naam ($code)") }, { open = false; kies(code) }) }
        }
    }
}

@Composable
private fun Schakelaar(bestel: Boolean, aantal: Int, kies: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().background(Color(0xFFE4E9EB), RoundedCornerShape(14.dp)).padding(4.dp)) {
        listOf(false to stringResource(R.string.mag_voorraad), true to stringResource(R.string.mag_bestellijst, aantal)).forEach { (waarde, tekst) ->
            val aan = bestel == waarde
            Text(
                tekst, textAlign = TextAlign.Center, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = if (aan) Color.White else Grijs,
                modifier = Modifier.weight(1f).background(if (aan) Teal else Color.Transparent, RoundedCornerShape(11.dp))
                    .clickable { kies(waarde) }.padding(horizontal = 6.dp, vertical = 12.dp),
            )
        }
    }
}

@Composable
private fun StandLabel(stand: String) {
    val (tekst, achter, voor) = when (stand) {
        "orde" -> Triple(R.string.mag_orde, Color(0xFFCDEBCB), Color(0xFF14532D))
        "bijna" -> Triple(R.string.mag_bijna, Color(0xFFF9DDA4), Color(0xFF6B4300))
        "weinig" -> Triple(R.string.mag_weinig, Color(0xFFF9D5D5), Color(0xFF8B1A1A))
        else -> Triple(R.string.mag_te_tellen, Color(0xFFE4E9EB), Color(0xFF3F4953))
    }
    Text(
        stringResource(tekst), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = voor,
        modifier = Modifier.background(achter, RoundedCornerShape(999.dp)).padding(horizontal = 10.dp, vertical = 4.dp),
    )
}

@Composable
private fun ProductKaart(p: MagazijnProduct, klik: () -> Unit) {
    Kaart(Modifier.clickable(onClick = klik)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(ICOON[p.soort] ?: "📦", fontSize = 26.sp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(p.naam, fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                Text(stringResource(R.string.mag_minimum_x, getalTekst(p.minimum)), fontSize = 13.sp, color = Grijs)
            }
            Spacer(Modifier.width(8.dp))
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (p.aantal != null) Text(aantalTekst(p.aantal, p.eenheid), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                StandLabel(p.stand)
            }
        }
    }
}

@Composable
private fun BestelKaart(r: BestelRegel, bezig: Boolean, vinkAf: () -> Unit, weg: () -> Unit) {
    Kaart {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = false, onCheckedChange = { vinkAf() }, enabled = !bezig)
            Column(Modifier.weight(1f)) {
                Text(r.tekst, fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                if (r.nu != null && r.minimum != null) {
                    Text(stringResource(R.string.mag_nog_min, getalTekst(r.nu), getalTekst(r.minimum)), fontSize = 13.sp, color = Grijs)
                }
            }
            if (r.aantal != null) Text(aantalTekst(r.aantal, r.eenheid), fontWeight = FontWeight.Bold, fontSize = 17.sp)
            if (!r.isProduct) Vuilbak(stringResource(R.string.mag_wis_bestel)) { weg() }
        }
    }
}

/** Leest een getypt aantal ("4,5" mag); null als het geen getal is. */
fun leesAantal(s: String): Double? = s.trim().replace(',', '.').toDoubleOrNull()?.takeIf { it >= 0 && it <= 100000 }

@Composable
private fun AantalVeld(waarde: String, zet: (String) -> Unit) {
    fun stap(d: Int) = zet(getalTekst(((leesAantal(waarde) ?: 0.0) + d).coerceAtLeast(0.0)))
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        val min = stringResource(R.string.mag_een_minder)
        val plus = stringResource(R.string.mag_een_meer)
        OutlinedButton({ stap(-1) }, Modifier.size(56.dp).semanticsNaam(min), shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(0.dp)) { Text("−", fontSize = 22.sp) }
        OutlinedTextField(
            waarde, { zet(it.take(8)) }, Modifier.weight(1f), singleLine = true, shape = RoundedCornerShape(12.dp),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
            textStyle = LocalTextStyle.current.copy(textAlign = TextAlign.Center, fontSize = 20.sp, fontWeight = FontWeight.SemiBold),
        )
        OutlinedButton({ stap(1) }, Modifier.size(56.dp).semanticsNaam(plus), shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(0.dp)) { Text("+", fontSize = 22.sp) }
    }
}

private fun Modifier.semanticsNaam(naam: String): Modifier = semantics { contentDescription = naam }

@Composable
private fun Boeken(vm: AppViewModel, m: Magazijn, p: MagazijnProduct, start: String, wijzig: () -> Unit, klaar: () -> Unit) {
    var wat by rememberSaveable(p.id) { mutableStateOf(start) }
    var aantal by rememberSaveable(p.id) { mutableStateOf(if (start == "tellen") p.aantal?.let(::getalTekst) ?: "" else "1") }
    var waarvoor by rememberSaveable(p.id) { mutableStateOf("") }
    // Eén kenmerk per invulling: opnieuw proberen na een netwerkfout boekt nooit dubbel. Een andere invulling is een andere boeking.
    val ref = rememberSaveable(p.id, wat, aantal, waarvoor) { UUID.randomUUID().toString() }
    val n = leesAantal(aantal)
    val na = when {
        n == null -> null
        wat == "tellen" -> n
        wat == "erbij" -> (p.aantal ?: 0.0) + n
        else -> p.aantal?.minus(n)
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Kop(stringResource(R.string.tab_magazijn), vm.bezig)
        Kaart {
            Text((ICOON[p.soort] ?: "📦") + " " + p.naam, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Text(
                p.aantal?.let { stringResource(R.string.mag_nu, aantalTekst(it, p.eenheid)) } ?: stringResource(R.string.mag_nooit_geteld),
                color = Grijs, fontSize = 15.sp,
            )
            Row(Modifier.padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                ACTIES.forEach { (code, tekst) ->
                    FilterChip(
                        wat == code, { wat = code }, { Text(stringResource(tekst), Modifier.fillMaxWidth(), textAlign = TextAlign.Center) },
                        Modifier.weight(1f), enabled = code != "eraf" || p.aantal != null,
                        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Teal, selectedLabelColor = Color.White),
                    )
                }
            }
            Text(stringResource(if (wat == "tellen") R.string.mag_hoeveel_ligt else R.string.mag_hoeveel, p.eenheid), color = Grijs, fontSize = 14.sp)
            AantalVeld(aantal) { aantal = it }
            if (wat == "eraf") {
                Text(stringResource(R.string.mag_waarvoor), color = Grijs, fontSize = 14.sp)
                OutlinedTextField(
                    waarvoor, { waarvoor = it.take(100) }, Modifier.fillMaxWidth(), singleLine = true, shape = RoundedCornerShape(12.dp),
                    placeholder = { Text(stringResource(R.string.mag_waarvoor_ph), color = Grijs) },
                )
            }
            val teVeel = na != null && na < 0
            if (na != null && wat != "tellen" || na != null && na < p.minimum) {
                Text(
                    when {
                        teVeel -> stringResource(R.string.mag_te_veel, getalTekst(p.aantal ?: 0.0))
                        na!! < p.minimum -> stringResource(R.string.mag_daarna_bestel, getalTekst(na), p.naam)
                        else -> stringResource(R.string.mag_daarna, getalTekst(na))
                    },
                    Modifier.fillMaxWidth().background(if (na!! < p.minimum) Color(0xFFFFF4E0) else Color(0xFFEFF7F6), RoundedCornerShape(12.dp)).padding(14.dp),
                    fontSize = 15.sp,
                )
            }
            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(klaar, Modifier.weight(1f).heightIn(min = 50.dp), shape = RoundedCornerShape(12.dp)) { Text(stringResource(R.string.annuleren)) }
                Button(
                    { vm.magazijnActie(wat, mapOf("id" to p.id, "aantal" to aantal, "waarvoor" to if (wat == "eraf") waarvoor else "", "ref" to ref), klaar) },
                    Modifier.weight(1f).heightIn(min = 50.dp), enabled = !vm.bezig && n != null && !teVeel && (n > 0 || wat == "tellen"),
                    shape = RoundedCornerShape(12.dp),
                ) { Text(stringResource(R.string.opslaan)) }
            }
            if (m.beheer) TextButton(wijzig) { Text(stringResource(R.string.mag_product_wijzig)) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProductVenster(vm: AppViewModel, p: MagazijnProduct?, sluit: () -> Unit, klaar: () -> Unit) {
    var naam by remember { mutableStateOf(p?.naam ?: "") }
    var eenheid by remember { mutableStateOf(p?.eenheid ?: "") }
    var minimum by remember { mutableStateOf(p?.let { getalTekst(it.minimum) } ?: "") }
    var soort by remember { mutableStateOf(p?.soort ?: "ander") }
    AlertDialog(
        onDismissRequest = sluit,
        title = { Text(stringResource(if (p == null) R.string.mag_product_nieuw else R.string.mag_product_wijzig)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(naam, { naam = it.take(60) }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mag_naam)) }, singleLine = true)
                OutlinedTextField(eenheid, { eenheid = it.take(20) }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mag_eenheid)) }, singleLine = true)
                OutlinedTextField(
                    minimum, { minimum = it.take(8) }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mag_minimum)) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    SOORT_TEKST.forEach { (code, tekst) ->
                        FilterChip(soort == code, { soort = code }, { Text((ICOON[code] ?: "") + " " + stringResource(tekst)) })
                    }
                }
                if (p != null) Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.mag_product_weg), Modifier.weight(1f), fontSize = 14.sp, color = Grijs)
                    Vuilbak(stringResource(R.string.mag_wis_product, p.naam)) { vm.magazijnActie("productWeg", mapOf("id" to p.id), klaar) }
                }
            }
        },
        confirmButton = {
            TextButton(
                { vm.magazijnActie("product", mapOf("id" to (p?.id ?: ""), "naam" to naam, "eenheid" to eenheid, "minimum" to minimum, "soort" to soort), klaar) },
                enabled = !vm.bezig && naam.isNotBlank() && (minimum.isBlank() || leesAantal(minimum) != null),
            ) { Text(stringResource(R.string.opslaan)) }
        },
        dismissButton = { TextButton(sluit) { Text(stringResource(R.string.annuleren)) } },
    )
}

@Composable
private fun GeleverdVenster(vm: AppViewModel, r: BestelRegel, sluit: () -> Unit) {
    var aantal by remember { mutableStateOf(r.aantal?.let(::getalTekst) ?: "") }
    val ref = remember(aantal) { UUID.randomUUID().toString() }
    AlertDialog(
        onDismissRequest = sluit,
        title = { Text(stringResource(R.string.mag_geleverd_titel, r.tekst)) },
        text = {
            if (r.isProduct) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.mag_geleverd_hoeveel, r.eenheid))
                AantalVeld(aantal) { aantal = it }
            } else Text(stringResource(R.string.mag_geleverd_eigen))
        },
        confirmButton = {
            TextButton(
                { vm.magazijnActie("geleverd", mapOf("id" to r.id, "product" to if (r.isProduct) "1" else "0", "aantal" to aantal, "ref" to ref), sluit) },
                enabled = !vm.bezig && (!r.isProduct || (leesAantal(aantal) ?: 0.0) > 0),
            ) { Text(stringResource(R.string.mag_geleverd)) }
        },
        dismissButton = { TextButton(sluit) { Text(stringResource(R.string.annuleren)) } },
    )
}

@Composable
private fun ZelfVenster(vm: AppViewModel, sluit: () -> Unit) {
    var tekst by remember { mutableStateOf("") }
    var aantal by remember { mutableStateOf("") }
    val ref = remember(tekst, aantal) { UUID.randomUUID().toString() }
    AlertDialog(
        onDismissRequest = sluit,
        title = { Text(stringResource(R.string.mag_zelf)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(tekst, { tekst = it.take(100) }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mag_wat_bestellen)) })
                OutlinedTextField(
                    aantal, { aantal = it.take(8) }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mag_aantal_optioneel)) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
            }
        },
        confirmButton = {
            TextButton(
                { vm.magazijnActie("bestelErbij", mapOf("tekst" to tekst, "aantal" to aantal, "ref" to ref), sluit) },
                enabled = !vm.bezig && tekst.isNotBlank() && (aantal.isBlank() || leesAantal(aantal) != null),
            ) { Text(stringResource(R.string.opslaan)) }
        },
        dismissButton = { TextButton(sluit) { Text(stringResource(R.string.annuleren)) } },
    )
}
