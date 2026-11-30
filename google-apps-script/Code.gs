/**
 * Cleaning app – gratis "server" in Google Sheets (Google Apps Script).
 *
 * Tabbladen die automatisch gemaakt worden:
 *   Meldingen  – alle meldingen (problemen en complimenten)
 *   Locaties   – alle QR-codes (WC's, wasbakken, ...)
 *   Gebruikers – wie de app mag gebruiken
 *
 * Installatie: zie HANDLEIDING.md in het project.
 */

var TAB_MELDINGEN = 'Meldingen';
var TAB_LOCATIES = 'Locaties';
var TAB_GEBRUIKERS = 'Gebruikers';

var KOP_MELDINGEN = ['ID', 'Tijd', 'LocatieID', 'Locatie', 'Soort', 'Probleem', 'Opmerking',
  'Naam', 'InternNr', 'Telefoon', 'Status', 'OpgelostDoor', 'OpgelostOp'];
var KOP_LOCATIES = ['ID', 'Gebouw', 'Verdieping', 'Ruimte', 'Plaats', 'Nummer', 'Naam', 'Aangemaakt'];
var KOP_GEBRUIKERS = ['Token', 'Naam', 'Email', 'Status', 'Rol', 'Aangevraagd', 'LaatstGezien'];

var PROBLEMEN = ['Zeep op', 'Handdoekrol op', 'WC-papier op', 'Vuil', 'Iets anders'];

/* ---------- Menu in de Google Sheet ---------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Cleaning app')
    .addItem('Toon beheerderscode en link', 'toonGegevens')
    .addItem('Tabbladen aanmaken / controleren', 'installeer')
    .addToUi();
}

function installeer() {
  tab_(TAB_MELDINGEN);
  tab_(TAB_LOCATIES);
  tab_(TAB_GEBRUIKERS);
  beheerderscode_();
}

function toonGegevens() {
  installeer();
  var url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (e) {}
  var tekst =
    'Beheerderscode: ' + beheerderscode_() + '\n\n' +
    'Web-app-link: ' + (url || '(nog niet gepubliceerd: Implementeren > Nieuwe implementatie)') + '\n\n' +
    'Met de beheerderscode krijg je in de app meteen toegang als beheerder. Deel ze met niemand.';
  SpreadsheetApp.getUi().alert('Cleaning app', tekst, SpreadsheetApp.getUi().ButtonSet.OK);
}

/* ---------- Web-app: scanpagina en API voor de app ---------- */

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action) return api_(p);
  if (p.loc) return scanPagina_(p.loc);
  return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">Cleaning app is actief.</p>');
}

function api_(p) {
  try {
    // Acties zonder login
    if (p.action === 'aanvragen') return json_({ ok: true, data: aanvragen_(p) });
    if (p.action === 'status') return json_({ ok: true, data: status_(p.token) });

    // Alle andere acties: enkel voor toegelaten gebruikers
    var gebruiker = controleer_(p.token);
    switch (p.action) {
      case 'ping':
        return json_({ ok: true, data: { sheetUrl: SpreadsheetApp.getActive().getUrl(), naam: gebruiker.naam } });
      case 'meldingen':
        return json_({ ok: true, data: meldingen_(p.open === '1', Number(p.since) || 0) });
      case 'oplossen':
        return json_({ ok: true, data: oplossen_(p.id, gebruiker.naam) });
      case 'locaties':
        return json_({ ok: true, data: locaties_() });
      case 'locatieOpslaan':
        return json_({ ok: true, data: locatieOpslaan_(p) });
      case 'locatieVerwijderen':
        return json_({ ok: true, data: locatieVerwijderen_(p.id) });
      case 'gebruikers':
        return json_({ ok: true, data: gebruikers_() });
      case 'gebruikerZetten':
        return json_({ ok: true, data: gebruikerZetten_(p.doel, p.status, gebruiker) });
      default:
        return json_({ ok: false, error: 'Onbekende actie' });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err), code: (err && err.code) || '' });
  }
}

/* ---------- Gebruikers en login ---------- */

