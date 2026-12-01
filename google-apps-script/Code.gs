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
var TAB_INSTELLINGEN = 'Instellingen';
var TAB_LOGBOEK = 'Logboek';

var KOP_MELDINGEN = ['ID', 'Tijd', 'LocatieID', 'Locatie', 'Soort', 'Probleem', 'Opmerking',
  'Naam', 'InternNr', 'Telefoon', 'Status', 'OpgelostDoor', 'OpgelostOp'];
var KOP_LOCATIES = ['ID', 'Gebouw', 'Verdieping', 'Ruimte', 'Plaats', 'Nummer', 'Naam', 'Aangemaakt'];
var KOP_GEBRUIKERS = ['Email', 'Naam', 'Voornaam', 'Status', 'Rol', 'Aangevraagd', 'LaatstGezien', 'PushToken'];
var KOP_LOGBOEK = ['Tijd', 'Email', 'Naam', 'Actie'];

var PROBLEMEN = ['Zeep op', 'Handdoekrol op', 'WC-papier op', 'Vuil', 'Iets anders'];

/** Firebase-project voor directe pushmeldingen (leeg = uit). */
var FIREBASE_PROJECT = 'cleaning-melding-app';
var FIREBASE_API_KEY = 'AIzaSyAPqb-_8X9sLr_kefD8o7OdOEfSlieiyRA';

/** Sodexo-logo onderaan het scanformulier. */
var SODEXO_LOGO = 'https://raw.githubusercontent.com/yvespolaster-art/cleaning-app/main/logos/sodexo.png';

/** Deze Google-accounts zijn automatisch beheerder. */
var BEHEERDERS = ['yves.polaster@gmail.com', 'yves.polaster@sodexo.com'];

/* ---------- Menu in de Google Sheet ---------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Cleaning app')
    .addItem('Toon beheerders', 'toonGegevens')
    .addItem('Tabbladen aanmaken / controleren', 'installeer')
    .addToUi();
}

function installeer() {
  tab_(TAB_MELDINGEN);
  tab_(TAB_LOCATIES);
  tab_(TAB_GEBRUIKERS).getRange(1, 1, 1, KOP_GEBRUIKERS.length).setValues([KOP_GEBRUIKERS]).setFontWeight('bold');
  tab_(TAB_INSTELLINGEN);
  tab_(TAB_LOGBOEK);
}

function toonGegevens() {
  installeer();
  SpreadsheetApp.getUi().alert('Cleaning app',
    'Beheerders (automatisch, via inloggen met Google):\n' + BEHEERDERS.join('\n') +
    '\n\nAndere mensen loggen in met Google en worden toegelaten via de app (Instellingen) ' +
    'of door hier in het tabblad Gebruikers de status op Actief te zetten.',
    SpreadsheetApp.getUi().ButtonSet.OK);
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
    var ik = wieIsHet_(p.token);   // controleert de Firebase-login
    switch (p.action) {
      case 'aanmelden':
        return json_({ ok: true, data: metMeldingen_(aanmelden_(ik), p) });
      case 'status':
        return json_({ ok: true, data: metMeldingen_(status_(ik.email), p) });
      case 'afmelden':
        logboek_(ik.email, ik.naam, 'Uitgelogd');
        return json_({ ok: true, data: true });
    }
    var gebruiker = controleer_(ik.email);
    switch (p.action) {
      case 'ping':
        return json_({ ok: true, data: { sheetUrl: SpreadsheetApp.getActive().getUrl(), naam: gebruiker.naam } });
      case 'profiel':
        return json_({ ok: true, data: profiel_(ik.email, p.voornaam, p.naam) });
      case 'meldingen':
        return json_({ ok: true, data: meldingen_(p.open === '1', Number(p.since) || 0) });
      case 'oplossen':
        return json_({ ok: true, data: oplossen_(p.id, gebruiker.naam) });
      case 'meldingVerwijderen':
        return json_({ ok: true, data: meldingVerwijderen_(p.id) });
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
      case 'logboek':
        return json_({ ok: true, data: logboekLijst_() });
      case 'logboekWissen':
        return json_({ ok: true, data: logboekWissen_() });
      case 'pushToken':
        return json_({ ok: true, data: pushTokenBewaren_(ik.email, p.push) });
      default:
        return json_({ ok: false, error: 'Onbekende actie' });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err), code: (err && err.code) || '' });
  }
}

/* ---------- Gebruikers en login (Firebase: Google of e-mail + wachtwoord) ---------- */

