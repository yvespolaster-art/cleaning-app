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
var TAB_STATISTIEK = 'Statistiek';

var KOP_MELDINGEN = ['ID', 'Tijd', 'LocatieID', 'Locatie', 'Soort', 'Probleem', 'Opmerking',
  'Naam', 'InternNr', 'Telefoon', 'Status', 'OpgelostDoor', 'OpgelostOp'];
var KOP_LOCATIES = ['ID', 'Gebouw', 'Verdieping', 'Ruimte', 'Plaats', 'Nummer', 'Naam', 'Aangemaakt', 'Soort', 'Keuzes', 'Kleur', 'Site'];
var TAB_REGISTRATIES = 'Registraties';
var KOP_REGISTRATIES = ['ID', 'Tijd', 'LocatieID', 'Locatie', 'Naam', 'Handpapier', 'Zeep', 'Toiletpapier',
  'Sanitair/douche', 'Vloer', 'Wekelijks'];
var KOP_GEBRUIKERS = ['Email', 'Naam', 'Voornaam', 'Status', 'Rol', 'Aangevraagd', 'LaatstGezien', 'PushToken', 'Registraties', 'Bedrijf', 'Site'];

/* Meerdere bedrijven: elk bedrijf heeft één of meer sites (bv. Duracell Heist = 1460, Aarschot = 0438). */
var TAB_BEDRIJVEN = 'Bedrijven';
var TAB_SITES = 'Sites';
var TAB_UITNODIGINGEN = 'Uitnodigingen';
var KOP_BEDRIJVEN = ['ID', 'Naam', 'Aangemaakt'];
var KOP_SITES = ['Code', 'BedrijfID', 'Naam', 'Aangemaakt'];
var KOP_UITNODIGINGEN = ['Code', 'BedrijfID', 'SiteCode', 'Email', 'Rol', 'Aangemaakt', 'VerlooptOp', 'GebruiktDoor', 'GebruiktOp', 'Door'];
/** Site van alle QR-codes die nog geen site hebben (alles van vóór de bedrijven). */
var STANDAARD_SITE = '1460';
var UITNODIGING_DAGEN = 14;
var KOP_LOGBOEK = ['Tijd', 'Email', 'Naam', 'Actie'];
var KOP_STATISTIEK = ['Maand', 'Locatie', 'Soort', 'Probleem', 'Aantal'];

var PROBLEMEN = ['Zeep op', 'Handdoekrol op', 'WC-papier op', 'Vuil', 'Iets anders'];

/** Soorten QR-codes: elk een eigen kleur en eigen keuzes op de scanpagina. */
var SOORTEN = {
  'Sanitair': { kleur: '#1B8A4B', titel: 'Sanitair blok', problemen: PROBLEMEN },
  'Registratie': { kleur: '#C62828', titel: 'Registratie Sodexo', problemen: [] },
  'Vergaderzaal': { kleur: '#1E5BB8', titel: 'Vergaderzaal',
    problemen: ['Niet opgeruimd', 'Vuilbak vol', 'Tafel niet proper', 'Vloer vuil', 'Iets anders'] },
  'Bureau': { kleur: '#17202A', titel: "Bureau",
    problemen: ['Vuilbak vol', 'Bureau stoffig', 'Vloer vuil', 'Ramen vuil', 'Iets anders'] }
};
function soortVan_(s) { return SOORTEN[s] ? s : 'Sanitair'; }

/** Kleuren per afdeling (alleen voor het scherm): te kiezen in de app, Instellingen → QR-code instellingen. */
function kleuren_() {
  var bewaard = {};
  try { bewaard = JSON.parse(PropertiesService.getScriptProperties().getProperty('KLEUREN') || '{}'); } catch (e) { }
  var uit = {};
  Object.keys(SOORTEN).forEach(function (k) { uit[k] = geldigeKleur_(bewaard[k]) || SOORTEN[k].kleur; });
  return uit;
}
function geldigeKleur_(k) { return /^#[0-9A-Fa-f]{6}$/.test(String(k || '')) ? String(k).toUpperCase() : ''; }
function kleurZetten_(soort, kleur, door) {
  if (!door.beheerder) throw new Error('Alleen de beheerder kan de kleuren veranderen.');
  if (!geldigeKleur_(kleur)) throw new Error('Ongeldige kleur');
  var props = PropertiesService.getScriptProperties();
  var alles = {};
  try { alles = JSON.parse(props.getProperty('KLEUREN') || '{}'); } catch (e) { }
  alles[soortVan_(soort)] = geldigeKleur_(kleur);
  props.setProperty('KLEUREN', JSON.stringify(alles));
  return kleuren_();
}

/** De keuzes op de scanpagina per soort: zelf aan te passen in de app (QR → Keuzes aanpassen). */
function keuzes_() {
  var bewaard = {};
  try { bewaard = JSON.parse(PropertiesService.getScriptProperties().getProperty('KEUZES') || '{}'); } catch (e) { }
  var uit = {};
  ['Sanitair', 'Vergaderzaal', 'Bureau'].forEach(function (k) {
    var lijst = (bewaard[k] && bewaard[k].length) ? bewaard[k] : SOORTEN[k].problemen;
    uit[k] = lijst.filter(function (x) { return x !== 'Iets anders'; }).concat(['Iets anders']);
  });
  return uit;
}
/** Keuzes voor één QR: eigen keuzes van die QR als die er zijn, anders die van de afdeling. */
function problemenVan_(soort, loc) {
  soort = soortVan_(soort);
  if (soort === 'Registratie') return [];
  if (loc && loc.keuzes && loc.keuzes.length) return loc.keuzes.concat(['Iets anders']);
  return keuzes_()[soort];
}

function leesKeuzeLijst_(json) {
  var lijst = [];
  try { lijst = JSON.parse(json || '[]'); } catch (e) { lijst = []; }
  if (!Array.isArray(lijst)) return [];
  return lijst.map(schoon_).map(function (x) { return x.slice(0, 40); })
    .filter(function (x, i, a) { return x && x !== 'Iets anders' && a.indexOf(x) === i; }).slice(0, 9);
}

function keuzesOpslaan_(soort, lijstJson) {
  soort = soortVan_(soort);
  if (soort === 'Registratie') throw new Error('Voor de registratie kun je geen keuzes aanpassen.');
  var lijst = [];
  try { lijst = JSON.parse(lijstJson || '[]'); } catch (e) { throw new Error('Ongeldige lijst'); }
  lijst = lijst.map(schoon_).map(function (x) { return x.slice(0, 40); })
    .filter(function (x, i, a) { return x && x !== 'Iets anders' && a.indexOf(x) === i; }).slice(0, 9);
  if (!lijst.length) throw new Error('Zet minstens één keuze in de lijst.');
  var props = PropertiesService.getScriptProperties();
  var alles = {};
  try { alles = JSON.parse(props.getProperty('KEUZES') || '{}'); } catch (e) { }
  alles[soort] = lijst;
  props.setProperty('KEUZES', JSON.stringify(alles));
  return keuzes_();
}

/** Wat de kuisploeg kan aanvinken op een Registratie-QR (zoals de papieren lijst). */
var TAKEN = [
  { k: 'handpapier', kort: 'Handpapier', ico: '🤲', groep: 'aangevuld', melding: 'Handdoekrol op' },
  { k: 'zeep', kort: 'Zeep', ico: '🧴', groep: 'aangevuld', melding: 'Zeep op' },
  { k: 'toiletpapier', kort: 'Toiletpapier', ico: '🧻', groep: 'aangevuld', melding: 'WC-papier op' },
  { k: 'sanitair', kort: 'Sanitair / douche', ico: '🚽', groep: 'gereinigd', melding: 'Vuil' },
  { k: 'vloer', kort: 'Vloer', ico: '🧹', groep: 'gereinigd', melding: 'Vuil' },
  { k: 'wekelijks', kort: '1x per week', ico: '🧪', groep: 'gereinigd', melding: '' }
];

/** Firebase-project voor directe pushmeldingen (leeg = uit). */
var FIREBASE_PROJECT = 'cleaning-melding-app';
var FIREBASE_API_KEY = 'AIzaSyAPqb-_8X9sLr_kefD8o7OdOEfSlieiyRA';
/** Firebase-project van de Automaten app (colastock-dadcc). Een login daar wordt ook aanvaard,
 *  zodat het gezamenlijke dashboard (kuis + koffie) met één login werkt. Herkend op e-mailadres. */
var AUTOMATEN_API_KEY = 'AIzaSyBwXxi89XcNFYSscIPpGq4eSGUYDKYXnNo';
/** Link achter "Dashboard openen" in de app. Leeg = het dashboard van Cleaning Melding.
 *  Staat het gezamenlijke dashboard online, vul dan bv. 'https://colastock-dadcc.web.app/beheer/' in. */
var GEDEELD_DASHBOARD_URL = '';

/** Vaste link van de web-app (de implementatie die de app en de QR-codes gebruiken). */
var WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbzF0MFCIRiDOEi1-A5j4P00APBKe4PDUEojaTAy1AOC3NZdGHDCxAUrwdtL0qe_7P3QEg/exec';

/** Openbare scanpagina's op Firebase Hosting (zonder Google-balk). Nieuwe QR-codes wijzen hierheen;
 *  oude QR-codes met WEB_APP_URL?loc=... blijven ook werken. */
var FIREBASE_URL = 'https://colastock-dadcc.web.app/cleaning/';

/** Sodexo-logo onderaan het scanformulier. */
var SODEXO_LOGO = 'https://raw.githubusercontent.com/yvespolaster-art/cleaning-app/main/logos/sodexo.png';
var YP_LOGO = 'https://raw.githubusercontent.com/yvespolaster-art/cleaning-app/main/logos/yp.png';

/** Deze Google-accounts zijn automatisch beheerder. */
var BEHEERDERS = ['yves.polaster@gmail.com', 'yves.polaster@sodexo.com'];

/** Link naar de privacyverklaring (zelfde tekst als bron/privacy.html). */
var PRIVACY_URL = WEB_APP_URL + '?privacy=1';

/* ---------- Menu in de Google Sheet ---------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Cleaning app')
    .addItem('Toon beheerders', 'toonGegevens')
    .addItem('Tabbladen aanmaken / controleren', 'installeer')
    .addItem('Online dashboard openen', 'toonDashboard')
    .addSeparator()
    .addItem('Automatisch opruimen aanzetten (privacy)', 'opruimenInstalleren')
    .addItem('Nu opruimen (privacy)', 'opruimen')
    .addItem('Privacyverklaring openen', 'toonPrivacy')
    .addToUi();
}

/** Menu: toont de link naar het online dashboard. */
function toonDashboard() {
  var url = WEB_APP_URL + '?dashboard=1';
  var html = HtmlService.createHtmlOutput(
    '<p style="font-family:sans-serif">Open het dashboard (bewaar de link als bladwijzer):</p>' +
    '<p style="font-family:sans-serif"><a href="' + url + '" target="_blank">Dashboard openen</a></p>' +
    '<p style="font-family:sans-serif;font-size:11px;word-break:break-all;color:#666">' + url + '</p>').setWidth(460).setHeight(180);
  SpreadsheetApp.getUi().showModalDialog(html, 'Online dashboard');
}

function installeer() {
  tab_(TAB_MELDINGEN);
  tab_(TAB_LOCATIES);
  tab_(TAB_GEBRUIKERS).getRange(1, 1, 1, KOP_GEBRUIKERS.length).setValues([KOP_GEBRUIKERS]).setFontWeight('bold');
  tab_(TAB_INSTELLINGEN);
  tab_(TAB_LOGBOEK);
  tab_(TAB_STATISTIEK);
  tab_(TAB_BEDRIJVEN);
  tab_(TAB_SITES);
  tab_(TAB_UITNODIGINGEN);
  kopAanvullen_(TAB_GEBRUIKERS, KOP_GEBRUIKERS);
  kopAanvullen_(TAB_LOCATIES, KOP_LOCATIES);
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
  if (p.html === '1') return paginaAlsJson_(p);
  if (p.privacy) return privacyPagina_(p.taal);
  if (p.loc) return scanPagina_(p.loc);
  if (p.dash || p.dashboard || p.uitnodiging) return dashboardPagina_(p);
  if (p.overzicht) return overzichtPagina_(p);
  if (p.voorbeeld === 'registratie') return registratiePagina_({ id: 'voorbeeld', naam: 'Voorbeeld · WC dames · Gelijkvloers' });
  return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">Cleaning app is actief.</p>');
}

/** Firebase-pagina vraagt de HTML op (brug.js); links naar de privacyverklaring wijzen dan ook naar Firebase. */
function paginaAlsJson_(p) {
  try {
    var uit = null;
    if (p.privacy) uit = privacyPagina_(p.taal);
    else if (p.loc) uit = scanPagina_(p.loc);
    else if (p.overzicht) uit = overzichtPagina_(p);
    else if (p.voorbeeld === 'registratie') uit = registratiePagina_({ id: 'voorbeeld', naam: 'Voorbeeld · WC dames · Gelijkvloers' });
    if (!uit) return json_({ ok: false, error: 'Onbekende pagina' });
    var html = uit.getContent().split(PRIVACY_URL).join(FIREBASE_URL + '?privacy=1');
    return json_({ ok: true, data: { title: uit.getTitle(), html: html } });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/** Oproepen vanuit de Firebase-pagina's (vervangt google.script.run). Alleen deze openbare functies. */
function doPost(e) {
  try {
    var b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var toegelaten = { verstuurMelding: verstuurMelding, verstuurRegistratie: verstuurRegistratie,
      overzichtData: overzichtData, oplossenWeb: oplossenWeb,
      // Gezamenlijk dashboard (Firebase): vraagt een geldige login, controleert zelf wie wat mag zien
      dashboardGegevens: dashboardGegevens, kuisVoorBeheer: kuisVoorBeheer,
      // Dashboard van de Automaten app (colastock-dadcc): rechten per persoon uit Firestore
      fbDashboard: fbDashboard, fbKuisGebruikers: fbKuisGebruikers, fbKuisGebruikerZetten: fbKuisGebruikerZetten };
    var fn = Object.prototype.hasOwnProperty.call(toegelaten, b.fn) ? toegelaten[b.fn] : null;
    if (!fn) return json_({ ok: false, error: 'Onbekende actie' });
    return json_({ ok: true, data: fn.apply(null, Array.isArray(b.args) ? b.args : []) });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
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
    var br = bereik_(gebruiker);   // null = alles, anders de sites die deze gebruiker mag zien
    if (br && !br.length && ['ping', 'profiel', 'pushToken'].indexOf(p.action) < 0) {
      throw fout_('Je hebt nog geen site toegewezen gekregen. Vraag het aan je beheerder.', 'GEEN_TOEGANG');
    }
    switch (p.action) {
      case 'ping':
        return json_({ ok: true, data: { sheetUrl: SpreadsheetApp.getActive().getUrl(), naam: gebruiker.naam } });
      case 'profiel':
        return json_({ ok: true, data: profiel_(ik.email, p.voornaam, p.naam) });
      case 'meldingen':
        return json_({ ok: true, data: binnen_(br, meldingen_(p.open === '1', Number(p.since) || 0)) });
      case 'oplossen':
        magItem_(br, meldingen_(false, 0), p.id);
        return json_({ ok: true, data: oplossen_(p.id, gebruiker.naam) });
      case 'meldingVerwijderen':
        magItem_(br, meldingen_(false, 0), p.id);
        return json_({ ok: true, data: meldingVerwijderen_(p.id) });
      case 'locaties':
        return json_({ ok: true, data: binnen_(br, locaties_()) });
      case 'locatieOpslaan':
        if (br) { if (p.id) magLocatie_(br, p.id); p.site = (p.id ? '' : br[0]); }
        return json_({ ok: true, data: locatieOpslaan_(p) });
      case 'locatieVerwijderen':
        magLocatie_(br, p.id);
        return json_({ ok: true, data: locatieVerwijderen_(p.id) });
      case 'gebruikers':
        alleenBeheerder_(gebruiker, 'de gebruikers beheren');
        return json_({ ok: true, data: gebruikers_() });
      case 'gebruikerRegistraties':
        return json_({ ok: true, data: gebruikerRegistraties_(p.doel, p.aan === '1', gebruiker) });
      case 'gebruikerZetten':
        alleenBeheerder_(gebruiker, 'mensen toelaten of verwijderen');
        return json_({ ok: true, data: gebruikerZetten_(p.doel, p.status, gebruiker) });
      case 'logboek':
        alleenBeheerder_(gebruiker);
        return json_({ ok: true, data: logboekLijst_() });
      case 'logboekVerwijderen':
        alleenBeheerder_(gebruiker);
        return json_({ ok: true, data: logboekRegelVerwijderen_(p.tijd, p.email, p.actie) });
      case 'logboekWissen':
        alleenBeheerder_(gebruiker);
        return json_({ ok: true, data: logboekWissen_() });
      case 'kleuren':
        if (p.soort) return json_({ ok: true, data: kleurZetten_(p.soort, p.kleur, gebruiker) });
        return json_({ ok: true, data: kleuren_() });
      case 'keuzes':
        return json_({ ok: true, data: keuzes_() });
      case 'keuzesOpslaan':
        return json_({ ok: true, data: keuzesOpslaan_(p.soort, p.lijst) });
      case 'registraties':
        if (!gebruiker.registraties) throw new Error('Je hebt geen toegang tot de registraties.');
        return json_({ ok: true, data: binnen_(br, registraties_(Number(p.since) || 0).filter(function (x) {
          return !Number(p.tot) || x.tijd < Number(p.tot);
        })) });
      case 'registratieVerwijderen':
        if (!gebruiker.registraties) throw new Error('Je hebt geen toegang tot de registraties.');
        magItem_(br, registraties_(0), p.id);
        return json_({ ok: true, data: registratieVerwijderen_(p.id) });
      case 'dashRegistraties':
        if (p.aan === '1' || p.aan === '0') return json_({ ok: true, data: dashRegistratiesZetten_(p.aan === '1', gebruiker) });
        return json_({ ok: true, data: dashRegistraties_() });
      case 'dashboard':
        return json_({ ok: true, data: { url: GEDEELD_DASHBOARD_URL || (WEB_APP_URL + '?dashboard=1') } });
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
  var opzoeken = function (key) {
    return UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + key, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ idToken: idToken })
    });
  };
  var a = opzoeken(FIREBASE_API_KEY);
  // Geen login van Cleaning Melding? Misschien een login van de Automaten app (gezamenlijk dashboard).
  if (a.getResponseCode() !== 200) a = opzoeken(AUTOMATEN_API_KEY);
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
  var g = null;
  if (s.status === 'Actief') { try { g = controleer_(s.email); s.registraties = g.registraties; } catch (e) { } }
  if (p.met === 'meldingen' && g) s.meldingen = binnen_(bereik_(g), meldingen_(true, Number(p.since) || 0));
  if (g) {
    var si = siteLabel_(g); s.site = si.naam; s.meerdereSites = si.meerdere;
    // Voor Instellingen: op welke site(s) zit je, met de sitecode (bv. Duracell Heist · 1460)
    var br = bereik_(g);
    s.sites = (br || Object.keys(sitesData_().sites)).map(function (c) { return { code: c, naam: siteNaam_(c) }; });
  }
  return s;
}

/** Welke site toont de app bovenaan? Eén site = haar naam (bv. Duracell Aarschot); meerdere = bedrijf of "Alle sites". */
function siteLabel_(g) {
  var br = bereik_(g), d = sitesData_();
  var alle = Object.keys(d.sites);
  if (!br) return alle.length === 1 ? { naam: siteNaam_(alle[0]), meerdere: false } : { naam: alle.length ? 'Alle sites' : '', meerdere: alle.length > 1 };
  if (!br.length) return { naam: 'Nog geen site', meerdere: false };
  if (br.length === 1) return { naam: siteNaam_(br[0]), meerdere: false };
  return { naam: br.map(function (c) { return (siteInfo_(c) || {}).naam || c; }).join(' + '), meerdere: true };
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
    try { stuurPush_('Nieuwe toegangsaanvraag', ik.naam + ' (' + ik.email + ') vraagt toegang', 0, true); } catch (e) { console.log(e); }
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

function alleenBeheerder_(g, wat) {
  if (!g.beheerder) throw fout_('Alleen de beheerder kan ' + (wat || 'het logboek bekijken') + '.', 'GEEN_BEHEERDER');
}

function controleer_(email) {
  var t = rijen_(TAB_GEBRUIKERS);
  var i = zoekGebruiker_(t, email);
  if (i >= 0 && isActief_(t.rijen[i])) {
    // Snelheid: 'laatst gezien' hoogstens om het kwartier wegschrijven
    if (Date.now() - ms_(t.rijen[i][6]) > 15 * 60 * 1000) t.sh.getRange(i + 2, 7).setValue(new Date());
    var superadmin = isBeheerderMail_(t.rijen[i][0]);
    var beheerder = superadmin || String(t.rijen[i][4]) === 'Beheerder';
    return {
      email: email, naam: String(t.rijen[i][1]), rol: String(t.rijen[i][4]), beheerder: beheerder,
      superadmin: superadmin, bedrijfsadmin: String(t.rijen[i][4]) === 'Bedrijfsadmin',
      bedrijf: superadmin ? '' : String(t.rijen[i][9] || '').trim(),
      site: superadmin ? '' : sitesUitTekst_(t.rijen[i][10])[0] || '',
      sites: superadmin ? [] : sitesUitTekst_(t.rijen[i][10]),
      registraties: beheerder || String(t.rijen[i][8] || '').trim().toLowerCase() !== 'nee'
    };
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
      aangevraagd: ms_(r[5]), laatstGezien: ms_(r[6]),
      registraties: s.rol === 'Beheerder' || String(r[8] || '').trim().toLowerCase() !== 'nee'
    };
  });
}

/** Mag deze gebruiker de registraties zien (app en dashboard)? */
function gebruikerRegistraties_(email, aan, door) {
  if (!door.beheerder) throw new Error('Alleen een beheerder kan dit veranderen.');
  email = String(email).toLowerCase();
  var naam = metSlot_(function () {
    var t = rijen_(TAB_GEBRUIKERS);
    if (t.sh.getRange(1, 9).getValue() !== 'Registraties') t.sh.getRange(1, 9).setValue('Registraties').setFontWeight('bold');
    var i = zoekGebruiker_(t, email);
    if (i < 0) throw new Error('Gebruiker niet gevonden');
    t.sh.getRange(i + 2, 9).setValue(aan ? 'ja' : 'nee');
    return String(t.rijen[i][1]);
  });
  logboek_(email, naam, (aan ? 'Mag registraties zien' : 'Mag geen registraties zien') + ' (door ' + door.naam + ')');
  return true;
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

/** Eén regel uit het logboek verwijderen (gezocht op tijd, e-mail en actie). */
function logboekRegelVerwijderen_(tijd, email, actie) {
  return metSlot_(function () {
    var t = rijen_(TAB_LOGBOEK);
    for (var i = t.rijen.length - 1; i >= 0; i--) {
      var r = t.rijen[i];
      if (ms_(r[0]) === Number(tijd) && String(r[1]) === String(email) && String(r[3]) === String(actie)) {
        t.sh.deleteRow(i + 2);
        return true;
      }
    }
    throw new Error('Deze regel staat niet meer in het logboek');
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
  var siteVan = {};   // locatieId -> naam van de site (bv. Duracell Aarschot)
  locaties_().forEach(function (l) { siteVan[l.id] = siteNaam_(siteVanLoc_(l)); });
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
        status: String(r[10]), opgelostDoor: String(r[11]), opgelostOp: ms_(r[12]),
        site: siteVan[String(r[2])] || siteNaam_(standaardSite_())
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
    if (problemenVan_(loc.soort, loc).indexOf(probleem) < 0) throw new Error('Kies wat er aan de hand is.');
  }
  var opmerking = schoon_(d.opmerking).slice(0, 500);
  if (!schoon_(d.naam)) throw new Error('Vul je naam in.');
  // Opmerking in het Frans of Engels (of een andere taal)? Automatisch naar het Nederlands vertalen,
  // met het origineel erbij, zodat het team in de app alles in het Nederlands leest.
  opmerking = vertaalNaarNl_(opmerking, d.taal).slice(0, 900);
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
  if (!dubbel) {
    var titel = soort === 'Probleem' ? probleem : '😊 Alles in orde';
    try { stuurPush_(titel, loc.naam + (opmerking ? ' – ' + opmerking : ''), nieuwId, false, siteVanLoc_(loc)); } catch (e) { console.log(e); }
  }
  return { dubbel: dubbel };
}

/* ---------- Automatisch vertalen naar het Nederlands ---------- */

var TAALNAAM = { fr: 'het Frans', en: 'het Engels' };

/** Vertaalt vrije tekst naar het Nederlands (Google Translate via LanguageApp).
 *  Geeft "vertaling (vertaald uit het Frans – origineel: "…")" terug, of de tekst ongewijzigd
 *  als hij al Nederlands is of als vertalen mislukt. */
function vertaalNaarNl_(tekst, taal) {
  tekst = String(tekst || '').trim();
  if (!tekst) return '';
  taal = String(taal || '').toLowerCase();
  var bron = TAALNAAM[taal] ? taal : '';   // bij NL-scherm: taal automatisch laten herkennen
  var nl;
  try { nl = String(LanguageApp.translate(tekst, bron, 'nl') || '').trim(); } catch (e) { console.log('vertalen: ' + e); return tekst; }
  if (!nl) return tekst;
  var woorden = function (x) { return x.toLowerCase().replace(/[^a-z\u00C0-\u024F0-9 ]+/g, ' ').split(/\s+/).filter(String); };
  var a = woorden(tekst), b = woorden(nl);
  var zelfde = a.filter(function (w) { return b.indexOf(w) >= 0; }).length;
  // Bijna dezelfde woorden = het was al Nederlands: niets aanpassen
  if (!a.length || zelfde / a.length >= 0.6) return tekst;
  return nl + ' (vertaald uit ' + (TAALNAAM[bron] || 'een andere taal') + ' – origineel: \u201C' + tekst + '\u201D)';
}

/** Eenmalig uitvoeren in de editor om de toestemming voor vertalen te geven en te testen. */
function testVertalen() {
  console.log(vertaalNaarNl_('Il n\'y a plus de papier dans les toilettes du fond', 'fr'));
  console.log(vertaalNaarNl_('The soap dispenser is broken', 'en'));
  console.log(vertaalNaarNl_('De zeep is op in de linkse wasbak', 'nl'));
  console.log(vertaalNaarNl_('Le sol est très sale', 'nl'));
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

function stuurPush_(titel, tekst, id, alleenBeheerders, site) {
  if (!FIREBASE_PROJECT) return;
  var bedrijfVanSite = site ? (siteInfo_(site) || {}).bedrijfId || '' : '';
  var tokens = rijen_(TAB_GEBRUIKERS).rijen
    .filter(function (r) { return isActief_(r) && r[7]; })
    .filter(function (r) {   // alleen mensen die deze site mogen zien
      if (!site) return true;
      if (isBeheerderMail_(r[0])) return true;
      return sitesVanRij_(r).indexOf(String(site)) >= 0;
    })
    .filter(function (r) { return !alleenBeheerders || isBeheerderMail_(r[0]) || String(r[4]) === 'Beheerder'; })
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
  if (loc && loc.soort === 'Registratie') return registratiePagina_(loc);
  var soort = SOORTEN[soortVan_(loc && loc.soort)];
  var t = HtmlService.createTemplate(SCAN_HTML);
  t.locId = String(locId);
  t.locNaam = loc ? loc.naam : '';
  t.geldig = !!loc;
  t.problemen = problemenVan_(loc && loc.soort, loc);
  // Al gemelde problemen op deze plaats: meteen tonen, zodat niemand dubbel meldt
  t.alGemeld = loc ? rijen_(TAB_MELDINGEN).rijen.filter(function (r) {
    return String(r[2]) === loc.id && r[10] === 'Open';
  }).map(function (r) { return { probleem: String(r[5]), tijd: ms_(r[1]) }; }) : [];
  t.alGemeldJson = JSON.stringify(t.alGemeld).replace(/</g, '\\u003c');
  t.kleur = soort.kleur;
  t.soortTitel = soort.titel;
  t.soortKey = soortVan_(loc && loc.soort);
  t.logos = logos_();
  t.sodexoLogo = SODEXO_LOGO;
  t.privacyUrl = PRIVACY_URL;
  return t.evaluate()
    .setTitle('Melding – Cleaning')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Overzichts-QR voor de kuisploeg: één webpagina met alle meldingen
 * (open, vandaag opgelost, complimenten). Geen app of login nodig:
 * je vult één keer je naam in en tikt op "Opgelost".
 */
function overzichtPagina_(p) {
  var t = HtmlService.createTemplate(OVERZICHT_HTML);
  t.site = siteInfo_(p && p.site) ? String(p.site).trim() : '';
  t.sodexoLogo = SODEXO_LOGO;
  t.privacyUrl = PRIVACY_URL;
  return t.evaluate()
    .setTitle('Meldingen – Cleaning')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Gegevens voor de overzichtspagina (opgeroepen vanuit de pagina). */
function overzichtData(site) {
  var start = new Date(); start.setHours(0, 0, 0, 0);
  var alle = meldingen_(true, start.getTime());
  if (site && siteInfo_(site)) alle = binnen_([String(site).trim()], alle);
  var lijst = alle.map(function (m) {
    return { id: m.id, tijd: m.tijd, locatie: m.locatie, soort: m.soort, probleem: m.probleem,
      opmerking: m.opmerking, naam: m.naam, status: m.status,
      opgelostDoor: String(m.opgelostDoor || '').replace(/^'/, ''), opgelostOp: m.opgelostOp };
  });
  return { nu: Date.now(), meldingen: lijst };
}

/** "Opgelost" vanop de overzichtspagina, met de naam die de persoon invulde. */
function oplossenWeb(id, naam) {
  naam = schoon_(naam).slice(0, 80);
  if (!naam) throw new Error('Vul eerst je naam in.');
  return metSlot_(function () {
    var t = rijen_(TAB_MELDINGEN);
    for (var i = 0; i < t.rijen.length; i++) {
      if (Number(t.rijen[i][0]) === Number(id)) {
        if (t.rijen[i][10] !== 'Open') {
          return { al: true, door: String(t.rijen[i][11]).replace(/^'/, '') };
        }
        t.sh.getRange(i + 2, 11, 1, 3).setValues([['Opgelost', tekst_(naam), new Date()]]);
        return { al: false, door: naam };
      }
    }
    throw new Error('Deze melding bestaat niet meer.');
  });
}

var OVERZICHT_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n* { box-sizing: border-box; }\nbody { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\nheader { background: #fff; padding: 18px 20px 14px; border-top: 6px solid #0B6E78; border-bottom: 1px solid #E3E6EA; }\nheader img { height: 30px; display: block; margin-bottom: 8px; }\nh1 { margin: 0; font-size: 22px; }\n.sub { margin: 4px 0 0; font-size: 13px; color: #56606B; }\nmain { padding: 14px 16px 32px; max-width: 560px; margin: 0 auto; }\nlabel { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\ninput { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-size: 16px; font-family: inherit; width: 100%; height: 48px; }\n.tellers { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin: 14px 0 4px; }\n.tel { background: #fff; border-radius: 14px; padding: 10px; text-align: center; }\n.tel b { display: block; font-size: 24px; }\n.tel span { font-size: 12px; color: #56606B; }\nh2 { font-size: 16px; margin: 20px 0 8px; }\n.kaart { background: #fff; border-radius: 14px; padding: 12px 14px; margin-bottom: 8px; border-left: 5px solid #E8590C; }\n.kaart.ok { border-left-color: #22A06B; background: #F0FBF5; }\n.kaart.blij { border-left-color: #0EA5E9; }\n.rij { display: flex; justify-content: space-between; gap: 8px; }\n.prob { font-weight: 700; font-size: 16px; }\n.tijd { font-size: 12px; color: #56606B; white-space: nowrap; }\n.loc { font-size: 14px; margin-top: 2px; }\n.klein { font-size: 13px; color: #56606B; margin-top: 2px; }\n.door { font-size: 13px; color: #1B6B4A; font-weight: 600; margin-top: 2px; }\n.knop { margin-top: 10px; width: 100%; height: 46px; border: none; border-radius: 12px; background: #22A06B; color: #fff; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n.knop:disabled { background: #9AA3AD; }\n.leeg { color: #56606B; text-align: center; padding: 14px 0; margin: 0; }\n.fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 8px 0 0; font-size: 14px; }\n.vernieuw { display: block; margin: 18px auto 0; background: none; border: 1px solid #0B6E78; color: #0B6E78; border-radius: 10px; height: 40px; padding: 0 16px; font: inherit; font-weight: 600; cursor: pointer; }\n.voet { text-align: center; font-size: 12px; color: #56606B; margin-top: 10px; }\n.voet a { color: #56606B; }\nheader { position: relative; }\n.taal { position: absolute; top: 14px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n.taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n.taal button.aan { background: #0B6E78; color: #fff; }\n</style>\n</head>\n<body>\n<header>\n  <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\"><button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button><button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button><button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button></div>\n  <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\"><h1 data-t=\"titel\">Meldingen</h1><p class=\"sub\" id=\"bijgewerkt\">Laden…</p>\n</header>\n<main>\n  <label><span data-t=\"naam\">Je naam (wordt bewaard op deze gsm)</span><input id=\"naam\" maxlength=\"80\" data-ph=\"naam_ph\" placeholder=\"Voornaam en naam\" autocomplete=\"name\"></label>\n  <p class=\"klein\" data-t=\"naam_uitleg\">Je naam is verplicht om een melding op opgelost te zetten, zodat we weten wie het gedaan heeft.</p>\n  <p class=\"fout\" id=\"fout\"></p>\n  <div class=\"tellers\"><div class=\"tel\"><b id=\"t-open\">–</b><span data-t=\"t_open\">open</span></div><div class=\"tel\"><b id=\"t-ok\">–</b><span data-t=\"t_ok\">vandaag opgelost</span></div><div class=\"tel\"><b id=\"t-blij\">–</b><span data-t=\"t_blij\">tevreden</span></div></div>\n  <h2 data-t=\"h_open\">Open meldingen</h2><div id=\"open\"></div>\n  <h2 data-t=\"h_ok\">Vandaag opgelost</h2><div id=\"ok\"></div>\n  <h2 data-t=\"h_blij\">Complimenten vandaag</h2><div id=\"blij\"></div>\n  <button type=\"button\" class=\"vernieuw\" onclick=\"laad()\" data-t=\"vernieuwen\">Vernieuwen</button>\n  <p class=\"voet\" data-t=\"voet\">Vernieuwt vanzelf elke minuut</p>\n  <p class=\"voet\"><a id=\"privacy-link\" href=\"<?= privacyUrl ?>\" data-basis=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\" data-t=\"privacy\">Privacyverklaring</a></p>\n</main>\n<script>\nfunction $(id) { return document.getElementById(id); }\n/* ---------- Drie talen: Nederlands, Frans en Engels ---------- */\nvar TXT = {\n  nl: { naam_uitleg: \"Je naam is verplicht om een melding op opgelost te zetten, zodat we weten wie het gedaan heeft.\", privacy: \"Privacyverklaring\",\n    titel: \"Meldingen\", naam: \"Je naam (wordt bewaard op deze gsm)\", naam_ph: \"Voornaam en naam\",\n    t_open: \"open\", t_ok: \"vandaag opgelost\", t_blij: \"tevreden\",\n    h_open: \"Open meldingen\", h_ok: \"Vandaag opgelost\", h_blij: \"Complimenten vandaag\",\n    vernieuwen: \"Vernieuwen\", voet: \"Vernieuwt vanzelf elke minuut\", laden: \"Laden…\",\n    leeg_open: \"Niets open. Alles is in orde!\", leeg_ok: \"Nog niets opgelost vandaag.\", leeg_blij: \"Nog geen complimenten vandaag.\",\n    probleem: \"Probleem\", gemeld: \"Gemeld door {n} om {u}\", opgelost: \"✓ Opgelost\", opgelost_door: \"✓ Opgelost door {n}\",\n    inorde: \"Alles in orde 😊\", bijgewerkt: \"Bijgewerkt om {u}\", mislukt_laden: \"Laden mislukt, probeer opnieuw.\",\n    naam_eerst: \"Vul eerst je naam in, bovenaan.\", bezig: \"Bezig…\", al: \"Deze melding was al opgelost door {n}.\",\n    iemand: \"iemand anders\", mislukt: \"Opslaan mislukt, probeer opnieuw.\",\n    nu: \"net nu\", min: \"{x} min geleden\", uur: \"{x} u geleden\", dag: \"{x} d geleden\" },\n  fr: { naam_uitleg: \"Votre nom est obligatoire pour marquer un signalement comme résolu, afin de savoir qui l'a fait.\", privacy: \"Déclaration de confidentialité\",\n    titel: \"Signalements\", naam: \"Votre nom (enregistré sur ce GSM)\", naam_ph: \"Prénom et nom\",\n    t_open: \"ouverts\", t_ok: \"résolus aujourd'hui\", t_blij: \"satisfaits\",\n    h_open: \"Signalements ouverts\", h_ok: \"Résolus aujourd'hui\", h_blij: \"Compliments du jour\",\n    vernieuwen: \"Actualiser\", voet: \"S'actualise automatiquement chaque minute\", laden: \"Chargement…\",\n    leeg_open: \"Rien d'ouvert. Tout est en ordre !\", leeg_ok: \"Rien de résolu aujourd'hui.\", leeg_blij: \"Pas encore de compliments aujourd'hui.\",\n    probleem: \"Problème\", gemeld: \"Signalé par {n} à {u}\", opgelost: \"✓ Résolu\", opgelost_door: \"✓ Résolu par {n}\",\n    inorde: \"Tout est en ordre 😊\", bijgewerkt: \"Mis à jour à {u}\", mislukt_laden: \"Échec du chargement, veuillez réessayer.\",\n    naam_eerst: \"Indiquez d'abord votre nom, en haut.\", bezig: \"En cours…\", al: \"Ce signalement a déjà été résolu par {n}.\",\n    iemand: \"quelqu'un d'autre\", mislukt: \"Échec de l'enregistrement, veuillez réessayer.\",\n    nu: \"à l'instant\", min: \"il y a {x} min\", uur: \"il y a {x} h\", dag: \"il y a {x} j\" },\n  en: { naam_uitleg: \"Your name is required to mark a report as solved, so we know who did it.\", privacy: \"Privacy statement\",\n    titel: \"Reports\", naam: \"Your name (saved on this phone)\", naam_ph: \"First and last name\",\n    t_open: \"open\", t_ok: \"solved today\", t_blij: \"satisfied\",\n    h_open: \"Open reports\", h_ok: \"Solved today\", h_blij: \"Compliments today\",\n    vernieuwen: \"Refresh\", voet: \"Refreshes automatically every minute\", laden: \"Loading…\",\n    leeg_open: \"Nothing open. All good!\", leeg_ok: \"Nothing solved yet today.\", leeg_blij: \"No compliments yet today.\",\n    probleem: \"Problem\", gemeld: \"Reported by {n} at {u}\", opgelost: \"✓ Solved\", opgelost_door: \"✓ Solved by {n}\",\n    inorde: \"All good 😊\", bijgewerkt: \"Updated at {u}\", mislukt_laden: \"Loading failed, please try again.\",\n    naam_eerst: \"Please enter your name first, at the top.\", bezig: \"Working…\", al: \"This report was already solved by {n}.\",\n    iemand: \"someone else\", mislukt: \"Saving failed, please try again.\",\n    nu: \"just now\", min: \"{x} min ago\", uur: \"{x} h ago\", dag: \"{x} d ago\" }\n};\n/* Standaardkeuzes vertalen; zelf toegevoegde keuzes blijven zoals ze getypt zijn */\nvar KEUZES = {\n  fr: { \"Zeep op\": \"Plus de savon\", \"Handdoekrol op\": \"Plus d'essuie-mains\", \"WC-papier op\": \"Plus de papier toilette\",\n    \"Vuil\": \"Sale\", \"Iets anders\": \"Autre chose\", \"Niet opgeruimd\": \"Pas rangé\", \"Vuilbak vol\": \"Poubelle pleine\",\n    \"Tafel niet proper\": \"Table pas propre\", \"Vloer vuil\": \"Sol sale\", \"Bureau stoffig\": \"Bureau poussiéreux\", \"Ramen vuil\": \"Fenêtres sales\" },\n  en: { \"Zeep op\": \"Out of soap\", \"Handdoekrol op\": \"Out of paper towels\", \"WC-papier op\": \"Out of toilet paper\",\n    \"Vuil\": \"Dirty\", \"Iets anders\": \"Something else\", \"Niet opgeruimd\": \"Not tidied up\", \"Vuilbak vol\": \"Bin full\",\n    \"Tafel niet proper\": \"Table not clean\", \"Vloer vuil\": \"Floor dirty\", \"Bureau stoffig\": \"Desk dusty\", \"Ramen vuil\": \"Windows dirty\" }\n};\nvar FOUTEN = {\n  fr: { \"Vul eerst je naam in.\": \"Indiquez d'abord votre nom.\", \"Deze melding bestaat niet meer.\": \"Ce signalement n'existe plus.\" },\n  en: { \"Vul eerst je naam in.\": \"Please enter your name first.\", \"Deze melding bestaat niet meer.\": \"This report no longer exists.\" }\n};\nvar taal = \"\";\ntry { taal = localStorage.getItem(\"kuisTaal\") || \"\"; } catch (e) { }\nif (!TXT[taal]) { var nl_ = (navigator.language || \"\").toLowerCase(); taal = /^fr/.test(nl_) ? \"fr\" : /^en/.test(nl_) ? \"en\" : \"nl\"; }\nfunction T(k, n, u, x) { return ((TXT[taal] && TXT[taal][k]) || TXT.nl[k] || \"\").replace(\"{n}\", n == null ? \"\" : n).replace(\"{u}\", u == null ? \"\" : u).replace(\"{x}\", x == null ? \"\" : x); }\nfunction keuze(p) { return (KEUZES[taal] && KEUZES[taal][p]) || p; }\nvar laatste = null;\nfunction zetTaal(t) {\n  taal = t;\n  try { localStorage.setItem(\"kuisTaal\", t); } catch (e) { }\n  document.documentElement.lang = t;\n  document.title = T(\"titel\") + \" – Cleaning\";\n  [\"nl\", \"fr\", \"en\"].forEach(function (x) { $(\"t-\" + x).classList.toggle(\"aan\", x === t); });\n  var pl = document.getElementById('privacy-link'); if (pl) pl.href = pl.getAttribute('data-basis') + '&taal=' + t;\n  var a = document.querySelectorAll(\"[data-t]\");\n  for (var i = 0; i < a.length; i++) a[i].textContent = T(a[i].getAttribute(\"data-t\"));\n  var b = document.querySelectorAll(\"[data-ph]\");\n  for (var j = 0; j < b.length; j++) b[j].placeholder = T(b[j].getAttribute(\"data-ph\"));\n  $(\"fout\").textContent = \"\";\n  if (laatste) toon(laatste); else $(\"bijgewerkt\").textContent = T(\"laden\");\n}\nfunction uur(ms) { var d = new Date(ms); return (\"0\" + d.getHours()).slice(-2) + \":\" + (\"0\" + d.getMinutes()).slice(-2); }\nfunction geleden(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 1 ? T(\"nu\") : m < 60 ? T(\"min\", 0, 0, m) : m < 1440 ? T(\"uur\", 0, 0, Math.floor(m / 60)) : T(\"dag\", 0, 0, Math.floor(m / 1440)); }\nfunction el(tag, cls, tekst) { var e = document.createElement(tag); if (cls) e.className = cls; if (tekst != null) e.textContent = tekst; return e; }\ntry { $(\"naam\").value = localStorage.getItem(\"kuisNaam\") || \"\"; } catch (e) { }\n$(\"naam\").addEventListener(\"input\", function () { try { localStorage.setItem(\"kuisNaam\", $(\"naam\").value.trim()); } catch (e) { } $(\"fout\").textContent = \"\"; });\nfunction leeg(doel, tekst) { doel.appendChild(el(\"p\", \"leeg\", tekst)); }\nfunction toon(d) {\n  laatste = d;\n  var open = d.meldingen.filter(function (m) { return m.status === \"Open\" && m.soort !== \"Blij\"; }).sort(function (a, b) { return a.tijd - b.tijd; });\n  var ok = d.meldingen.filter(function (m) { return m.status === \"Opgelost\" && m.soort !== \"Blij\"; }).sort(function (a, b) { return b.opgelostOp - a.opgelostOp; });\n  var blij = d.meldingen.filter(function (m) { return m.soort === \"Blij\"; }).sort(function (a, b) { return b.tijd - a.tijd; });\n  $(\"t-open\").textContent = open.length; $(\"t-ok\").textContent = ok.length; $(\"t-blij\").textContent = blij.length;\n  var o = $(\"open\"); o.innerHTML = \"\";\n  if (!open.length) leeg(o, T(\"leeg_open\"));\n  open.forEach(function (m) {\n    var k = el(\"div\", \"kaart\"); var r = el(\"div\", \"rij\");\n    r.appendChild(el(\"div\", \"prob\", m.probleem ? keuze(m.probleem) : T(\"probleem\"))); r.appendChild(el(\"div\", \"tijd\", geleden(m.tijd)));\n    k.appendChild(r); k.appendChild(el(\"div\", \"loc\", m.locatie));\n    if (m.opmerking) k.appendChild(el(\"div\", \"klein\", \"\\u201C\" + m.opmerking + \"\\u201D\"));\n    if (m.naam) k.appendChild(el(\"div\", \"klein\", T(\"gemeld\", m.naam, uur(m.tijd))));\n    var b = el(\"button\", \"knop\", T(\"opgelost\")); b.type = \"button\";\n    b.onclick = function () { oplossen(m, b, k); };\n    k.appendChild(b); o.appendChild(k);\n  });\n  var g = $(\"ok\"); g.innerHTML = \"\";\n  if (!ok.length) leeg(g, T(\"leeg_ok\"));\n  ok.forEach(function (m) {\n    var k = el(\"div\", \"kaart ok\"); var r = el(\"div\", \"rij\");\n    r.appendChild(el(\"div\", \"prob\", m.probleem ? keuze(m.probleem) : T(\"probleem\"))); r.appendChild(el(\"div\", \"tijd\", m.opgelostOp ? uur(m.opgelostOp) : \"\"));\n    k.appendChild(r); k.appendChild(el(\"div\", \"loc\", m.locatie));\n    k.appendChild(el(\"div\", \"door\", T(\"opgelost_door\", m.opgelostDoor || \"?\")));\n    g.appendChild(k);\n  });\n  var c = $(\"blij\"); c.innerHTML = \"\";\n  if (!blij.length) leeg(c, T(\"leeg_blij\"));\n  blij.forEach(function (m) {\n    var k = el(\"div\", \"kaart blij\"); var r = el(\"div\", \"rij\");\n    r.appendChild(el(\"div\", \"prob\", m.opmerking ? \"\\u201C\" + m.opmerking + \"\\u201D\" : T(\"inorde\"))); r.appendChild(el(\"div\", \"tijd\", uur(m.tijd)));\n    k.appendChild(r); k.appendChild(el(\"div\", \"loc\", m.locatie + (m.naam ? \" \\u00B7 \" + m.naam : \"\")));\n    c.appendChild(k);\n  });\n  $(\"bijgewerkt\").textContent = T(\"bijgewerkt\", 0, uur(d.nu));\n}\nfunction laad() {\n  google.script.run.withSuccessHandler(toon)\n    .withFailureHandler(function () { $(\"bijgewerkt\").textContent = T(\"mislukt_laden\"); })\n    .overzichtData(<?!= JSON.stringify(site || \"\") ?>);\n}\nfunction oplossen(m, knop, kaart) {\n  var naam = $(\"naam\").value.trim();\n  if (!naam) { $(\"fout\").textContent = T(\"naam_eerst\"); $(\"naam\").focus(); window.scrollTo(0, 0); return; }\n  knop.disabled = true; knop.textContent = T(\"bezig\");\n  google.script.run\n    .withSuccessHandler(function (res) {\n      if (res && res.al) $(\"fout\").textContent = T(\"al\", res.door || T(\"iemand\"));\n      laad();\n    })\n    .withFailureHandler(function (e) {\n      knop.disabled = false; knop.textContent = T(\"opgelost\");\n      var fm = String((e && e.message) || \"\").replace(/^Error:\\s*/, \"\"); $(\"fout\").textContent = fm ? ((FOUTEN[taal] && FOUTEN[taal][fm]) || fm) : T(\"mislukt\");\n    })\n    .oplossenWeb(m.id, naam);\n}\nzetTaal(taal);\nlaad();\nsetInterval(laad, 60000);\n</script>\n</body>\n</html>\n";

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
      plaats: String(r[4]), nummer: String(r[5]), naam: String(r[6]), soort: soortVan_(String(r[8] || '')),
      keuzes: leesKeuzeLijst_(String(r[9] || '')),
      kleur: geldigeKleur_(r[10]),
      site: String(r[11] || '').replace(/^'/, '').trim()
    };
  });
}

function locatieOpslaan_(p) {
  vergeetLocaties_();
  var waarden = [schoon_(p.gebouw), schoon_(p.verdieping), schoon_(p.ruimte), schoon_(p.plaats),
    schoon_(p.nummer), schoon_(p.naam)].map(function (s) { return s.slice(0, 100); });
  if (!waarden[2]) throw new Error('Kies een ruimte');
  if (!waarden[5]) throw new Error('Naam ontbreekt');
  var soort = soortVan_(p.soort);
  var eigen = soort === 'Registratie' ? [] : leesKeuzeLijst_(p.keuzes);
  var eigenTekst = eigen.length ? JSON.stringify(eigen) : '';
  var eigenKleur = geldigeKleur_(p.kleur);
  var site = schoon_(p.site);
  if (site && !siteInfo_(site)) throw new Error('Onbekende site: ' + site);
  return metSlot_(function () {
    var t = rijen_(TAB_LOCATIES);
    if (t.sh.getRange(1, 12).getValue() !== 'Site') t.sh.getRange(1, 12).setValue('Site').setFontWeight('bold');
    if (t.sh.getRange(1, 9).getValue() !== 'Soort') t.sh.getRange(1, 9).setValue('Soort').setFontWeight('bold');
    if (t.sh.getRange(1, 10).getValue() !== 'Keuzes') t.sh.getRange(1, 10).setValue('Keuzes').setFontWeight('bold');
    if (t.sh.getRange(1, 11).getValue() !== 'Kleur') t.sh.getRange(1, 11).setValue('Kleur').setFontWeight('bold');
    var id = p.id ? String(p.id) : '';
    if (id) {
      for (var i = 0; i < t.rijen.length; i++) {
        if (String(t.rijen[i][0]) === id) {
          t.sh.getRange(i + 2, 2, 1, 6).setValues([waarden.map(tekst_)]);
          t.sh.getRange(i + 2, 9, 1, 3).setValues([[soort, eigenTekst, eigenKleur]]);
          if (site) t.sh.getRange(i + 2, 12).setValue(tekst_(site));
          vergeetLocaties_();
          return locatieObj_(id, waarden, soort, eigen, eigenKleur, site || String(t.rijen[i][11] || '').replace(/^'/, ''));
        }
      }
      throw new Error('QR-code niet gevonden');
    }
    id = 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 9);
    t.sh.appendRow([id].concat(waarden.map(tekst_)).concat([new Date(), soort, eigenTekst, eigenKleur, tekst_(site)]));
    var obj = locatieObj_(id, waarden, soort, eigen, eigenKleur, site);
    // Gekoppeld: bij een nieuwe QR van een sanitair blok meteen ook een Registratie-QR
    // voor dezelfde ruimte maken (tenzij die er al is, of uitgevinkt werd).
    if (soort === 'Sanitair' && String(p.ookRegistratie) !== '0') {
      var zelfde = function (a, b) { return String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); };
      var zelfdeSite = function (r) { return (String(r[11] || '').replace(/^'/, '') || standaardSite_()) === (site || standaardSite_()); };
      var bestaat = t.rijen.some(function (r) {
        return soortVan_(String(r[8] || '')) === 'Registratie' && zelfdeSite(r) && zelfde(r[1], waarden[0]) && zelfde(r[2], waarden[1]) && zelfde(r[3], waarden[2]);
      });
      if (bestaat) {
        obj.registratie = 'bestond';
      } else {
        var rw = [waarden[0], waarden[1], waarden[2], '', '', ''];
        rw[5] = [rw[2], rw[0], rw[1]].filter(function (x) { return x; }).join(' · ');
        var rid = 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 9);
        t.sh.appendRow([rid].concat(rw.map(tekst_)).concat([new Date(), 'Registratie', '', '', tekst_(site)]));
        obj.registratie = locatieObj_(rid, rw, 'Registratie', [], '', site);
      }
    }
    vergeetLocaties_();
    return obj;
  });
}

function locatieObj_(id, w, soort, keuzes, kleur, site) {
  return { id: id, gebouw: w[0], verdieping: w[1], ruimte: w[2], plaats: w[3], nummer: w[4], naam: w[5], soort: soort, keuzes: keuzes || [], kleur: kleur || '', site: site || '' };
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

/* ---------- Registratie Sodexo (digitale kuislijst) ---------- */

function registratiePagina_(loc) {
  var t = HtmlService.createTemplate(REG_HTML);
  t.locId = loc.id;
  t.locNaam = loc.naam;
  t.geldig = true;
  t.taken = TAKEN;
  t.sodexoLogo = SODEXO_LOGO;
  t.privacyUrl = PRIVACY_URL;
  return t.evaluate()
    .setTitle('Registratie Sodexo')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Wordt aangeroepen vanuit de registratiepagina. */
function verstuurRegistratie(d) {
  d = d || {};
  var loc = locaties_().filter(function (l) { return l.id === String(d.locId); })[0];
  if (!loc) throw new Error('Deze QR-code is niet meer geldig.');
  var naam = schoon_(d.naam).slice(0, 80);
  if (!naam) throw new Error('Vul je naam in.');
  var gekozen = (d.taken || []).map(String);
  var taken = TAKEN.filter(function (t) { return gekozen.indexOf(t.k) >= 0; });
  if (!taken.length) throw new Error('Vink aan wat je gedaan hebt.');

  var opgelost = 0;
  metSlot_(function () {
    tab_(TAB_REGISTRATIES).appendRow([Date.now(), new Date(), loc.id, loc.naam, tekst_(naam)].concat(
      TAKEN.map(function (t) { return gekozen.indexOf(t.k) >= 0 ? 'x' : ''; })));
    // Open meldingen op dezelfde plaats die hiermee opgelost zijn, meteen afsluiten
    var problemen = taken.map(function (t) { return t.melding; }).filter(String);
    if (!problemen.length) return;
    var plaatsen = locaties_().filter(function (l) { return l.id === loc.id || l.naam === loc.naam; })
      .map(function (l) { return l.id; });
    var m = rijen_(TAB_MELDINGEN);
    m.rijen.forEach(function (r, i) {
      if (r[10] === 'Open' && plaatsen.indexOf(String(r[2])) >= 0 && problemen.indexOf(String(r[5])) >= 0) {
        m.sh.getRange(i + 2, 11, 1, 3).setValues([['Opgelost', tekst_(naam + ' (registratie)'), new Date()]]);
        opgelost++;
      }
    });
  });
  return { opgelost: opgelost };
}

function registraties_(sinds) {
  return rijen_(TAB_REGISTRATIES).rijen
    .filter(function (r) { return r[0] !== '' && ms_(r[1]) >= sinds; })
    .map(function (r) {
      var taken = TAKEN.filter(function (t, j) { return String(r[5 + j]).trim() !== ''; }).map(function (t) { return t.k; });
      return { id: Number(r[0]), tijd: ms_(r[1]), locatieId: String(r[2]), locatie: String(r[3]), naam: String(r[4]), taken: taken };
    })
    .sort(function (a, b) { return b.tijd - a.tijd; });
}

function registratieVerwijderen_(id) {
  return metSlot_(function () {
    var t = rijen_(TAB_REGISTRATIES);
    for (var i = 0; i < t.rijen.length; i++) {
      if (Number(t.rijen[i][0]) === Number(id)) { t.sh.deleteRow(i + 2); return true; }
    }
    throw new Error('Registratie niet gevonden');
  });
}

/** Registraties op het dashboard tonen? Aan/uit te zetten in de app (Instellingen → Online dashboard). */
function dashRegistraties_() { return PropertiesService.getScriptProperties().getProperty('DASH_REG') !== 'uit'; }

function dashRegistratiesZetten_(aan, door) {
  if (!door.beheerder) throw new Error('Alleen een beheerder kan dit veranderen.');
  PropertiesService.getScriptProperties().setProperty('DASH_REG', aan ? 'aan' : 'uit');
  return aan;
}

/* ---------- Online dashboard (met login) ---------- */

function dashboardPagina_(p) {
  var t = HtmlService.createTemplate(DASH_HTML);
  var code = String((p && p.uitnodiging) || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  t.uitnodigingJson = JSON.stringify(code ? { code: code, info: uitnodigingInfo_(code) } : null).replace(/</g, '\\u003c');
  t.sodexoLogo = SODEXO_LOGO;
  t.privacyUrl = PRIVACY_URL;
  t.ypLogo = YP_LOGO;
  t.apiKey = FIREBASE_API_KEY;
  return t.evaluate()
    .setTitle('Dashboard – Cleaning Melding')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Meldt de beheerder wie het dashboard bekijkt:
 * - bij openen of vernieuwen van de pagina: meteen een pushmelding;
 * - blijft het open staan: om het half uur een herinnering.
 */
var DASH_HERINNER_MIN = 30;
function dashboardMelden_(email, naam, bezoek) {
  var props = PropertiesService.getScriptProperties();
  var sleutel = 'dash_' + email;
  var nu = Date.now();
  var st = {};
  try { st = JSON.parse(props.getProperty(sleutel) || '{}'); } catch (e) { st = {}; }
  var tekst = null, titel = null;
  if (bezoek) {
    var vernieuwd = st.laatst && nu - st.laatst < 5 * 60 * 1000;
    logboek_(email, naam, vernieuwd ? 'Dashboard vernieuwd' : 'Dashboard geopend');
    st = { start: vernieuwd ? (st.start || nu) : nu, laatst: nu, push: nu };
    titel = vernieuwd ? 'Dashboard vernieuwd' : 'Dashboard geopend';
    tekst = naam + (vernieuwd ? ' heeft het dashboard vernieuwd' : ' bekijkt het online dashboard');
  } else {
    if (!st.start || nu - (st.laatst || 0) > 5 * 60 * 1000) st.start = nu;   // na een lange pauze: nieuwe sessie
    st.laatst = nu;
    if (nu - (st.push || 0) >= DASH_HERINNER_MIN * 60 * 1000) {
      st.push = nu;
      var min = Math.round((nu - st.start) / 60000);
      titel = 'Dashboard staat nog open';
      tekst = naam + ' heeft het dashboard al ' + (min >= 60 ? Math.floor(min / 60) + ' u ' + (min % 60) + ' min' : min + ' min') + ' open';
    }
  }
  props.setProperty(sleutel, JSON.stringify(st));
  if (tekst && !isBeheerderMail_(email)) {
    try { stuurPush_(titel, tekst, 0, true); } catch (e) { console.log(e); }
  }
}

/** Wordt aangeroepen vanuit het dashboard, na inloggen. [week] = een dag in de gewenste week (JJJJ-MM-DD) of leeg. */
function dashboardGegevens(idToken, week, bezoek, site) {
  var ik = wieIsHet_(idToken);
  var g = controleer_(ik.email);
  dashboardMelden_(ik.email, g.naam || ik.naam, bezoek);
  var dag = /^\d{4}-\d{2}-\d{2}$/.test(String(week || '')) ? new Date(week + 'T12:00:00') : new Date();
  dag.setHours(0, 0, 0, 0);
  dag.setDate(dag.getDate() - (dag.getDay() + 6) % 7);   // maandag
  var vanaf = dag.getTime();
  var zondag = new Date(vanaf); zondag.setDate(zondag.getDate() + 7);
  var tot = zondag.getTime();
  var binnen = function (x) { return x.tijd >= vanaf && x.tijd < tot; };
  var br = bereik_(g);
  var alleSites = br || Object.keys(sitesData_().sites);
  // Gekozen site (bv. alleen Aarschot): onthouden per gebruiker, zodat het dashboard zo opent
  var props = PropertiesService.getScriptProperties(), sleutel = 'dashsite_' + String(ik.email).toLowerCase();
  if (site !== undefined && site !== null) {
    if (site) props.setProperty(sleutel, String(site)); else props.deleteProperty(sleutel);
  }
  var keuze = (site !== undefined && site !== null) ? String(site) : (props.getProperty(sleutel) || '');
  if (keuze && alleSites.length > 1 && alleSites.indexOf(keuze) >= 0) br = [keuze]; else keuze = '';
  var qrBeheer = g.beheerder || g.bedrijfsadmin;
  return {
    ik: g.naam || ik.naam, gemaakt: Date.now(), vanaf: vanaf, tot: tot, dezeWeek: Date.now() >= vanaf && Date.now() < tot,
    taken: TAKEN.map(function (x) { return { k: x.k, kort: x.kort }; }),
    alleLocaties: binnen_(br, locaties_()).map(function (l) { return { id: l.id, naam: l.naam, soort: l.soort }; }),
    meldingen: binnen_(br, meldingen_(false, 0)).filter(binnen).sort(function (a, b) { return b.tijd - a.tijd; }),
    registraties: (g.registraties && dashRegistraties_()) ? binnen_(br, registraties_(vanaf)).filter(binnen) : null,
    beheerder: !!g.beheerder,
    kleuren: kleuren_(),
    qrs: qrBeheer ? dashQrs_(br) : null,   // QR-codes op het dashboard: alleen voor (bedrijfs)beheerders
    sites: alleSites.map(function (c) { return { code: c, naam: siteNaam_(c) }; }),
    siteKeuze: keuze,
    beheer: beheer_(g)   // bedrijven, sites en uitnodigingen (null als je die niet mag beheren)
  };
}

/**
 * Voor het gezamenlijke dashboard (kuis + koffie) op Firebase. Login van Cleaning Melding of van de
 * Automaten app (zelfde e-mailadres). Geeft per site de kuismeldingen en registraties van een week.
 * @param {string} idToken  Firebase-login
 * @param {string} week     maandag als JJJJ-MM-DD (leeg = deze week)
 * @param {string} site     sitecode (bv. 0438) of leeg = alle sites die je mag zien
 */
function kuisVoorBeheer(idToken, week, site) {
  var ik = wieIsHet_(idToken);
  var g = controleer_(ik.email);
  var dag = /^\d{4}-\d{2}-\d{2}$/.test(String(week || '')) ? new Date(week + 'T12:00:00') : new Date();
  dag.setHours(0, 0, 0, 0);
  dag.setDate(dag.getDate() - (dag.getDay() + 6) % 7);
  var vanaf = dag.getTime(), tot = vanaf + 7 * 86400000;
  var binnen = function (x) { return x.tijd >= vanaf && x.tijd < tot; };
  var br = bereik_(g), alle = br || Object.keys(sitesData_().sites);
  if (site) { if (alle.indexOf(String(site)) < 0) throw new Error('Je hebt geen toegang tot deze site.'); br = [String(site)]; }
  var open = binnen_(br, meldingen_(true, 0));
  return {
    ik: g.naam || ik.naam, superadmin: !!g.superadmin, vanaf: vanaf, tot: tot,
    sites: alle.map(function (c) { return { code: c, naam: siteNaam_(c) }; }),
    open: open.sort(function (a, b) { return b.tijd - a.tijd; }),
    meldingen: binnen_(br, meldingen_(false, vanaf)).filter(binnen).sort(function (a, b) { return b.tijd - a.tijd; }),
    registraties: g.registraties ? binnen_(br, registraties_(vanaf)).filter(binnen).sort(function (a, b) { return b.tijd - a.tijd; }) : null,
    dashboardUrl: WEB_APP_URL + '?dashboard=1'
  };
}

/** Alle QR-codes met hun scanlink (alleen voor de beheerder). */
function dashQrs_(br) {
  return binnen_(br, locaties_()).map(function (l) {
    var o = {}; for (var k in l) o[k] = l[k];
    o.link = FIREBASE_URL + '?loc=' + encodeURIComponent(l.id);
    return o;
  });
}

/** Dashboard: QR-code aanmaken of wijzigen (alleen beheerder). */
function dashQrOpslaan(idToken, p) {
  var ik = wieIsHet_(idToken);
  var g = controleer_(ik.email);
  if (!g.beheerder && !g.bedrijfsadmin) alleenBeheerder_(g, 'QR-codes aanmaken of wijzigen');
  p = p || {};
  var br = bereik_(g);
  if (p.id) magLocatie_(br, p.id);
  if (br && p.site && br.indexOf(String(p.site)) < 0) throw new Error('Je mag geen QR-codes maken voor deze site.');
  if (br && !br.length) throw new Error('Je hebt nog geen site toegewezen gekregen.');
  if (br && !p.id && !p.site) p.site = br[0];
  var l = locatieOpslaan_(p);
  logboek_(ik.email, g.naam || ik.naam, (p && p.id ? 'QR gewijzigd via dashboard: ' : 'QR aangemaakt via dashboard: ') + l.naam);
  if (l.registratie && l.registratie.naam) logboek_(ik.email, g.naam || ik.naam, 'Registratie-QR mee aangemaakt: ' + l.registratie.naam);
  return { qrs: dashQrs_(br), registratie: l.registratie || null };
}

/** Dashboard: QR-code verwijderen (alleen beheerder). */
function dashQrVerwijderen(idToken, id) {
  var ik = wieIsHet_(idToken);
  var g = controleer_(ik.email);
  if (!g.beheerder && !g.bedrijfsadmin) alleenBeheerder_(g, 'QR-codes verwijderen');
  magLocatie_(bereik_(g), id);
  var naam = (locaties_().filter(function (l) { return l.id === String(id); })[0] || {}).naam || id;
  locatieVerwijderen_(id);
  logboek_(ik.email, g.naam || ik.naam, 'QR verwijderd via dashboard: ' + naam);
  return dashQrs_(bereik_(g));
}

/* ---------- Bedrijven, sites en uitnodigingen (meerdere bedrijven) ----------
 *
 * - Jij (BEHEERDERS) bent superadmin: je ziet alles en maakt bedrijven, sites en uitnodigingen.
 * - Een "Bedrijfsadmin" ziet alleen de sites van zijn eigen bedrijf en kan daar mensen uitnodigen.
 * - Een gewone gebruiker met een site ziet alleen de gegevens van die site.
 * - Gebruikers zonder bedrijf (iedereen van vóór deze versie) zien alles, zoals vroeger.
 * - QR-codes zonder site horen bij STANDAARD_SITE (Duracell Heist, 1460).
 */

var SITES_CACHE_ = null;
function sitesData_() {
  if (SITES_CACHE_) return SITES_CACHE_;
  var bedrijven = {};
  rijen_(TAB_BEDRIJVEN).rijen.forEach(function (r) {
    if (r[0] !== '') bedrijven[String(r[0])] = { id: String(r[0]), naam: String(r[1]).replace(/^'/, ''), sites: [] };
  });
  var sites = {};
  rijen_(TAB_SITES).rijen.forEach(function (r) {
    var code = String(r[0]).replace(/^'/, '').trim();
    if (!code) return;
    var b = bedrijven[String(r[1])] || { naam: '' };
    sites[code] = { code: code, bedrijfId: String(r[1]), naam: String(r[2]).replace(/^'/, ''), bedrijfNaam: b.naam };
    if (bedrijven[String(r[1])]) bedrijven[String(r[1])].sites.push(sites[code]);
  });
  SITES_CACHE_ = { bedrijven: bedrijven, sites: sites };
  return SITES_CACHE_;
}
function vergeetSites_() { SITES_CACHE_ = null; }

function siteInfo_(code) { return code ? sitesData_().sites[String(code).trim()] || null : null; }
function standaardSite_() { return PropertiesService.getScriptProperties().getProperty('STANDAARD_SITE') || STANDAARD_SITE; }
function siteVanLoc_(l) { return (l && l.site) || standaardSite_(); }
function siteNaam_(code) { var s = siteInfo_(code); return s ? (s.bedrijfNaam + ' ' + s.naam).trim() : String(code || ''); }

/** Sitecodes uit de kolom Site (één code of meerdere met komma's, bv. "1460, 0438"). */
function sitesUitTekst_(v) {
  return String(v == null ? '' : v).replace(/^'/, '').split(/[,;\s]+/).map(function (x) { return x.trim(); })
    .filter(function (x, i, a) { return x && a.indexOf(x) === i; });
}

/**
 * Sites van een rij in Gebruikers. Alleen de superadmin ziet alles.
 * Zonder bedrijf (mensen van vóór de bedrijven): alleen de standaardsite (Heist).
 * Met bedrijf: alleen de sites die toegewezen zijn en bij dat bedrijf horen (ook voor een bedrijfsadmin).
 */
function sitesVanRij_(r) {
  var b = String(r[9] || '').trim();
  if (!b) return [standaardSite_()];
  return sitesUitTekst_(r[10]).filter(function (c) { return (siteInfo_(c) || {}).bedrijfId === b; });
}

/** Welke sites mag deze gebruiker zien? null = alles (alleen de superadmin). [] = nog geen site toegewezen. */
function bereik_(g) {
  if (!g) return [];
  if (g.superadmin) return null;
  if (!g.bedrijf) return [standaardSite_()];
  return (g.sites || []).filter(function (c) { return (siteInfo_(c) || {}).bedrijfId === g.bedrijf; });
}

/** Houdt alleen wat binnen [br] valt. Werkt voor QR-codes (met .site) en meldingen/registraties (met .locatieId). */
function binnen_(br, lijst) {
  if (!br) return lijst;
  var siteVan = {};
  locaties_().forEach(function (l) { siteVan[l.id] = siteVanLoc_(l); });
  return lijst.filter(function (x) {
    var s = x.locatieId !== undefined ? (siteVan[x.locatieId] || standaardSite_()) : siteVanLoc_(x);
    return br.indexOf(s) >= 0;
  });
}
function magLocatie_(br, id) {
  if (!br) return;
  var l = locaties_().filter(function (x) { return x.id === String(id); })[0];
  if (l && br.indexOf(siteVanLoc_(l)) < 0) throw new Error('Deze QR-code hoort niet bij jouw site.');
}
function magItem_(br, lijst, id) {
  if (!br) return;
  var x = lijst.filter(function (m) { return Number(m.id) === Number(id); })[0];
  if (x && !binnen_(br, [x]).length) throw new Error('Dit hoort niet bij jouw site.');
}

/** Zet ontbrekende kolomtitels erbij (voor tabbladen van vóór deze versie). */
function kopAanvullen_(naam, kop) {
  var sh = tab_(naam);
  var nu = sh.getRange(1, 1, 1, kop.length).getValues()[0];
  kop.forEach(function (k, i) { if (nu[i] !== k) sh.getRange(1, i + 1).setValue(k).setFontWeight('bold'); });
}

function nieuweCode_(lengte) {
  var tekens = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now());
  var uit = '';
  for (var i = 0; i < lengte; i++) uit += tekens.charAt((bytes[i] + 256) % tekens.length);
  return uit;
}

function uitnodigingLink_(code) { return WEB_APP_URL + '?uitnodiging=' + code; }

/** Openbare info over een uitnodiging (voor het loginscherm): alleen bedrijf, site en rol. */
function uitnodigingInfo_(code) {
  var r = zoekUitnodiging_(code);
  if (!r) return { geldig: false, fout: 'Deze uitnodiging bestaat niet (meer).' };
  if (r.gebruikt) return { geldig: false, fout: 'Deze uitnodiging werd al gebruikt.' };
  if (r.verloopt < Date.now()) return { geldig: false, fout: 'Deze uitnodiging is verlopen. Vraag een nieuwe.' };
  var b = sitesData_().bedrijven[r.bedrijfId] || { naam: '' };
  var s = siteInfo_(r.site);
  return { geldig: true, bedrijf: b.naam, site: s ? s.naam : '', rol: r.rol, email: r.email };
}

function zoekUitnodiging_(code) {
  code = String(code || '').toUpperCase().trim();
  if (!code) return null;
  var t = rijen_(TAB_UITNODIGINGEN);
  for (var i = 0; i < t.rijen.length; i++) {
    var r = t.rijen[i];
    if (String(r[0]) === code) {
      return {
        rij: i + 2, sh: t.sh, code: code, bedrijfId: String(r[1]), site: String(r[2]).replace(/^'/, ''),
        email: String(r[3]).toLowerCase(), rol: String(r[4]) || 'Gebruiker', aangemaakt: ms_(r[5]),
        verloopt: ms_(r[6]), gebruikt: !!String(r[7]), door: String(r[9])
      };
    }
  }
  return null;
}

/** Alles voor het tabblad "Bedrijven" op het dashboard (null = geen toegang). */
function beheer_(g) {
  if (!g.superadmin && !g.bedrijfsadmin) return null;
  var d = sitesData_();
  var mijn = function (bedrijfId) { return g.superadmin || bedrijfId === g.bedrijf; };
  var bedrijven = Object.keys(d.bedrijven).map(function (k) { return d.bedrijven[k]; })
    .filter(function (b) { return mijn(b.id); })
    .sort(function (a, b) { return a.naam.localeCompare(b.naam); })
    .map(function (b) {
      var br = bereik_(g);   // bedrijfsadmin: alleen zijn eigen sites (ook geen kuisploeg-link van een andere site)
      return { id: b.id, naam: b.naam, sites: b.sites.filter(function (s) { return !br || br.indexOf(s.code) >= 0; }).map(function (s) {
        return { code: s.code, naam: s.naam, overzicht: FIREBASE_URL + '?overzicht=1&site=' + encodeURIComponent(s.code) };
      }) };
    });
  var nu = Date.now();
  var uitnodigingen = rijen_(TAB_UITNODIGINGEN).rijen
    .filter(function (r) { return r[0] !== '' && !String(r[7]) && ms_(r[6]) > nu && mijn(String(r[1])); })
    .map(function (r) {
      var code = String(r[0]), site = String(r[2]).replace(/^'/, '');
      return { code: code, bedrijfId: String(r[1]), site: site, siteNaam: siteNaam_(site), email: String(r[3]),
        rol: String(r[4]), verloopt: ms_(r[6]), link: uitnodigingLink_(code) };
    }).reverse();
  var gebruikers = rijen_(TAB_GEBRUIKERS).rijen
    .filter(function (r) { return String(r[0]).indexOf('@') > 0 && !isBeheerderMail_(r[0]); })
    .filter(function (r) { return g.superadmin || String(r[9] || '').trim() === g.bedrijf; })
    .filter(function (r) {   // bedrijfsadmin: alleen mensen met een site die hij zelf heeft (of nog zonder site)
      if (g.superadmin) return true;
      var mijn = bereik_(g) || [], hun = sitesUitTekst_(r[10]);
      return !hun.length || hun.some(function (c) { return mijn.indexOf(c) >= 0; });
    })
    .map(function (r) {
      return { email: String(r[0]), naam: String(r[1]).replace(/^'/, ''), status: status_(r[0]).status, rol: String(r[4]),
        bedrijf: String(r[9] || '').trim(), site: sitesUitTekst_(r[10])[0] || '', sites: sitesUitTekst_(r[10]) };
    });
  return { superadmin: !!g.superadmin, standaardSite: standaardSite_(), mijnSites: bereik_(g), bedrijven: bedrijven,
    uitnodigingen: uitnodigingen, gebruikers: gebruikers };
}

function dashBeheerder_(idToken) {
  var ik = wieIsHet_(idToken);
  var g = controleer_(ik.email);
  if (!g.superadmin && !g.bedrijfsadmin) throw new Error('Alleen een beheerder kan dit.');
  g.email = ik.email;
  return g;
}
function alleenSuperadmin_(g) { if (!g.superadmin) throw new Error('Alleen de hoofdbeheerder (Yves) kan dit.'); }

/** Dashboard: bedrijf toevoegen of hernoemen (alleen superadmin). */
function dashBedrijfOpslaan(idToken, p) {
  var g = dashBeheerder_(idToken);
  alleenSuperadmin_(g);
  p = p || {};
  var naam = schoon_(p.naam).slice(0, 60);
  if (!naam) throw new Error('Vul de naam van het bedrijf in.');
  metSlot_(function () {
    var t = rijen_(TAB_BEDRIJVEN);
    var zelfde = t.rijen.some(function (r) { return String(r[1]).replace(/^'/, '').toLowerCase() === naam.toLowerCase() && String(r[0]) !== String(p.id || ''); });
    if (zelfde) throw new Error('Dit bedrijf bestaat al.');
    if (p.id) {
      for (var i = 0; i < t.rijen.length; i++) {
        if (String(t.rijen[i][0]) === String(p.id)) { t.sh.getRange(i + 2, 2).setValue(tekst_(naam)); return; }
      }
      throw new Error('Bedrijf niet gevonden');
    }
    t.sh.appendRow(['B' + nieuweCode_(6), tekst_(naam), new Date()]);
  });
  vergeetSites_();
  logboek_(g.email, g.naam, (p.id ? 'Bedrijf hernoemd: ' : 'Bedrijf toegevoegd: ') + naam);
  return beheer_(g);
}

/** Dashboard: site toevoegen aan een bedrijf (alleen superadmin). De code is bv. het uitbatingsnummer. */
function dashSiteOpslaan(idToken, p) {
  var g = dashBeheerder_(idToken);
  alleenSuperadmin_(g);
  p = p || {};
  var code = schoon_(p.code).toUpperCase();
  var naam = schoon_(p.naam).slice(0, 60);
  if (!/^[A-Z0-9]{2,12}$/.test(code)) throw new Error('De sitecode mag alleen cijfers en letters hebben (2 tot 12 tekens), bv. 1460.');
  if (!naam) throw new Error('Vul de naam van de site in (bv. Heist).');
  if (!sitesData_().bedrijven[String(p.bedrijfId)]) throw new Error('Bedrijf niet gevonden.');
  metSlot_(function () {
    var t = rijen_(TAB_SITES);
    for (var i = 0; i < t.rijen.length; i++) {
      if (String(t.rijen[i][0]).replace(/^'/, '') === code) {
        if (String(t.rijen[i][1]) !== String(p.bedrijfId)) throw new Error('Sitecode ' + code + ' is al in gebruik bij een ander bedrijf.');
        t.sh.getRange(i + 2, 3).setValue(tekst_(naam));
        return;
      }
    }
    t.sh.appendRow([tekst_(code), String(p.bedrijfId), tekst_(naam), new Date()]);
  });
  vergeetSites_();
  logboek_(g.email, g.naam, 'Site opgeslagen: ' + siteNaam_(code) + ' (' + code + ')');
  return beheer_(g);
}

/**
 * Dashboard: uitnodiging maken. Geeft een link terug die je deelt via WhatsApp, mail, sms...
 * Superadmin: voor elk bedrijf, als Gebruiker of Bedrijfsadmin. Bedrijfsadmin: alleen Gebruikers van zijn eigen bedrijf.
 */
function dashUitnodigen(idToken, p) {
  var g = dashBeheerder_(idToken);
  p = p || {};
  var s = siteInfo_(p.site);
  var bedrijfId = s ? s.bedrijfId : String(p.bedrijfId || '');
  if (!sitesData_().bedrijven[bedrijfId]) throw new Error('Kies een bedrijf.');
  if (!g.superadmin && bedrijfId !== g.bedrijf) throw new Error('Je kan alleen mensen van je eigen bedrijf uitnodigen.');
  if (!g.superadmin && s && (bereik_(g) || []).indexOf(s.code) < 0) throw new Error('Je kan alleen mensen uitnodigen voor je eigen site(s).');
  var rol = p.rol === 'Bedrijfsadmin' ? 'Bedrijfsadmin' : 'Gebruiker';
  if (rol === 'Bedrijfsadmin' && !g.superadmin) throw new Error('Alleen de hoofdbeheerder kan een bedrijfsadmin uitnodigen.');
  if (rol === 'Gebruiker' && !s) throw new Error('Kies de site voor deze gebruiker.');
  var email = schoon_(p.email).toLowerCase().slice(0, 120);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Ongeldig e-mailadres.');
  var code = nieuweCode_(8);
  var verloopt = new Date(Date.now() + UITNODIGING_DAGEN * 86400000);
  metSlot_(function () {
    tab_(TAB_UITNODIGINGEN).appendRow([code, bedrijfId, tekst_(s ? s.code : ''), email, rol, new Date(), verloopt, '', '', g.email]);
  });
  logboek_(g.email, g.naam, 'Uitnodiging gemaakt (' + rol + ', ' + (s ? siteNaam_(s.code) : sitesData_().bedrijven[bedrijfId].naam) + (email ? ', ' + email : '') + ')');
  var b = beheer_(g);
  b.nieuw = { code: code, link: uitnodigingLink_(code), rol: rol,
    waar: s ? siteNaam_(s.code) : sitesData_().bedrijven[bedrijfId].naam, verloopt: verloopt.getTime() };
  return b;
}

/** Dashboard: open uitnodiging intrekken. */
function dashUitnodigingIntrekken(idToken, code) {
  var g = dashBeheerder_(idToken);
  metSlot_(function () {
    var u = zoekUitnodiging_(code);
    if (!u) throw new Error('Uitnodiging niet gevonden.');
    if (!g.superadmin && u.bedrijfId !== g.bedrijf) throw new Error('Dit is geen uitnodiging van jouw bedrijf.');
    u.sh.deleteRow(u.rij);
  });
  logboek_(g.email, g.naam, 'Uitnodiging ingetrokken: ' + code);
  return beheer_(g);
}

/**
 * Dashboard: sites (en rol) van een bestaande gebruiker veranderen.
 * [site] = één code, meerdere codes met komma's ("1460,0438") of een lijst. Alle sites moeten bij één bedrijf horen.
 * Leeg = geen bedrijf meer (ziet dan alleen de standaardsite; alleen de superadmin mag dat).
 * Een bedrijfsadmin kan alleen sites toewijzen die hij zelf toegewezen kreeg.
 */
function dashGebruikerSite(idToken, email, site, rol) {
  return gebruikerSitesZetten_(dashBeheerder_(idToken), email, site, rol);
}
function gebruikerSitesZetten_(g, email, site, rol) {
  email = String(email || '').toLowerCase();
  if (isBeheerderMail_(email)) throw new Error('De hoofdbeheerder heeft geen site nodig.');
  var codes = Array.isArray(site) ? site.map(String) : sitesUitTekst_(site);
  var infos = codes.map(function (c) { var x = siteInfo_(c); if (!x) throw new Error('Onbekende site: ' + c); return x; });
  if (!infos.length && !g.superadmin) throw new Error('Kies minstens één site.');
  var bedrijfId = infos.length ? infos[0].bedrijfId : '';
  if (infos.some(function (x) { return x.bedrijfId !== bedrijfId; })) throw new Error('Alle sites moeten bij hetzelfde bedrijf horen.');
  if (!g.superadmin) {
    var mijn = bereik_(g) || [];
    if (bedrijfId !== g.bedrijf) throw new Error('Deze site hoort niet bij jouw bedrijf.');
    if (codes.some(function (c) { return mijn.indexOf(c) < 0; })) throw new Error('Je kan alleen sites toewijzen die je zelf mag zien.');
  }
  if (rol && rol !== 'Gebruiker' && rol !== 'Bedrijfsadmin') rol = '';
  if (rol === 'Bedrijfsadmin' && !g.superadmin) throw new Error('Alleen de hoofdbeheerder kan iemand bedrijfsadmin maken.');
  var naam = metSlot_(function () {
    kopAanvullen_(TAB_GEBRUIKERS, KOP_GEBRUIKERS);
    var t = rijen_(TAB_GEBRUIKERS);
    var i = zoekGebruiker_(t, email);
    if (i < 0) throw new Error('Gebruiker niet gevonden');
    if (!g.superadmin && String(t.rijen[i][9] || '').trim() !== g.bedrijf) throw new Error('Deze persoon hoort niet bij jouw bedrijf.');
    if (!g.superadmin && String(t.rijen[i][4]) === 'Bedrijfsadmin') throw new Error('Alleen de hoofdbeheerder kan de sites van een bedrijfsadmin veranderen.');
    t.sh.getRange(i + 2, 10, 1, 2).setValues([[bedrijfId, tekst_(codes.join(','))]]);
    if (rol) t.sh.getRange(i + 2, 5).setValue(rol);
    else if (!infos.length && String(t.rijen[i][4]) === 'Bedrijfsadmin') t.sh.getRange(i + 2, 5).setValue('Gebruiker');
    return String(t.rijen[i][1]);
  });
  logboek_(email, naam, 'Sites: ' + (infos.length ? codes.map(siteNaam_).join(', ') : 'geen bedrijf (alleen ' + siteNaam_(standaardSite_()) + ')') +
    (rol ? ', rol: ' + rol : '') + ' (door ' + g.naam + ')');
  return beheer_(g);
}

/**
 * Eénmalig (na deze versie): wie een bedrijf heeft maar geen site (vroeger: "alle sites van het bedrijf"),
 * krijgt nu uitdrukkelijk alle huidige sites van dat bedrijf. Zo verandert er voor hen niets,
 * en daarna zie je in het dashboard precies welke sites ze hebben en kan je er uitvinken.
 */
function sitesVastzetten() {
  var d = sitesData_(), n = 0;
  metSlot_(function () {
    var t = rijen_(TAB_GEBRUIKERS);
    t.rijen.forEach(function (r, i) {
      var b = String(r[9] || '').trim();
      if (!b || isBeheerderMail_(r[0]) || sitesUitTekst_(r[10]).length || !d.bedrijven[b]) return;
      t.sh.getRange(i + 2, 11).setValue(tekst_(d.bedrijven[b].sites.map(function (s) { return s.code; }).join(',')));
      n++;
    });
  });
  console.log(n + ' gebruiker(s) kregen hun sites uitdrukkelijk toegewezen.');
  try { SpreadsheetApp.getUi().alert(n + ' gebruiker(s) kregen hun sites uitdrukkelijk toegewezen.'); } catch (e) { }
  return n;
}

/** Uitnodiging gebruiken: na inloggen op de uitnodigingslink. Zet het account meteen actief, met bedrijf en site. */
function dashUitnodigingGebruiken(idToken, code) {
  var ik = wieIsHet_(idToken);
  if (isBeheerderMail_(ik.email)) return { al: true };
  var res = metSlot_(function () {
    var u = zoekUitnodiging_(code);
    if (!u) throw new Error('Deze uitnodiging bestaat niet (meer).');
    if (u.gebruikt) {
      // Zelfde persoon die de link opnieuw opent: geen fout
      var al = rijen_(TAB_UITNODIGINGEN).rijen[u.rij - 2];
      if (String(al[7]).toLowerCase() === ik.email) return { al: true };
      throw new Error('Deze uitnodiging werd al gebruikt.');
    }
    if (u.verloopt < Date.now()) throw new Error('Deze uitnodiging is verlopen. Vraag een nieuwe.');
    if (u.email && u.email !== ik.email) throw new Error('Deze uitnodiging is voor ' + u.email + '. Log in met dat e-mailadres.');
    kopAanvullen_(TAB_GEBRUIKERS, KOP_GEBRUIKERS);
    // Uitnodiging voor "alle sites van het bedrijf": de sites van dat moment uitdrukkelijk toewijzen
    if (!u.site) u.site = ((sitesData_().bedrijven[u.bedrijfId] || {}).sites || []).map(function (s) { return s.code; }).join(',');
    var t = rijen_(TAB_GEBRUIKERS);
    var i = zoekGebruiker_(t, ik.email);
    if (i < 0) {
      t.sh.appendRow([ik.email, tekst_(ik.naam), tekst_(ik.naam.split(' ')[0]), 'Actief', u.rol, new Date(), new Date(), '', '',
        u.bedrijfId, tekst_(u.site)]);
    } else {
      t.sh.getRange(i + 2, 4, 1, 2).setValues([['Actief', u.rol]]);
      t.sh.getRange(i + 2, 10, 1, 2).setValues([[u.bedrijfId, tekst_(u.site)]]);
    }
    u.sh.getRange(u.rij, 8, 1, 2).setValues([[ik.email, new Date()]]);
    return { al: false, rol: u.rol, waar: sitesUitTekst_(u.site).map(siteNaam_).join(', ') || (sitesData_().bedrijven[u.bedrijfId] || {}).naam };
  });
  if (!res.al) {
    logboek_(ik.email, ik.naam, 'Uitnodiging gebruikt (' + res.rol + ', ' + res.waar + ')');
    try { stuurPush_('Uitnodiging gebruikt', ik.naam + ' (' + ik.email + ') is nu ' + res.rol + ' bij ' + res.waar, 0, true); } catch (e) { console.log(e); }
  }
  return res;
}

/**
 * Eén keer uitvoeren in Apps Script (na het bijwerken): maakt Duracell met Heist (1460) en Aarschot (0438) aan
 * als die er nog niet zijn. Bestaande gebruikers blijven alles zien tot je ze een site geeft in het dashboard.
 */
function startBedrijvenInstellen() {
  installeer();
  var d = sitesData_();
  var duracell = Object.keys(d.bedrijven).map(function (k) { return d.bedrijven[k]; })
    .filter(function (b) { return b.naam.toLowerCase() === 'duracell'; })[0];
  var id = duracell ? duracell.id : 'B' + nieuweCode_(6);
  if (!duracell) tab_(TAB_BEDRIJVEN).appendRow([id, tekst_('Duracell'), new Date()]);
  [['1460', 'Heist'], ['0438', 'Aarschot']].forEach(function (x) {
    if (!d.sites[x[0]]) tab_(TAB_SITES).appendRow([tekst_(x[0]), id, tekst_(x[1]), new Date()]);
  });
  vergeetSites_();
  console.log('Klaar: Duracell met Heist (1460) en Aarschot (0438).');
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
      naam === TAB_LOGBOEK ? KOP_LOGBOEK : naam === TAB_REGISTRATIES ? KOP_REGISTRATIES :
      naam === TAB_STATISTIEK ? KOP_STATISTIEK : naam === TAB_BEDRIJVEN ? KOP_BEDRIJVEN :
      naam === TAB_SITES ? KOP_SITES : naam === TAB_UITNODIGINGEN ? KOP_UITNODIGINGEN : KOP_GEBRUIKERS;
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

/* ---------- Privacy: verklaring en automatisch opruimen ---------- */

/** De privacyverklaring als webpagina (NL/FR/EN). [taal] = nl, fr of en (niet verplicht). */
function privacyPagina_(taal) {
  taal = /^(nl|fr|en)$/.test(String(taal || '')) ? String(taal) : '';
  return HtmlService.createHtmlOutput(PRIVACY_HTML.replace("var START_TAAL = '';", "var START_TAAL = '" + taal + "';"))
    .setTitle('Privacyverklaring – YP Software Solutions')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Menu: toont de link naar de privacyverklaring. */
function toonPrivacy() {
  var html = HtmlService.createHtmlOutput(
    '<p style="font-family:sans-serif"><a href="' + PRIVACY_URL + '" target="_blank">Privacyverklaring openen</a></p>' +
    '<p style="font-family:sans-serif;font-size:11px;word-break:break-all;color:#666">' + PRIVACY_URL + '</p>').setWidth(460).setHeight(140);
  SpreadsheetApp.getUi().showModalDialog(html, 'Privacyverklaring');
}

/** Bewaartermijnen uit de privacyverklaring (hoofdstuk 6). */
var BEWAAR = {
  meldingMaanden: 12,          // meldingen en complimenten
  persoonMaanden: 3,           // naam, intern nr en telefoon, na "opgelost"
  registratieMaanden: 24,      // registraties van de schoonmaakploeg
  logboekMaanden: 6,           // logboek van aanmeldingen en dashboardbezoeken
  gebruikerMaanden: 12         // accounts zonder gebruik
};

function maandenGeleden_(n) { var d = new Date(); d.setMonth(d.getMonth() - n); return d.getTime(); }

function maandSleutel_(ms) {
  var d = new Date(ms);
  return Utilities.formatDate(d, Session.getScriptTimeZone() || 'Europe/Brussels', 'yyyy-MM');
}

/** Eén keer uitvoeren (menu): zet het dagelijkse opruimen aan, elke nacht rond 3 uur. */
function opruimenInstalleren() {
  var al = ScriptApp.getProjectTriggers().some(function (tr) { return tr.getHandlerFunction() === 'opruimen'; });
  if (!al) ScriptApp.newTrigger('opruimen').timeBased().everyDays(1).atHour(3).create();
  var res = opruimen();
  try {
    SpreadsheetApp.getUi().alert('Automatisch opruimen',
      (al ? 'Stond al aan.' : 'Staat nu aan: elke nacht rond 3 uur.') + '\n\nNet opgeruimd:\n' + opruimVerslag_(res),
      SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (e) { console.log(opruimVerslag_(res)); }
}

function opruimVerslag_(r) {
  return '• ' + r.meldingenWeg + ' oude meldingen verwijderd (als aantallen bewaard in Statistiek)\n' +
    '• ' + r.persoonGewist + ' meldingen zonder naam/telefoon gemaakt\n' +
    '• ' + r.registratiesWeg + ' oude registraties verwijderd\n' +
    '• ' + r.logboekWeg + ' oude logboekregels verwijderd\n' +
    '• ' + r.gebruikersWeg + ' accounts zonder gebruik verwijderd';
}

/**
 * Ruimt op volgens de bewaartermijnen van de privacyverklaring.
 * Wordt elke nacht uitgevoerd (zie opruimenInstalleren) of via het menu.
 */
function opruimen() {
  var r = { meldingenWeg: 0, persoonGewist: 0, registratiesWeg: 0, logboekWeg: 0, gebruikersWeg: 0 };
  metSlot_(function () {
    var stat = {};   // "maand|locatie|soort|probleem" -> aantal

    // 1. Meldingen: na 3 maanden (na opgelost) naam, nr en telefoon wissen; na 12 maanden weg (enkel aantallen blijven)
    var grensPersoon = maandenGeleden_(BEWAAR.persoonMaanden);
    var grensMelding = maandenGeleden_(BEWAAR.meldingMaanden);
    var m = rijen_(TAB_MELDINGEN);
    var houden = [], gewijzigd = false;
    m.rijen.forEach(function (rij) {
      var tijd = ms_(rij[1]);
      if (tijd && tijd < grensMelding) {
        var sleutel = [maandSleutel_(tijd), String(rij[3]).replace(/^'/, ''), String(rij[4]), String(rij[5])].join('|');
        stat[sleutel] = (stat[sleutel] || 0) + 1;
        r.meldingenWeg++;
        gewijzigd = true;
        return;
      }
      var afgerond = rij[10] !== 'Open';
      var vanaf = rij[10] === 'Opgelost' ? (ms_(rij[12]) || tijd) : tijd;   // complimenten: vanaf het tijdstip
      if (afgerond && vanaf && vanaf < grensPersoon && (rij[7] || rij[8] || rij[9])) {
        rij[7] = ''; rij[8] = ''; rij[9] = '';
        r.persoonGewist++;
        gewijzigd = true;
      }
      houden.push(rij);
    });
    if (gewijzigd) herschrijf_(m.sh, houden, KOP_MELDINGEN.length);

    // 2. Registraties: na 24 maanden weg (aantal per maand en locatie blijft)
    var grensReg = maandenGeleden_(BEWAAR.registratieMaanden);
    var g = rijen_(TAB_REGISTRATIES);
    var regHouden = g.rijen.filter(function (rij) {
      var tijd = ms_(rij[1]);
      if (tijd && tijd < grensReg) {
        var sleutel = [maandSleutel_(tijd), String(rij[3]).replace(/^'/, ''), 'Registratie', ''].join('|');
        stat[sleutel] = (stat[sleutel] || 0) + 1;
        r.registratiesWeg++;
        return false;
      }
      return true;
    });
    if (r.registratiesWeg) herschrijf_(g.sh, regHouden, KOP_REGISTRATIES.length);

    // 3. Logboek: na 6 maanden weg
    var grensLog = maandenGeleden_(BEWAAR.logboekMaanden);
    var l = rijen_(TAB_LOGBOEK);
    var logHouden = l.rijen.filter(function (rij) {
      var weg = ms_(rij[0]) && ms_(rij[0]) < grensLog;
      if (weg) r.logboekWeg++;
      return !weg;
    });
    if (r.logboekWeg) herschrijf_(l.sh, logHouden, KOP_LOGBOEK.length);

    // 4. Gebruikers die 12 maanden niet meer actief waren (beheerders blijven)
    var grensGebr = maandenGeleden_(BEWAAR.gebruikerMaanden);
    var u = rijen_(TAB_GEBRUIKERS);
    var weg = [];
    var gebrHouden = u.rijen.filter(function (rij) {
      var laatst = ms_(rij[6]) || ms_(rij[5]);
      if (!isBeheerderMail_(rij[0]) && String(rij[4]) !== 'Beheerder' && laatst && laatst < grensGebr) {
        weg.push(String(rij[0]));
        return false;
      }
      return true;
    });
    if (weg.length) {
      r.gebruikersWeg = weg.length;
      herschrijf_(u.sh, gebrHouden, KOP_GEBRUIKERS.length);
      var props = PropertiesService.getScriptProperties();
      weg.forEach(function (email) { props.deleteProperty('dash_' + email); });
    }

    // Anonieme aantallen bijtellen in het tabblad Statistiek
    var sleutels = Object.keys(stat);
    if (sleutels.length) {
      var s = rijen_(TAB_STATISTIEK);
      var waar = {};
      s.rijen.forEach(function (rij, i) { waar[[rij[0], rij[1], rij[2], rij[3]].join('|')] = i; });
      var nieuw = [];
      sleutels.forEach(function (k) {
        if (waar[k] != null) s.rijen[waar[k]][4] = (Number(s.rijen[waar[k]][4]) || 0) + stat[k];
        else { var d = k.split('|'); nieuw.push(["'" + d[0], d[1], d[2], d[3], stat[k]]); }
      });
      s.rijen.forEach(function (rij) { rij[0] = "'" + String(rij[0]).replace(/^'/, ''); });   // maand als tekst houden
      herschrijf_(s.sh, s.rijen.concat(nieuw), KOP_STATISTIEK.length);
    }
  });
  if (r.meldingenWeg + r.persoonGewist + r.registratiesWeg + r.logboekWeg + r.gebruikersWeg > 0) {
    logboek_('systeem', 'Automatisch opruimen', 'Opgeruimd: ' + r.meldingenWeg + ' meldingen, ' + r.persoonGewist +
      ' namen/telefoons, ' + r.registratiesWeg + ' registraties, ' + r.logboekWeg + ' logboekregels, ' + r.gebruikersWeg + ' accounts');
  }
  return r;
}

/** Zet de rijen (zonder kopregel) in één keer terug in het tabblad. */
function herschrijf_(sh, rijen, breedte) {
  breedte = Math.max(breedte, sh.getLastColumn());   // extra kolommen die iemand zelf toevoegde, blijven behouden
  var oud = Math.max(sh.getLastRow() - 1, 0);
  if (oud) sh.getRange(2, 1, oud, breedte).clearContent();
  if (rijen.length) {
    var w = rijen.map(function (rij) {
      var x = rij.slice(0, breedte);
      while (x.length < breedte) x.push('');
      // Tekst als tekst bewaren (zoals tekst_): telefoonnummers met 0, geen formules, geen datums
      return x.map(function (v) { return (typeof v === 'string' && v && v.charAt(0) !== "'") ? "'" + v : v; });
    });
    sh.getRange(2, 1, w.length, breedte).setValues(w);
  }
}

/* ---------- Scanpagina (HTML) ---------- */
var SCAN_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\n  header { background: #fff; padding: 20px 20px 16px; border-bottom: 1px solid #E3E6EA; border-top: 6px solid <?= kleur ?>; }\n  .soort { display: inline-block; margin: 0 0 6px; padding: 2px 10px; border-radius: 999px; background: <?= kleur ?>; color: #fff; font-size: 12px; font-weight: 700; }\n  .sub { margin: 0; font-size: 13px; color: #56606B; }\n  h1 { margin: 4px 0 0; font-size: 22px; }\n  main { padding: 18px 20px 28px; max-width: 520px; margin: 0 auto; }\n  h2 { margin: 0 0 14px; font-size: 18px; text-align: center; }\n  .faces { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }\n  .face { height: 128px; border-radius: 18px; border: 1px solid #D5D9DE; background: #fff; display: flex; flex-direction: column;\n          align-items: center; justify-content: center; gap: 8px; font-weight: 600; font-size: 15px; font-family: inherit; color: #17202A; cursor: pointer; }\n  .face.on.blij { border: 3px solid #22A06B; }\n  .face.on.prob { border: 3px solid #E8590C; }\n  section { margin-top: 18px; display: flex; flex-direction: column; gap: 10px; }\n  .ok { margin: 0; text-align: center; color: #1B6B4A; font-weight: 600; }\n  .vraag { margin: 0; font-weight: 600; }\n  .chips { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }\n  .chip { min-height: 50px; border-radius: 12px; border: 1px solid #D5D9DE; background: #fff; font-weight: 600; font-size: 14px; font-family: inherit; color: #17202A; cursor: pointer; }\n  .chip.on { border: 2px solid #0F766E; background: #F0FDFA; color: #0F766E; }\n  .chip.breed { grid-column: 1 / -1; }\n  label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\n  textarea, input { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-weight: 400; font-size: 16px; font-family: inherit; width: 100%; }\n  input { height: 46px; }\n  .twee { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }\n  .fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 14px 0 0; }\n  .send { margin-top: 10px; width: 100%; height: 54px; border: none; border-radius: 14px; background: #0F766E; color: #fff; font-weight: 600; font-size: 16px; font-family: inherit; cursor: pointer; }\n  .send:disabled { background: #9AA3AD; }\n  .klein { text-align: center; font-size: 12px; color: #56606B; margin: 8px 0 0; }\n  .uitleg-naam { font-size: 12px; color: #56606B; margin: -4px 0 4px; }\n  .privacy { margin: 6px 0 0; font-size: 12px; }\n  .privacy a { color: #56606B; }\n  .klaar { text-align: center; padding-top: 40px; }\n  [hidden] { display: none !important; }\n  .logos { display: flex; align-items: center; gap: 20px; margin-bottom: 14px; }\n  .logos img { height: 40px; max-width: 45%; object-fit: contain; }\n  .algemeld { background: #FFF7ED; border: 1px solid #FDBA74; border-radius: 16px; padding: 16px; margin-bottom: 16px; }\n  .algemeld h2 { text-align: left; margin: 0 0 6px; font-size: 17px; color: #9A3412; }\n  .algemeld ul { margin: 8px 0 12px; padding-left: 20px; }\n  .algemeld li { margin: 4px 0; font-weight: 600; }\n  .algemeld li span { font-weight: 400; color: #56606B; font-size: 13px; }\n  .algemeld p { margin: 0; font-size: 14px; color: #3D4651; }\n  .algemeld button { margin-top: 12px; width: 100%; height: 46px; border-radius: 12px; border: 1px solid #0F766E; background: #fff; color: #0F766E; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n  .chip.gemeld { opacity: .55; }\n  .chip .klein2 { display: block; font-size: 11px; font-weight: 500; color: #9A3412; }\n  .voet { max-width: 520px; margin: 0 auto; padding: 8px 20px 32px; text-align: center; }\n  .voet img { height: 34px; display: block; margin: 0 auto 6px; }\n  .voet p { margin: 0; font-size: 12px; color: #56606B; }\n  header { position: relative; }\n  .taal { position: absolute; top: 14px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #0F766E; color: #fff; }\n  .logos { padding-right: 140px; }\n</style>\n</head>\n<body data-loc=\"<?= locId ?>\">\n<? if (!geldig) { ?>\n  <main class=\"klaar\">\n    <h1>Deze QR-code is niet meer geldig</h1>\n    <p class=\"sub\">Laat het weten aan het cleaning-team.</p>\n    <h1 style=\"margin-top:28px\">Ce code QR n'est plus valable</h1>\n    <p class=\"sub\">Veuillez prévenir l'équipe de nettoyage.</p>\n    <h1 style=\"margin-top:28px\">This QR code is no longer valid</h1>\n    <p class=\"sub\">Please let the cleaning team know.</p>\n  </main>\n<? } else { ?>\n  <header>\n    <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n      <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n      <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n      <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n    </div>\n    <? if (logos.length) { ?>\n      <div class=\"logos\"><? for (var j = 0; j < logos.length; j++) { ?><img src=\"<?= logos[j] ?>\" alt=\"\"><? } ?></div>\n    <? } ?>\n    <p class=\"soort\" data-t=\"soort_<?= soortKey ?>\"><?= soortTitel ?></p>\n    <p class=\"sub\" data-t=\"gescand\">Je scande de QR-code van</p>\n    <h1><?= locNaam ?></h1>\n  </header>\n\n  <? if (alGemeld.length) { ?>\n  <main id=\"gemeld\">\n    <div class=\"algemeld\">\n      <h2 data-t=\"algemeld\">Er is hier al iets gemeld</h2>\n      <p data-t=\"opdehoogte\">Het cleaning-team is op de hoogte en komt het oplossen:</p>\n      <ul id=\"gemeld-lijst\"></ul>\n      <p data-t=\"nietopnieuw\">Je hoeft dit niet opnieuw te melden. Bedankt!</p>\n      <button type=\"button\" onclick=\"verderMelden()\" data-t=\"iets_anders_melden\">Ik wil iets anders melden</button>\n    </div>\n  </main>\n  <? } ?>\n  <main id=\"formulier\"<?= alGemeld.length ? ' hidden' : '' ?>>\n    <h2 data-t=\"hoe\">Hoe vind je het hier?</h2>\n    <div class=\"faces\">\n      <button type=\"button\" class=\"face blij\" id=\"b-blij\" onclick=\"kies('Blij')\">\n        <svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><circle cx=\"23\" cy=\"26\" r=\"4\" fill=\"#fff\"/><circle cx=\"41\" cy=\"26\" r=\"4\" fill=\"#fff\"/><path d=\"M19 38c4 8 22 8 26 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\"/></svg>\n        <span data-t=\"inorde\">Alles in orde</span>\n      </button>\n      <button type=\"button\" class=\"face prob\" id=\"b-prob\" onclick=\"kies('Probleem')\">\n        <svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#E8590C\"/><circle cx=\"23\" cy=\"26\" r=\"4\" fill=\"#fff\"/><circle cx=\"41\" cy=\"26\" r=\"4\" fill=\"#fff\"/><path d=\"M20 46c4-8 20-8 24 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\"/></svg>\n        <span data-t=\"probleem\">Er is een probleem</span>\n      </button>\n    </div>\n\n    <section id=\"s-blij\" hidden>\n      <p class=\"ok\" data-t=\"fijn\">Fijn om te horen, bedankt!</p>\n      <label><span data-t=\"positief\">Iets positiefs kwijt? (niet verplicht)</span>\n        <textarea id=\"opm-blij\" rows=\"2\" maxlength=\"500\" data-ph=\"ph_blij\" placeholder=\"Bv. altijd netjes, goed bezig!\"></textarea>\n      </label>\n    </section>\n\n    <section id=\"s-prob\" hidden>\n      <p class=\"vraag\" data-t=\"wat\">Wat is er aan de hand?</p>\n      <div class=\"chips\">\n        <? for (var i = 0; i < problemen.length; i++) { ?>\n          <button type=\"button\" class=\"chip<?= i === problemen.length - 1 && problemen.length % 2 === 1 ? ' breed' : '' ?>\"\n                  data-p=\"<?= problemen[i] ?>\" onclick=\"kiesProbleem(this)\"><span class=\"pt\"><?= problemen[i] ?></span></button>\n        <? } ?>\n      </div>\n      <label><span data-t=\"opmerking\">Opmerking (niet verplicht)</span>\n        <textarea id=\"opm-prob\" rows=\"2\" maxlength=\"500\" data-ph=\"ph_prob\" placeholder=\"Bv. ook de vuilbak zit vol\"></textarea>\n      </label>\n    </section>\n\n    <section id=\"s-pers\" hidden>\n      <div class=\"twee\">\n        <label><span data-t=\"naam\">Je naam *</span><input id=\"naam\" maxlength=\"80\" data-ph=\"verplicht_ph\" placeholder=\"Verplicht\" autocomplete=\"name\" oninput=\"bijwerken()\"></label>\n        <label><span data-t=\"nr\">Intern nr</span><input id=\"nr\" maxlength=\"30\" data-ph=\"nietverplicht\" placeholder=\"Niet verplicht\" inputmode=\"numeric\"></label>\n      </div>\n      <p class=\"uitleg-naam\" data-t=\"naam_uitleg\">Je naam is verplicht, zodat we weten bij wie we terechtkunnen met vragen over je melding.</p>\n      <label><span data-t=\"tel\">GSM of intern telefoonnr, zodat we je kunnen bellen</span>\n        <input id=\"tel\" type=\"tel\" maxlength=\"30\" placeholder=\"Niet verplicht\" data-ph=\"nietverplicht\" autocomplete=\"tel\">\n      </label>\n    </section>\n\n    <p class=\"fout\" id=\"fout\"></p>\n    <button type=\"button\" class=\"send\" id=\"send\" disabled onclick=\"verstuur()\" data-t=\"versturen\">Versturen</button>\n    <p class=\"klein\" data-t=\"verplicht\">Velden met * zijn verplicht · geen app of login nodig</p>\n  </main>\n\n  <main id=\"klaar\" class=\"klaar\" hidden>\n    <svg width=\"88\" height=\"88\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><path d=\"M19 33l9 9 17-19\" fill=\"none\" stroke=\"#fff\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>\n    <h1 data-t=\"bedankt\">Bedankt!</h1>\n    <p class=\"sub\" id=\"klaar-tekst\" data-t=\"ontvangen\">Je melding is goed ontvangen.</p>\n  </main>\n\n  <footer class=\"voet\">\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n    <p data-t=\"voet\">Je melding gaat rechtstreeks naar het Sodexo cleaning-team</p>\n    <p class=\"privacy\"><a id=\"privacy-link\" href=\"<?= privacyUrl ?>\" data-basis=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\" data-t=\"privacy\">Privacyverklaring</a></p>\n  </footer>\n\n  <script>\n    var soort = null, probleem = null;\n    var AL = <?!= alGemeldJson ?>;\n    function $(id) { return document.getElementById(id); }\n\n    /* ---------- Twee talen: Nederlands en Frans ---------- */\n    var TXT = {\n      nl: {\n        soort_Sanitair: 'Sanitair blok', soort_Vergaderzaal: 'Vergaderzaal', soort_Bureau: 'Bureau',\n        gescand: 'Je scande de QR-code van', algemeld: 'Er is hier al iets gemeld',\n        opdehoogte: 'Het cleaning-team is op de hoogte en komt het oplossen:',\n        nietopnieuw: 'Je hoeft dit niet opnieuw te melden. Bedankt!', iets_anders_melden: 'Ik wil iets anders melden',\n        hoe: 'Hoe vind je het hier?', inorde: 'Alles in orde', probleem: 'Er is een probleem',\n        fijn: 'Fijn om te horen, bedankt!', positief: 'Iets positiefs kwijt? (niet verplicht)', ph_blij: 'Bv. altijd netjes, goed bezig!',\n        wat: 'Wat is er aan de hand?', opmerking: 'Opmerking (niet verplicht)', ph_prob: 'Bv. ook de vuilbak zit vol',\n        naam_uitleg: 'Je naam is verplicht, zodat we weten bij wie we terechtkunnen met vragen over je melding.', privacy: 'Privacyverklaring',\n        naam: 'Je naam *', verplicht_ph: 'Verplicht', nr: 'Intern nr', nietverplicht: 'Niet verplicht',\n        tel: 'GSM of intern telefoonnr, zodat we je kunnen bellen', versturen: 'Versturen',\n        verplicht: 'Velden met * zijn verplicht · geen app of login nodig',\n        bedankt: 'Bedankt!', ontvangen: 'Je melding is goed ontvangen.', bezig: 'Je melding wordt verstuurd…',\n        dubbel: 'Dit probleem is al gemeld en we zijn ermee bezig. Bedankt!',\n        voet: 'Je melding gaat rechtstreeks naar het Sodexo cleaning-team',\n        beschrijf: 'Beschrijf kort wat er aan de hand is.', mislukt: 'Versturen mislukt, probeer opnieuw.',\n        algemeld_kort: 'al gemeld', min: ' min geleden', uur: ' u geleden', dag: ' d geleden'\n      },\n      fr: {\n        soort_Sanitair: 'Bloc sanitaire', soort_Vergaderzaal: 'Salle de réunion', soort_Bureau: 'Bureau',\n        gescand: 'Vous avez scanné le code QR de', algemeld: 'Un problème a déjà été signalé ici',\n        opdehoogte: \"L'équipe de nettoyage est au courant et va le résoudre :\",\n        nietopnieuw: 'Inutile de le signaler à nouveau. Merci !', iets_anders_melden: 'Je veux signaler autre chose',\n        hoe: \"Comment trouvez-vous l'endroit ?\", inorde: 'Tout est en ordre', probleem: 'Il y a un problème',\n        fijn: 'Ravi de l\\'entendre, merci !', positief: 'Un mot positif ? (facultatif)', ph_blij: 'Ex. toujours propre, bon travail !',\n        wat: 'Quel est le problème ?', opmerking: 'Remarque (facultatif)', ph_prob: 'Ex. la poubelle est aussi pleine',\n        naam_uitleg: 'Votre nom est obligatoire, pour que nous sachions à qui nous adresser en cas de question sur votre signalement.', privacy: 'Déclaration de confidentialité',\n        naam: 'Votre nom *', verplicht_ph: 'Obligatoire', nr: 'N° interne', nietverplicht: 'Facultatif',\n        tel: 'GSM ou n° de téléphone interne, pour pouvoir vous rappeler', versturen: 'Envoyer',\n        verplicht: 'Les champs marqués * sont obligatoires · pas d\\'app ni de connexion nécessaire',\n        bedankt: 'Merci !', ontvangen: 'Votre signalement a bien été reçu.', bezig: 'Envoi de votre signalement…',\n        dubbel: 'Ce problème a déjà été signalé et nous nous en occupons. Merci !',\n        voet: \"Votre signalement est envoyé directement à l'équipe de nettoyage Sodexo\",\n        beschrijf: 'Décrivez brièvement le problème.', mislukt: \"L'envoi a échoué, veuillez réessayer.\",\n        algemeld_kort: 'déjà signalé', min: ' min', uur: ' h', dag: ' j', geleden_voor: 'il y a '\n      },\n      en: {\n        soort_Sanitair: 'Restroom', soort_Vergaderzaal: 'Meeting room', soort_Bureau: 'Office',\n        gescand: 'You scanned the QR code of', algemeld: 'Something has already been reported here',\n        opdehoogte: 'The cleaning team knows about it and will fix it:',\n        nietopnieuw: 'No need to report it again. Thank you!', iets_anders_melden: 'I want to report something else',\n        hoe: 'How do you find it here?', inorde: 'All good', probleem: 'There is a problem',\n        fijn: 'Glad to hear it, thank you!', positief: 'Anything positive to share? (optional)', ph_blij: 'E.g. always clean, great job!',\n        wat: \"What's wrong?\", opmerking: 'Comment (optional)', ph_prob: 'E.g. the bin is full too',\n        naam_uitleg: 'Your name is required so we know whom to contact with questions about your report.', privacy: 'Privacy statement',\n        naam: 'Your name *', verplicht_ph: 'Required', nr: 'Staff no.', nietverplicht: 'Optional',\n        tel: 'Mobile or internal phone no., so we can call you', versturen: 'Send',\n        verplicht: 'Fields marked * are required · no app or login needed',\n        bedankt: 'Thank you!', ontvangen: 'Your report has been received.', bezig: 'Sending your report…',\n        dubbel: 'This problem has already been reported and we are on it. Thank you!',\n        voet: 'Your report goes straight to the Sodexo cleaning team',\n        beschrijf: 'Briefly describe the problem.', mislukt: 'Sending failed, please try again.',\n        algemeld_kort: 'already reported', min: ' min ago', uur: ' h ago', dag: ' d ago'\n      }\n    };\n    // Standaardkeuzes vertalen; zelf toegevoegde keuzes blijven zoals ze getypt zijn\n    var KEUZES_FR = {\n      'Zeep op': 'Plus de savon', 'Handdoekrol op': \"Plus d'essuie-mains\", 'WC-papier op': 'Plus de papier toilette',\n      'Vuil': 'Sale', 'Iets anders': 'Autre chose', 'Niet opgeruimd': 'Pas rangé', 'Vuilbak vol': 'Poubelle pleine',\n      'Tafel niet proper': 'Table pas propre', 'Vloer vuil': 'Sol sale', 'Bureau stoffig': 'Bureau poussiéreux',\n      'Ramen vuil': 'Fenêtres sales', 'Toilet verstopt': 'Toilette bouchée', 'Lavabo verstopt': 'Lavabo bouché',\n      'Lek': 'Fuite', 'Geurhinder': 'Mauvaise odeur'\n    };\n    var KEUZES_EN = {\n      'Zeep op': 'Out of soap', 'Handdoekrol op': 'Out of paper towels', 'WC-papier op': 'Out of toilet paper',\n      'Vuil': 'Dirty', 'Iets anders': 'Something else', 'Niet opgeruimd': 'Not tidied up', 'Vuilbak vol': 'Bin full',\n      'Tafel niet proper': 'Table not clean', 'Vloer vuil': 'Floor dirty', 'Bureau stoffig': 'Desk dusty',\n      'Ramen vuil': 'Windows dirty', 'Toilet verstopt': 'Toilet blocked', 'Lavabo verstopt': 'Sink blocked',\n      'Lek': 'Leak', 'Geurhinder': 'Bad smell'\n    };\n    var FOUT_EN = {\n      'Vul je naam in.': 'Please enter your name.', 'Kies wat er aan de hand is.': \"Choose what's wrong.\",\n      'Beschrijf kort wat er aan de hand is.': 'Briefly describe the problem.',\n      'Deze QR-code is niet meer geldig.': 'This QR code is no longer valid.'\n    };\n    // Foutmeldingen van de server\n    var FOUT_FR = {\n      'Vul je naam in.': 'Veuillez indiquer votre nom.', 'Kies wat er aan de hand is.': 'Choisissez le problème.',\n      'Beschrijf kort wat er aan de hand is.': 'Décrivez brièvement le problème.',\n      'Deze QR-code is niet meer geldig.': \"Ce code QR n'est plus valable.\"\n    };\n    var taal = '';\n    try { taal = localStorage.getItem('taal') || ''; } catch (e) { }\n    if (!TXT[taal]) taal = /^fr/i.test(navigator.language || '') ? 'fr' : (/^en/i.test(navigator.language || '') ? 'en' : 'nl');\n    function T(k) { return (TXT[taal] && TXT[taal][k]) || TXT.nl[k] || ''; }\n    function keuze(p) { var d = taal === 'fr' ? KEUZES_FR : (taal === 'en' ? KEUZES_EN : {}); return d[p] || p; }\n    function fout(m) { m = String(m || '').replace(/^Error:\\s*/, ''); var d = taal === 'fr' ? FOUT_FR : (taal === 'en' ? FOUT_EN : {}); return d[m] || m; }\n    function zetTaal(t) {\n      taal = t;\n      try { localStorage.setItem('taal', t); } catch (e) { }\n      document.documentElement.lang = t;\n      document.title = { nl: 'Melding', fr: 'Signalement', en: 'Report' }[t] + ' – Cleaning';\n      var pl = document.getElementById('privacy-link'); if (pl) pl.href = pl.getAttribute('data-basis') + '&taal=' + t;\n      $('t-nl').classList.toggle('aan', t === 'nl');\n      $('t-fr').classList.toggle('aan', t === 'fr');\n      $('t-en').classList.toggle('aan', t === 'en');\n      var a = document.querySelectorAll('[data-t]');\n      for (var i = 0; i < a.length; i++) { var w = T(a[i].getAttribute('data-t')); if (w) a[i].textContent = w; }\n      var b = document.querySelectorAll('[data-ph]');\n      for (var j = 0; j < b.length; j++) b[j].placeholder = T(b[j].getAttribute('data-ph'));\n      var c = document.querySelectorAll('.chip');\n      for (var k = 0; k < c.length; k++) {\n        c[k].querySelector('.pt').textContent = keuze(c[k].getAttribute('data-p'));\n        var kl = c[k].querySelector('.klein2'); if (kl) kl.textContent = T('algemeld_kort');\n      }\n      if ($('gemeld-lijst')) tekenGemeld();\n      if ($('fout').textContent) $('fout').textContent = '';\n    }\n\n    function geleden(ms) {\n      var m = Math.max(1, Math.round((Date.now() - ms) / 60000));\n      var s = m < 60 ? m + T('min') : (m < 1440 ? Math.round(m / 60) + T('uur') : Math.round(m / 1440) + T('dag'));\n      return (TXT[taal].geleden_voor || '') + s;\n    }\n    function tekenGemeld() {\n      $('gemeld-lijst').innerHTML = '';\n      AL.forEach(function (a) {\n        var li = document.createElement('li');\n        li.textContent = keuze(a.probleem) + ' ';\n        var sp = document.createElement('span'); sp.textContent = '(' + geleden(a.tijd) + ')'; li.appendChild(sp);\n        $('gemeld-lijst').appendChild(li);\n      });\n    }\n    if (AL.length && $('gemeld-lijst')) {\n      // vakken van al gemelde problemen markeren\n      var chips = document.querySelectorAll('.chip');\n      for (var c = 0; c < chips.length; c++) {\n        var p = chips[c].getAttribute('data-p');\n        if (p !== 'Iets anders' && AL.some(function (a) { return a.probleem === p; })) {\n          chips[c].classList.add('gemeld');\n          var k = document.createElement('span'); k.className = 'klein2'; k.textContent = T('algemeld_kort'); chips[c].appendChild(k);\n        }\n      }\n    }\n    zetTaal(taal);\n\n    function verderMelden() { $('gemeld').hidden = true; $('formulier').hidden = false; window.scrollTo(0, 0); }\n\n    function kies(s) {\n      soort = s;\n      $('b-blij').classList.toggle('on', s === 'Blij');\n      $('b-prob').classList.toggle('on', s === 'Probleem');\n      $('s-blij').hidden = s !== 'Blij';\n      $('s-prob').hidden = s !== 'Probleem';\n      $('s-pers').hidden = false;\n      bijwerken();\n    }\n\n    function kiesProbleem(el) {\n      probleem = el.getAttribute('data-p');\n      var chips = document.querySelectorAll('.chip');\n      for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('on', chips[i] === el);\n      bijwerken();\n    }\n\n    function bijwerken() {\n      var naamOk = $('naam') && $('naam').value.trim().length > 0;\n      $('send').disabled = !naamOk || !(soort === 'Blij' || (soort === 'Probleem' && probleem));\n      $('fout').textContent = '';\n    }\n\n    function verstuur() {\n      var knop = $('send');\n      var opm = soort === 'Blij' ? $('opm-blij').value : $('opm-prob').value;\n      if (soort === 'Probleem' && probleem === 'Iets anders' && !opm.trim()) {\n        $('fout').textContent = T('beschrijf');\n        return;\n      }\n      knop.disabled = true;\n      // Meteen bedanken; het versturen loopt op de achtergrond verder\n      $('klaar-tekst').textContent = T('bezig');\n      $('formulier').hidden = true;\n      $('klaar').hidden = false;\n      window.scrollTo(0, 0);\n      google.script.run\n        .withSuccessHandler(function (res) {\n          $('klaar-tekst').textContent = T((res && res.dubbel) ? 'dubbel' : 'ontvangen');\n        })\n        .withFailureHandler(function (e) {\n          $('klaar').hidden = true;\n          $('formulier').hidden = false;\n          $('fout').textContent = (e && e.message) ? fout(e.message) : T('mislukt');\n          knop.disabled = false;\n          knop.textContent = T('versturen');\n        })\n        .verstuurMelding({\n          locId: document.body.getAttribute('data-loc'),\n          soort: soort,\n          probleem: soort === 'Probleem' ? probleem : '',\n          opmerking: soort === 'Blij' ? $('opm-blij').value : $('opm-prob').value,\n          naam: $('naam').value,\n          nr: $('nr').value,\n          tel: $('tel').value,\n          taal: taal\n        });\n    }\n  </script>\n<? } ?>\n</body>\n</html>\n";

/* ---------- Registratiepagina en dashboard (HTML, bron in de map bron/) ---------- */
var REG_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\n  header { background: #fff; padding: 20px 20px 16px; border-top: 6px solid #C62828; border-bottom: 1px solid #E3E6EA; }\n  header img { height: 34px; display: block; margin-bottom: 10px; }\n  .titel { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #C62828; }\n  h1 { margin: 4px 0 0; font-size: 21px; }\n  .sub { margin: 4px 0 0; font-size: 13px; color: #56606B; }\n  main { padding: 18px 20px 28px; max-width: 520px; margin: 0 auto; }\n  label.naam { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\n  input { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-size: 16px; font-family: inherit; width: 100%; height: 48px; }\n  h2 { margin: 22px 0 4px; font-size: 15px; }\n  .uitleg { margin: 0 0 10px; font-size: 12px; color: #56606B; }\n  .vakken { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }\n  .vak { min-height: 92px; border-radius: 14px; border: 1px solid #D5D9DE; background: #fff; display: flex; flex-direction: column;\n         align-items: center; justify-content: center; gap: 6px; font-weight: 600; font-size: 13px; font-family: inherit; color: #17202A;\n         cursor: pointer; text-align: center; padding: 8px 4px; position: relative; }\n  .vak .ico { font-size: 28px; line-height: 1; }\n  .vak.on { border: 2px solid #0F766E; background: #F0FDFA; color: #0F766E; }\n  .vak.on::after { content: \"✓\"; position: absolute; top: 6px; right: 8px; width: 20px; height: 20px; border-radius: 50%;\n                   background: #0F766E; color: #fff; font-size: 13px; line-height: 20px; }\n  .fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 14px 0 0; }\n  .send { margin-top: 10px; width: 100%; height: 54px; border: none; border-radius: 14px; background: #0F766E; color: #fff;\n          font-weight: 600; font-size: 16px; font-family: inherit; cursor: pointer; }\n  .send:disabled { background: #9AA3AD; }\n  .klein { text-align: center; font-size: 12px; color: #56606B; margin: 8px 0 0; }\n  .uitleg-naam { font-size: 12px; color: #56606B; margin: 6px 0 0; }\n  .privacy a { color: #56606B; }\n  .klaar { text-align: center; padding-top: 36px; }\n  .klaar ul { list-style: none; padding: 0; margin: 14px 0 0; font-size: 15px; }\n  .klaar li { margin: 4px 0; }\n  .opnieuw { margin-top: 22px; background: #fff; color: #0F766E; border: 1px solid #0F766E; }\n  [hidden] { display: none !important; }\n  header { position: relative; }\n  .taal { position: absolute; top: 14px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #C62828; color: #fff; }\n</style>\n</head>\n<body data-loc=\"<?= locId ?>\">\n<? if (!geldig) { ?>\n  <main class=\"klaar\">\n    <h1>Deze QR-code is niet meer geldig</h1>\n    <p class=\"sub\">Laat het weten aan je verantwoordelijke.</p>\n    <h1 style=\"margin-top:28px\">Ce code QR n'est plus valable</h1>\n    <p class=\"sub\">Veuillez prévenir votre responsable.</p>\n    <h1 style=\"margin-top:28px\">This QR code is no longer valid</h1>\n    <p class=\"sub\">Please let your supervisor know.</p>\n  </main>\n<? } else { ?>\n  <header>\n    <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n      <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n      <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n      <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n    </div>\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n    <p class=\"titel\" data-t=\"titel\">Registratie Sodexo</p>\n    <h1><?= locNaam ?></h1>\n    <p class=\"sub\" id=\"nu\"></p>\n  </header>\n\n  <main id=\"formulier\">\n    <label class=\"naam\"><span data-t=\"naam\">Je naam *</span>\n      <input id=\"naam\" maxlength=\"80\" data-ph=\"naam_ph\" placeholder=\"Voornaam en naam\" autocomplete=\"name\" oninput=\"bijwerken()\">\n    </label>\n    <p class=\"uitleg-naam\" data-t=\"naam_uitleg\">Je naam is verplicht, zodat we weten wie wat gedaan heeft. Hij wordt ook op deze gsm onthouden.</p>\n\n    <h2 data-t=\"aangevuld\">Aangevuld</h2>\n    <p class=\"uitleg\" data-t=\"uitleg\">Enkel aankruisen indien aangevuld</p>\n    <div class=\"vakken\">\n      <? for (var i = 0; i < taken.length; i++) { if (taken[i].groep !== 'aangevuld') continue; ?>\n        <button type=\"button\" class=\"vak\" data-k=\"<?= taken[i].k ?>\" onclick=\"wissel(this)\"><span class=\"ico\"><?= taken[i].ico ?></span><span class=\"tk\" data-t=\"taak_<?= taken[i].k ?>\"><?= taken[i].kort ?></span></button>\n      <? } ?>\n    </div>\n\n    <h2 data-t=\"gereinigd\">Gereinigd</h2>\n    <div class=\"vakken\">\n      <? for (var i = 0; i < taken.length; i++) { if (taken[i].groep !== 'gereinigd') continue; ?>\n        <button type=\"button\" class=\"vak\" data-k=\"<?= taken[i].k ?>\" onclick=\"wissel(this)\"><span class=\"ico\"><?= taken[i].ico ?></span><span class=\"tk\" data-t=\"taak_<?= taken[i].k ?>\"><?= taken[i].kort ?></span></button>\n      <? } ?>\n    </div>\n\n    <p class=\"fout\" id=\"fout\"></p>\n    <button type=\"button\" class=\"send\" id=\"send\" disabled onclick=\"verstuur()\" data-t=\"registreren\">Registreren</button>\n    <p class=\"klein\" data-t=\"auto\">Datum en uur worden automatisch ingevuld</p>\n    <p class=\"klein privacy\"><a id=\"privacy-link\" href=\"<?= privacyUrl ?>\" data-basis=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\" data-t=\"privacy\">Privacyverklaring</a></p>\n  </main>\n\n  <main id=\"klaar\" class=\"klaar\" hidden>\n    <svg width=\"84\" height=\"84\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><path d=\"M19 33l9 9 17-19\" fill=\"none\" stroke=\"#fff\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>\n    <h1 id=\"klaar-titel\">Geregistreerd</h1>\n    <p class=\"sub\" id=\"klaar-tekst\">Bezig met opslaan…</p>\n    <ul id=\"klaar-lijst\"></ul>\n    <button type=\"button\" class=\"send opnieuw\" onclick=\"opnieuw()\" data-t=\"nieuw\">Nieuwe registratie</button>\n  </main>\n\n  <script>\n    function $(id) { return document.getElementById(id); }\n\n    /* ---------- Drie talen: Nederlands, Frans en Engels (opgeslagen wordt altijd in het Nederlands) ---------- */\n    var TXT = {\n      nl: { naam_uitleg: 'Je naam is verplicht, zodat we weten wie wat gedaan heeft. Hij wordt ook op deze gsm onthouden.', privacy: 'Privacyverklaring',\n        titel: 'Registratie Sodexo', naam: 'Je naam *', naam_ph: 'Voornaam en naam', aangevuld: 'Aangevuld',\n        uitleg: 'Enkel aankruisen indien aangevuld', gereinigd: 'Gereinigd', registreren: 'Registreren',\n        auto: 'Datum en uur worden automatisch ingevuld', nieuw: 'Nieuwe registratie',\n        taak_handpapier: 'Handpapier', taak_zeep: 'Zeep', taak_toiletpapier: 'Toiletpapier',\n        taak_sanitair: 'Sanitair / douche', taak_vloer: 'Vloer', taak_wekelijks: '1x per week',\n        om: 'Geregistreerd om {u}', bezig: 'Bezig met opslaan…', bedankt: 'Bedankt, {n}! Goed opgeslagen.',\n        opgelost1: '1 melding op deze plaats staat nu op opgelost.', opgelostN: '{x} meldingen op deze plaats staan nu op opgelost.',\n        mislukt: 'Opslaan mislukt, probeer opnieuw.', locale: 'nl-BE' },\n      fr: { naam_uitleg: 'Votre nom est obligatoire, pour savoir qui a fait quoi. Il est aussi mémorisé sur ce GSM.', privacy: 'Déclaration de confidentialité',\n        titel: 'Enregistrement Sodexo', naam: 'Votre nom *', naam_ph: 'Prénom et nom', aangevuld: 'Réapprovisionné',\n        uitleg: 'Cochez uniquement si réapprovisionné', gereinigd: 'Nettoyé', registreren: 'Enregistrer',\n        auto: \"La date et l'heure sont remplies automatiquement\", nieuw: 'Nouvel enregistrement',\n        taak_handpapier: 'Essuie-mains', taak_zeep: 'Savon', taak_toiletpapier: 'Papier toilette',\n        taak_sanitair: 'Sanitaires / douche', taak_vloer: 'Sol', taak_wekelijks: '1x par semaine',\n        om: 'Enregistré à {u}', bezig: 'Enregistrement en cours…', bedankt: 'Merci, {n} ! Bien enregistré.',\n        opgelost1: '1 signalement à cet endroit est maintenant résolu.', opgelostN: '{x} signalements à cet endroit sont maintenant résolus.',\n        mislukt: \"L'enregistrement a échoué, veuillez réessayer.\", locale: 'fr-BE' },\n      en: { naam_uitleg: 'Your name is required so we know who did what. It is also remembered on this phone.', privacy: 'Privacy statement',\n        titel: 'Sodexo registration', naam: 'Your name *', naam_ph: 'First and last name', aangevuld: 'Refilled',\n        uitleg: 'Only tick if refilled', gereinigd: 'Cleaned', registreren: 'Register',\n        auto: 'Date and time are filled in automatically', nieuw: 'New registration',\n        taak_handpapier: 'Paper towels', taak_zeep: 'Soap', taak_toiletpapier: 'Toilet paper',\n        taak_sanitair: 'Toilets / shower', taak_vloer: 'Floor', taak_wekelijks: 'Weekly',\n        om: 'Registered at {u}', bezig: 'Saving…', bedankt: 'Thank you, {n}! Saved.',\n        opgelost1: '1 report at this location is now marked as solved.', opgelostN: '{x} reports at this location are now marked as solved.',\n        mislukt: 'Saving failed, please try again.', locale: 'en-GB' }\n    };\n    var FOUTEN = {\n      fr: { 'Vul je naam in.': 'Veuillez indiquer votre nom.', 'Deze QR-code is niet meer geldig.': \"Ce code QR n'est plus valable.\" },\n      en: { 'Vul je naam in.': 'Please enter your name.', 'Deze QR-code is niet meer geldig.': 'This QR code is no longer valid.' }\n    };\n    var taal = '';\n    try { taal = localStorage.getItem('taal') || ''; } catch (e) { }\n    if (!TXT[taal]) taal = /^fr/i.test(navigator.language || '') ? 'fr' : (/^en/i.test(navigator.language || '') ? 'en' : 'nl');\n    function T(k, x) { return (TXT[taal][k] || TXT.nl[k] || '').replace('{u}', x).replace('{n}', x).replace('{x}', x); }\n    function zetTaal(t) {\n      taal = t;\n      try { localStorage.setItem('taal', t); } catch (e) { }\n      document.documentElement.lang = t;\n      ['nl', 'fr', 'en'].forEach(function (x) { $('t-' + x).classList.toggle('aan', x === t); });\n      var pl = document.getElementById('privacy-link'); if (pl) pl.href = pl.getAttribute('data-basis') + '&taal=' + t;\n      var a = document.querySelectorAll('[data-t]');\n      for (var i = 0; i < a.length; i++) { var w = T(a[i].getAttribute('data-t')); if (w) a[i].textContent = w; }\n      var b = document.querySelectorAll('[data-ph]');\n      for (var j = 0; j < b.length; j++) b[j].placeholder = T(b[j].getAttribute('data-ph'));\n      $('nu').textContent = datum(new Date()) + ' · ' + tijd(new Date());\n      $('fout').textContent = '';\n    }\n\n    function tijd(d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }\n    function datum(d) { return d.toLocaleDateString(T('locale'), { weekday: 'long', day: 'numeric', month: 'long' }); }\n    zetTaal(taal);\n\n    try { $('naam').value = localStorage.getItem('sodexoNaam') || ''; } catch (e) { }\n\n    function gekozen() {\n      var r = [];\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) r.push(v[i].getAttribute('data-k'));\n      return r;\n    }\n    function wissel(el) { el.classList.toggle('on'); bijwerken(); }\n    function bijwerken() {\n      $('send').disabled = !$('naam').value.trim() || !gekozen().length;\n      $('fout').textContent = '';\n    }\n    bijwerken();\n\n    function verstuur() {\n      var naam = $('naam').value.trim();\n      var taken = gekozen();\n      try { localStorage.setItem('sodexoNaam', naam); } catch (e) { }\n      $('send').disabled = true;\n      var lijst = $('klaar-lijst');\n      lijst.innerHTML = '';\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) {\n        var li = document.createElement('li');\n        li.textContent = '✓ ' + v[i].textContent.trim();\n        lijst.appendChild(li);\n      }\n      $('klaar-titel').textContent = T('om', tijd(new Date()));\n      $('klaar-tekst').textContent = T('bezig');\n      $('formulier').hidden = true;\n      $('klaar').hidden = false;\n      window.scrollTo(0, 0);\n      google.script.run\n        .withSuccessHandler(function (res) {\n          var t = T('bedankt', naam.split(' ')[0]);\n          if (res && res.opgelost) t += ' ' + (res.opgelost === 1 ? T('opgelost1') : T('opgelostN', res.opgelost));\n          $('klaar-tekst').textContent = t;\n        })\n        .withFailureHandler(function (e) {\n          $('klaar').hidden = true;\n          $('formulier').hidden = false;\n          var fm = String((e && e.message) || '').replace(/^Error:\\s*/, ''); $('fout').textContent = fm ? ((FOUTEN[taal] && FOUTEN[taal][fm]) || fm) : T('mislukt');\n          bijwerken();\n        })\n        .verstuurRegistratie({ locId: document.body.getAttribute('data-loc'), naam: naam, taken: taken });\n    }\n\n    function opnieuw() {\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) v[i].classList.remove('on');\n      $('nu').textContent = datum(new Date()) + ' · ' + tijd(new Date());\n      $('klaar').hidden = true;\n      $('formulier').hidden = false;\n      bijwerken();\n    }\n  </script>\n<? } ?>\n</body>\n</html>\n";
var DASH_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F3F5F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; font-size: 14px; }\n  header { background: #0B6E78; color: #fff; padding: 16px 24px; display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }\n  header h1 { margin: 0; font-size: 20px; flex: 1; }\n  header .bij { font-size: 12px; opacity: .85; }\n  header img { height: 30px; background: #fff; border-radius: 6px; padding: 3px 8px; }\n  .balk { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; padding: 14px 24px 0; }\n  .week { display: flex; align-items: center; gap: 6px; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; padding: 3px; }\n  .week b { min-width: 230px; text-align: center; font-size: 15px; }\n  .week button, .nu { height: 32px; border: none; border-radius: 8px; background: #F0F2F4; font: inherit; font-weight: 600; cursor: pointer; padding: 0 12px; }\n  .week button:disabled { opacity: .35; cursor: default; }\n  .nu { background: #0B6E78; color: #fff; height: 38px; }\n  select, input { height: 38px; border: 1px solid #D5D9DE; border-radius: 10px; padding: 0 10px; font: inherit; background: #fff; }\n  input { min-width: 220px; }\n  .wrap { padding: 14px 24px 32px; display: grid; gap: 16px; }\n  .kaart { background: #fff; border-radius: 14px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(0,0,0,.06); overflow-x: auto; }\n  .kaart h2 { margin: 0 0 4px; font-size: 17px; display: flex; align-items: center; gap: 10px; }\n  .kaart .tel { font-size: 13px; color: #56606B; font-weight: 400; }\n  .kaart .uitleg { margin: 0 0 10px; color: #56606B; font-size: 12px; }\n  .stip { width: 12px; height: 12px; border-radius: 50%; display: inline-block; }\n  table { border-collapse: collapse; width: 100%; }\n  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #EEF0F2; vertical-align: top; white-space: nowrap; }\n  th { font-size: 12px; color: #56606B; font-weight: 600; background: #FAFBFC; }\n  td.v, th.v { text-align: center; }\n  td.v { color: #0F766E; font-weight: 700; font-size: 16px; }\n  td.lang { white-space: normal; min-width: 180px; }\n  tr.dag td { background: #F6F8F9; font-weight: 700; color: #0B6E78; font-size: 13px; padding-top: 10px; }\n  .pil { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }\n  .open { background: #FFEDD5; color: #9A3412; }\n  .ok { background: #DCFCE7; color: #166534; }\n  .blij { background: #E0F2FE; color: #075985; }\n  .leeg { color: #56606B; padding: 10px 0; margin: 0; }\n  .loginwrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }\n  .login { background: #fff; border-radius: 18px; padding: 28px 26px; width: 100%; max-width: 380px; box-shadow: 0 4px 24px rgba(0,0,0,.08); display: grid; gap: 12px; }\n  .login img { height: 34px; justify-self: center; }\n  .login h2 { margin: 4px 0 0; text-align: center; font-size: 20px; }\n  .login p { margin: 0; text-align: center; color: #56606B; font-size: 13px; }\n  .login input { width: 100%; height: 46px; font-size: 15px; }\n  .login .knop { height: 48px; border: none; border-radius: 12px; background: #0B6E78; color: #fff; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n  .login .knop:disabled { background: #9AA3AD; }\n  .login a { color: #0B6E78; font-size: 13px; text-align: center; cursor: pointer; text-decoration: underline; }\n  .login .fout { color: #B42318; font-weight: 600; font-size: 13px; text-align: center; min-height: 1em; }\n  .wie { font-size: 12px; opacity: .9; }\n  .wie a { color: #fff; cursor: pointer; text-decoration: underline; margin-left: 6px; }\n  [hidden] { display: none !important; }\n  .schakel { display: flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; height: 38px; padding: 0 12px; }\n  .schakel input { position: absolute; opacity: 0; width: 1px; height: 1px; }\n  .schakel .sl { width: 38px; height: 22px; border-radius: 11px; background: #C9CED3; position: relative; transition: background .15s; }\n  .schakel .sl::after { content: \"\"; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: left .15s; }\n  .schakel input:checked + .sl { background: #C62828; }\n  .schakel input:checked + .sl::after { left: 19px; }\n  .schakel input:focus-visible + .sl { outline: 2px solid #0B6E78; outline-offset: 2px; }\n  .tabs { display: flex; gap: 4px; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; padding: 3px; }\n  .tabs button { height: 32px; border: none; border-radius: 8px; background: transparent; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; color: #56606B; }\n  .tabs button.aan { background: #0B6E78; color: #fff; }\n  .qrgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }\n  .qr { border: 2px solid var(--k); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; background: #fff; }\n  .qr .kop { background: var(--k); color: #fff; font-weight: 700; font-size: 13px; padding: 6px 10px; }\n  .qr canvas { width: 160px; height: 160px; margin: 12px auto 4px; image-rendering: pixelated; }\n  .qr .nm { font-weight: 600; text-align: center; padding: 0 10px; min-height: 36px; }\n  .qr .knoppen { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 10px; }\n  .qr .knoppen button, .qr .knoppen a { height: 34px; border-radius: 8px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; color: #17202A; display: flex; align-items: center; justify-content: center; text-decoration: none; }\n  .qr .knoppen .hoofd { background: var(--k); color: #fff; border-color: var(--k); grid-column: 1 / -1; }\n  .groep { margin: 6px 0 10px; font-size: 16px; display: flex; align-items: center; gap: 8px; }\n  .gekopieerd { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); background: #17202A; color: #fff; padding: 10px 16px; border-radius: 10px; font-weight: 600; }\n  .qr .kop { display: flex; align-items: center; gap: 8px; }\n  .qr .kop input { width: 18px; height: 18px; min-width: 0; padding: 0; accent-color: #fff; margin: 0; flex: none; }\n  .qrbalk { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }\n  .qrbalk button { height: 38px; border-radius: 10px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; }\n  .qrbalk .hoofd { background: #0B6E78; color: #fff; border-color: #0B6E78; }\n  .qr .knoppen .rood { color: #B42318; grid-column: 1 / -1; }\n  .modal { position: fixed; inset: 0; background: rgba(23,32,42,.45); display: flex; align-items: flex-start; justify-content: center; padding: 30px 14px; overflow-y: auto; z-index: 10; }\n  .venster { background: #fff; border-radius: 16px; width: 100%; max-width: 520px; padding: 20px 22px; display: grid; gap: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.2); }\n  .venster h3 { margin: 0; font-size: 18px; }\n  .venster label { font-weight: 600; font-size: 13px; margin-top: 4px; }\n  .venster input { width: 100%; min-width: 0; }\n  .chips { display: flex; flex-wrap: wrap; gap: 6px; }\n  .chips button { height: 34px; border-radius: 999px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-size: 13px; font-weight: 600; padding: 0 14px; cursor: pointer; }\n  .chips button.aan { background: var(--k, #0B6E78); border-color: var(--k, #0B6E78); color: #fff; }\n  .voorbeeld { background: #F3F5F7; border-radius: 10px; padding: 10px 12px; font-weight: 700; }\n  .voorbeeld small { display: block; font-weight: 400; color: #56606B; font-size: 12px; }\n  .vknoppen { display: flex; gap: 8px; justify-content: flex-end; margin-top: 6px; }\n  .vknoppen button { height: 40px; border-radius: 10px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-weight: 600; padding: 0 16px; cursor: pointer; }\n  .vknoppen .hoofd { background: #0B6E78; color: #fff; border-color: #0B6E78; }\n  .vknoppen .weg { background: #B42318; color: #fff; border-color: #B42318; }\n  .vknoppen button:disabled { opacity: .5; cursor: default; }\n  .koppel { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 13px; cursor: pointer; }\n  .koppel input { width: 18px; height: 18px; min-width: 0; padding: 0; accent-color: #C62828; }\n  .naamuitleg { font-size: 12px; color: #56606B; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: -4px; }\n  .naamuitleg button { border: none; background: none; color: #0B6E78; font: inherit; font-weight: 600; text-decoration: underline; cursor: pointer; padding: 0; }\n  .vfout { color: #B42318; font-weight: 600; font-size: 13px; min-height: 1em; }\n  .yp { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-top: 6px; }\n  .yp img { height: 46px; border-radius: 8px; }\n  .yp span, .voet span { font-size: 11px; color: #56606B; text-align: center; }\n  .voet { display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap; padding: 10px 24px 28px; }\n  .voet img { height: 40px; border-radius: 8px; }\n  #afdruk { display: none; }\n  .uitn { background: #E6F4F1; border-radius: 12px; padding: 10px 12px; font-size: 13px; text-align: center; color: #0B4F56; }\n  .uitn.fout { background: #FEF3F2; color: #B42318; }\n  .bkaart h2 { flex-wrap: wrap; }\n  .bkaart h2 .klein, .klein { font-size: 13px; font-weight: 600; color: #0B6E78; background: none; border: none; cursor: pointer; text-decoration: underline; padding: 0; font-family: inherit; }\n  .rij { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }\n  .rij input { min-width: 0; width: 160px; }\n  .rij button, .bknop { height: 38px; border-radius: 10px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; }\n  .bknop.hoofd, .rij button.hoofd { background: #0B6E78; color: #fff; border-color: #0B6E78; }\n  .bknop.rood { color: #B42318; }\n  .bknop.mini { height: 30px; padding: 0 10px; font-size: 12px; }\n  .sub { margin: 14px 0 4px; font-size: 14px; color: #56606B; }\n  .code { font-family: ui-monospace, Menlo, monospace; font-weight: 700; background: #F0F2F4; padding: 2px 8px; border-radius: 6px; }\n  .linkvak { background: #F3F5F7; border-radius: 10px; padding: 10px 12px; font-size: 12px; word-break: break-all; }\n  @media print {\n    @page { size: A4; margin: 0; }\n    body { background: #fff; }\n    body.drukken > *:not(#afdruk) { display: none !important; }\n    body.drukken #afdruk { display: block; }\n    #afdruk .blad { width: 210mm; height: 297mm; position: relative; page-break-after: always; break-after: page; }\n    #afdruk .blad:last-child { page-break-after: auto; break-after: auto; }\n    #afdruk .lijn { position: absolute; left: 0; right: 0; top: 148.5mm; border-top: 0.3mm dashed #999; }\n    #afdruk img { position: absolute; left: 50%; transform: translateX(-50%); width: 99mm; height: 140mm; }\n    #afdruk img.b1 { top: 4mm; } #afdruk img.b2 { top: 153mm; }\n    header, .balk, .voet { display: none; } .kaart { box-shadow: none; }\n  }\n</style>\n</head>\n<body>\n  <div class=\"loginwrap\" id=\"loginscherm\">\n    <div class=\"login\">\n      <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n      <h2>Cleaning Melding · Dashboard</h2>\n      <p id=\"loginuitleg\">Log in met je account van de app (e-mail en wachtwoord)</p>\n      <div class=\"uitn\" id=\"uitn\" hidden></div>\n      <input id=\"naamnieuw\" placeholder=\"Voornaam en naam\" autocomplete=\"name\" hidden>\n      <input id=\"email\" type=\"email\" placeholder=\"E-mailadres\" autocomplete=\"username\">\n      <input id=\"ww\" type=\"password\" placeholder=\"Wachtwoord\" autocomplete=\"current-password\" onkeydown=\"if (event.key === 'Enter') login()\">\n      <div class=\"fout\" id=\"loginfout\"></div>\n      <button type=\"button\" class=\"knop\" id=\"loginknop\" onclick=\"login()\">Inloggen</button>\n      <a href=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\">Privacyverklaring</a>\n      <a id=\"wisselnieuw\" onclick=\"wisselNieuw()\" hidden>Nog geen account? Account aanmaken</a>\n      <a onclick=\"vergeten()\">Wachtwoord vergeten of log je in de app in met Google?</a>\n      <div class=\"yp\"><img src=\"<?= ypLogo ?>\" alt=\"YP Software Solutions\"><span>Een app van YP Software Solutions</span></div>\n    </div>\n  </div>\n\n  <div id=\"dashboard\" hidden>\n  <header>\n    <h1>Cleaning Melding · Dashboard</h1>\n    <div class=\"bij\" id=\"bij\"></div>\n    <div class=\"wie\"><span id=\"wie\"></span><a onclick=\"uitloggen()\">Uitloggen</a></div>\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n  </header>\n  <div class=\"balk\">\n    <div class=\"tabs\" id=\"tabs\">\n      <button type=\"button\" id=\"tab-m\" class=\"aan\" onclick=\"toonTab('m')\">Overzicht</button>\n      <button type=\"button\" id=\"tab-q\" onclick=\"toonTab('q')\">QR-codes</button>\n      <button type=\"button\" id=\"tab-b\" onclick=\"toonTab('b')\" hidden>Bedrijven</button>\n    </div>\n    <div class=\"week\">\n      <button type=\"button\" onclick=\"gaNaar(-7)\" title=\"Vorige week\">◀</button>\n      <b id=\"weektitel\"></b>\n      <button type=\"button\" id=\"volgende\" onclick=\"gaNaar(7)\" title=\"Volgende week\">▶</button>\n    </div>\n    <button type=\"button\" class=\"nu\" id=\"deze\" onclick=\"gaNaar(0, true)\">Deze week</button>\n    <select id=\"sitekeuze\" onchange=\"kiesSite(this.value)\" hidden aria-label=\"Site\"></select>\n    <select id=\"loc\" onchange=\"teken()\"><option value=\"\">Alle locaties</option></select>\n    <input id=\"zoek\" placeholder=\"Zoek op naam of opmerking…\" oninput=\"teken()\">\n  </div>\n  <div class=\"wrap\" id=\"qrwrap\" hidden>\n    <div class=\"kaart\">\n      <h2>QR-codes</h2>\n      <p class=\"uitleg\">Alleen jij als beheerder ziet dit tabblad. Maak hier QR-codes aan, wijzig of verwijder ze, download de sticker of deel de link. Wat je hier doet, staat meteen ook in de app. De QR-codes en stickers zijn zwart om af te drukken, alleen het Sodexo-logo is in kleur.</p>\n      <div class=\"qrbalk\">\n        <button type=\"button\" class=\"hoofd\" onclick=\"nieuweQr()\">+ Nieuwe QR-code</button>\n        <button type=\"button\" id=\"afdrukknop\" onclick=\"afdrukken()\">Alle afdrukken (2 per blad, A6)</button>\n        <button type=\"button\" onclick=\"alles(true)\">Alles aanvinken</button>\n        <button type=\"button\" onclick=\"alles(false)\">Niets aanvinken</button>\n      </div>\n      <div id=\"qrlijst\"></div>\n    </div>\n  </div>\n  <div class=\"wrap\" id=\"bwrap\" hidden></div>\n  <div class=\"wrap\" id=\"overzicht\">\n    <div class=\"kaart\" id=\"meldkaart\">\n      <h2><span class=\"stip\" style=\"background:#E8590C\"></span>Meldingen <span class=\"tel\" id=\"tel-m\"></span></h2>\n      <p class=\"uitleg\">Alles wat via de QR-codes gemeld werd deze week (sanitair, vergaderzalen, bureau's)</p>\n      <div id=\"meld\"></div>\n    </div>\n    <div class=\"kaart\" id=\"regkaart\">\n      <h2><span class=\"stip\" style=\"background:#C62828\"></span>Registraties Sodexo <span class=\"tel\" id=\"tel-r\"></span></h2>\n      <p class=\"uitleg\">Wie heeft wat waar gekuist deze week</p>\n      <div id=\"reg\"></div>\n    </div>\n  </div>\n  <footer class=\"voet\">\n    <img src=\"<?= ypLogo ?>\" alt=\"YP Software Solutions\">\n    <span>Cleaning Melding is ontwikkeld door Yves Polaster en is eigendom van YP Software Solutions.</span>\n    <span><a href=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\">Privacyverklaring</a></span>\n  </footer>\n  </div>\n\n  <div class=\"modal\" id=\"qrvenster\" hidden onclick=\"if (event.target === this) sluitVenster()\">\n    <div class=\"venster\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"vtitel\">\n      <h3 id=\"vtitel\">Nieuwe QR-code</h3>\n      <label for=\"v-site\" id=\"v-sitelabel\">Site</label>\n      <select id=\"v-site\"></select>\n      <label>Afdeling</label>\n      <div class=\"chips\" id=\"v-soort\"></div>\n      <label for=\"v-gebouw\">Gebouw / hal (niet verplicht)</label>\n      <input id=\"v-gebouw\" oninput=\"voorbeeld()\">\n      <label for=\"v-verdieping\">Verdieping</label>\n      <input id=\"v-verdieping\" oninput=\"voorbeeld()\">\n      <label id=\"v-ruimtelabel\">Ruimte</label>\n      <div class=\"chips\" id=\"v-ruimtes\"></div>\n      <input id=\"v-ruimte\" oninput=\"voorbeeld()\" aria-labelledby=\"v-ruimtelabel\">\n      <label for=\"v-nummer\">Nummer of extra info (niet verplicht)</label>\n      <input id=\"v-nummer\" oninput=\"voorbeeld()\">\n      <label for=\"v-eigennaam\">Naam van de QR-code (zo komt het op de sticker)</label>\n      <input id=\"v-eigennaam\" maxlength=\"100\" oninput=\"V.eigenNaam = this.value; voorbeeld()\" placeholder=\"Bv. WC heren bij de kantine\">\n      <div class=\"naamuitleg\"><span id=\"v-naamuitleg\">Wordt automatisch gemaakt. Typ hier om zelf een naam te kiezen.</span>\n        <button type=\"button\" id=\"v-naamauto\" onclick=\"V.eigenNaam = null; voorbeeld()\">Terug naar automatische naam</button></div>\n      <label class=\"koppel\" id=\"v-koppelrij\"><input type=\"checkbox\" id=\"v-koppel\" checked onchange=\"voorbeeld()\"> Maak ook meteen een Registratie-QR (rood) voor deze ruimte</label>\n      <div class=\"voorbeeld\" id=\"v-regvb\" style=\"border-left:4px solid #C62828\"><small>Registratie-QR die mee gemaakt wordt</small><span id=\"v-regnaam\">…</span></div>\n      <div class=\"vfout\" id=\"v-fout\"></div>\n      <div class=\"vknoppen\">\n        <button type=\"button\" onclick=\"sluitVenster()\">Annuleren</button>\n        <button type=\"button\" class=\"hoofd\" id=\"v-opslaan\" onclick=\"qrOpslaan()\">Opslaan</button>\n      </div>\n    </div>\n  </div>\n  <div class=\"modal\" id=\"wegvenster\" hidden onclick=\"if (event.target === this) this.hidden = true\">\n    <div class=\"venster\" role=\"alertdialog\" aria-modal=\"true\" aria-labelledby=\"wtitel\">\n      <h3 id=\"wtitel\">QR-code verwijderen?</h3>\n      <p id=\"wtekst\" style=\"margin:0\"></p>\n      <div class=\"vfout\" id=\"w-fout\"></div>\n      <div class=\"vknoppen\">\n        <button type=\"button\" onclick=\"$('wegvenster').hidden = true\">Annuleren</button>\n        <button type=\"button\" class=\"weg\" id=\"w-ja\" onclick=\"qrVerwijderenJa()\">Verwijderen</button>\n      </div>\n    </div>\n  </div>\n\n  <div class=\"modal\" id=\"uvenster\" hidden onclick=\"if (event.target === this) this.hidden = true\">\n    <div class=\"venster\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"utitel\">\n      <h3 id=\"utitel\">Iemand uitnodigen</h3>\n      <div id=\"u-form\">\n        <label for=\"u-rol\" id=\"u-rollabel\">Rol</label>\n        <select id=\"u-rol\" onchange=\"uSites()\" style=\"width:100%\">\n          <option value=\"Gebruiker\">Gebruiker – ziet alleen zijn eigen site</option>\n          <option value=\"Bedrijfsadmin\">Bedrijfsadmin – ziet de gekozen site(s) en nodigt zelf mensen uit</option>\n        </select>\n        <label for=\"u-site\">Site</label>\n        <select id=\"u-site\" style=\"width:100%\"></select>\n        <label for=\"u-email\">E-mailadres (niet verplicht)</label>\n        <input id=\"u-email\" type=\"email\" placeholder=\"Leeg = iedereen met de link kan hem gebruiken\">\n        <div class=\"vfout\" id=\"u-fout\"></div>\n        <div class=\"vknoppen\">\n          <button type=\"button\" onclick=\"$('uvenster').hidden = true\">Annuleren</button>\n          <button type=\"button\" class=\"hoofd\" id=\"u-maak\" onclick=\"uitnodigingMaken()\">Uitnodiging maken</button>\n        </div>\n      </div>\n      <div id=\"u-klaar\" hidden>\n        <p style=\"margin:0\" id=\"u-tekst\"></p>\n        <div class=\"linkvak\" id=\"u-link\"></div>\n        <div class=\"vknoppen\">\n          <button type=\"button\" onclick=\"kopieerTekst($('u-link').textContent)\">Kopiëren</button>\n          <button type=\"button\" class=\"hoofd\" onclick=\"deelUitnodiging(U.nieuw)\">Delen…</button>\n          <button type=\"button\" onclick=\"$('uvenster').hidden = true\">Klaar</button>\n        </div>\n      </div>\n    </div>\n  </div>\n\n  <div class=\"gekopieerd\" id=\"melding\" hidden></div>\n  <div id=\"afdruk\"></div>\n  <script src=\"https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js\"></script>\n  <script>\n    var KEY = <?!= JSON.stringify(apiKey) ?>;\n    var D = null, idToken = '', verversToken = '', weekVan = '';\n    var UITN = <?!= uitnodigingJson ?>;   // { code, info } als de pagina via een uitnodigingslink geopend werd\n    var nieuwAccount = false;\n    function $(id) { return document.getElementById(id); }\n    function bewaar(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { } }\n    function lees(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }\n\n    var FOUTEN = {\n      INVALID_LOGIN_CREDENTIALS: 'E-mail of wachtwoord klopt niet.', INVALID_PASSWORD: 'E-mail of wachtwoord klopt niet.',\n      EMAIL_NOT_FOUND: 'Geen account met dit e-mailadres.', USER_DISABLED: 'Dit account is uitgeschakeld.',\n      TOO_MANY_ATTEMPTS_TRY_LATER: 'Te veel pogingen. Probeer het later opnieuw.', INVALID_EMAIL: 'Ongeldig e-mailadres.',\n      EMAIL_EXISTS: 'Er bestaat al een account met dit e-mailadres. Log gewoon in.', WEAK_PASSWORD: 'Kies een wachtwoord van minstens 6 tekens.'\n    };\n    function firebase(pad, body, vorm) {\n      return fetch('https://' + pad + 'key=' + KEY, {\n        method: 'POST',\n        headers: { 'Content-Type': vorm ? 'application/x-www-form-urlencoded' : 'application/json' },\n        body: vorm ? body : JSON.stringify(body)\n      }).then(function (r) { return r.json(); }).then(function (j) {\n        if (j.error) { var c = String(j.error.message || '').split(' ')[0]; throw new Error(FOUTEN[c] || 'Inloggen mislukt (' + c + ').'); }\n        return j;\n      });\n    }\n    function login() {\n      var e = $('email').value.trim(), w = $('ww').value;\n      if (!e || !w) { $('loginfout').textContent = 'Vul je e-mail en wachtwoord in.'; return; }\n      if (nieuwAccount) { maakAccount(e, w); return; }\n      $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; $('loginfout').textContent = '';\n      firebase('identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?', { email: e, password: w, returnSecureToken: true })\n        .then(function (j) { idToken = j.idToken; verversToken = j.refreshToken; bewaar('dashRT', verversToken); naLogin(); })\n        .catch(function (err) { toonLogin(err.message); });\n    }\n\n    /* ---------- Uitnodiging: account maken en gebruiken ---------- */\n    function toonUitnodiging() {\n      if (!UITN) return;\n      var i = UITN.info || {};\n      $('uitn').hidden = false;\n      $('uitn').classList.toggle('fout', !i.geldig);\n      $('uitn').innerHTML = i.geldig\n        ? 'Je bent uitgenodigd als <b>' + esc(i.rol === 'Bedrijfsadmin' ? 'beheerder' : 'gebruiker') + '</b> voor <b>' + esc((i.bedrijf + ' ' + (i.site || '')).trim()) + '</b>.<br>Maak een account of log in met je bestaande account.'\n        : esc(i.fout || 'Deze uitnodiging is niet geldig.');\n      if (i.geldig) { $('wisselnieuw').hidden = false; if (i.email) $('email').value = i.email; }\n    }\n    function wisselNieuw() {\n      nieuwAccount = !nieuwAccount;\n      $('naamnieuw').hidden = !nieuwAccount;\n      $('loginknop').textContent = nieuwAccount ? 'Account aanmaken' : 'Inloggen';\n      $('wisselnieuw').textContent = nieuwAccount ? 'Ik heb al een account: inloggen' : 'Nog geen account? Account aanmaken';\n      $('ww').setAttribute('autocomplete', nieuwAccount ? 'new-password' : 'current-password');\n      $('ww').placeholder = nieuwAccount ? 'Kies een wachtwoord (minstens 6 tekens)' : 'Wachtwoord';\n      $('loginfout').textContent = '';\n    }\n    function maakAccount(e, w) {\n      var naam = $('naamnieuw').value.trim();\n      if (!naam) { $('loginfout').textContent = 'Vul je voornaam en naam in.'; return; }\n      $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; $('loginfout').textContent = '';\n      var tk = '';\n      firebase('identitytoolkit.googleapis.com/v1/accounts:signUp?', { email: e, password: w, returnSecureToken: true })\n        .then(function (j) { tk = j.idToken; return firebase('identitytoolkit.googleapis.com/v1/accounts:update?', { idToken: tk, displayName: naam, returnSecureToken: false }); })\n        .then(function () { return firebase('identitytoolkit.googleapis.com/v1/accounts:sendOobCode?', { requestType: 'VERIFY_EMAIL', idToken: tk }); })\n        .then(function () {\n          wisselNieuw(); $('ww').value = '';\n          $('loginknop').disabled = false;\n          $('uitn').classList.remove('fout');\n          $('uitn').innerHTML = '<b>Bijna klaar!</b> Je kreeg een mail op ' + esc(e) + '. Klik op de link in die mail (kijk ook bij spam) en log daarna hier in. Laat deze pagina open of open de uitnodigingslink opnieuw.';\n        })\n        .catch(function (err) { $('loginknop').disabled = false; $('loginknop').textContent = 'Account aanmaken'; $('loginfout').textContent = err.message; });\n    }\n    /** Na het inloggen: eerst de uitnodiging gebruiken (als die er is), dan het dashboard laden. */\n    function naLogin() {\n      if (!UITN || !UITN.info || !UITN.info.geldig || UITN.klaar) { laad(true); return; }\n      google.script.run\n        .withSuccessHandler(function (res) {\n          UITN.klaar = true;\n          if (res && !res.al) setTimeout(function () { toast('Welkom! Je account is actief voor ' + res.waar + '. Je kan nu ook inloggen in de app.'); }, 800);\n          laad(true);\n        })\n        .withFailureHandler(function (e) { toonLogin(String((e && e.message) || e).replace(/^Error:\\s*/, '')); })\n        .dashUitnodigingGebruiken(idToken, UITN.code);\n    }\n    function vergeten() {\n      var e = $('email').value.trim();\n      if (!e) { $('loginfout').textContent = 'Vul eerst je e-mailadres in.'; return; }\n      firebase('identitytoolkit.googleapis.com/v1/accounts:sendOobCode?', { requestType: 'PASSWORD_RESET', email: e })\n        .then(function () { $('loginfout').textContent = ''; alert('Je krijgt een mail om een (nieuw) wachtwoord te kiezen. Kijk ook bij spam.'); })\n        .catch(function (err) { $('loginfout').textContent = err.message; });\n    }\n    function nieuwToken() {\n      return firebase('securetoken.googleapis.com/v1/token?', 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(verversToken), true)\n        .then(function (j) { idToken = j.id_token; verversToken = j.refresh_token; bewaar('dashRT', verversToken); });\n    }\n    function toonLogin(fout) {\n      $('dashboard').hidden = true; $('loginscherm').hidden = false;\n      $('loginknop').disabled = false; $('loginknop').textContent = nieuwAccount ? 'Account aanmaken' : 'Inloggen';\n      $('loginfout').textContent = fout || '';\n    }\n    function uitloggen() { bewaar('dashRT', ''); idToken = verversToken = ''; toonLogin(''); }\n\n    /** Haalt de gegevens op; [bezoek] = net geopend (dan krijgt de beheerder een melding). */\n    function laad(bezoek, opnieuw) {\n      google.script.run\n        .withSuccessHandler(function (data) {\n          D = data;\n          $('loginscherm').hidden = true; $('dashboard').hidden = false;\n          $('wie').textContent = D.ik;\n          toonKop(); teken();\n        })\n        .withFailureHandler(function (e) {\n          var m = String((e && e.message) || e);\n          if (!opnieuw && /verlopen|niet ingelogd/i.test(m) && verversToken) { nieuwToken().then(function () { laad(bezoek, true); }, function () { toonLogin(''); }); return; }\n          if (D && !bezoek) return;   // stil verder proberen bij de volgende ronde\n          toonLogin(m.replace(/^Error:\\s*/, ''));\n        })\n        .dashboardGegevens(idToken, weekVan, !!bezoek, siteKeuze === undefined ? null : siteKeuze);\n    }\n    /* Site kiezen (bv. alleen Aarschot). De server onthoudt de keuze: volgende keer opent het dashboard zo. */\n    var siteKeuze;   // undefined = de onthouden keuze van de server gebruiken\n    function kiesSite(code) { siteKeuze = code; $('loc').value = ''; laad(false); }\n    function esc(s) { return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\n    function twee(n) { return ('0' + n).slice(-2); }\n    function uur(ms) { var d = new Date(ms); return twee(d.getHours()) + ':' + twee(d.getMinutes()); }\n    var DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];\n    var MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];\n    function kort(ms) { var d = new Date(ms); return d.getDate() + ' ' + MAANDEN[d.getMonth()]; }\n    function dagTitel(ms) { var d = new Date(ms); return DAGEN[d.getDay()] + ' ' + d.getDate() + ' ' + MAANDEN[d.getMonth()]; }\n    function weeknr(ms) {\n      var d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);\n      var w1 = new Date(d.getFullYear(), 0, 4);\n      return 1 + Math.round(((d - w1) / 86400000 - 3 + (w1.getDay() + 6) % 7) / 7);\n    }\n    function wanneer(ms) { return ms ? kort(ms) + ' ' + uur(ms) : ''; }\n\n    function toonKop() {\n    var sk = $('sitekeuze'), meer = D.sites && D.sites.length > 1;\n    sk.hidden = !meer;\n    if (meer) {\n      sk.innerHTML = '<option value=\"\">Alle sites</option>' + D.sites.map(function (s) {\n        return '<option value=\"' + esc(s.code) + '\">' + esc(s.naam) + ' (' + esc(s.code) + ')</option>';\n      }).join('');\n      sk.value = D.siteKeuze || '';\n    }\n    $('weektitel').textContent = 'Week ' + weeknr(D.vanaf) + ' · ' + kort(D.vanaf) + ' – ' + kort(D.tot - 86400000) + ' ' + new Date(D.vanaf).getFullYear();\n    $('bij').textContent = 'Bijgewerkt ' + uur(D.gemaakt) + (D.dezeWeek ? ' · vernieuwt elke minuut' : '');\n    $('volgende').disabled = D.dezeWeek;\n    $('deze').hidden = D.dezeWeek;\n    var gekozen = $('loc').value;\n    $('loc').innerHTML = '<option value=\"\">Alle locaties</option>';\n    ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].forEach(function (soort) {\n      var lijst = D.alleLocaties.filter(function (l) { return l.soort === soort; });\n      if (!lijst.length) return;\n      var g = document.createElement('optgroup');\n      g.label = { Sanitair: 'Sanitaire blokken', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Vergaderzalen', Bureau: \"Bureau's\" }[soort];\n      lijst.forEach(function (l) { var o = document.createElement('option'); o.value = l.id; o.textContent = l.naam; g.appendChild(o); });\n      $('loc').appendChild(g);\n    });\n    $('loc').value = gekozen;\n    }\n    function naamVan(id) { var l = D.alleLocaties.filter(function (x) { return x.id === id; })[0]; return l ? l.naam : ''; }\n\n    function gaNaar(dagen, nu) {\n      if (nu) { weekVan = ''; } else {\n        var d = new Date(D.vanaf + dagen * 86400000 + 12 * 3600000);\n        weekVan = d.getFullYear() + '-' + twee(d.getMonth() + 1) + '-' + twee(d.getDate());\n      }\n      $('bij').textContent = 'Laden…';\n      laad(false);\n    }\n\n    function filter(lijst) {\n      var loc = $('loc').value, z = $('zoek').value.trim().toLowerCase(), ln = naamVan(loc);\n      return lijst.filter(function (x) {\n        if (loc && x.locatieId !== loc && x.locatie !== ln) return false;\n        if (!z) return true;\n        return [x.naam, x.opmerking, x.locatie, x.probleem, x.opgelostDoor].join(' ').toLowerCase().indexOf(z) >= 0;\n      });\n    }\n\n    /** Rijen per dag gegroepeerd, met een tussenkop per dag. */\n    function perDag(lijst, kolommen, rij) {\n      var html = '', vorige = '';\n      lijst.forEach(function (x) {\n        var dag = new Date(x.tijd).toDateString();\n        if (dag !== vorige) { html += '<tr class=\"dag\"><td colspan=\"' + kolommen + '\">' + dagTitel(x.tijd) + '</td></tr>'; vorige = dag; }\n        html += rij(x);\n      });\n      return html;\n    }\n\n    var tab = 'm';\n    var regAan = true;   // aan/uit gebeurt in de app\n    function toonTab(t) {\n      tab = t;\n      ['m', 'q', 'b'].forEach(function (x) { $('tab-' + x).classList.toggle('aan', x === t); });\n      $('overzicht').hidden = t !== 'm'; $('qrwrap').hidden = t !== 'q'; $('bwrap').hidden = t !== 'b';\n      var w = document.querySelector('.week'); w.hidden = t !== 'm'; $('deze').hidden = t !== 'm' || D.dezeWeek;\n      $('loc').hidden = t === 'b'; $('zoek').hidden = t === 'b';\n      if (t === 'q') tekenQr();\n      if (t === 'b') tekenBeheer();\n    }\n    var KLEUR = { Sanitair: '#1B8A4B', Registratie: '#C62828', Vergaderzaal: '#1E5BB8', Bureau: '#17202A' };\n    function kleurVan(l) { return l.kleur || (D && D.kleuren && D.kleuren[l.soort]) || KLEUR[l.soort]; }\n    function afdKleur(soort) { return (D && D.kleuren && D.kleuren[soort]) || KLEUR[soort]; }\n    var SOORT = {\n      Sanitair: { ruimtes: ['WC dames', 'WC heren', 'Douche'], ruimteLabel: 'Ruimte', plaatsen: ['Wasbak', 'Toilet', 'Ingang'], tekst: 'Bij een probleem of een compliment' },\n      Registratie: { ruimtes: ['WC dames', 'WC heren', 'Douche'], ruimteLabel: 'Ruimte', plaatsen: ['Ingang', 'Deur'], tekst: 'Kuisploeg: scan na het kuisen en vink aan wat je gedaan hebt' },\n      Vergaderzaal: { ruimtes: [], ruimteLabel: 'Naam van de vergaderzaal (bv. Zaal Brussel)', plaatsen: ['Deur', 'Tafel'], tekst: 'Vergaderzaal niet in orde? Laat het ons weten' },\n      Bureau: { ruimtes: [], ruimteLabel: 'Welk bureau? (bv. Bureau HR)', plaatsen: ['Deur', 'Bureau'], tekst: 'Bureau niet in orde? Laat het ons weten' }\n    };\n    var SOORTNAAM = { Sanitair: 'Sanitaire blokken', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Vergaderzalen', Bureau: \"Bureau's\" };\n    var TITEL = { Sanitair: 'Scan mij', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Scan mij', Bureau: 'Scan mij' };\n    function qrMatrix(tekst) { var q = qrcode(0, 'M'); q.addData(tekst); q.make(); return q; }\n    function tekenQrOp(canvas, q, kleur, schaal, x0, y0) {\n      var n = q.getModuleCount(), c = canvas.getContext('2d');\n      c.fillStyle = '#fff'; c.fillRect(x0, y0, (n + 2) * schaal, (n + 2) * schaal);\n      c.fillStyle = kleur;\n      for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect(x0 + (k + 1) * schaal, y0 + (r + 1) * schaal, schaal, schaal);\n    }\n    function tekenQr() {\n      if (typeof qrcode === 'undefined') { $('qrlijst').innerHTML = '<p class=\"leeg\">QR-codes laden…</p>'; setTimeout(tekenQr, 500); return; }\n      var z = $('zoek').value.trim().toLowerCase();\n      var html = '';\n      ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].forEach(function (soort) {\n        var lijst = D.qrs.filter(function (l) { return l.soort === soort && (!z || l.naam.toLowerCase().indexOf(z) >= 0); });\n        if (!lijst.length) return;\n        html += '<h3 class=\"groep\"><span class=\"stip\" style=\"background:' + afdKleur(soort) + '\"></span>' + SOORTNAAM[soort] + ' (' + lijst.length + ')</h3><div class=\"qrgrid\">';\n        lijst.forEach(function (l) {\n          html += '<div class=\"qr\" style=\"--k:' + kleurVan(l) + '\"><div class=\"kop\"><input type=\"checkbox\" aria-label=\"Aanvinken\" data-v=\"' + esc(l.id) + '\"' + (gekozen[l.id] ? ' checked' : '') + ' onchange=\"vink(this)\">' + TITEL[soort] + '</div><canvas data-id=\"' + esc(l.id) + '\" width=\"160\" height=\"160\"></canvas>' +\n            '<div class=\"nm\">' + esc(l.naam) + '</div><div class=\"knoppen\">' +\n            '<button type=\"button\" class=\"hoofd\" onclick=\"downloadQr(\\'' + esc(l.id) + '\\')\">Download</button>' +\n            '<button type=\"button\" onclick=\"kopieer(\\'' + esc(l.id) + '\\')\">Link kopiëren</button>' +\n            '<button type=\"button\" onclick=\"deel(\\'' + esc(l.id) + '\\')\">Delen</button>' +\n            '<a href=\"' + esc(l.link) + '\" target=\"_blank\" rel=\"noopener\">Scanpagina</a>' +\n            '<button type=\"button\" onclick=\"wijzigQr(\\'' + esc(l.id) + '\\')\">Wijzigen</button>' +\n            '<button type=\"button\" class=\"rood\" onclick=\"qrVerwijderen(\\'' + esc(l.id) + '\\')\">Verwijderen</button></div></div>';\n        });\n        html += '</div>';\n      });\n      $('qrlijst').innerHTML = html || '<p class=\"leeg\">Nog geen QR-codes. Klik op \"+ Nieuwe QR-code\".</p>';\n      var doeken = document.querySelectorAll('#qrlijst canvas');\n      for (var i = 0; i < doeken.length; i++) {\n        var l = qrVan(doeken[i].getAttribute('data-id')), q = qrMatrix(l.link), n = q.getModuleCount();\n        var schaal = Math.max(1, Math.floor(160 / (n + 2)));\n        doeken[i].width = doeken[i].height = (n + 2) * schaal;\n        tekenQrOp(doeken[i], q, '#000', schaal, 0, 0);   // QR altijd zwart\n      }\n    }\n    var gekozen = {};\n    function vink(el) { gekozen[el.getAttribute('data-v')] = el.checked; telKeuze(); }\n    function alles(aan) { gekozen = {}; if (aan) D.qrs.forEach(function (l) { gekozen[l.id] = true; }); tekenQr(); telKeuze(); }\n    function telKeuze() {\n      var n = D.qrs.filter(function (l) { return gekozen[l.id]; }).length;\n      $('afdrukknop').textContent = n ? n + ' aangevinkt afdrukken (2 per blad, A6)' : 'Alle afdrukken (2 per blad, A6)';\n    }\n    /** Afdrukken (of 'Opslaan als PDF' in het afdrukvenster): 2 stickers per A4, met snijlijn. */\n    function afdrukken() {\n      var lijst = D.qrs.filter(function (l) { return gekozen[l.id]; });\n      if (!lijst.length) lijst = D.qrs.slice();\n      if (!lijst.length) return;\n      var html = '';\n      for (var i = 0; i < lijst.length; i += 2) {\n        html += '<div class=\"blad\"><div class=\"lijn\"></div><img class=\"b1\" src=\"' + stickerBeeld(lijst[i]) + '\">' +\n          (lijst[i + 1] ? '<img class=\"b2\" src=\"' + stickerBeeld(lijst[i + 1]) + '\">' : '') + '</div>';\n      }\n      $('afdruk').innerHTML = html;\n      document.body.classList.add('drukken');\n      setTimeout(function () { window.print(); document.body.classList.remove('drukken'); }, 300);\n    }\n    function qrVan(id) { return D.qrs.filter(function (x) { return x.id === id; })[0]; }\n    function toast(t) { var m = $('melding'); m.textContent = t; m.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { m.hidden = true; }, 2500); }\n    /** Sticker als afbeelding: gekleurde kop, QR, naam (zoals de PDF in de app). */\n    function downloadQr(id) {\n      var l = qrVan(id);\n      var a = document.createElement('a');\n      a.href = stickerBeeld(l); a.download = 'QR ' + l.naam.replace(/[^\\w\\- ]+/g, ' ').trim() + '.png';\n      document.body.appendChild(a); a.click(); a.remove();\n      toast('QR-code gedownload');\n    }\n    /** Sticker zoals in de app: zwart (om af te drukken), alleen het Sodexo-logo in kleur. */\n    function stickerBeeld(l) {\n      var q = qrMatrix(l.link), n = q.getModuleCount();\n      var c = document.createElement('canvas'); c.width = 800; c.height = 1131;\n      var g = c.getContext('2d');\n      g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 1131);\n      function rond(x, y, b, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + b, y, x + b, y + h, r); g.arcTo(x + b, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + b, y, r); g.closePath(); }\n      g.save(); rond(10, 10, 780, 1111, 48); g.clip();\n      g.fillStyle = '#000'; g.fillRect(0, 0, 800, 140); g.restore();\n      g.lineWidth = 12; g.strokeStyle = '#000'; rond(10, 10, 780, 1111, 48); g.stroke();\n      g.fillStyle = '#fff'; g.font = 'bold 60px Arial'; g.textAlign = 'center'; g.fillText(TITEL[l.soort], 400, 98);\n      var schaal = Math.floor(580 / (n + 2)), maat = (n + 2) * schaal;\n      tekenQrOp(c, q, '#000', schaal, (800 - maat) / 2, 175);\n      var y = 175 + maat + 70;\n      g.fillStyle = '#000'; g.font = 'bold 38px Arial';\n      var nm = l.naam; while (g.measureText(nm).width > 720 && nm.length > 4) nm = nm.slice(0, -2);\n      g.fillText(nm === l.naam ? nm : nm + '…', 400, y);\n      g.font = '28px Arial'; g.fillText(SOORT[l.soort].tekst, 400, y + 50);\n      if (l.soort !== 'Registratie') { g.font = '22px Arial'; g.fillText('Geen app nodig – richt gewoon je camera op de code', 400, 1131 - 150); }\n      if (logoBeeld.complete && logoBeeld.naturalWidth) {\n        var lh = 64, lw = lh * logoBeeld.naturalWidth / logoBeeld.naturalHeight;\n        g.drawImage(logoBeeld, 400 - lw / 2, 1131 - 110, lw, lh);   // Sodexo in kleur\n      }\n      return c.toDataURL('image/png');\n    }\n    var logoBeeld = new Image(); logoBeeld.crossOrigin = 'anonymous'; logoBeeld.src = <?!= JSON.stringify(sodexoLogo) ?>;\n    function kopieer(id) {\n      var link = qrVan(id).link;\n      var klaar = function () { toast('Link gekopieerd'); };\n      var reserve = function () {\n        var t = document.createElement('textarea'); t.value = link; document.body.appendChild(t); t.select();\n        try { document.execCommand('copy'); klaar(); } catch (e) { prompt('Kopieer deze link:', link); }\n        t.remove();\n      };\n      if (navigator.clipboard) navigator.clipboard.writeText(link).then(klaar, reserve); else reserve();\n    }\n    function deel(id) {\n      var l = qrVan(id);\n      if (navigator.share) { navigator.share({ title: 'QR ' + l.naam, text: 'Melding doen voor ' + l.naam, url: l.link }).catch(function () { }); return; }\n      location.href = 'mailto:?subject=' + encodeURIComponent('QR-code ' + l.naam) + '&body=' + encodeURIComponent('Scan of open deze link om een melding te doen voor ' + l.naam + ':\\n' + l.link);\n    }\n\n    /* ---------- QR-codes aanmaken, wijzigen, verwijderen (alleen beheerder) ---------- */\n    var V = null;   // het formulier dat open staat\n    function nieuweQr() { openVenster({ soort: 'Sanitair', gebouw: '', verdieping: 'Gelijkvloers', ruimte: 'WC dames', nummer: '' }); }\n    function wijzigQr(id) { openVenster(JSON.parse(JSON.stringify(qrVan(id)))); }\n    function openVenster(l) {\n      V = l;\n      $('vtitel').textContent = l.id ? 'QR-code wijzigen' : 'Nieuwe QR-code';\n      ['gebouw', 'verdieping', 'ruimte', 'nummer'].forEach(function (k) { $('v-' + k).value = l[k] || ''; });\n      $('v-fout').textContent = ''; $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan';\n      $('v-koppel').checked = true;\n      var meerSites = !l.id && D.sites && D.sites.length > 1;\n      $('v-site').hidden = $('v-sitelabel').hidden = !meerSites;\n      if (meerSites) {\n        var vorige = $('v-site').value;\n        $('v-site').innerHTML = D.sites.map(function (s) { return '<option value=\"' + esc(s.code) + '\">' + esc(s.naam) + ' (' + esc(s.code) + ')</option>'; }).join('');\n        if (vorige) $('v-site').value = vorige;\n        else if (D.siteKeuze) $('v-site').value = D.siteKeuze;   // nieuwe QR standaard op de gekozen site\n      }\n      // Bestaande QR met een afwijkende naam houdt die als eigen naam\n      var oudAuto = [l.ruimte, l.gebouw, l.verdieping, [l.plaats, l.nummer].filter(Boolean).join(' ')].filter(Boolean).join(' · ');\n      V.eigenNaam = (l.id && l.naam && l.naam !== maakNaam() && l.naam !== oudAuto) ? l.naam : null;\n      $('v-eigennaam').value = V.eigenNaam || '';\n      tekenVenster();\n      $('qrvenster').hidden = false;\n    }\n    function sluitVenster() { $('qrvenster').hidden = true; V = null; }\n    function chips(doel, lijst, gekozen, kleur, klik) {\n      $(doel).innerHTML = lijst.map(function (x, i) {\n        return '<button type=\"button\" style=\"--k:' + kleur + '\" class=\"' + (x.waarde === gekozen ? 'aan' : '') + '\" data-i=\"' + i + '\">' + esc(x.label) + '</button>';\n      }).join('');\n      Array.prototype.forEach.call($(doel).children, function (b) { b.onclick = function () { klik(lijst[+b.getAttribute('data-i')].waarde); }; });\n    }\n    function tekenVenster() {\n      var s = SOORT[V.soort], k = afdKleur(V.soort);\n      // Afdeling kan alleen gekozen worden bij een nieuwe QR (de sticker hangt al)\n      chips('v-soort', ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].filter(function (x) { return !V.id || x === V.soort; })\n        .map(function (x) { return { waarde: x, label: SOORTNAAM[x] }; }), V.soort, k, function (x) {\n        V.soort = x; var n = SOORT[x];\n        $('v-ruimte').value = n.ruimtes[0] || '';\n        tekenVenster();\n      });\n      $('v-ruimtelabel').textContent = s.ruimtes.length ? 'Ruimte' : s.ruimteLabel;\n      var r = $('v-ruimte').value;\n      var rAnders = s.ruimtes.indexOf(r) < 0;\n      chips('v-ruimtes', s.ruimtes.map(function (x) { return { waarde: x, label: x }; }).concat(s.ruimtes.length ? [{ waarde: '\\u0000', label: 'Andere' }] : []),\n        rAnders ? '\\u0000' : r, k, function (x) { $('v-ruimte').value = x === '\\u0000' ? '' : x; tekenVenster(); if (x === '\\u0000') $('v-ruimte').focus(); });\n      $('v-ruimte').hidden = s.ruimtes.length > 0 && !rAnders;\n      $('v-ruimte').placeholder = s.ruimteLabel;\n      voorbeeld();\n    }\n    function maakNaam() {\n      var w = function (k) { return $('v-' + k).value.trim(); };\n      return [w('ruimte'), w('gebouw'), w('verdieping'), w('nummer')].filter(Boolean).join(' · ');\n    }\n    /** Bestaat er al een Registratie-QR voor dezelfde ruimte (gebouw + verdieping + ruimte)? */\n    function regBestaat() {\n      var z = function (x) { return String(x || '').trim().toLowerCase(); };\n      return D.qrs.some(function (l) { return l.soort === 'Registratie' && z(l.gebouw) === z($('v-gebouw').value) && z(l.verdieping) === z($('v-verdieping').value) && z(l.ruimte) === z($('v-ruimte').value); });\n    }\n    function regNaam() { return [$('v-ruimte').value.trim(), $('v-gebouw').value.trim(), $('v-verdieping').value.trim()].filter(Boolean).join(' · '); }\n    function voorbeeld() {\n      var eigen = V && V.eigenNaam != null && V.eigenNaam !== '';\n      if (!eigen && document.activeElement !== $('v-eigennaam')) $('v-eigennaam').value = maakNaam();\n      if (!eigen && document.activeElement === $('v-eigennaam') && V) V.eigenNaam = null;\n      $('v-naamuitleg').textContent = eigen ? 'Eigen naam' : 'Wordt automatisch gemaakt. Typ hier om zelf een naam te kiezen.';\n      $('v-naamauto').hidden = !eigen;\n      var kan = V && !V.id && V.soort === 'Sanitair';\n      $('v-koppelrij').hidden = !kan;\n      var bestaat = kan && regBestaat();\n      $('v-regvb').hidden = !kan || !$('v-koppel').checked;\n      $('v-regnaam').textContent = bestaat ? 'Er is al een Registratie-QR voor ' + ($('v-ruimte').value.trim() || 'deze ruimte') + ' – er komt geen tweede bij' : regNaam();\n    }\n    function qrOpslaan() {\n      var p = { id: V.id || '', soort: V.soort, naam: (V.eigenNaam || '').trim() || maakNaam(), keuzes: JSON.stringify(V.keuzes || []), kleur: V.kleur || '', ookRegistratie: $('v-koppel').checked ? '1' : '0' };\n      ['gebouw', 'verdieping', 'ruimte', 'nummer'].forEach(function (k) { p[k] = $('v-' + k).value.trim(); });\n      p.plaats = '';   // plaats (wasbak, deur, ...) wordt niet meer gevraagd\n      if (!V.id && !$('v-site').hidden) p.site = $('v-site').value;\n      if (!p.ruimte) { $('v-fout').textContent = 'Vul de ruimte in.'; return; }\n      $('v-opslaan').disabled = true; $('v-opslaan').textContent = 'Opslaan…'; $('v-fout').textContent = '';\n      metToken(function (fout) {\n        if (fout) { $('v-fout').textContent = fout; $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan'; return; }\n        google.script.run\n          .withSuccessHandler(function (res) {\n            D.qrs = res.qrs; sluitVenster(); tekenQr();\n            toast(p.id ? 'QR-code gewijzigd' : (res.registratie && res.registratie.naam ? 'QR-code aangemaakt + Registratie-QR erbij' : 'QR-code aangemaakt'));\n          })\n          .withFailureHandler(function (e) { $('v-fout').textContent = String((e && e.message) || e).replace(/^Error:\\s*/, ''); $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan'; })\n          .dashQrOpslaan(idToken, p);\n      });\n    }\n    var wegId = '';\n    function qrVerwijderen(id) {\n      wegId = id;\n      $('wtekst').textContent = '\"' + qrVan(id).naam + '\" wordt verwijderd. De sticker die er hangt werkt daarna niet meer. Oude meldingen blijven bewaard.';\n      $('w-fout').textContent = ''; $('w-ja').disabled = false;\n      $('wegvenster').hidden = false;\n    }\n    function qrVerwijderenJa() {\n      $('w-ja').disabled = true;\n      metToken(function (fout) {\n        if (fout) { $('w-fout').textContent = fout; $('w-ja').disabled = false; return; }\n        google.script.run\n          .withSuccessHandler(function (lijst) { D.qrs = lijst; delete gekozen[wegId]; $('wegvenster').hidden = true; tekenQr(); telKeuze(); toast('QR-code verwijderd'); })\n          .withFailureHandler(function (e) { $('w-fout').textContent = String((e && e.message) || e).replace(/^Error:\\s*/, ''); $('w-ja').disabled = false; })\n          .dashQrVerwijderen(idToken, wegId);\n      });\n    }\n    /** Vers inlogbewijs halen (het verloopt na een uur) en dan verder. */\n    function metToken(verder) {\n      if (!verversToken) { verder(''); return; }\n      nieuwToken().then(function () { verder(''); }, function () { verder('Je login is verlopen. Log opnieuw in.'); });\n    }\n\n    function teken() {\n      $('tabs').hidden = !D.qrs && !D.beheer;\n      $('tab-q').hidden = !D.qrs; $('tab-b').hidden = !D.beheer;\n      if ((tab === 'q' && !D.qrs) || (tab === 'b' && !D.beheer)) toonTab('m');\n      if (tab === 'b') { if (!bezigInBeheer()) tekenBeheer(); return; }\n      $('regkaart').hidden = !D.registraties || !regAan;\n      if (tab === 'q') { tekenQr(); return; }\n      var m = filter(D.meldingen), r = filter(D.registraties || []);\n      var open = m.filter(function (x) { return x.status === 'Open'; }).length;\n      $('tel-m').textContent = '(' + m.length + (open ? ', waarvan ' + open + ' open' : '') + ')';\n      $('tel-r').textContent = '(' + r.length + ')';\n\n      $('meld').innerHTML = m.length ? '<table><tr><th>Uur</th><th>Soort</th><th>Locatie</th><th>Opmerking</th><th>Gemeld door</th><th>Tel</th><th>Status</th><th>Opgelost door</th></tr>' +\n        perDag(m, 8, function (x) {\n          var soort = x.soort === 'Blij' ? '<span class=\"pil blij\">😊 Tevreden</span>' : esc(x.probleem);\n          var st = x.soort === 'Blij' ? '' : (x.status === 'Open' ? '<span class=\"pil open\">Open</span>' : '<span class=\"pil ok\">Opgelost</span>');\n          return '<tr><td>' + uur(x.tijd) + '</td><td>' + soort + '</td><td class=\"lang\">' + esc(x.locatie) +\n            '</td><td class=\"lang\">' + esc(x.opmerking) + '</td><td>' + esc(x.naam) + (x.internNr ? ' (' + esc(x.internNr) + ')' : '') +\n            '</td><td>' + esc(x.telefoon) + '</td><td>' + st + '</td><td>' +\n            (x.opgelostDoor ? esc(x.opgelostDoor) + ' · ' + wanneer(x.opgelostOp) : '') + '</td></tr>';\n        }) + '</table>' : '<p class=\"leeg\">Geen meldingen deze week.</p>';\n\n      $('reg').innerHTML = r.length ? '<table><tr><th>Uur</th><th>Naam</th><th>Locatie</th>' +\n        D.taken.map(function (t) { return '<th class=\"v\">' + esc(t.kort) + '</th>'; }).join('') + '</tr>' +\n        perDag(r, 3 + D.taken.length, function (x) {\n          return '<tr><td>' + uur(x.tijd) + '</td><td>' + esc(x.naam) + '</td><td class=\"lang\">' + esc(x.locatie) + '</td>' +\n            D.taken.map(function (t) { return '<td class=\"v\">' + (x.taken.indexOf(t.k) >= 0 ? '✓' : '') + '</td>'; }).join('') + '</tr>';\n        }) + '</table>' : '<p class=\"leeg\">Nog geen registraties deze week. Ze verschijnen zodra de kuisploeg een rode Registratie-QR scant.</p>';\n    }\n\n    /* ---------- Tabblad Bedrijven: bedrijven, sites, uitnodigingen en gebruikers ---------- */\n    var U = { bedrijfId: '', nieuw: null };\n    function foutTekst(e) { return String((e && e.message) || e).replace(/^Error:\\s*/, ''); }\n    /** Roept een functie in Code.gs aan met een vers inlogbewijs. */\n    function bserver(fn, args, ok, fout) {\n      metToken(function (f) {\n        if (f) { fout(f); return; }\n        var r = google.script.run.withSuccessHandler(ok).withFailureHandler(function (e) { fout(foutTekst(e)); });\n        r[fn].apply(r, [idToken].concat(args));\n      });\n    }\n    function bezigInBeheer() { var a = document.activeElement; return a && $('bwrap').contains(a) && /INPUT|SELECT/.test(a.tagName); }\n    function nieuwBeheer(b) { D.beheer = b; tekenBeheer(); }\n    function bedrijfVan(id) { return D.beheer.bedrijven.filter(function (b) { return b.id === id; })[0]; }\n    function datum(ms) { var d = new Date(ms); return d.getDate() + ' ' + MAANDEN[d.getMonth()]; }\n\n    function siteOpties(sites, gekozen, leegTekst) {\n      return (leegTekst ? '<option value=\"\">' + esc(leegTekst) + '</option>' : '') + sites.map(function (s) {\n        return '<option value=\"' + esc(s.code) + '\"' + (s.code === gekozen ? ' selected' : '') + '>' + esc(s.naam) + ' (' + esc(s.code) + ')</option>';\n      }).join('');\n    }\n    /** Vinkjes per site: alleen de superadmin ziet alles, iedereen anders alleen de sites die hier aangevinkt zijn. */\n    function siteVinkjes(u, sites, superadmin) {\n      var mijn = D.beheer.mijnSites;   // null = superadmin\n      var kan = function (c) { return !mijn || mijn.indexOf(c) >= 0; };\n      var mag = superadmin || u.rol !== 'Bedrijfsadmin';\n      var lijst = sites.filter(function (s) { return kan(s.code) || (u.sites || []).indexOf(s.code) >= 0; });\n      if (!lijst.length) return '<small style=\"color:#56606B\">geen</small>';\n      return lijst.map(function (s) {\n        var aan = (u.sites || []).indexOf(s.code) >= 0;\n        return '<label style=\"display:flex;gap:6px;align-items:center;font-size:13px\"><input type=\"checkbox\" style=\"width:18px;height:18px;min-width:0\" data-email=\"' + esc(u.email) +\n          '\" data-veld=\"site\" value=\"' + esc(s.code) + '\"' + (aan ? ' checked' : '') + (mag && kan(s.code) ? '' : ' disabled') +\n          ' onchange=\"gebruikerZetten(this)\">' + esc(s.naam) + ' (' + esc(s.code) + ')</label>';\n      }).join('') + (u.sites && u.sites.length ? '' : '<small style=\"color:#B42318\">Nog geen site: ziet niets</small>');\n    }\n    function gebruikerRij(u, sites, superadmin, leegTekst) {\n      return '<tr><td>' + esc(u.naam) + '<br><small style=\"color:#56606B\">' + esc(u.email) + '</small></td>' +\n        '<td>' + (u.status === 'Actief' ? '<span class=\"pil ok\">Actief</span>' : '<span class=\"pil open\">' + esc(u.status) + '</span>') + '</td>' +\n        '<td>' + (leegTekst === null ? siteVinkjes(u, sites, superadmin)\n          : '<select data-email=\"' + esc(u.email) + '\" data-veld=\"site\" onchange=\"gebruikerZetten(this)\">' + siteOpties(sites, u.site, leegTekst) + '</select>') + '</td>' +\n        '<td>' + (superadmin\n          ? '<select data-email=\"' + esc(u.email) + '\" data-veld=\"rol\" onchange=\"gebruikerZetten(this)\">' +\n            ['Gebruiker', 'Bedrijfsadmin'].map(function (r) { return '<option' + ((u.rol === r || (r === 'Gebruiker' && u.rol !== 'Bedrijfsadmin')) ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select>'\n          : esc(u.rol === 'Bedrijfsadmin' ? 'Bedrijfsadmin' : 'Gebruiker')) + '</td></tr>';\n    }\n\n    function tekenBeheer() {\n      var B = D.beheer;\n      if (!B) { $('bwrap').innerHTML = ''; return; }\n      var html = '';\n      if (B.superadmin) {\n        html += '<div class=\"kaart\"><h2>Bedrijven</h2><p class=\"uitleg\">Voeg een bedrijf toe, geef het één of meer sites (de sitecode is bv. het uitbatingsnummer) en nodig dan iemand uit. ' +\n          'Je deelt de uitnodigingslink zelf via WhatsApp, mail of sms. Elke site ziet alleen zijn eigen meldingen, registraties en QR-codes.</p>' +\n          '<div class=\"rij\"><input id=\"b-nieuw\" placeholder=\"Naam nieuw bedrijf (bv. Bekaert)\" style=\"width:260px\" onkeydown=\"if (event.key === \\'Enter\\') bedrijfToevoegen()\">' +\n          '<button type=\"button\" class=\"hoofd\" onclick=\"bedrijfToevoegen()\">+ Bedrijf toevoegen</button></div>' +\n          (B.bedrijven.length ? '' : '<p class=\"leeg\">Nog geen bedrijven. Tip: voer één keer <b>startBedrijvenInstellen</b> uit in Apps Script, dan staan Duracell Heist (1460) en Aarschot (0438) er meteen in.</p>') +\n          '</div>';\n      }\n      B.bedrijven.forEach(function (b) {\n        html += '<div class=\"kaart bkaart\"><h2>' + esc(b.naam) +\n          (B.superadmin ? ' <button type=\"button\" class=\"klein\" onclick=\"bedrijfHernoemen(\\'' + esc(b.id) + '\\')\">Naam wijzigen</button>' : '') + '</h2>';\n        html += '<div class=\"sub\">Sites</div>';\n        html += b.sites.length ? '<table><tr><th>Code</th><th>Naam</th><th>Link kuisploeg-overzicht</th></tr>' + b.sites.map(function (s) {\n          return '<tr><td><span class=\"code\">' + esc(s.code) + '</span></td><td>' + esc(s.naam) + '</td><td>' +\n            '<button type=\"button\" class=\"bknop mini\" onclick=\"kopieerTekst(\\'' + esc(s.overzicht) + '\\')\">Link kopiëren</button></td></tr>';\n        }).join('') + '</table>' : '<p class=\"leeg\">Nog geen sites.</p>';\n        if (B.superadmin) {\n          html += '<div class=\"rij\"><input id=\"s-code-' + esc(b.id) + '\" placeholder=\"Sitecode (bv. 0438)\" style=\"width:150px\">' +\n            '<input id=\"s-naam-' + esc(b.id) + '\" placeholder=\"Naam (bv. Aarschot)\">' +\n            '<button type=\"button\" onclick=\"siteToevoegen(\\'' + esc(b.id) + '\\')\">+ Site</button></div>';\n        }\n        html += '<div class=\"rij\"><button type=\"button\" class=\"bknop hoofd\" onclick=\"openUitnodigen(\\'' + esc(b.id) + '\\')\"' + (b.sites.length ? '' : ' disabled title=\"Voeg eerst een site toe\"') + '>✉ Iemand uitnodigen</button></div>';\n\n        var open = B.uitnodigingen.filter(function (u) { return u.bedrijfId === b.id; });\n        if (open.length) {\n          html += '<div class=\"sub\">Open uitnodigingen</div><table><tr><th>Voor</th><th>Rol</th><th>E-mail</th><th>Geldig tot</th><th></th></tr>' + open.map(function (u) {\n            return '<tr><td>' + esc(u.site ? u.siteNaam : b.naam + ' (alle sites)') + '</td><td>' + esc(u.rol) + '</td><td>' + esc(u.email || 'iedereen met de link') + '</td><td>' + datum(u.verloopt) + '</td><td>' +\n              '<button type=\"button\" class=\"bknop mini\" onclick=\"deelCode(\\'' + esc(u.code) + '\\')\">Delen</button> ' +\n              '<button type=\"button\" class=\"bknop mini\" onclick=\"kopieerTekst(\\'' + esc(u.link) + '\\')\">Kopiëren</button> ' +\n              '<button type=\"button\" class=\"bknop mini rood\" onclick=\"intrekken(\\'' + esc(u.code) + '\\')\">Intrekken</button></td></tr>';\n          }).join('') + '</table>';\n        }\n        var mensen = B.gebruikers.filter(function (u) { return u.bedrijf === b.id; });\n        html += '<div class=\"sub\">Gebruikers (' + mensen.length + ')</div>';\n        html += mensen.length ? '<table><tr><th>Naam</th><th>Status</th><th>Sites (alleen wat aangevinkt is)</th><th>Rol</th></tr>' +\n          mensen.map(function (u) { return gebruikerRij(u, b.sites, B.superadmin, null); }).join('') + '</table>'\n          : '<p class=\"leeg\">Nog niemand. Nodig iemand uit met de knop hierboven.</p>';\n        html += '</div>';\n      });\n      if (B.superadmin) {\n        var zonder = B.gebruikers.filter(function (u) { return !u.bedrijf; });\n        var alleSites = [];\n        B.bedrijven.forEach(function (b) { b.sites.forEach(function (s) { alleSites.push({ code: s.code, naam: b.naam + ' ' + s.naam }); }); });\n        html += '<div class=\"kaart\"><h2>Gebruikers zonder bedrijf <span class=\"tel\">(' + zonder.length + ')</span></h2>' +\n          '<p class=\"uitleg\">Deze mensen zien alleen ' + esc(B.standaardSite) + ' (de standaardsite). Kies een site om ze bij een bedrijf te zetten; daarna vink je hun sites aan.</p>' +\n          (zonder.length ? '<table><tr><th>Naam</th><th>Status</th><th>Site</th><th>Rol</th></tr>' +\n            zonder.map(function (u) { return gebruikerRij(u, alleSites, true, '— Geen bedrijf (alleen ' + B.standaardSite + ')'); }).join('') + '</table>' : '<p class=\"leeg\">Iedereen heeft een bedrijf.</p>') +\n          '</div>';\n      }\n      $('bwrap').innerHTML = html;\n    }\n\n    function bedrijfToevoegen() {\n      var naam = $('b-nieuw').value.trim();\n      if (!naam) { toast('Vul de naam van het bedrijf in'); return; }\n      bserver('dashBedrijfOpslaan', [{ naam: naam }], function (b) { nieuwBeheer(b); toast('Bedrijf ' + naam + ' toegevoegd'); }, toast);\n    }\n    function bedrijfHernoemen(id) {\n      var naam = prompt('Nieuwe naam voor ' + bedrijfVan(id).naam + ':', bedrijfVan(id).naam);\n      if (!naam || !naam.trim()) return;\n      bserver('dashBedrijfOpslaan', [{ id: id, naam: naam.trim() }], function (b) { nieuwBeheer(b); toast('Naam gewijzigd'); }, toast);\n    }\n    function siteToevoegen(bid) {\n      var code = $('s-code-' + bid).value.trim(), naam = $('s-naam-' + bid).value.trim();\n      if (!code || !naam) { toast('Vul de sitecode en de naam in'); return; }\n      bserver('dashSiteOpslaan', [{ bedrijfId: bid, code: code, naam: naam }], function (b) { nieuwBeheer(b); toast('Site ' + naam + ' (' + code + ') opgeslagen'); laad(false); }, toast);\n    }\n    function gebruikerZetten(sel) {\n      var email = sel.getAttribute('data-email');\n      var rij = sel.closest('tr');\n      var keuze = rij.querySelector('select[data-veld=\"site\"]');\n      var site = keuze ? keuze.value : Array.prototype.filter.call(rij.querySelectorAll('input[data-veld=\"site\"]'), function (x) { return x.checked; })\n        .map(function (x) { return x.value; }).join(',');\n      var rolSel = rij.querySelector('select[data-veld=\"rol\"]');\n      var rol = rolSel ? rolSel.value : '';\n      sel.disabled = true;\n      bserver('dashGebruikerSite', [email, site, rol], function (b) { nieuwBeheer(b); toast('Opgeslagen'); }, function (f) { sel.disabled = false; toast(f); tekenBeheer(); });\n    }\n\n    function openUitnodigen(bid) {\n      U.bedrijfId = bid; U.nieuw = null;\n      var b = bedrijfVan(bid);\n      $('utitel').textContent = 'Iemand uitnodigen · ' + b.naam;\n      $('u-rol').value = 'Gebruiker';\n      $('u-rol').hidden = $('u-rollabel').hidden = !D.beheer.superadmin;\n      $('u-email').value = ''; $('u-fout').textContent = '';\n      $('u-maak').disabled = false; $('u-maak').textContent = 'Uitnodiging maken';\n      $('u-form').hidden = false; $('u-klaar').hidden = true;\n      uSites();\n      $('uvenster').hidden = false;\n    }\n    function uSites() {\n      var b = bedrijfVan(U.bedrijfId);\n      var admin = $('u-rol').value === 'Bedrijfsadmin';\n      $('u-site').innerHTML = siteOpties(b.sites, '', admin ? 'Alle sites van ' + b.naam : '');\n    }\n    function uitnodigingMaken() {\n      var p = { bedrijfId: U.bedrijfId, site: $('u-site').value, rol: $('u-rol').hidden ? 'Gebruiker' : $('u-rol').value, email: $('u-email').value.trim() };\n      $('u-maak').disabled = true; $('u-maak').textContent = 'Bezig…'; $('u-fout').textContent = '';\n      bserver('dashUitnodigen', [p], function (b) {\n        U.nieuw = b.nieuw; D.beheer = b; tekenBeheer();\n        $('u-form').hidden = true; $('u-klaar').hidden = false;\n        $('u-tekst').innerHTML = 'Uitnodiging klaar voor <b>' + esc(b.nieuw.waar) + '</b> (' + esc(b.nieuw.rol) + '), geldig tot ' + datum(b.nieuw.verloopt) + '. Deel deze link:';\n        $('u-link').textContent = b.nieuw.link;\n      }, function (f) { $('u-fout').textContent = f; $('u-maak').disabled = false; $('u-maak').textContent = 'Uitnodiging maken'; });\n    }\n    function deelTekst(n) {\n      return 'Je bent uitgenodigd voor Cleaning Melding (' + n.waar + '). Open deze link, maak je account en je kan meteen aan de slag:\\n' + n.link;\n    }\n    function deelUitnodiging(n) {\n      if (!n) return;\n      if (navigator.share) { navigator.share({ title: 'Uitnodiging Cleaning Melding', text: deelTekst(n) }).catch(function () { }); return; }\n      location.href = 'mailto:?subject=' + encodeURIComponent('Uitnodiging Cleaning Melding') + '&body=' + encodeURIComponent(deelTekst(n));\n    }\n    function deelCode(code) {\n      var u = D.beheer.uitnodigingen.filter(function (x) { return x.code === code; })[0];\n      if (u) deelUitnodiging({ link: u.link, waar: u.site ? u.siteNaam : bedrijfVan(u.bedrijfId).naam });\n    }\n    function intrekken(code) {\n      if (!confirm('Deze uitnodiging intrekken? De link werkt daarna niet meer.')) return;\n      bserver('dashUitnodigingIntrekken', [code], function (b) { nieuwBeheer(b); toast('Uitnodiging ingetrokken'); }, toast);\n    }\n    function kopieerTekst(tekst) {\n      var klaar = function () { toast('Link gekopieerd'); };\n      var reserve = function () {\n        var t = document.createElement('textarea'); t.value = tekst; document.body.appendChild(t); t.select();\n        try { document.execCommand('copy'); klaar(); } catch (e) { prompt('Kopieer deze link:', tekst); }\n        t.remove();\n      };\n      if (navigator.clipboard) navigator.clipboard.writeText(tekst).then(klaar, reserve); else reserve();\n    }\n\n    // Start: onthouden login gebruiken, anders het inlogscherm\n    toonUitnodiging();\n    verversToken = lees('dashRT');\n    if (verversToken) { $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; nieuwToken().then(function () { naLogin(); }, function () { toonLogin(''); }); }\n    setInterval(function () { if (D && idToken) laad(false); }, 60000);\n  </script>\n</body>\n</html>\n";
var PRIVACY_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Privacyverklaring – YP Software Solutions</title>\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; font-size: 15px; line-height: 1.55; }\n  header { background: #fff; border-top: 6px solid #0B6E78; border-bottom: 1px solid #E3E6EA; padding: 18px 20px 14px; position: relative; }\n  header h1 { margin: 0; font-size: 22px; padding-right: 130px; }\n  header p { margin: 4px 0 0; color: #56606B; font-size: 13px; }\n  .taal { position: absolute; top: 16px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #0B6E78; color: #fff; }\n  main { max-width: 760px; margin: 0 auto; padding: 8px 18px 40px; }\n  h2 { font-size: 18px; margin: 28px 0 8px; color: #0B6E78; }\n  h3 { font-size: 15px; margin: 18px 0 6px; }\n  table { border-collapse: collapse; width: 100%; background: #fff; border-radius: 10px; overflow: hidden; font-size: 14px; }\n  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #EEF0F2; vertical-align: top; }\n  th { background: #FAFBFC; font-size: 13px; color: #56606B; }\n  .kaart { background: #fff; border-radius: 12px; padding: 12px 14px; }\n  a { color: #0B6E78; }\n  footer { text-align: center; color: #56606B; font-size: 12px; padding: 0 16px 30px; }\n  [hidden] { display: none !important; }\n</style>\n</head>\n<body>\n<header>\n  <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n    <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n    <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n    <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n  </div>\n  <h1 id=\"kop\">Privacyverklaring</h1>\n  <p id=\"sub\">Cleaning Melding &amp; Automaten app · versie van 7 december 2026</p>\n</header>\n\n<!-- ======================= NEDERLANDS ======================= -->\n<main lang=\"nl\" id=\"nl\">\n  <h2>1. Wie zijn wij?</h2>\n  <p>Deze privacyverklaring geldt voor de apps en QR-webpagina's van <b>YP Software Solutions</b>:</p>\n  <ul>\n    <li><b>Cleaning Melding</b>: meldingen en complimenten over sanitair en schoonmaak via QR-codes, registraties van de schoonmaakploeg en een overzicht voor de kuisploeg;</li>\n    <li><b>Automaten app</b>: beheer van drank-, snack- en koffieautomaten, voorraad en houdbaarheidsdata, en meldingen over koffieautomaten via QR-codes.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp<br>E-mail: <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Rolverdeling.</b> De apps worden gebruikt op de site van een bedrijf (de <i>klant</i>). Voor gegevens die op een site van de klant worden verzameld, is de klant verwerkingsverantwoordelijke en treedt YP Software Solutions op als verwerker namens de klant. Voor de gebruikersaccounts en de technische werking van de apps is YP Software Solutions verwerkingsverantwoordelijke.</p>\n\n  <h2>2. Welke gegevens verwerken we?</h2>\n  <p>We verzamelen alleen wat nodig is om een melding op te volgen of de apps te laten werken.</p>\n\n  <h3>Cleaning Melding – QR-pagina voor meldingen</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td>Alles in orde of er is een probleem, en welk probleem</td><td>Ja</td></tr>\n    <tr><td>Opmerking of compliment</td><td>Nee</td></tr>\n    <tr><td><b>Je naam</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Intern personeelsnummer</td><td>Nee</td></tr>\n    <tr><td>GSM- of intern telefoonnummer om je terug te bellen</td><td>Nee</td></tr>\n    <tr><td>Locatie van de QR-code, tijdstip en gekozen taal</td><td>Automatisch</td></tr>\n  </table>\n  <p>Opmerkingen in het Frans of Engels worden automatisch naar het Nederlands vertaald met Google Translate. Het origineel blijft bij de melding staan.</p>\n\n  <h3>Cleaning Melding – registratiepagina en overzicht van de kuisploeg</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td><b>Je naam</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Aangevinkte taken, locatie en tijdstip</td><td>Ja</td></tr>\n    <tr><td>Wie een melding als opgelost heeft gezet, en wanneer</td><td>Automatisch</td></tr>\n  </table>\n  <p>Je naam en gekozen taal worden ook in de browser van je gsm bewaard, zodat je ze niet telkens opnieuw moet typen.</p>\n\n  <h3>Automaten app – QR-pagina voor een koffieautomaat</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td>Welk probleem er is</td><td>Ja</td></tr>\n    <tr><td>Opmerking</td><td>Nee</td></tr>\n    <tr><td><b>Je naam</b> en <b>je e-mailadres</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Maximaal 2 extra e-mailadressen</td><td>Nee</td></tr>\n    <tr><td>Automaat, locatie, tijdstip, referentienummer en taal</td><td>Automatisch</td></tr>\n  </table>\n  <p>Je krijgt een ontvangstbevestiging per e-mail en een tweede e-mail zodra het probleem is opgelost. De melding, met je naam en e-mailadres, wordt doorgestuurd naar de ontvangers die voor die automaat zijn ingesteld (bv. de cateraar of de klant).</p>\n\n  <h3>Gebruikers van de apps en het dashboard</h3>\n  <ul>\n    <li><b>Inloggen</b> via Firebase Authentication: met e-mail en wachtwoord, of bij Cleaning Melding ook met een Google-account.</li>\n    <li><b>Bewaard over jou:</b> naam, e-mailadres, status, rol en toegangsrechten, datum van aanvraag en wanneer je laatst actief was.</li>\n    <li><b>Logboek:</b> aanmelden, afmelden, ontgrendelen, bezoeken aan het dashboard en wijzigingen in de voorraad, met tijdstip. Wanneer iemand het dashboard van Cleaning Melding opent of lang openhoudt, krijgen de beheerders een pushmelding.</li>\n    <li><b>Pushmeldingen:</b> een code van je toestel (push-token) om meldingen te sturen.</li>\n    <li><b>Vingerafdruk:</b> de Automaten app kan je ontgrendelen met vingerafdruk of gezichtsherkenning. Dat gebeurt volledig door Android; de app krijgt je vingerafdruk nooit te zien.</li>\n  </ul>\n\n  <h3>Automaten app – foto's</h3>\n  <p>De camera wordt gebruikt om barcodes en QR-codes te scannen, een houdbaarheidsdatum van een etiket te lezen en voorraad te tellen. Die foto's worden op het toestel zelf verwerkt. Je kan ook een foto van een product opslaan. Het gaat altijd om foto's van producten, niet van personen.</p>\n\n  <h3>Wat we niet verwerken</h3>\n  <p>Geen GPS-locatie van je toestel, geen contacten, geen gevoelige gegevens, geen advertenties en geen tracking- of marketingcookies.</p>\n\n  <h2>3. Waarom en op welke grondslag?</h2>\n  <table>\n    <tr><th>Doel</th><th>Rechtsgrond (AVG art. 6)</th></tr>\n    <tr><td>Meldingen ontvangen, opvolgen en doorsturen. Je naam is verplicht om misbruik te voorkomen en om te weten bij wie we terechtkunnen met vragen.</td><td>Gerechtvaardigd belang van de klant</td></tr>\n    <tr><td>Je terugbellen</td><td>Toestemming (je vult je nummer zelf in)</td></tr>\n    <tr><td>Je per e-mail op de hoogte houden van je koffiemelding</td><td>Gerechtvaardigd belang</td></tr>\n    <tr><td>Accounts aanmaken, goedkeuren en beveiligen; logboeken</td><td>Uitvoering van de overeenkomst, beveiliging</td></tr>\n    <tr><td>Schoonmaak, voorraad en houdbaarheid opvolgen en rapporteren</td><td>Gerechtvaardigd belang van de klant</td></tr>\n    <tr><td>Foutopsporing en updates</td><td>Gerechtvaardigd belang van YP Software Solutions</td></tr>\n  </table>\n  <p>We gebruiken de gegevens niet voor andere doelen en verkopen ze nooit.</p>\n\n  <h2>4. Wie kan de gegevens zien?</h2>\n  <ul>\n    <li>Goedgekeurde gebruikers, volgens hun rol. Op het overzicht voor de kuisploeg zijn open meldingen met de naam van de melder zichtbaar.</li>\n    <li>De beheerders (YP Software Solutions en de beheerders van de klant).</li>\n    <li>De ontvangers die per koffieautomaat zijn ingesteld.</li>\n    <li>Technische dienstverleners: Google (Sheets, Docs, Apps Script, Gmail, Translate), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) en GitHub (alleen app-updates).</li>\n  </ul>\n\n  <h2>5. Waar worden de gegevens bewaard?</h2>\n  <p>Cleaning Melding: in een Google Sheet van YP Software Solutions. Automaten app: in Google Cloud Firestore (Firebase) en in een Google Doc voor de koffiemeldingen. Google kan gegevens ook buiten de Europese Economische Ruimte verwerken, op basis van de standaardcontractbepalingen van de Europese Commissie en het EU-VS Data Privacy Framework.</p>\n\n  <h2>6. Hoe lang bewaren we de gegevens?</h2>\n  <table>\n    <tr><th>Gegevens</th><th>Bewaartermijn</th></tr>\n    <tr><td>Meldingen en complimenten</td><td>12 maanden</td></tr>\n    <tr><td>Naam, intern nummer en telefoonnummer bij een melding</td><td>3 maanden nadat de melding is opgelost</td></tr>\n    <tr><td>Koffiemeldingen</td><td>12 maanden</td></tr>\n    <tr><td>Naam en e-mailadressen bij een koffiemelding</td><td>3 maanden nadat de melding is opgelost</td></tr>\n    <tr><td>Registraties van de schoonmaakploeg</td><td>24 maanden</td></tr>\n    <tr><td>Logboeken van aanmeldingen en dashboardbezoeken</td><td>6 maanden</td></tr>\n    <tr><td>Gebruikersaccounts</td><td>Verwijderd na 12 maanden zonder gebruik, of wanneer de gebruiker vertrekt</td></tr>\n    <tr><td>Automaten, voorraad en houdbaarheid</td><td>Zolang de klant de app gebruikt</td></tr>\n  </table>\n  <p>Na deze termijnen bewaren we alleen nog anonieme aantallen (bv. het aantal meldingen per plaats per maand). Wanneer een klant stopt, verwijderen we diens gegevens binnen 60 dagen, tenzij de klant een export vraagt.</p>\n\n  <h2>7. Beveiliging</h2>\n  <p>Alleen goedgekeurde gebruikers kunnen inloggen. Wachtwoorden worden beheerd door Firebase Authentication en zijn nooit leesbaar voor ons. Alle verbindingen zijn versleuteld (HTTPS).</p>\n\n  <h2>8. Toestemmingen op je gsm</h2>\n  <table>\n    <tr><th>Toestemming</th><th>Waarvoor</th></tr>\n    <tr><td>Internet en netwerkstatus</td><td>Gegevens ophalen en versturen</td></tr>\n    <tr><td>Meldingen</td><td>Nieuwe meldingen, toegangsaanvragen, houdbaarheid en voorraad</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Een link op een NFC-sticker schrijven</td></tr>\n    <tr><td>Camera (Automaten app)</td><td>Barcodes, QR-codes, etiketten en productfoto's</td></tr>\n    <tr><td>Vingerafdruk (Automaten app)</td><td>De app ontgrendelen</td></tr>\n    <tr><td>Apps installeren (Automaten app)</td><td>Updates installeren</td></tr>\n  </table>\n\n  <h2>9. Jouw rechten</h2>\n  <p>Je hebt het recht om je gegevens in te zien, te laten verbeteren of verwijderen, de verwerking te laten beperken, bezwaar te maken en je gegevens op te vragen. Gaf je toestemming (bv. voor je telefoonnummer), dan kan je die altijd intrekken. Mail naar <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a>; we antwoorden binnen één maand.</p>\n  <p>Ben je niet tevreden, dan kan je klacht indienen bij de Gegevensbeschermingsautoriteit, Drukpersstraat 35, 1000 Brussel – <a href=\"https://www.gegevensbeschermingsautoriteit.be\" target=\"_blank\" rel=\"noopener\">www.gegevensbeschermingsautoriteit.be</a>.</p>\n\n  <h2>10. Minderjarigen</h2>\n  <p>De apps zijn bedoeld voor gebruik op de werkplek en niet gericht op kinderen jonger dan 16 jaar.</p>\n\n  <h2>11. Wijzigingen</h2>\n  <p>We kunnen deze verklaring aanpassen als de apps veranderen. De datum bovenaan toont de laatste versie.</p>\n</main>\n\n<!-- ======================= FRANÇAIS ======================= -->\n<main lang=\"fr\" id=\"fr\" hidden>\n  <h2>1. Qui sommes-nous ?</h2>\n  <p>Cette déclaration de confidentialité s'applique aux applications et aux pages web QR de <b>YP Software Solutions</b> :</p>\n  <ul>\n    <li><b>Cleaning Melding</b> : signalements et compliments sur les sanitaires et le nettoyage via des codes QR, enregistrements de l'équipe de nettoyage et aperçu pour l'équipe ;</li>\n    <li><b>Automaten app</b> : gestion des distributeurs de boissons, de snacks et de café, du stock et des dates de péremption, et signalements sur les machines à café via des codes QR.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp (Belgique)<br>E-mail : <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Répartition des rôles.</b> Les applications sont utilisées sur le site d'une entreprise (le <i>client</i>). Pour les données collectées sur un site du client, le client est responsable du traitement et YP Software Solutions agit comme sous-traitant pour le compte du client. Pour les comptes utilisateurs et le fonctionnement technique des applications, YP Software Solutions est responsable du traitement.</p>\n\n  <h2>2. Quelles données traitons-nous ?</h2>\n  <p>Nous ne collectons que ce qui est nécessaire pour traiter un signalement ou faire fonctionner les applications.</p>\n\n  <h3>Cleaning Melding – page QR de signalement</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td>Tout est en ordre ou il y a un problème, et lequel</td><td>Oui</td></tr>\n    <tr><td>Remarque ou compliment</td><td>Non</td></tr>\n    <tr><td><b>Votre nom</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Numéro interne du personnel</td><td>Non</td></tr>\n    <tr><td>Numéro de GSM ou interne pour vous rappeler</td><td>Non</td></tr>\n    <tr><td>Emplacement du code QR, heure et langue choisie</td><td>Automatique</td></tr>\n  </table>\n  <p>Les remarques en français ou en anglais sont automatiquement traduites en néerlandais avec Google Traduction. L'original reste joint au signalement.</p>\n\n  <h3>Cleaning Melding – page d'enregistrement et aperçu de l'équipe de nettoyage</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td><b>Votre nom</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Tâches cochées, emplacement et heure</td><td>Oui</td></tr>\n    <tr><td>Qui a marqué un signalement comme résolu, et quand</td><td>Automatique</td></tr>\n  </table>\n  <p>Votre nom et la langue choisie sont aussi conservés dans le navigateur de votre GSM, pour ne pas devoir les retaper.</p>\n\n  <h3>Automaten app – page QR d'une machine à café</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td>Quel est le problème</td><td>Oui</td></tr>\n    <tr><td>Remarque</td><td>Non</td></tr>\n    <tr><td><b>Votre nom</b> et <b>votre adresse e-mail</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Au maximum 2 adresses e-mail supplémentaires</td><td>Non</td></tr>\n    <tr><td>Machine, emplacement, heure, numéro de référence et langue</td><td>Automatique</td></tr>\n  </table>\n  <p>Vous recevez un accusé de réception par e-mail, puis un second e-mail dès que le problème est résolu. Le signalement, avec votre nom et votre adresse e-mail, est transmis aux destinataires configurés pour cette machine (par ex. le traiteur ou le client).</p>\n\n  <h3>Utilisateurs des applications et du tableau de bord</h3>\n  <ul>\n    <li><b>Connexion</b> via Firebase Authentication : avec e-mail et mot de passe, ou pour Cleaning Melding aussi avec un compte Google.</li>\n    <li><b>Données conservées :</b> nom, adresse e-mail, statut, rôle et droits d'accès, date de la demande et dernière activité.</li>\n    <li><b>Journal :</b> connexions, déconnexions, déverrouillages, consultations du tableau de bord et modifications du stock, avec l'heure. Quand quelqu'un ouvre le tableau de bord de Cleaning Melding ou le laisse ouvert longtemps, les administrateurs reçoivent une notification.</li>\n    <li><b>Notifications push :</b> un code de votre appareil (jeton push) pour envoyer des notifications.</li>\n    <li><b>Empreinte digitale :</b> l'Automaten app peut être déverrouillée par empreinte digitale ou reconnaissance faciale. Cela est entièrement géré par Android ; l'application ne voit jamais votre empreinte.</li>\n  </ul>\n\n  <h3>Automaten app – photos</h3>\n  <p>L'appareil photo sert à scanner des codes-barres et des codes QR, à lire une date de péremption sur une étiquette et à compter le stock. Ces photos sont traitées sur l'appareil même. Vous pouvez aussi enregistrer une photo d'un produit. Il s'agit toujours de photos de produits, jamais de personnes.</p>\n\n  <h3>Ce que nous ne traitons pas</h3>\n  <p>Pas de localisation GPS de votre appareil, pas de contacts, pas de données sensibles, pas de publicité et pas de cookies de suivi ou de marketing.</p>\n\n  <h2>3. Pourquoi et sur quelle base ?</h2>\n  <table>\n    <tr><th>Finalité</th><th>Base légale (RGPD art. 6)</th></tr>\n    <tr><td>Recevoir, suivre et transmettre les signalements. Votre nom est obligatoire pour éviter les abus et savoir à qui s'adresser en cas de question.</td><td>Intérêt légitime du client</td></tr>\n    <tr><td>Vous rappeler</td><td>Consentement (vous indiquez vous-même votre numéro)</td></tr>\n    <tr><td>Vous tenir informé par e-mail de votre signalement café</td><td>Intérêt légitime</td></tr>\n    <tr><td>Créer, approuver et sécuriser les comptes ; journaux</td><td>Exécution du contrat, sécurité</td></tr>\n    <tr><td>Suivre et rapporter le nettoyage, le stock et les dates de péremption</td><td>Intérêt légitime du client</td></tr>\n    <tr><td>Correction d'erreurs et mises à jour</td><td>Intérêt légitime de YP Software Solutions</td></tr>\n  </table>\n  <p>Nous n'utilisons pas les données à d'autres fins et ne les vendons jamais.</p>\n\n  <h2>4. Qui peut voir les données ?</h2>\n  <ul>\n    <li>Les utilisateurs approuvés, selon leur rôle. Sur l'aperçu de l'équipe de nettoyage, les signalements ouverts sont visibles avec le nom de la personne qui a signalé.</li>\n    <li>Les administrateurs (YP Software Solutions et les administrateurs du client).</li>\n    <li>Les destinataires configurés pour chaque machine à café.</li>\n    <li>Prestataires techniques : Google (Sheets, Docs, Apps Script, Gmail, Traduction), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) et GitHub (uniquement les mises à jour de l'application).</li>\n  </ul>\n\n  <h2>5. Où les données sont-elles conservées ?</h2>\n  <p>Cleaning Melding : dans une Google Sheet de YP Software Solutions. Automaten app : dans Google Cloud Firestore (Firebase) et dans un Google Doc pour les signalements café. Google peut aussi traiter des données en dehors de l'Espace économique européen, sur la base des clauses contractuelles types de la Commission européenne et du EU-US Data Privacy Framework.</p>\n\n  <h2>6. Combien de temps conservons-nous les données ?</h2>\n  <table>\n    <tr><th>Données</th><th>Durée de conservation</th></tr>\n    <tr><td>Signalements et compliments</td><td>12 mois</td></tr>\n    <tr><td>Nom, numéro interne et téléphone liés à un signalement</td><td>3 mois après la résolution du signalement</td></tr>\n    <tr><td>Signalements café</td><td>12 mois</td></tr>\n    <tr><td>Nom et adresses e-mail liés à un signalement café</td><td>3 mois après la résolution du signalement</td></tr>\n    <tr><td>Enregistrements de l'équipe de nettoyage</td><td>24 mois</td></tr>\n    <tr><td>Journaux de connexion et de consultation du tableau de bord</td><td>6 mois</td></tr>\n    <tr><td>Comptes utilisateurs</td><td>Supprimés après 12 mois d'inactivité, ou au départ de l'utilisateur</td></tr>\n    <tr><td>Distributeurs, stock et dates de péremption</td><td>Tant que le client utilise l'application</td></tr>\n  </table>\n  <p>Après ces délais, nous ne conservons que des chiffres anonymes (par ex. le nombre de signalements par endroit et par mois). Si un client arrête, nous supprimons ses données dans les 60 jours, sauf s'il demande un export.</p>\n\n  <h2>7. Sécurité</h2>\n  <p>Seuls les utilisateurs approuvés peuvent se connecter. Les mots de passe sont gérés par Firebase Authentication et ne nous sont jamais lisibles. Toutes les connexions sont chiffrées (HTTPS).</p>\n\n  <h2>8. Autorisations sur votre GSM</h2>\n  <table>\n    <tr><th>Autorisation</th><th>Utilisation</th></tr>\n    <tr><td>Internet et état du réseau</td><td>Recevoir et envoyer des données</td></tr>\n    <tr><td>Notifications</td><td>Nouveaux signalements, demandes d'accès, péremption et stock</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Écrire un lien sur un autocollant NFC</td></tr>\n    <tr><td>Appareil photo (Automaten app)</td><td>Codes-barres, codes QR, étiquettes et photos de produits</td></tr>\n    <tr><td>Empreinte digitale (Automaten app)</td><td>Déverrouiller l'application</td></tr>\n    <tr><td>Installer des applications (Automaten app)</td><td>Installer les mises à jour</td></tr>\n  </table>\n\n  <h2>9. Vos droits</h2>\n  <p>Vous avez le droit d'accéder à vos données, de les faire rectifier ou effacer, d'en limiter le traitement, de vous y opposer et d'en obtenir une copie. Si vous avez donné votre consentement (par ex. pour votre numéro de téléphone), vous pouvez le retirer à tout moment. Écrivez à <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a> ; nous répondons dans un délai d'un mois.</p>\n  <p>Si vous n'êtes pas satisfait, vous pouvez introduire une plainte auprès de l'Autorité de protection des données, rue de la Presse 35, 1000 Bruxelles – <a href=\"https://www.autoriteprotectiondonnees.be\" target=\"_blank\" rel=\"noopener\">www.autoriteprotectiondonnees.be</a>.</p>\n\n  <h2>10. Mineurs</h2>\n  <p>Les applications sont destinées à un usage sur le lieu de travail et ne s'adressent pas aux enfants de moins de 16 ans.</p>\n\n  <h2>11. Modifications</h2>\n  <p>Nous pouvons adapter cette déclaration si les applications changent. La date en haut indique la dernière version.</p>\n</main>\n\n<!-- ======================= ENGLISH ======================= -->\n<main lang=\"en\" id=\"en\" hidden>\n  <h2>1. Who are we?</h2>\n  <p>This privacy statement applies to the apps and QR web pages of <b>YP Software Solutions</b>:</p>\n  <ul>\n    <li><b>Cleaning Melding</b>: reports and compliments about restrooms and cleaning via QR codes, logs by the cleaning team and an overview for the cleaning crew;</li>\n    <li><b>Automaten app</b>: management of drink, snack and coffee machines, stock and expiry dates, and coffee machine reports via QR codes.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp (Belgium)<br>Email: <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Roles.</b> The apps are used at a company's site (the <i>client</i>). For data collected at a client's site, the client is the controller and YP Software Solutions acts as processor on the client's behalf. For user accounts and the technical operation of the apps, YP Software Solutions is the controller.</p>\n\n  <h2>2. What data do we process?</h2>\n  <p>We only collect what is needed to follow up a report or to make the apps work.</p>\n\n  <h3>Cleaning Melding – QR report page</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td>All good or there is a problem, and which problem</td><td>Yes</td></tr>\n    <tr><td>Comment or compliment</td><td>No</td></tr>\n    <tr><td><b>Your name</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Staff number</td><td>No</td></tr>\n    <tr><td>Mobile or internal phone number so we can call you back</td><td>No</td></tr>\n    <tr><td>Location of the QR code, time and chosen language</td><td>Automatic</td></tr>\n  </table>\n  <p>Comments in French or English are automatically translated into Dutch with Google Translate. The original stays with the report.</p>\n\n  <h3>Cleaning Melding – cleaning log page and cleaning crew overview</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td><b>Your name</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Tasks ticked, location and time</td><td>Yes</td></tr>\n    <tr><td>Who marked a report as solved, and when</td><td>Automatic</td></tr>\n  </table>\n  <p>Your name and chosen language are also stored in your phone's browser, so you don't have to type them again.</p>\n\n  <h3>Automaten app – QR page for a coffee machine</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td>What the problem is</td><td>Yes</td></tr>\n    <tr><td>Comment</td><td>No</td></tr>\n    <tr><td><b>Your name</b> and <b>your email address</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Up to 2 extra email addresses</td><td>No</td></tr>\n    <tr><td>Machine, location, time, reference number and language</td><td>Automatic</td></tr>\n  </table>\n  <p>You receive a confirmation email, and a second email as soon as the problem is fixed. The report, with your name and email address, is forwarded to the recipients set up for that machine (e.g. the caterer or the client).</p>\n\n  <h3>Users of the apps and the dashboard</h3>\n  <ul>\n    <li><b>Sign-in</b> via Firebase Authentication: with email and password, or for Cleaning Melding also with a Google account.</li>\n    <li><b>Stored about you:</b> name, email address, status, role and access rights, date of request and when you were last active.</li>\n    <li><b>Log:</b> sign-ins, sign-outs, unlocks, dashboard visits and stock changes, with time. When someone opens the Cleaning Melding dashboard or keeps it open for a long time, the administrators get a notification.</li>\n    <li><b>Push notifications:</b> a code for your device (push token) to send notifications.</li>\n    <li><b>Fingerprint:</b> the Automaten app can be unlocked with your fingerprint or face. This is handled entirely by Android; the app never sees your fingerprint.</li>\n  </ul>\n\n  <h3>Automaten app – photos</h3>\n  <p>The camera is used to scan barcodes and QR codes, to read an expiry date from a label and to count stock. These photos are processed on the device itself. You can also save a photo of a product. These are always photos of products, never of people.</p>\n\n  <h3>What we do not process</h3>\n  <p>No GPS location of your device, no contacts, no sensitive data, no advertising and no tracking or marketing cookies.</p>\n\n  <h2>3. Why, and on what legal basis?</h2>\n  <table>\n    <tr><th>Purpose</th><th>Legal basis (GDPR art. 6)</th></tr>\n    <tr><td>Receiving, following up and forwarding reports. Your name is required to prevent misuse and so we know whom to contact with questions.</td><td>Legitimate interest of the client</td></tr>\n    <tr><td>Calling you back</td><td>Consent (you enter your number yourself)</td></tr>\n    <tr><td>Keeping you informed by email about your coffee report</td><td>Legitimate interest</td></tr>\n    <tr><td>Creating, approving and securing accounts; logs</td><td>Performance of the contract, security</td></tr>\n    <tr><td>Following up and reporting on cleaning, stock and expiry dates</td><td>Legitimate interest of the client</td></tr>\n    <tr><td>Troubleshooting and updates</td><td>Legitimate interest of YP Software Solutions</td></tr>\n  </table>\n  <p>We do not use the data for any other purpose and never sell it.</p>\n\n  <h2>4. Who can see the data?</h2>\n  <ul>\n    <li>Approved users, according to their role. On the cleaning crew overview, open reports are visible with the name of the person who reported them.</li>\n    <li>The administrators (YP Software Solutions and the client's administrators).</li>\n    <li>The recipients set up for each coffee machine.</li>\n    <li>Technical service providers: Google (Sheets, Docs, Apps Script, Gmail, Translate), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) and GitHub (app updates only).</li>\n  </ul>\n\n  <h2>5. Where is the data stored?</h2>\n  <p>Cleaning Melding: in a Google Sheet owned by YP Software Solutions. Automaten app: in Google Cloud Firestore (Firebase) and in a Google Doc for coffee reports. Google may also process data outside the European Economic Area, based on the European Commission's standard contractual clauses and the EU-US Data Privacy Framework.</p>\n\n  <h2>6. How long do we keep the data?</h2>\n  <table>\n    <tr><th>Data</th><th>Retention period</th></tr>\n    <tr><td>Reports and compliments</td><td>12 months</td></tr>\n    <tr><td>Name, staff number and phone number with a report</td><td>3 months after the report is solved</td></tr>\n    <tr><td>Coffee reports</td><td>12 months</td></tr>\n    <tr><td>Name and email addresses with a coffee report</td><td>3 months after the report is solved</td></tr>\n    <tr><td>Cleaning team logs</td><td>24 months</td></tr>\n    <tr><td>Logs of sign-ins and dashboard visits</td><td>6 months</td></tr>\n    <tr><td>User accounts</td><td>Deleted after 12 months without use, or when the user leaves</td></tr>\n    <tr><td>Machines, stock and expiry dates</td><td>As long as the client uses the app</td></tr>\n  </table>\n  <p>After these periods we only keep anonymous counts (e.g. the number of reports per place per month). When a client stops, we delete its data within 60 days, unless the client asks for an export.</p>\n\n  <h2>7. Security</h2>\n  <p>Only approved users can sign in. Passwords are managed by Firebase Authentication and are never readable by us. All connections are encrypted (HTTPS).</p>\n\n  <h2>8. Permissions on your phone</h2>\n  <table>\n    <tr><th>Permission</th><th>Used for</th></tr>\n    <tr><td>Internet and network state</td><td>Receiving and sending data</td></tr>\n    <tr><td>Notifications</td><td>New reports, access requests, expiry dates and stock</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Writing a link to an NFC sticker</td></tr>\n    <tr><td>Camera (Automaten app)</td><td>Barcodes, QR codes, labels and product photos</td></tr>\n    <tr><td>Fingerprint (Automaten app)</td><td>Unlocking the app</td></tr>\n    <tr><td>Install apps (Automaten app)</td><td>Installing updates</td></tr>\n  </table>\n\n  <h2>9. Your rights</h2>\n  <p>You have the right to access your data, have it corrected or deleted, restrict its processing, object to it and receive a copy. If you gave consent (e.g. for your phone number), you can withdraw it at any time. Email <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a>; we reply within one month.</p>\n  <p>If you are not satisfied, you can lodge a complaint with the Belgian Data Protection Authority, Rue de la Presse 35, 1000 Brussels – <a href=\"https://www.dataprotectionauthority.be\" target=\"_blank\" rel=\"noopener\">www.dataprotectionauthority.be</a>.</p>\n\n  <h2>10. Minors</h2>\n  <p>The apps are intended for use in the workplace and are not aimed at children under 16.</p>\n\n  <h2>11. Changes</h2>\n  <p>We may update this statement when the apps change. The date at the top shows the latest version.</p>\n</main>\n\n<footer>© 2026 YP Software Solutions – Yves Polaster</footer>\n\n<script>\n  var KOP = {\n    nl: ['Privacyverklaring', 'Cleaning Melding & Automaten app · versie van 7 december 2026'],\n    fr: ['Déclaration de confidentialité', 'Cleaning Melding & Automaten app · version du 7 décembre 2026'],\n    en: ['Privacy statement', 'Cleaning Melding & Automaten app · version of 7 December 2026']\n  };\n  function zetTaal(t) {\n    if (!KOP[t]) t = 'nl';\n    ['nl', 'fr', 'en'].forEach(function (x) {\n      document.getElementById(x).hidden = x !== t;\n      document.getElementById('t-' + x).classList.toggle('aan', x === t);\n    });\n    document.documentElement.lang = t;\n    document.getElementById('kop').textContent = KOP[t][0];\n    document.getElementById('sub').textContent = KOP[t][1];\n    document.title = KOP[t][0] + ' – YP Software Solutions';\n    try { localStorage.setItem('privacyTaal', t); } catch (e) { }\n  }\n  var START_TAAL = '';\n  var gekozen = START_TAAL;\n  try { if (!gekozen) gekozen = new URLSearchParams(location.search).get('taal') || ''; } catch (e) { }\n  try { if (!gekozen) gekozen = localStorage.getItem('privacyTaal') || ''; } catch (e) { }\n  if (!KOP[gekozen]) { var nav = (navigator.language || '').toLowerCase(); gekozen = /^fr/.test(nav) ? 'fr' : /^en/.test(nav) ? 'en' : 'nl'; }\n  zetTaal(gekozen);\n</script>\n</body>\n</html>\n";

/** Zet de rijen (zonder kopregel) in één keer terug in het tabblad. */
function herschrijf_(sh, rijen, breedte) {
  breedte = Math.max(breedte, sh.getLastColumn());   // extra kolommen die iemand zelf toevoegde, blijven behouden
  var oud = Math.max(sh.getLastRow() - 1, 0);
  if (oud) sh.getRange(2, 1, oud, breedte).clearContent();
  if (rijen.length) {
    var w = rijen.map(function (rij) {
      var x = rij.slice(0, breedte);
      while (x.length < breedte) x.push('');
      // Tekst als tekst bewaren (zoals tekst_): telefoonnummers met 0, geen formules, geen datums
      return x.map(function (v) { return (typeof v === 'string' && v && v.charAt(0) !== "'") ? "'" + v : v; });
    });
    sh.getRange(2, 1, w.length, breedte).setValues(w);
  }
}

/* ---------- Scanpagina (HTML) ---------- */
var SCAN_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\n  header { background: #fff; padding: 20px 20px 16px; border-bottom: 1px solid #E3E6EA; border-top: 6px solid <?= kleur ?>; }\n  .soort { display: inline-block; margin: 0 0 6px; padding: 2px 10px; border-radius: 999px; background: <?= kleur ?>; color: #fff; font-size: 12px; font-weight: 700; }\n  .sub { margin: 0; font-size: 13px; color: #56606B; }\n  h1 { margin: 4px 0 0; font-size: 22px; }\n  main { padding: 18px 20px 28px; max-width: 520px; margin: 0 auto; }\n  h2 { margin: 0 0 14px; font-size: 18px; text-align: center; }\n  .faces { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }\n  .face { height: 128px; border-radius: 18px; border: 1px solid #D5D9DE; background: #fff; display: flex; flex-direction: column;\n          align-items: center; justify-content: center; gap: 8px; font-weight: 600; font-size: 15px; font-family: inherit; color: #17202A; cursor: pointer; }\n  .face.on.blij { border: 3px solid #22A06B; }\n  .face.on.prob { border: 3px solid #E8590C; }\n  section { margin-top: 18px; display: flex; flex-direction: column; gap: 10px; }\n  .ok { margin: 0; text-align: center; color: #1B6B4A; font-weight: 600; }\n  .vraag { margin: 0; font-weight: 600; }\n  .chips { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }\n  .chip { min-height: 50px; border-radius: 12px; border: 1px solid #D5D9DE; background: #fff; font-weight: 600; font-size: 14px; font-family: inherit; color: #17202A; cursor: pointer; }\n  .chip.on { border: 2px solid #0F766E; background: #F0FDFA; color: #0F766E; }\n  .chip.breed { grid-column: 1 / -1; }\n  label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\n  textarea, input { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-weight: 400; font-size: 16px; font-family: inherit; width: 100%; }\n  input { height: 46px; }\n  .twee { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }\n  .fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 14px 0 0; }\n  .send { margin-top: 10px; width: 100%; height: 54px; border: none; border-radius: 14px; background: #0F766E; color: #fff; font-weight: 600; font-size: 16px; font-family: inherit; cursor: pointer; }\n  .send:disabled { background: #9AA3AD; }\n  .klein { text-align: center; font-size: 12px; color: #56606B; margin: 8px 0 0; }\n  .uitleg-naam { font-size: 12px; color: #56606B; margin: -4px 0 4px; }\n  .privacy { margin: 6px 0 0; font-size: 12px; }\n  .privacy a { color: #56606B; }\n  .klaar { text-align: center; padding-top: 40px; }\n  [hidden] { display: none !important; }\n  .logos { display: flex; align-items: center; gap: 20px; margin-bottom: 14px; }\n  .logos img { height: 40px; max-width: 45%; object-fit: contain; }\n  .algemeld { background: #FFF7ED; border: 1px solid #FDBA74; border-radius: 16px; padding: 16px; margin-bottom: 16px; }\n  .algemeld h2 { text-align: left; margin: 0 0 6px; font-size: 17px; color: #9A3412; }\n  .algemeld ul { margin: 8px 0 12px; padding-left: 20px; }\n  .algemeld li { margin: 4px 0; font-weight: 600; }\n  .algemeld li span { font-weight: 400; color: #56606B; font-size: 13px; }\n  .algemeld p { margin: 0; font-size: 14px; color: #3D4651; }\n  .algemeld button { margin-top: 12px; width: 100%; height: 46px; border-radius: 12px; border: 1px solid #0F766E; background: #fff; color: #0F766E; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n  .chip.gemeld { opacity: .55; }\n  .chip .klein2 { display: block; font-size: 11px; font-weight: 500; color: #9A3412; }\n  .voet { max-width: 520px; margin: 0 auto; padding: 8px 20px 32px; text-align: center; }\n  .voet img { height: 34px; display: block; margin: 0 auto 6px; }\n  .voet p { margin: 0; font-size: 12px; color: #56606B; }\n  header { position: relative; }\n  .taal { position: absolute; top: 14px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #0F766E; color: #fff; }\n  .logos { padding-right: 140px; }\n</style>\n</head>\n<body data-loc=\"<?= locId ?>\">\n<? if (!geldig) { ?>\n  <main class=\"klaar\">\n    <h1>Deze QR-code is niet meer geldig</h1>\n    <p class=\"sub\">Laat het weten aan het cleaning-team.</p>\n    <h1 style=\"margin-top:28px\">Ce code QR n'est plus valable</h1>\n    <p class=\"sub\">Veuillez prévenir l'équipe de nettoyage.</p>\n    <h1 style=\"margin-top:28px\">This QR code is no longer valid</h1>\n    <p class=\"sub\">Please let the cleaning team know.</p>\n  </main>\n<? } else { ?>\n  <header>\n    <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n      <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n      <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n      <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n    </div>\n    <? if (logos.length) { ?>\n      <div class=\"logos\"><? for (var j = 0; j < logos.length; j++) { ?><img src=\"<?= logos[j] ?>\" alt=\"\"><? } ?></div>\n    <? } ?>\n    <p class=\"soort\" data-t=\"soort_<?= soortKey ?>\"><?= soortTitel ?></p>\n    <p class=\"sub\" data-t=\"gescand\">Je scande de QR-code van</p>\n    <h1><?= locNaam ?></h1>\n  </header>\n\n  <? if (alGemeld.length) { ?>\n  <main id=\"gemeld\">\n    <div class=\"algemeld\">\n      <h2 data-t=\"algemeld\">Er is hier al iets gemeld</h2>\n      <p data-t=\"opdehoogte\">Het cleaning-team is op de hoogte en komt het oplossen:</p>\n      <ul id=\"gemeld-lijst\"></ul>\n      <p data-t=\"nietopnieuw\">Je hoeft dit niet opnieuw te melden. Bedankt!</p>\n      <button type=\"button\" onclick=\"verderMelden()\" data-t=\"iets_anders_melden\">Ik wil iets anders melden</button>\n    </div>\n  </main>\n  <? } ?>\n  <main id=\"formulier\"<?= alGemeld.length ? ' hidden' : '' ?>>\n    <h2 data-t=\"hoe\">Hoe vind je het hier?</h2>\n    <div class=\"faces\">\n      <button type=\"button\" class=\"face blij\" id=\"b-blij\" onclick=\"kies('Blij')\">\n        <svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><circle cx=\"23\" cy=\"26\" r=\"4\" fill=\"#fff\"/><circle cx=\"41\" cy=\"26\" r=\"4\" fill=\"#fff\"/><path d=\"M19 38c4 8 22 8 26 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\"/></svg>\n        <span data-t=\"inorde\">Alles in orde</span>\n      </button>\n      <button type=\"button\" class=\"face prob\" id=\"b-prob\" onclick=\"kies('Probleem')\">\n        <svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#E8590C\"/><circle cx=\"23\" cy=\"26\" r=\"4\" fill=\"#fff\"/><circle cx=\"41\" cy=\"26\" r=\"4\" fill=\"#fff\"/><path d=\"M20 46c4-8 20-8 24 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\"/></svg>\n        <span data-t=\"probleem\">Er is een probleem</span>\n      </button>\n    </div>\n\n    <section id=\"s-blij\" hidden>\n      <p class=\"ok\" data-t=\"fijn\">Fijn om te horen, bedankt!</p>\n      <label><span data-t=\"positief\">Iets positiefs kwijt? (niet verplicht)</span>\n        <textarea id=\"opm-blij\" rows=\"2\" maxlength=\"500\" data-ph=\"ph_blij\" placeholder=\"Bv. altijd netjes, goed bezig!\"></textarea>\n      </label>\n    </section>\n\n    <section id=\"s-prob\" hidden>\n      <p class=\"vraag\" data-t=\"wat\">Wat is er aan de hand?</p>\n      <div class=\"chips\">\n        <? for (var i = 0; i < problemen.length; i++) { ?>\n          <button type=\"button\" class=\"chip<?= i === problemen.length - 1 && problemen.length % 2 === 1 ? ' breed' : '' ?>\"\n                  data-p=\"<?= problemen[i] ?>\" onclick=\"kiesProbleem(this)\"><span class=\"pt\"><?= problemen[i] ?></span></button>\n        <? } ?>\n      </div>\n      <label><span data-t=\"opmerking\">Opmerking (niet verplicht)</span>\n        <textarea id=\"opm-prob\" rows=\"2\" maxlength=\"500\" data-ph=\"ph_prob\" placeholder=\"Bv. ook de vuilbak zit vol\"></textarea>\n      </label>\n    </section>\n\n    <section id=\"s-pers\" hidden>\n      <div class=\"twee\">\n        <label><span data-t=\"naam\">Je naam *</span><input id=\"naam\" maxlength=\"80\" data-ph=\"verplicht_ph\" placeholder=\"Verplicht\" autocomplete=\"name\" oninput=\"bijwerken()\"></label>\n        <label><span data-t=\"nr\">Intern nr</span><input id=\"nr\" maxlength=\"30\" data-ph=\"nietverplicht\" placeholder=\"Niet verplicht\" inputmode=\"numeric\"></label>\n      </div>\n      <p class=\"uitleg-naam\" data-t=\"naam_uitleg\">Je naam is verplicht, zodat we weten bij wie we terechtkunnen met vragen over je melding.</p>\n      <label><span data-t=\"tel\">GSM of intern telefoonnr, zodat we je kunnen bellen</span>\n        <input id=\"tel\" type=\"tel\" maxlength=\"30\" placeholder=\"Niet verplicht\" data-ph=\"nietverplicht\" autocomplete=\"tel\">\n      </label>\n    </section>\n\n    <p class=\"fout\" id=\"fout\"></p>\n    <button type=\"button\" class=\"send\" id=\"send\" disabled onclick=\"verstuur()\" data-t=\"versturen\">Versturen</button>\n    <p class=\"klein\" data-t=\"verplicht\">Velden met * zijn verplicht · geen app of login nodig</p>\n  </main>\n\n  <main id=\"klaar\" class=\"klaar\" hidden>\n    <svg width=\"88\" height=\"88\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><path d=\"M19 33l9 9 17-19\" fill=\"none\" stroke=\"#fff\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>\n    <h1 data-t=\"bedankt\">Bedankt!</h1>\n    <p class=\"sub\" id=\"klaar-tekst\" data-t=\"ontvangen\">Je melding is goed ontvangen.</p>\n  </main>\n\n  <footer class=\"voet\">\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n    <p data-t=\"voet\">Je melding gaat rechtstreeks naar het Sodexo cleaning-team</p>\n    <p class=\"privacy\"><a id=\"privacy-link\" href=\"<?= privacyUrl ?>\" data-basis=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\" data-t=\"privacy\">Privacyverklaring</a></p>\n  </footer>\n\n  <script>\n    var soort = null, probleem = null;\n    var AL = <?!= alGemeldJson ?>;\n    function $(id) { return document.getElementById(id); }\n\n    /* ---------- Twee talen: Nederlands en Frans ---------- */\n    var TXT = {\n      nl: {\n        soort_Sanitair: 'Sanitair blok', soort_Vergaderzaal: 'Vergaderzaal', soort_Bureau: 'Bureau',\n        gescand: 'Je scande de QR-code van', algemeld: 'Er is hier al iets gemeld',\n        opdehoogte: 'Het cleaning-team is op de hoogte en komt het oplossen:',\n        nietopnieuw: 'Je hoeft dit niet opnieuw te melden. Bedankt!', iets_anders_melden: 'Ik wil iets anders melden',\n        hoe: 'Hoe vind je het hier?', inorde: 'Alles in orde', probleem: 'Er is een probleem',\n        fijn: 'Fijn om te horen, bedankt!', positief: 'Iets positiefs kwijt? (niet verplicht)', ph_blij: 'Bv. altijd netjes, goed bezig!',\n        wat: 'Wat is er aan de hand?', opmerking: 'Opmerking (niet verplicht)', ph_prob: 'Bv. ook de vuilbak zit vol',\n        naam_uitleg: 'Je naam is verplicht, zodat we weten bij wie we terechtkunnen met vragen over je melding.', privacy: 'Privacyverklaring',\n        naam: 'Je naam *', verplicht_ph: 'Verplicht', nr: 'Intern nr', nietverplicht: 'Niet verplicht',\n        tel: 'GSM of intern telefoonnr, zodat we je kunnen bellen', versturen: 'Versturen',\n        verplicht: 'Velden met * zijn verplicht · geen app of login nodig',\n        bedankt: 'Bedankt!', ontvangen: 'Je melding is goed ontvangen.', bezig: 'Je melding wordt verstuurd…',\n        dubbel: 'Dit probleem is al gemeld en we zijn ermee bezig. Bedankt!',\n        voet: 'Je melding gaat rechtstreeks naar het Sodexo cleaning-team',\n        beschrijf: 'Beschrijf kort wat er aan de hand is.', mislukt: 'Versturen mislukt, probeer opnieuw.',\n        algemeld_kort: 'al gemeld', min: ' min geleden', uur: ' u geleden', dag: ' d geleden'\n      },\n      fr: {\n        soort_Sanitair: 'Bloc sanitaire', soort_Vergaderzaal: 'Salle de réunion', soort_Bureau: 'Bureau',\n        gescand: 'Vous avez scanné le code QR de', algemeld: 'Un problème a déjà été signalé ici',\n        opdehoogte: \"L'équipe de nettoyage est au courant et va le résoudre :\",\n        nietopnieuw: 'Inutile de le signaler à nouveau. Merci !', iets_anders_melden: 'Je veux signaler autre chose',\n        hoe: \"Comment trouvez-vous l'endroit ?\", inorde: 'Tout est en ordre', probleem: 'Il y a un problème',\n        fijn: 'Ravi de l\\'entendre, merci !', positief: 'Un mot positif ? (facultatif)', ph_blij: 'Ex. toujours propre, bon travail !',\n        wat: 'Quel est le problème ?', opmerking: 'Remarque (facultatif)', ph_prob: 'Ex. la poubelle est aussi pleine',\n        naam_uitleg: 'Votre nom est obligatoire, pour que nous sachions à qui nous adresser en cas de question sur votre signalement.', privacy: 'Déclaration de confidentialité',\n        naam: 'Votre nom *', verplicht_ph: 'Obligatoire', nr: 'N° interne', nietverplicht: 'Facultatif',\n        tel: 'GSM ou n° de téléphone interne, pour pouvoir vous rappeler', versturen: 'Envoyer',\n        verplicht: 'Les champs marqués * sont obligatoires · pas d\\'app ni de connexion nécessaire',\n        bedankt: 'Merci !', ontvangen: 'Votre signalement a bien été reçu.', bezig: 'Envoi de votre signalement…',\n        dubbel: 'Ce problème a déjà été signalé et nous nous en occupons. Merci !',\n        voet: \"Votre signalement est envoyé directement à l'équipe de nettoyage Sodexo\",\n        beschrijf: 'Décrivez brièvement le problème.', mislukt: \"L'envoi a échoué, veuillez réessayer.\",\n        algemeld_kort: 'déjà signalé', min: ' min', uur: ' h', dag: ' j', geleden_voor: 'il y a '\n      },\n      en: {\n        soort_Sanitair: 'Restroom', soort_Vergaderzaal: 'Meeting room', soort_Bureau: 'Office',\n        gescand: 'You scanned the QR code of', algemeld: 'Something has already been reported here',\n        opdehoogte: 'The cleaning team knows about it and will fix it:',\n        nietopnieuw: 'No need to report it again. Thank you!', iets_anders_melden: 'I want to report something else',\n        hoe: 'How do you find it here?', inorde: 'All good', probleem: 'There is a problem',\n        fijn: 'Glad to hear it, thank you!', positief: 'Anything positive to share? (optional)', ph_blij: 'E.g. always clean, great job!',\n        wat: \"What's wrong?\", opmerking: 'Comment (optional)', ph_prob: 'E.g. the bin is full too',\n        naam_uitleg: 'Your name is required so we know whom to contact with questions about your report.', privacy: 'Privacy statement',\n        naam: 'Your name *', verplicht_ph: 'Required', nr: 'Staff no.', nietverplicht: 'Optional',\n        tel: 'Mobile or internal phone no., so we can call you', versturen: 'Send',\n        verplicht: 'Fields marked * are required · no app or login needed',\n        bedankt: 'Thank you!', ontvangen: 'Your report has been received.', bezig: 'Sending your report…',\n        dubbel: 'This problem has already been reported and we are on it. Thank you!',\n        voet: 'Your report goes straight to the Sodexo cleaning team',\n        beschrijf: 'Briefly describe the problem.', mislukt: 'Sending failed, please try again.',\n        algemeld_kort: 'already reported', min: ' min ago', uur: ' h ago', dag: ' d ago'\n      }\n    };\n    // Standaardkeuzes vertalen; zelf toegevoegde keuzes blijven zoals ze getypt zijn\n    var KEUZES_FR = {\n      'Zeep op': 'Plus de savon', 'Handdoekrol op': \"Plus d'essuie-mains\", 'WC-papier op': 'Plus de papier toilette',\n      'Vuil': 'Sale', 'Iets anders': 'Autre chose', 'Niet opgeruimd': 'Pas rangé', 'Vuilbak vol': 'Poubelle pleine',\n      'Tafel niet proper': 'Table pas propre', 'Vloer vuil': 'Sol sale', 'Bureau stoffig': 'Bureau poussiéreux',\n      'Ramen vuil': 'Fenêtres sales', 'Toilet verstopt': 'Toilette bouchée', 'Lavabo verstopt': 'Lavabo bouché',\n      'Lek': 'Fuite', 'Geurhinder': 'Mauvaise odeur'\n    };\n    var KEUZES_EN = {\n      'Zeep op': 'Out of soap', 'Handdoekrol op': 'Out of paper towels', 'WC-papier op': 'Out of toilet paper',\n      'Vuil': 'Dirty', 'Iets anders': 'Something else', 'Niet opgeruimd': 'Not tidied up', 'Vuilbak vol': 'Bin full',\n      'Tafel niet proper': 'Table not clean', 'Vloer vuil': 'Floor dirty', 'Bureau stoffig': 'Desk dusty',\n      'Ramen vuil': 'Windows dirty', 'Toilet verstopt': 'Toilet blocked', 'Lavabo verstopt': 'Sink blocked',\n      'Lek': 'Leak', 'Geurhinder': 'Bad smell'\n    };\n    var FOUT_EN = {\n      'Vul je naam in.': 'Please enter your name.', 'Kies wat er aan de hand is.': \"Choose what's wrong.\",\n      'Beschrijf kort wat er aan de hand is.': 'Briefly describe the problem.',\n      'Deze QR-code is niet meer geldig.': 'This QR code is no longer valid.'\n    };\n    // Foutmeldingen van de server\n    var FOUT_FR = {\n      'Vul je naam in.': 'Veuillez indiquer votre nom.', 'Kies wat er aan de hand is.': 'Choisissez le problème.',\n      'Beschrijf kort wat er aan de hand is.': 'Décrivez brièvement le problème.',\n      'Deze QR-code is niet meer geldig.': \"Ce code QR n'est plus valable.\"\n    };\n    var taal = '';\n    try { taal = localStorage.getItem('taal') || ''; } catch (e) { }\n    if (!TXT[taal]) taal = /^fr/i.test(navigator.language || '') ? 'fr' : (/^en/i.test(navigator.language || '') ? 'en' : 'nl');\n    function T(k) { return (TXT[taal] && TXT[taal][k]) || TXT.nl[k] || ''; }\n    function keuze(p) { var d = taal === 'fr' ? KEUZES_FR : (taal === 'en' ? KEUZES_EN : {}); return d[p] || p; }\n    function fout(m) { m = String(m || '').replace(/^Error:\\s*/, ''); var d = taal === 'fr' ? FOUT_FR : (taal === 'en' ? FOUT_EN : {}); return d[m] || m; }\n    function zetTaal(t) {\n      taal = t;\n      try { localStorage.setItem('taal', t); } catch (e) { }\n      document.documentElement.lang = t;\n      document.title = { nl: 'Melding', fr: 'Signalement', en: 'Report' }[t] + ' – Cleaning';\n      var pl = document.getElementById('privacy-link'); if (pl) pl.href = pl.getAttribute('data-basis') + '&taal=' + t;\n      $('t-nl').classList.toggle('aan', t === 'nl');\n      $('t-fr').classList.toggle('aan', t === 'fr');\n      $('t-en').classList.toggle('aan', t === 'en');\n      var a = document.querySelectorAll('[data-t]');\n      for (var i = 0; i < a.length; i++) { var w = T(a[i].getAttribute('data-t')); if (w) a[i].textContent = w; }\n      var b = document.querySelectorAll('[data-ph]');\n      for (var j = 0; j < b.length; j++) b[j].placeholder = T(b[j].getAttribute('data-ph'));\n      var c = document.querySelectorAll('.chip');\n      for (var k = 0; k < c.length; k++) {\n        c[k].querySelector('.pt').textContent = keuze(c[k].getAttribute('data-p'));\n        var kl = c[k].querySelector('.klein2'); if (kl) kl.textContent = T('algemeld_kort');\n      }\n      if ($('gemeld-lijst')) tekenGemeld();\n      if ($('fout').textContent) $('fout').textContent = '';\n    }\n\n    function geleden(ms) {\n      var m = Math.max(1, Math.round((Date.now() - ms) / 60000));\n      var s = m < 60 ? m + T('min') : (m < 1440 ? Math.round(m / 60) + T('uur') : Math.round(m / 1440) + T('dag'));\n      return (TXT[taal].geleden_voor || '') + s;\n    }\n    function tekenGemeld() {\n      $('gemeld-lijst').innerHTML = '';\n      AL.forEach(function (a) {\n        var li = document.createElement('li');\n        li.textContent = keuze(a.probleem) + ' ';\n        var sp = document.createElement('span'); sp.textContent = '(' + geleden(a.tijd) + ')'; li.appendChild(sp);\n        $('gemeld-lijst').appendChild(li);\n      });\n    }\n    if (AL.length && $('gemeld-lijst')) {\n      // vakken van al gemelde problemen markeren\n      var chips = document.querySelectorAll('.chip');\n      for (var c = 0; c < chips.length; c++) {\n        var p = chips[c].getAttribute('data-p');\n        if (p !== 'Iets anders' && AL.some(function (a) { return a.probleem === p; })) {\n          chips[c].classList.add('gemeld');\n          var k = document.createElement('span'); k.className = 'klein2'; k.textContent = T('algemeld_kort'); chips[c].appendChild(k);\n        }\n      }\n    }\n    zetTaal(taal);\n\n    function verderMelden() { $('gemeld').hidden = true; $('formulier').hidden = false; window.scrollTo(0, 0); }\n\n    function kies(s) {\n      soort = s;\n      $('b-blij').classList.toggle('on', s === 'Blij');\n      $('b-prob').classList.toggle('on', s === 'Probleem');\n      $('s-blij').hidden = s !== 'Blij';\n      $('s-prob').hidden = s !== 'Probleem';\n      $('s-pers').hidden = false;\n      bijwerken();\n    }\n\n    function kiesProbleem(el) {\n      probleem = el.getAttribute('data-p');\n      var chips = document.querySelectorAll('.chip');\n      for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('on', chips[i] === el);\n      bijwerken();\n    }\n\n    function bijwerken() {\n      var naamOk = $('naam') && $('naam').value.trim().length > 0;\n      $('send').disabled = !naamOk || !(soort === 'Blij' || (soort === 'Probleem' && probleem));\n      $('fout').textContent = '';\n    }\n\n    function verstuur() {\n      var knop = $('send');\n      var opm = soort === 'Blij' ? $('opm-blij').value : $('opm-prob').value;\n      if (soort === 'Probleem' && probleem === 'Iets anders' && !opm.trim()) {\n        $('fout').textContent = T('beschrijf');\n        return;\n      }\n      knop.disabled = true;\n      // Meteen bedanken; het versturen loopt op de achtergrond verder\n      $('klaar-tekst').textContent = T('bezig');\n      $('formulier').hidden = true;\n      $('klaar').hidden = false;\n      window.scrollTo(0, 0);\n      google.script.run\n        .withSuccessHandler(function (res) {\n          $('klaar-tekst').textContent = T((res && res.dubbel) ? 'dubbel' : 'ontvangen');\n        })\n        .withFailureHandler(function (e) {\n          $('klaar').hidden = true;\n          $('formulier').hidden = false;\n          $('fout').textContent = (e && e.message) ? fout(e.message) : T('mislukt');\n          knop.disabled = false;\n          knop.textContent = T('versturen');\n        })\n        .verstuurMelding({\n          locId: document.body.getAttribute('data-loc'),\n          soort: soort,\n          probleem: soort === 'Probleem' ? probleem : '',\n          opmerking: soort === 'Blij' ? $('opm-blij').value : $('opm-prob').value,\n          naam: $('naam').value,\n          nr: $('nr').value,\n          tel: $('tel').value,\n          taal: taal\n        });\n    }\n  </script>\n<? } ?>\n</body>\n</html>\n";

/* ---------- Registratiepagina en dashboard (HTML, bron in de map bron/) ---------- */
var REG_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\n  header { background: #fff; padding: 20px 20px 16px; border-top: 6px solid #C62828; border-bottom: 1px solid #E3E6EA; }\n  header img { height: 34px; display: block; margin-bottom: 10px; }\n  .titel { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #C62828; }\n  h1 { margin: 4px 0 0; font-size: 21px; }\n  .sub { margin: 4px 0 0; font-size: 13px; color: #56606B; }\n  main { padding: 18px 20px 28px; max-width: 520px; margin: 0 auto; }\n  label.naam { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\n  input { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-size: 16px; font-family: inherit; width: 100%; height: 48px; }\n  h2 { margin: 22px 0 4px; font-size: 15px; }\n  .uitleg { margin: 0 0 10px; font-size: 12px; color: #56606B; }\n  .vakken { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }\n  .vak { min-height: 92px; border-radius: 14px; border: 1px solid #D5D9DE; background: #fff; display: flex; flex-direction: column;\n         align-items: center; justify-content: center; gap: 6px; font-weight: 600; font-size: 13px; font-family: inherit; color: #17202A;\n         cursor: pointer; text-align: center; padding: 8px 4px; position: relative; }\n  .vak .ico { font-size: 28px; line-height: 1; }\n  .vak.on { border: 2px solid #0F766E; background: #F0FDFA; color: #0F766E; }\n  .vak.on::after { content: \"✓\"; position: absolute; top: 6px; right: 8px; width: 20px; height: 20px; border-radius: 50%;\n                   background: #0F766E; color: #fff; font-size: 13px; line-height: 20px; }\n  .fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 14px 0 0; }\n  .send { margin-top: 10px; width: 100%; height: 54px; border: none; border-radius: 14px; background: #0F766E; color: #fff;\n          font-weight: 600; font-size: 16px; font-family: inherit; cursor: pointer; }\n  .send:disabled { background: #9AA3AD; }\n  .klein { text-align: center; font-size: 12px; color: #56606B; margin: 8px 0 0; }\n  .uitleg-naam { font-size: 12px; color: #56606B; margin: 6px 0 0; }\n  .privacy a { color: #56606B; }\n  .klaar { text-align: center; padding-top: 36px; }\n  .klaar ul { list-style: none; padding: 0; margin: 14px 0 0; font-size: 15px; }\n  .klaar li { margin: 4px 0; }\n  .opnieuw { margin-top: 22px; background: #fff; color: #0F766E; border: 1px solid #0F766E; }\n  [hidden] { display: none !important; }\n  header { position: relative; }\n  .taal { position: absolute; top: 14px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #C62828; color: #fff; }\n</style>\n</head>\n<body data-loc=\"<?= locId ?>\">\n<? if (!geldig) { ?>\n  <main class=\"klaar\">\n    <h1>Deze QR-code is niet meer geldig</h1>\n    <p class=\"sub\">Laat het weten aan je verantwoordelijke.</p>\n    <h1 style=\"margin-top:28px\">Ce code QR n'est plus valable</h1>\n    <p class=\"sub\">Veuillez prévenir votre responsable.</p>\n    <h1 style=\"margin-top:28px\">This QR code is no longer valid</h1>\n    <p class=\"sub\">Please let your supervisor know.</p>\n  </main>\n<? } else { ?>\n  <header>\n    <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n      <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n      <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n      <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n    </div>\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n    <p class=\"titel\" data-t=\"titel\">Registratie Sodexo</p>\n    <h1><?= locNaam ?></h1>\n    <p class=\"sub\" id=\"nu\"></p>\n  </header>\n\n  <main id=\"formulier\">\n    <label class=\"naam\"><span data-t=\"naam\">Je naam *</span>\n      <input id=\"naam\" maxlength=\"80\" data-ph=\"naam_ph\" placeholder=\"Voornaam en naam\" autocomplete=\"name\" oninput=\"bijwerken()\">\n    </label>\n    <p class=\"uitleg-naam\" data-t=\"naam_uitleg\">Je naam is verplicht, zodat we weten wie wat gedaan heeft. Hij wordt ook op deze gsm onthouden.</p>\n\n    <h2 data-t=\"aangevuld\">Aangevuld</h2>\n    <p class=\"uitleg\" data-t=\"uitleg\">Enkel aankruisen indien aangevuld</p>\n    <div class=\"vakken\">\n      <? for (var i = 0; i < taken.length; i++) { if (taken[i].groep !== 'aangevuld') continue; ?>\n        <button type=\"button\" class=\"vak\" data-k=\"<?= taken[i].k ?>\" onclick=\"wissel(this)\"><span class=\"ico\"><?= taken[i].ico ?></span><span class=\"tk\" data-t=\"taak_<?= taken[i].k ?>\"><?= taken[i].kort ?></span></button>\n      <? } ?>\n    </div>\n\n    <h2 data-t=\"gereinigd\">Gereinigd</h2>\n    <div class=\"vakken\">\n      <? for (var i = 0; i < taken.length; i++) { if (taken[i].groep !== 'gereinigd') continue; ?>\n        <button type=\"button\" class=\"vak\" data-k=\"<?= taken[i].k ?>\" onclick=\"wissel(this)\"><span class=\"ico\"><?= taken[i].ico ?></span><span class=\"tk\" data-t=\"taak_<?= taken[i].k ?>\"><?= taken[i].kort ?></span></button>\n      <? } ?>\n    </div>\n\n    <p class=\"fout\" id=\"fout\"></p>\n    <button type=\"button\" class=\"send\" id=\"send\" disabled onclick=\"verstuur()\" data-t=\"registreren\">Registreren</button>\n    <p class=\"klein\" data-t=\"auto\">Datum en uur worden automatisch ingevuld</p>\n    <p class=\"klein privacy\"><a id=\"privacy-link\" href=\"<?= privacyUrl ?>\" data-basis=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\" data-t=\"privacy\">Privacyverklaring</a></p>\n  </main>\n\n  <main id=\"klaar\" class=\"klaar\" hidden>\n    <svg width=\"84\" height=\"84\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><path d=\"M19 33l9 9 17-19\" fill=\"none\" stroke=\"#fff\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>\n    <h1 id=\"klaar-titel\">Geregistreerd</h1>\n    <p class=\"sub\" id=\"klaar-tekst\">Bezig met opslaan…</p>\n    <ul id=\"klaar-lijst\"></ul>\n    <button type=\"button\" class=\"send opnieuw\" onclick=\"opnieuw()\" data-t=\"nieuw\">Nieuwe registratie</button>\n  </main>\n\n  <script>\n    function $(id) { return document.getElementById(id); }\n\n    /* ---------- Drie talen: Nederlands, Frans en Engels (opgeslagen wordt altijd in het Nederlands) ---------- */\n    var TXT = {\n      nl: { naam_uitleg: 'Je naam is verplicht, zodat we weten wie wat gedaan heeft. Hij wordt ook op deze gsm onthouden.', privacy: 'Privacyverklaring',\n        titel: 'Registratie Sodexo', naam: 'Je naam *', naam_ph: 'Voornaam en naam', aangevuld: 'Aangevuld',\n        uitleg: 'Enkel aankruisen indien aangevuld', gereinigd: 'Gereinigd', registreren: 'Registreren',\n        auto: 'Datum en uur worden automatisch ingevuld', nieuw: 'Nieuwe registratie',\n        taak_handpapier: 'Handpapier', taak_zeep: 'Zeep', taak_toiletpapier: 'Toiletpapier',\n        taak_sanitair: 'Sanitair / douche', taak_vloer: 'Vloer', taak_wekelijks: '1x per week',\n        om: 'Geregistreerd om {u}', bezig: 'Bezig met opslaan…', bedankt: 'Bedankt, {n}! Goed opgeslagen.',\n        opgelost1: '1 melding op deze plaats staat nu op opgelost.', opgelostN: '{x} meldingen op deze plaats staan nu op opgelost.',\n        mislukt: 'Opslaan mislukt, probeer opnieuw.', locale: 'nl-BE' },\n      fr: { naam_uitleg: 'Votre nom est obligatoire, pour savoir qui a fait quoi. Il est aussi mémorisé sur ce GSM.', privacy: 'Déclaration de confidentialité',\n        titel: 'Enregistrement Sodexo', naam: 'Votre nom *', naam_ph: 'Prénom et nom', aangevuld: 'Réapprovisionné',\n        uitleg: 'Cochez uniquement si réapprovisionné', gereinigd: 'Nettoyé', registreren: 'Enregistrer',\n        auto: \"La date et l'heure sont remplies automatiquement\", nieuw: 'Nouvel enregistrement',\n        taak_handpapier: 'Essuie-mains', taak_zeep: 'Savon', taak_toiletpapier: 'Papier toilette',\n        taak_sanitair: 'Sanitaires / douche', taak_vloer: 'Sol', taak_wekelijks: '1x par semaine',\n        om: 'Enregistré à {u}', bezig: 'Enregistrement en cours…', bedankt: 'Merci, {n} ! Bien enregistré.',\n        opgelost1: '1 signalement à cet endroit est maintenant résolu.', opgelostN: '{x} signalements à cet endroit sont maintenant résolus.',\n        mislukt: \"L'enregistrement a échoué, veuillez réessayer.\", locale: 'fr-BE' },\n      en: { naam_uitleg: 'Your name is required so we know who did what. It is also remembered on this phone.', privacy: 'Privacy statement',\n        titel: 'Sodexo registration', naam: 'Your name *', naam_ph: 'First and last name', aangevuld: 'Refilled',\n        uitleg: 'Only tick if refilled', gereinigd: 'Cleaned', registreren: 'Register',\n        auto: 'Date and time are filled in automatically', nieuw: 'New registration',\n        taak_handpapier: 'Paper towels', taak_zeep: 'Soap', taak_toiletpapier: 'Toilet paper',\n        taak_sanitair: 'Toilets / shower', taak_vloer: 'Floor', taak_wekelijks: 'Weekly',\n        om: 'Registered at {u}', bezig: 'Saving…', bedankt: 'Thank you, {n}! Saved.',\n        opgelost1: '1 report at this location is now marked as solved.', opgelostN: '{x} reports at this location are now marked as solved.',\n        mislukt: 'Saving failed, please try again.', locale: 'en-GB' }\n    };\n    var FOUTEN = {\n      fr: { 'Vul je naam in.': 'Veuillez indiquer votre nom.', 'Deze QR-code is niet meer geldig.': \"Ce code QR n'est plus valable.\" },\n      en: { 'Vul je naam in.': 'Please enter your name.', 'Deze QR-code is niet meer geldig.': 'This QR code is no longer valid.' }\n    };\n    var taal = '';\n    try { taal = localStorage.getItem('taal') || ''; } catch (e) { }\n    if (!TXT[taal]) taal = /^fr/i.test(navigator.language || '') ? 'fr' : (/^en/i.test(navigator.language || '') ? 'en' : 'nl');\n    function T(k, x) { return (TXT[taal][k] || TXT.nl[k] || '').replace('{u}', x).replace('{n}', x).replace('{x}', x); }\n    function zetTaal(t) {\n      taal = t;\n      try { localStorage.setItem('taal', t); } catch (e) { }\n      document.documentElement.lang = t;\n      ['nl', 'fr', 'en'].forEach(function (x) { $('t-' + x).classList.toggle('aan', x === t); });\n      var pl = document.getElementById('privacy-link'); if (pl) pl.href = pl.getAttribute('data-basis') + '&taal=' + t;\n      var a = document.querySelectorAll('[data-t]');\n      for (var i = 0; i < a.length; i++) { var w = T(a[i].getAttribute('data-t')); if (w) a[i].textContent = w; }\n      var b = document.querySelectorAll('[data-ph]');\n      for (var j = 0; j < b.length; j++) b[j].placeholder = T(b[j].getAttribute('data-ph'));\n      $('nu').textContent = datum(new Date()) + ' · ' + tijd(new Date());\n      $('fout').textContent = '';\n    }\n\n    function tijd(d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }\n    function datum(d) { return d.toLocaleDateString(T('locale'), { weekday: 'long', day: 'numeric', month: 'long' }); }\n    zetTaal(taal);\n\n    try { $('naam').value = localStorage.getItem('sodexoNaam') || ''; } catch (e) { }\n\n    function gekozen() {\n      var r = [];\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) r.push(v[i].getAttribute('data-k'));\n      return r;\n    }\n    function wissel(el) { el.classList.toggle('on'); bijwerken(); }\n    function bijwerken() {\n      $('send').disabled = !$('naam').value.trim() || !gekozen().length;\n      $('fout').textContent = '';\n    }\n    bijwerken();\n\n    function verstuur() {\n      var naam = $('naam').value.trim();\n      var taken = gekozen();\n      try { localStorage.setItem('sodexoNaam', naam); } catch (e) { }\n      $('send').disabled = true;\n      var lijst = $('klaar-lijst');\n      lijst.innerHTML = '';\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) {\n        var li = document.createElement('li');\n        li.textContent = '✓ ' + v[i].textContent.trim();\n        lijst.appendChild(li);\n      }\n      $('klaar-titel').textContent = T('om', tijd(new Date()));\n      $('klaar-tekst').textContent = T('bezig');\n      $('formulier').hidden = true;\n      $('klaar').hidden = false;\n      window.scrollTo(0, 0);\n      google.script.run\n        .withSuccessHandler(function (res) {\n          var t = T('bedankt', naam.split(' ')[0]);\n          if (res && res.opgelost) t += ' ' + (res.opgelost === 1 ? T('opgelost1') : T('opgelostN', res.opgelost));\n          $('klaar-tekst').textContent = t;\n        })\n        .withFailureHandler(function (e) {\n          $('klaar').hidden = true;\n          $('formulier').hidden = false;\n          var fm = String((e && e.message) || '').replace(/^Error:\\s*/, ''); $('fout').textContent = fm ? ((FOUTEN[taal] && FOUTEN[taal][fm]) || fm) : T('mislukt');\n          bijwerken();\n        })\n        .verstuurRegistratie({ locId: document.body.getAttribute('data-loc'), naam: naam, taken: taken });\n    }\n\n    function opnieuw() {\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) v[i].classList.remove('on');\n      $('nu').textContent = datum(new Date()) + ' · ' + tijd(new Date());\n      $('klaar').hidden = true;\n      $('formulier').hidden = false;\n      bijwerken();\n    }\n  </script>\n<? } ?>\n</body>\n</html>\n";
var DASH_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F3F5F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; font-size: 14px; }\n  header { background: #0B6E78; color: #fff; padding: 16px 24px; display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }\n  header h1 { margin: 0; font-size: 20px; flex: 1; }\n  header .bij { font-size: 12px; opacity: .85; }\n  header img { height: 30px; background: #fff; border-radius: 6px; padding: 3px 8px; }\n  .balk { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; padding: 14px 24px 0; }\n  .week { display: flex; align-items: center; gap: 6px; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; padding: 3px; }\n  .week b { min-width: 230px; text-align: center; font-size: 15px; }\n  .week button, .nu { height: 32px; border: none; border-radius: 8px; background: #F0F2F4; font: inherit; font-weight: 600; cursor: pointer; padding: 0 12px; }\n  .week button:disabled { opacity: .35; cursor: default; }\n  .nu { background: #0B6E78; color: #fff; height: 38px; }\n  select, input { height: 38px; border: 1px solid #D5D9DE; border-radius: 10px; padding: 0 10px; font: inherit; background: #fff; }\n  input { min-width: 220px; }\n  .wrap { padding: 14px 24px 32px; display: grid; gap: 16px; }\n  .kaart { background: #fff; border-radius: 14px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(0,0,0,.06); overflow-x: auto; }\n  .kaart h2 { margin: 0 0 4px; font-size: 17px; display: flex; align-items: center; gap: 10px; }\n  .kaart .tel { font-size: 13px; color: #56606B; font-weight: 400; }\n  .kaart .uitleg { margin: 0 0 10px; color: #56606B; font-size: 12px; }\n  .stip { width: 12px; height: 12px; border-radius: 50%; display: inline-block; }\n  table { border-collapse: collapse; width: 100%; }\n  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #EEF0F2; vertical-align: top; white-space: nowrap; }\n  th { font-size: 12px; color: #56606B; font-weight: 600; background: #FAFBFC; }\n  td.v, th.v { text-align: center; }\n  td.v { color: #0F766E; font-weight: 700; font-size: 16px; }\n  td.lang { white-space: normal; min-width: 180px; }\n  tr.dag td { background: #F6F8F9; font-weight: 700; color: #0B6E78; font-size: 13px; padding-top: 10px; }\n  .pil { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }\n  .open { background: #FFEDD5; color: #9A3412; }\n  .ok { background: #DCFCE7; color: #166534; }\n  .blij { background: #E0F2FE; color: #075985; }\n  .leeg { color: #56606B; padding: 10px 0; margin: 0; }\n  .loginwrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }\n  .login { background: #fff; border-radius: 18px; padding: 28px 26px; width: 100%; max-width: 380px; box-shadow: 0 4px 24px rgba(0,0,0,.08); display: grid; gap: 12px; }\n  .login img { height: 34px; justify-self: center; }\n  .login h2 { margin: 4px 0 0; text-align: center; font-size: 20px; }\n  .login p { margin: 0; text-align: center; color: #56606B; font-size: 13px; }\n  .login input { width: 100%; height: 46px; font-size: 15px; }\n  .login .knop { height: 48px; border: none; border-radius: 12px; background: #0B6E78; color: #fff; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n  .login .knop:disabled { background: #9AA3AD; }\n  .login a { color: #0B6E78; font-size: 13px; text-align: center; cursor: pointer; text-decoration: underline; }\n  .login .fout { color: #B42318; font-weight: 600; font-size: 13px; text-align: center; min-height: 1em; }\n  .wie { font-size: 12px; opacity: .9; }\n  .wie a { color: #fff; cursor: pointer; text-decoration: underline; margin-left: 6px; }\n  [hidden] { display: none !important; }\n  .schakel { display: flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; height: 38px; padding: 0 12px; }\n  .schakel input { position: absolute; opacity: 0; width: 1px; height: 1px; }\n  .schakel .sl { width: 38px; height: 22px; border-radius: 11px; background: #C9CED3; position: relative; transition: background .15s; }\n  .schakel .sl::after { content: \"\"; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: left .15s; }\n  .schakel input:checked + .sl { background: #C62828; }\n  .schakel input:checked + .sl::after { left: 19px; }\n  .schakel input:focus-visible + .sl { outline: 2px solid #0B6E78; outline-offset: 2px; }\n  .tabs { display: flex; gap: 4px; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; padding: 3px; }\n  .tabs button { height: 32px; border: none; border-radius: 8px; background: transparent; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; color: #56606B; }\n  .tabs button.aan { background: #0B6E78; color: #fff; }\n  .qrgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }\n  .qr { border: 2px solid var(--k); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; background: #fff; }\n  .qr .kop { background: var(--k); color: #fff; font-weight: 700; font-size: 13px; padding: 6px 10px; }\n  .qr canvas { width: 160px; height: 160px; margin: 12px auto 4px; image-rendering: pixelated; }\n  .qr .nm { font-weight: 600; text-align: center; padding: 0 10px; min-height: 36px; }\n  .qr .knoppen { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 10px; }\n  .qr .knoppen button, .qr .knoppen a { height: 34px; border-radius: 8px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; color: #17202A; display: flex; align-items: center; justify-content: center; text-decoration: none; }\n  .qr .knoppen .hoofd { background: var(--k); color: #fff; border-color: var(--k); grid-column: 1 / -1; }\n  .groep { margin: 6px 0 10px; font-size: 16px; display: flex; align-items: center; gap: 8px; }\n  .gekopieerd { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); background: #17202A; color: #fff; padding: 10px 16px; border-radius: 10px; font-weight: 600; }\n  .qr .kop { display: flex; align-items: center; gap: 8px; }\n  .qr .kop input { width: 18px; height: 18px; min-width: 0; padding: 0; accent-color: #fff; margin: 0; flex: none; }\n  .qrbalk { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }\n  .qrbalk button { height: 38px; border-radius: 10px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; }\n  .qrbalk .hoofd { background: #0B6E78; color: #fff; border-color: #0B6E78; }\n  .qr .knoppen .rood { color: #B42318; grid-column: 1 / -1; }\n  .modal { position: fixed; inset: 0; background: rgba(23,32,42,.45); display: flex; align-items: flex-start; justify-content: center; padding: 30px 14px; overflow-y: auto; z-index: 10; }\n  .venster { background: #fff; border-radius: 16px; width: 100%; max-width: 520px; padding: 20px 22px; display: grid; gap: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.2); }\n  .venster h3 { margin: 0; font-size: 18px; }\n  .venster label { font-weight: 600; font-size: 13px; margin-top: 4px; }\n  .venster input { width: 100%; min-width: 0; }\n  .chips { display: flex; flex-wrap: wrap; gap: 6px; }\n  .chips button { height: 34px; border-radius: 999px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-size: 13px; font-weight: 600; padding: 0 14px; cursor: pointer; }\n  .chips button.aan { background: var(--k, #0B6E78); border-color: var(--k, #0B6E78); color: #fff; }\n  .voorbeeld { background: #F3F5F7; border-radius: 10px; padding: 10px 12px; font-weight: 700; }\n  .voorbeeld small { display: block; font-weight: 400; color: #56606B; font-size: 12px; }\n  .vknoppen { display: flex; gap: 8px; justify-content: flex-end; margin-top: 6px; }\n  .vknoppen button { height: 40px; border-radius: 10px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-weight: 600; padding: 0 16px; cursor: pointer; }\n  .vknoppen .hoofd { background: #0B6E78; color: #fff; border-color: #0B6E78; }\n  .vknoppen .weg { background: #B42318; color: #fff; border-color: #B42318; }\n  .vknoppen button:disabled { opacity: .5; cursor: default; }\n  .koppel { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 13px; cursor: pointer; }\n  .koppel input { width: 18px; height: 18px; min-width: 0; padding: 0; accent-color: #C62828; }\n  .naamuitleg { font-size: 12px; color: #56606B; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: -4px; }\n  .naamuitleg button { border: none; background: none; color: #0B6E78; font: inherit; font-weight: 600; text-decoration: underline; cursor: pointer; padding: 0; }\n  .vfout { color: #B42318; font-weight: 600; font-size: 13px; min-height: 1em; }\n  .yp { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-top: 6px; }\n  .yp img { height: 46px; border-radius: 8px; }\n  .yp span, .voet span { font-size: 11px; color: #56606B; text-align: center; }\n  .voet { display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap; padding: 10px 24px 28px; }\n  .voet img { height: 40px; border-radius: 8px; }\n  #afdruk { display: none; }\n  .uitn { background: #E6F4F1; border-radius: 12px; padding: 10px 12px; font-size: 13px; text-align: center; color: #0B4F56; }\n  .uitn.fout { background: #FEF3F2; color: #B42318; }\n  .bkaart h2 { flex-wrap: wrap; }\n  .bkaart h2 .klein, .klein { font-size: 13px; font-weight: 600; color: #0B6E78; background: none; border: none; cursor: pointer; text-decoration: underline; padding: 0; font-family: inherit; }\n  .rij { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }\n  .rij input { min-width: 0; width: 160px; }\n  .rij button, .bknop { height: 38px; border-radius: 10px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; }\n  .bknop.hoofd, .rij button.hoofd { background: #0B6E78; color: #fff; border-color: #0B6E78; }\n  .bknop.rood { color: #B42318; }\n  .bknop.mini { height: 30px; padding: 0 10px; font-size: 12px; }\n  .sub { margin: 14px 0 4px; font-size: 14px; color: #56606B; }\n  .code { font-family: ui-monospace, Menlo, monospace; font-weight: 700; background: #F0F2F4; padding: 2px 8px; border-radius: 6px; }\n  .linkvak { background: #F3F5F7; border-radius: 10px; padding: 10px 12px; font-size: 12px; word-break: break-all; }\n  @media print {\n    @page { size: A4; margin: 0; }\n    body { background: #fff; }\n    body.drukken > *:not(#afdruk) { display: none !important; }\n    body.drukken #afdruk { display: block; }\n    #afdruk .blad { width: 210mm; height: 297mm; position: relative; page-break-after: always; break-after: page; }\n    #afdruk .blad:last-child { page-break-after: auto; break-after: auto; }\n    #afdruk .lijn { position: absolute; left: 0; right: 0; top: 148.5mm; border-top: 0.3mm dashed #999; }\n    #afdruk img { position: absolute; left: 50%; transform: translateX(-50%); width: 99mm; height: 140mm; }\n    #afdruk img.b1 { top: 4mm; } #afdruk img.b2 { top: 153mm; }\n    header, .balk, .voet { display: none; } .kaart { box-shadow: none; }\n  }\n</style>\n</head>\n<body>\n  <div class=\"loginwrap\" id=\"loginscherm\">\n    <div class=\"login\">\n      <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n      <h2>Cleaning Melding · Dashboard</h2>\n      <p id=\"loginuitleg\">Log in met je account van de app (e-mail en wachtwoord)</p>\n      <div class=\"uitn\" id=\"uitn\" hidden></div>\n      <input id=\"naamnieuw\" placeholder=\"Voornaam en naam\" autocomplete=\"name\" hidden>\n      <input id=\"email\" type=\"email\" placeholder=\"E-mailadres\" autocomplete=\"username\">\n      <input id=\"ww\" type=\"password\" placeholder=\"Wachtwoord\" autocomplete=\"current-password\" onkeydown=\"if (event.key === 'Enter') login()\">\n      <div class=\"fout\" id=\"loginfout\"></div>\n      <button type=\"button\" class=\"knop\" id=\"loginknop\" onclick=\"login()\">Inloggen</button>\n      <a href=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\">Privacyverklaring</a>\n      <a id=\"wisselnieuw\" onclick=\"wisselNieuw()\" hidden>Nog geen account? Account aanmaken</a>\n      <a onclick=\"vergeten()\">Wachtwoord vergeten of log je in de app in met Google?</a>\n      <div class=\"yp\"><img src=\"<?= ypLogo ?>\" alt=\"YP Software Solutions\"><span>Een app van YP Software Solutions</span></div>\n    </div>\n  </div>\n\n  <div id=\"dashboard\" hidden>\n  <header>\n    <h1>Cleaning Melding · Dashboard</h1>\n    <div class=\"bij\" id=\"bij\"></div>\n    <div class=\"wie\"><span id=\"wie\"></span><a onclick=\"uitloggen()\">Uitloggen</a></div>\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n  </header>\n  <div class=\"balk\">\n    <div class=\"tabs\" id=\"tabs\">\n      <button type=\"button\" id=\"tab-m\" class=\"aan\" onclick=\"toonTab('m')\">Overzicht</button>\n      <button type=\"button\" id=\"tab-q\" onclick=\"toonTab('q')\">QR-codes</button>\n      <button type=\"button\" id=\"tab-b\" onclick=\"toonTab('b')\" hidden>Bedrijven</button>\n    </div>\n    <div class=\"week\">\n      <button type=\"button\" onclick=\"gaNaar(-7)\" title=\"Vorige week\">◀</button>\n      <b id=\"weektitel\"></b>\n      <button type=\"button\" id=\"volgende\" onclick=\"gaNaar(7)\" title=\"Volgende week\">▶</button>\n    </div>\n    <button type=\"button\" class=\"nu\" id=\"deze\" onclick=\"gaNaar(0, true)\">Deze week</button>\n    <select id=\"loc\" onchange=\"teken()\"><option value=\"\">Alle locaties</option></select>\n    <input id=\"zoek\" placeholder=\"Zoek op naam of opmerking…\" oninput=\"teken()\">\n  </div>\n  <div class=\"wrap\" id=\"qrwrap\" hidden>\n    <div class=\"kaart\">\n      <h2>QR-codes</h2>\n      <p class=\"uitleg\">Alleen jij als beheerder ziet dit tabblad. Maak hier QR-codes aan, wijzig of verwijder ze, download de sticker of deel de link. Wat je hier doet, staat meteen ook in de app. De QR-codes en stickers zijn zwart om af te drukken, alleen het Sodexo-logo is in kleur.</p>\n      <div class=\"qrbalk\">\n        <button type=\"button\" class=\"hoofd\" onclick=\"nieuweQr()\">+ Nieuwe QR-code</button>\n        <button type=\"button\" id=\"afdrukknop\" onclick=\"afdrukken()\">Alle afdrukken (2 per blad, A6)</button>\n        <button type=\"button\" onclick=\"alles(true)\">Alles aanvinken</button>\n        <button type=\"button\" onclick=\"alles(false)\">Niets aanvinken</button>\n      </div>\n      <div id=\"qrlijst\"></div>\n    </div>\n  </div>\n  <div class=\"wrap\" id=\"bwrap\" hidden></div>\n  <div class=\"wrap\" id=\"overzicht\">\n    <div class=\"kaart\" id=\"meldkaart\">\n      <h2><span class=\"stip\" style=\"background:#E8590C\"></span>Meldingen <span class=\"tel\" id=\"tel-m\"></span></h2>\n      <p class=\"uitleg\">Alles wat via de QR-codes gemeld werd deze week (sanitair, vergaderzalen, bureau's)</p>\n      <div id=\"meld\"></div>\n    </div>\n    <div class=\"kaart\" id=\"regkaart\">\n      <h2><span class=\"stip\" style=\"background:#C62828\"></span>Registraties Sodexo <span class=\"tel\" id=\"tel-r\"></span></h2>\n      <p class=\"uitleg\">Wie heeft wat waar gekuist deze week</p>\n      <div id=\"reg\"></div>\n    </div>\n  </div>\n  <footer class=\"voet\">\n    <img src=\"<?= ypLogo ?>\" alt=\"YP Software Solutions\">\n    <span>Cleaning Melding is ontwikkeld door Yves Polaster en is eigendom van YP Software Solutions.</span>\n    <span><a href=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\">Privacyverklaring</a></span>\n  </footer>\n  </div>\n\n  <div class=\"modal\" id=\"qrvenster\" hidden onclick=\"if (event.target === this) sluitVenster()\">\n    <div class=\"venster\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"vtitel\">\n      <h3 id=\"vtitel\">Nieuwe QR-code</h3>\n      <label for=\"v-site\" id=\"v-sitelabel\">Site</label>\n      <select id=\"v-site\"></select>\n      <label>Afdeling</label>\n      <div class=\"chips\" id=\"v-soort\"></div>\n      <label for=\"v-gebouw\">Gebouw / hal (niet verplicht)</label>\n      <input id=\"v-gebouw\" oninput=\"voorbeeld()\">\n      <label for=\"v-verdieping\">Verdieping</label>\n      <input id=\"v-verdieping\" oninput=\"voorbeeld()\">\n      <label id=\"v-ruimtelabel\">Ruimte</label>\n      <div class=\"chips\" id=\"v-ruimtes\"></div>\n      <input id=\"v-ruimte\" oninput=\"voorbeeld()\" aria-labelledby=\"v-ruimtelabel\">\n      <label for=\"v-nummer\">Nummer of extra info (niet verplicht)</label>\n      <input id=\"v-nummer\" oninput=\"voorbeeld()\">\n      <label for=\"v-eigennaam\">Naam van de QR-code (zo komt het op de sticker)</label>\n      <input id=\"v-eigennaam\" maxlength=\"100\" oninput=\"V.eigenNaam = this.value; voorbeeld()\" placeholder=\"Bv. WC heren bij de kantine\">\n      <div class=\"naamuitleg\"><span id=\"v-naamuitleg\">Wordt automatisch gemaakt. Typ hier om zelf een naam te kiezen.</span>\n        <button type=\"button\" id=\"v-naamauto\" onclick=\"V.eigenNaam = null; voorbeeld()\">Terug naar automatische naam</button></div>\n      <label class=\"koppel\" id=\"v-koppelrij\"><input type=\"checkbox\" id=\"v-koppel\" checked onchange=\"voorbeeld()\"> Maak ook meteen een Registratie-QR (rood) voor deze ruimte</label>\n      <div class=\"voorbeeld\" id=\"v-regvb\" style=\"border-left:4px solid #C62828\"><small>Registratie-QR die mee gemaakt wordt</small><span id=\"v-regnaam\">…</span></div>\n      <div class=\"vfout\" id=\"v-fout\"></div>\n      <div class=\"vknoppen\">\n        <button type=\"button\" onclick=\"sluitVenster()\">Annuleren</button>\n        <button type=\"button\" class=\"hoofd\" id=\"v-opslaan\" onclick=\"qrOpslaan()\">Opslaan</button>\n      </div>\n    </div>\n  </div>\n  <div class=\"modal\" id=\"wegvenster\" hidden onclick=\"if (event.target === this) this.hidden = true\">\n    <div class=\"venster\" role=\"alertdialog\" aria-modal=\"true\" aria-labelledby=\"wtitel\">\n      <h3 id=\"wtitel\">QR-code verwijderen?</h3>\n      <p id=\"wtekst\" style=\"margin:0\"></p>\n      <div class=\"vfout\" id=\"w-fout\"></div>\n      <div class=\"vknoppen\">\n        <button type=\"button\" onclick=\"$('wegvenster').hidden = true\">Annuleren</button>\n        <button type=\"button\" class=\"weg\" id=\"w-ja\" onclick=\"qrVerwijderenJa()\">Verwijderen</button>\n      </div>\n    </div>\n  </div>\n\n  <div class=\"modal\" id=\"uvenster\" hidden onclick=\"if (event.target === this) this.hidden = true\">\n    <div class=\"venster\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"utitel\">\n      <h3 id=\"utitel\">Iemand uitnodigen</h3>\n      <div id=\"u-form\">\n        <label for=\"u-rol\" id=\"u-rollabel\">Rol</label>\n        <select id=\"u-rol\" onchange=\"uSites()\" style=\"width:100%\">\n          <option value=\"Gebruiker\">Gebruiker – ziet alleen zijn eigen site</option>\n          <option value=\"Bedrijfsadmin\">Bedrijfsadmin – ziet alle sites van dit bedrijf en nodigt zelf mensen uit</option>\n        </select>\n        <label for=\"u-site\">Site</label>\n        <select id=\"u-site\" style=\"width:100%\"></select>\n        <label for=\"u-email\">E-mailadres (niet verplicht)</label>\n        <input id=\"u-email\" type=\"email\" placeholder=\"Leeg = iedereen met de link kan hem gebruiken\">\n        <div class=\"vfout\" id=\"u-fout\"></div>\n        <div class=\"vknoppen\">\n          <button type=\"button\" onclick=\"$('uvenster').hidden = true\">Annuleren</button>\n          <button type=\"button\" class=\"hoofd\" id=\"u-maak\" onclick=\"uitnodigingMaken()\">Uitnodiging maken</button>\n        </div>\n      </div>\n      <div id=\"u-klaar\" hidden>\n        <p style=\"margin:0\" id=\"u-tekst\"></p>\n        <div class=\"linkvak\" id=\"u-link\"></div>\n        <div class=\"vknoppen\">\n          <button type=\"button\" onclick=\"kopieerTekst($('u-link').textContent)\">Kopiëren</button>\n          <button type=\"button\" class=\"hoofd\" onclick=\"deelUitnodiging(U.nieuw)\">Delen…</button>\n          <button type=\"button\" onclick=\"$('uvenster').hidden = true\">Klaar</button>\n        </div>\n      </div>\n    </div>\n  </div>\n\n  <div class=\"gekopieerd\" id=\"melding\" hidden></div>\n  <div id=\"afdruk\"></div>\n  <script src=\"https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js\"></script>\n  <script>\n    var KEY = <?!= JSON.stringify(apiKey) ?>;\n    var D = null, idToken = '', verversToken = '', weekVan = '';\n    var UITN = <?!= uitnodigingJson ?>;   // { code, info } als de pagina via een uitnodigingslink geopend werd\n    var nieuwAccount = false;\n    function $(id) { return document.getElementById(id); }\n    function bewaar(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { } }\n    function lees(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }\n\n    var FOUTEN = {\n      INVALID_LOGIN_CREDENTIALS: 'E-mail of wachtwoord klopt niet.', INVALID_PASSWORD: 'E-mail of wachtwoord klopt niet.',\n      EMAIL_NOT_FOUND: 'Geen account met dit e-mailadres.', USER_DISABLED: 'Dit account is uitgeschakeld.',\n      TOO_MANY_ATTEMPTS_TRY_LATER: 'Te veel pogingen. Probeer het later opnieuw.', INVALID_EMAIL: 'Ongeldig e-mailadres.',\n      EMAIL_EXISTS: 'Er bestaat al een account met dit e-mailadres. Log gewoon in.', WEAK_PASSWORD: 'Kies een wachtwoord van minstens 6 tekens.'\n    };\n    function firebase(pad, body, vorm) {\n      return fetch('https://' + pad + 'key=' + KEY, {\n        method: 'POST',\n        headers: { 'Content-Type': vorm ? 'application/x-www-form-urlencoded' : 'application/json' },\n        body: vorm ? body : JSON.stringify(body)\n      }).then(function (r) { return r.json(); }).then(function (j) {\n        if (j.error) { var c = String(j.error.message || '').split(' ')[0]; throw new Error(FOUTEN[c] || 'Inloggen mislukt (' + c + ').'); }\n        return j;\n      });\n    }\n    function login() {\n      var e = $('email').value.trim(), w = $('ww').value;\n      if (!e || !w) { $('loginfout').textContent = 'Vul je e-mail en wachtwoord in.'; return; }\n      if (nieuwAccount) { maakAccount(e, w); return; }\n      $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; $('loginfout').textContent = '';\n      firebase('identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?', { email: e, password: w, returnSecureToken: true })\n        .then(function (j) { idToken = j.idToken; verversToken = j.refreshToken; bewaar('dashRT', verversToken); naLogin(); })\n        .catch(function (err) { toonLogin(err.message); });\n    }\n\n    /* ---------- Uitnodiging: account maken en gebruiken ---------- */\n    function toonUitnodiging() {\n      if (!UITN) return;\n      var i = UITN.info || {};\n      $('uitn').hidden = false;\n      $('uitn').classList.toggle('fout', !i.geldig);\n      $('uitn').innerHTML = i.geldig\n        ? 'Je bent uitgenodigd als <b>' + esc(i.rol === 'Bedrijfsadmin' ? 'beheerder' : 'gebruiker') + '</b> voor <b>' + esc((i.bedrijf + ' ' + (i.site || '')).trim()) + '</b>.<br>Maak een account of log in met je bestaande account.'\n        : esc(i.fout || 'Deze uitnodiging is niet geldig.');\n      if (i.geldig) { $('wisselnieuw').hidden = false; if (i.email) $('email').value = i.email; }\n    }\n    function wisselNieuw() {\n      nieuwAccount = !nieuwAccount;\n      $('naamnieuw').hidden = !nieuwAccount;\n      $('loginknop').textContent = nieuwAccount ? 'Account aanmaken' : 'Inloggen';\n      $('wisselnieuw').textContent = nieuwAccount ? 'Ik heb al een account: inloggen' : 'Nog geen account? Account aanmaken';\n      $('ww').setAttribute('autocomplete', nieuwAccount ? 'new-password' : 'current-password');\n      $('ww').placeholder = nieuwAccount ? 'Kies een wachtwoord (minstens 6 tekens)' : 'Wachtwoord';\n      $('loginfout').textContent = '';\n    }\n    function maakAccount(e, w) {\n      var naam = $('naamnieuw').value.trim();\n      if (!naam) { $('loginfout').textContent = 'Vul je voornaam en naam in.'; return; }\n      $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; $('loginfout').textContent = '';\n      var tk = '';\n      firebase('identitytoolkit.googleapis.com/v1/accounts:signUp?', { email: e, password: w, returnSecureToken: true })\n        .then(function (j) { tk = j.idToken; return firebase('identitytoolkit.googleapis.com/v1/accounts:update?', { idToken: tk, displayName: naam, returnSecureToken: false }); })\n        .then(function () { return firebase('identitytoolkit.googleapis.com/v1/accounts:sendOobCode?', { requestType: 'VERIFY_EMAIL', idToken: tk }); })\n        .then(function () {\n          wisselNieuw(); $('ww').value = '';\n          $('loginknop').disabled = false;\n          $('uitn').classList.remove('fout');\n          $('uitn').innerHTML = '<b>Bijna klaar!</b> Je kreeg een mail op ' + esc(e) + '. Klik op de link in die mail (kijk ook bij spam) en log daarna hier in. Laat deze pagina open of open de uitnodigingslink opnieuw.';\n        })\n        .catch(function (err) { $('loginknop').disabled = false; $('loginknop').textContent = 'Account aanmaken'; $('loginfout').textContent = err.message; });\n    }\n    /** Na het inloggen: eerst de uitnodiging gebruiken (als die er is), dan het dashboard laden. */\n    function naLogin() {\n      if (!UITN || !UITN.info || !UITN.info.geldig || UITN.klaar) { laad(true); return; }\n      google.script.run\n        .withSuccessHandler(function (res) {\n          UITN.klaar = true;\n          if (res && !res.al) setTimeout(function () { toast('Welkom! Je account is actief voor ' + res.waar + '. Je kan nu ook inloggen in de app.'); }, 800);\n          laad(true);\n        })\n        .withFailureHandler(function (e) { toonLogin(String((e && e.message) || e).replace(/^Error:\\s*/, '')); })\n        .dashUitnodigingGebruiken(idToken, UITN.code);\n    }\n    function vergeten() {\n      var e = $('email').value.trim();\n      if (!e) { $('loginfout').textContent = 'Vul eerst je e-mailadres in.'; return; }\n      firebase('identitytoolkit.googleapis.com/v1/accounts:sendOobCode?', { requestType: 'PASSWORD_RESET', email: e })\n        .then(function () { $('loginfout').textContent = ''; alert('Je krijgt een mail om een (nieuw) wachtwoord te kiezen. Kijk ook bij spam.'); })\n        .catch(function (err) { $('loginfout').textContent = err.message; });\n    }\n    function nieuwToken() {\n      return firebase('securetoken.googleapis.com/v1/token?', 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(verversToken), true)\n        .then(function (j) { idToken = j.id_token; verversToken = j.refresh_token; bewaar('dashRT', verversToken); });\n    }\n    function toonLogin(fout) {\n      $('dashboard').hidden = true; $('loginscherm').hidden = false;\n      $('loginknop').disabled = false; $('loginknop').textContent = nieuwAccount ? 'Account aanmaken' : 'Inloggen';\n      $('loginfout').textContent = fout || '';\n    }\n    function uitloggen() { bewaar('dashRT', ''); idToken = verversToken = ''; toonLogin(''); }\n\n    /** Haalt de gegevens op; [bezoek] = net geopend (dan krijgt de beheerder een melding). */\n    function laad(bezoek, opnieuw) {\n      google.script.run\n        .withSuccessHandler(function (data) {\n          D = data;\n          $('loginscherm').hidden = true; $('dashboard').hidden = false;\n          $('wie').textContent = D.ik;\n          toonKop(); teken();\n        })\n        .withFailureHandler(function (e) {\n          var m = String((e && e.message) || e);\n          if (!opnieuw && /verlopen|niet ingelogd/i.test(m) && verversToken) { nieuwToken().then(function () { laad(bezoek, true); }, function () { toonLogin(''); }); return; }\n          if (D && !bezoek) return;   // stil verder proberen bij de volgende ronde\n          toonLogin(m.replace(/^Error:\\s*/, ''));\n        })\n        .dashboardGegevens(idToken, weekVan, !!bezoek);\n    }\n    function esc(s) { return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\n    function twee(n) { return ('0' + n).slice(-2); }\n    function uur(ms) { var d = new Date(ms); return twee(d.getHours()) + ':' + twee(d.getMinutes()); }\n    var DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];\n    var MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];\n    function kort(ms) { var d = new Date(ms); return d.getDate() + ' ' + MAANDEN[d.getMonth()]; }\n    function dagTitel(ms) { var d = new Date(ms); return DAGEN[d.getDay()] + ' ' + d.getDate() + ' ' + MAANDEN[d.getMonth()]; }\n    function weeknr(ms) {\n      var d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);\n      var w1 = new Date(d.getFullYear(), 0, 4);\n      return 1 + Math.round(((d - w1) / 86400000 - 3 + (w1.getDay() + 6) % 7) / 7);\n    }\n    function wanneer(ms) { return ms ? kort(ms) + ' ' + uur(ms) : ''; }\n\n    function toonKop() {\n    $('weektitel').textContent = 'Week ' + weeknr(D.vanaf) + ' · ' + kort(D.vanaf) + ' – ' + kort(D.tot - 86400000) + ' ' + new Date(D.vanaf).getFullYear();\n    $('bij').textContent = 'Bijgewerkt ' + uur(D.gemaakt) + (D.dezeWeek ? ' · vernieuwt elke minuut' : '');\n    $('volgende').disabled = D.dezeWeek;\n    $('deze').hidden = D.dezeWeek;\n    var gekozen = $('loc').value;\n    $('loc').innerHTML = '<option value=\"\">Alle locaties</option>';\n    ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].forEach(function (soort) {\n      var lijst = D.alleLocaties.filter(function (l) { return l.soort === soort; });\n      if (!lijst.length) return;\n      var g = document.createElement('optgroup');\n      g.label = { Sanitair: 'Sanitaire blokken', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Vergaderzalen', Bureau: \"Bureau's\" }[soort];\n      lijst.forEach(function (l) { var o = document.createElement('option'); o.value = l.id; o.textContent = l.naam; g.appendChild(o); });\n      $('loc').appendChild(g);\n    });\n    $('loc').value = gekozen;\n    }\n    function naamVan(id) { var l = D.alleLocaties.filter(function (x) { return x.id === id; })[0]; return l ? l.naam : ''; }\n\n    function gaNaar(dagen, nu) {\n      if (nu) { weekVan = ''; } else {\n        var d = new Date(D.vanaf + dagen * 86400000 + 12 * 3600000);\n        weekVan = d.getFullYear() + '-' + twee(d.getMonth() + 1) + '-' + twee(d.getDate());\n      }\n      $('bij').textContent = 'Laden…';\n      laad(false);\n    }\n\n    function filter(lijst) {\n      var loc = $('loc').value, z = $('zoek').value.trim().toLowerCase(), ln = naamVan(loc);\n      return lijst.filter(function (x) {\n        if (loc && x.locatieId !== loc && x.locatie !== ln) return false;\n        if (!z) return true;\n        return [x.naam, x.opmerking, x.locatie, x.probleem, x.opgelostDoor].join(' ').toLowerCase().indexOf(z) >= 0;\n      });\n    }\n\n    /** Rijen per dag gegroepeerd, met een tussenkop per dag. */\n    function perDag(lijst, kolommen, rij) {\n      var html = '', vorige = '';\n      lijst.forEach(function (x) {\n        var dag = new Date(x.tijd).toDateString();\n        if (dag !== vorige) { html += '<tr class=\"dag\"><td colspan=\"' + kolommen + '\">' + dagTitel(x.tijd) + '</td></tr>'; vorige = dag; }\n        html += rij(x);\n      });\n      return html;\n    }\n\n    var tab = 'm';\n    var regAan = true;   // aan/uit gebeurt in de app\n    function toonTab(t) {\n      tab = t;\n      ['m', 'q', 'b'].forEach(function (x) { $('tab-' + x).classList.toggle('aan', x === t); });\n      $('overzicht').hidden = t !== 'm'; $('qrwrap').hidden = t !== 'q'; $('bwrap').hidden = t !== 'b';\n      var w = document.querySelector('.week'); w.hidden = t !== 'm'; $('deze').hidden = t !== 'm' || D.dezeWeek;\n      $('loc').hidden = t === 'b'; $('zoek').hidden = t === 'b';\n      if (t === 'q') tekenQr();\n      if (t === 'b') tekenBeheer();\n    }\n    var KLEUR = { Sanitair: '#1B8A4B', Registratie: '#C62828', Vergaderzaal: '#1E5BB8', Bureau: '#17202A' };\n    function kleurVan(l) { return l.kleur || (D && D.kleuren && D.kleuren[l.soort]) || KLEUR[l.soort]; }\n    function afdKleur(soort) { return (D && D.kleuren && D.kleuren[soort]) || KLEUR[soort]; }\n    var SOORT = {\n      Sanitair: { ruimtes: ['WC dames', 'WC heren', 'Douche'], ruimteLabel: 'Ruimte', plaatsen: ['Wasbak', 'Toilet', 'Ingang'], tekst: 'Bij een probleem of een compliment' },\n      Registratie: { ruimtes: ['WC dames', 'WC heren', 'Douche'], ruimteLabel: 'Ruimte', plaatsen: ['Ingang', 'Deur'], tekst: 'Kuisploeg: scan na het kuisen en vink aan wat je gedaan hebt' },\n      Vergaderzaal: { ruimtes: [], ruimteLabel: 'Naam van de vergaderzaal (bv. Zaal Brussel)', plaatsen: ['Deur', 'Tafel'], tekst: 'Vergaderzaal niet in orde? Laat het ons weten' },\n      Bureau: { ruimtes: [], ruimteLabel: 'Welk bureau? (bv. Bureau HR)', plaatsen: ['Deur', 'Bureau'], tekst: 'Bureau niet in orde? Laat het ons weten' }\n    };\n    var SOORTNAAM = { Sanitair: 'Sanitaire blokken', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Vergaderzalen', Bureau: \"Bureau's\" };\n    var TITEL = { Sanitair: 'Scan mij', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Scan mij', Bureau: 'Scan mij' };\n    function qrMatrix(tekst) { var q = qrcode(0, 'M'); q.addData(tekst); q.make(); return q; }\n    function tekenQrOp(canvas, q, kleur, schaal, x0, y0) {\n      var n = q.getModuleCount(), c = canvas.getContext('2d');\n      c.fillStyle = '#fff'; c.fillRect(x0, y0, (n + 2) * schaal, (n + 2) * schaal);\n      c.fillStyle = kleur;\n      for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect(x0 + (k + 1) * schaal, y0 + (r + 1) * schaal, schaal, schaal);\n    }\n    function tekenQr() {\n      if (typeof qrcode === 'undefined') { $('qrlijst').innerHTML = '<p class=\"leeg\">QR-codes laden…</p>'; setTimeout(tekenQr, 500); return; }\n      var z = $('zoek').value.trim().toLowerCase();\n      var html = '';\n      ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].forEach(function (soort) {\n        var lijst = D.qrs.filter(function (l) { return l.soort === soort && (!z || l.naam.toLowerCase().indexOf(z) >= 0); });\n        if (!lijst.length) return;\n        html += '<h3 class=\"groep\"><span class=\"stip\" style=\"background:' + afdKleur(soort) + '\"></span>' + SOORTNAAM[soort] + ' (' + lijst.length + ')</h3><div class=\"qrgrid\">';\n        lijst.forEach(function (l) {\n          html += '<div class=\"qr\" style=\"--k:' + kleurVan(l) + '\"><div class=\"kop\"><input type=\"checkbox\" aria-label=\"Aanvinken\" data-v=\"' + esc(l.id) + '\"' + (gekozen[l.id] ? ' checked' : '') + ' onchange=\"vink(this)\">' + TITEL[soort] + '</div><canvas data-id=\"' + esc(l.id) + '\" width=\"160\" height=\"160\"></canvas>' +\n            '<div class=\"nm\">' + esc(l.naam) + '</div><div class=\"knoppen\">' +\n            '<button type=\"button\" class=\"hoofd\" onclick=\"downloadQr(\\'' + esc(l.id) + '\\')\">Download</button>' +\n            '<button type=\"button\" onclick=\"kopieer(\\'' + esc(l.id) + '\\')\">Link kopiëren</button>' +\n            '<button type=\"button\" onclick=\"deel(\\'' + esc(l.id) + '\\')\">Delen</button>' +\n            '<a href=\"' + esc(l.link) + '\" target=\"_blank\" rel=\"noopener\">Scanpagina</a>' +\n            '<button type=\"button\" onclick=\"wijzigQr(\\'' + esc(l.id) + '\\')\">Wijzigen</button>' +\n            '<button type=\"button\" class=\"rood\" onclick=\"qrVerwijderen(\\'' + esc(l.id) + '\\')\">Verwijderen</button></div></div>';\n        });\n        html += '</div>';\n      });\n      $('qrlijst').innerHTML = html || '<p class=\"leeg\">Nog geen QR-codes. Klik op \"+ Nieuwe QR-code\".</p>';\n      var doeken = document.querySelectorAll('#qrlijst canvas');\n      for (var i = 0; i < doeken.length; i++) {\n        var l = qrVan(doeken[i].getAttribute('data-id')), q = qrMatrix(l.link), n = q.getModuleCount();\n        var schaal = Math.max(1, Math.floor(160 / (n + 2)));\n        doeken[i].width = doeken[i].height = (n + 2) * schaal;\n        tekenQrOp(doeken[i], q, '#000', schaal, 0, 0);   // QR altijd zwart\n      }\n    }\n    var gekozen = {};\n    function vink(el) { gekozen[el.getAttribute('data-v')] = el.checked; telKeuze(); }\n    function alles(aan) { gekozen = {}; if (aan) D.qrs.forEach(function (l) { gekozen[l.id] = true; }); tekenQr(); telKeuze(); }\n    function telKeuze() {\n      var n = D.qrs.filter(function (l) { return gekozen[l.id]; }).length;\n      $('afdrukknop').textContent = n ? n + ' aangevinkt afdrukken (2 per blad, A6)' : 'Alle afdrukken (2 per blad, A6)';\n    }\n    /** Afdrukken (of 'Opslaan als PDF' in het afdrukvenster): 2 stickers per A4, met snijlijn. */\n    function afdrukken() {\n      var lijst = D.qrs.filter(function (l) { return gekozen[l.id]; });\n      if (!lijst.length) lijst = D.qrs.slice();\n      if (!lijst.length) return;\n      var html = '';\n      for (var i = 0; i < lijst.length; i += 2) {\n        html += '<div class=\"blad\"><div class=\"lijn\"></div><img class=\"b1\" src=\"' + stickerBeeld(lijst[i]) + '\">' +\n          (lijst[i + 1] ? '<img class=\"b2\" src=\"' + stickerBeeld(lijst[i + 1]) + '\">' : '') + '</div>';\n      }\n      $('afdruk').innerHTML = html;\n      document.body.classList.add('drukken');\n      setTimeout(function () { window.print(); document.body.classList.remove('drukken'); }, 300);\n    }\n    function qrVan(id) { return D.qrs.filter(function (x) { return x.id === id; })[0]; }\n    function toast(t) { var m = $('melding'); m.textContent = t; m.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { m.hidden = true; }, 2500); }\n    /** Sticker als afbeelding: gekleurde kop, QR, naam (zoals de PDF in de app). */\n    function downloadQr(id) {\n      var l = qrVan(id);\n      var a = document.createElement('a');\n      a.href = stickerBeeld(l); a.download = 'QR ' + l.naam.replace(/[^\\w\\- ]+/g, ' ').trim() + '.png';\n      document.body.appendChild(a); a.click(); a.remove();\n      toast('QR-code gedownload');\n    }\n    /** Sticker zoals in de app: zwart (om af te drukken), alleen het Sodexo-logo in kleur. */\n    function stickerBeeld(l) {\n      var q = qrMatrix(l.link), n = q.getModuleCount();\n      var c = document.createElement('canvas'); c.width = 800; c.height = 1131;\n      var g = c.getContext('2d');\n      g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 1131);\n      function rond(x, y, b, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + b, y, x + b, y + h, r); g.arcTo(x + b, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + b, y, r); g.closePath(); }\n      g.save(); rond(10, 10, 780, 1111, 48); g.clip();\n      g.fillStyle = '#000'; g.fillRect(0, 0, 800, 140); g.restore();\n      g.lineWidth = 12; g.strokeStyle = '#000'; rond(10, 10, 780, 1111, 48); g.stroke();\n      g.fillStyle = '#fff'; g.font = 'bold 60px Arial'; g.textAlign = 'center'; g.fillText(TITEL[l.soort], 400, 98);\n      var schaal = Math.floor(580 / (n + 2)), maat = (n + 2) * schaal;\n      tekenQrOp(c, q, '#000', schaal, (800 - maat) / 2, 175);\n      var y = 175 + maat + 70;\n      g.fillStyle = '#000'; g.font = 'bold 38px Arial';\n      var nm = l.naam; while (g.measureText(nm).width > 720 && nm.length > 4) nm = nm.slice(0, -2);\n      g.fillText(nm === l.naam ? nm : nm + '…', 400, y);\n      g.font = '28px Arial'; g.fillText(SOORT[l.soort].tekst, 400, y + 50);\n      if (l.soort !== 'Registratie') { g.font = '22px Arial'; g.fillText('Geen app nodig – richt gewoon je camera op de code', 400, 1131 - 150); }\n      if (logoBeeld.complete && logoBeeld.naturalWidth) {\n        var lh = 64, lw = lh * logoBeeld.naturalWidth / logoBeeld.naturalHeight;\n        g.drawImage(logoBeeld, 400 - lw / 2, 1131 - 110, lw, lh);   // Sodexo in kleur\n      }\n      return c.toDataURL('image/png');\n    }\n    var logoBeeld = new Image(); logoBeeld.crossOrigin = 'anonymous'; logoBeeld.src = <?!= JSON.stringify(sodexoLogo) ?>;\n    function kopieer(id) {\n      var link = qrVan(id).link;\n      var klaar = function () { toast('Link gekopieerd'); };\n      var reserve = function () {\n        var t = document.createElement('textarea'); t.value = link; document.body.appendChild(t); t.select();\n        try { document.execCommand('copy'); klaar(); } catch (e) { prompt('Kopieer deze link:', link); }\n        t.remove();\n      };\n      if (navigator.clipboard) navigator.clipboard.writeText(link).then(klaar, reserve); else reserve();\n    }\n    function deel(id) {\n      var l = qrVan(id);\n      if (navigator.share) { navigator.share({ title: 'QR ' + l.naam, text: 'Melding doen voor ' + l.naam, url: l.link }).catch(function () { }); return; }\n      location.href = 'mailto:?subject=' + encodeURIComponent('QR-code ' + l.naam) + '&body=' + encodeURIComponent('Scan of open deze link om een melding te doen voor ' + l.naam + ':\\n' + l.link);\n    }\n\n    /* ---------- QR-codes aanmaken, wijzigen, verwijderen (alleen beheerder) ---------- */\n    var V = null;   // het formulier dat open staat\n    function nieuweQr() { openVenster({ soort: 'Sanitair', gebouw: '', verdieping: 'Gelijkvloers', ruimte: 'WC dames', nummer: '' }); }\n    function wijzigQr(id) { openVenster(JSON.parse(JSON.stringify(qrVan(id)))); }\n    function openVenster(l) {\n      V = l;\n      $('vtitel').textContent = l.id ? 'QR-code wijzigen' : 'Nieuwe QR-code';\n      ['gebouw', 'verdieping', 'ruimte', 'nummer'].forEach(function (k) { $('v-' + k).value = l[k] || ''; });\n      $('v-fout').textContent = ''; $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan';\n      $('v-koppel').checked = true;\n      var meerSites = !l.id && D.sites && D.sites.length > 1;\n      $('v-site').hidden = $('v-sitelabel').hidden = !meerSites;\n      if (meerSites) {\n        var vorige = $('v-site').value;\n        $('v-site').innerHTML = D.sites.map(function (s) { return '<option value=\"' + esc(s.code) + '\">' + esc(s.naam) + ' (' + esc(s.code) + ')</option>'; }).join('');\n        if (vorige) $('v-site').value = vorige;\n      }\n      // Bestaande QR met een afwijkende naam houdt die als eigen naam\n      var oudAuto = [l.ruimte, l.gebouw, l.verdieping, [l.plaats, l.nummer].filter(Boolean).join(' ')].filter(Boolean).join(' · ');\n      V.eigenNaam = (l.id && l.naam && l.naam !== maakNaam() && l.naam !== oudAuto) ? l.naam : null;\n      $('v-eigennaam').value = V.eigenNaam || '';\n      tekenVenster();\n      $('qrvenster').hidden = false;\n    }\n    function sluitVenster() { $('qrvenster').hidden = true; V = null; }\n    function chips(doel, lijst, gekozen, kleur, klik) {\n      $(doel).innerHTML = lijst.map(function (x, i) {\n        return '<button type=\"button\" style=\"--k:' + kleur + '\" class=\"' + (x.waarde === gekozen ? 'aan' : '') + '\" data-i=\"' + i + '\">' + esc(x.label) + '</button>';\n      }).join('');\n      Array.prototype.forEach.call($(doel).children, function (b) { b.onclick = function () { klik(lijst[+b.getAttribute('data-i')].waarde); }; });\n    }\n    function tekenVenster() {\n      var s = SOORT[V.soort], k = afdKleur(V.soort);\n      // Afdeling kan alleen gekozen worden bij een nieuwe QR (de sticker hangt al)\n      chips('v-soort', ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].filter(function (x) { return !V.id || x === V.soort; })\n        .map(function (x) { return { waarde: x, label: SOORTNAAM[x] }; }), V.soort, k, function (x) {\n        V.soort = x; var n = SOORT[x];\n        $('v-ruimte').value = n.ruimtes[0] || '';\n        tekenVenster();\n      });\n      $('v-ruimtelabel').textContent = s.ruimtes.length ? 'Ruimte' : s.ruimteLabel;\n      var r = $('v-ruimte').value;\n      var rAnders = s.ruimtes.indexOf(r) < 0;\n      chips('v-ruimtes', s.ruimtes.map(function (x) { return { waarde: x, label: x }; }).concat(s.ruimtes.length ? [{ waarde: '\\u0000', label: 'Andere' }] : []),\n        rAnders ? '\\u0000' : r, k, function (x) { $('v-ruimte').value = x === '\\u0000' ? '' : x; tekenVenster(); if (x === '\\u0000') $('v-ruimte').focus(); });\n      $('v-ruimte').hidden = s.ruimtes.length > 0 && !rAnders;\n      $('v-ruimte').placeholder = s.ruimteLabel;\n      voorbeeld();\n    }\n    function maakNaam() {\n      var w = function (k) { return $('v-' + k).value.trim(); };\n      return [w('ruimte'), w('gebouw'), w('verdieping'), w('nummer')].filter(Boolean).join(' · ');\n    }\n    /** Bestaat er al een Registratie-QR voor dezelfde ruimte (gebouw + verdieping + ruimte)? */\n    function regBestaat() {\n      var z = function (x) { return String(x || '').trim().toLowerCase(); };\n      return D.qrs.some(function (l) { return l.soort === 'Registratie' && z(l.gebouw) === z($('v-gebouw').value) && z(l.verdieping) === z($('v-verdieping').value) && z(l.ruimte) === z($('v-ruimte').value); });\n    }\n    function regNaam() { return [$('v-ruimte').value.trim(), $('v-gebouw').value.trim(), $('v-verdieping').value.trim()].filter(Boolean).join(' · '); }\n    function voorbeeld() {\n      var eigen = V && V.eigenNaam != null && V.eigenNaam !== '';\n      if (!eigen && document.activeElement !== $('v-eigennaam')) $('v-eigennaam').value = maakNaam();\n      if (!eigen && document.activeElement === $('v-eigennaam') && V) V.eigenNaam = null;\n      $('v-naamuitleg').textContent = eigen ? 'Eigen naam' : 'Wordt automatisch gemaakt. Typ hier om zelf een naam te kiezen.';\n      $('v-naamauto').hidden = !eigen;\n      var kan = V && !V.id && V.soort === 'Sanitair';\n      $('v-koppelrij').hidden = !kan;\n      var bestaat = kan && regBestaat();\n      $('v-regvb').hidden = !kan || !$('v-koppel').checked;\n      $('v-regnaam').textContent = bestaat ? 'Er is al een Registratie-QR voor ' + ($('v-ruimte').value.trim() || 'deze ruimte') + ' – er komt geen tweede bij' : regNaam();\n    }\n    function qrOpslaan() {\n      var p = { id: V.id || '', soort: V.soort, naam: (V.eigenNaam || '').trim() || maakNaam(), keuzes: JSON.stringify(V.keuzes || []), kleur: V.kleur || '', ookRegistratie: $('v-koppel').checked ? '1' : '0' };\n      ['gebouw', 'verdieping', 'ruimte', 'nummer'].forEach(function (k) { p[k] = $('v-' + k).value.trim(); });\n      p.plaats = '';   // plaats (wasbak, deur, ...) wordt niet meer gevraagd\n      if (!V.id && !$('v-site').hidden) p.site = $('v-site').value;\n      if (!p.ruimte) { $('v-fout').textContent = 'Vul de ruimte in.'; return; }\n      $('v-opslaan').disabled = true; $('v-opslaan').textContent = 'Opslaan…'; $('v-fout').textContent = '';\n      metToken(function (fout) {\n        if (fout) { $('v-fout').textContent = fout; $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan'; return; }\n        google.script.run\n          .withSuccessHandler(function (res) {\n            D.qrs = res.qrs; sluitVenster(); tekenQr();\n            toast(p.id ? 'QR-code gewijzigd' : (res.registratie && res.registratie.naam ? 'QR-code aangemaakt + Registratie-QR erbij' : 'QR-code aangemaakt'));\n          })\n          .withFailureHandler(function (e) { $('v-fout').textContent = String((e && e.message) || e).replace(/^Error:\\s*/, ''); $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan'; })\n          .dashQrOpslaan(idToken, p);\n      });\n    }\n    var wegId = '';\n    function qrVerwijderen(id) {\n      wegId = id;\n      $('wtekst').textContent = '\"' + qrVan(id).naam + '\" wordt verwijderd. De sticker die er hangt werkt daarna niet meer. Oude meldingen blijven bewaard.';\n      $('w-fout').textContent = ''; $('w-ja').disabled = false;\n      $('wegvenster').hidden = false;\n    }\n    function qrVerwijderenJa() {\n      $('w-ja').disabled = true;\n      metToken(function (fout) {\n        if (fout) { $('w-fout').textContent = fout; $('w-ja').disabled = false; return; }\n        google.script.run\n          .withSuccessHandler(function (lijst) { D.qrs = lijst; delete gekozen[wegId]; $('wegvenster').hidden = true; tekenQr(); telKeuze(); toast('QR-code verwijderd'); })\n          .withFailureHandler(function (e) { $('w-fout').textContent = String((e && e.message) || e).replace(/^Error:\\s*/, ''); $('w-ja').disabled = false; })\n          .dashQrVerwijderen(idToken, wegId);\n      });\n    }\n    /** Vers inlogbewijs halen (het verloopt na een uur) en dan verder. */\n    function metToken(verder) {\n      if (!verversToken) { verder(''); return; }\n      nieuwToken().then(function () { verder(''); }, function () { verder('Je login is verlopen. Log opnieuw in.'); });\n    }\n\n    function teken() {\n      $('tabs').hidden = !D.qrs && !D.beheer;\n      $('tab-q').hidden = !D.qrs; $('tab-b').hidden = !D.beheer;\n      if ((tab === 'q' && !D.qrs) || (tab === 'b' && !D.beheer)) toonTab('m');\n      if (tab === 'b') { if (!bezigInBeheer()) tekenBeheer(); return; }\n      $('regkaart').hidden = !D.registraties || !regAan;\n      if (tab === 'q') { tekenQr(); return; }\n      var m = filter(D.meldingen), r = filter(D.registraties || []);\n      var open = m.filter(function (x) { return x.status === 'Open'; }).length;\n      $('tel-m').textContent = '(' + m.length + (open ? ', waarvan ' + open + ' open' : '') + ')';\n      $('tel-r').textContent = '(' + r.length + ')';\n\n      $('meld').innerHTML = m.length ? '<table><tr><th>Uur</th><th>Soort</th><th>Locatie</th><th>Opmerking</th><th>Gemeld door</th><th>Tel</th><th>Status</th><th>Opgelost door</th></tr>' +\n        perDag(m, 8, function (x) {\n          var soort = x.soort === 'Blij' ? '<span class=\"pil blij\">😊 Tevreden</span>' : esc(x.probleem);\n          var st = x.soort === 'Blij' ? '' : (x.status === 'Open' ? '<span class=\"pil open\">Open</span>' : '<span class=\"pil ok\">Opgelost</span>');\n          return '<tr><td>' + uur(x.tijd) + '</td><td>' + soort + '</td><td class=\"lang\">' + esc(x.locatie) +\n            '</td><td class=\"lang\">' + esc(x.opmerking) + '</td><td>' + esc(x.naam) + (x.internNr ? ' (' + esc(x.internNr) + ')' : '') +\n            '</td><td>' + esc(x.telefoon) + '</td><td>' + st + '</td><td>' +\n            (x.opgelostDoor ? esc(x.opgelostDoor) + ' · ' + wanneer(x.opgelostOp) : '') + '</td></tr>';\n        }) + '</table>' : '<p class=\"leeg\">Geen meldingen deze week.</p>';\n\n      $('reg').innerHTML = r.length ? '<table><tr><th>Uur</th><th>Naam</th><th>Locatie</th>' +\n        D.taken.map(function (t) { return '<th class=\"v\">' + esc(t.kort) + '</th>'; }).join('') + '</tr>' +\n        perDag(r, 3 + D.taken.length, function (x) {\n          return '<tr><td>' + uur(x.tijd) + '</td><td>' + esc(x.naam) + '</td><td class=\"lang\">' + esc(x.locatie) + '</td>' +\n            D.taken.map(function (t) { return '<td class=\"v\">' + (x.taken.indexOf(t.k) >= 0 ? '✓' : '') + '</td>'; }).join('') + '</tr>';\n        }) + '</table>' : '<p class=\"leeg\">Nog geen registraties deze week. Ze verschijnen zodra de kuisploeg een rode Registratie-QR scant.</p>';\n    }\n\n    /* ---------- Tabblad Bedrijven: bedrijven, sites, uitnodigingen en gebruikers ---------- */\n    var U = { bedrijfId: '', nieuw: null };\n    function foutTekst(e) { return String((e && e.message) || e).replace(/^Error:\\s*/, ''); }\n    /** Roept een functie in Code.gs aan met een vers inlogbewijs. */\n    function bserver(fn, args, ok, fout) {\n      metToken(function (f) {\n        if (f) { fout(f); return; }\n        var r = google.script.run.withSuccessHandler(ok).withFailureHandler(function (e) { fout(foutTekst(e)); });\n        r[fn].apply(r, [idToken].concat(args));\n      });\n    }\n    function bezigInBeheer() { var a = document.activeElement; return a && $('bwrap').contains(a) && /INPUT|SELECT/.test(a.tagName); }\n    function nieuwBeheer(b) { D.beheer = b; tekenBeheer(); }\n    function bedrijfVan(id) { return D.beheer.bedrijven.filter(function (b) { return b.id === id; })[0]; }\n    function datum(ms) { var d = new Date(ms); return d.getDate() + ' ' + MAANDEN[d.getMonth()]; }\n\n    function siteOpties(sites, gekozen, leegTekst) {\n      return (leegTekst ? '<option value=\"\">' + esc(leegTekst) + '</option>' : '') + sites.map(function (s) {\n        return '<option value=\"' + esc(s.code) + '\"' + (s.code === gekozen ? ' selected' : '') + '>' + esc(s.naam) + ' (' + esc(s.code) + ')</option>';\n      }).join('');\n    }\n    function gebruikerRij(u, sites, superadmin, leegTekst) {\n      return '<tr><td>' + esc(u.naam) + '<br><small style=\"color:#56606B\">' + esc(u.email) + '</small></td>' +\n        '<td>' + (u.status === 'Actief' ? '<span class=\"pil ok\">Actief</span>' : '<span class=\"pil open\">' + esc(u.status) + '</span>') + '</td>' +\n        '<td><select data-email=\"' + esc(u.email) + '\" data-veld=\"site\" onchange=\"gebruikerZetten(this)\">' + siteOpties(sites, u.site, leegTekst) + '</select></td>' +\n        '<td>' + (superadmin\n          ? '<select data-email=\"' + esc(u.email) + '\" data-veld=\"rol\" onchange=\"gebruikerZetten(this)\">' +\n            ['Gebruiker', 'Bedrijfsadmin'].map(function (r) { return '<option' + ((u.rol === r || (r === 'Gebruiker' && u.rol !== 'Bedrijfsadmin')) ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select>'\n          : esc(u.rol === 'Bedrijfsadmin' ? 'Bedrijfsadmin' : 'Gebruiker')) + '</td></tr>';\n    }\n\n    function tekenBeheer() {\n      var B = D.beheer;\n      if (!B) { $('bwrap').innerHTML = ''; return; }\n      var html = '';\n      if (B.superadmin) {\n        html += '<div class=\"kaart\"><h2>Bedrijven</h2><p class=\"uitleg\">Voeg een bedrijf toe, geef het één of meer sites (de sitecode is bv. het uitbatingsnummer) en nodig dan iemand uit. ' +\n          'Je deelt de uitnodigingslink zelf via WhatsApp, mail of sms. Elke site ziet alleen zijn eigen meldingen, registraties en QR-codes.</p>' +\n          '<div class=\"rij\"><input id=\"b-nieuw\" placeholder=\"Naam nieuw bedrijf (bv. Bekaert)\" style=\"width:260px\" onkeydown=\"if (event.key === \\'Enter\\') bedrijfToevoegen()\">' +\n          '<button type=\"button\" class=\"hoofd\" onclick=\"bedrijfToevoegen()\">+ Bedrijf toevoegen</button></div>' +\n          (B.bedrijven.length ? '' : '<p class=\"leeg\">Nog geen bedrijven. Tip: voer één keer <b>startBedrijvenInstellen</b> uit in Apps Script, dan staan Duracell Heist (1460) en Aarschot (0438) er meteen in.</p>') +\n          '</div>';\n      }\n      B.bedrijven.forEach(function (b) {\n        html += '<div class=\"kaart bkaart\"><h2>' + esc(b.naam) +\n          (B.superadmin ? ' <button type=\"button\" class=\"klein\" onclick=\"bedrijfHernoemen(\\'' + esc(b.id) + '\\')\">Naam wijzigen</button>' : '') + '</h2>';\n        html += '<div class=\"sub\">Sites</div>';\n        html += b.sites.length ? '<table><tr><th>Code</th><th>Naam</th><th>Link kuisploeg-overzicht</th></tr>' + b.sites.map(function (s) {\n          return '<tr><td><span class=\"code\">' + esc(s.code) + '</span></td><td>' + esc(s.naam) + '</td><td>' +\n            '<button type=\"button\" class=\"bknop mini\" onclick=\"kopieerTekst(\\'' + esc(s.overzicht) + '\\')\">Link kopiëren</button></td></tr>';\n        }).join('') + '</table>' : '<p class=\"leeg\">Nog geen sites.</p>';\n        if (B.superadmin) {\n          html += '<div class=\"rij\"><input id=\"s-code-' + esc(b.id) + '\" placeholder=\"Sitecode (bv. 0438)\" style=\"width:150px\">' +\n            '<input id=\"s-naam-' + esc(b.id) + '\" placeholder=\"Naam (bv. Aarschot)\">' +\n            '<button type=\"button\" onclick=\"siteToevoegen(\\'' + esc(b.id) + '\\')\">+ Site</button></div>';\n        }\n        html += '<div class=\"rij\"><button type=\"button\" class=\"bknop hoofd\" onclick=\"openUitnodigen(\\'' + esc(b.id) + '\\')\"' + (b.sites.length ? '' : ' disabled title=\"Voeg eerst een site toe\"') + '>✉ Iemand uitnodigen</button></div>';\n\n        var open = B.uitnodigingen.filter(function (u) { return u.bedrijfId === b.id; });\n        if (open.length) {\n          html += '<div class=\"sub\">Open uitnodigingen</div><table><tr><th>Voor</th><th>Rol</th><th>E-mail</th><th>Geldig tot</th><th></th></tr>' + open.map(function (u) {\n            return '<tr><td>' + esc(u.site ? u.siteNaam : b.naam + ' (alle sites)') + '</td><td>' + esc(u.rol) + '</td><td>' + esc(u.email || 'iedereen met de link') + '</td><td>' + datum(u.verloopt) + '</td><td>' +\n              '<button type=\"button\" class=\"bknop mini\" onclick=\"deelCode(\\'' + esc(u.code) + '\\')\">Delen</button> ' +\n              '<button type=\"button\" class=\"bknop mini\" onclick=\"kopieerTekst(\\'' + esc(u.link) + '\\')\">Kopiëren</button> ' +\n              '<button type=\"button\" class=\"bknop mini rood\" onclick=\"intrekken(\\'' + esc(u.code) + '\\')\">Intrekken</button></td></tr>';\n          }).join('') + '</table>';\n        }\n        var mensen = B.gebruikers.filter(function (u) { return u.bedrijf === b.id; });\n        html += '<div class=\"sub\">Gebruikers (' + mensen.length + ')</div>';\n        html += mensen.length ? '<table><tr><th>Naam</th><th>Status</th><th>Site</th><th>Rol</th></tr>' +\n          mensen.map(function (u) { return gebruikerRij(u, b.sites, B.superadmin, (B.superadmin || u.rol === 'Bedrijfsadmin') ? 'Alle sites van ' + b.naam : ''); }).join('') + '</table>'\n          : '<p class=\"leeg\">Nog niemand. Nodig iemand uit met de knop hierboven.</p>';\n        html += '</div>';\n      });\n      if (B.superadmin) {\n        var zonder = B.gebruikers.filter(function (u) { return !u.bedrijf; });\n        var alleSites = [];\n        B.bedrijven.forEach(function (b) { b.sites.forEach(function (s) { alleSites.push({ code: s.code, naam: b.naam + ' ' + s.naam }); }); });\n        html += '<div class=\"kaart\"><h2>Gebruikers zonder bedrijf <span class=\"tel\">(' + zonder.length + ')</span></h2>' +\n          '<p class=\"uitleg\">Deze mensen zien nog alles, zoals vroeger. Kies een site om ze alleen die site te laten zien.</p>' +\n          (zonder.length ? '<table><tr><th>Naam</th><th>Status</th><th>Site</th><th>Rol</th></tr>' +\n            zonder.map(function (u) { return gebruikerRij(u, alleSites, true, '— Geen bedrijf (ziet alles)'); }).join('') + '</table>' : '<p class=\"leeg\">Iedereen heeft een bedrijf.</p>') +\n          '</div>';\n      }\n      $('bwrap').innerHTML = html;\n    }\n\n    function bedrijfToevoegen() {\n      var naam = $('b-nieuw').value.trim();\n      if (!naam) { toast('Vul de naam van het bedrijf in'); return; }\n      bserver('dashBedrijfOpslaan', [{ naam: naam }], function (b) { nieuwBeheer(b); toast('Bedrijf ' + naam + ' toegevoegd'); }, toast);\n    }\n    function bedrijfHernoemen(id) {\n      var naam = prompt('Nieuwe naam voor ' + bedrijfVan(id).naam + ':', bedrijfVan(id).naam);\n      if (!naam || !naam.trim()) return;\n      bserver('dashBedrijfOpslaan', [{ id: id, naam: naam.trim() }], function (b) { nieuwBeheer(b); toast('Naam gewijzigd'); }, toast);\n    }\n    function siteToevoegen(bid) {\n      var code = $('s-code-' + bid).value.trim(), naam = $('s-naam-' + bid).value.trim();\n      if (!code || !naam) { toast('Vul de sitecode en de naam in'); return; }\n      bserver('dashSiteOpslaan', [{ bedrijfId: bid, code: code, naam: naam }], function (b) { nieuwBeheer(b); toast('Site ' + naam + ' (' + code + ') opgeslagen'); laad(false); }, toast);\n    }\n    function gebruikerZetten(sel) {\n      var email = sel.getAttribute('data-email');\n      var rij = sel.closest('tr');\n      var site = rij.querySelector('select[data-veld=\"site\"]').value;\n      var rolSel = rij.querySelector('select[data-veld=\"rol\"]');\n      var rol = rolSel ? rolSel.value : '';\n      sel.disabled = true;\n      bserver('dashGebruikerSite', [email, site, rol], function (b) { nieuwBeheer(b); toast('Opgeslagen'); }, function (f) { sel.disabled = false; toast(f); tekenBeheer(); });\n    }\n\n    function openUitnodigen(bid) {\n      U.bedrijfId = bid; U.nieuw = null;\n      var b = bedrijfVan(bid);\n      $('utitel').textContent = 'Iemand uitnodigen · ' + b.naam;\n      $('u-rol').value = 'Gebruiker';\n      $('u-rol').hidden = $('u-rollabel').hidden = !D.beheer.superadmin;\n      $('u-email').value = ''; $('u-fout').textContent = '';\n      $('u-maak').disabled = false; $('u-maak').textContent = 'Uitnodiging maken';\n      $('u-form').hidden = false; $('u-klaar').hidden = true;\n      uSites();\n      $('uvenster').hidden = false;\n    }\n    function uSites() {\n      var b = bedrijfVan(U.bedrijfId);\n      var admin = $('u-rol').value === 'Bedrijfsadmin';\n      $('u-site').innerHTML = siteOpties(b.sites, '', admin ? 'Alle sites van ' + b.naam : '');\n    }\n    function uitnodigingMaken() {\n      var p = { bedrijfId: U.bedrijfId, site: $('u-site').value, rol: $('u-rol').hidden ? 'Gebruiker' : $('u-rol').value, email: $('u-email').value.trim() };\n      $('u-maak').disabled = true; $('u-maak').textContent = 'Bezig…'; $('u-fout').textContent = '';\n      bserver('dashUitnodigen', [p], function (b) {\n        U.nieuw = b.nieuw; D.beheer = b; tekenBeheer();\n        $('u-form').hidden = true; $('u-klaar').hidden = false;\n        $('u-tekst').innerHTML = 'Uitnodiging klaar voor <b>' + esc(b.nieuw.waar) + '</b> (' + esc(b.nieuw.rol) + '), geldig tot ' + datum(b.nieuw.verloopt) + '. Deel deze link:';\n        $('u-link').textContent = b.nieuw.link;\n      }, function (f) { $('u-fout').textContent = f; $('u-maak').disabled = false; $('u-maak').textContent = 'Uitnodiging maken'; });\n    }\n    function deelTekst(n) {\n      return 'Je bent uitgenodigd voor Cleaning Melding (' + n.waar + '). Open deze link, maak je account en je kan meteen aan de slag:\\n' + n.link;\n    }\n    function deelUitnodiging(n) {\n      if (!n) return;\n      if (navigator.share) { navigator.share({ title: 'Uitnodiging Cleaning Melding', text: deelTekst(n) }).catch(function () { }); return; }\n      location.href = 'mailto:?subject=' + encodeURIComponent('Uitnodiging Cleaning Melding') + '&body=' + encodeURIComponent(deelTekst(n));\n    }\n    function deelCode(code) {\n      var u = D.beheer.uitnodigingen.filter(function (x) { return x.code === code; })[0];\n      if (u) deelUitnodiging({ link: u.link, waar: u.site ? u.siteNaam : bedrijfVan(u.bedrijfId).naam });\n    }\n    function intrekken(code) {\n      if (!confirm('Deze uitnodiging intrekken? De link werkt daarna niet meer.')) return;\n      bserver('dashUitnodigingIntrekken', [code], function (b) { nieuwBeheer(b); toast('Uitnodiging ingetrokken'); }, toast);\n    }\n    function kopieerTekst(tekst) {\n      var klaar = function () { toast('Link gekopieerd'); };\n      var reserve = function () {\n        var t = document.createElement('textarea'); t.value = tekst; document.body.appendChild(t); t.select();\n        try { document.execCommand('copy'); klaar(); } catch (e) { prompt('Kopieer deze link:', tekst); }\n        t.remove();\n      };\n      if (navigator.clipboard) navigator.clipboard.writeText(tekst).then(klaar, reserve); else reserve();\n    }\n\n    // Start: onthouden login gebruiken, anders het inlogscherm\n    toonUitnodiging();\n    verversToken = lees('dashRT');\n    if (verversToken) { $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; nieuwToken().then(function () { naLogin(); }, function () { toonLogin(''); }); }\n    setInterval(function () { if (D && idToken) laad(false); }, 60000);\n  </script>\n</body>\n</html>\n";
var PRIVACY_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Privacyverklaring – YP Software Solutions</title>\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; font-size: 15px; line-height: 1.55; }\n  header { background: #fff; border-top: 6px solid #0B6E78; border-bottom: 1px solid #E3E6EA; padding: 18px 20px 14px; position: relative; }\n  header h1 { margin: 0; font-size: 22px; padding-right: 130px; }\n  header p { margin: 4px 0 0; color: #56606B; font-size: 13px; }\n  .taal { position: absolute; top: 16px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #0B6E78; color: #fff; }\n  main { max-width: 760px; margin: 0 auto; padding: 8px 18px 40px; }\n  h2 { font-size: 18px; margin: 28px 0 8px; color: #0B6E78; }\n  h3 { font-size: 15px; margin: 18px 0 6px; }\n  table { border-collapse: collapse; width: 100%; background: #fff; border-radius: 10px; overflow: hidden; font-size: 14px; }\n  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #EEF0F2; vertical-align: top; }\n  th { background: #FAFBFC; font-size: 13px; color: #56606B; }\n  .kaart { background: #fff; border-radius: 12px; padding: 12px 14px; }\n  a { color: #0B6E78; }\n  footer { text-align: center; color: #56606B; font-size: 12px; padding: 0 16px 30px; }\n  [hidden] { display: none !important; }\n</style>\n</head>\n<body>\n<header>\n  <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n    <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n    <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n    <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n  </div>\n  <h1 id=\"kop\">Privacyverklaring</h1>\n  <p id=\"sub\">Cleaning Melding &amp; Automaten app · versie van 7 december 2026</p>\n</header>\n\n<!-- ======================= NEDERLANDS ======================= -->\n<main lang=\"nl\" id=\"nl\">\n  <h2>1. Wie zijn wij?</h2>\n  <p>Deze privacyverklaring geldt voor de apps en QR-webpagina's van <b>YP Software Solutions</b>:</p>\n  <ul>\n    <li><b>Cleaning Melding</b>: meldingen en complimenten over sanitair en schoonmaak via QR-codes, registraties van de schoonmaakploeg en een overzicht voor de kuisploeg;</li>\n    <li><b>Automaten app</b>: beheer van drank-, snack- en koffieautomaten, voorraad en houdbaarheidsdata, en meldingen over koffieautomaten via QR-codes.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp<br>E-mail: <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Rolverdeling.</b> De apps worden gebruikt op de site van een bedrijf (de <i>klant</i>). Voor gegevens die op een site van de klant worden verzameld, is de klant verwerkingsverantwoordelijke en treedt YP Software Solutions op als verwerker namens de klant. Voor de gebruikersaccounts en de technische werking van de apps is YP Software Solutions verwerkingsverantwoordelijke.</p>\n\n  <h2>2. Welke gegevens verwerken we?</h2>\n  <p>We verzamelen alleen wat nodig is om een melding op te volgen of de apps te laten werken.</p>\n\n  <h3>Cleaning Melding – QR-pagina voor meldingen</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td>Alles in orde of er is een probleem, en welk probleem</td><td>Ja</td></tr>\n    <tr><td>Opmerking of compliment</td><td>Nee</td></tr>\n    <tr><td><b>Je naam</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Intern personeelsnummer</td><td>Nee</td></tr>\n    <tr><td>GSM- of intern telefoonnummer om je terug te bellen</td><td>Nee</td></tr>\n    <tr><td>Locatie van de QR-code, tijdstip en gekozen taal</td><td>Automatisch</td></tr>\n  </table>\n  <p>Opmerkingen in het Frans of Engels worden automatisch naar het Nederlands vertaald met Google Translate. Het origineel blijft bij de melding staan.</p>\n\n  <h3>Cleaning Melding – registratiepagina en overzicht van de kuisploeg</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td><b>Je naam</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Aangevinkte taken, locatie en tijdstip</td><td>Ja</td></tr>\n    <tr><td>Wie een melding als opgelost heeft gezet, en wanneer</td><td>Automatisch</td></tr>\n  </table>\n  <p>Je naam en gekozen taal worden ook in de browser van je gsm bewaard, zodat je ze niet telkens opnieuw moet typen.</p>\n\n  <h3>Automaten app – QR-pagina voor een koffieautomaat</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td>Welk probleem er is</td><td>Ja</td></tr>\n    <tr><td>Opmerking</td><td>Nee</td></tr>\n    <tr><td><b>Je naam</b> en <b>je e-mailadres</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Maximaal 2 extra e-mailadressen</td><td>Nee</td></tr>\n    <tr><td>Automaat, locatie, tijdstip, referentienummer en taal</td><td>Automatisch</td></tr>\n  </table>\n  <p>Je krijgt een ontvangstbevestiging per e-mail en een tweede e-mail zodra het probleem is opgelost. De melding, met je naam en e-mailadres, wordt doorgestuurd naar de ontvangers die voor die automaat zijn ingesteld (bv. de cateraar of de klant).</p>\n\n  <h3>Gebruikers van de apps en het dashboard</h3>\n  <ul>\n    <li><b>Inloggen</b> via Firebase Authentication: met e-mail en wachtwoord, of bij Cleaning Melding ook met een Google-account.</li>\n    <li><b>Bewaard over jou:</b> naam, e-mailadres, status, rol en toegangsrechten, datum van aanvraag en wanneer je laatst actief was.</li>\n    <li><b>Logboek:</b> aanmelden, afmelden, ontgrendelen, bezoeken aan het dashboard en wijzigingen in de voorraad, met tijdstip. Wanneer iemand het dashboard van Cleaning Melding opent of lang openhoudt, krijgen de beheerders een pushmelding.</li>\n    <li><b>Pushmeldingen:</b> een code van je toestel (push-token) om meldingen te sturen.</li>\n    <li><b>Vingerafdruk:</b> de Automaten app kan je ontgrendelen met vingerafdruk of gezichtsherkenning. Dat gebeurt volledig door Android; de app krijgt je vingerafdruk nooit te zien.</li>\n  </ul>\n\n  <h3>Automaten app – foto's</h3>\n  <p>De camera wordt gebruikt om barcodes en QR-codes te scannen, een houdbaarheidsdatum van een etiket te lezen en voorraad te tellen. Die foto's worden op het toestel zelf verwerkt. Je kan ook een foto van een product opslaan. Het gaat altijd om foto's van producten, niet van personen.</p>\n\n  <h3>Wat we niet verwerken</h3>\n  <p>Geen GPS-locatie van je toestel, geen contacten, geen gevoelige gegevens, geen advertenties en geen tracking- of marketingcookies.</p>\n\n  <h2>3. Waarom en op welke grondslag?</h2>\n  <table>\n    <tr><th>Doel</th><th>Rechtsgrond (AVG art. 6)</th></tr>\n    <tr><td>Meldingen ontvangen, opvolgen en doorsturen. Je naam is verplicht om misbruik te voorkomen en om te weten bij wie we terechtkunnen met vragen.</td><td>Gerechtvaardigd belang van de klant</td></tr>\n    <tr><td>Je terugbellen</td><td>Toestemming (je vult je nummer zelf in)</td></tr>\n    <tr><td>Je per e-mail op de hoogte houden van je koffiemelding</td><td>Gerechtvaardigd belang</td></tr>\n    <tr><td>Accounts aanmaken, goedkeuren en beveiligen; logboeken</td><td>Uitvoering van de overeenkomst, beveiliging</td></tr>\n    <tr><td>Schoonmaak, voorraad en houdbaarheid opvolgen en rapporteren</td><td>Gerechtvaardigd belang van de klant</td></tr>\n    <tr><td>Foutopsporing en updates</td><td>Gerechtvaardigd belang van YP Software Solutions</td></tr>\n  </table>\n  <p>We gebruiken de gegevens niet voor andere doelen en verkopen ze nooit.</p>\n\n  <h2>4. Wie kan de gegevens zien?</h2>\n  <ul>\n    <li>Goedgekeurde gebruikers, volgens hun rol. Op het overzicht voor de kuisploeg zijn open meldingen met de naam van de melder zichtbaar.</li>\n    <li>De beheerders (YP Software Solutions en de beheerders van de klant).</li>\n    <li>De ontvangers die per koffieautomaat zijn ingesteld.</li>\n    <li>Technische dienstverleners: Google (Sheets, Docs, Apps Script, Gmail, Translate), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) en GitHub (alleen app-updates).</li>\n  </ul>\n\n  <h2>5. Waar worden de gegevens bewaard?</h2>\n  <p>Cleaning Melding: in een Google Sheet van YP Software Solutions. Automaten app: in Google Cloud Firestore (Firebase) en in een Google Doc voor de koffiemeldingen. Google kan gegevens ook buiten de Europese Economische Ruimte verwerken, op basis van de standaardcontractbepalingen van de Europese Commissie en het EU-VS Data Privacy Framework.</p>\n\n  <h2>6. Hoe lang bewaren we de gegevens?</h2>\n  <table>\n    <tr><th>Gegevens</th><th>Bewaartermijn</th></tr>\n    <tr><td>Meldingen en complimenten</td><td>12 maanden</td></tr>\n    <tr><td>Naam, intern nummer en telefoonnummer bij een melding</td><td>3 maanden nadat de melding is opgelost</td></tr>\n    <tr><td>Koffiemeldingen</td><td>12 maanden</td></tr>\n    <tr><td>Naam en e-mailadressen bij een koffiemelding</td><td>3 maanden nadat de melding is opgelost</td></tr>\n    <tr><td>Registraties van de schoonmaakploeg</td><td>24 maanden</td></tr>\n    <tr><td>Logboeken van aanmeldingen en dashboardbezoeken</td><td>6 maanden</td></tr>\n    <tr><td>Gebruikersaccounts</td><td>Verwijderd na 12 maanden zonder gebruik, of wanneer de gebruiker vertrekt</td></tr>\n    <tr><td>Automaten, voorraad en houdbaarheid</td><td>Zolang de klant de app gebruikt</td></tr>\n  </table>\n  <p>Na deze termijnen bewaren we alleen nog anonieme aantallen (bv. het aantal meldingen per plaats per maand). Wanneer een klant stopt, verwijderen we diens gegevens binnen 60 dagen, tenzij de klant een export vraagt.</p>\n\n  <h2>7. Beveiliging</h2>\n  <p>Alleen goedgekeurde gebruikers kunnen inloggen. Wachtwoorden worden beheerd door Firebase Authentication en zijn nooit leesbaar voor ons. Alle verbindingen zijn versleuteld (HTTPS).</p>\n\n  <h2>8. Toestemmingen op je gsm</h2>\n  <table>\n    <tr><th>Toestemming</th><th>Waarvoor</th></tr>\n    <tr><td>Internet en netwerkstatus</td><td>Gegevens ophalen en versturen</td></tr>\n    <tr><td>Meldingen</td><td>Nieuwe meldingen, toegangsaanvragen, houdbaarheid en voorraad</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Een link op een NFC-sticker schrijven</td></tr>\n    <tr><td>Camera (Automaten app)</td><td>Barcodes, QR-codes, etiketten en productfoto's</td></tr>\n    <tr><td>Vingerafdruk (Automaten app)</td><td>De app ontgrendelen</td></tr>\n    <tr><td>Apps installeren (Automaten app)</td><td>Updates installeren</td></tr>\n  </table>\n\n  <h2>9. Jouw rechten</h2>\n  <p>Je hebt het recht om je gegevens in te zien, te laten verbeteren of verwijderen, de verwerking te laten beperken, bezwaar te maken en je gegevens op te vragen. Gaf je toestemming (bv. voor je telefoonnummer), dan kan je die altijd intrekken. Mail naar <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a>; we antwoorden binnen één maand.</p>\n  <p>Ben je niet tevreden, dan kan je klacht indienen bij de Gegevensbeschermingsautoriteit, Drukpersstraat 35, 1000 Brussel – <a href=\"https://www.gegevensbeschermingsautoriteit.be\" target=\"_blank\" rel=\"noopener\">www.gegevensbeschermingsautoriteit.be</a>.</p>\n\n  <h2>10. Minderjarigen</h2>\n  <p>De apps zijn bedoeld voor gebruik op de werkplek en niet gericht op kinderen jonger dan 16 jaar.</p>\n\n  <h2>11. Wijzigingen</h2>\n  <p>We kunnen deze verklaring aanpassen als de apps veranderen. De datum bovenaan toont de laatste versie.</p>\n</main>\n\n<!-- ======================= FRANÇAIS ======================= -->\n<main lang=\"fr\" id=\"fr\" hidden>\n  <h2>1. Qui sommes-nous ?</h2>\n  <p>Cette déclaration de confidentialité s'applique aux applications et aux pages web QR de <b>YP Software Solutions</b> :</p>\n  <ul>\n    <li><b>Cleaning Melding</b> : signalements et compliments sur les sanitaires et le nettoyage via des codes QR, enregistrements de l'équipe de nettoyage et aperçu pour l'équipe ;</li>\n    <li><b>Automaten app</b> : gestion des distributeurs de boissons, de snacks et de café, du stock et des dates de péremption, et signalements sur les machines à café via des codes QR.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp (Belgique)<br>E-mail : <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Répartition des rôles.</b> Les applications sont utilisées sur le site d'une entreprise (le <i>client</i>). Pour les données collectées sur un site du client, le client est responsable du traitement et YP Software Solutions agit comme sous-traitant pour le compte du client. Pour les comptes utilisateurs et le fonctionnement technique des applications, YP Software Solutions est responsable du traitement.</p>\n\n  <h2>2. Quelles données traitons-nous ?</h2>\n  <p>Nous ne collectons que ce qui est nécessaire pour traiter un signalement ou faire fonctionner les applications.</p>\n\n  <h3>Cleaning Melding – page QR de signalement</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td>Tout est en ordre ou il y a un problème, et lequel</td><td>Oui</td></tr>\n    <tr><td>Remarque ou compliment</td><td>Non</td></tr>\n    <tr><td><b>Votre nom</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Numéro interne du personnel</td><td>Non</td></tr>\n    <tr><td>Numéro de GSM ou interne pour vous rappeler</td><td>Non</td></tr>\n    <tr><td>Emplacement du code QR, heure et langue choisie</td><td>Automatique</td></tr>\n  </table>\n  <p>Les remarques en français ou en anglais sont automatiquement traduites en néerlandais avec Google Traduction. L'original reste joint au signalement.</p>\n\n  <h3>Cleaning Melding – page d'enregistrement et aperçu de l'équipe de nettoyage</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td><b>Votre nom</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Tâches cochées, emplacement et heure</td><td>Oui</td></tr>\n    <tr><td>Qui a marqué un signalement comme résolu, et quand</td><td>Automatique</td></tr>\n  </table>\n  <p>Votre nom et la langue choisie sont aussi conservés dans le navigateur de votre GSM, pour ne pas devoir les retaper.</p>\n\n  <h3>Automaten app – page QR d'une machine à café</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td>Quel est le problème</td><td>Oui</td></tr>\n    <tr><td>Remarque</td><td>Non</td></tr>\n    <tr><td><b>Votre nom</b> et <b>votre adresse e-mail</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Au maximum 2 adresses e-mail supplémentaires</td><td>Non</td></tr>\n    <tr><td>Machine, emplacement, heure, numéro de référence et langue</td><td>Automatique</td></tr>\n  </table>\n  <p>Vous recevez un accusé de réception par e-mail, puis un second e-mail dès que le problème est résolu. Le signalement, avec votre nom et votre adresse e-mail, est transmis aux destinataires configurés pour cette machine (par ex. le traiteur ou le client).</p>\n\n  <h3>Utilisateurs des applications et du tableau de bord</h3>\n  <ul>\n    <li><b>Connexion</b> via Firebase Authentication : avec e-mail et mot de passe, ou pour Cleaning Melding aussi avec un compte Google.</li>\n    <li><b>Données conservées :</b> nom, adresse e-mail, statut, rôle et droits d'accès, date de la demande et dernière activité.</li>\n    <li><b>Journal :</b> connexions, déconnexions, déverrouillages, consultations du tableau de bord et modifications du stock, avec l'heure. Quand quelqu'un ouvre le tableau de bord de Cleaning Melding ou le laisse ouvert longtemps, les administrateurs reçoivent une notification.</li>\n    <li><b>Notifications push :</b> un code de votre appareil (jeton push) pour envoyer des notifications.</li>\n    <li><b>Empreinte digitale :</b> l'Automaten app peut être déverrouillée par empreinte digitale ou reconnaissance faciale. Cela est entièrement géré par Android ; l'application ne voit jamais votre empreinte.</li>\n  </ul>\n\n  <h3>Automaten app – photos</h3>\n  <p>L'appareil photo sert à scanner des codes-barres et des codes QR, à lire une date de péremption sur une étiquette et à compter le stock. Ces photos sont traitées sur l'appareil même. Vous pouvez aussi enregistrer une photo d'un produit. Il s'agit toujours de photos de produits, jamais de personnes.</p>\n\n  <h3>Ce que nous ne traitons pas</h3>\n  <p>Pas de localisation GPS de votre appareil, pas de contacts, pas de données sensibles, pas de publicité et pas de cookies de suivi ou de marketing.</p>\n\n  <h2>3. Pourquoi et sur quelle base ?</h2>\n  <table>\n    <tr><th>Finalité</th><th>Base légale (RGPD art. 6)</th></tr>\n    <tr><td>Recevoir, suivre et transmettre les signalements. Votre nom est obligatoire pour éviter les abus et savoir à qui s'adresser en cas de question.</td><td>Intérêt légitime du client</td></tr>\n    <tr><td>Vous rappeler</td><td>Consentement (vous indiquez vous-même votre numéro)</td></tr>\n    <tr><td>Vous tenir informé par e-mail de votre signalement café</td><td>Intérêt légitime</td></tr>\n    <tr><td>Créer, approuver et sécuriser les comptes ; journaux</td><td>Exécution du contrat, sécurité</td></tr>\n    <tr><td>Suivre et rapporter le nettoyage, le stock et les dates de péremption</td><td>Intérêt légitime du client</td></tr>\n    <tr><td>Correction d'erreurs et mises à jour</td><td>Intérêt légitime de YP Software Solutions</td></tr>\n  </table>\n  <p>Nous n'utilisons pas les données à d'autres fins et ne les vendons jamais.</p>\n\n  <h2>4. Qui peut voir les données ?</h2>\n  <ul>\n    <li>Les utilisateurs approuvés, selon leur rôle. Sur l'aperçu de l'équipe de nettoyage, les signalements ouverts sont visibles avec le nom de la personne qui a signalé.</li>\n    <li>Les administrateurs (YP Software Solutions et les administrateurs du client).</li>\n    <li>Les destinataires configurés pour chaque machine à café.</li>\n    <li>Prestataires techniques : Google (Sheets, Docs, Apps Script, Gmail, Traduction), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) et GitHub (uniquement les mises à jour de l'application).</li>\n  </ul>\n\n  <h2>5. Où les données sont-elles conservées ?</h2>\n  <p>Cleaning Melding : dans une Google Sheet de YP Software Solutions. Automaten app : dans Google Cloud Firestore (Firebase) et dans un Google Doc pour les signalements café. Google peut aussi traiter des données en dehors de l'Espace économique européen, sur la base des clauses contractuelles types de la Commission européenne et du EU-US Data Privacy Framework.</p>\n\n  <h2>6. Combien de temps conservons-nous les données ?</h2>\n  <table>\n    <tr><th>Données</th><th>Durée de conservation</th></tr>\n    <tr><td>Signalements et compliments</td><td>12 mois</td></tr>\n    <tr><td>Nom, numéro interne et téléphone liés à un signalement</td><td>3 mois après la résolution du signalement</td></tr>\n    <tr><td>Signalements café</td><td>12 mois</td></tr>\n    <tr><td>Nom et adresses e-mail liés à un signalement café</td><td>3 mois après la résolution du signalement</td></tr>\n    <tr><td>Enregistrements de l'équipe de nettoyage</td><td>24 mois</td></tr>\n    <tr><td>Journaux de connexion et de consultation du tableau de bord</td><td>6 mois</td></tr>\n    <tr><td>Comptes utilisateurs</td><td>Supprimés après 12 mois d'inactivité, ou au départ de l'utilisateur</td></tr>\n    <tr><td>Distributeurs, stock et dates de péremption</td><td>Tant que le client utilise l'application</td></tr>\n  </table>\n  <p>Après ces délais, nous ne conservons que des chiffres anonymes (par ex. le nombre de signalements par endroit et par mois). Si un client arrête, nous supprimons ses données dans les 60 jours, sauf s'il demande un export.</p>\n\n  <h2>7. Sécurité</h2>\n  <p>Seuls les utilisateurs approuvés peuvent se connecter. Les mots de passe sont gérés par Firebase Authentication et ne nous sont jamais lisibles. Toutes les connexions sont chiffrées (HTTPS).</p>\n\n  <h2>8. Autorisations sur votre GSM</h2>\n  <table>\n    <tr><th>Autorisation</th><th>Utilisation</th></tr>\n    <tr><td>Internet et état du réseau</td><td>Recevoir et envoyer des données</td></tr>\n    <tr><td>Notifications</td><td>Nouveaux signalements, demandes d'accès, péremption et stock</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Écrire un lien sur un autocollant NFC</td></tr>\n    <tr><td>Appareil photo (Automaten app)</td><td>Codes-barres, codes QR, étiquettes et photos de produits</td></tr>\n    <tr><td>Empreinte digitale (Automaten app)</td><td>Déverrouiller l'application</td></tr>\n    <tr><td>Installer des applications (Automaten app)</td><td>Installer les mises à jour</td></tr>\n  </table>\n\n  <h2>9. Vos droits</h2>\n  <p>Vous avez le droit d'accéder à vos données, de les faire rectifier ou effacer, d'en limiter le traitement, de vous y opposer et d'en obtenir une copie. Si vous avez donné votre consentement (par ex. pour votre numéro de téléphone), vous pouvez le retirer à tout moment. Écrivez à <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a> ; nous répondons dans un délai d'un mois.</p>\n  <p>Si vous n'êtes pas satisfait, vous pouvez introduire une plainte auprès de l'Autorité de protection des données, rue de la Presse 35, 1000 Bruxelles – <a href=\"https://www.autoriteprotectiondonnees.be\" target=\"_blank\" rel=\"noopener\">www.autoriteprotectiondonnees.be</a>.</p>\n\n  <h2>10. Mineurs</h2>\n  <p>Les applications sont destinées à un usage sur le lieu de travail et ne s'adressent pas aux enfants de moins de 16 ans.</p>\n\n  <h2>11. Modifications</h2>\n  <p>Nous pouvons adapter cette déclaration si les applications changent. La date en haut indique la dernière version.</p>\n</main>\n\n<!-- ======================= ENGLISH ======================= -->\n<main lang=\"en\" id=\"en\" hidden>\n  <h2>1. Who are we?</h2>\n  <p>This privacy statement applies to the apps and QR web pages of <b>YP Software Solutions</b>:</p>\n  <ul>\n    <li><b>Cleaning Melding</b>: reports and compliments about restrooms and cleaning via QR codes, logs by the cleaning team and an overview for the cleaning crew;</li>\n    <li><b>Automaten app</b>: management of drink, snack and coffee machines, stock and expiry dates, and coffee machine reports via QR codes.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp (Belgium)<br>Email: <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Roles.</b> The apps are used at a company's site (the <i>client</i>). For data collected at a client's site, the client is the controller and YP Software Solutions acts as processor on the client's behalf. For user accounts and the technical operation of the apps, YP Software Solutions is the controller.</p>\n\n  <h2>2. What data do we process?</h2>\n  <p>We only collect what is needed to follow up a report or to make the apps work.</p>\n\n  <h3>Cleaning Melding – QR report page</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td>All good or there is a problem, and which problem</td><td>Yes</td></tr>\n    <tr><td>Comment or compliment</td><td>No</td></tr>\n    <tr><td><b>Your name</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Staff number</td><td>No</td></tr>\n    <tr><td>Mobile or internal phone number so we can call you back</td><td>No</td></tr>\n    <tr><td>Location of the QR code, time and chosen language</td><td>Automatic</td></tr>\n  </table>\n  <p>Comments in French or English are automatically translated into Dutch with Google Translate. The original stays with the report.</p>\n\n  <h3>Cleaning Melding – cleaning log page and cleaning crew overview</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td><b>Your name</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Tasks ticked, location and time</td><td>Yes</td></tr>\n    <tr><td>Who marked a report as solved, and when</td><td>Automatic</td></tr>\n  </table>\n  <p>Your name and chosen language are also stored in your phone's browser, so you don't have to type them again.</p>\n\n  <h3>Automaten app – QR page for a coffee machine</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td>What the problem is</td><td>Yes</td></tr>\n    <tr><td>Comment</td><td>No</td></tr>\n    <tr><td><b>Your name</b> and <b>your email address</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Up to 2 extra email addresses</td><td>No</td></tr>\n    <tr><td>Machine, location, time, reference number and language</td><td>Automatic</td></tr>\n  </table>\n  <p>You receive a confirmation email, and a second email as soon as the problem is fixed. The report, with your name and email address, is forwarded to the recipients set up for that machine (e.g. the caterer or the client).</p>\n\n  <h3>Users of the apps and the dashboard</h3>\n  <ul>\n    <li><b>Sign-in</b> via Firebase Authentication: with email and password, or for Cleaning Melding also with a Google account.</li>\n    <li><b>Stored about you:</b> name, email address, status, role and access rights, date of request and when you were last active.</li>\n    <li><b>Log:</b> sign-ins, sign-outs, unlocks, dashboard visits and stock changes, with time. When someone opens the Cleaning Melding dashboard or keeps it open for a long time, the administrators get a notification.</li>\n    <li><b>Push notifications:</b> a code for your device (push token) to send notifications.</li>\n    <li><b>Fingerprint:</b> the Automaten app can be unlocked with your fingerprint or face. This is handled entirely by Android; the app never sees your fingerprint.</li>\n  </ul>\n\n  <h3>Automaten app – photos</h3>\n  <p>The camera is used to scan barcodes and QR codes, to read an expiry date from a label and to count stock. These photos are processed on the device itself. You can also save a photo of a product. These are always photos of products, never of people.</p>\n\n  <h3>What we do not process</h3>\n  <p>No GPS location of your device, no contacts, no sensitive data, no advertising and no tracking or marketing cookies.</p>\n\n  <h2>3. Why, and on what legal basis?</h2>\n  <table>\n    <tr><th>Purpose</th><th>Legal basis (GDPR art. 6)</th></tr>\n    <tr><td>Receiving, following up and forwarding reports. Your name is required to prevent misuse and so we know whom to contact with questions.</td><td>Legitimate interest of the client</td></tr>\n    <tr><td>Calling you back</td><td>Consent (you enter your number yourself)</td></tr>\n    <tr><td>Keeping you informed by email about your coffee report</td><td>Legitimate interest</td></tr>\n    <tr><td>Creating, approving and securing accounts; logs</td><td>Performance of the contract, security</td></tr>\n    <tr><td>Following up and reporting on cleaning, stock and expiry dates</td><td>Legitimate interest of the client</td></tr>\n    <tr><td>Troubleshooting and updates</td><td>Legitimate interest of YP Software Solutions</td></tr>\n  </table>\n  <p>We do not use the data for any other purpose and never sell it.</p>\n\n  <h2>4. Who can see the data?</h2>\n  <ul>\n    <li>Approved users, according to their role. On the cleaning crew overview, open reports are visible with the name of the person who reported them.</li>\n    <li>The administrators (YP Software Solutions and the client's administrators).</li>\n    <li>The recipients set up for each coffee machine.</li>\n    <li>Technical service providers: Google (Sheets, Docs, Apps Script, Gmail, Translate), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) and GitHub (app updates only).</li>\n  </ul>\n\n  <h2>5. Where is the data stored?</h2>\n  <p>Cleaning Melding: in a Google Sheet owned by YP Software Solutions. Automaten app: in Google Cloud Firestore (Firebase) and in a Google Doc for coffee reports. Google may also process data outside the European Economic Area, based on the European Commission's standard contractual clauses and the EU-US Data Privacy Framework.</p>\n\n  <h2>6. How long do we keep the data?</h2>\n  <table>\n    <tr><th>Data</th><th>Retention period</th></tr>\n    <tr><td>Reports and compliments</td><td>12 months</td></tr>\n    <tr><td>Name, staff number and phone number with a report</td><td>3 months after the report is solved</td></tr>\n    <tr><td>Coffee reports</td><td>12 months</td></tr>\n    <tr><td>Name and email addresses with a coffee report</td><td>3 months after the report is solved</td></tr>\n    <tr><td>Cleaning team logs</td><td>24 months</td></tr>\n    <tr><td>Logs of sign-ins and dashboard visits</td><td>6 months</td></tr>\n    <tr><td>User accounts</td><td>Deleted after 12 months without use, or when the user leaves</td></tr>\n    <tr><td>Machines, stock and expiry dates</td><td>As long as the client uses the app</td></tr>\n  </table>\n  <p>After these periods we only keep anonymous counts (e.g. the number of reports per place per month). When a client stops, we delete its data within 60 days, unless the client asks for an export.</p>\n\n  <h2>7. Security</h2>\n  <p>Only approved users can sign in. Passwords are managed by Firebase Authentication and are never readable by us. All connections are encrypted (HTTPS).</p>\n\n  <h2>8. Permissions on your phone</h2>\n  <table>\n    <tr><th>Permission</th><th>Used for</th></tr>\n    <tr><td>Internet and network state</td><td>Receiving and sending data</td></tr>\n    <tr><td>Notifications</td><td>New reports, access requests, expiry dates and stock</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Writing a link to an NFC sticker</td></tr>\n    <tr><td>Camera (Automaten app)</td><td>Barcodes, QR codes, labels and product photos</td></tr>\n    <tr><td>Fingerprint (Automaten app)</td><td>Unlocking the app</td></tr>\n    <tr><td>Install apps (Automaten app)</td><td>Installing updates</td></tr>\n  </table>\n\n  <h2>9. Your rights</h2>\n  <p>You have the right to access your data, have it corrected or deleted, restrict its processing, object to it and receive a copy. If you gave consent (e.g. for your phone number), you can withdraw it at any time. Email <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a>; we reply within one month.</p>\n  <p>If you are not satisfied, you can lodge a complaint with the Belgian Data Protection Authority, Rue de la Presse 35, 1000 Brussels – <a href=\"https://www.dataprotectionauthority.be\" target=\"_blank\" rel=\"noopener\">www.dataprotectionauthority.be</a>.</p>\n\n  <h2>10. Minors</h2>\n  <p>The apps are intended for use in the workplace and are not aimed at children under 16.</p>\n\n  <h2>11. Changes</h2>\n  <p>We may update this statement when the apps change. The date at the top shows the latest version.</p>\n</main>\n\n<footer>© 2026 YP Software Solutions – Yves Polaster</footer>\n\n<script>\n  var KOP = {\n    nl: ['Privacyverklaring', 'Cleaning Melding & Automaten app · versie van 7 december 2026'],\n    fr: ['Déclaration de confidentialité', 'Cleaning Melding & Automaten app · version du 7 décembre 2026'],\n    en: ['Privacy statement', 'Cleaning Melding & Automaten app · version of 7 December 2026']\n  };\n  function zetTaal(t) {\n    if (!KOP[t]) t = 'nl';\n    ['nl', 'fr', 'en'].forEach(function (x) {\n      document.getElementById(x).hidden = x !== t;\n      document.getElementById('t-' + x).classList.toggle('aan', x === t);\n    });\n    document.documentElement.lang = t;\n    document.getElementById('kop').textContent = KOP[t][0];\n    document.getElementById('sub').textContent = KOP[t][1];\n    document.title = KOP[t][0] + ' – YP Software Solutions';\n    try { localStorage.setItem('privacyTaal', t); } catch (e) { }\n  }\n  var START_TAAL = '';\n  var gekozen = START_TAAL;\n  try { if (!gekozen) gekozen = new URLSearchParams(location.search).get('taal') || ''; } catch (e) { }\n  try { if (!gekozen) gekozen = localStorage.getItem('privacyTaal') || ''; } catch (e) { }\n  if (!KOP[gekozen]) { var nav = (navigator.language || '').toLowerCase(); gekozen = /^fr/.test(nav) ? 'fr' : /^en/.test(nav) ? 'en' : 'nl'; }\n  zetTaal(gekozen);\n</script>\n</body>\n</html>\n";

/* ---------- Firebase-dashboard (https://colastock-dadcc.web.app/dashboard/) ----------
 * Aanmelden gebeurt in het Firebase-project colastock-dadcc (zelfde als de Automaten app).
 * Wie welke site en welke onderdelen mag zien, staat in Firestore (dashboardUsers) en wordt hier
 * bij elke oproep opnieuw nagekeken met het inlogbewijs van de gebruiker zelf.
 * Hoofdbeheerder = heistMembers/{uid}.superadmin == true: ziet alles. */
var DASH_FB_PROJECT = 'colastock-dadcc';
var DASH_FB_KEY = 'AIzaSyBwXxi89XcNFYSscIPpGq4eSGUYDKYXnNo';
var DASH_FB_ONDERDELEN = ['meldingen', 'registraties', 'drank', 'snoep', 'koffie'];

function fbWie_(idToken) {
  idToken = String(idToken || '');
  if (idToken.length < 100) throw new Error('Je bent niet aangemeld.');
  var sleutel = 'fb_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken)).slice(0, 40);
  var cache = CacheService.getScriptCache();
  var bewaard = cache.get(sleutel);
  if (bewaard) return JSON.parse(bewaard);
  var a = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + DASH_FB_KEY, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ idToken: idToken })
  });
  if (a.getResponseCode() !== 200) throw new Error('Je login is verlopen. Meld opnieuw aan.');
  var u = (JSON.parse(a.getContentText()).users || [])[0];
  if (!u || !u.localId) throw new Error('Je login is verlopen. Meld opnieuw aan.');
  var info = { uid: String(u.localId), email: String(u.email || '').toLowerCase() };
  cache.put(sleutel, JSON.stringify(info), 600);
  return info;
}

/** Leest één Firestore-document met het inlogbewijs van de gebruiker (de Firestore-regels gelden dus ook hier). */
function fbDoc_(pad, idToken) {
  var r = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + DASH_FB_PROJECT +
    '/databases/(default)/documents/' + pad, { headers: { Authorization: 'Bearer ' + idToken }, muteHttpExceptions: true });
  var c = r.getResponseCode();
  if (c === 404 || c === 403) return null;
  if (c !== 200) throw new Error('Firebase antwoordt niet. Probeer opnieuw.');
  return JSON.parse(r.getContentText()).fields || {};
}

function fbLijst_(v) {
  return ((v && v.arrayValue && v.arrayValue.values) || []).map(function (x) { return String(x.stringValue || ''); });
}

/** Rechten van de aanvrager: sites (null = alles) en onderdelen. */
function fbRechten_(idToken) {
  var ik = fbWie_(idToken);
  var lid = fbDoc_('heistMembers/' + ik.uid, idToken) || {};
  if (lid.superadmin && lid.superadmin.booleanValue === true) {
    return { email: ik.email, superadmin: true, admin: true, sites: null, onderdelen: DASH_FB_ONDERDELEN };
  }
  var d = fbDoc_('dashboardUsers/' + ik.uid, idToken);
  if (!d || !d.status || d.status.stringValue !== 'approved') throw new Error('Je hebt (nog) geen toegang tot het dashboard.');
  var admin = !!(d.role && d.role.stringValue === 'admin');
  return { email: ik.email, superadmin: false, admin: admin, sites: fbLijst_(d.sites),
    onderdelen: admin ? DASH_FB_ONDERDELEN : fbLijst_(d.sections) };
}

/** Meldingen en registraties van één site en één week (week = een dag in die week, JJJJ-MM-DD, of leeg). */
function fbDashboard(idToken, site, week) {
  var r = fbRechten_(idToken);
  site = String(site || '').trim();
  if (!site) throw new Error('Kies een site.');
  if (r.sites && r.sites.indexOf(site) < 0) throw new Error('Je hebt geen toegang tot deze site.');
  var dag = /^\d{4}-\d{2}-\d{2}$/.test(String(week || '')) ? new Date(week + 'T12:00:00') : new Date();
  dag.setHours(0, 0, 0, 0);
  dag.setDate(dag.getDate() - (dag.getDay() + 6) % 7);   // maandag
  var vanaf = dag.getTime();
  var maandag = new Date(vanaf); maandag.setDate(maandag.getDate() + 7);
  var tot = maandag.getTime();
  var binnen = function (x) { return x.tijd >= vanaf && x.tijd < tot; };
  var magM = r.onderdelen.indexOf('meldingen') >= 0;
  var magR = r.onderdelen.indexOf('registraties') >= 0;
  var meldingen = null, open = null;
  if (magM) {
    var alle = binnen_([site], meldingen_(false, 0));
    open = alle.filter(function (m) { return m.status === 'Open' && m.soort !== 'Blij'; })
      .sort(function (a, b) { return a.tijd - b.tijd; });
    meldingen = alle.filter(binnen).sort(function (a, b) { return b.tijd - a.tijd; });
    if (!r.admin) {   // kijkers zien geen telefoonnummers of interne nummers
      var zonder = function (m) { var o = {}; for (var k in m) o[k] = m[k]; o.telefoon = ''; o.internNr = ''; return o; };
      open = open.map(zonder); meldingen = meldingen.map(zonder);
    }
  }
  return {
    site: site, siteNaam: siteNaam_(site), nu: Date.now(), vanaf: vanaf, tot: tot,
    dezeWeek: Date.now() >= vanaf && Date.now() < tot,
    taken: TAKEN.map(function (x) { return { k: x.k, kort: x.kort }; }),
    open: open, meldingen: meldingen,
    registraties: magR ? binnen_([site], registraties_(vanaf)).filter(binnen) : null
  };
}

/* ---------- Gebruikers van Cleaning Melding beheren vanuit het dashboard (alleen de hoofdbeheerder) ---------- */

function fbAlleenSuper_(idToken) {
  var r = fbRechten_(idToken);
  if (!r.superadmin) throw new Error('Alleen de hoofdbeheerder (Yves) kan dit.');
  return { email: r.email, naam: 'Yves (dashboard)', superadmin: true, beheerder: true, bedrijfsadmin: false, bedrijf: '' };
}

/** Lijst van alle gebruikers van Cleaning Melding + de sites, voor het tabblad Gebruikers. */
function fbKuisGebruikers(idToken) {
  fbAlleenSuper_(idToken);
  var d = sitesData_();
  var sites = Object.keys(d.sites).sort().map(function (c) { return { code: c, naam: siteNaam_(c) }; });
  var gebruikers = rijen_(TAB_GEBRUIKERS).rijen
    .filter(function (r) { return String(r[0]).indexOf('@') > 0; })
    .map(function (r) {
      var s = status_(r[0]), vast = isBeheerderMail_(r[0]);
      return { email: String(r[0]).trim().toLowerCase(), naam: String(r[1]).replace(/^'/, ''), status: s.status,
        rol: vast ? 'Hoofdbeheerder' : (String(r[4]) || 'Gebruiker'), vast: vast,
        sites: sitesUitTekst_(r[10]), aangevraagd: ms_(r[5]), laatstGezien: ms_(r[6]),
        registraties: s.rol === 'Beheerder' || String(r[8] || '').trim().toLowerCase() !== 'nee' };
    })
    .sort(function (a, b) {
      var w = function (x) { return x.status === 'Wacht' ? 0 : x.status === 'Actief' ? 1 : 2; };
      return w(a) - w(b) || a.naam.localeCompare(b.naam);
    });
  return { sites: sites, gebruikers: gebruikers };
}

/**
 * Eén gebruiker van Cleaning Melding aanpassen. p = { status: 'Actief'|'Geweigerd'|'Verwijderd',
 * rol: 'Gebruiker'|'Bedrijfsadmin'|'Beheerder', sites: ['1460', ...], registraties: true|false } (alles optioneel).
 */
function fbKuisGebruikerZetten(idToken, email, p) {
  var g = fbAlleenSuper_(idToken);
  email = String(email || '').trim().toLowerCase();
  p = p || {};
  if (p.status === 'Verwijderd') { gebruikerZetten_(email, 'Verwijderd', g); return fbKuisGebruikers(idToken); }
  if (p.status) gebruikerZetten_(email, String(p.status), g);
  if (!isBeheerderMail_(email)) {
    if (Array.isArray(p.sites)) {
      var rol = p.rol === 'Bedrijfsadmin' || p.rol === 'Gebruiker' ? p.rol : '';
      gebruikerSitesZetten_(g, email, p.sites, rol);
    }
    if (p.rol === 'Beheerder' || p.rol === 'Gebruiker' || p.rol === 'Bedrijfsadmin') {
      metSlot_(function () {
        var t = rijen_(TAB_GEBRUIKERS), i = zoekGebruiker_(t, email);
        if (i < 0) throw new Error('Gebruiker niet gevonden');
        if (String(t.rijen[i][4]) !== p.rol) t.sh.getRange(i + 2, 5).setValue(p.rol);
      });
    }
  }
  if (typeof p.registraties === 'boolean') gebruikerRegistraties_(email, p.registraties, g);
  return fbKuisGebruikers(idToken);
}