function aanvragen_(p) {
  var token = String(p.token || '');
  if (token.length < 16) throw new Error('Ongeldige aanvraag');
  var naam = schoon_(p.naam).slice(0, 80);
  var email = schoon_(p.email).slice(0, 120);
  if (!naam) throw new Error('Vul je naam in');
  var isBeheerder = p.code && String(p.code).trim() === beheerderscode_();
  if (p.code && !isBeheerder) throw new Error('Deze beheerderscode klopt niet');

  return metSlot_(function () {
    var t = rijen_(TAB_GEBRUIKERS);
    for (var i = 0; i < t.rijen.length; i++) {
      if (String(t.rijen[i][0]) === token) {
        if (isBeheerder) {
          t.sh.getRange(i + 2, 4, 1, 2).setValues([['Actief', 'Beheerder']]);
        }
        return status_(token);
      }
    }
    var wachtend = t.rijen.filter(function (r) { return r[3] === 'Wacht'; }).length;
    if (!isBeheerder && wachtend >= 50) throw new Error('Te veel open aanvragen. Probeer later opnieuw.');
    t.sh.appendRow([tekst_(token), tekst_(naam), tekst_(email), isBeheerder ? 'Actief' : 'Wacht',
      isBeheerder ? 'Beheerder' : 'Gebruiker', new Date(), '']);
    return status_(token);
  });
}

function status_(token) {
  var t = rijen_(TAB_GEBRUIKERS);
  for (var i = 0; i < t.rijen.length; i++) {
    var r = t.rijen[i];
    if (String(r[0]) === String(token || '')) {
      return { status: String(r[3]), rol: String(r[4]), naam: String(r[1]) };
    }
  }
  return { status: 'Onbekend', rol: '', naam: '' };
}

function controleer_(token) {
  var t = rijen_(TAB_GEBRUIKERS);
  for (var i = 0; i < t.rijen.length; i++) {
    var r = t.rijen[i];
    if (String(r[0]) === String(token || '')) {
      if (r[3] !== 'Actief') break;
      t.sh.getRange(i + 2, 7).setValue(new Date());
      return { naam: String(r[1]), rol: String(r[4]) };
    }
  }
  var fout = new Error('Je hebt (nog) geen toegang. Vraag de beheerder om je toe te laten.');
  fout.code = 'GEEN_TOEGANG';
  throw fout;
}

function gebruikers_() {
  return rijen_(TAB_GEBRUIKERS).rijen.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    return {
      id: String(r[0]).slice(0, 8),   // nooit het volledige token doorgeven
      naam: String(r[1]), email: String(r[2]), status: String(r[3]), rol: String(r[4]),
      aangevraagd: ms_(r[5]), laatstGezien: ms_(r[6])
    };
  });
}

function gebruikerZetten_(doelId, status, door) {
  if (['Actief', 'Geweigerd', 'Verwijderd'].indexOf(status) < 0) throw new Error('Ongeldige status');
  return metSlot_(function () {
    var t = rijen_(TAB_GEBRUIKERS);
    for (var i = 0; i < t.rijen.length; i++) {
      if (String(t.rijen[i][0]).slice(0, 8) === String(doelId)) {
        if (status === 'Verwijderd') t.sh.deleteRow(i + 2);
        else t.sh.getRange(i + 2, 4).setValue(status);
        return true;
      }
    }
    throw new Error('Gebruiker niet gevonden');
  });
}

function beheerderscode_() {
  var props = PropertiesService.getScriptProperties();
  var code = props.getProperty('BEHEERDERSCODE');
  if (!code) {
    code = Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase();
    props.setProperty('BEHEERDERSCODE', code);
  }
  return code;
}

/* ---------- Meldingen ---------- */

function meldingen_(alleenOpen, sinds) {
  return rijen_(TAB_MELDINGEN).rijen
    .filter(function (r) { return r[0] !== ''; })
    .filter(function (r) {
      if (!alleenOpen && !sinds) return true;
      return (alleenOpen && r[10] === 'Open') || (sinds && ms_(r[1]) >= sinds);
    })
    .map(function (r) {
      return {
        id: Number(r[0]), tijd: ms_(r[1]), locatieId: String(r[2]), locatie: String(r[3]),
        soort: String(r[4]), probleem: String(r[5]), opmerking: String(r[6]),
        naam: String(r[7]), internNr: String(r[8]), telefoon: String(r[9]),
        status: String(r[10]), opgelostDoor: String(r[11]), opgelostOp: ms_(r[12])
      };
    });
}

function oplossen_(id, door) {
  return metSlot_(function () {
    var t = rijen_(TAB_MELDINGEN);
    for (var i = 0; i < t.rijen.length; i++) {
      if (Number(t.rijen[i][0]) === Number(id)) {
        t.sh.getRange(i + 2, 11, 1, 3).setValues([['Opgelost', tekst_(door), new Date()]]);
        return true;
      }
    }
    throw new Error('Melding niet gevonden');
  });
}