/** Controleert het Firebase-inlogbewijs van de app en geeft e-mail en naam terug. */
function wieIsHet_(idToken) {
  idToken = String(idToken || '');
  if (idToken.length < 100) throw fout_('Je bent niet ingelogd.', 'NIET_INGELOGD');
  var sleutel = 'id_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken)).slice(0, 40);
  var cache = CacheService.getScriptCache();
  var bewaard = cache.get(sleutel);
  if (bewaard) return JSON.parse(bewaard);
  var a = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ idToken: idToken })
  });
  if (a.getResponseCode() !== 200) throw fout_('Je login is verlopen. Log opnieuw in.', 'NIET_INGELOGD');
  var u = (JSON.parse(a.getContentText()).users || [])[0];
  if (!u || !u.email) throw fout_('Geen e-mailadres gevonden bij dit account.', 'NIET_INGELOGD');
  if (!u.emailVerified) {
    throw fout_('Bevestig eerst je e-mailadres via de link in je mailbox (kijk ook bij spam).', 'NIET_GEVERIFIEERD');
  }
  var info = { email: String(u.email).toLowerCase(), naam: String(u.displayName || u.email) };
  cache.put(sleutel, JSON.stringify(info), 1800);
  return info;
}

/** Snelheid: geeft bij het opstarten/inloggen meteen de open meldingen mee (1 vraag i.p.v. 2). */
function metMeldingen_(s, p) {
  if (p.met === 'meldingen' && s.status === 'Actief') s.meldingen = meldingen_(true, Number(p.since) || 0);
  return s;
}

function isBeheerderMail_(email) { return BEHEERDERS.indexOf(String(email).toLowerCase()) >= 0; }

function isActief_(r) { return String(r[3]).trim().toLowerCase() === 'actief' || isBeheerderMail_(r[0]); }

function zoekGebruiker_(t, email) {
  for (var i = 0; i < t.rijen.length; i++) {
    if (String(t.rijen[i][0]).trim().toLowerCase() === email) return i;
  }
  return -1;
}

function aanmelden_(ik) {
  var nieuwWachtend = false;
  var res = metSlot_(function () {
    var t = rijen_(TAB_GEBRUIKERS);
    // Oude rijen van vóór de Google-login (zonder e-mailadres) opruimen (alleen als die er zijn)
    var opruimen = false;
    for (var k = t.rijen.length - 1; k >= 0; k--) {
      if (String(t.rijen[k][0]).indexOf('@') < 0) { t.sh.deleteRow(k + 2); opruimen = true; }
    }
    if (opruimen) t = rijen_(TAB_GEBRUIKERS);
    var beheerder = isBeheerderMail_(ik.email);
    var i = zoekGebruiker_(t, ik.email);
    if (i < 0) {
      t.sh.appendRow([ik.email, tekst_(ik.naam), tekst_(ik.naam.split(' ')[0]),
        beheerder ? 'Actief' : 'Wacht', beheerder ? 'Beheerder' : 'Gebruiker', new Date(), new Date(), '']);
      nieuwWachtend = !beheerder;
    } else {
      if (beheerder) t.sh.getRange(i + 2, 4, 1, 2).setValues([['Actief', 'Beheerder']]);
      t.sh.getRange(i + 2, 7).setValue(new Date());
    }
    return status_(ik.email);
  });
  logboek_(ik.email, res.naam || ik.naam, nieuwWachtend ? 'Toegang gevraagd' : 'Ingelogd');
  if (nieuwWachtend) {
    try { stuurPush_('Nieuwe toegangsaanvraag', ik.naam + ' (' + ik.email + ') vraagt toegang', 0); } catch (e) { console.log(e); }
  }
  return res;
}

function status_(email) {
  var t = rijen_(TAB_GEBRUIKERS);
  var i = zoekGebruiker_(t, String(email).toLowerCase());
  if (i < 0) return { status: 'Onbekend', rol: '', naam: '', voornaam: '', email: email };
  var r = t.rijen[i];
  var status = isActief_(r) ? 'Actief' : (String(r[3]).trim().toLowerCase() === 'geweigerd' ? 'Geweigerd' : 'Wacht');
  return {
    status: status, rol: isBeheerderMail_(r[0]) ? 'Beheerder' : String(r[4]),
    naam: String(r[1]), voornaam: String(r[2]), email: String(r[0])
  };
}

