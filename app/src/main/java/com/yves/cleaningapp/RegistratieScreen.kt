package com.yves.cleaningapp

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Download
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val Rood2 = Color(0xFFC62828)

/** Registraties van de kuisploeg per week: bekijken, wissen en als PDF bewaren. Oudere weken = archief. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RegistratieScreen(vm: AppViewModel) {
    LaunchedEffect(Unit) { vm.laadRegistraties() }
    val dagF = remember { SimpleDateFormat("EEEE d MMMM", Taal.locale()) }
    val uurF = remember { SimpleDateFormat("HH:mm", Locale.forLanguageTag("nl-BE")) }
    val perDag = vm.registraties.groupBy { dagF.format(Date(it.tijd)) }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { Kop(stringResource(R.string.registratie_titel), vm.bezig, vm::laadRegistraties) }

        item {
            Surface(shape = RoundedCornerShape(14.dp), color = Color.White, shadowElevation = 1.dp) {
                Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { vm.regWeekVerschuiven(-1) }) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = stringResource(R.string.vorige_week))
                    }
                    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            stringResource(if (vm.regIsDezeWeek) R.string.deze_week else R.string.tab_archief),
                            fontSize = 12.sp, color = if (vm.regIsDezeWeek) Rood2 else Grijs, fontWeight = FontWeight.SemiBold,
                        )
                        Text(weekTekst(vm.regWeek).replaceFirstChar { it.uppercase() }, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                    }
                    IconButton(onClick = { vm.regWeekVerschuiven(1) }, enabled = !vm.regIsDezeWeek) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = stringResource(R.string.volgende_week))
                    }
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = vm::registratiesPdf, enabled = vm.registraties.isNotEmpty() && !vm.bezig,
                    colors = ButtonDefaults.buttonColors(containerColor = Rood2),
                    shape = RoundedCornerShape(12.dp), modifier = Modifier.weight(1f).height(48.dp),
                ) {
                    Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.pdf_deze_week))
                }
                if (!vm.regIsDezeWeek) {
                    OutlinedButton(
                        onClick = { vm.regWeekVerschuiven(0) }, shape = RoundedCornerShape(12.dp), modifier = Modifier.height(48.dp),
                    ) { Text(stringResource(R.string.deze_week)) }
                }
            }
        }

        if (vm.registraties.isEmpty() && !vm.bezig) {
            item {
                Text(
                    if (vm.regIsDezeWeek) stringResource(R.string.nog_geen_reg)
                    else stringResource(R.string.geen_reg_week),
                    color = Grijs, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(24.dp),
                )
            }
        }

        perDag.forEach { (dag, lijst) ->
            item(key = "d_$dag") { SectieTitel(dag.replaceFirstChar { it.uppercase() } + " (${lijst.size})") }
            items(lijst, key = { it.id }) { r ->
                Kaart {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("${uurF.format(Date(r.tijd))} · ${r.naam}", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text(r.locatie, fontSize = 13.sp, color = Grijs)
                        }
                        Vuilbak(stringResource(R.string.wis_registratie)) { vm.registratieVerwijderen(r) }
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        REG_TAKEN.filter { it.first in r.taken }.forEach { (sleutel, nl) ->
                            val label = REG_TAKEN_TEKST[sleutel]?.let { stringResource(it) } ?: nl
                            Text(
                                "✓ $label", fontSize = 12.sp, color = Color(0xFF0F766E), fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.background(Color(0xFFF0FDFA), RoundedCornerShape(999.dp))
                                    .padding(horizontal = 10.dp, vertical = 4.dp),
                            )
                        }
                    }
                }
            }
        }

        item {
            Text(
                stringResource(R.string.oudere_weken),
                fontSize = 13.sp, color = Grijs, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            )
        }
    }
}