/** Wordt aangeroepen vanuit de scanpagina (Scan.html). */
function verstuurMelding(d) {
  d = d || {};
  var loc = locaties_().filter(function (l) { return l.id === String(d.locId); })[0];
  if (!loc) throw new Error('Deze QR-code is niet meer geldig.');
  var soort = d.soort === 'Blij' ? 'Blij' : 'Probleem';
  var probleem = '';
  if (soort === 'Probleem') {
    probleem = String(d.probleem || '');
    if (PROBLEMEN.indexOf(probleem) < 0) throw new Error('Kies wat er aan de hand is.');
  }
  var opmerking = schoon_(d.opmerking).slice(0, 500);
  if (probleem === 'Iets anders' && !opmerking) throw new Error('Beschrijf kort wat er aan de hand is.');

  metSlot_(function () {
    var id = Date.now();
    tab_(TAB_MELDINGEN).appendRow([
      id, new Date(), loc.id, loc.naam, soort, probleem, tekst_(opmerking),
      tekst_(schoon_(d.naam).slice(0, 80)), tekst_(schoon_(d.nr).slice(0, 30)),
      tekst_(schoon_(d.tel).slice(0, 30)), soort === 'Probleem' ? 'Open' : 'Positief', '', ''
    ]);
    Utilities.sleep(5);
  });
  return true;
}

function scanPagina_(locId) {
  var loc = locaties_().filter(function (l) { return l.id === String(locId); })[0];
  var t = HtmlService.createTemplateFromFile('Scan');
  t.locId = String(locId);
  t.locNaam = loc ? loc.naam : '';
  t.geldig = !!loc;
  t.problemen = PROBLEMEN;
  return t.evaluate()
    .setTitle('Melding – Cleaning')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- Locaties / QR-codes ---------- */

function locaties_() {
  return rijen_(TAB_LOCATIES).rijen.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    return {
      id: String(r[0]), gebouw: String(r[1]), verdieping: String(r[2]), ruimte: String(r[3]),
      plaats: String(r[4]), nummer: String(r[5]), naam: String(r[6])
    };
  });
}

function locatieOpslaan_(p) {
  var waarden = [schoon_(p.gebouw), schoon_(p.verdieping), schoon_(p.ruimte), schoon_(p.plaats),
    schoon_(p.nummer), schoon_(p.naam)].map(function (s) { return s.slice(0, 100); });
  if (!waarden[2]) throw new Error('Kies een ruimte');
  if (!waarden[5]) throw new Error('Naam ontbreekt');
  return metSlot_(function () {
    var t = rijen_(TAB_LOCATIES);
    var id = p.id ? String(p.id) : '';
    if (id) {
      for (var i = 0; i < t.rijen.length; i++) {
        if (String(t.rijen[i][0]) === id) {
          t.sh.getRange(i + 2, 2, 1, 6).setValues([waarden.map(tekst_)]);
          return locatieObj_(id, waarden);
        }
      }
      throw new Error('QR-code niet gevonden');
    }
    id = 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 9);
    t.sh.appendRow([id].concat(waarden.map(tekst_)).concat([new Date()]));
    return locatieObj_(id, waarden);
  });
}

function locatieObj_(id, w) {
  return { id: id, gebouw: w[0], verdieping: w[1], ruimte: w[2], plaats: w[3], nummer: w[4], naam: w[5] };
}

function locatieVerwijderen_(id) {
  return metSlot_(function () {
    var t = rijen_(TAB_LOCATIES);
    for (var i = 0; i < t.rijen.length; i++) {
      if (String(t.rijen[i][0]) === String(id)) { t.sh.deleteRow(i + 2); return true; }
    }
    throw new Error('QR-code niet gevonden');
  });
}

/* ---------- Hulpfuncties ---------- */

function tab_(naam) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(naam);
  if (!sh) {
    sh = ss.insertSheet(naam);
    var kop = naam === TAB_MELDINGEN ? KOP_MELDINGEN : naam === TAB_LOCATIES ? KOP_LOCATIES : KOP_GEBRUIKERS;
    sh.getRange(1, 1, 1, kop.length).setValues([kop]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function rijen_(naam) {
  var sh = tab_(naam);
  var v = sh.getDataRange().getValues();
  return { sh: sh, rijen: v.slice(1) };
}

function metSlot_(fn) {
  var slot = LockService.getScriptLock();
  slot.waitLock(15000);
  try { return fn(); } finally { slot.releaseLock(); }
}

function ms_(v) { return v instanceof Date ? v.getTime() : (Number(v) || 0); }

function schoon_(s) { return String(s == null ? '' : s).trim(); }

/** Bewaar als tekst: voorkomt formules (=...) en dat 0470... zijn nul verliest. */
function tekst_(s) { s = String(s == null ? '' : s); return s ? "'" + s : ''; }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