function controleer_(email) {
  var t = rijen_(TAB_GEBRUIKERS);
  var i = zoekGebruiker_(t, email);
  if (i >= 0 && isActief_(t.rijen[i])) {
    // Snelheid: 'laatst gezien' hoogstens om het kwartier wegschrijven
    if (Date.now() - ms_(t.rijen[i][6]) > 15 * 60 * 1000) t.sh.getRange(i + 2, 7).setValue(new Date());
    return { naam: String(t.rijen[i][1]), rol: String(t.rijen[i][4]) };
  }
  throw fout_('Je hebt (nog) geen toegang. Vraag de beheerder om je toe te laten.', 'GEEN_TOEGANG');
}

function profiel_(email, voornaam, naam) {
  voornaam = schoon_(voornaam).slice(0, 40);
  naam = schoon_(naam).slice(0, 60);
  var volledig = (voornaam + ' ' + naam).trim();
  if (!volledig) throw new Error('Vul je naam in');
  return metSlot_(function () {
    var t = rijen_(TAB_GEBRUIKERS);
    var i = zoekGebruiker_(t, email);
    if (i < 0) throw new Error('Gebruiker niet gevonden');
    t.sh.getRange(i + 2, 2, 1, 2).setValues([[tekst_(volledig), tekst_(voornaam)]]);
    return status_(email);
  });
}

function gebruikers_() {
  return rijen_(TAB_GEBRUIKERS).rijen.filter(function (r) { return String(r[0]).indexOf('@') > 0; }).map(function (r) {
    var s = status_(r[0]);
    return {
      id: String(r[0]), naam: String(r[1]), email: String(r[0]), status: s.status, rol: s.rol,
      aangevraagd: ms_(r[5]), laatstGezien: ms_(r[6])
    };
  });
}

function gebruikerZetten_(email, status, door) {
  if (['Actief', 'Geweigerd', 'Verwijderd'].indexOf(status) < 0) throw new Error('Ongeldige status');
  email = String(email).toLowerCase();
  if (isBeheerderMail_(email) && status !== 'Actief') throw new Error('Een vaste beheerder kan je niet weigeren of verwijderen.');
  var res = metSlot_(function () {
    var t = rijen_(TAB_GEBRUIKERS);
    var i = zoekGebruiker_(t, email);
    if (i < 0) throw new Error('Gebruiker niet gevonden');
    var naam = String(t.rijen[i][1]);
    if (status === 'Verwijderd') t.sh.deleteRow(i + 2);
    else t.sh.getRange(i + 2, 4).setValue(status);
    return naam;
  });
  logboek_(email, res, status === 'Actief' ? 'Toegelaten door ' + door.naam :
    status === 'Geweigerd' ? 'Geweigerd door ' + door.naam : 'Verwijderd door ' + door.naam);
  return true;
}

/* ---------- Logboek (wie logt in en uit) ---------- */

function logboek_(email, naam, actie) {
  try { tab_(TAB_LOGBOEK).appendRow([new Date(), email, tekst_(naam), actie]); } catch (e) { console.log(e); }
}

function logboekLijst_() {
  var r = rijen_(TAB_LOGBOEK).rijen.filter(function (x) { return x[0] !== ''; });
  return r.slice(-300).reverse().map(function (x) {
    return { tijd: ms_(x[0]), email: String(x[1]), naam: String(x[2]), actie: String(x[3]) };
  });
}

function logboekWissen_() {
  return metSlot_(function () {
    var sh = tab_(TAB_LOGBOEK);
    if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
    return true;
  });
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

function meldingVerwijderen_(id) {
  return metSlot_(function () {
    var t = rijen_(TAB_MELDINGEN);
    for (var i = 0; i < t.rijen.length; i++) {
      if (Number(t.rijen[i][0]) === Number(id)) { t.sh.deleteRow(i + 2); return true; }
    }
    throw new Error('Melding niet gevonden');
  });
}

/** Wordt aangeroepen vanuit de scanpagina. */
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
  if (!schoon_(d.naam)) throw new Error('Vul je naam in.');
  if (probleem === 'Iets anders' && !opmerking) throw new Error('Beschrijf kort wat er aan de hand is.');

  var dubbel = false;
  var nieuwId = 0;
  metSlot_(function () {
    // Hetzelfde probleem staat al open op deze plaats? Dan geen tweede melding.
    if (soort === 'Probleem' && probleem !== 'Iets anders') {
      dubbel = rijen_(TAB_MELDINGEN).rijen.some(function (r) {
        return String(r[2]) === loc.id && String(r[5]) === probleem && r[10] === 'Open';
      });
      if (dubbel) return;
    }
    var id = Date.now();
    nieuwId = id;
    tab_(TAB_MELDINGEN).appendRow([
      id, new Date(), loc.id, loc.naam, soort, probleem, tekst_(opmerking),
      tekst_(schoon_(d.naam).slice(0, 80)), tekst_(schoon_(d.nr).slice(0, 30)),
      tekst_(schoon_(d.tel).slice(0, 30)), soort === 'Probleem' ? 'Open' : 'Positief', '', ''
    ]);
    Utilities.sleep(5);
  });
  if (!dubbel && soort === 'Probleem') {
    try { stuurPush_(probleem, loc.naam + (opmerking ? ' – ' + opmerking : ''), nieuwId); } catch (e) { console.log(e); }
  }
  return { dubbel: dubbel };
}

/* ---------- Directe pushmeldingen (Firebase Cloud Messaging) ---------- */

function pushTokenBewaren_(email, push) {
  push = schoon_(push).slice(0, 400);
  return metSlot_(function () {
    var t = rijen_(TAB_GEBRUIKERS);
    var i = zoekGebruiker_(t, email);
    if (i < 0) return false;
    t.sh.getRange(i + 2, 8).setValue(tekst_(push));
    return true;
  });
}

function stuurPush_(titel, tekst, id) {
  if (!FIREBASE_PROJECT) return;
  var tokens = rijen_(TAB_GEBRUIKERS).rijen
    .filter(function (r) { return isActief_(r) && r[7]; })
    .map(function (r) { return String(r[7]); });
  if (!tokens.length) return;
  var url = 'https://fcm.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/messages:send';
  var kop = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FIREBASE_PROJECT };
  var verzoeken = tokens.map(function (tk) {
    return {
      url: url, method: 'post', contentType: 'application/json', headers: kop, muteHttpExceptions: true,
      payload: JSON.stringify({ message: {
        token: tk,
        data: { id: String(id || 0), titel: String(titel), tekst: String(tekst) },
        android: { priority: 'HIGH', ttl: '86400s' }
      } })
    };
  });
  UrlFetchApp.fetchAll(verzoeken).forEach(function (a) {
    if (a.getResponseCode() !== 200) console.log('Push mislukt: ' + a.getContentText());
  });
}

/** Handmatig uitvoeren in Apps Script om de pushmeldingen te testen. */
function testPush() {
  stuurPush_('Test', 'Pushmeldingen werken!', 0);
}

/** Controleert of de Sheet berichten mag sturen via Firebase (zie het uitvoeringslogboek). */
function controleerFirebase() {
  var a = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/messages:send', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FIREBASE_PROJECT },
    payload: JSON.stringify({ message: { token: 'test', data: { test: '1' } } })
  });
  console.log(a.getResponseCode() + ' ' + a.getContentText());
}

function scanPagina_(locId) {
  var loc = locaties_().filter(function (l) { return l.id === String(locId); })[0];
  var t = HtmlService.createTemplate(SCAN_HTML);
  t.locId = String(locId);
  t.locNaam = loc ? loc.naam : '';
  t.geldig = !!loc;
  t.problemen = PROBLEMEN;
  t.logos = logos_();
  t.sodexoLogo = SODEXO_LOGO;
  return t.evaluate()
    .setTitle('Melding – Cleaning')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Logo's (bv. Duracell en Sodexo) uit het tabblad Instellingen. */
function logos_() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('logos');
  if (c) return JSON.parse(c);
  var w = tab_(TAB_INSTELLINGEN).getRange('B2:B3').getValues();
  var lijst = w.map(function (r) { return String(r[0] || '').trim(); })
    .filter(function (u) { return /^https:\/\//.test(u); })
    .map(function (u) {
      var m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/);
      return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w400' : u;
    });
  cache.put('logos', JSON.stringify(lijst), 300);
  return lijst;
}

/* ---------- Locaties / QR-codes ---------- */

function locaties_() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('locaties');
  if (c) return JSON.parse(c);
  var lijst = locatiesUitSheet_();
  try { cache.put('locaties', JSON.stringify(lijst), 600); } catch (e) { }
  return lijst;
}

function vergeetLocaties_() { CacheService.getScriptCache().remove('locaties'); }

function locatiesUitSheet_() {
  return rijen_(TAB_LOCATIES).rijen.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    return {
      id: String(r[0]), gebouw: String(r[1]), verdieping: String(r[2]), ruimte: String(r[3]),
      plaats: String(r[4]), nummer: String(r[5]), naam: String(r[6])
    };
  });
}

function locatieOpslaan_(p) {
  vergeetLocaties_();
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
          vergeetLocaties_();
          return locatieObj_(id, waarden);
        }
      }
      throw new Error('QR-code niet gevonden');
    }
    id = 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 9);
    t.sh.appendRow([id].concat(waarden.map(tekst_)).concat([new Date()]));
    vergeetLocaties_();
    return locatieObj_(id, waarden);
  });
}

function locatieObj_(id, w) {
  return { id: id, gebouw: w[0], verdieping: w[1], ruimte: w[2], plaats: w[3], nummer: w[4], naam: w[5] };
}

function locatieVerwijderen_(id) {
  vergeetLocaties_();
  return metSlot_(function () {
    var t = rijen_(TAB_LOCATIES);
    for (var i = 0; i < t.rijen.length; i++) {
      if (String(t.rijen[i][0]) === String(id)) { t.sh.deleteRow(i + 2); vergeetLocaties_(); return true; }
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
    if (naam === TAB_INSTELLINGEN) {
      sh.getRange(1, 1, 3, 2).setValues([
        ['Instelling', 'Waarde'],
        ['Logo 1 (link naar afbeelding, bv. Duracell)', ''],
        ['Logo 2 (link naar afbeelding, bv. Sodexo)', '']
      ]);
      sh.getRange(1, 1, 1, 2).setFontWeight('bold');
      sh.setColumnWidth(1, 320);
      sh.setColumnWidth(2, 420);
      return sh;
    }
    var kop = naam === TAB_MELDINGEN ? KOP_MELDINGEN : naam === TAB_LOCATIES ? KOP_LOCATIES :
      naam === TAB_LOGBOEK ? KOP_LOGBOEK : KOP_GEBRUIKERS;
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

function fout_(bericht, code) { var e = new Error(bericht); e.code = code; return e; }

function ms_(v) { return v instanceof Date ? v.getTime() : (Number(v) || 0); }

function schoon_(s) { return String(s == null ? '' : s).trim(); }

/** Bewaar als tekst: voorkomt formules (=...) en dat 0470... zijn nul verliest. */
function tekst_(s) { s = String(s == null ? '' : s); return s ? "'" + s : ''; }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Scanpagina (HTML) ---------- */
var SCAN_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\n  header { background: #fff; padding: 24px 20px 16px; border-bottom: 1px solid #E3E6EA; }\n  .sub { margin: 0; font-size: 13px; color: #56606B; }\n  h1 { margin: 4px 0 0; font-size: 22px; }\n  main { padding: 18px 20px 28px; max-width: 520px; margin: 0 auto; }\n  h2 { margin: 0 0 14px; font-size: 18px; text-align: center; }\n  .faces { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }\n  .face { height: 128px; border-radius: 18px; border: 1px solid #D5D9DE; background: #fff; display: flex; flex-direction: column;\n          align-items: center; justify-content: center; gap: 8px; font-weight: 600; font-size: 15px; font-family: inherit; color: #17202A; cursor: pointer; }\n  .face.on.blij { border: 3px solid #22A06B; }\n  .face.on.prob { border: 3px solid #E8590C; }\n  section { margin-top: 18px; display: flex; flex-direction: column; gap: 10px; }\n  .ok { margin: 0; text-align: center; color: #1B6B4A; font-weight: 600; }\n  .vraag { margin: 0; font-weight: 600; }\n  .chips { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }\n  .chip { min-height: 50px; border-radius: 12px; border: 1px solid #D5D9DE; background: #fff; font-weight: 600; font-size: 14px; font-family: inherit; color: #17202A; cursor: pointer; }\n  .chip.on { border: 2px solid #0F766E; background: #F0FDFA; color: #0F766E; }\n  .chip.breed { grid-column: 1 / -1; }\n  label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\n  textarea, input { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-weight: 400; font-size: 16px; font-family: inherit; width: 100%; }\n  input { height: 46px; }\n  .twee { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }\n  .fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 14px 0 0; }\n  .send { margin-top: 10px; width: 100%; height: 54px; border: none; border-radius: 14px; background: #0F766E; color: #fff; font-weight: 600; font-size: 16px; font-family: inherit; cursor: pointer; }\n  .send:disabled { background: #9AA3AD; }\n  .klein { text-align: center; font-size: 12px; color: #56606B; margin: 8px 0 0; }\n  .klaar { text-align: center; padding-top: 40px; }\n  [hidden] { display: none !important; }\n  .logos { display: flex; align-items: center; gap: 20px; margin-bottom: 14px; }\n  .logos img { height: 40px; max-width: 45%; object-fit: contain; }\n  .voet { max-width: 520px; margin: 0 auto; padding: 8px 20px 32px; text-align: center; }\n  .voet img { height: 34px; display: block; margin: 0 auto 6px; }\n  .voet p { margin: 0; font-size: 12px; color: #56606B; }\n</style>\n</head>\n<body data-loc=\"<?= locId ?>\">\n<? if (!geldig) { ?>\n  <main class=\"klaar\">\n    <h1>Deze QR-code is niet meer geldig</h1>\n    <p class=\"sub\">Laat het weten aan het cleaning-team.</p>\n  </main>\n<? } else { ?>\n  <header>\n    <? if (logos.length) { ?>\n      <div class=\"logos\"><? for (var j = 0; j < logos.length; j++) { ?><img src=\"<?= logos[j] ?>\" alt=\"\"><? } ?></div>\n    <? } ?>\n    <p class=\"sub\">Je scande de QR-code van</p>\n    <h1><?= locNaam ?></h1>\n  </header>\n\n  <main id=\"formulier\">\n    <h2>Hoe vind je het hier?</h2>\n    <div class=\"faces\">\n      <button type=\"button\" class=\"face blij\" id=\"b-blij\" onclick=\"kies('Blij')\">\n        <svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><circle cx=\"23\" cy=\"26\" r=\"4\" fill=\"#fff\"/><circle cx=\"41\" cy=\"26\" r=\"4\" fill=\"#fff\"/><path d=\"M19 38c4 8 22 8 26 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\"/></svg>\n        Alles in orde\n      </button>\n      <button type=\"button\" class=\"face prob\" id=\"b-prob\" onclick=\"kies('Probleem')\">\n        <svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#E8590C\"/><circle cx=\"23\" cy=\"26\" r=\"4\" fill=\"#fff\"/><circle cx=\"41\" cy=\"26\" r=\"4\" fill=\"#fff\"/><path d=\"M20 46c4-8 20-8 24 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\"/></svg>\n        Er is een probleem\n      </button>\n    </div>\n\n    <section id=\"s-blij\" hidden>\n      <p class=\"ok\">Fijn om te horen, bedankt!</p>\n      <label>Iets positiefs kwijt? (niet verplicht)\n        <textarea id=\"opm-blij\" rows=\"2\" maxlength=\"500\" placeholder=\"Bv. altijd netjes, goed bezig!\"></textarea>\n      </label>\n    </section>\n\n    <section id=\"s-prob\" hidden>\n      <p class=\"vraag\">Wat is er aan de hand?</p>\n      <div class=\"chips\">\n        <? for (var i = 0; i < problemen.length; i++) { ?>\n          <button type=\"button\" class=\"chip<?= i === problemen.length - 1 && problemen.length % 2 === 1 ? ' breed' : '' ?>\"\n                  data-p=\"<?= problemen[i] ?>\" onclick=\"kiesProbleem(this)\"><?= problemen[i] ?></button>\n        <? } ?>\n      </div>\n      <label>Opmerking (niet verplicht)\n        <textarea id=\"opm-prob\" rows=\"2\" maxlength=\"500\" placeholder=\"Bv. ook de vuilbak zit vol\"></textarea>\n      </label>\n    </section>\n\n    <section id=\"s-pers\" hidden>\n      <div class=\"twee\">\n        <label>Je naam *<input id=\"naam\" maxlength=\"80\" placeholder=\"Verplicht\" autocomplete=\"name\" oninput=\"bijwerken()\"></label>\n        <label>Intern nr<input id=\"nr\" maxlength=\"30\" placeholder=\"Niet verplicht\" inputmode=\"numeric\"></label>\n      </div>\n      <label>GSM of intern telefoonnr, zodat we je kunnen bellen\n        <input id=\"tel\" type=\"tel\" maxlength=\"30\" placeholder=\"Niet verplicht\" autocomplete=\"tel\">\n      </label>\n    </section>\n\n    <p class=\"fout\" id=\"fout\"></p>\n    <button type=\"button\" class=\"send\" id=\"send\" disabled onclick=\"verstuur()\">Versturen</button>\n    <p class=\"klein\">Velden met * zijn verplicht · geen app of login nodig</p>\n  </main>\n\n  <main id=\"klaar\" class=\"klaar\" hidden>\n    <svg width=\"88\" height=\"88\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><path d=\"M19 33l9 9 17-19\" fill=\"none\" stroke=\"#fff\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>\n    <h1>Bedankt!</h1>\n    <p class=\"sub\" id=\"klaar-tekst\">Je melding is goed ontvangen.</p>\n  </main>\n\n  <footer class=\"voet\">\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n    <p>Je melding gaat rechtstreeks naar het Sodexo cleaning-team</p>\n  </footer>\n\n  <script>\n    var soort = null, probleem = null;\n    function $(id) { return document.getElementById(id); }\n\n    function kies(s) {\n      soort = s;\n      $('b-blij').classList.toggle('on', s === 'Blij');\n      $('b-prob').classList.toggle('on', s === 'Probleem');\n      $('s-blij').hidden = s !== 'Blij';\n      $('s-prob').hidden = s !== 'Probleem';\n      $('s-pers').hidden = false;\n      bijwerken();\n    }\n\n    function kiesProbleem(el) {\n      probleem = el.getAttribute('data-p');\n      var chips = document.querySelectorAll('.chip');\n      for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('on', chips[i] === el);\n      bijwerken();\n    }\n\n    function bijwerken() {\n      var naamOk = $('naam') && $('naam').value.trim().length > 0;\n      $('send').disabled = !naamOk || !(soort === 'Blij' || (soort === 'Probleem' && probleem));\n      $('fout').textContent = '';\n    }\n\n    function verstuur() {\n      var knop = $('send');\n      var opm = soort === 'Blij' ? $('opm-blij').value : $('opm-prob').value;\n      if (soort === 'Probleem' && probleem === 'Iets anders' && !opm.trim()) {\n        $('fout').textContent = 'Beschrijf kort wat er aan de hand is.';\n        return;\n      }\n      knop.disabled = true;\n      // Meteen bedanken; het versturen loopt op de achtergrond verder\n      $('klaar-tekst').textContent = 'Je melding wordt verstuurd…';\n      $('formulier').hidden = true;\n      $('klaar').hidden = false;\n      window.scrollTo(0, 0);\n      google.script.run\n        .withSuccessHandler(function (res) {\n          $('klaar-tekst').textContent = (res && res.dubbel)\n            ? 'Dit probleem is al gemeld en we zijn ermee bezig. Bedankt!'\n            : 'Je melding is goed ontvangen.';\n        })\n        .withFailureHandler(function (e) {\n          $('klaar').hidden = true;\n          $('formulier').hidden = false;\n          $('fout').textContent = String((e && e.message) || 'Versturen mislukt, probeer opnieuw.').replace(/^Error:\\s*/, '');\n          knop.disabled = false;\n          knop.textContent = 'Versturen';\n        })\n        .verstuurMelding({\n          locId: document.body.getAttribute('data-loc'),\n          soort: soort,\n          probleem: soort === 'Probleem' ? probleem : '',\n          opmerking: soort === 'Blij' ? $('opm-blij').value : $('opm-prob').value,\n          naam: $('naam').value,\n          nr: $('nr').value,\n          tel: $('tel').value\n        });\n    }\n  </script>\n<? } ?>\n</body>\n</html>\n";
