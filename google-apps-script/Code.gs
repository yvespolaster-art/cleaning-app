/**
 * Cleaning Melding – server (Google Apps Script) met de gegevens in Firebase (Firestore).
 *
 * Alles staat per SITE apart (bv. Duracell Heist 1460 en Duracell Aarschot 0438):
 *   bedrijven/{id}                      – naam, aan/uit
 *   sites/{id}                          – naam, bedrijf, sitenummer, aan/uit, onderdelen aan/uit, instellingen
 *   sites/{id}/meldingen|locaties|registraties|logboek|statistiek
 *   groepen/{id}                        – naam, welke sites, wat ze mogen zien
 *   gebruikers/{e-mail}                 – status, groepen, gekozen site, push
 *   qr/{qrId}                           – bij welke site een QR-code hoort (voor de scanlinks)
 *
 * Firestore staat dicht voor iedereen (regels: alles weigeren). Alleen dit script leest en schrijft,
 * met jouw Google-account, en controleert zelf wie wat mag zien.
 *
 * Eén keer verhuizen van de Google Sheet naar Firebase: menu Cleaning app → Verhuizen naar Firebase.
 * Installatie en uitleg: HANDLEIDING.md.
 */

/* ---------- Vaste instellingen ---------- */

/** Firebase-project van de Cleaning app (inloggen, pushmeldingen en nu ook de gegevens). */
var FIREBASE_PROJECT = 'cleaning-melding-app';
var FIREBASE_API_KEY = 'AIzaSyAPqb-_8X9sLr_kefD8o7OdOEfSlieiyRA';

/** Firebase-project van de Automaten app (vervaldatums van drank en snoep). */
var AUTOMATEN_PROJECT = 'colastock-dadcc';

/** Vaste link van de web-app (de implementatie die de app en de QR-codes gebruiken). */
var WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbzF0MFCIRiDOEi1-A5j4P00APBKe4PDUEojaTAy1AOC3NZdGHDCxAUrwdtL0qe_7P3QEg/exec';

var SODEXO_LOGO = 'https://raw.githubusercontent.com/yvespolaster-art/cleaning-app/main/logos/sodexo.png';
var YP_LOGO = 'https://raw.githubusercontent.com/yvespolaster-art/cleaning-app/main/logos/yp.png';

/** Superadmins: zien en beheren alle bedrijven en sites. */
var BEHEERDERS = ['yves.polaster@gmail.com', 'yves.polaster@sodexo.com'];

/** De site van de QR-stickers en links die al hingen vóór er meerdere sites waren. */
var STANDAARD_SITE = 'heist-1460';

var PRIVACY_URL = WEB_APP_URL + '?privacy=1';

/** De onderdelen die je per site aan of uit kan zetten (superadmin). */
var ONDERDELEN = {
  meldingen: 'Meldingen via QR-codes',
  registraties: 'Registraties Sodexo',
  kuisploeg: 'Kuisploeg-pagina (alle meldingen zonder app)',
  dashboard: 'Online dashboard',
  push: 'Pushmeldingen in de app',
  vervaldatums: 'Vervaldatums drank en snoep'
};

/** Wat een groep mag zien of doen. */
var RECHTEN = {
  meldingen: 'Meldingen',
  registraties: 'Registraties',
  drank: 'Vervaldatums drank',
  snoep: 'Vervaldatums snoep',
  qr: 'QR-codes maken en wijzigen',
  beheer: 'Beheerder van de site (mensen toelaten)'
};

var PROBLEMEN = ['Zeep op', 'Handdoekrol op', 'WC-papier op', 'Vuil', 'Iets anders'];

/** Soorten QR-codes: elk een eigen kleur en eigen keuzes op de scanpagina. */
var SOORTEN = {
  'Sanitair': { kleur: '#1B8A4B', titel: 'Sanitair blok', problemen: PROBLEMEN },
  'Registratie': { kleur: '#C62828', titel: 'Registratie Sodexo', problemen: [] },
  'Vergaderzaal': { kleur: '#1E5BB8', titel: 'Vergaderzaal',
    problemen: ['Niet opgeruimd', 'Vuilbak vol', 'Tafel niet proper', 'Vloer vuil', 'Iets anders'] },
  'Bureau': { kleur: '#17202A', titel: 'Bureau',
    problemen: ['Vuilbak vol', 'Bureau stoffig', 'Vloer vuil', 'Ramen vuil', 'Iets anders'] }
};
function soortVan_(s) { return SOORTEN[s] ? s : 'Sanitair'; }

/** Wat de kuisploeg kan aanvinken op een Registratie-QR (zoals de papieren lijst). */
var TAKEN = [
  { k: 'handpapier', kort: 'Handpapier', ico: '🤲', groep: 'aangevuld', melding: 'Handdoekrol op' },
  { k: 'zeep', kort: 'Zeep', ico: '🧴', groep: 'aangevuld', melding: 'Zeep op' },
  { k: 'toiletpapier', kort: 'Toiletpapier', ico: '🧻', groep: 'aangevuld', melding: 'WC-papier op' },
  { k: 'sanitair', kort: 'Sanitair / douche', ico: '🚽', groep: 'gereinigd', melding: 'Vuil' },
  { k: 'vloer', kort: 'Vloer', ico: '🧹', groep: 'gereinigd', melding: 'Vuil' },
  { k: 'wekelijks', kort: '1x per week', ico: '🧪', groep: 'gereinigd', melding: '' }
];

/** Bewaartermijnen uit de privacyverklaring (hoofdstuk 6). */
var BEWAAR = {
  meldingMaanden: 12,          // meldingen en complimenten
  persoonMaanden: 3,           // naam, intern nr en telefoon, na "opgelost"
  registratieMaanden: 24,      // registraties van de schoonmaakploeg
  logboekMaanden: 6,           // logboek van aanmeldingen en dashboardbezoeken
  gebruikerMaanden: 12         // accounts zonder gebruik
};

/* ======================================================================
 *  Firestore (REST) – kleine hulplaag
 * ====================================================================== */

function fsBasis_(project) {
  return 'https://firestore.googleapis.com/v1/projects/' + (project || FIREBASE_PROJECT) + '/databases/(default)/documents';
}
function fsKop_(project) {
  return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': project || FIREBASE_PROJECT };
}
function fsPad_(pad) { return String(pad).split('/').map(encodeURIComponent).join('/'); }

/** JavaScript-waarde → Firestore-waarde. */
function naarFs_(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { integerValue: String(v.getTime()) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(naarFs_) } };
  if (typeof v === 'object') {
    var f = {};
    Object.keys(v).forEach(function (k) { if (v[k] !== undefined) f[k] = naarFs_(v[k]); });
    return { mapValue: { fields: f } };
  }
  return { stringValue: String(v) };
}
/** Firestore-waarde → JavaScript-waarde. */
function uitFs_(w) {
  if (!w) return null;
  if ('stringValue' in w) return w.stringValue;
  if ('integerValue' in w) return Number(w.integerValue);
  if ('doubleValue' in w) return Number(w.doubleValue);
  if ('booleanValue' in w) return w.booleanValue;
  if ('nullValue' in w) return null;
  if ('timestampValue' in w) return new Date(w.timestampValue).getTime();
  if ('arrayValue' in w) return (w.arrayValue.values || []).map(uitFs_);
  if ('mapValue' in w) return velden_(w.mapValue.fields || {});
  return null;
}
function velden_(f) { var o = {}; Object.keys(f || {}).forEach(function (k) { o[k] = uitFs_(f[k]); }); return o; }
function docUit_(d) {
  var o = velden_(d.fields || {});
  o._id = decodeURIComponent(String(d.name).split('/').pop());
  return o;
}
function fsFout_(a, wat) {
  var t = a.getContentText();
  var m = t;
  try { m = JSON.parse(t).error.message; } catch (e) { }
  if (a.getResponseCode() === 403 || /does not exist for project/i.test(m)) {
    throw new Error('Firebase weigert (' + wat + '): ' + m + ' – staat Firestore aan in het project? Zie HANDLEIDING.md.');
  }
  throw new Error('Firebase-fout bij ' + wat + ' (' + a.getResponseCode() + '): ' + m);
}

/** Eén document lezen; null als het niet bestaat. */
function fsGet_(pad, project) {
  var a = UrlFetchApp.fetch(fsBasis_(project) + '/' + fsPad_(pad), { headers: fsKop_(project), muteHttpExceptions: true });
  if (a.getResponseCode() === 404 && !/does not exist for project/i.test(a.getContentText())) return null;
  if (a.getResponseCode() !== 200) fsFout_(a, 'lezen ' + pad);
  return docUit_(JSON.parse(a.getContentText()));
}

/** Document schrijven. [alleen] = lijst van velden die aangepast worden (de rest blijft); zonder = alles vervangen. */
function fsSet_(pad, obj, alleen) {
  var url = fsBasis_() + '/' + fsPad_(pad);
  var velden = {};
  Object.keys(obj).forEach(function (k) { if (k !== '_id' && obj[k] !== undefined) velden[k] = naarFs_(obj[k]); });
  if (alleen) url += '?' + alleen.map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent('`' + k + '`'); }).join('&');
  var a = UrlFetchApp.fetch(url, {
    method: 'patch', contentType: 'application/json', headers: fsKop_(), muteHttpExceptions: true,
    payload: JSON.stringify({ fields: velden })
  });
  if (a.getResponseCode() !== 200) fsFout_(a, 'schrijven ' + pad);
  return true;
}

function fsDelete_(pad) {
  var a = UrlFetchApp.fetch(fsBasis_() + '/' + fsPad_(pad), { method: 'delete', headers: fsKop_(), muteHttpExceptions: true });
  if (a.getResponseCode() !== 200 && a.getResponseCode() !== 404) fsFout_(a, 'verwijderen ' + pad);
  return true;
}

/** Alle documenten van een collectie (bv. 'sites/heist-1460/locaties'). */
function fsLijst_(pad, project) {
  var uit = [], token = '';
  do {
    var url = fsBasis_(project) + '/' + fsPad_(pad) + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : '');
    var a = UrlFetchApp.fetch(url, { headers: fsKop_(project), muteHttpExceptions: true });
    if (a.getResponseCode() !== 200) fsFout_(a, 'lijst ' + pad);
    var j = JSON.parse(a.getContentText());
    (j.documents || []).forEach(function (d) { uit.push(docUit_(d)); });
    token = j.nextPageToken || '';
  } while (token);
  return uit;
}

/**
 * Zoeken in één collectie. [ouder] = '' of 'sites/heist-1460', [col] = 'meldingen'.
 * [waar] = [['status', '==', 'Open'], ['tijd', '>=', 123]]; [orde] = ['tijd', 'DESCENDING'].
 * Alleen één veld met een bereik (>=, <) per vraag: dan is er geen extra index nodig.
 */
function fsZoek_(ouder, col, waar, orde, limiet) {
  var OPS = { '==': 'EQUAL', '>=': 'GREATER_THAN_OR_EQUAL', '<': 'LESS_THAN', '>': 'GREATER_THAN', '<=': 'LESS_THAN_OR_EQUAL', 'in': 'IN', 'bevat': 'ARRAY_CONTAINS' };
  var filters = (waar || []).map(function (w) {
    return { fieldFilter: { field: { fieldPath: w[0] }, op: OPS[w[1]], value: naarFs_(w[2]) } };
  });
  var q = { from: [{ collectionId: col }] };
  if (filters.length === 1) q.where = filters[0];
  if (filters.length > 1) q.where = { compositeFilter: { op: 'AND', filters: filters } };
  if (orde) q.orderBy = [{ field: { fieldPath: orde[0] }, direction: orde[1] || 'ASCENDING' }];
  if (limiet) q.limit = limiet;
  var url = fsBasis_() + (ouder ? '/' + fsPad_(ouder) : '') + ':runQuery';
  var a = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', headers: fsKop_(), muteHttpExceptions: true,
    payload: JSON.stringify({ structuredQuery: q })
  });
  if (a.getResponseCode() !== 200) fsFout_(a, 'zoeken ' + (ouder ? ouder + '/' : '') + col);
  return JSON.parse(a.getContentText()).filter(function (r) { return r.document; }).map(function (r) { return docUit_(r.document); });
}

/** Veel schrijfacties tegelijk (max 400 per keer). [w] = [{pad, obj}] of [{pad, weg: true}]. */
function fsBatch_(w) {
  for (var i = 0; i < w.length; i += 400) {
    var deel = w.slice(i, i + 400).map(function (x) {
      var naam = 'projects/' + FIREBASE_PROJECT + '/databases/(default)/documents/' + x.pad;
      if (x.weg) return { delete: naam };
      var velden = {};
      Object.keys(x.obj).forEach(function (k) { if (k !== '_id' && x.obj[k] !== undefined) velden[k] = naarFs_(x.obj[k]); });
      return { update: { name: naam, fields: velden } };
    });
    var a = UrlFetchApp.fetch(fsBasis_() + ':commit', {
      method: 'post', contentType: 'application/json', headers: fsKop_(), muteHttpExceptions: true,
      payload: JSON.stringify({ writes: deel })
    });
    if (a.getResponseCode() !== 200) fsFout_(a, 'opslaan (batch)');
  }
  return true;
}

/** Korte cache (CacheService) rond een functie. */
function gecached_(sleutel, sec, fn) {
  var cache = CacheService.getScriptCache();
  var c = cache.get(sleutel);
  if (c) { try { return JSON.parse(c); } catch (e) { } }
  var w = fn();
  try { cache.put(sleutel, JSON.stringify(w), sec); } catch (e) { }
  return w;
}
function vergeet_(sleutel) { CacheService.getScriptCache().remove(sleutel); }

/* ======================================================================
 *  Bedrijven, sites en groepen
 * ====================================================================== */

function standaardOnderdelen_() { var o = {}; Object.keys(ONDERDELEN).forEach(function (k) { o[k] = true; }); return o; }

function bedrijven_() { return gecached_('bedrijven', 300, function () { return fsLijst_('bedrijven'); }); }
function sites_() {
  return gecached_('sites', 300, function () {
    return fsLijst_('sites').map(function (s) {
      var o = standaardOnderdelen_();
      Object.keys(s.onderdelen || {}).forEach(function (k) { o[k] = s.onderdelen[k] !== false; });
      s.onderdelen = o;
      s.actief = s.actief !== false;
      return s;
    });
  });
}
function groepen_() { return gecached_('groepen', 300, function () { return fsLijst_('groepen'); }); }
function vergeetStructuur_() { ['bedrijven', 'sites', 'groepen'].forEach(vergeet_); }

function site_(id) { return sites_().filter(function (s) { return s._id === id; })[0] || null; }
function bedrijf_(id) { return bedrijven_().filter(function (b) { return b._id === id; })[0] || null; }

/** Staat de site (en haar bedrijf) aan? */
function siteAan_(s) {
  if (!s || !s.actief) return false;
  var b = bedrijf_(s.bedrijf);
  return !b || b.actief !== false;
}
function onderdeelAan_(s, k) { return siteAan_(s) && s.onderdelen[k] !== false; }

function siteNaam_(s) {
  if (!s) return '';
  var b = bedrijf_(s.bedrijf);
  return (b ? b.naam + ' ' : '') + s.naam + (s.nummer ? ' (' + s.nummer + ')' : '');
}

/** Site zoeken op sitenummer (bv. 1460 of 0438), zoals bij het registreren in de app. */
function siteMetNummer_(nr) {
  nr = String(nr || '').replace(/\D/g, '');
  if (!nr) return null;
  return sites_().filter(function (s) { return String(s.nummer || '').replace(/\D/g, '') === nr; })[0] || null;
}

/* ======================================================================
 *  Gebruikers en rechten
 * ====================================================================== */

function isSuperadmin_(email) { return BEHEERDERS.indexOf(String(email).toLowerCase()) >= 0; }

function gebruiker_(email) { return fsGet_('gebruikers/' + String(email).toLowerCase()); }

/**
 * Alles wat iemand mag: per site de rechten (samengeteld over al zijn groepen).
 * Geeft { superadmin, sites: {siteId: {meldingen, registraties, drank, snoep, qr, beheer}}, siteIds: [...] }.
 */
function rechtenVan_(u) {
  var r = { superadmin: isSuperadmin_(u.email || u._id), sites: {} };
  if (r.superadmin) {
    sites_().forEach(function (s) {
      var alles = {}; Object.keys(RECHTEN).forEach(function (k) { alles[k] = true; });
      r.sites[s._id] = alles;
    });
  } else if (String(u.status) === 'Actief') {
    var mijn = u.groepen || [];
    groepen_().filter(function (g) { return mijn.indexOf(g._id) >= 0; }).forEach(function (g) {
      (g.sites || []).forEach(function (sid) {
        var s = site_(sid);
        if (!siteAan_(s)) return;   // uitgeschakelde site of bedrijf: niet zichtbaar
        var x = r.sites[sid] || (r.sites[sid] = {});
        Object.keys(RECHTEN).forEach(function (k) { x[k] = x[k] || !!(g.rechten && g.rechten[k]); });
      });
    });
  }
  r.siteIds = Object.keys(r.sites);
  return r;
}

/** De site waarin iemand nu werkt (app en dashboard): zijn gekozen site, anders de eerste. */
function actieveSite_(u, r, gevraagd) {
  if (gevraagd && r.sites[gevraagd]) return gevraagd;
  if (u.site && r.sites[u.site]) return u.site;
  if (r.sites[STANDAARD_SITE]) return STANDAARD_SITE;
  return r.siteIds[0] || '';
}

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

/**
 * Wie is dit en wat mag hij? Gooit een fout als hij geen toegang heeft.
 * Geeft { email, naam, u, r, site, s, recht, beheerder, registraties }.
 */
function controleer_(email, gevraagdeSite) {
  email = String(email).toLowerCase();
  var u = gebruiker_(email);
  if (!u && isSuperadmin_(email)) u = { _id: email, email: email, naam: email, status: 'Actief', groepen: [] };
  if (!u) throw fout_('Je hebt (nog) geen toegang. Vraag de beheerder om je toe te laten.', 'GEEN_TOEGANG');
  var r = rechtenVan_(u);
  if (!r.siteIds.length) {
    if (String(u.status) === 'Actief' && (u.groepen || []).length) {
      throw fout_('Je site is tijdelijk uitgeschakeld. Neem contact op met de beheerder.', 'GEEN_TOEGANG');
    }
    throw fout_('Je hebt (nog) geen toegang. Vraag de beheerder om je toe te laten.', 'GEEN_TOEGANG');
  }
  var site = actieveSite_(u, r, gevraagdeSite);
  var s = site_(site);
  var recht = r.sites[site] || {};
  // 'Laatst gezien' hoogstens om het kwartier wegschrijven
  if (Date.now() - (Number(u.laatstGezien) || 0) > 15 * 60 * 1000 && u.status) {
    try { fsSet_('gebruikers/' + email, { laatstGezien: Date.now() }, ['laatstGezien']); } catch (e) { console.log(e); }
  }
  return {
    email: email, naam: String(u.naam || email), u: u, r: r, site: site, s: s, recht: recht,
    beheerder: r.superadmin || !!recht.beheer,
    registraties: !!recht.registraties && u.registraties !== false && onderdeelAan_(s, 'registraties')
  };
}

function alleenBeheerder_(g, wat) {
  if (!g.beheerder) throw fout_('Alleen de beheerder kan ' + (wat || 'het logboek bekijken') + '.', 'GEEN_BEHEERDER');
}
function alleenSuperadmin_(g) {
  if (!g.r.superadmin) throw fout_('Alleen de superadmin kan dit.', 'GEEN_BEHEERDER');
}
function magMeldingen_(g) {
  if (!g.recht.meldingen || !onderdeelAan_(g.s, 'meldingen')) throw fout_('Je hebt geen toegang tot de meldingen.', 'GEEN_TOEGANG');
}

/** Status voor de app (zelfde vorm als vroeger). */
function status_(email) {
  email = String(email).toLowerCase();
  var u = gebruiker_(email);
  if (!u && !isSuperadmin_(email)) return { status: 'Onbekend', rol: '', naam: '', voornaam: '', email: email };
  if (!u) u = { _id: email, email: email, naam: email, voornaam: '', status: 'Actief', groepen: [] };
  var r = rechtenVan_(u);
  var status = String(u.status) === 'Geweigerd' ? 'Geweigerd' : (r.siteIds.length ? 'Actief' : 'Wacht');
  var site = actieveSite_(u, r);
  var recht = r.sites[site] || {};
  return {
    status: status, rol: (r.superadmin || recht.beheer) ? 'Beheerder' : 'Gebruiker',
    naam: String(u.naam || ''), voornaam: String(u.voornaam || ''), email: email,
    site: site, siteNaam: siteNaam_(site_(site)),
    sites: r.siteIds.map(function (id) { return { id: id, naam: siteNaam_(site_(id)) }; })
  };
}

function aanmelden_(ik, sitenr) {
  var email = ik.email;
  var u = gebruiker_(email);
  var nieuwWachtend = false;
  var gevraagd = siteMetNummer_(sitenr);
  if (!u) {
    var super_ = isSuperadmin_(email);
    u = {
      email: email, naam: tekst_(ik.naam), voornaam: tekst_(String(ik.naam).split(' ')[0]),
      status: super_ ? 'Actief' : 'Wacht', groepen: [], aangevraagd: Date.now(), laatstGezien: Date.now(),
      registraties: true, gevraagdeSite: gevraagd ? gevraagd._id : '', site: gevraagd ? gevraagd._id : ''
    };
    fsSet_('gebruikers/' + email, u);
    nieuwWachtend = !super_;
  } else {
    var w = { laatstGezien: Date.now() };
    if (gevraagd && !u.gevraagdeSite && !(u.groepen || []).length) w.gevraagdeSite = gevraagd._id;
    fsSet_('gebruikers/' + email, w, Object.keys(w));
  }
  var res = status_(email);
  var logSite = res.site || (gevraagd && gevraagd._id) || u.gevraagdeSite || STANDAARD_SITE;
  logboek_(logSite, email, res.naam || ik.naam, nieuwWachtend ? 'Toegang gevraagd' + (gevraagd ? ' voor ' + siteNaam_(gevraagd) : '') : 'Ingelogd');
  if (nieuwWachtend) {
    try {
      stuurPush_(gevraagd ? gevraagd._id : '', 'Nieuwe toegangsaanvraag',
        ik.naam + ' (' + email + ') vraagt toegang' + (gevraagd ? ' tot ' + siteNaam_(gevraagd) : ''), 0, true);
    } catch (e) { console.log(e); }
  }
  return res;
}

function metMeldingen_(s, p) {
  if (s.status === 'Actief') {
    try {
      var g = controleer_(s.email);
      s.registraties = g.registraties;
      if (p.met === 'meldingen' && g.recht.meldingen) s.meldingen = meldingen_(g.site, true, Number(p.since) || 0);
    } catch (e) { console.log(e); }
  }
  return s;
}

function profiel_(email, voornaam, naam) {
  voornaam = schoon_(voornaam).slice(0, 40);
  naam = schoon_(naam).slice(0, 60);
  var volledig = (voornaam + ' ' + naam).trim();
  if (!volledig) throw new Error('Vul je naam in');
  if (!gebruiker_(email)) throw new Error('Gebruiker niet gevonden');
  fsSet_('gebruikers/' + email, { naam: volledig, voornaam: voornaam }, ['naam', 'voornaam']);
  return status_(email);
}

/** Gebruikerslijst in de app: iedereen van mijn site + wie toegang vraagt tot mijn site (of nog geen site koos). */
function gebruikers_(g) {
  return fsLijst_('gebruikers').filter(function (u) {
    if (g.r.superadmin) return true;
    var r = rechtenVan_(u);
    if (r.sites[g.site]) return true;
    return String(u.status) !== 'Actief' && (u.gevraagdeSite === g.site || !u.gevraagdeSite);
  }).map(function (u) {
    var s = status_(u._id);
    return {
      id: u._id, naam: String(u.naam || ''), email: u._id, status: s.status, rol: s.rol,
      aangevraagd: Number(u.aangevraagd) || 0, laatstGezien: Number(u.laatstGezien) || 0,
      registraties: s.rol === 'Beheerder' || u.registraties !== false,
      site: s.siteNaam || (u.gevraagdeSite ? 'vraagt: ' + siteNaam_(site_(u.gevraagdeSite)) : '')
    };
  });
}

function gebruikerRegistraties_(email, aan, door) {
  alleenBeheerder_(door, 'dit veranderen');
  email = String(email).toLowerCase();
  var u = gebruiker_(email);
  if (!u) throw new Error('Gebruiker niet gevonden');
  fsSet_('gebruikers/' + email, { registraties: !!aan }, ['registraties']);
  logboek_(door.site, email, u.naam, (aan ? 'Mag registraties zien' : 'Mag geen registraties zien') + ' (door ' + door.naam + ')');
  return true;
}

/**
 * Toelaten, weigeren of verwijderen vanuit de app.
 * Toelaten zet de persoon in de standaardgroep van de site van de beheerder (als hij nog in geen groep zit).
 */
function gebruikerZetten_(email, status, door) {
  if (['Actief', 'Geweigerd', 'Verwijderd'].indexOf(status) < 0) throw new Error('Ongeldige status');
  email = String(email).toLowerCase();
  if (isSuperadmin_(email) && status !== 'Actief') throw new Error('Een superadmin kan je niet weigeren of verwijderen.');
  var u = gebruiker_(email);
  if (!u) throw new Error('Gebruiker niet gevonden');
  if (!door.r.superadmin) {
    var hun = rechtenVan_(u);
    var vanMij = hun.sites[door.site] || (String(u.status) !== 'Actief' && (!u.gevraagdeSite || u.gevraagdeSite === door.site));
    if (!vanMij) throw new Error('Deze persoon hoort niet bij jouw site.');
  }
  if (status === 'Verwijderd') {
    fsDelete_('gebruikers/' + email);
  } else if (status === 'Geweigerd') {
    fsSet_('gebruikers/' + email, { status: 'Geweigerd' }, ['status']);
  } else {
    var groepen = u.groepen || [];
    var doelSite = door.r.superadmin && u.gevraagdeSite ? u.gevraagdeSite : door.site;
    var sd = site_(doelSite);
    if (!groepen.length && sd && sd.standaardGroep) groepen = [sd.standaardGroep];
    fsSet_('gebruikers/' + email, { status: 'Actief', groepen: groepen, site: u.site || doelSite }, ['status', 'groepen', 'site']);
  }
  logboek_(door.site, email, u.naam, status === 'Actief' ? 'Toegelaten door ' + door.naam :
    status === 'Geweigerd' ? 'Geweigerd door ' + door.naam : 'Verwijderd door ' + door.naam);
  return true;
}

function pushTokenBewaren_(email, push) {
  push = schoon_(push).slice(0, 400);
  if (!gebruiker_(email)) return false;
  fsSet_('gebruikers/' + email, { push: push }, ['push']);
  return true;
}

/* ======================================================================
 *  Logboek (per site)
 * ====================================================================== */

function logboek_(site, email, naam, actie) {
  try {
    var t = Date.now();
    fsSet_('sites/' + (site || STANDAARD_SITE) + '/logboek/' + t + '-' + Math.floor(Math.random() * 1e6),
      { tijd: t, email: String(email), naam: String(naam || '').replace(/^'/, ''), actie: String(actie) });
  } catch (e) { console.log(e); }
}

function logboekLijst_(site) {
  return fsZoek_('sites/' + site, 'logboek', [], ['tijd', 'DESCENDING'], 300).map(function (x) {
    return { tijd: Number(x.tijd), email: String(x.email), naam: String(x.naam), actie: String(x.actie) };
  });
}

function logboekRegelVerwijderen_(site, tijd, email, actie) {
  var l = fsZoek_('sites/' + site, 'logboek', [['tijd', '==', Number(tijd)]]);
  var x = l.filter(function (r) { return String(r.email) === String(email) && String(r.actie) === String(actie); })[0];
  if (!x) throw new Error('Deze regel staat niet meer in het logboek');
  fsDelete_('sites/' + site + '/logboek/' + x._id);
  return true;
}

function logboekWissen_(site) {
  var l = fsLijst_('sites/' + site + '/logboek');
  fsBatch_(l.map(function (x) { return { pad: 'sites/' + site + '/logboek/' + x._id, weg: true }; }));
  return true;
}

/* ======================================================================
 *  Meldingen
 * ====================================================================== */

function meldingObj_(r) {
  return {
    id: Number(r.id || r._id), tijd: Number(r.tijd) || 0, locatieId: String(r.locatieId || ''), locatie: String(r.locatie || ''),
    soort: String(r.soort || ''), probleem: String(r.probleem || ''), opmerking: String(r.opmerking || ''),
    naam: String(r.naam || ''), internNr: String(r.internNr || ''), telefoon: String(r.telefoon || ''),
    status: String(r.status || ''), opgelostDoor: String(r.opgelostDoor || ''), opgelostOp: Number(r.opgelostOp) || 0
  };
}

/** Meldingen van één site: alles, of alleen de open + die van na [sinds]. */
function meldingen_(site, alleenOpen, sinds, tot) {
  var pad = 'sites/' + site;
  var lijst;
  if (!alleenOpen && !sinds) {
    lijst = fsLijst_(pad + '/meldingen');
  } else {
    var gezien = {};
    lijst = [];
    var bij = function (l) { l.forEach(function (x) { if (!gezien[x._id]) { gezien[x._id] = 1; lijst.push(x); } }); };
    if (alleenOpen) bij(fsZoek_(pad, 'meldingen', [['status', '==', 'Open']]));
    if (sinds) bij(fsZoek_(pad, 'meldingen', [['tijd', '>=', Number(sinds)]]));
  }
  return lijst.map(meldingObj_).filter(function (m) { return !tot || m.tijd < tot; });
}

function zoekMelding_(site, id) {
  var m = fsGet_('sites/' + site + '/meldingen/' + Number(id));
  if (!m) throw new Error('Melding niet gevonden');
  return m;
}

function oplossen_(site, id, door) {
  zoekMelding_(site, id);
  fsSet_('sites/' + site + '/meldingen/' + Number(id), { status: 'Opgelost', opgelostDoor: door, opgelostOp: Date.now() },
    ['status', 'opgelostDoor', 'opgelostOp']);
  return true;
}

function meldingVerwijderen_(site, id) {
  zoekMelding_(site, id);
  fsDelete_('sites/' + site + '/meldingen/' + Number(id));
  return true;
}

/** Wordt aangeroepen vanuit de scanpagina. */
function verstuurMelding(d) {
  d = d || {};
  var loc = locatieMetId_(d.locId);
  if (!loc) throw new Error('Deze QR-code is niet meer geldig.');
  var s = site_(loc.site);
  if (!onderdeelAan_(s, 'meldingen')) throw new Error('Meldingen zijn hier tijdelijk uitgeschakeld.');
  var soort = d.soort === 'Blij' ? 'Blij' : 'Probleem';
  var probleem = '';
  if (soort === 'Probleem') {
    probleem = String(d.probleem || '');
    if (problemenVan_(loc.site, loc.soort, loc).indexOf(probleem) < 0) throw new Error('Kies wat er aan de hand is.');
  }
  var opmerking = schoon_(d.opmerking).slice(0, 500);
  if (!schoon_(d.naam)) throw new Error('Vul je naam in.');
  // Opmerking in het Frans of Engels? Automatisch naar het Nederlands vertalen, met het origineel erbij.
  opmerking = vertaalNaarNl_(opmerking, d.taal).slice(0, 900);
  if (probleem === 'Iets anders' && !opmerking) throw new Error('Beschrijf kort wat er aan de hand is.');

  var dubbel = false, nieuwId = 0;
  metSlot_(function () {
    // Hetzelfde probleem staat al open op deze plaats? Dan geen tweede melding.
    if (soort === 'Probleem' && probleem !== 'Iets anders') {
      dubbel = fsZoek_('sites/' + loc.site, 'meldingen', [['status', '==', 'Open']]).some(function (r) {
        return String(r.locatieId) === loc.id && String(r.probleem) === probleem;
      });
      if (dubbel) return;
    }
    nieuwId = Date.now();
    fsSet_('sites/' + loc.site + '/meldingen/' + nieuwId, {
      id: nieuwId, tijd: nieuwId, locatieId: loc.id, locatie: loc.naam, soort: soort, probleem: probleem,
      opmerking: opmerking, naam: schoon_(d.naam).slice(0, 80), internNr: schoon_(d.nr).slice(0, 30),
      telefoon: schoon_(d.tel).slice(0, 30), status: soort === 'Probleem' ? 'Open' : 'Positief', opgelostDoor: '', opgelostOp: 0
    });
    Utilities.sleep(5);
  });
  if (!dubbel) {
    var titel = soort === 'Probleem' ? probleem : '😊 Alles in orde';
    try { stuurPush_(loc.site, titel, loc.naam + (opmerking ? ' – ' + opmerking : ''), nieuwId); } catch (e) { console.log(e); }
  }
  return { dubbel: dubbel };
}

/* ---------- Automatisch vertalen naar het Nederlands ---------- */

var TAALNAAM = { fr: 'het Frans', en: 'het Engels' };

function vertaalNaarNl_(tekst, taal) {
  tekst = String(tekst || '').trim();
  if (!tekst) return '';
  taal = String(taal || '').toLowerCase();
  var bron = TAALNAAM[taal] ? taal : '';
  var nl;
  try { nl = String(LanguageApp.translate(tekst, bron, 'nl') || '').trim(); } catch (e) { console.log('vertalen: ' + e); return tekst; }
  if (!nl) return tekst;
  var woorden = function (x) { return x.toLowerCase().replace(/[^a-zÀ-ɏ0-9 ]+/g, ' ').split(/\s+/).filter(String); };
  var a = woorden(tekst), b = woorden(nl);
  var zelfde = a.filter(function (w) { return b.indexOf(w) >= 0; }).length;
  if (!a.length || zelfde / a.length >= 0.6) return tekst;
  return nl + ' (vertaald uit ' + (TAALNAAM[bron] || 'een andere taal') + ' – origineel: “' + tekst + '”)';
}

function testVertalen() {
  console.log(vertaalNaarNl_('Il n\'y a plus de papier dans les toilettes du fond', 'fr'));
  console.log(vertaalNaarNl_('The soap dispenser is broken', 'en'));
  console.log(vertaalNaarNl_('De zeep is op in de linkse wasbak', 'nl'));
}

/* ======================================================================
 *  Pushmeldingen (Firebase Cloud Messaging) – alleen naar mensen van dezelfde site
 * ====================================================================== */

/**
 * [site] = siteId ('' = alleen de superadmins). [alleenBeheerders] = alleen beheerders van die site en superadmins.
 */
function stuurPush_(site, titel, tekst, id, alleenBeheerders) {
  if (!FIREBASE_PROJECT) return;
  var s = site ? site_(site) : null;
  if (s && !onderdeelAan_(s, 'push') && !alleenBeheerders) return;
  var tokens = fsLijst_('gebruikers').filter(function (u) {
    if (!u.push) return false;
    var r = rechtenVan_(u);
    if (r.superadmin) return alleenBeheerders || !!site;
    if (!site) return false;
    var recht = r.sites[site];
    if (!recht) return false;
    return alleenBeheerders ? !!recht.beheer : !!recht.meldingen;
  }).map(function (u) { return String(u.push); });
  if (!tokens.length) return;
  var url = 'https://fcm.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/messages:send';
  var kop = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FIREBASE_PROJECT };
  var voor = s && sites_().length > 1 ? s.naam + ': ' : '';
  UrlFetchApp.fetchAll(tokens.map(function (tk) {
    return {
      url: url, method: 'post', contentType: 'application/json', headers: kop, muteHttpExceptions: true,
      payload: JSON.stringify({ message: {
        token: tk,
        data: { id: String(id || 0), titel: voor + String(titel), tekst: String(tekst), site: String(site || '') },
        android: { priority: 'HIGH', ttl: '86400s' }
      } })
    };
  })).forEach(function (a) {
    if (a.getResponseCode() !== 200) console.log('Push mislukt: ' + a.getContentText());
  });
}

function testPush() { stuurPush_(STANDAARD_SITE, 'Test', 'Pushmeldingen werken!', 0); }

function controleerFirebase() {
  var a = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/messages:send', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FIREBASE_PROJECT },
    payload: JSON.stringify({ message: { token: 'test', data: { test: '1' } } })
  });
  console.log('Push: ' + a.getResponseCode() + ' ' + a.getContentText());
  try { console.log('Firestore: ' + sites_().length + ' site(s) gevonden'); } catch (e) { console.log('Firestore: ' + e.message); }
  try { console.log('Vervaldatums: ' + JSON.stringify(vervaldatums_(site_(STANDAARD_SITE)).fout || 'ok')); } catch (e) { console.log('Vervaldatums: ' + e.message); }
}

/* ======================================================================
 *  Locaties / QR-codes (per site)
 * ====================================================================== */

function locaties_(site) {
  return gecached_('loc_' + site, 600, function () {
    return fsLijst_('sites/' + site + '/locaties').map(function (r) { return locatieObj_(r._id, r); });
  });
}
function vergeetLocaties_(site) { vergeet_('loc_' + site); }

function locatieObj_(id, r) {
  return {
    id: String(id), gebouw: String(r.gebouw || ''), verdieping: String(r.verdieping || ''), ruimte: String(r.ruimte || ''),
    plaats: String(r.plaats || ''), nummer: String(r.nummer || ''), naam: String(r.naam || ''), soort: soortVan_(r.soort),
    keuzes: (r.keuzes || []).map(String), kleur: geldigeKleur_(r.kleur)
  };
}

/** Een QR-code opzoeken op zijn ID (scanlink), over alle sites heen. */
function locatieMetId_(id) {
  id = String(id || '');
  if (!id) return null;
  var site = gecached_('qr_' + id, 3600, function () { var x = fsGet_('qr/' + id); return x ? x.site : ''; });
  if (!site) return null;
  var loc = locaties_(site).filter(function (l) { return l.id === id; })[0];
  if (!loc) return null;
  loc.site = site;
  return loc;
}

function locatieOpslaan_(site, p) {
  var w = {
    gebouw: schoon_(p.gebouw).slice(0, 100), verdieping: schoon_(p.verdieping).slice(0, 100), ruimte: schoon_(p.ruimte).slice(0, 100),
    plaats: schoon_(p.plaats).slice(0, 100), nummer: schoon_(p.nummer).slice(0, 100), naam: schoon_(p.naam).slice(0, 100)
  };
  if (!w.ruimte) throw new Error('Kies een ruimte');
  if (!w.naam) throw new Error('Naam ontbreekt');
  var soort = soortVan_(p.soort);
  w.soort = soort;
  w.keuzes = soort === 'Registratie' ? [] : leesKeuzeLijst_(p.keuzes);
  w.kleur = geldigeKleur_(p.kleur);
  var bestaande = locaties_(site);
  var id = p.id ? String(p.id) : '';
  if (id) {
    if (!bestaande.some(function (l) { return l.id === id; })) throw new Error('QR-code niet gevonden');
    fsSet_('sites/' + site + '/locaties/' + id, w, Object.keys(w));
    vergeetLocaties_(site);
    return locatieObj_(id, w);
  }
  id = 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 9);
  w.aangemaakt = Date.now();
  var schrijf = [{ pad: 'sites/' + site + '/locaties/' + id, obj: w }, { pad: 'qr/' + id, obj: { site: site } }];
  var obj = locatieObj_(id, w);
  // Gekoppeld: bij een nieuwe QR van een sanitair blok meteen ook een Registratie-QR (tenzij die er al is of uitgevinkt werd)
  if (soort === 'Sanitair' && String(p.ookRegistratie) !== '0') {
    var zelfde = function (a, b) { return String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); };
    var bestaat = bestaande.some(function (l) {
      return l.soort === 'Registratie' && zelfde(l.gebouw, w.gebouw) && zelfde(l.verdieping, w.verdieping) && zelfde(l.ruimte, w.ruimte);
    });
    if (bestaat) {
      obj.registratie = 'bestond';
    } else {
      var rw = { gebouw: w.gebouw, verdieping: w.verdieping, ruimte: w.ruimte, plaats: '', nummer: '', soort: 'Registratie', keuzes: [], kleur: '', aangemaakt: Date.now() };
      rw.naam = [rw.ruimte, rw.gebouw, rw.verdieping].filter(function (x) { return x; }).join(' · ');
      var rid = 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 9);
      schrijf.push({ pad: 'sites/' + site + '/locaties/' + rid, obj: rw }, { pad: 'qr/' + rid, obj: { site: site } });
      obj.registratie = locatieObj_(rid, rw);
    }
  }
  fsBatch_(schrijf);
  vergeetLocaties_(site);
  return obj;
}

function locatieVerwijderen_(site, id) {
  if (!locaties_(site).some(function (l) { return l.id === String(id); })) throw new Error('QR-code niet gevonden');
  fsBatch_([{ pad: 'sites/' + site + '/locaties/' + id, weg: true }, { pad: 'qr/' + id, weg: true }]);
  vergeetLocaties_(site);
  vergeet_('qr_' + id);
  return true;
}

/* ---------- Kleuren en keuzes (per site) ---------- */

function geldigeKleur_(k) { return /^#[0-9A-Fa-f]{6}$/.test(String(k || '')) ? String(k).toUpperCase() : ''; }

function kleuren_(site) {
  var s = site_(site) || {};
  var bewaard = s.kleuren || {};
  var uit = {};
  Object.keys(SOORTEN).forEach(function (k) { uit[k] = geldigeKleur_(bewaard[k]) || SOORTEN[k].kleur; });
  return uit;
}
function kleurZetten_(site, soort, kleur, door) {
  alleenBeheerder_(door, 'de kleuren veranderen');
  if (!geldigeKleur_(kleur)) throw new Error('Ongeldige kleur');
  var s = site_(site);
  var alles = (s && s.kleuren) || {};
  alles[soortVan_(soort)] = geldigeKleur_(kleur);
  fsSet_('sites/' + site, { kleuren: alles }, ['kleuren']);
  vergeet_('sites');
  return kleuren_(site);
}

function keuzes_(site) {
  var s = site_(site) || {};
  var bewaard = s.keuzes || {};
  var uit = {};
  ['Sanitair', 'Vergaderzaal', 'Bureau'].forEach(function (k) {
    var lijst = (bewaard[k] && bewaard[k].length) ? bewaard[k] : SOORTEN[k].problemen;
    uit[k] = lijst.filter(function (x) { return x !== 'Iets anders'; }).concat(['Iets anders']);
  });
  return uit;
}
function problemenVan_(site, soort, loc) {
  soort = soortVan_(soort);
  if (soort === 'Registratie') return [];
  if (loc && loc.keuzes && loc.keuzes.length) return loc.keuzes.concat(['Iets anders']);
  return keuzes_(site)[soort];
}
function leesKeuzeLijst_(json) {
  var lijst = [];
  if (Array.isArray(json)) lijst = json;
  else { try { lijst = JSON.parse(json || '[]'); } catch (e) { lijst = []; } }
  if (!Array.isArray(lijst)) return [];
  return lijst.map(schoon_).map(function (x) { return x.slice(0, 40); })
    .filter(function (x, i, a) { return x && x !== 'Iets anders' && a.indexOf(x) === i; }).slice(0, 9);
}
function keuzesOpslaan_(site, soort, lijstJson) {
  soort = soortVan_(soort);
  if (soort === 'Registratie') throw new Error('Voor de registratie kun je geen keuzes aanpassen.');
  var lijst = leesKeuzeLijst_(lijstJson);
  if (!lijst.length) throw new Error('Zet minstens één keuze in de lijst.');
  var s = site_(site);
  var alles = (s && s.keuzes) || {};
  alles[soort] = lijst;
  fsSet_('sites/' + site, { keuzes: alles }, ['keuzes']);
  vergeet_('sites');
  return keuzes_(site);
}

/** Logo's (bv. Duracell en Sodexo) van de site. */
function logos_(site) {
  var s = site_(site) || {};
  return (s.logos || []).map(String).filter(function (u) { return /^https:\/\//.test(u); }).map(function (u) {
    var m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/);
    return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w400' : u;
  });
}

/* ======================================================================
 *  Registratie Sodexo (digitale kuislijst)
 * ====================================================================== */

function verstuurRegistratie(d) {
  d = d || {};
  var loc = locatieMetId_(d.locId);
  if (!loc) throw new Error('Deze QR-code is niet meer geldig.');
  if (!onderdeelAan_(site_(loc.site), 'registraties')) throw new Error('Registraties zijn hier tijdelijk uitgeschakeld.');
  var naam = schoon_(d.naam).slice(0, 80);
  if (!naam) throw new Error('Vul je naam in.');
  var gekozen = (d.taken || []).map(String);
  var taken = TAKEN.filter(function (t) { return gekozen.indexOf(t.k) >= 0; });
  if (!taken.length) throw new Error('Vink aan wat je gedaan hebt.');

  var opgelost = 0;
  metSlot_(function () {
    var id = Date.now();
    fsSet_('sites/' + loc.site + '/registraties/' + id, {
      id: id, tijd: id, locatieId: loc.id, locatie: loc.naam, naam: naam, taken: taken.map(function (t) { return t.k; })
    });
    // Open meldingen op dezelfde plaats die hiermee opgelost zijn, meteen afsluiten
    var problemen = taken.map(function (t) { return t.melding; }).filter(String);
    if (!problemen.length) return;
    var plaatsen = locaties_(loc.site).filter(function (l) { return l.id === loc.id || l.naam === loc.naam; })
      .map(function (l) { return l.id; });
    var schrijf = [];
    fsZoek_('sites/' + loc.site, 'meldingen', [['status', '==', 'Open']]).forEach(function (r) {
      if (plaatsen.indexOf(String(r.locatieId)) >= 0 && problemen.indexOf(String(r.probleem)) >= 0) {
        r.status = 'Opgelost'; r.opgelostDoor = naam + ' (registratie)'; r.opgelostOp = Date.now();
        schrijf.push({ pad: 'sites/' + loc.site + '/meldingen/' + r._id, obj: r });
        opgelost++;
      }
    });
    if (schrijf.length) fsBatch_(schrijf);
  });
  return { opgelost: opgelost };
}

function registraties_(site, sinds) {
  return fsZoek_('sites/' + site, 'registraties', [['tijd', '>=', Number(sinds) || 0]])
    .map(function (r) {
      return { id: Number(r.id || r._id), tijd: Number(r.tijd), locatieId: String(r.locatieId), locatie: String(r.locatie), naam: String(r.naam), taken: (r.taken || []).map(String) };
    })
    .sort(function (a, b) { return b.tijd - a.tijd; });
}

function registratieVerwijderen_(site, id) {
  if (!fsGet_('sites/' + site + '/registraties/' + Number(id))) throw new Error('Registratie niet gevonden');
  fsDelete_('sites/' + site + '/registraties/' + Number(id));
  return true;
}

/** Registraties op het dashboard tonen? (aan/uit in de app, Instellingen → Online dashboard) */
function dashRegistraties_(site) { var s = site_(site); return !s || s.dashRegistraties !== false; }
function dashRegistratiesZetten_(site, aan, door) {
  alleenBeheerder_(door, 'dit veranderen');
  fsSet_('sites/' + site, { dashRegistraties: !!aan }, ['dashRegistraties']);
  vergeet_('sites');
  return !!aan;
}

/* ======================================================================
 *  Vervaldatums uit de Automaten app (Firebase-project colastock)
 * ====================================================================== */

/**
 * Leest de lijsten met vervaldatums van een site. De superadmin stelt per site in waar ze staan:
 * site.verval = { links: 'heistExpiryShare/links' } (het document met de geheime links naar de lijsten).
 * Geeft { drank: [...], snoep: [...], bijgewerkt } of { fout }.
 */
function vervaldatums_(s) {
  if (!s || !s.verval || !s.verval.links) return { fout: 'Nog niet gekoppeld aan de Automaten app.' };
  return gecached_('verval_' + s._id, 300, function () {
    try {
      var links = fsGet_(s.verval.links, AUTOMATEN_PROJECT);
      if (!links) return { fout: 'De lijsten met vervaldatums werden niet gevonden.' };
      var uit = { drank: [], snoep: [], bijgewerkt: 0 };
      [['automaten', 'drank', 'Automaten'], ['magazijn', 'drank', 'Magazijn'], ['snoep', 'snoep', 'Snoep']].forEach(function (k) {
        var token = links[k[0]];
        if (!/^[A-Za-z0-9]{32}$/.test(String(token || ''))) return;
        var lijst = fsGet_('publicExpiry/' + token, AUTOMATEN_PROJECT);
        if (!lijst) return;
        uit.bijgewerkt = Math.max(uit.bijgewerkt, Number(lijst.updatedAt) || 0);
        (lijst.items || []).forEach(function (it) {
          if (!it || !it.n || !/^\d{4}-\d{2}-\d{2}$/.test(String(it.d))) return;
          uit[k[1]].push({ naam: String(it.n), plaats: String(it.l || ''), datum: String(it.d), lijst: k[2] });
        });
      });
      ['drank', 'snoep'].forEach(function (k) { uit[k].sort(function (a, b) { return a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : a.naam.localeCompare(b.naam); }); });
      return uit;
    } catch (e) {
      return { fout: 'Vervaldatums niet bereikbaar: ' + e.message };
    }
  });
}

/* ======================================================================
 *  Web-app: scanpagina's en API voor de app
 * ====================================================================== */

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action) return api_(p);
  if (p.privacy) return privacyPagina_(p.taal);
  if (p.loc) return scanPagina_(p.loc);
  if (p.superadmin) return superadminPagina_();
  if (p.dash || p.dashboard) return dashboardPagina_();
  if (p.overzicht) return overzichtPagina_(p.s || STANDAARD_SITE);
  if (p.voorbeeld === 'registratie') return registratiePagina_({ id: 'voorbeeld', naam: 'Voorbeeld · WC dames · Gelijkvloers' });
  return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">Cleaning app is actief.</p>');
}

function api_(p) {
  try {
    // Zonder login: bestaat dit sitenummer? (registreren in de app)
    if (p.action === 'siteCheck') {
      var sc = siteMetNummer_(p.nr);
      if (!sc || !siteAan_(sc)) throw fout_('Onbekend sitenummer. Vraag het na bij je verantwoordelijke.', 'ONBEKENDE_SITE');
      return json_({ ok: true, data: { id: sc._id, naam: siteNaam_(sc) } });
    }
    var ik = wieIsHet_(p.token);   // controleert de Firebase-login
    switch (p.action) {
      case 'aanmelden':
        return json_({ ok: true, data: metMeldingen_(aanmelden_(ik, p.sitenr), p) });
      case 'status':
        return json_({ ok: true, data: metMeldingen_(status_(ik.email), p) });
      case 'afmelden':
        logboek_(status_(ik.email).site, ik.email, ik.naam, 'Uitgelogd');
        return json_({ ok: true, data: true });
    }
    var g = controleer_(ik.email, p.site);
    var site = g.site;
    switch (p.action) {
      case 'ping':
        return json_({ ok: true, data: { sheetUrl: g.r.superadmin ? WEB_APP_URL + '?superadmin=1' : '', naam: g.naam, site: site, siteNaam: siteNaam_(g.s) } });
      case 'siteKiezen':
        if (!g.r.sites[p.doel]) throw new Error('Je hebt geen toegang tot deze site.');
        fsSet_('gebruikers/' + g.email, { site: p.doel }, ['site']);
        return json_({ ok: true, data: status_(g.email) });
      case 'profiel':
        return json_({ ok: true, data: profiel_(g.email, p.voornaam, p.naam) });
      case 'meldingen':
        magMeldingen_(g);
        return json_({ ok: true, data: meldingen_(site, p.open === '1', Number(p.since) || 0) });
      case 'oplossen':
        magMeldingen_(g);
        return json_({ ok: true, data: oplossen_(site, p.id, g.naam) });
      case 'meldingVerwijderen':
        magMeldingen_(g);
        return json_({ ok: true, data: meldingVerwijderen_(site, p.id) });
      case 'locaties':
        return json_({ ok: true, data: locaties_(site) });
      case 'locatieOpslaan':
        if (!g.recht.qr && !g.beheerder) throw new Error('Je mag geen QR-codes maken of wijzigen.');
        return json_({ ok: true, data: locatieOpslaan_(site, p) });
      case 'locatieVerwijderen':
        if (!g.recht.qr && !g.beheerder) throw new Error('Je mag geen QR-codes verwijderen.');
        return json_({ ok: true, data: locatieVerwijderen_(site, p.id) });
      case 'gebruikers':
        alleenBeheerder_(g, 'de gebruikers beheren');
        return json_({ ok: true, data: gebruikers_(g) });
      case 'gebruikerRegistraties':
        return json_({ ok: true, data: gebruikerRegistraties_(p.doel, p.aan === '1', g) });
      case 'gebruikerZetten':
        alleenBeheerder_(g, 'mensen toelaten of verwijderen');
        return json_({ ok: true, data: gebruikerZetten_(p.doel, p.status, g) });
      case 'logboek':
        alleenBeheerder_(g);
        return json_({ ok: true, data: logboekLijst_(site) });
      case 'logboekVerwijderen':
        alleenBeheerder_(g);
        return json_({ ok: true, data: logboekRegelVerwijderen_(site, p.tijd, p.email, p.actie) });
      case 'logboekWissen':
        alleenBeheerder_(g);
        return json_({ ok: true, data: logboekWissen_(site) });
      case 'kleuren':
        if (p.soort) return json_({ ok: true, data: kleurZetten_(site, p.soort, p.kleur, g) });
        return json_({ ok: true, data: kleuren_(site) });
      case 'keuzes':
        return json_({ ok: true, data: keuzes_(site) });
      case 'keuzesOpslaan':
        if (!g.recht.qr && !g.beheerder) throw new Error('Je mag de keuzes niet aanpassen.');
        return json_({ ok: true, data: keuzesOpslaan_(site, p.soort, p.lijst) });
      case 'registraties':
        if (!g.registraties) throw new Error('Je hebt geen toegang tot de registraties.');
        return json_({ ok: true, data: registraties_(site, Number(p.since) || 0).filter(function (x) {
          return !Number(p.tot) || x.tijd < Number(p.tot);
        }) });
      case 'registratieVerwijderen':
        if (!g.registraties) throw new Error('Je hebt geen toegang tot de registraties.');
        return json_({ ok: true, data: registratieVerwijderen_(site, p.id) });
      case 'dashRegistraties':
        if (p.aan === '1' || p.aan === '0') return json_({ ok: true, data: dashRegistratiesZetten_(site, p.aan === '1', g) });
        return json_({ ok: true, data: dashRegistraties_(site) });
      case 'dashboard':
        return json_({ ok: true, data: { url: WEB_APP_URL + '?dashboard=1' } });
      case 'overzichtLink':
        return json_({ ok: true, data: { url: overzichtLink_(site) } });
      case 'pushToken':
        return json_({ ok: true, data: pushTokenBewaren_(g.email, p.push) });
      default:
        return json_({ ok: false, error: 'Onbekende actie' });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err), code: (err && err.code) || '' });
  }
}

function overzichtLink_(site) {
  return WEB_APP_URL + '?overzicht=1' + (site && site !== STANDAARD_SITE ? '&s=' + encodeURIComponent(site) : '');
}

function nietActiefPagina_(tekst) {
  return HtmlService.createHtmlOutput(
    '<meta name="viewport" content="width=device-width, initial-scale=1"><div style="font-family:sans-serif;text-align:center;padding:60px 20px;color:#17202A">' +
    '<h1 style="font-size:22px">' + tekst + '</h1>' +
    '<p style="color:#56606B">Temporairement indisponible · Temporarily unavailable</p></div>')
    .setTitle('Cleaning Melding').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function scanPagina_(locId) {
  var loc = locatieMetId_(locId);
  if (loc && !siteAan_(site_(loc.site))) return nietActiefPagina_('Deze QR-code is tijdelijk niet actief');
  if (loc && loc.soort === 'Registratie') {
    if (!onderdeelAan_(site_(loc.site), 'registraties')) return nietActiefPagina_('Registraties zijn tijdelijk uitgeschakeld');
    return registratiePagina_(loc);
  }
  if (loc && !onderdeelAan_(site_(loc.site), 'meldingen')) return nietActiefPagina_('Meldingen zijn tijdelijk uitgeschakeld');
  var soort = SOORTEN[soortVan_(loc && loc.soort)];
  var t = HtmlService.createTemplate(SCAN_HTML);
  t.locId = String(locId);
  t.locNaam = loc ? loc.naam : '';
  t.geldig = !!loc;
  t.problemen = loc ? problemenVan_(loc.site, loc.soort, loc) : [];
  // Al gemelde problemen op deze plaats: meteen tonen, zodat niemand dubbel meldt
  t.alGemeld = loc ? fsZoek_('sites/' + loc.site, 'meldingen', [['status', '==', 'Open']]).filter(function (r) {
    return String(r.locatieId) === loc.id;
  }).map(function (r) { return { probleem: String(r.probleem), tijd: Number(r.tijd) }; }) : [];
  t.alGemeldJson = JSON.stringify(t.alGemeld).replace(/</g, '\\u003c');
  t.kleur = soort.kleur;
  t.soortTitel = soort.titel;
  t.soortKey = soortVan_(loc && loc.soort);
  t.logos = loc ? logos_(loc.site) : [];
  t.sodexoLogo = SODEXO_LOGO;
  t.privacyUrl = PRIVACY_URL;
  return t.evaluate()
    .setTitle('Melding – Cleaning')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Pagina voor de kuisploeg (overzichts-QR): alle meldingen van één site, zonder app of login.
 * Oude stickers (zonder &s=) tonen de standaardsite (Heist).
 */
function overzichtPagina_(site) {
  var s = site_(site);
  if (!s) return nietActiefPagina_('Deze pagina bestaat niet (meer)');
  if (!onderdeelAan_(s, 'kuisploeg')) return nietActiefPagina_('Deze pagina is tijdelijk uitgeschakeld');
  var t = HtmlService.createTemplate(OVERZICHT_HTML);
  t.sodexoLogo = SODEXO_LOGO;
  t.privacyUrl = PRIVACY_URL;
  t.site = site;
  t.siteNaam = siteNaam_(s);
  return t.evaluate()
    .setTitle('Meldingen – Cleaning')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Gegevens voor de kuisploeg-pagina (opgeroepen vanuit de pagina). */
function overzichtData(site) {
  site = String(site || STANDAARD_SITE);
  if (!onderdeelAan_(site_(site), 'kuisploeg')) throw new Error('Deze pagina is tijdelijk uitgeschakeld.');
  var start = new Date(); start.setHours(0, 0, 0, 0);
  var lijst = meldingen_(site, true, start.getTime()).map(function (m) {
    return { id: m.id, tijd: m.tijd, locatie: m.locatie, soort: m.soort, probleem: m.probleem,
      opmerking: m.opmerking, naam: m.naam, status: m.status, opgelostDoor: m.opgelostDoor, opgelostOp: m.opgelostOp };
  });
  return { nu: Date.now(), meldingen: lijst };
}

/** "Opgelost" vanop de kuisploeg-pagina, met de naam die de persoon invulde. */
function oplossenWeb(id, naam, site) {
  site = String(site || STANDAARD_SITE);
  if (!onderdeelAan_(site_(site), 'kuisploeg')) throw new Error('Deze pagina is tijdelijk uitgeschakeld.');
  naam = schoon_(naam).slice(0, 80);
  if (!naam) throw new Error('Vul eerst je naam in.');
  return metSlot_(function () {
    var m = fsGet_('sites/' + site + '/meldingen/' + Number(id));
    if (!m) throw new Error('Deze melding bestaat niet meer.');
    if (m.status !== 'Open') return { al: true, door: String(m.opgelostDoor || '') };
    fsSet_('sites/' + site + '/meldingen/' + Number(id), { status: 'Opgelost', opgelostDoor: naam, opgelostOp: Date.now() },
      ['status', 'opgelostDoor', 'opgelostOp']);
    return { al: false, door: naam };
  });
}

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

/* ======================================================================
 *  Online dashboard (per site, of meerdere sites samen)
 * ====================================================================== */

function dashboardPagina_() {
  var t = HtmlService.createTemplate(DASH_HTML);
  t.sodexoLogo = SODEXO_LOGO;
  t.privacyUrl = PRIVACY_URL;
  t.ypLogo = YP_LOGO;
  t.apiKey = FIREBASE_API_KEY;
  return t.evaluate()
    .setTitle('Dashboard – Cleaning Melding')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Meldt de beheerders van de site wie het dashboard bekijkt (bij openen, daarna om het half uur). */
var DASH_HERINNER_MIN = 30;
function dashboardMelden_(g, bezoek) {
  var props = PropertiesService.getScriptProperties();
  var sleutel = 'dash_' + g.email;
  var nu = Date.now();
  var st = {};
  try { st = JSON.parse(props.getProperty(sleutel) || '{}'); } catch (e) { st = {}; }
  var tekst = null, titel = null;
  if (bezoek) {
    var vernieuwd = st.laatst && nu - st.laatst < 5 * 60 * 1000;
    logboek_(g.site, g.email, g.naam, vernieuwd ? 'Dashboard vernieuwd' : 'Dashboard geopend');
    st = { start: vernieuwd ? (st.start || nu) : nu, laatst: nu, push: nu };
    titel = vernieuwd ? 'Dashboard vernieuwd' : 'Dashboard geopend';
    tekst = g.naam + (vernieuwd ? ' heeft het dashboard vernieuwd' : ' bekijkt het online dashboard');
  } else {
    if (!st.start || nu - (st.laatst || 0) > 5 * 60 * 1000) st.start = nu;
    st.laatst = nu;
    if (nu - (st.push || 0) >= DASH_HERINNER_MIN * 60 * 1000) {
      st.push = nu;
      var min = Math.round((nu - st.start) / 60000);
      titel = 'Dashboard staat nog open';
      tekst = g.naam + ' heeft het dashboard al ' + (min >= 60 ? Math.floor(min / 60) + ' u ' + (min % 60) + ' min' : min + ' min') + ' open';
    }
  }
  props.setProperty(sleutel, JSON.stringify(st));
  if (tekst && !g.r.superadmin) {
    try { stuurPush_(g.site, titel, tekst, 0, true); } catch (e) { console.log(e); }
  }
}

/**
 * Wordt aangeroepen vanuit het dashboard, na inloggen.
 * [week] = een dag in de gewenste week (JJJJ-MM-DD) of leeg. [site] = siteId, 'alle' of leeg.
 * Iedereen krijgt alleen wat zijn groep mag zien (bv. Duracell: alleen de drankdatums).
 */
function dashboardGegevens(idToken, week, bezoek, site) {
  var ik = wieIsHet_(idToken);
  var alle = site === 'alle';
  var g = controleer_(ik.email, alle ? '' : site);
  if (!alle && site && g.site === site && g.u.site !== site && g.u._id) {
    try { fsSet_('gebruikers/' + g.email, { site: site }, ['site']); } catch (e) { }
  }
  dashboardMelden_(g, bezoek);
  var dag = /^\d{4}-\d{2}-\d{2}$/.test(String(week || '')) ? new Date(week + 'T12:00:00') : new Date();
  dag.setHours(0, 0, 0, 0);
  dag.setDate(dag.getDate() - (dag.getDay() + 6) % 7);   // maandag
  var vanaf = dag.getTime();
  var zondag = new Date(vanaf); zondag.setDate(zondag.getDate() + 7);
  var tot = zondag.getTime();
  var binnen = function (x) { return x.tijd >= vanaf && x.tijd < tot; };

  var lijst = alle ? g.r.siteIds : [g.site];
  var meerdere = lijst.length > 1;
  var uit = {
    ik: g.naam, gemaakt: Date.now(), vanaf: vanaf, tot: tot, dezeWeek: Date.now() >= vanaf && Date.now() < tot,
    taken: TAKEN.map(function (x) { return { k: x.k, kort: x.kort }; }),
    sites: g.r.siteIds.map(function (id) { return { id: id, naam: siteNaam_(site_(id)) }; }),
    site: alle ? 'alle' : g.site, superadmin: g.r.superadmin, superadminUrl: g.r.superadmin ? WEB_APP_URL + '?superadmin=1' : '',
    alleLocaties: [], meldingen: null, registraties: null, drank: null, snoep: null, vervalFout: '', vervalBijgewerkt: 0,
    beheerder: false, kleuren: kleuren_(g.site), qrs: null, kuisploegLinks: []
  };
  lijst.forEach(function (sid) {
    var s = site_(sid), recht = g.r.sites[sid] || {};
    if (!onderdeelAan_(s, 'dashboard') && !g.r.superadmin) return;
    var voor = meerdere ? s.naam + ' · ' : '';
    var merk = function (x) { x.locatie = voor + x.locatie; x.site = sid; return x; };
    if (recht.meldingen && onderdeelAan_(s, 'meldingen')) {
      uit.meldingen = (uit.meldingen || []).concat(meldingen_(sid, false, vanaf, tot).filter(binnen).map(merk));
      uit.alleLocaties = uit.alleLocaties.concat(locaties_(sid).map(function (l) { return { id: l.id, naam: voor + l.naam, soort: l.soort }; }));
      if (onderdeelAan_(s, 'kuisploeg')) uit.kuisploegLinks.push({ site: s.naam, url: overzichtLink_(sid) });
    }
    var magReg = recht.registraties && (g.r.superadmin || g.u.registraties !== false) && onderdeelAan_(s, 'registraties') && dashRegistraties_(sid);
    if (magReg) uit.registraties = (uit.registraties || []).concat(registraties_(sid, vanaf).filter(binnen).map(merk));
    if ((recht.drank || recht.snoep) && onderdeelAan_(s, 'vervaldatums')) {
      var v = vervaldatums_(s);
      if (v.fout) uit.vervalFout = (uit.vervalFout ? uit.vervalFout + ' ' : '') + voor + v.fout;
      else {
        uit.vervalBijgewerkt = Math.max(uit.vervalBijgewerkt, v.bijgewerkt || 0);
        var plak = function (x) { var o = {}; for (var k in x) o[k] = x[k]; o.plaats = voor + o.plaats; return o; };
        if (recht.drank) uit.drank = (uit.drank || []).concat(v.drank.map(plak));
        if (recht.snoep) uit.snoep = (uit.snoep || []).concat(v.snoep.map(plak));
      }
    }
  });
  ['meldingen', 'registraties'].forEach(function (k) { if (uit[k]) uit[k].sort(function (a, b) { return b.tijd - a.tijd; }); });
  ['drank', 'snoep'].forEach(function (k) { if (uit[k]) uit[k].sort(function (a, b) { return a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0; }); });
  // QR-codes beheren op het dashboard: alleen voor één site tegelijk en met het recht ervoor
  if (!alle && (g.beheerder || g.recht.qr)) { uit.beheerder = true; uit.qrs = dashQrs_(g.site); }
  return uit;
}

function dashQrs_(site) {
  return locaties_(site).map(function (l) {
    var o = {}; for (var k in l) o[k] = l[k];
    o.link = WEB_APP_URL + '?loc=' + encodeURIComponent(l.id);
    return o;
  });
}

function dashQrOpslaan(idToken, p, site) {
  var ik = wieIsHet_(idToken);
  var g = controleer_(ik.email, site);
  if (!g.beheerder && !g.recht.qr) alleenBeheerder_(g, 'QR-codes aanmaken of wijzigen');
  var l = locatieOpslaan_(g.site, p || {});
  logboek_(g.site, g.email, g.naam, (p && p.id ? 'QR gewijzigd via dashboard: ' : 'QR aangemaakt via dashboard: ') + l.naam);
  if (l.registratie && l.registratie.naam) logboek_(g.site, g.email, g.naam, 'Registratie-QR mee aangemaakt: ' + l.registratie.naam);
  return { qrs: dashQrs_(g.site), registratie: l.registratie || null };
}

function dashQrVerwijderen(idToken, id, site) {
  var ik = wieIsHet_(idToken);
  var g = controleer_(ik.email, site);
  if (!g.beheerder && !g.recht.qr) alleenBeheerder_(g, 'QR-codes verwijderen');
  var naam = (locaties_(g.site).filter(function (l) { return l.id === String(id); })[0] || {}).naam || id;
  locatieVerwijderen_(g.site, id);
  logboek_(g.site, g.email, g.naam, 'QR verwijderd via dashboard: ' + naam);
  return dashQrs_(g.site);
}

/* ======================================================================
 *  Superadmin (alleen Yves): bedrijven, sites, schakelaars, groepen, gebruikers, meldingen
 * ====================================================================== */

function superadminPagina_() {
  var t = HtmlService.createTemplate(SA_HTML);
  t.apiKey = FIREBASE_API_KEY;
  t.ypLogo = YP_LOGO;
  t.privacyUrl = PRIVACY_URL;
  return t.evaluate()
    .setTitle('Superadmin – YP Software Solutions')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function saIk_(idToken) {
  var ik = wieIsHet_(idToken);
  if (!isSuperadmin_(ik.email)) throw fout_('Alleen de superadmin heeft toegang tot deze pagina.', 'GEEN_BEHEERDER');
  return ik;
}

/** Alles voor de superadmin-pagina. */
function saGegevens(idToken) {
  var ik = saIk_(idToken);
  vergeetStructuur_();
  var sites = sites_();
  var vandaag = new Date(); vandaag.setHours(0, 0, 0, 0);
  var gebruikers = fsLijst_('gebruikers').map(function (u) {
    var r = rechtenVan_(u);
    return {
      email: u._id, naam: String(u.naam || ''), status: String(u.status || 'Wacht'), groepen: u.groepen || [],
      superadmin: r.superadmin, sites: r.siteIds, gevraagdeSite: u.gevraagdeSite || '',
      aangevraagd: Number(u.aangevraagd) || 0, laatstGezien: Number(u.laatstGezien) || 0, registraties: u.registraties !== false
    };
  });
  var perSite = {};
  sites.forEach(function (s) {
    var open = [], vandaagLijst = [];
    try {
      open = meldingen_(s._id, true, 0);
      vandaagLijst = meldingen_(s._id, false, vandaag.getTime());
    } catch (e) { console.log(e); }
    var alle = {};
    open.concat(vandaagLijst).forEach(function (m) { alle[m.id] = m; });
    perSite[s._id] = {
      open: open.filter(function (m) { return m.status === 'Open'; }).length,
      vandaag: vandaagLijst.length,
      meldingen: Object.keys(alle).map(function (k) { return alle[k]; }).sort(function (a, b) { return b.tijd - a.tijd; }).slice(0, 100),
      kuisploeg: overzichtLink_(s._id)
    };
  });
  return {
    ik: ik.email, onderdelen: ONDERDELEN, rechten: RECHTEN, bedrijven: bedrijven_(), sites: sites, groepen: groepen_(),
    gebruikers: gebruikers, perSite: perSite, dashboardUrl: WEB_APP_URL + '?dashboard=1', gemaakt: Date.now()
  };
}

function slug_(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

/**
 * Opslaan vanuit de superadmin-pagina. [soort] = bedrijf | site | groep | gebruiker; [o] = de gegevens.
 */
function saOpslaan(idToken, soort, o) {
  var ik = saIk_(idToken);
  o = o || {};
  var id = String(o.id || '');
  if (soort === 'bedrijf') {
    var naam = schoon_(o.naam).slice(0, 60);
    if (!naam) throw new Error('Geef het bedrijf een naam.');
    id = id || slug_(naam);
    if (!id) throw new Error('Ongeldige naam.');
    fsSet_('bedrijven/' + id, { naam: naam, actief: o.actief !== false }, ['naam', 'actief']);
  } else if (soort === 'site') {
    var sn = schoon_(o.naam).slice(0, 60);
    if (!sn) throw new Error('Geef de site een naam.');
    if (!bedrijf_(o.bedrijf)) throw new Error('Kies een bedrijf.');
    var nr = String(o.nummer || '').replace(/\D/g, '').slice(0, 10);
    if (!nr) throw new Error('Vul het sitenummer in (bv. 1460).');
    var dubbel = sites_().filter(function (s) { return String(s.nummer).replace(/\D/g, '') === nr && s._id !== id; })[0];
    if (dubbel) throw new Error('Sitenummer ' + nr + ' wordt al gebruikt door ' + siteNaam_(dubbel) + '.');
    var nieuw = !id;
    id = id || slug_(sn + '-' + nr);
    var onderdelen = standaardOnderdelen_();
    Object.keys(o.onderdelen || {}).forEach(function (k) { if (ONDERDELEN[k]) onderdelen[k] = o.onderdelen[k] !== false; });
    var w = {
      naam: sn, bedrijf: o.bedrijf, nummer: nr, actief: o.actief !== false, onderdelen: onderdelen,
      logos: (o.logos || []).map(schoon_).filter(function (u) { return /^https:\/\//.test(u); }).slice(0, 3),
      verval: { links: schoon_(o.verval && o.verval.links).replace(/^\/+/, '') }
    };
    fsSet_('sites/' + id, w, Object.keys(w));
    vergeetStructuur_();
    if (nieuw) maakStandaardGroepen_(id);
  } else if (soort === 'groep') {
    var gn = schoon_(o.naam).slice(0, 60);
    if (!gn) throw new Error('Geef de groep een naam.');
    var gsites = (o.sites || []).filter(function (s) { return !!site_(s); });
    if (!gsites.length) throw new Error('Kies minstens één site voor deze groep.');
    var rechten = {};
    Object.keys(RECHTEN).forEach(function (k) { rechten[k] = !!(o.rechten && o.rechten[k]); });
    id = id || slug_(gn) + '-' + Utilities.getUuid().slice(0, 4);
    fsSet_('groepen/' + id, { naam: gn, sites: gsites, rechten: rechten }, ['naam', 'sites', 'rechten']);
  } else if (soort === 'gebruiker') {
    var email = String(o.email || '').toLowerCase().trim();
    var u = gebruiker_(email);
    if (!u) throw new Error('Gebruiker niet gevonden.');
    var groepen = (o.groepen || []).filter(function (gid) { return groepen_().some(function (x) { return x._id === gid; }); });
    var status = ['Actief', 'Wacht', 'Geweigerd'].indexOf(o.status) >= 0 ? o.status : u.status;
    fsSet_('gebruikers/' + email, { groepen: groepen, status: status, registraties: o.registraties !== false }, ['groepen', 'status', 'registraties']);
    logboek_(u.site || u.gevraagdeSite || STANDAARD_SITE, email, u.naam, 'Aangepast door superadmin: ' + status + ', groepen: ' + (groepen.join(', ') || 'geen'));
  } else if (soort === 'standaardGroep') {
    fsSet_('sites/' + o.site, { standaardGroep: String(o.groep || '') }, ['standaardGroep']);
  } else {
    throw new Error('Onbekend soort');
  }
  vergeetStructuur_();
  console.log(ik.email + ' bewaarde ' + soort + ' ' + id);
  return saGegevens(idToken);
}

/** Verwijderen vanuit de superadmin-pagina. Sites en bedrijven met gegevens worden niet verwijderd: zet ze dan uit. */
function saVerwijderen(idToken, soort, id) {
  saIk_(idToken);
  id = String(id || '');
  if (soort === 'groep') {
    fsDelete_('groepen/' + id);
    var schrijf = [];
    fsLijst_('gebruikers').forEach(function (u) {
      if ((u.groepen || []).indexOf(id) >= 0) {
        u.groepen = u.groepen.filter(function (x) { return x !== id; });
        schrijf.push({ pad: 'gebruikers/' + u._id, obj: u });
      }
    });
    if (schrijf.length) fsBatch_(schrijf);
  } else if (soort === 'gebruiker') {
    if (isSuperadmin_(id)) throw new Error('Een superadmin kan je niet verwijderen.');
    fsDelete_('gebruikers/' + String(id).toLowerCase());
  } else if (soort === 'site') {
    if (fsLijst_('sites/' + id + '/locaties').length || fsZoek_('sites/' + id, 'meldingen', [], null, 1).length) {
      throw new Error('Deze site heeft al QR-codes of meldingen. Zet hem uit in plaats van te verwijderen.');
    }
    fsDelete_('sites/' + id);
  } else if (soort === 'bedrijf') {
    if (sites_().some(function (s) { return s.bedrijf === id; })) throw new Error('Verwijder of verplaats eerst de sites van dit bedrijf.');
    fsDelete_('bedrijven/' + id);
  } else {
    throw new Error('Onbekend soort');
  }
  vergeetStructuur_();
  return saGegevens(idToken);
}

/** Melding op opgelost zetten of verwijderen vanuit de superadmin-pagina. */
function saMelding(idToken, site, id, wat) {
  var ik = saIk_(idToken);
  if (wat === 'weg') meldingVerwijderen_(site, id);
  else oplossen_(site, id, 'Superadmin (' + ik.email + ')');
  return saGegevens(idToken);
}

/** Bij een nieuwe site: twee groepen klaarzetten (Sodexo = alles, klant = alleen drank). */
function maakStandaardGroepen_(siteId) {
  var s = site_(siteId);
  var b = bedrijf_(s.bedrijf);
  var team = slug_(s.naam) + '-sodexo';
  var klant = slug_(s.naam) + '-' + slug_(b ? b.naam : 'klant');
  fsBatch_([
    { pad: 'groepen/' + team, obj: { naam: 'Sodexo ' + s.naam, sites: [siteId],
      rechten: { meldingen: true, registraties: true, drank: true, snoep: true, qr: true, beheer: false } } },
    { pad: 'groepen/' + klant, obj: { naam: (b ? b.naam : 'Klant') + ' ' + s.naam, sites: [siteId],
      rechten: { meldingen: false, registraties: false, drank: true, snoep: false, qr: false, beheer: false } } }
  ]);
  fsSet_('sites/' + siteId, { standaardGroep: team }, ['standaardGroep']);
}

/* ======================================================================
 *  Eénmalig: verhuizen van de Google Sheet naar Firebase
 * ====================================================================== */

/**
 * Kopieert alles uit de Google Sheet (Heist) naar Firebase en maakt Duracell, Heist (1460) en Aarschot (0438)
 * met hun groepen. De Sheet zelf blijft ongewijzigd staan als reservekopie.
 */
function verhuisNaarFirebase() {
  var ss = SpreadsheetApp.getActive();
  var heist = STANDAARD_SITE;
  if (fsGet_('sites/' + heist) && fsGet_('sites/' + heist).verhuisd) {
    var ui0 = null; try { ui0 = SpreadsheetApp.getUi(); } catch (e) { }
    if (ui0 && ui0.alert('Al verhuisd', 'De gegevens staan al in Firebase. Opnieuw kopiëren overschrijft wat er sindsdien in Firebase veranderde. Toch doorgaan?', ui0.ButtonSet.YES_NO) !== ui0.Button.YES) return;
  }
  var tab = function (naam) {
    var sh = ss.getSheetByName(naam);
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getDataRange().getValues().slice(1).filter(function (r) { return r[0] !== ''; });
  };
  var t = function (v) { return String(v == null ? '' : v).replace(/^'/, ''); };
  var ms = function (v) { return v instanceof Date ? v.getTime() : (Number(v) || 0); };
  var props = PropertiesService.getScriptProperties();
  var json = function (k) { try { return JSON.parse(props.getProperty(k) || '{}'); } catch (e) { return {}; } };
  var w = [];

  // Bedrijf, sites en groepen
  w.push({ pad: 'bedrijven/duracell', obj: { naam: 'Duracell', actief: true } });
  var logos = [];
  var inst = ss.getSheetByName('Instellingen');
  if (inst) logos = inst.getRange('B2:B3').getValues().map(function (r) { return String(r[0] || '').trim(); }).filter(function (u) { return /^https:\/\//.test(u); });
  w.push({ pad: 'sites/' + heist, obj: {
    naam: 'Heist', bedrijf: 'duracell', nummer: '1460', actief: true, onderdelen: standaardOnderdelen_(),
    kleuren: json('KLEUREN'), keuzes: json('KEUZES'), logos: logos, dashRegistraties: props.getProperty('DASH_REG') !== 'uit',
    verval: { links: 'heistExpiryShare/links' }, standaardGroep: 'heist-sodexo', verhuisd: Date.now()
  } });
  w.push({ pad: 'sites/aarschot-0438', obj: {
    naam: 'Aarschot', bedrijf: 'duracell', nummer: '0438', actief: true, onderdelen: standaardOnderdelen_(),
    kleuren: {}, keuzes: {}, logos: logos, dashRegistraties: true, verval: { links: '' }, standaardGroep: 'aarschot-sodexo'
  } });
  var alles = { meldingen: true, registraties: true, drank: true, snoep: true, qr: true, beheer: false };
  var drank = { meldingen: false, registraties: false, drank: true, snoep: false, qr: false, beheer: false };
  var beheer = { meldingen: true, registraties: true, drank: true, snoep: true, qr: true, beheer: true };
  w.push({ pad: 'groepen/heist-sodexo', obj: { naam: 'Sodexo Heist', sites: [heist], rechten: alles } });
  w.push({ pad: 'groepen/heist-beheer', obj: { naam: 'Beheerders Heist', sites: [heist], rechten: beheer } });
  w.push({ pad: 'groepen/heist-duracell', obj: { naam: 'Duracell Heist', sites: [heist], rechten: drank } });
  w.push({ pad: 'groepen/aarschot-sodexo', obj: { naam: 'Sodexo Aarschot', sites: ['aarschot-0438'], rechten: alles } });
  w.push({ pad: 'groepen/aarschot-beheer', obj: { naam: 'Beheerders Aarschot', sites: ['aarschot-0438'], rechten: beheer } });
  w.push({ pad: 'groepen/aarschot-duracell', obj: { naam: 'Duracell Aarschot', sites: ['aarschot-0438'], rechten: drank } });

  // QR-codes (Locaties)
  tab('Locaties').forEach(function (r) {
    var id = t(r[0]);
    w.push({ pad: 'sites/' + heist + '/locaties/' + id, obj: {
      gebouw: t(r[1]), verdieping: t(r[2]), ruimte: t(r[3]), plaats: t(r[4]), nummer: t(r[5]), naam: t(r[6]),
      aangemaakt: ms(r[7]), soort: soortVan_(t(r[8])), keuzes: leesKeuzeLijst_(t(r[9])), kleur: geldigeKleur_(r[10])
    } });
    w.push({ pad: 'qr/' + id, obj: { site: heist } });
  });
  // Meldingen
  tab('Meldingen').forEach(function (r) {
    var id = Number(r[0]);
    w.push({ pad: 'sites/' + heist + '/meldingen/' + id, obj: {
      id: id, tijd: ms(r[1]), locatieId: t(r[2]), locatie: t(r[3]), soort: t(r[4]), probleem: t(r[5]), opmerking: t(r[6]),
      naam: t(r[7]), internNr: t(r[8]), telefoon: t(r[9]), status: t(r[10]), opgelostDoor: t(r[11]), opgelostOp: ms(r[12])
    } });
  });
  // Registraties
  tab('Registraties').forEach(function (r) {
    var id = Number(r[0]);
    w.push({ pad: 'sites/' + heist + '/registraties/' + id, obj: {
      id: id, tijd: ms(r[1]), locatieId: t(r[2]), locatie: t(r[3]), naam: t(r[4]),
      taken: TAKEN.filter(function (x, j) { return String(r[5 + j]).trim() !== ''; }).map(function (x) { return x.k; })
    } });
  });
  // Gebruikers: beheerders → Beheerders Heist, de rest → Sodexo Heist
  tab('Gebruikers').forEach(function (r) {
    var email = String(r[0]).trim().toLowerCase();
    if (email.indexOf('@') < 0) return;
    var st = String(r[3]).trim().toLowerCase();
    var status = st === 'actief' || isSuperadmin_(email) ? 'Actief' : st === 'geweigerd' ? 'Geweigerd' : 'Wacht';
    var groepen = status === 'Actief' && !isSuperadmin_(email) ? [String(r[4]) === 'Beheerder' ? 'heist-beheer' : 'heist-sodexo'] : [];
    w.push({ pad: 'gebruikers/' + email, obj: {
      email: email, naam: t(r[1]), voornaam: t(r[2]), status: status, groepen: groepen, aangevraagd: ms(r[5]),
      laatstGezien: ms(r[6]), push: t(r[7]), registraties: String(r[8] || '').trim().toLowerCase() !== 'nee',
      site: heist, gevraagdeSite: heist
    } });
  });
  // Logboek (laatste 500 regels)
  tab('Logboek').slice(-500).forEach(function (r, i) {
    var tijd = ms(r[0]);
    w.push({ pad: 'sites/' + heist + '/logboek/' + tijd + '-' + i, obj: { tijd: tijd, email: t(r[1]), naam: t(r[2]), actie: t(r[3]) } });
  });
  // Statistiek
  tab('Statistiek').forEach(function (r, i) {
    w.push({ pad: 'sites/' + heist + '/statistiek/s' + i, obj: { maand: t(r[0]), locatie: t(r[1]), soort: t(r[2]), probleem: t(r[3]), aantal: Number(r[4]) || 0 } });
  });

  fsBatch_(w);
  vergeetStructuur_();
  vergeetLocaties_(heist);
  var verslag = w.length + ' items gekopieerd naar Firebase.\n\nHeist (1460) en Aarschot (0438) staan klaar, met de groepen Sodexo, Beheerders en Duracell per site.\n' +
    'Open nu de superadmin-pagina (menu Cleaning app) om alles na te kijken.';
  console.log(verslag);
  try { SpreadsheetApp.getUi().alert('Verhuisd naar Firebase', verslag, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) { }
  return verslag;
}

/* ======================================================================
 *  Menu in de Google Sheet
 * ====================================================================== */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Cleaning app')
    .addItem('Superadmin-pagina openen', 'toonSuperadmin')
    .addItem('Online dashboard openen', 'toonDashboard')
    .addItem('Verbinding met Firebase testen (zie logboek)', 'controleerFirebase')
    .addSeparator()
    .addItem('Verhuizen naar Firebase (eenmalig)', 'verhuisNaarFirebase')
    .addSeparator()
    .addItem('Automatisch opruimen aanzetten (privacy)', 'opruimenInstalleren')
    .addItem('Nu opruimen (privacy)', 'opruimen')
    .addItem('Privacyverklaring openen', 'toonPrivacy')
    .addToUi();
}

function toonLink_(titel, url) {
  var html = HtmlService.createHtmlOutput(
    '<p style="font-family:sans-serif"><a href="' + url + '" target="_blank">' + titel + ' openen</a> (bewaar de link als bladwijzer)</p>' +
    '<p style="font-family:sans-serif;font-size:11px;word-break:break-all;color:#666">' + url + '</p>').setWidth(460).setHeight(160);
  SpreadsheetApp.getUi().showModalDialog(html, titel);
}
function toonDashboard() { toonLink_('Online dashboard', WEB_APP_URL + '?dashboard=1'); }
function toonSuperadmin() { toonLink_('Superadmin-pagina', WEB_APP_URL + '?superadmin=1'); }
function toonPrivacy() { toonLink_('Privacyverklaring', PRIVACY_URL); }

/* ======================================================================
 *  Privacy: verklaring en automatisch opruimen (alle sites)
 * ====================================================================== */

function privacyPagina_(taal) {
  taal = /^(nl|fr|en)$/.test(String(taal || '')) ? String(taal) : '';
  return HtmlService.createHtmlOutput(PRIVACY_HTML.replace("var START_TAAL = '';", "var START_TAAL = '" + taal + "';"))
    .setTitle('Privacyverklaring – YP Software Solutions')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function maandenGeleden_(n) { var d = new Date(); d.setMonth(d.getMonth() - n); return d.getTime(); }
function maandSleutel_(ms) {
  return Utilities.formatDate(new Date(ms), Session.getScriptTimeZone() || 'Europe/Brussels', 'yyyy-MM');
}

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

/** Ruimt op volgens de bewaartermijnen, voor elke site. Wordt elke nacht uitgevoerd. */
function opruimen() {
  var r = { meldingenWeg: 0, persoonGewist: 0, registratiesWeg: 0, logboekWeg: 0, gebruikersWeg: 0 };
  var grensPersoon = maandenGeleden_(BEWAAR.persoonMaanden);
  var grensMelding = maandenGeleden_(BEWAAR.meldingMaanden);
  var grensReg = maandenGeleden_(BEWAAR.registratieMaanden);
  var grensLog = maandenGeleden_(BEWAAR.logboekMaanden);
  vergeetStructuur_();
  sites_().forEach(function (s) {
    var pad = 'sites/' + s._id;
    var w = [], stat = {};
    // 1. Meldingen: na 3 maanden (na opgelost) naam, nr en telefoon wissen; na 12 maanden weg (aantallen blijven)
    fsZoek_(pad, 'meldingen', [['tijd', '<', grensPersoon]]).forEach(function (m) {
      if (m.tijd && m.tijd < grensMelding) {
        var k = [maandSleutel_(m.tijd), m.locatie, m.soort, m.probleem].join('|');
        stat[k] = (stat[k] || 0) + 1;
        w.push({ pad: pad + '/meldingen/' + m._id, weg: true });
        r.meldingenWeg++;
        return;
      }
      var vanaf = m.status === 'Opgelost' ? (Number(m.opgelostOp) || m.tijd) : m.tijd;
      if (m.status !== 'Open' && vanaf < grensPersoon && (m.naam || m.internNr || m.telefoon)) {
        m.naam = ''; m.internNr = ''; m.telefoon = '';
        w.push({ pad: pad + '/meldingen/' + m._id, obj: m });
        r.persoonGewist++;
      }
    });
    // 2. Registraties: na 24 maanden weg
    fsZoek_(pad, 'registraties', [['tijd', '<', grensReg]]).forEach(function (x) {
      var k = [maandSleutel_(x.tijd), x.locatie, 'Registratie', ''].join('|');
      stat[k] = (stat[k] || 0) + 1;
      w.push({ pad: pad + '/registraties/' + x._id, weg: true });
      r.registratiesWeg++;
    });
    // 3. Logboek: na 6 maanden weg
    fsZoek_(pad, 'logboek', [['tijd', '<', grensLog]]).forEach(function (x) {
      w.push({ pad: pad + '/logboek/' + x._id, weg: true });
      r.logboekWeg++;
    });
    // Anonieme aantallen bijtellen in Statistiek
    var sleutels = Object.keys(stat);
    if (sleutels.length) {
      var bestaand = {};
      fsLijst_(pad + '/statistiek').forEach(function (x) { bestaand[[x.maand, x.locatie, x.soort, x.probleem].join('|')] = x; });
      sleutels.forEach(function (k) {
        var d = k.split('|');
        var x = bestaand[k] || { maand: d[0], locatie: d[1], soort: d[2], probleem: d[3], aantal: 0 };
        x.aantal = (Number(x.aantal) || 0) + stat[k];
        w.push({ pad: pad + '/statistiek/' + (x._id || 's' + Utilities.getUuid().slice(0, 8)), obj: x });
      });
    }
    if (w.length) fsBatch_(w);
  });
  // 4. Gebruikers die 12 maanden niet meer actief waren (superadmins en beheerders blijven)
  var grensGebr = maandenGeleden_(BEWAAR.gebruikerMaanden);
  var weg = [];
  fsLijst_('gebruikers').forEach(function (u) {
    var laatst = Number(u.laatstGezien) || Number(u.aangevraagd) || 0;
    var r2 = rechtenVan_(u);
    var beheerder = r2.superadmin || r2.siteIds.some(function (sid) { return r2.sites[sid].beheer; });
    if (!beheerder && laatst && laatst < grensGebr) weg.push(u._id);
  });
  if (weg.length) {
    fsBatch_(weg.map(function (e) { return { pad: 'gebruikers/' + e, weg: true }; }));
    var props = PropertiesService.getScriptProperties();
    weg.forEach(function (e) { props.deleteProperty('dash_' + e); });
    r.gebruikersWeg = weg.length;
  }
  if (r.meldingenWeg + r.persoonGewist + r.registratiesWeg + r.logboekWeg + r.gebruikersWeg > 0) {
    logboek_(STANDAARD_SITE, 'systeem', 'Automatisch opruimen', 'Opgeruimd: ' + r.meldingenWeg + ' meldingen, ' + r.persoonGewist +
      ' namen/telefoons, ' + r.registratiesWeg + ' registraties, ' + r.logboekWeg + ' logboekregels, ' + r.gebruikersWeg + ' accounts');
  }
  return r;
}

/* ======================================================================
 *  Hulpfuncties
 * ====================================================================== */

function metSlot_(fn) {
  var slot = LockService.getScriptLock();
  slot.waitLock(15000);
  try { return fn(); } finally { slot.releaseLock(); }
}
function fout_(bericht, code) { var e = new Error(bericht); e.code = code; return e; }
function schoon_(s) { return String(s == null ? '' : s).trim(); }
/** Vroeger: tekst bewaren in de Sheet. In Firebase is dat niet meer nodig, maar oude aanroepen blijven werken. */
function tekst_(s) { return String(s == null ? '' : s).replace(/^'/, ''); }
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ======================================================================
 *  Pagina's (HTML). Bron in de map bron/; na een wijziging: python3 google-apps-script/bron/insluiten.py
 * ====================================================================== */
var SCAN_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\n  header { background: #fff; padding: 20px 20px 16px; border-bottom: 1px solid #E3E6EA; border-top: 6px solid <?= kleur ?>; }\n  .soort { display: inline-block; margin: 0 0 6px; padding: 2px 10px; border-radius: 999px; background: <?= kleur ?>; color: #fff; font-size: 12px; font-weight: 700; }\n  .sub { margin: 0; font-size: 13px; color: #56606B; }\n  h1 { margin: 4px 0 0; font-size: 22px; }\n  main { padding: 18px 20px 28px; max-width: 520px; margin: 0 auto; }\n  h2 { margin: 0 0 14px; font-size: 18px; text-align: center; }\n  .faces { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }\n  .face { height: 128px; border-radius: 18px; border: 1px solid #D5D9DE; background: #fff; display: flex; flex-direction: column;\n          align-items: center; justify-content: center; gap: 8px; font-weight: 600; font-size: 15px; font-family: inherit; color: #17202A; cursor: pointer; }\n  .face.on.blij { border: 3px solid #22A06B; }\n  .face.on.prob { border: 3px solid #E8590C; }\n  section { margin-top: 18px; display: flex; flex-direction: column; gap: 10px; }\n  .ok { margin: 0; text-align: center; color: #1B6B4A; font-weight: 600; }\n  .vraag { margin: 0; font-weight: 600; }\n  .chips { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }\n  .chip { min-height: 50px; border-radius: 12px; border: 1px solid #D5D9DE; background: #fff; font-weight: 600; font-size: 14px; font-family: inherit; color: #17202A; cursor: pointer; }\n  .chip.on { border: 2px solid #0F766E; background: #F0FDFA; color: #0F766E; }\n  .chip.breed { grid-column: 1 / -1; }\n  label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\n  textarea, input { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-weight: 400; font-size: 16px; font-family: inherit; width: 100%; }\n  input { height: 46px; }\n  .twee { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }\n  .fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 14px 0 0; }\n  .send { margin-top: 10px; width: 100%; height: 54px; border: none; border-radius: 14px; background: #0F766E; color: #fff; font-weight: 600; font-size: 16px; font-family: inherit; cursor: pointer; }\n  .send:disabled { background: #9AA3AD; }\n  .klein { text-align: center; font-size: 12px; color: #56606B; margin: 8px 0 0; }\n  .uitleg-naam { font-size: 12px; color: #56606B; margin: -4px 0 4px; }\n  .privacy { margin: 6px 0 0; font-size: 12px; }\n  .privacy a { color: #56606B; }\n  .klaar { text-align: center; padding-top: 40px; }\n  [hidden] { display: none !important; }\n  .logos { display: flex; align-items: center; gap: 20px; margin-bottom: 14px; }\n  .logos img { height: 40px; max-width: 45%; object-fit: contain; }\n  .algemeld { background: #FFF7ED; border: 1px solid #FDBA74; border-radius: 16px; padding: 16px; margin-bottom: 16px; }\n  .algemeld h2 { text-align: left; margin: 0 0 6px; font-size: 17px; color: #9A3412; }\n  .algemeld ul { margin: 8px 0 12px; padding-left: 20px; }\n  .algemeld li { margin: 4px 0; font-weight: 600; }\n  .algemeld li span { font-weight: 400; color: #56606B; font-size: 13px; }\n  .algemeld p { margin: 0; font-size: 14px; color: #3D4651; }\n  .algemeld button { margin-top: 12px; width: 100%; height: 46px; border-radius: 12px; border: 1px solid #0F766E; background: #fff; color: #0F766E; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n  .chip.gemeld { opacity: .55; }\n  .chip .klein2 { display: block; font-size: 11px; font-weight: 500; color: #9A3412; }\n  .voet { max-width: 520px; margin: 0 auto; padding: 8px 20px 32px; text-align: center; }\n  .voet img { height: 34px; display: block; margin: 0 auto 6px; }\n  .voet p { margin: 0; font-size: 12px; color: #56606B; }\n  header { position: relative; }\n  .taal { position: absolute; top: 14px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #0F766E; color: #fff; }\n  .logos { padding-right: 140px; }\n</style>\n</head>\n<body data-loc=\"<?= locId ?>\">\n<? if (!geldig) { ?>\n  <main class=\"klaar\">\n    <h1>Deze QR-code is niet meer geldig</h1>\n    <p class=\"sub\">Laat het weten aan het cleaning-team.</p>\n    <h1 style=\"margin-top:28px\">Ce code QR n'est plus valable</h1>\n    <p class=\"sub\">Veuillez prévenir l'équipe de nettoyage.</p>\n    <h1 style=\"margin-top:28px\">This QR code is no longer valid</h1>\n    <p class=\"sub\">Please let the cleaning team know.</p>\n  </main>\n<? } else { ?>\n  <header>\n    <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n      <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n      <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n      <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n    </div>\n    <? if (logos.length) { ?>\n      <div class=\"logos\"><? for (var j = 0; j < logos.length; j++) { ?><img src=\"<?= logos[j] ?>\" alt=\"\"><? } ?></div>\n    <? } ?>\n    <p class=\"soort\" data-t=\"soort_<?= soortKey ?>\"><?= soortTitel ?></p>\n    <p class=\"sub\" data-t=\"gescand\">Je scande de QR-code van</p>\n    <h1><?= locNaam ?></h1>\n  </header>\n\n  <? if (alGemeld.length) { ?>\n  <main id=\"gemeld\">\n    <div class=\"algemeld\">\n      <h2 data-t=\"algemeld\">Er is hier al iets gemeld</h2>\n      <p data-t=\"opdehoogte\">Het cleaning-team is op de hoogte en komt het oplossen:</p>\n      <ul id=\"gemeld-lijst\"></ul>\n      <p data-t=\"nietopnieuw\">Je hoeft dit niet opnieuw te melden. Bedankt!</p>\n      <button type=\"button\" onclick=\"verderMelden()\" data-t=\"iets_anders_melden\">Ik wil iets anders melden</button>\n    </div>\n  </main>\n  <? } ?>\n  <main id=\"formulier\"<?= alGemeld.length ? ' hidden' : '' ?>>\n    <h2 data-t=\"hoe\">Hoe vind je het hier?</h2>\n    <div class=\"faces\">\n      <button type=\"button\" class=\"face blij\" id=\"b-blij\" onclick=\"kies('Blij')\">\n        <svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><circle cx=\"23\" cy=\"26\" r=\"4\" fill=\"#fff\"/><circle cx=\"41\" cy=\"26\" r=\"4\" fill=\"#fff\"/><path d=\"M19 38c4 8 22 8 26 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\"/></svg>\n        <span data-t=\"inorde\">Alles in orde</span>\n      </button>\n      <button type=\"button\" class=\"face prob\" id=\"b-prob\" onclick=\"kies('Probleem')\">\n        <svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#E8590C\"/><circle cx=\"23\" cy=\"26\" r=\"4\" fill=\"#fff\"/><circle cx=\"41\" cy=\"26\" r=\"4\" fill=\"#fff\"/><path d=\"M20 46c4-8 20-8 24 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\"/></svg>\n        <span data-t=\"probleem\">Er is een probleem</span>\n      </button>\n    </div>\n\n    <section id=\"s-blij\" hidden>\n      <p class=\"ok\" data-t=\"fijn\">Fijn om te horen, bedankt!</p>\n      <label><span data-t=\"positief\">Iets positiefs kwijt? (niet verplicht)</span>\n        <textarea id=\"opm-blij\" rows=\"2\" maxlength=\"500\" data-ph=\"ph_blij\" placeholder=\"Bv. altijd netjes, goed bezig!\"></textarea>\n      </label>\n    </section>\n\n    <section id=\"s-prob\" hidden>\n      <p class=\"vraag\" data-t=\"wat\">Wat is er aan de hand?</p>\n      <div class=\"chips\">\n        <? for (var i = 0; i < problemen.length; i++) { ?>\n          <button type=\"button\" class=\"chip<?= i === problemen.length - 1 && problemen.length % 2 === 1 ? ' breed' : '' ?>\"\n                  data-p=\"<?= problemen[i] ?>\" onclick=\"kiesProbleem(this)\"><span class=\"pt\"><?= problemen[i] ?></span></button>\n        <? } ?>\n      </div>\n      <label><span data-t=\"opmerking\">Opmerking (niet verplicht)</span>\n        <textarea id=\"opm-prob\" rows=\"2\" maxlength=\"500\" data-ph=\"ph_prob\" placeholder=\"Bv. ook de vuilbak zit vol\"></textarea>\n      </label>\n    </section>\n\n    <section id=\"s-pers\" hidden>\n      <div class=\"twee\">\n        <label><span data-t=\"naam\">Je naam *</span><input id=\"naam\" maxlength=\"80\" data-ph=\"verplicht_ph\" placeholder=\"Verplicht\" autocomplete=\"name\" oninput=\"bijwerken()\"></label>\n        <label><span data-t=\"nr\">Intern nr</span><input id=\"nr\" maxlength=\"30\" data-ph=\"nietverplicht\" placeholder=\"Niet verplicht\" inputmode=\"numeric\"></label>\n      </div>\n      <p class=\"uitleg-naam\" data-t=\"naam_uitleg\">Je naam is verplicht, zodat we weten bij wie we terechtkunnen met vragen over je melding.</p>\n      <label><span data-t=\"tel\">GSM of intern telefoonnr, zodat we je kunnen bellen</span>\n        <input id=\"tel\" type=\"tel\" maxlength=\"30\" placeholder=\"Niet verplicht\" data-ph=\"nietverplicht\" autocomplete=\"tel\">\n      </label>\n    </section>\n\n    <p class=\"fout\" id=\"fout\"></p>\n    <button type=\"button\" class=\"send\" id=\"send\" disabled onclick=\"verstuur()\" data-t=\"versturen\">Versturen</button>\n    <p class=\"klein\" data-t=\"verplicht\">Velden met * zijn verplicht · geen app of login nodig</p>\n  </main>\n\n  <main id=\"klaar\" class=\"klaar\" hidden>\n    <svg width=\"88\" height=\"88\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><path d=\"M19 33l9 9 17-19\" fill=\"none\" stroke=\"#fff\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>\n    <h1 data-t=\"bedankt\">Bedankt!</h1>\n    <p class=\"sub\" id=\"klaar-tekst\" data-t=\"ontvangen\">Je melding is goed ontvangen.</p>\n  </main>\n\n  <footer class=\"voet\">\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n    <p data-t=\"voet\">Je melding gaat rechtstreeks naar het Sodexo cleaning-team</p>\n    <p class=\"privacy\"><a id=\"privacy-link\" href=\"<?= privacyUrl ?>\" data-basis=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\" data-t=\"privacy\">Privacyverklaring</a></p>\n  </footer>\n\n  <script>\n    var soort = null, probleem = null;\n    var AL = <?!= alGemeldJson ?>;\n    function $(id) { return document.getElementById(id); }\n\n    /* ---------- Twee talen: Nederlands en Frans ---------- */\n    var TXT = {\n      nl: {\n        soort_Sanitair: 'Sanitair blok', soort_Vergaderzaal: 'Vergaderzaal', soort_Bureau: 'Bureau',\n        gescand: 'Je scande de QR-code van', algemeld: 'Er is hier al iets gemeld',\n        opdehoogte: 'Het cleaning-team is op de hoogte en komt het oplossen:',\n        nietopnieuw: 'Je hoeft dit niet opnieuw te melden. Bedankt!', iets_anders_melden: 'Ik wil iets anders melden',\n        hoe: 'Hoe vind je het hier?', inorde: 'Alles in orde', probleem: 'Er is een probleem',\n        fijn: 'Fijn om te horen, bedankt!', positief: 'Iets positiefs kwijt? (niet verplicht)', ph_blij: 'Bv. altijd netjes, goed bezig!',\n        wat: 'Wat is er aan de hand?', opmerking: 'Opmerking (niet verplicht)', ph_prob: 'Bv. ook de vuilbak zit vol',\n        naam_uitleg: 'Je naam is verplicht, zodat we weten bij wie we terechtkunnen met vragen over je melding.', privacy: 'Privacyverklaring',\n        naam: 'Je naam *', verplicht_ph: 'Verplicht', nr: 'Intern nr', nietverplicht: 'Niet verplicht',\n        tel: 'GSM of intern telefoonnr, zodat we je kunnen bellen', versturen: 'Versturen',\n        verplicht: 'Velden met * zijn verplicht · geen app of login nodig',\n        bedankt: 'Bedankt!', ontvangen: 'Je melding is goed ontvangen.', bezig: 'Je melding wordt verstuurd…',\n        dubbel: 'Dit probleem is al gemeld en we zijn ermee bezig. Bedankt!',\n        voet: 'Je melding gaat rechtstreeks naar het Sodexo cleaning-team',\n        beschrijf: 'Beschrijf kort wat er aan de hand is.', mislukt: 'Versturen mislukt, probeer opnieuw.',\n        algemeld_kort: 'al gemeld', min: ' min geleden', uur: ' u geleden', dag: ' d geleden'\n      },\n      fr: {\n        soort_Sanitair: 'Bloc sanitaire', soort_Vergaderzaal: 'Salle de réunion', soort_Bureau: 'Bureau',\n        gescand: 'Vous avez scanné le code QR de', algemeld: 'Un problème a déjà été signalé ici',\n        opdehoogte: \"L'équipe de nettoyage est au courant et va le résoudre :\",\n        nietopnieuw: 'Inutile de le signaler à nouveau. Merci !', iets_anders_melden: 'Je veux signaler autre chose',\n        hoe: \"Comment trouvez-vous l'endroit ?\", inorde: 'Tout est en ordre', probleem: 'Il y a un problème',\n        fijn: 'Ravi de l\\'entendre, merci !', positief: 'Un mot positif ? (facultatif)', ph_blij: 'Ex. toujours propre, bon travail !',\n        wat: 'Quel est le problème ?', opmerking: 'Remarque (facultatif)', ph_prob: 'Ex. la poubelle est aussi pleine',\n        naam_uitleg: 'Votre nom est obligatoire, pour que nous sachions à qui nous adresser en cas de question sur votre signalement.', privacy: 'Déclaration de confidentialité',\n        naam: 'Votre nom *', verplicht_ph: 'Obligatoire', nr: 'N° interne', nietverplicht: 'Facultatif',\n        tel: 'GSM ou n° de téléphone interne, pour pouvoir vous rappeler', versturen: 'Envoyer',\n        verplicht: 'Les champs marqués * sont obligatoires · pas d\\'app ni de connexion nécessaire',\n        bedankt: 'Merci !', ontvangen: 'Votre signalement a bien été reçu.', bezig: 'Envoi de votre signalement…',\n        dubbel: 'Ce problème a déjà été signalé et nous nous en occupons. Merci !',\n        voet: \"Votre signalement est envoyé directement à l'équipe de nettoyage Sodexo\",\n        beschrijf: 'Décrivez brièvement le problème.', mislukt: \"L'envoi a échoué, veuillez réessayer.\",\n        algemeld_kort: 'déjà signalé', min: ' min', uur: ' h', dag: ' j', geleden_voor: 'il y a '\n      },\n      en: {\n        soort_Sanitair: 'Restroom', soort_Vergaderzaal: 'Meeting room', soort_Bureau: 'Office',\n        gescand: 'You scanned the QR code of', algemeld: 'Something has already been reported here',\n        opdehoogte: 'The cleaning team knows about it and will fix it:',\n        nietopnieuw: 'No need to report it again. Thank you!', iets_anders_melden: 'I want to report something else',\n        hoe: 'How do you find it here?', inorde: 'All good', probleem: 'There is a problem',\n        fijn: 'Glad to hear it, thank you!', positief: 'Anything positive to share? (optional)', ph_blij: 'E.g. always clean, great job!',\n        wat: \"What's wrong?\", opmerking: 'Comment (optional)', ph_prob: 'E.g. the bin is full too',\n        naam_uitleg: 'Your name is required so we know whom to contact with questions about your report.', privacy: 'Privacy statement',\n        naam: 'Your name *', verplicht_ph: 'Required', nr: 'Staff no.', nietverplicht: 'Optional',\n        tel: 'Mobile or internal phone no., so we can call you', versturen: 'Send',\n        verplicht: 'Fields marked * are required · no app or login needed',\n        bedankt: 'Thank you!', ontvangen: 'Your report has been received.', bezig: 'Sending your report…',\n        dubbel: 'This problem has already been reported and we are on it. Thank you!',\n        voet: 'Your report goes straight to the Sodexo cleaning team',\n        beschrijf: 'Briefly describe the problem.', mislukt: 'Sending failed, please try again.',\n        algemeld_kort: 'already reported', min: ' min ago', uur: ' h ago', dag: ' d ago'\n      }\n    };\n    // Standaardkeuzes vertalen; zelf toegevoegde keuzes blijven zoals ze getypt zijn\n    var KEUZES_FR = {\n      'Zeep op': 'Plus de savon', 'Handdoekrol op': \"Plus d'essuie-mains\", 'WC-papier op': 'Plus de papier toilette',\n      'Vuil': 'Sale', 'Iets anders': 'Autre chose', 'Niet opgeruimd': 'Pas rangé', 'Vuilbak vol': 'Poubelle pleine',\n      'Tafel niet proper': 'Table pas propre', 'Vloer vuil': 'Sol sale', 'Bureau stoffig': 'Bureau poussiéreux',\n      'Ramen vuil': 'Fenêtres sales', 'Toilet verstopt': 'Toilette bouchée', 'Lavabo verstopt': 'Lavabo bouché',\n      'Lek': 'Fuite', 'Geurhinder': 'Mauvaise odeur'\n    };\n    var KEUZES_EN = {\n      'Zeep op': 'Out of soap', 'Handdoekrol op': 'Out of paper towels', 'WC-papier op': 'Out of toilet paper',\n      'Vuil': 'Dirty', 'Iets anders': 'Something else', 'Niet opgeruimd': 'Not tidied up', 'Vuilbak vol': 'Bin full',\n      'Tafel niet proper': 'Table not clean', 'Vloer vuil': 'Floor dirty', 'Bureau stoffig': 'Desk dusty',\n      'Ramen vuil': 'Windows dirty', 'Toilet verstopt': 'Toilet blocked', 'Lavabo verstopt': 'Sink blocked',\n      'Lek': 'Leak', 'Geurhinder': 'Bad smell'\n    };\n    var FOUT_EN = {\n      'Vul je naam in.': 'Please enter your name.', 'Kies wat er aan de hand is.': \"Choose what's wrong.\",\n      'Beschrijf kort wat er aan de hand is.': 'Briefly describe the problem.',\n      'Deze QR-code is niet meer geldig.': 'This QR code is no longer valid.'\n    };\n    // Foutmeldingen van de server\n    var FOUT_FR = {\n      'Vul je naam in.': 'Veuillez indiquer votre nom.', 'Kies wat er aan de hand is.': 'Choisissez le problème.',\n      'Beschrijf kort wat er aan de hand is.': 'Décrivez brièvement le problème.',\n      'Deze QR-code is niet meer geldig.': \"Ce code QR n'est plus valable.\"\n    };\n    var taal = '';\n    try { taal = localStorage.getItem('taal') || ''; } catch (e) { }\n    if (!TXT[taal]) taal = /^fr/i.test(navigator.language || '') ? 'fr' : (/^en/i.test(navigator.language || '') ? 'en' : 'nl');\n    function T(k) { return (TXT[taal] && TXT[taal][k]) || TXT.nl[k] || ''; }\n    function keuze(p) { var d = taal === 'fr' ? KEUZES_FR : (taal === 'en' ? KEUZES_EN : {}); return d[p] || p; }\n    function fout(m) { m = String(m || '').replace(/^Error:\\s*/, ''); var d = taal === 'fr' ? FOUT_FR : (taal === 'en' ? FOUT_EN : {}); return d[m] || m; }\n    function zetTaal(t) {\n      taal = t;\n      try { localStorage.setItem('taal', t); } catch (e) { }\n      document.documentElement.lang = t;\n      document.title = { nl: 'Melding', fr: 'Signalement', en: 'Report' }[t] + ' – Cleaning';\n      var pl = document.getElementById('privacy-link'); if (pl) pl.href = pl.getAttribute('data-basis') + '&taal=' + t;\n      $('t-nl').classList.toggle('aan', t === 'nl');\n      $('t-fr').classList.toggle('aan', t === 'fr');\n      $('t-en').classList.toggle('aan', t === 'en');\n      var a = document.querySelectorAll('[data-t]');\n      for (var i = 0; i < a.length; i++) { var w = T(a[i].getAttribute('data-t')); if (w) a[i].textContent = w; }\n      var b = document.querySelectorAll('[data-ph]');\n      for (var j = 0; j < b.length; j++) b[j].placeholder = T(b[j].getAttribute('data-ph'));\n      var c = document.querySelectorAll('.chip');\n      for (var k = 0; k < c.length; k++) {\n        c[k].querySelector('.pt').textContent = keuze(c[k].getAttribute('data-p'));\n        var kl = c[k].querySelector('.klein2'); if (kl) kl.textContent = T('algemeld_kort');\n      }\n      if ($('gemeld-lijst')) tekenGemeld();\n      if ($('fout').textContent) $('fout').textContent = '';\n    }\n\n    function geleden(ms) {\n      var m = Math.max(1, Math.round((Date.now() - ms) / 60000));\n      var s = m < 60 ? m + T('min') : (m < 1440 ? Math.round(m / 60) + T('uur') : Math.round(m / 1440) + T('dag'));\n      return (TXT[taal].geleden_voor || '') + s;\n    }\n    function tekenGemeld() {\n      $('gemeld-lijst').innerHTML = '';\n      AL.forEach(function (a) {\n        var li = document.createElement('li');\n        li.textContent = keuze(a.probleem) + ' ';\n        var sp = document.createElement('span'); sp.textContent = '(' + geleden(a.tijd) + ')'; li.appendChild(sp);\n        $('gemeld-lijst').appendChild(li);\n      });\n    }\n    if (AL.length && $('gemeld-lijst')) {\n      // vakken van al gemelde problemen markeren\n      var chips = document.querySelectorAll('.chip');\n      for (var c = 0; c < chips.length; c++) {\n        var p = chips[c].getAttribute('data-p');\n        if (p !== 'Iets anders' && AL.some(function (a) { return a.probleem === p; })) {\n          chips[c].classList.add('gemeld');\n          var k = document.createElement('span'); k.className = 'klein2'; k.textContent = T('algemeld_kort'); chips[c].appendChild(k);\n        }\n      }\n    }\n    zetTaal(taal);\n\n    function verderMelden() { $('gemeld').hidden = true; $('formulier').hidden = false; window.scrollTo(0, 0); }\n\n    function kies(s) {\n      soort = s;\n      $('b-blij').classList.toggle('on', s === 'Blij');\n      $('b-prob').classList.toggle('on', s === 'Probleem');\n      $('s-blij').hidden = s !== 'Blij';\n      $('s-prob').hidden = s !== 'Probleem';\n      $('s-pers').hidden = false;\n      bijwerken();\n    }\n\n    function kiesProbleem(el) {\n      probleem = el.getAttribute('data-p');\n      var chips = document.querySelectorAll('.chip');\n      for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('on', chips[i] === el);\n      bijwerken();\n    }\n\n    function bijwerken() {\n      var naamOk = $('naam') && $('naam').value.trim().length > 0;\n      $('send').disabled = !naamOk || !(soort === 'Blij' || (soort === 'Probleem' && probleem));\n      $('fout').textContent = '';\n    }\n\n    function verstuur() {\n      var knop = $('send');\n      var opm = soort === 'Blij' ? $('opm-blij').value : $('opm-prob').value;\n      if (soort === 'Probleem' && probleem === 'Iets anders' && !opm.trim()) {\n        $('fout').textContent = T('beschrijf');\n        return;\n      }\n      knop.disabled = true;\n      // Meteen bedanken; het versturen loopt op de achtergrond verder\n      $('klaar-tekst').textContent = T('bezig');\n      $('formulier').hidden = true;\n      $('klaar').hidden = false;\n      window.scrollTo(0, 0);\n      google.script.run\n        .withSuccessHandler(function (res) {\n          $('klaar-tekst').textContent = T((res && res.dubbel) ? 'dubbel' : 'ontvangen');\n        })\n        .withFailureHandler(function (e) {\n          $('klaar').hidden = true;\n          $('formulier').hidden = false;\n          $('fout').textContent = (e && e.message) ? fout(e.message) : T('mislukt');\n          knop.disabled = false;\n          knop.textContent = T('versturen');\n        })\n        .verstuurMelding({\n          locId: document.body.getAttribute('data-loc'),\n          soort: soort,\n          probleem: soort === 'Probleem' ? probleem : '',\n          opmerking: soort === 'Blij' ? $('opm-blij').value : $('opm-prob').value,\n          naam: $('naam').value,\n          nr: $('nr').value,\n          tel: $('tel').value,\n          taal: taal\n        });\n    }\n  </script>\n<? } ?>\n</body>\n</html>\n";
var OVERZICHT_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n* { box-sizing: border-box; }\nbody { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\nheader { background: #fff; padding: 18px 20px 14px; border-top: 6px solid #0B6E78; border-bottom: 1px solid #E3E6EA; }\nheader img { height: 30px; display: block; margin-bottom: 8px; }\nh1 { margin: 0; font-size: 22px; }\n.sub { margin: 4px 0 0; font-size: 13px; color: #56606B; }\nmain { padding: 14px 16px 32px; max-width: 560px; margin: 0 auto; }\nlabel { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\ninput { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-size: 16px; font-family: inherit; width: 100%; height: 48px; }\n.tellers { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin: 14px 0 4px; }\n.tel { background: #fff; border-radius: 14px; padding: 10px; text-align: center; }\n.tel b { display: block; font-size: 24px; }\n.tel span { font-size: 12px; color: #56606B; }\nh2 { font-size: 16px; margin: 20px 0 8px; }\n.kaart { background: #fff; border-radius: 14px; padding: 12px 14px; margin-bottom: 8px; border-left: 5px solid #E8590C; }\n.kaart.ok { border-left-color: #22A06B; background: #F0FBF5; }\n.kaart.blij { border-left-color: #0EA5E9; }\n.rij { display: flex; justify-content: space-between; gap: 8px; }\n.prob { font-weight: 700; font-size: 16px; }\n.tijd { font-size: 12px; color: #56606B; white-space: nowrap; }\n.loc { font-size: 14px; margin-top: 2px; }\n.klein { font-size: 13px; color: #56606B; margin-top: 2px; }\n.door { font-size: 13px; color: #1B6B4A; font-weight: 600; margin-top: 2px; }\n.knop { margin-top: 10px; width: 100%; height: 46px; border: none; border-radius: 12px; background: #22A06B; color: #fff; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n.knop:disabled { background: #9AA3AD; }\n.leeg { color: #56606B; text-align: center; padding: 14px 0; margin: 0; }\n.fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 8px 0 0; font-size: 14px; }\n.vernieuw { display: block; margin: 18px auto 0; background: none; border: 1px solid #0B6E78; color: #0B6E78; border-radius: 10px; height: 40px; padding: 0 16px; font: inherit; font-weight: 600; cursor: pointer; }\n.voet { text-align: center; font-size: 12px; color: #56606B; margin-top: 10px; }\n.voet a { color: #56606B; }\nheader { position: relative; }\n.taal { position: absolute; top: 14px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n.taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n.taal button.aan { background: #0B6E78; color: #fff; }\n</style>\n</head>\n<body data-site=\"<?= site ?>\">\n<header>\n  <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\"><button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button><button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button><button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button></div>\n  <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\"><h1 data-t=\"titel\">Meldingen</h1><p class=\"sub\"><?= siteNaam ?></p><p class=\"sub\" id=\"bijgewerkt\">Laden…</p>\n</header>\n<main>\n  <label><span data-t=\"naam\">Je naam (wordt bewaard op deze gsm)</span><input id=\"naam\" maxlength=\"80\" data-ph=\"naam_ph\" placeholder=\"Voornaam en naam\" autocomplete=\"name\"></label>\n  <p class=\"klein\" data-t=\"naam_uitleg\">Je naam is verplicht om een melding op opgelost te zetten, zodat we weten wie het gedaan heeft.</p>\n  <p class=\"fout\" id=\"fout\"></p>\n  <div class=\"tellers\"><div class=\"tel\"><b id=\"t-open\">–</b><span data-t=\"t_open\">open</span></div><div class=\"tel\"><b id=\"t-ok\">–</b><span data-t=\"t_ok\">vandaag opgelost</span></div><div class=\"tel\"><b id=\"t-blij\">–</b><span data-t=\"t_blij\">tevreden</span></div></div>\n  <h2 data-t=\"h_open\">Open meldingen</h2><div id=\"open\"></div>\n  <h2 data-t=\"h_ok\">Vandaag opgelost</h2><div id=\"ok\"></div>\n  <h2 data-t=\"h_blij\">Complimenten vandaag</h2><div id=\"blij\"></div>\n  <button type=\"button\" class=\"vernieuw\" onclick=\"laad()\" data-t=\"vernieuwen\">Vernieuwen</button>\n  <p class=\"voet\" data-t=\"voet\">Vernieuwt vanzelf elke minuut</p>\n  <p class=\"voet\"><a id=\"privacy-link\" href=\"<?= privacyUrl ?>\" data-basis=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\" data-t=\"privacy\">Privacyverklaring</a></p>\n</main>\n<script>\nfunction $(id) { return document.getElementById(id); }\n/* ---------- Drie talen: Nederlands, Frans en Engels ---------- */\nvar TXT = {\n  nl: { naam_uitleg: \"Je naam is verplicht om een melding op opgelost te zetten, zodat we weten wie het gedaan heeft.\", privacy: \"Privacyverklaring\",\n    titel: \"Meldingen\", naam: \"Je naam (wordt bewaard op deze gsm)\", naam_ph: \"Voornaam en naam\",\n    t_open: \"open\", t_ok: \"vandaag opgelost\", t_blij: \"tevreden\",\n    h_open: \"Open meldingen\", h_ok: \"Vandaag opgelost\", h_blij: \"Complimenten vandaag\",\n    vernieuwen: \"Vernieuwen\", voet: \"Vernieuwt vanzelf elke minuut\", laden: \"Laden…\",\n    leeg_open: \"Niets open. Alles is in orde!\", leeg_ok: \"Nog niets opgelost vandaag.\", leeg_blij: \"Nog geen complimenten vandaag.\",\n    probleem: \"Probleem\", gemeld: \"Gemeld door {n} om {u}\", opgelost: \"✓ Opgelost\", opgelost_door: \"✓ Opgelost door {n}\",\n    inorde: \"Alles in orde 😊\", bijgewerkt: \"Bijgewerkt om {u}\", mislukt_laden: \"Laden mislukt, probeer opnieuw.\",\n    naam_eerst: \"Vul eerst je naam in, bovenaan.\", bezig: \"Bezig…\", al: \"Deze melding was al opgelost door {n}.\",\n    iemand: \"iemand anders\", mislukt: \"Opslaan mislukt, probeer opnieuw.\",\n    nu: \"net nu\", min: \"{x} min geleden\", uur: \"{x} u geleden\", dag: \"{x} d geleden\" },\n  fr: { naam_uitleg: \"Votre nom est obligatoire pour marquer un signalement comme résolu, afin de savoir qui l'a fait.\", privacy: \"Déclaration de confidentialité\",\n    titel: \"Signalements\", naam: \"Votre nom (enregistré sur ce GSM)\", naam_ph: \"Prénom et nom\",\n    t_open: \"ouverts\", t_ok: \"résolus aujourd'hui\", t_blij: \"satisfaits\",\n    h_open: \"Signalements ouverts\", h_ok: \"Résolus aujourd'hui\", h_blij: \"Compliments du jour\",\n    vernieuwen: \"Actualiser\", voet: \"S'actualise automatiquement chaque minute\", laden: \"Chargement…\",\n    leeg_open: \"Rien d'ouvert. Tout est en ordre !\", leeg_ok: \"Rien de résolu aujourd'hui.\", leeg_blij: \"Pas encore de compliments aujourd'hui.\",\n    probleem: \"Problème\", gemeld: \"Signalé par {n} à {u}\", opgelost: \"✓ Résolu\", opgelost_door: \"✓ Résolu par {n}\",\n    inorde: \"Tout est en ordre 😊\", bijgewerkt: \"Mis à jour à {u}\", mislukt_laden: \"Échec du chargement, veuillez réessayer.\",\n    naam_eerst: \"Indiquez d'abord votre nom, en haut.\", bezig: \"En cours…\", al: \"Ce signalement a déjà été résolu par {n}.\",\n    iemand: \"quelqu'un d'autre\", mislukt: \"Échec de l'enregistrement, veuillez réessayer.\",\n    nu: \"à l'instant\", min: \"il y a {x} min\", uur: \"il y a {x} h\", dag: \"il y a {x} j\" },\n  en: { naam_uitleg: \"Your name is required to mark a report as solved, so we know who did it.\", privacy: \"Privacy statement\",\n    titel: \"Reports\", naam: \"Your name (saved on this phone)\", naam_ph: \"First and last name\",\n    t_open: \"open\", t_ok: \"solved today\", t_blij: \"satisfied\",\n    h_open: \"Open reports\", h_ok: \"Solved today\", h_blij: \"Compliments today\",\n    vernieuwen: \"Refresh\", voet: \"Refreshes automatically every minute\", laden: \"Loading…\",\n    leeg_open: \"Nothing open. All good!\", leeg_ok: \"Nothing solved yet today.\", leeg_blij: \"No compliments yet today.\",\n    probleem: \"Problem\", gemeld: \"Reported by {n} at {u}\", opgelost: \"✓ Solved\", opgelost_door: \"✓ Solved by {n}\",\n    inorde: \"All good 😊\", bijgewerkt: \"Updated at {u}\", mislukt_laden: \"Loading failed, please try again.\",\n    naam_eerst: \"Please enter your name first, at the top.\", bezig: \"Working…\", al: \"This report was already solved by {n}.\",\n    iemand: \"someone else\", mislukt: \"Saving failed, please try again.\",\n    nu: \"just now\", min: \"{x} min ago\", uur: \"{x} h ago\", dag: \"{x} d ago\" }\n};\n/* Standaardkeuzes vertalen; zelf toegevoegde keuzes blijven zoals ze getypt zijn */\nvar KEUZES = {\n  fr: { \"Zeep op\": \"Plus de savon\", \"Handdoekrol op\": \"Plus d'essuie-mains\", \"WC-papier op\": \"Plus de papier toilette\",\n    \"Vuil\": \"Sale\", \"Iets anders\": \"Autre chose\", \"Niet opgeruimd\": \"Pas rangé\", \"Vuilbak vol\": \"Poubelle pleine\",\n    \"Tafel niet proper\": \"Table pas propre\", \"Vloer vuil\": \"Sol sale\", \"Bureau stoffig\": \"Bureau poussiéreux\", \"Ramen vuil\": \"Fenêtres sales\" },\n  en: { \"Zeep op\": \"Out of soap\", \"Handdoekrol op\": \"Out of paper towels\", \"WC-papier op\": \"Out of toilet paper\",\n    \"Vuil\": \"Dirty\", \"Iets anders\": \"Something else\", \"Niet opgeruimd\": \"Not tidied up\", \"Vuilbak vol\": \"Bin full\",\n    \"Tafel niet proper\": \"Table not clean\", \"Vloer vuil\": \"Floor dirty\", \"Bureau stoffig\": \"Desk dusty\", \"Ramen vuil\": \"Windows dirty\" }\n};\nvar FOUTEN = {\n  fr: { \"Vul eerst je naam in.\": \"Indiquez d'abord votre nom.\", \"Deze melding bestaat niet meer.\": \"Ce signalement n'existe plus.\" },\n  en: { \"Vul eerst je naam in.\": \"Please enter your name first.\", \"Deze melding bestaat niet meer.\": \"This report no longer exists.\" }\n};\nvar taal = \"\";\ntry { taal = localStorage.getItem(\"kuisTaal\") || \"\"; } catch (e) { }\nif (!TXT[taal]) { var nl_ = (navigator.language || \"\").toLowerCase(); taal = /^fr/.test(nl_) ? \"fr\" : /^en/.test(nl_) ? \"en\" : \"nl\"; }\nfunction T(k, n, u, x) { return ((TXT[taal] && TXT[taal][k]) || TXT.nl[k] || \"\").replace(\"{n}\", n == null ? \"\" : n).replace(\"{u}\", u == null ? \"\" : u).replace(\"{x}\", x == null ? \"\" : x); }\nfunction keuze(p) { return (KEUZES[taal] && KEUZES[taal][p]) || p; }\nvar laatste = null;\nfunction zetTaal(t) {\n  taal = t;\n  try { localStorage.setItem(\"kuisTaal\", t); } catch (e) { }\n  document.documentElement.lang = t;\n  document.title = T(\"titel\") + \" – Cleaning\";\n  [\"nl\", \"fr\", \"en\"].forEach(function (x) { $(\"t-\" + x).classList.toggle(\"aan\", x === t); });\n  var pl = document.getElementById('privacy-link'); if (pl) pl.href = pl.getAttribute('data-basis') + '&taal=' + t;\n  var a = document.querySelectorAll(\"[data-t]\");\n  for (var i = 0; i < a.length; i++) a[i].textContent = T(a[i].getAttribute(\"data-t\"));\n  var b = document.querySelectorAll(\"[data-ph]\");\n  for (var j = 0; j < b.length; j++) b[j].placeholder = T(b[j].getAttribute(\"data-ph\"));\n  $(\"fout\").textContent = \"\";\n  if (laatste) toon(laatste); else $(\"bijgewerkt\").textContent = T(\"laden\");\n}\nfunction uur(ms) { var d = new Date(ms); return (\"0\" + d.getHours()).slice(-2) + \":\" + (\"0\" + d.getMinutes()).slice(-2); }\nfunction geleden(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 1 ? T(\"nu\") : m < 60 ? T(\"min\", 0, 0, m) : m < 1440 ? T(\"uur\", 0, 0, Math.floor(m / 60)) : T(\"dag\", 0, 0, Math.floor(m / 1440)); }\nfunction el(tag, cls, tekst) { var e = document.createElement(tag); if (cls) e.className = cls; if (tekst != null) e.textContent = tekst; return e; }\ntry { $(\"naam\").value = localStorage.getItem(\"kuisNaam\") || \"\"; } catch (e) { }\n$(\"naam\").addEventListener(\"input\", function () { try { localStorage.setItem(\"kuisNaam\", $(\"naam\").value.trim()); } catch (e) { } $(\"fout\").textContent = \"\"; });\nfunction leeg(doel, tekst) { doel.appendChild(el(\"p\", \"leeg\", tekst)); }\nfunction toon(d) {\n  laatste = d;\n  var open = d.meldingen.filter(function (m) { return m.status === \"Open\" && m.soort !== \"Blij\"; }).sort(function (a, b) { return a.tijd - b.tijd; });\n  var ok = d.meldingen.filter(function (m) { return m.status === \"Opgelost\" && m.soort !== \"Blij\"; }).sort(function (a, b) { return b.opgelostOp - a.opgelostOp; });\n  var blij = d.meldingen.filter(function (m) { return m.soort === \"Blij\"; }).sort(function (a, b) { return b.tijd - a.tijd; });\n  $(\"t-open\").textContent = open.length; $(\"t-ok\").textContent = ok.length; $(\"t-blij\").textContent = blij.length;\n  var o = $(\"open\"); o.innerHTML = \"\";\n  if (!open.length) leeg(o, T(\"leeg_open\"));\n  open.forEach(function (m) {\n    var k = el(\"div\", \"kaart\"); var r = el(\"div\", \"rij\");\n    r.appendChild(el(\"div\", \"prob\", m.probleem ? keuze(m.probleem) : T(\"probleem\"))); r.appendChild(el(\"div\", \"tijd\", geleden(m.tijd)));\n    k.appendChild(r); k.appendChild(el(\"div\", \"loc\", m.locatie));\n    if (m.opmerking) k.appendChild(el(\"div\", \"klein\", \"\\u201C\" + m.opmerking + \"\\u201D\"));\n    if (m.naam) k.appendChild(el(\"div\", \"klein\", T(\"gemeld\", m.naam, uur(m.tijd))));\n    var b = el(\"button\", \"knop\", T(\"opgelost\")); b.type = \"button\";\n    b.onclick = function () { oplossen(m, b, k); };\n    k.appendChild(b); o.appendChild(k);\n  });\n  var g = $(\"ok\"); g.innerHTML = \"\";\n  if (!ok.length) leeg(g, T(\"leeg_ok\"));\n  ok.forEach(function (m) {\n    var k = el(\"div\", \"kaart ok\"); var r = el(\"div\", \"rij\");\n    r.appendChild(el(\"div\", \"prob\", m.probleem ? keuze(m.probleem) : T(\"probleem\"))); r.appendChild(el(\"div\", \"tijd\", m.opgelostOp ? uur(m.opgelostOp) : \"\"));\n    k.appendChild(r); k.appendChild(el(\"div\", \"loc\", m.locatie));\n    k.appendChild(el(\"div\", \"door\", T(\"opgelost_door\", m.opgelostDoor || \"?\")));\n    g.appendChild(k);\n  });\n  var c = $(\"blij\"); c.innerHTML = \"\";\n  if (!blij.length) leeg(c, T(\"leeg_blij\"));\n  blij.forEach(function (m) {\n    var k = el(\"div\", \"kaart blij\"); var r = el(\"div\", \"rij\");\n    r.appendChild(el(\"div\", \"prob\", m.opmerking ? \"\\u201C\" + m.opmerking + \"\\u201D\" : T(\"inorde\"))); r.appendChild(el(\"div\", \"tijd\", uur(m.tijd)));\n    k.appendChild(r); k.appendChild(el(\"div\", \"loc\", m.locatie + (m.naam ? \" \\u00B7 \" + m.naam : \"\")));\n    c.appendChild(k);\n  });\n  $(\"bijgewerkt\").textContent = T(\"bijgewerkt\", 0, uur(d.nu));\n}\nfunction laad() {\n  google.script.run.withSuccessHandler(toon)\n    .withFailureHandler(function () { $(\"bijgewerkt\").textContent = T(\"mislukt_laden\"); })\n    .overzichtData(document.body.getAttribute(\"data-site\"));\n}\nfunction oplossen(m, knop, kaart) {\n  var naam = $(\"naam\").value.trim();\n  if (!naam) { $(\"fout\").textContent = T(\"naam_eerst\"); $(\"naam\").focus(); window.scrollTo(0, 0); return; }\n  knop.disabled = true; knop.textContent = T(\"bezig\");\n  google.script.run\n    .withSuccessHandler(function (res) {\n      if (res && res.al) $(\"fout\").textContent = T(\"al\", res.door || T(\"iemand\"));\n      laad();\n    })\n    .withFailureHandler(function (e) {\n      knop.disabled = false; knop.textContent = T(\"opgelost\");\n      var fm = String((e && e.message) || \"\").replace(/^Error:\\s*/, \"\"); $(\"fout\").textContent = fm ? ((FOUTEN[taal] && FOUTEN[taal][fm]) || fm) : T(\"mislukt\");\n    })\n    .oplossenWeb(m.id, naam, document.body.getAttribute(\"data-site\"));\n}\nzetTaal(taal);\nlaad();\nsetInterval(laad, 60000);\n</script>\n</body>\n</html>\n";
var REG_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; }\n  header { background: #fff; padding: 20px 20px 16px; border-top: 6px solid #C62828; border-bottom: 1px solid #E3E6EA; }\n  header img { height: 34px; display: block; margin-bottom: 10px; }\n  .titel { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #C62828; }\n  h1 { margin: 4px 0 0; font-size: 21px; }\n  .sub { margin: 4px 0 0; font-size: 13px; color: #56606B; }\n  main { padding: 18px 20px 28px; max-width: 520px; margin: 0 auto; }\n  label.naam { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }\n  input { border: 1px solid #D5D9DE; border-radius: 12px; padding: 12px; font-size: 16px; font-family: inherit; width: 100%; height: 48px; }\n  h2 { margin: 22px 0 4px; font-size: 15px; }\n  .uitleg { margin: 0 0 10px; font-size: 12px; color: #56606B; }\n  .vakken { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }\n  .vak { min-height: 92px; border-radius: 14px; border: 1px solid #D5D9DE; background: #fff; display: flex; flex-direction: column;\n         align-items: center; justify-content: center; gap: 6px; font-weight: 600; font-size: 13px; font-family: inherit; color: #17202A;\n         cursor: pointer; text-align: center; padding: 8px 4px; position: relative; }\n  .vak .ico { font-size: 28px; line-height: 1; }\n  .vak.on { border: 2px solid #0F766E; background: #F0FDFA; color: #0F766E; }\n  .vak.on::after { content: \"✓\"; position: absolute; top: 6px; right: 8px; width: 20px; height: 20px; border-radius: 50%;\n                   background: #0F766E; color: #fff; font-size: 13px; line-height: 20px; }\n  .fout { color: #B42318; font-weight: 600; min-height: 1em; margin: 14px 0 0; }\n  .send { margin-top: 10px; width: 100%; height: 54px; border: none; border-radius: 14px; background: #0F766E; color: #fff;\n          font-weight: 600; font-size: 16px; font-family: inherit; cursor: pointer; }\n  .send:disabled { background: #9AA3AD; }\n  .klein { text-align: center; font-size: 12px; color: #56606B; margin: 8px 0 0; }\n  .uitleg-naam { font-size: 12px; color: #56606B; margin: 6px 0 0; }\n  .privacy a { color: #56606B; }\n  .klaar { text-align: center; padding-top: 36px; }\n  .klaar ul { list-style: none; padding: 0; margin: 14px 0 0; font-size: 15px; }\n  .klaar li { margin: 4px 0; }\n  .opnieuw { margin-top: 22px; background: #fff; color: #0F766E; border: 1px solid #0F766E; }\n  [hidden] { display: none !important; }\n  header { position: relative; }\n  .taal { position: absolute; top: 14px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #C62828; color: #fff; }\n</style>\n</head>\n<body data-loc=\"<?= locId ?>\">\n<? if (!geldig) { ?>\n  <main class=\"klaar\">\n    <h1>Deze QR-code is niet meer geldig</h1>\n    <p class=\"sub\">Laat het weten aan je verantwoordelijke.</p>\n    <h1 style=\"margin-top:28px\">Ce code QR n'est plus valable</h1>\n    <p class=\"sub\">Veuillez prévenir votre responsable.</p>\n    <h1 style=\"margin-top:28px\">This QR code is no longer valid</h1>\n    <p class=\"sub\">Please let your supervisor know.</p>\n  </main>\n<? } else { ?>\n  <header>\n    <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n      <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n      <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n      <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n    </div>\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n    <p class=\"titel\" data-t=\"titel\">Registratie Sodexo</p>\n    <h1><?= locNaam ?></h1>\n    <p class=\"sub\" id=\"nu\"></p>\n  </header>\n\n  <main id=\"formulier\">\n    <label class=\"naam\"><span data-t=\"naam\">Je naam *</span>\n      <input id=\"naam\" maxlength=\"80\" data-ph=\"naam_ph\" placeholder=\"Voornaam en naam\" autocomplete=\"name\" oninput=\"bijwerken()\">\n    </label>\n    <p class=\"uitleg-naam\" data-t=\"naam_uitleg\">Je naam is verplicht, zodat we weten wie wat gedaan heeft. Hij wordt ook op deze gsm onthouden.</p>\n\n    <h2 data-t=\"aangevuld\">Aangevuld</h2>\n    <p class=\"uitleg\" data-t=\"uitleg\">Enkel aankruisen indien aangevuld</p>\n    <div class=\"vakken\">\n      <? for (var i = 0; i < taken.length; i++) { if (taken[i].groep !== 'aangevuld') continue; ?>\n        <button type=\"button\" class=\"vak\" data-k=\"<?= taken[i].k ?>\" onclick=\"wissel(this)\"><span class=\"ico\"><?= taken[i].ico ?></span><span class=\"tk\" data-t=\"taak_<?= taken[i].k ?>\"><?= taken[i].kort ?></span></button>\n      <? } ?>\n    </div>\n\n    <h2 data-t=\"gereinigd\">Gereinigd</h2>\n    <div class=\"vakken\">\n      <? for (var i = 0; i < taken.length; i++) { if (taken[i].groep !== 'gereinigd') continue; ?>\n        <button type=\"button\" class=\"vak\" data-k=\"<?= taken[i].k ?>\" onclick=\"wissel(this)\"><span class=\"ico\"><?= taken[i].ico ?></span><span class=\"tk\" data-t=\"taak_<?= taken[i].k ?>\"><?= taken[i].kort ?></span></button>\n      <? } ?>\n    </div>\n\n    <p class=\"fout\" id=\"fout\"></p>\n    <button type=\"button\" class=\"send\" id=\"send\" disabled onclick=\"verstuur()\" data-t=\"registreren\">Registreren</button>\n    <p class=\"klein\" data-t=\"auto\">Datum en uur worden automatisch ingevuld</p>\n    <p class=\"klein privacy\"><a id=\"privacy-link\" href=\"<?= privacyUrl ?>\" data-basis=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\" data-t=\"privacy\">Privacyverklaring</a></p>\n  </main>\n\n  <main id=\"klaar\" class=\"klaar\" hidden>\n    <svg width=\"84\" height=\"84\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"32\" cy=\"32\" r=\"30\" fill=\"#22A06B\"/><path d=\"M19 33l9 9 17-19\" fill=\"none\" stroke=\"#fff\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>\n    <h1 id=\"klaar-titel\">Geregistreerd</h1>\n    <p class=\"sub\" id=\"klaar-tekst\">Bezig met opslaan…</p>\n    <ul id=\"klaar-lijst\"></ul>\n    <button type=\"button\" class=\"send opnieuw\" onclick=\"opnieuw()\" data-t=\"nieuw\">Nieuwe registratie</button>\n  </main>\n\n  <script>\n    function $(id) { return document.getElementById(id); }\n\n    /* ---------- Drie talen: Nederlands, Frans en Engels (opgeslagen wordt altijd in het Nederlands) ---------- */\n    var TXT = {\n      nl: { naam_uitleg: 'Je naam is verplicht, zodat we weten wie wat gedaan heeft. Hij wordt ook op deze gsm onthouden.', privacy: 'Privacyverklaring',\n        titel: 'Registratie Sodexo', naam: 'Je naam *', naam_ph: 'Voornaam en naam', aangevuld: 'Aangevuld',\n        uitleg: 'Enkel aankruisen indien aangevuld', gereinigd: 'Gereinigd', registreren: 'Registreren',\n        auto: 'Datum en uur worden automatisch ingevuld', nieuw: 'Nieuwe registratie',\n        taak_handpapier: 'Handpapier', taak_zeep: 'Zeep', taak_toiletpapier: 'Toiletpapier',\n        taak_sanitair: 'Sanitair / douche', taak_vloer: 'Vloer', taak_wekelijks: '1x per week',\n        om: 'Geregistreerd om {u}', bezig: 'Bezig met opslaan…', bedankt: 'Bedankt, {n}! Goed opgeslagen.',\n        opgelost1: '1 melding op deze plaats staat nu op opgelost.', opgelostN: '{x} meldingen op deze plaats staan nu op opgelost.',\n        mislukt: 'Opslaan mislukt, probeer opnieuw.', locale: 'nl-BE' },\n      fr: { naam_uitleg: 'Votre nom est obligatoire, pour savoir qui a fait quoi. Il est aussi mémorisé sur ce GSM.', privacy: 'Déclaration de confidentialité',\n        titel: 'Enregistrement Sodexo', naam: 'Votre nom *', naam_ph: 'Prénom et nom', aangevuld: 'Réapprovisionné',\n        uitleg: 'Cochez uniquement si réapprovisionné', gereinigd: 'Nettoyé', registreren: 'Enregistrer',\n        auto: \"La date et l'heure sont remplies automatiquement\", nieuw: 'Nouvel enregistrement',\n        taak_handpapier: 'Essuie-mains', taak_zeep: 'Savon', taak_toiletpapier: 'Papier toilette',\n        taak_sanitair: 'Sanitaires / douche', taak_vloer: 'Sol', taak_wekelijks: '1x par semaine',\n        om: 'Enregistré à {u}', bezig: 'Enregistrement en cours…', bedankt: 'Merci, {n} ! Bien enregistré.',\n        opgelost1: '1 signalement à cet endroit est maintenant résolu.', opgelostN: '{x} signalements à cet endroit sont maintenant résolus.',\n        mislukt: \"L'enregistrement a échoué, veuillez réessayer.\", locale: 'fr-BE' },\n      en: { naam_uitleg: 'Your name is required so we know who did what. It is also remembered on this phone.', privacy: 'Privacy statement',\n        titel: 'Sodexo registration', naam: 'Your name *', naam_ph: 'First and last name', aangevuld: 'Refilled',\n        uitleg: 'Only tick if refilled', gereinigd: 'Cleaned', registreren: 'Register',\n        auto: 'Date and time are filled in automatically', nieuw: 'New registration',\n        taak_handpapier: 'Paper towels', taak_zeep: 'Soap', taak_toiletpapier: 'Toilet paper',\n        taak_sanitair: 'Toilets / shower', taak_vloer: 'Floor', taak_wekelijks: 'Weekly',\n        om: 'Registered at {u}', bezig: 'Saving…', bedankt: 'Thank you, {n}! Saved.',\n        opgelost1: '1 report at this location is now marked as solved.', opgelostN: '{x} reports at this location are now marked as solved.',\n        mislukt: 'Saving failed, please try again.', locale: 'en-GB' }\n    };\n    var FOUTEN = {\n      fr: { 'Vul je naam in.': 'Veuillez indiquer votre nom.', 'Deze QR-code is niet meer geldig.': \"Ce code QR n'est plus valable.\" },\n      en: { 'Vul je naam in.': 'Please enter your name.', 'Deze QR-code is niet meer geldig.': 'This QR code is no longer valid.' }\n    };\n    var taal = '';\n    try { taal = localStorage.getItem('taal') || ''; } catch (e) { }\n    if (!TXT[taal]) taal = /^fr/i.test(navigator.language || '') ? 'fr' : (/^en/i.test(navigator.language || '') ? 'en' : 'nl');\n    function T(k, x) { return (TXT[taal][k] || TXT.nl[k] || '').replace('{u}', x).replace('{n}', x).replace('{x}', x); }\n    function zetTaal(t) {\n      taal = t;\n      try { localStorage.setItem('taal', t); } catch (e) { }\n      document.documentElement.lang = t;\n      ['nl', 'fr', 'en'].forEach(function (x) { $('t-' + x).classList.toggle('aan', x === t); });\n      var pl = document.getElementById('privacy-link'); if (pl) pl.href = pl.getAttribute('data-basis') + '&taal=' + t;\n      var a = document.querySelectorAll('[data-t]');\n      for (var i = 0; i < a.length; i++) { var w = T(a[i].getAttribute('data-t')); if (w) a[i].textContent = w; }\n      var b = document.querySelectorAll('[data-ph]');\n      for (var j = 0; j < b.length; j++) b[j].placeholder = T(b[j].getAttribute('data-ph'));\n      $('nu').textContent = datum(new Date()) + ' · ' + tijd(new Date());\n      $('fout').textContent = '';\n    }\n\n    function tijd(d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }\n    function datum(d) { return d.toLocaleDateString(T('locale'), { weekday: 'long', day: 'numeric', month: 'long' }); }\n    zetTaal(taal);\n\n    try { $('naam').value = localStorage.getItem('sodexoNaam') || ''; } catch (e) { }\n\n    function gekozen() {\n      var r = [];\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) r.push(v[i].getAttribute('data-k'));\n      return r;\n    }\n    function wissel(el) { el.classList.toggle('on'); bijwerken(); }\n    function bijwerken() {\n      $('send').disabled = !$('naam').value.trim() || !gekozen().length;\n      $('fout').textContent = '';\n    }\n    bijwerken();\n\n    function verstuur() {\n      var naam = $('naam').value.trim();\n      var taken = gekozen();\n      try { localStorage.setItem('sodexoNaam', naam); } catch (e) { }\n      $('send').disabled = true;\n      var lijst = $('klaar-lijst');\n      lijst.innerHTML = '';\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) {\n        var li = document.createElement('li');\n        li.textContent = '✓ ' + v[i].textContent.trim();\n        lijst.appendChild(li);\n      }\n      $('klaar-titel').textContent = T('om', tijd(new Date()));\n      $('klaar-tekst').textContent = T('bezig');\n      $('formulier').hidden = true;\n      $('klaar').hidden = false;\n      window.scrollTo(0, 0);\n      google.script.run\n        .withSuccessHandler(function (res) {\n          var t = T('bedankt', naam.split(' ')[0]);\n          if (res && res.opgelost) t += ' ' + (res.opgelost === 1 ? T('opgelost1') : T('opgelostN', res.opgelost));\n          $('klaar-tekst').textContent = t;\n        })\n        .withFailureHandler(function (e) {\n          $('klaar').hidden = true;\n          $('formulier').hidden = false;\n          var fm = String((e && e.message) || '').replace(/^Error:\\s*/, ''); $('fout').textContent = fm ? ((FOUTEN[taal] && FOUTEN[taal][fm]) || fm) : T('mislukt');\n          bijwerken();\n        })\n        .verstuurRegistratie({ locId: document.body.getAttribute('data-loc'), naam: naam, taken: taken });\n    }\n\n    function opnieuw() {\n      var v = document.querySelectorAll('.vak.on');\n      for (var i = 0; i < v.length; i++) v[i].classList.remove('on');\n      $('nu').textContent = datum(new Date()) + ' · ' + tijd(new Date());\n      $('klaar').hidden = true;\n      $('formulier').hidden = false;\n      bijwerken();\n    }\n  </script>\n<? } ?>\n</body>\n</html>\n";
var DASH_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F3F5F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; font-size: 14px; }\n  header { background: #0B6E78; color: #fff; padding: 16px 24px; display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }\n  header h1 { margin: 0; font-size: 20px; flex: 1; }\n  header .bij { font-size: 12px; opacity: .85; }\n  header img { height: 30px; background: #fff; border-radius: 6px; padding: 3px 8px; }\n  .balk { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; padding: 14px 24px 0; }\n  .week { display: flex; align-items: center; gap: 6px; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; padding: 3px; }\n  .week b { min-width: 230px; text-align: center; font-size: 15px; }\n  .week button, .nu { height: 32px; border: none; border-radius: 8px; background: #F0F2F4; font: inherit; font-weight: 600; cursor: pointer; padding: 0 12px; }\n  .week button:disabled { opacity: .35; cursor: default; }\n  .nu { background: #0B6E78; color: #fff; height: 38px; }\n  select, input { height: 38px; border: 1px solid #D5D9DE; border-radius: 10px; padding: 0 10px; font: inherit; background: #fff; }\n  input { min-width: 220px; }\n  .wrap { padding: 14px 24px 32px; display: grid; gap: 16px; }\n  .kaart { background: #fff; border-radius: 14px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(0,0,0,.06); overflow-x: auto; }\n  .kaart h2 { margin: 0 0 4px; font-size: 17px; display: flex; align-items: center; gap: 10px; }\n  .kaart .tel { font-size: 13px; color: #56606B; font-weight: 400; }\n  .kaart .uitleg { margin: 0 0 10px; color: #56606B; font-size: 12px; }\n  .stip { width: 12px; height: 12px; border-radius: 50%; display: inline-block; }\n  table { border-collapse: collapse; width: 100%; }\n  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #EEF0F2; vertical-align: top; white-space: nowrap; }\n  th { font-size: 12px; color: #56606B; font-weight: 600; background: #FAFBFC; }\n  td.v, th.v { text-align: center; }\n  td.v { color: #0F766E; font-weight: 700; font-size: 16px; }\n  td.lang { white-space: normal; min-width: 180px; }\n  tr.dag td { background: #F6F8F9; font-weight: 700; color: #0B6E78; font-size: 13px; padding-top: 10px; }\n  .pil { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }\n  .open { background: #FFEDD5; color: #9A3412; }\n  .ok { background: #DCFCE7; color: #166534; }\n  .blij { background: #E0F2FE; color: #075985; }\n  .leeg { color: #56606B; padding: 10px 0; margin: 0; }\n  .loginwrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }\n  .login { background: #fff; border-radius: 18px; padding: 28px 26px; width: 100%; max-width: 380px; box-shadow: 0 4px 24px rgba(0,0,0,.08); display: grid; gap: 12px; }\n  .login img { height: 34px; justify-self: center; }\n  .login h2 { margin: 4px 0 0; text-align: center; font-size: 20px; }\n  .login p { margin: 0; text-align: center; color: #56606B; font-size: 13px; }\n  .login input { width: 100%; height: 46px; font-size: 15px; }\n  .login .knop { height: 48px; border: none; border-radius: 12px; background: #0B6E78; color: #fff; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n  .login .knop:disabled { background: #9AA3AD; }\n  .login a { color: #0B6E78; font-size: 13px; text-align: center; cursor: pointer; text-decoration: underline; }\n  .login .fout { color: #B42318; font-weight: 600; font-size: 13px; text-align: center; min-height: 1em; }\n  .wie { font-size: 12px; opacity: .9; }\n  .wie a { color: #fff; cursor: pointer; text-decoration: underline; margin-left: 6px; }\n  [hidden] { display: none !important; }\n  .schakel { display: flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; height: 38px; padding: 0 12px; }\n  .schakel input { position: absolute; opacity: 0; width: 1px; height: 1px; }\n  .schakel .sl { width: 38px; height: 22px; border-radius: 11px; background: #C9CED3; position: relative; transition: background .15s; }\n  .schakel .sl::after { content: \"\"; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: left .15s; }\n  .schakel input:checked + .sl { background: #C62828; }\n  .schakel input:checked + .sl::after { left: 19px; }\n  .schakel input:focus-visible + .sl { outline: 2px solid #0B6E78; outline-offset: 2px; }\n  .tabs { display: flex; gap: 4px; background: #fff; border: 1px solid #D5D9DE; border-radius: 10px; padding: 3px; }\n  .tabs button { height: 32px; border: none; border-radius: 8px; background: transparent; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; color: #56606B; }\n  .tabs button.aan { background: #0B6E78; color: #fff; }\n  .qrgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }\n  .qr { border: 2px solid var(--k); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; background: #fff; }\n  .qr .kop { background: var(--k); color: #fff; font-weight: 700; font-size: 13px; padding: 6px 10px; }\n  .qr canvas { width: 160px; height: 160px; margin: 12px auto 4px; image-rendering: pixelated; }\n  .qr .nm { font-weight: 600; text-align: center; padding: 0 10px; min-height: 36px; }\n  .qr .knoppen { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 10px; }\n  .qr .knoppen button, .qr .knoppen a { height: 34px; border-radius: 8px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; color: #17202A; display: flex; align-items: center; justify-content: center; text-decoration: none; }\n  .qr .knoppen .hoofd { background: var(--k); color: #fff; border-color: var(--k); grid-column: 1 / -1; }\n  .groep { margin: 6px 0 10px; font-size: 16px; display: flex; align-items: center; gap: 8px; }\n  .gekopieerd { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); background: #17202A; color: #fff; padding: 10px 16px; border-radius: 10px; font-weight: 600; }\n  .qr .kop { display: flex; align-items: center; gap: 8px; }\n  .qr .kop input { width: 18px; height: 18px; min-width: 0; padding: 0; accent-color: #fff; margin: 0; flex: none; }\n  .qrbalk { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }\n  .qrbalk button { height: 38px; border-radius: 10px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; }\n  .qrbalk .hoofd { background: #0B6E78; color: #fff; border-color: #0B6E78; }\n  .qr .knoppen .rood { color: #B42318; grid-column: 1 / -1; }\n  .modal { position: fixed; inset: 0; background: rgba(23,32,42,.45); display: flex; align-items: flex-start; justify-content: center; padding: 30px 14px; overflow-y: auto; z-index: 10; }\n  .venster { background: #fff; border-radius: 16px; width: 100%; max-width: 520px; padding: 20px 22px; display: grid; gap: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.2); }\n  .venster h3 { margin: 0; font-size: 18px; }\n  .venster label { font-weight: 600; font-size: 13px; margin-top: 4px; }\n  .venster input { width: 100%; min-width: 0; }\n  .chips { display: flex; flex-wrap: wrap; gap: 6px; }\n  .chips button { height: 34px; border-radius: 999px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-size: 13px; font-weight: 600; padding: 0 14px; cursor: pointer; }\n  .chips button.aan { background: var(--k, #0B6E78); border-color: var(--k, #0B6E78); color: #fff; }\n  .voorbeeld { background: #F3F5F7; border-radius: 10px; padding: 10px 12px; font-weight: 700; }\n  .voorbeeld small { display: block; font-weight: 400; color: #56606B; font-size: 12px; }\n  .vknoppen { display: flex; gap: 8px; justify-content: flex-end; margin-top: 6px; }\n  .vknoppen button { height: 40px; border-radius: 10px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-weight: 600; padding: 0 16px; cursor: pointer; }\n  .vknoppen .hoofd { background: #0B6E78; color: #fff; border-color: #0B6E78; }\n  .vknoppen .weg { background: #B42318; color: #fff; border-color: #B42318; }\n  .vknoppen button:disabled { opacity: .5; cursor: default; }\n  .koppel { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 13px; cursor: pointer; }\n  .koppel input { width: 18px; height: 18px; min-width: 0; padding: 0; accent-color: #C62828; }\n  .naamuitleg { font-size: 12px; color: #56606B; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: -4px; }\n  .naamuitleg button { border: none; background: none; color: #0B6E78; font: inherit; font-weight: 600; text-decoration: underline; cursor: pointer; padding: 0; }\n  .vfout { color: #B42318; font-weight: 600; font-size: 13px; min-height: 1em; }\n  .yp { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-top: 6px; }\n  .yp img { height: 46px; border-radius: 8px; }\n  .yp span, .voet span { font-size: 11px; color: #56606B; text-align: center; }\n  .voet { display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap; padding: 10px 24px 28px; }\n  .voet img { height: 40px; border-radius: 8px; }\n  #afdruk { display: none; }\n  .sitekeuze { font-weight: 700; border-color: #0B6E78; }\n  .sa { color: #fff; font-weight: 700; text-decoration: underline; margin-left: 8px; }\n  tr.r td { background: #FEECEC; } tr.o td { background: #FFF4E5; }\n  .vtel { display: flex; gap: 8px; flex-wrap: wrap; margin: 6px 0 10px; }\n  .vtel span { padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }\n  .vtel .r { background: #FEECEC; color: #B42318; } .vtel .o { background: #FFF4E5; color: #9A3412; } .vtel .g { background: #DCFCE7; color: #166534; }\n  .links a { display: inline-block; margin: 4px 10px 4px 0; color: #0B6E78; font-weight: 600; }\n  @media print {\n    @page { size: A4; margin: 0; }\n    body { background: #fff; }\n    body.drukken > *:not(#afdruk) { display: none !important; }\n    body.drukken #afdruk { display: block; }\n    #afdruk .blad { width: 210mm; height: 297mm; position: relative; page-break-after: always; break-after: page; }\n    #afdruk .blad:last-child { page-break-after: auto; break-after: auto; }\n    #afdruk .lijn { position: absolute; left: 0; right: 0; top: 148.5mm; border-top: 0.3mm dashed #999; }\n    #afdruk img { position: absolute; left: 50%; transform: translateX(-50%); width: 99mm; height: 140mm; }\n    #afdruk img.b1 { top: 4mm; } #afdruk img.b2 { top: 153mm; }\n    header, .balk, .voet { display: none; } .kaart { box-shadow: none; }\n  }\n</style>\n</head>\n<body>\n  <div class=\"loginwrap\" id=\"loginscherm\">\n    <div class=\"login\">\n      <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n      <h2>Cleaning Melding · Dashboard</h2>\n      <p>Log in met je account van de app (e-mail en wachtwoord)</p>\n      <input id=\"email\" type=\"email\" placeholder=\"E-mailadres\" autocomplete=\"username\">\n      <input id=\"ww\" type=\"password\" placeholder=\"Wachtwoord\" autocomplete=\"current-password\" onkeydown=\"if (event.key === 'Enter') login()\">\n      <div class=\"fout\" id=\"loginfout\"></div>\n      <button type=\"button\" class=\"knop\" id=\"loginknop\" onclick=\"login()\">Inloggen</button>\n      <a href=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\">Privacyverklaring</a>\n      <a onclick=\"vergeten()\">Wachtwoord vergeten of log je in de app in met Google?</a>\n      <div class=\"yp\"><img src=\"<?= ypLogo ?>\" alt=\"YP Software Solutions\"><span>Een app van YP Software Solutions</span></div>\n    </div>\n  </div>\n\n  <div id=\"dashboard\" hidden>\n  <header>\n    <h1>Cleaning Melding · Dashboard</h1>\n    <div class=\"bij\" id=\"bij\"></div>\n    <div class=\"wie\"><span id=\"wie\"></span><a class=\"sa\" id=\"salink\" href=\"#\" target=\"_blank\" rel=\"noopener\" hidden>Superadmin</a><a onclick=\"uitloggen()\">Uitloggen</a></div>\n    <img src=\"<?= sodexoLogo ?>\" alt=\"Sodexo\">\n  </header>\n  <div class=\"balk\">\n    <select id=\"site\" class=\"sitekeuze\" onchange=\"kiesSite()\" hidden aria-label=\"Site\"></select>\n    <div class=\"tabs\" id=\"tabs\">\n      <button type=\"button\" id=\"tab-m\" class=\"aan\" onclick=\"toonTab('m')\">Overzicht</button>\n      <button type=\"button\" id=\"tab-q\" onclick=\"toonTab('q')\">QR-codes</button>\n    </div>\n    <div class=\"week\">\n      <button type=\"button\" onclick=\"gaNaar(-7)\" title=\"Vorige week\">◀</button>\n      <b id=\"weektitel\"></b>\n      <button type=\"button\" id=\"volgende\" onclick=\"gaNaar(7)\" title=\"Volgende week\">▶</button>\n    </div>\n    <button type=\"button\" class=\"nu\" id=\"deze\" onclick=\"gaNaar(0, true)\">Deze week</button>\n    <select id=\"loc\" onchange=\"teken()\"><option value=\"\">Alle locaties</option></select>\n    <input id=\"zoek\" placeholder=\"Zoek op naam of opmerking…\" oninput=\"teken()\">\n  </div>\n  <div class=\"wrap\" id=\"qrwrap\" hidden>\n    <div class=\"kaart\">\n      <h2>QR-codes</h2>\n      <p class=\"uitleg\">Alleen jij als beheerder ziet dit tabblad. Maak hier QR-codes aan, wijzig of verwijder ze, download de sticker of deel de link. Wat je hier doet, staat meteen ook in de app. De QR-codes en stickers zijn zwart om af te drukken, alleen het Sodexo-logo is in kleur.</p>\n      <div class=\"qrbalk\">\n        <button type=\"button\" class=\"hoofd\" onclick=\"nieuweQr()\">+ Nieuwe QR-code</button>\n        <button type=\"button\" id=\"afdrukknop\" onclick=\"afdrukken()\">Alle afdrukken (2 per blad, A6)</button>\n        <button type=\"button\" onclick=\"alles(true)\">Alles aanvinken</button>\n        <button type=\"button\" onclick=\"alles(false)\">Niets aanvinken</button>\n      </div>\n      <div id=\"qrlijst\"></div>\n    </div>\n  </div>\n  <div class=\"wrap\" id=\"overzicht\">\n    <div class=\"kaart\" id=\"meldkaart\">\n      <h2><span class=\"stip\" style=\"background:#E8590C\"></span>Meldingen <span class=\"tel\" id=\"tel-m\"></span></h2>\n      <p class=\"uitleg\">Alles wat via de QR-codes gemeld werd deze week (sanitair, vergaderzalen, bureau's)</p>\n      <div id=\"meld\"></div>\n    </div>\n    <div class=\"kaart\" id=\"drankkaart\" hidden>\n      <h2><span class=\"stip\" style=\"background:#1E5BB8\"></span>Vervaldatums drank <span class=\"tel\" id=\"tel-d\"></span></h2>\n      <p class=\"uitleg\" id=\"verval-uitleg\">Uit de Automaten app: automaten en drankmagazijn. Rood = vervallen of binnen 3 dagen, oranje = binnen 7 dagen.</p>\n      <div id=\"drank\"></div>\n    </div>\n    <div class=\"kaart\" id=\"snoepkaart\" hidden>\n      <h2><span class=\"stip\" style=\"background:#9333EA\"></span>Vervaldatums snoep <span class=\"tel\" id=\"tel-s\"></span></h2>\n      <p class=\"uitleg\">Uit de Automaten app. Rood = vervallen of binnen 3 dagen, oranje = binnen 7 dagen.</p>\n      <div id=\"snoep\"></div>\n    </div>\n    <div class=\"kaart\" id=\"vervalfout\" hidden><p class=\"leeg\" id=\"vervalfouttekst\"></p></div>\n    <div class=\"kaart\" id=\"regkaart\">\n      <h2><span class=\"stip\" style=\"background:#C62828\"></span>Registraties Sodexo <span class=\"tel\" id=\"tel-r\"></span></h2>\n      <p class=\"uitleg\">Wie heeft wat waar gekuist deze week</p>\n      <div id=\"reg\"></div>\n    </div>\n    <div class=\"kaart\" id=\"kuiskaart\" hidden>\n      <h2>Pagina voor de kuisploeg</h2>\n      <p class=\"uitleg\">Alle meldingen van vandaag zonder app of login (dezelfde pagina als de overzichts-QR). Elke site heeft zijn eigen link.</p>\n      <div class=\"links\" id=\"kuislinks\"></div>\n    </div>\n  </div>\n  <footer class=\"voet\">\n    <img src=\"<?= ypLogo ?>\" alt=\"YP Software Solutions\">\n    <span>Cleaning Melding is ontwikkeld door Yves Polaster en is eigendom van YP Software Solutions.</span>\n    <span><a href=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\">Privacyverklaring</a></span>\n  </footer>\n  </div>\n\n  <div class=\"modal\" id=\"qrvenster\" hidden onclick=\"if (event.target === this) sluitVenster()\">\n    <div class=\"venster\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"vtitel\">\n      <h3 id=\"vtitel\">Nieuwe QR-code</h3>\n      <label>Afdeling</label>\n      <div class=\"chips\" id=\"v-soort\"></div>\n      <label for=\"v-gebouw\">Gebouw / hal (niet verplicht)</label>\n      <input id=\"v-gebouw\" oninput=\"voorbeeld()\">\n      <label for=\"v-verdieping\">Verdieping</label>\n      <input id=\"v-verdieping\" oninput=\"voorbeeld()\">\n      <label id=\"v-ruimtelabel\">Ruimte</label>\n      <div class=\"chips\" id=\"v-ruimtes\"></div>\n      <input id=\"v-ruimte\" oninput=\"voorbeeld()\" aria-labelledby=\"v-ruimtelabel\">\n      <label for=\"v-nummer\">Nummer of extra info (niet verplicht)</label>\n      <input id=\"v-nummer\" oninput=\"voorbeeld()\">\n      <label for=\"v-eigennaam\">Naam van de QR-code (zo komt het op de sticker)</label>\n      <input id=\"v-eigennaam\" maxlength=\"100\" oninput=\"V.eigenNaam = this.value; voorbeeld()\" placeholder=\"Bv. WC heren bij de kantine\">\n      <div class=\"naamuitleg\"><span id=\"v-naamuitleg\">Wordt automatisch gemaakt. Typ hier om zelf een naam te kiezen.</span>\n        <button type=\"button\" id=\"v-naamauto\" onclick=\"V.eigenNaam = null; voorbeeld()\">Terug naar automatische naam</button></div>\n      <label class=\"koppel\" id=\"v-koppelrij\"><input type=\"checkbox\" id=\"v-koppel\" checked onchange=\"voorbeeld()\"> Maak ook meteen een Registratie-QR (rood) voor deze ruimte</label>\n      <div class=\"voorbeeld\" id=\"v-regvb\" style=\"border-left:4px solid #C62828\"><small>Registratie-QR die mee gemaakt wordt</small><span id=\"v-regnaam\">…</span></div>\n      <div class=\"vfout\" id=\"v-fout\"></div>\n      <div class=\"vknoppen\">\n        <button type=\"button\" onclick=\"sluitVenster()\">Annuleren</button>\n        <button type=\"button\" class=\"hoofd\" id=\"v-opslaan\" onclick=\"qrOpslaan()\">Opslaan</button>\n      </div>\n    </div>\n  </div>\n  <div class=\"modal\" id=\"wegvenster\" hidden onclick=\"if (event.target === this) this.hidden = true\">\n    <div class=\"venster\" role=\"alertdialog\" aria-modal=\"true\" aria-labelledby=\"wtitel\">\n      <h3 id=\"wtitel\">QR-code verwijderen?</h3>\n      <p id=\"wtekst\" style=\"margin:0\"></p>\n      <div class=\"vfout\" id=\"w-fout\"></div>\n      <div class=\"vknoppen\">\n        <button type=\"button\" onclick=\"$('wegvenster').hidden = true\">Annuleren</button>\n        <button type=\"button\" class=\"weg\" id=\"w-ja\" onclick=\"qrVerwijderenJa()\">Verwijderen</button>\n      </div>\n    </div>\n  </div>\n\n  <div class=\"gekopieerd\" id=\"melding\" hidden></div>\n  <div id=\"afdruk\"></div>\n  <script src=\"https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js\"></script>\n  <script>\n    var KEY = <?!= JSON.stringify(apiKey) ?>;\n    var D = null, idToken = '', verversToken = '', weekVan = '', siteKeuze = lees('dashSite');\n    function $(id) { return document.getElementById(id); }\n    function bewaar(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { } }\n    function lees(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }\n\n    var FOUTEN = {\n      INVALID_LOGIN_CREDENTIALS: 'E-mail of wachtwoord klopt niet.', INVALID_PASSWORD: 'E-mail of wachtwoord klopt niet.',\n      EMAIL_NOT_FOUND: 'Geen account met dit e-mailadres.', USER_DISABLED: 'Dit account is uitgeschakeld.',\n      TOO_MANY_ATTEMPTS_TRY_LATER: 'Te veel pogingen. Probeer het later opnieuw.', INVALID_EMAIL: 'Ongeldig e-mailadres.'\n    };\n    function firebase(pad, body, vorm) {\n      return fetch('https://' + pad + 'key=' + KEY, {\n        method: 'POST',\n        headers: { 'Content-Type': vorm ? 'application/x-www-form-urlencoded' : 'application/json' },\n        body: vorm ? body : JSON.stringify(body)\n      }).then(function (r) { return r.json(); }).then(function (j) {\n        if (j.error) { var c = String(j.error.message || '').split(' ')[0]; throw new Error(FOUTEN[c] || 'Inloggen mislukt (' + c + ').'); }\n        return j;\n      });\n    }\n    function login() {\n      var e = $('email').value.trim(), w = $('ww').value;\n      if (!e || !w) { $('loginfout').textContent = 'Vul je e-mail en wachtwoord in.'; return; }\n      $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; $('loginfout').textContent = '';\n      firebase('identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?', { email: e, password: w, returnSecureToken: true })\n        .then(function (j) { idToken = j.idToken; verversToken = j.refreshToken; bewaar('dashRT', verversToken); laad(true); })\n        .catch(function (err) { toonLogin(err.message); });\n    }\n    function vergeten() {\n      var e = $('email').value.trim();\n      if (!e) { $('loginfout').textContent = 'Vul eerst je e-mailadres in.'; return; }\n      firebase('identitytoolkit.googleapis.com/v1/accounts:sendOobCode?', { requestType: 'PASSWORD_RESET', email: e })\n        .then(function () { $('loginfout').textContent = ''; alert('Je krijgt een mail om een (nieuw) wachtwoord te kiezen. Kijk ook bij spam.'); })\n        .catch(function (err) { $('loginfout').textContent = err.message; });\n    }\n    function nieuwToken() {\n      return firebase('securetoken.googleapis.com/v1/token?', 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(verversToken), true)\n        .then(function (j) { idToken = j.id_token; verversToken = j.refresh_token; bewaar('dashRT', verversToken); });\n    }\n    function toonLogin(fout) {\n      $('dashboard').hidden = true; $('loginscherm').hidden = false;\n      $('loginknop').disabled = false; $('loginknop').textContent = 'Inloggen';\n      $('loginfout').textContent = fout || '';\n    }\n    function uitloggen() { bewaar('dashRT', ''); idToken = verversToken = ''; toonLogin(''); }\n\n    /** Haalt de gegevens op; [bezoek] = net geopend (dan krijgt de beheerder een melding). */\n    function laad(bezoek, opnieuw) {\n      google.script.run\n        .withSuccessHandler(function (data) {\n          D = data;\n          $('loginscherm').hidden = true; $('dashboard').hidden = false;\n          $('wie').textContent = D.ik;\n          toonSites(); toonKop(); teken();\n        })\n        .withFailureHandler(function (e) {\n          var m = String((e && e.message) || e);\n          if (!opnieuw && /verlopen|niet ingelogd/i.test(m) && verversToken) { nieuwToken().then(function () { laad(bezoek, true); }, function () { toonLogin(''); }); return; }\n          if (D && !bezoek) return;   // stil verder proberen bij de volgende ronde\n          toonLogin(m.replace(/^Error:\\s*/, ''));\n        })\n        .dashboardGegevens(idToken, weekVan, !!bezoek, siteKeuze);\n    }\n    function esc(s) { return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\n    function twee(n) { return ('0' + n).slice(-2); }\n    function uur(ms) { var d = new Date(ms); return twee(d.getHours()) + ':' + twee(d.getMinutes()); }\n    var DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];\n    var MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];\n    function kort(ms) { var d = new Date(ms); return d.getDate() + ' ' + MAANDEN[d.getMonth()]; }\n    function dagTitel(ms) { var d = new Date(ms); return DAGEN[d.getDay()] + ' ' + d.getDate() + ' ' + MAANDEN[d.getMonth()]; }\n    function weeknr(ms) {\n      var d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);\n      var w1 = new Date(d.getFullYear(), 0, 4);\n      return 1 + Math.round(((d - w1) / 86400000 - 3 + (w1.getDay() + 6) % 7) / 7);\n    }\n    function wanneer(ms) { return ms ? kort(ms) + ' ' + uur(ms) : ''; }\n\n    function toonKop() {\n    $('weektitel').textContent = 'Week ' + weeknr(D.vanaf) + ' · ' + kort(D.vanaf) + ' – ' + kort(D.tot - 86400000) + ' ' + new Date(D.vanaf).getFullYear();\n    $('bij').textContent = 'Bijgewerkt ' + uur(D.gemaakt) + (D.dezeWeek ? ' · vernieuwt elke minuut' : '');\n    $('volgende').disabled = D.dezeWeek;\n    $('deze').hidden = D.dezeWeek;\n    var gekozen = $('loc').value;\n    $('loc').innerHTML = '<option value=\"\">Alle locaties</option>';\n    ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].forEach(function (soort) {\n      var lijst = D.alleLocaties.filter(function (l) { return l.soort === soort; });\n      if (!lijst.length) return;\n      var g = document.createElement('optgroup');\n      g.label = { Sanitair: 'Sanitaire blokken', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Vergaderzalen', Bureau: \"Bureau's\" }[soort];\n      lijst.forEach(function (l) { var o = document.createElement('option'); o.value = l.id; o.textContent = l.naam; g.appendChild(o); });\n      $('loc').appendChild(g);\n    });\n    $('loc').value = gekozen;\n    }\n    function toonSites() {\n      var sel = $('site');\n      sel.hidden = D.sites.length < 2;\n      sel.innerHTML = D.sites.map(function (x) { return '<option value=\"' + esc(x.id) + '\">' + esc(x.naam) + '</option>'; }).join('') +\n        (D.sites.length > 1 ? '<option value=\"alle\">Alle sites samen</option>' : '');\n      sel.value = D.site;\n      $('salink').hidden = !D.superadmin; if (D.superadmin) $('salink').href = D.superadminUrl;\n    }\n    function kiesSite() {\n      siteKeuze = $('site').value; bewaar('dashSite', siteKeuze);\n      $('bij').textContent = 'Laden…'; gekozen = {};\n      laad(false);\n    }\n    function niveau(datum) {\n      var d = new Date(datum + 'T12:00:00'), nu = new Date(); nu.setHours(12, 0, 0, 0);\n      var dagen = Math.round((d - nu) / 86400000);\n      return dagen <= 3 ? 'r' : dagen <= 7 ? 'o' : 'g';\n    }\n    function vervalTabel(lijst, doel, teller) {\n      var z = $('zoek').value.trim().toLowerCase();\n      var l = lijst.filter(function (x) { return !z || (x.naam + ' ' + x.plaats).toLowerCase().indexOf(z) >= 0; });\n      var n = { r: 0, o: 0, g: 0 }; l.forEach(function (x) { n[niveau(x.datum)]++; });\n      $(teller).textContent = '(' + l.length + ')';\n      $(doel).innerHTML = (l.length ? '<div class=\"vtel\"><span class=\"r\">' + n.r + ' vervallen of binnen 3 dagen</span><span class=\"o\">' + n.o +\n        ' binnen 7 dagen</span><span class=\"g\">' + n.g + ' later</span></div><table><tr><th>Product</th><th>Plaats</th><th>Lijst</th><th>Vervaldatum</th></tr>' +\n        l.map(function (x) {\n          var p = x.datum.split('-');\n          return '<tr class=\"' + niveau(x.datum) + '\"><td class=\"lang\">' + esc(x.naam) + '</td><td class=\"lang\">' + esc(x.plaats) + '</td><td>' + esc(x.lijst) +\n            '</td><td>' + p[2] + '/' + p[1] + '/' + p[0] + '</td></tr>';\n        }).join('') + '</table>' : '<p class=\"leeg\">Geen producten met een vervaldatum.</p>');\n    }\n    function naamVan(id) { var l = D.alleLocaties.filter(function (x) { return x.id === id; })[0]; return l ? l.naam : ''; }\n\n    function gaNaar(dagen, nu) {\n      if (nu) { weekVan = ''; } else {\n        var d = new Date(D.vanaf + dagen * 86400000 + 12 * 3600000);\n        weekVan = d.getFullYear() + '-' + twee(d.getMonth() + 1) + '-' + twee(d.getDate());\n      }\n      $('bij').textContent = 'Laden…';\n      laad(false);\n    }\n\n    function filter(lijst) {\n      var loc = $('loc').value, z = $('zoek').value.trim().toLowerCase(), ln = naamVan(loc);\n      return lijst.filter(function (x) {\n        if (loc && x.locatieId !== loc && x.locatie !== ln) return false;\n        if (!z) return true;\n        return [x.naam, x.opmerking, x.locatie, x.probleem, x.opgelostDoor].join(' ').toLowerCase().indexOf(z) >= 0;\n      });\n    }\n\n    /** Rijen per dag gegroepeerd, met een tussenkop per dag. */\n    function perDag(lijst, kolommen, rij) {\n      var html = '', vorige = '';\n      lijst.forEach(function (x) {\n        var dag = new Date(x.tijd).toDateString();\n        if (dag !== vorige) { html += '<tr class=\"dag\"><td colspan=\"' + kolommen + '\">' + dagTitel(x.tijd) + '</td></tr>'; vorige = dag; }\n        html += rij(x);\n      });\n      return html;\n    }\n\n    var tab = 'm';\n    var regAan = true;   // aan/uit gebeurt in de app\n    function toonTab(t) {\n      tab = t;\n      ['m', 'q'].forEach(function (x) { $('tab-' + x).classList.toggle('aan', x === t); });\n      $('overzicht').hidden = t === 'q'; $('qrwrap').hidden = t !== 'q';\n      var w = document.querySelector('.week'); w.hidden = t === 'q'; $('deze').hidden = t === 'q' || D.dezeWeek;\n      if (t === 'q') tekenQr();\n    }\n    var KLEUR = { Sanitair: '#1B8A4B', Registratie: '#C62828', Vergaderzaal: '#1E5BB8', Bureau: '#17202A' };\n    function kleurVan(l) { return l.kleur || (D && D.kleuren && D.kleuren[l.soort]) || KLEUR[l.soort]; }\n    function afdKleur(soort) { return (D && D.kleuren && D.kleuren[soort]) || KLEUR[soort]; }\n    var SOORT = {\n      Sanitair: { ruimtes: ['WC dames', 'WC heren', 'Douche'], ruimteLabel: 'Ruimte', plaatsen: ['Wasbak', 'Toilet', 'Ingang'], tekst: 'Bij een probleem of een compliment' },\n      Registratie: { ruimtes: ['WC dames', 'WC heren', 'Douche'], ruimteLabel: 'Ruimte', plaatsen: ['Ingang', 'Deur'], tekst: 'Kuisploeg: scan na het kuisen en vink aan wat je gedaan hebt' },\n      Vergaderzaal: { ruimtes: [], ruimteLabel: 'Naam van de vergaderzaal (bv. Zaal Brussel)', plaatsen: ['Deur', 'Tafel'], tekst: 'Vergaderzaal niet in orde? Laat het ons weten' },\n      Bureau: { ruimtes: [], ruimteLabel: 'Welk bureau? (bv. Bureau HR)', plaatsen: ['Deur', 'Bureau'], tekst: 'Bureau niet in orde? Laat het ons weten' }\n    };\n    var SOORTNAAM = { Sanitair: 'Sanitaire blokken', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Vergaderzalen', Bureau: \"Bureau's\" };\n    var TITEL = { Sanitair: 'Scan mij', Registratie: 'Registratie Sodexo', Vergaderzaal: 'Scan mij', Bureau: 'Scan mij' };\n    function qrMatrix(tekst) { var q = qrcode(0, 'M'); q.addData(tekst); q.make(); return q; }\n    function tekenQrOp(canvas, q, kleur, schaal, x0, y0) {\n      var n = q.getModuleCount(), c = canvas.getContext('2d');\n      c.fillStyle = '#fff'; c.fillRect(x0, y0, (n + 2) * schaal, (n + 2) * schaal);\n      c.fillStyle = kleur;\n      for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect(x0 + (k + 1) * schaal, y0 + (r + 1) * schaal, schaal, schaal);\n    }\n    function tekenQr() {\n      if (typeof qrcode === 'undefined') { $('qrlijst').innerHTML = '<p class=\"leeg\">QR-codes laden…</p>'; setTimeout(tekenQr, 500); return; }\n      var z = $('zoek').value.trim().toLowerCase();\n      var html = '';\n      ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].forEach(function (soort) {\n        var lijst = D.qrs.filter(function (l) { return l.soort === soort && (!z || l.naam.toLowerCase().indexOf(z) >= 0); });\n        if (!lijst.length) return;\n        html += '<h3 class=\"groep\"><span class=\"stip\" style=\"background:' + afdKleur(soort) + '\"></span>' + SOORTNAAM[soort] + ' (' + lijst.length + ')</h3><div class=\"qrgrid\">';\n        lijst.forEach(function (l) {\n          html += '<div class=\"qr\" style=\"--k:' + kleurVan(l) + '\"><div class=\"kop\"><input type=\"checkbox\" aria-label=\"Aanvinken\" data-v=\"' + esc(l.id) + '\"' + (gekozen[l.id] ? ' checked' : '') + ' onchange=\"vink(this)\">' + TITEL[soort] + '</div><canvas data-id=\"' + esc(l.id) + '\" width=\"160\" height=\"160\"></canvas>' +\n            '<div class=\"nm\">' + esc(l.naam) + '</div><div class=\"knoppen\">' +\n            '<button type=\"button\" class=\"hoofd\" onclick=\"downloadQr(\\'' + esc(l.id) + '\\')\">Download</button>' +\n            '<button type=\"button\" onclick=\"kopieer(\\'' + esc(l.id) + '\\')\">Link kopiëren</button>' +\n            '<button type=\"button\" onclick=\"deel(\\'' + esc(l.id) + '\\')\">Delen</button>' +\n            '<a href=\"' + esc(l.link) + '\" target=\"_blank\" rel=\"noopener\">Scanpagina</a>' +\n            '<button type=\"button\" onclick=\"wijzigQr(\\'' + esc(l.id) + '\\')\">Wijzigen</button>' +\n            '<button type=\"button\" class=\"rood\" onclick=\"qrVerwijderen(\\'' + esc(l.id) + '\\')\">Verwijderen</button></div></div>';\n        });\n        html += '</div>';\n      });\n      $('qrlijst').innerHTML = html || '<p class=\"leeg\">Nog geen QR-codes. Klik op \"+ Nieuwe QR-code\".</p>';\n      var doeken = document.querySelectorAll('#qrlijst canvas');\n      for (var i = 0; i < doeken.length; i++) {\n        var l = qrVan(doeken[i].getAttribute('data-id')), q = qrMatrix(l.link), n = q.getModuleCount();\n        var schaal = Math.max(1, Math.floor(160 / (n + 2)));\n        doeken[i].width = doeken[i].height = (n + 2) * schaal;\n        tekenQrOp(doeken[i], q, '#000', schaal, 0, 0);   // QR altijd zwart\n      }\n    }\n    var gekozen = {};\n    function vink(el) { gekozen[el.getAttribute('data-v')] = el.checked; telKeuze(); }\n    function alles(aan) { gekozen = {}; if (aan) D.qrs.forEach(function (l) { gekozen[l.id] = true; }); tekenQr(); telKeuze(); }\n    function telKeuze() {\n      var n = D.qrs.filter(function (l) { return gekozen[l.id]; }).length;\n      $('afdrukknop').textContent = n ? n + ' aangevinkt afdrukken (2 per blad, A6)' : 'Alle afdrukken (2 per blad, A6)';\n    }\n    /** Afdrukken (of 'Opslaan als PDF' in het afdrukvenster): 2 stickers per A4, met snijlijn. */\n    function afdrukken() {\n      var lijst = D.qrs.filter(function (l) { return gekozen[l.id]; });\n      if (!lijst.length) lijst = D.qrs.slice();\n      if (!lijst.length) return;\n      var html = '';\n      for (var i = 0; i < lijst.length; i += 2) {\n        html += '<div class=\"blad\"><div class=\"lijn\"></div><img class=\"b1\" src=\"' + stickerBeeld(lijst[i]) + '\">' +\n          (lijst[i + 1] ? '<img class=\"b2\" src=\"' + stickerBeeld(lijst[i + 1]) + '\">' : '') + '</div>';\n      }\n      $('afdruk').innerHTML = html;\n      document.body.classList.add('drukken');\n      setTimeout(function () { window.print(); document.body.classList.remove('drukken'); }, 300);\n    }\n    function qrVan(id) { return D.qrs.filter(function (x) { return x.id === id; })[0]; }\n    function toast(t) { var m = $('melding'); m.textContent = t; m.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { m.hidden = true; }, 2500); }\n    /** Sticker als afbeelding: gekleurde kop, QR, naam (zoals de PDF in de app). */\n    function downloadQr(id) {\n      var l = qrVan(id);\n      var a = document.createElement('a');\n      a.href = stickerBeeld(l); a.download = 'QR ' + l.naam.replace(/[^\\w\\- ]+/g, ' ').trim() + '.png';\n      document.body.appendChild(a); a.click(); a.remove();\n      toast('QR-code gedownload');\n    }\n    /** Sticker zoals in de app: zwart (om af te drukken), alleen het Sodexo-logo in kleur. */\n    function stickerBeeld(l) {\n      var q = qrMatrix(l.link), n = q.getModuleCount();\n      var c = document.createElement('canvas'); c.width = 800; c.height = 1131;\n      var g = c.getContext('2d');\n      g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 1131);\n      function rond(x, y, b, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + b, y, x + b, y + h, r); g.arcTo(x + b, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + b, y, r); g.closePath(); }\n      g.save(); rond(10, 10, 780, 1111, 48); g.clip();\n      g.fillStyle = '#000'; g.fillRect(0, 0, 800, 140); g.restore();\n      g.lineWidth = 12; g.strokeStyle = '#000'; rond(10, 10, 780, 1111, 48); g.stroke();\n      g.fillStyle = '#fff'; g.font = 'bold 60px Arial'; g.textAlign = 'center'; g.fillText(TITEL[l.soort], 400, 98);\n      var schaal = Math.floor(580 / (n + 2)), maat = (n + 2) * schaal;\n      tekenQrOp(c, q, '#000', schaal, (800 - maat) / 2, 175);\n      var y = 175 + maat + 70;\n      g.fillStyle = '#000'; g.font = 'bold 38px Arial';\n      var nm = l.naam; while (g.measureText(nm).width > 720 && nm.length > 4) nm = nm.slice(0, -2);\n      g.fillText(nm === l.naam ? nm : nm + '…', 400, y);\n      g.font = '28px Arial'; g.fillText(SOORT[l.soort].tekst, 400, y + 50);\n      if (l.soort !== 'Registratie') { g.font = '22px Arial'; g.fillText('Geen app nodig – richt gewoon je camera op de code', 400, 1131 - 150); }\n      if (logoBeeld.complete && logoBeeld.naturalWidth) {\n        var lh = 64, lw = lh * logoBeeld.naturalWidth / logoBeeld.naturalHeight;\n        g.drawImage(logoBeeld, 400 - lw / 2, 1131 - 110, lw, lh);   // Sodexo in kleur\n      }\n      return c.toDataURL('image/png');\n    }\n    var logoBeeld = new Image(); logoBeeld.crossOrigin = 'anonymous'; logoBeeld.src = <?!= JSON.stringify(sodexoLogo) ?>;\n    function kopieer(id) {\n      var link = qrVan(id).link;\n      var klaar = function () { toast('Link gekopieerd'); };\n      var reserve = function () {\n        var t = document.createElement('textarea'); t.value = link; document.body.appendChild(t); t.select();\n        try { document.execCommand('copy'); klaar(); } catch (e) { prompt('Kopieer deze link:', link); }\n        t.remove();\n      };\n      if (navigator.clipboard) navigator.clipboard.writeText(link).then(klaar, reserve); else reserve();\n    }\n    function deel(id) {\n      var l = qrVan(id);\n      if (navigator.share) { navigator.share({ title: 'QR ' + l.naam, text: 'Melding doen voor ' + l.naam, url: l.link }).catch(function () { }); return; }\n      location.href = 'mailto:?subject=' + encodeURIComponent('QR-code ' + l.naam) + '&body=' + encodeURIComponent('Scan of open deze link om een melding te doen voor ' + l.naam + ':\\n' + l.link);\n    }\n\n    /* ---------- QR-codes aanmaken, wijzigen, verwijderen (alleen beheerder) ---------- */\n    var V = null;   // het formulier dat open staat\n    function nieuweQr() { openVenster({ soort: 'Sanitair', gebouw: '', verdieping: 'Gelijkvloers', ruimte: 'WC dames', nummer: '' }); }\n    function wijzigQr(id) { openVenster(JSON.parse(JSON.stringify(qrVan(id)))); }\n    function openVenster(l) {\n      V = l;\n      $('vtitel').textContent = l.id ? 'QR-code wijzigen' : 'Nieuwe QR-code';\n      ['gebouw', 'verdieping', 'ruimte', 'nummer'].forEach(function (k) { $('v-' + k).value = l[k] || ''; });\n      $('v-fout').textContent = ''; $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan';\n      $('v-koppel').checked = true;\n      // Bestaande QR met een afwijkende naam houdt die als eigen naam\n      var oudAuto = [l.ruimte, l.gebouw, l.verdieping, [l.plaats, l.nummer].filter(Boolean).join(' ')].filter(Boolean).join(' · ');\n      V.eigenNaam = (l.id && l.naam && l.naam !== maakNaam() && l.naam !== oudAuto) ? l.naam : null;\n      $('v-eigennaam').value = V.eigenNaam || '';\n      tekenVenster();\n      $('qrvenster').hidden = false;\n    }\n    function sluitVenster() { $('qrvenster').hidden = true; V = null; }\n    function chips(doel, lijst, gekozen, kleur, klik) {\n      $(doel).innerHTML = lijst.map(function (x, i) {\n        return '<button type=\"button\" style=\"--k:' + kleur + '\" class=\"' + (x.waarde === gekozen ? 'aan' : '') + '\" data-i=\"' + i + '\">' + esc(x.label) + '</button>';\n      }).join('');\n      Array.prototype.forEach.call($(doel).children, function (b) { b.onclick = function () { klik(lijst[+b.getAttribute('data-i')].waarde); }; });\n    }\n    function tekenVenster() {\n      var s = SOORT[V.soort], k = afdKleur(V.soort);\n      // Afdeling kan alleen gekozen worden bij een nieuwe QR (de sticker hangt al)\n      chips('v-soort', ['Sanitair', 'Registratie', 'Vergaderzaal', 'Bureau'].filter(function (x) { return !V.id || x === V.soort; })\n        .map(function (x) { return { waarde: x, label: SOORTNAAM[x] }; }), V.soort, k, function (x) {\n        V.soort = x; var n = SOORT[x];\n        $('v-ruimte').value = n.ruimtes[0] || '';\n        tekenVenster();\n      });\n      $('v-ruimtelabel').textContent = s.ruimtes.length ? 'Ruimte' : s.ruimteLabel;\n      var r = $('v-ruimte').value;\n      var rAnders = s.ruimtes.indexOf(r) < 0;\n      chips('v-ruimtes', s.ruimtes.map(function (x) { return { waarde: x, label: x }; }).concat(s.ruimtes.length ? [{ waarde: '\\u0000', label: 'Andere' }] : []),\n        rAnders ? '\\u0000' : r, k, function (x) { $('v-ruimte').value = x === '\\u0000' ? '' : x; tekenVenster(); if (x === '\\u0000') $('v-ruimte').focus(); });\n      $('v-ruimte').hidden = s.ruimtes.length > 0 && !rAnders;\n      $('v-ruimte').placeholder = s.ruimteLabel;\n      voorbeeld();\n    }\n    function maakNaam() {\n      var w = function (k) { return $('v-' + k).value.trim(); };\n      return [w('ruimte'), w('gebouw'), w('verdieping'), w('nummer')].filter(Boolean).join(' · ');\n    }\n    /** Bestaat er al een Registratie-QR voor dezelfde ruimte (gebouw + verdieping + ruimte)? */\n    function regBestaat() {\n      var z = function (x) { return String(x || '').trim().toLowerCase(); };\n      return D.qrs.some(function (l) { return l.soort === 'Registratie' && z(l.gebouw) === z($('v-gebouw').value) && z(l.verdieping) === z($('v-verdieping').value) && z(l.ruimte) === z($('v-ruimte').value); });\n    }\n    function regNaam() { return [$('v-ruimte').value.trim(), $('v-gebouw').value.trim(), $('v-verdieping').value.trim()].filter(Boolean).join(' · '); }\n    function voorbeeld() {\n      var eigen = V && V.eigenNaam != null && V.eigenNaam !== '';\n      if (!eigen && document.activeElement !== $('v-eigennaam')) $('v-eigennaam').value = maakNaam();\n      if (!eigen && document.activeElement === $('v-eigennaam') && V) V.eigenNaam = null;\n      $('v-naamuitleg').textContent = eigen ? 'Eigen naam' : 'Wordt automatisch gemaakt. Typ hier om zelf een naam te kiezen.';\n      $('v-naamauto').hidden = !eigen;\n      var kan = V && !V.id && V.soort === 'Sanitair';\n      $('v-koppelrij').hidden = !kan;\n      var bestaat = kan && regBestaat();\n      $('v-regvb').hidden = !kan || !$('v-koppel').checked;\n      $('v-regnaam').textContent = bestaat ? 'Er is al een Registratie-QR voor ' + ($('v-ruimte').value.trim() || 'deze ruimte') + ' – er komt geen tweede bij' : regNaam();\n    }\n    function qrOpslaan() {\n      var p = { id: V.id || '', soort: V.soort, naam: (V.eigenNaam || '').trim() || maakNaam(), keuzes: JSON.stringify(V.keuzes || []), kleur: V.kleur || '', ookRegistratie: $('v-koppel').checked ? '1' : '0' };\n      ['gebouw', 'verdieping', 'ruimte', 'nummer'].forEach(function (k) { p[k] = $('v-' + k).value.trim(); });\n      p.plaats = '';   // plaats (wasbak, deur, ...) wordt niet meer gevraagd\n      if (!p.ruimte) { $('v-fout').textContent = 'Vul de ruimte in.'; return; }\n      $('v-opslaan').disabled = true; $('v-opslaan').textContent = 'Opslaan…'; $('v-fout').textContent = '';\n      metToken(function (fout) {\n        if (fout) { $('v-fout').textContent = fout; $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan'; return; }\n        google.script.run\n          .withSuccessHandler(function (res) {\n            D.qrs = res.qrs; sluitVenster(); tekenQr();\n            toast(p.id ? 'QR-code gewijzigd' : (res.registratie && res.registratie.naam ? 'QR-code aangemaakt + Registratie-QR erbij' : 'QR-code aangemaakt'));\n          })\n          .withFailureHandler(function (e) { $('v-fout').textContent = String((e && e.message) || e).replace(/^Error:\\s*/, ''); $('v-opslaan').disabled = false; $('v-opslaan').textContent = 'Opslaan'; })\n          .dashQrOpslaan(idToken, p, D.site);\n      });\n    }\n    var wegId = '';\n    function qrVerwijderen(id) {\n      wegId = id;\n      $('wtekst').textContent = '\"' + qrVan(id).naam + '\" wordt verwijderd. De sticker die er hangt werkt daarna niet meer. Oude meldingen blijven bewaard.';\n      $('w-fout').textContent = ''; $('w-ja').disabled = false;\n      $('wegvenster').hidden = false;\n    }\n    function qrVerwijderenJa() {\n      $('w-ja').disabled = true;\n      metToken(function (fout) {\n        if (fout) { $('w-fout').textContent = fout; $('w-ja').disabled = false; return; }\n        google.script.run\n          .withSuccessHandler(function (lijst) { D.qrs = lijst; delete gekozen[wegId]; $('wegvenster').hidden = true; tekenQr(); telKeuze(); toast('QR-code verwijderd'); })\n          .withFailureHandler(function (e) { $('w-fout').textContent = String((e && e.message) || e).replace(/^Error:\\s*/, ''); $('w-ja').disabled = false; })\n          .dashQrVerwijderen(idToken, wegId, D.site);\n      });\n    }\n    /** Vers inlogbewijs halen (het verloopt na een uur) en dan verder. */\n    function metToken(verder) {\n      if (!verversToken) { verder(''); return; }\n      nieuwToken().then(function () { verder(''); }, function () { verder('Je login is verlopen. Log opnieuw in.'); });\n    }\n\n    function teken() {\n      $('tabs').hidden = !D.qrs;\n      if (tab === 'q' && !D.qrs) tab = 'm';\n      $('regkaart').hidden = !D.registraties || !regAan;\n      $('meldkaart').hidden = !D.meldingen;\n      $('drankkaart').hidden = !D.drank; $('snoepkaart').hidden = !D.snoep;\n      $('vervalfout').hidden = !D.vervalFout; $('vervalfouttekst').textContent = D.vervalFout || '';\n      if (D.drank) vervalTabel(D.drank, 'drank', 'tel-d');\n      if (D.snoep) vervalTabel(D.snoep, 'snoep', 'tel-s');\n      $('kuiskaart').hidden = !D.kuisploegLinks.length;\n      $('kuislinks').innerHTML = D.kuisploegLinks.map(function (k) { return '<a href=\"' + esc(k.url) + '\" target=\"_blank\" rel=\"noopener\">' + esc(k.site) + ' →</a>'; }).join('');\n      var week = document.querySelector('.week');\n      var alleenVerval = !D.meldingen && !D.registraties;\n      week.hidden = tab === 'q' || alleenVerval; $('loc').hidden = alleenVerval;\n      if (tab === 'q') { tekenQr(); return; }\n      var m = filter(D.meldingen || []), r = filter(D.registraties || []);\n      var open = m.filter(function (x) { return x.status === 'Open'; }).length;\n      $('tel-m').textContent = '(' + m.length + (open ? ', waarvan ' + open + ' open' : '') + ')';\n      $('tel-r').textContent = '(' + r.length + ')';\n\n      $('meld').innerHTML = m.length ? '<table><tr><th>Uur</th><th>Soort</th><th>Locatie</th><th>Opmerking</th><th>Gemeld door</th><th>Tel</th><th>Status</th><th>Opgelost door</th></tr>' +\n        perDag(m, 8, function (x) {\n          var soort = x.soort === 'Blij' ? '<span class=\"pil blij\">😊 Tevreden</span>' : esc(x.probleem);\n          var st = x.soort === 'Blij' ? '' : (x.status === 'Open' ? '<span class=\"pil open\">Open</span>' : '<span class=\"pil ok\">Opgelost</span>');\n          return '<tr><td>' + uur(x.tijd) + '</td><td>' + soort + '</td><td class=\"lang\">' + esc(x.locatie) +\n            '</td><td class=\"lang\">' + esc(x.opmerking) + '</td><td>' + esc(x.naam) + (x.internNr ? ' (' + esc(x.internNr) + ')' : '') +\n            '</td><td>' + esc(x.telefoon) + '</td><td>' + st + '</td><td>' +\n            (x.opgelostDoor ? esc(x.opgelostDoor) + ' · ' + wanneer(x.opgelostOp) : '') + '</td></tr>';\n        }) + '</table>' : '<p class=\"leeg\">Geen meldingen deze week.</p>';\n\n      $('reg').innerHTML = r.length ? '<table><tr><th>Uur</th><th>Naam</th><th>Locatie</th>' +\n        D.taken.map(function (t) { return '<th class=\"v\">' + esc(t.kort) + '</th>'; }).join('') + '</tr>' +\n        perDag(r, 3 + D.taken.length, function (x) {\n          return '<tr><td>' + uur(x.tijd) + '</td><td>' + esc(x.naam) + '</td><td class=\"lang\">' + esc(x.locatie) + '</td>' +\n            D.taken.map(function (t) { return '<td class=\"v\">' + (x.taken.indexOf(t.k) >= 0 ? '✓' : '') + '</td>'; }).join('') + '</tr>';\n        }) + '</table>' : '<p class=\"leeg\">Nog geen registraties deze week. Ze verschijnen zodra de kuisploeg een rode Registratie-QR scant.</p>';\n    }\n    // Start: onthouden login gebruiken, anders het inlogscherm\n    verversToken = lees('dashRT');\n    if (verversToken) { $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; nieuwToken().then(function () { laad(true); }, function () { toonLogin(''); }); }\n    setInterval(function () { if (D && idToken) laad(false); }, 60000);\n  </script>\n</body>\n</html>\n";
var SA_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"robots\" content=\"noindex, nofollow\">\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F3F5F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; font-size: 14px; }\n  header { background: #17202A; color: #fff; padding: 14px 20px; display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }\n  header h1 { margin: 0; font-size: 19px; flex: 1; }\n  header img { height: 34px; border-radius: 6px; }\n  header a { color: #fff; cursor: pointer; text-decoration: underline; font-size: 13px; margin-left: 8px; }\n  .wie { font-size: 12px; opacity: .9; }\n  nav { display: flex; gap: 4px; flex-wrap: wrap; padding: 12px 20px 0; }\n  nav button { height: 36px; border: 1px solid #D5D9DE; border-radius: 10px; background: #fff; font: inherit; font-weight: 600; padding: 0 14px; cursor: pointer; color: #56606B; }\n  nav button.aan { background: #17202A; color: #fff; border-color: #17202A; }\n  main { padding: 14px 20px 40px; display: grid; gap: 14px; max-width: 1200px; }\n  .kaart { background: #fff; border-radius: 14px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(0,0,0,.06); overflow-x: auto; }\n  .kaart h2 { margin: 0 0 6px; font-size: 17px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }\n  .kaart h3 { margin: 12px 0 6px; font-size: 14px; color: #56606B; }\n  .uit { opacity: .55; }\n  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 14px; }\n  .pil { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 700; }\n  .rood { background: #FEECEC; color: #B42318; } .groen { background: #DCFCE7; color: #166534; } .grijs { background: #EEF0F2; color: #56606B; } .oranje { background: #FFEDD5; color: #9A3412; }\n  .rij { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 0; border-bottom: 1px solid #EEF0F2; }\n  .rij:last-child { border-bottom: none; }\n  .klein { font-size: 12px; color: #56606B; }\n  .schakel { position: relative; width: 44px; height: 26px; flex: none; }\n  .schakel input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; z-index: 1; }\n  .schakel span { position: absolute; inset: 0; border-radius: 13px; background: #C9CED3; transition: background .15s; }\n  .schakel span::after { content: \"\"; position: absolute; left: 3px; top: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; transition: left .15s; }\n  .schakel input:checked + span { background: #1B8A4B; }\n  .schakel input:checked + span::after { left: 21px; }\n  .schakel input:focus-visible + span { outline: 2px solid #17202A; outline-offset: 2px; }\n  .schakel.groot input:checked + span { background: #0B6E78; }\n  table { border-collapse: collapse; width: 100%; }\n  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #EEF0F2; vertical-align: top; }\n  th { font-size: 12px; color: #56606B; font-weight: 600; background: #FAFBFC; white-space: nowrap; }\n  td.c, th.c { text-align: center; }\n  button.k, a.k { height: 34px; border-radius: 8px; border: 1px solid #D5D9DE; background: #fff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; padding: 0 12px; color: #17202A; text-decoration: none; display: inline-flex; align-items: center; }\n  button.hoofd { background: #17202A; color: #fff; border-color: #17202A; }\n  button.weg { color: #B42318; }\n  input[type=text], input[type=email], input[type=password], select { height: 38px; border: 1px solid #D5D9DE; border-radius: 10px; padding: 0 10px; font: inherit; background: #fff; }\n  input[type=checkbox] { width: 18px; height: 18px; accent-color: #17202A; }\n  .knoppen { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }\n  .leeg { color: #56606B; margin: 6px 0; }\n  .loginwrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }\n  .login { background: #fff; border-radius: 18px; padding: 28px 26px; width: 100%; max-width: 380px; box-shadow: 0 4px 24px rgba(0,0,0,.08); display: grid; gap: 12px; text-align: center; }\n  .login img { height: 46px; justify-self: center; border-radius: 8px; }\n  .login h2 { margin: 0; font-size: 20px; }\n  .login input { width: 100%; height: 46px; }\n  .login .knop { height: 48px; border: none; border-radius: 12px; background: #17202A; color: #fff; font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; }\n  .fout { color: #B42318; font-weight: 600; font-size: 13px; min-height: 1em; }\n  .modal { position: fixed; inset: 0; background: rgba(23,32,42,.45); display: flex; align-items: flex-start; justify-content: center; padding: 30px 14px; overflow-y: auto; z-index: 10; }\n  .venster { background: #fff; border-radius: 16px; width: 100%; max-width: 560px; padding: 20px 22px; display: grid; gap: 8px; }\n  .venster h3 { margin: 0 0 4px; font-size: 18px; }\n  .venster label.t { font-weight: 600; font-size: 13px; margin-top: 6px; }\n  .venster input[type=text] { width: 100%; }\n  .vinkjes { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; }\n  .vinkjes label { display: flex; gap: 8px; align-items: center; font-size: 13px; }\n  .toast { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); background: #17202A; color: #fff; padding: 10px 16px; border-radius: 10px; font-weight: 600; z-index: 20; }\n  [hidden] { display: none !important; }\n  @media (max-width: 560px) { .vinkjes { grid-template-columns: 1fr; } main, nav { padding-left: 12px; padding-right: 12px; } }\n</style>\n</head>\n<body>\n  <div class=\"loginwrap\" id=\"loginscherm\">\n    <div class=\"login\">\n      <img src=\"<?= ypLogo ?>\" alt=\"YP Software Solutions\">\n      <h2>Superadmin</h2>\n      <p class=\"klein\">Alleen voor de eigenaar van YP Software Solutions</p>\n      <input id=\"email\" type=\"email\" placeholder=\"E-mailadres\" autocomplete=\"username\">\n      <input id=\"ww\" type=\"password\" placeholder=\"Wachtwoord\" autocomplete=\"current-password\" onkeydown=\"if (event.key === 'Enter') login()\">\n      <div class=\"fout\" id=\"loginfout\"></div>\n      <button type=\"button\" class=\"knop\" id=\"loginknop\" onclick=\"login()\">Inloggen</button>\n      <a class=\"klein\" href=\"#\" onclick=\"vergeten(); return false\">Wachtwoord vergeten of log je in de app in met Google?</a>\n      <a class=\"klein\" href=\"<?= privacyUrl ?>\" target=\"_blank\" rel=\"noopener\">Privacyverklaring</a>\n    </div>\n  </div>\n\n  <div id=\"app\" hidden>\n    <header>\n      <img src=\"<?= ypLogo ?>\" alt=\"\">\n      <h1>Superadmin · alle bedrijven</h1>\n      <div class=\"wie\"><span id=\"wie\"></span><a id=\"dashlink\" target=\"_blank\" rel=\"noopener\">Dashboard</a><a onclick=\"laad()\">Vernieuwen</a><a onclick=\"uitloggen()\">Uitloggen</a></div>\n    </header>\n    <nav id=\"nav\">\n      <button type=\"button\" data-t=\"sites\" class=\"aan\">Sites</button>\n      <button type=\"button\" data-t=\"meldingen\">Meldingen</button>\n      <button type=\"button\" data-t=\"gebruikers\">Gebruikers</button>\n      <button type=\"button\" data-t=\"groepen\">Groepen</button>\n      <button type=\"button\" data-t=\"bedrijven\">Bedrijven</button>\n    </nav>\n    <main id=\"inhoud\"></main>\n  </div>\n\n  <div class=\"modal\" id=\"venster\" hidden onclick=\"if (event.target === this) sluit()\">\n    <div class=\"venster\" role=\"dialog\" aria-modal=\"true\" id=\"vinhoud\"></div>\n  </div>\n  <div class=\"toast\" id=\"toast\" hidden></div>\n\n<script>\nvar KEY = <?!= JSON.stringify(apiKey) ?>;\nvar D = null, idToken = '', verversToken = '', tab = 'sites', meldSite = '';\nfunction $(id) { return document.getElementById(id); }\nfunction esc(s) { return String(s == null ? '' : s).replace(/[&<>\"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); }\nfunction bewaar(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { } }\nfunction lees(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }\nfunction toast(t) { var m = $('toast'); m.textContent = t; m.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { m.hidden = true; }, 2500); }\nfunction twee(n) { return ('0' + n).slice(-2); }\nfunction wanneer(ms) { if (!ms) return ''; var d = new Date(ms); return d.getDate() + '/' + (d.getMonth() + 1) + ' ' + twee(d.getHours()) + ':' + twee(d.getMinutes()); }\n\n/* ---------- Inloggen (zelfde account als in de app) ---------- */\nvar FOUTEN = { INVALID_LOGIN_CREDENTIALS: 'E-mail of wachtwoord klopt niet.', INVALID_PASSWORD: 'E-mail of wachtwoord klopt niet.',\n  EMAIL_NOT_FOUND: 'Geen account met dit e-mailadres.', TOO_MANY_ATTEMPTS_TRY_LATER: 'Te veel pogingen. Probeer later opnieuw.' };\nfunction firebase(pad, body, vorm) {\n  return fetch('https://' + pad + 'key=' + KEY, { method: 'POST',\n    headers: { 'Content-Type': vorm ? 'application/x-www-form-urlencoded' : 'application/json' }, body: vorm ? body : JSON.stringify(body)\n  }).then(function (r) { return r.json(); }).then(function (j) {\n    if (j.error) { var c = String(j.error.message || '').split(' ')[0]; throw new Error(FOUTEN[c] || 'Inloggen mislukt (' + c + ').'); }\n    return j;\n  });\n}\nfunction login() {\n  var e = $('email').value.trim(), w = $('ww').value;\n  if (!e || !w) { $('loginfout').textContent = 'Vul je e-mail en wachtwoord in.'; return; }\n  $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…';\n  firebase('identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?', { email: e, password: w, returnSecureToken: true })\n    .then(function (j) { idToken = j.idToken; verversToken = j.refreshToken; bewaar('saRT', verversToken); laad(); })\n    .catch(function (err) { toonLogin(err.message); });\n}\nfunction vergeten() {\n  var e = $('email').value.trim();\n  if (!e) { $('loginfout').textContent = 'Vul eerst je e-mailadres in.'; return; }\n  firebase('identitytoolkit.googleapis.com/v1/accounts:sendOobCode?', { requestType: 'PASSWORD_RESET', email: e })\n    .then(function () { $('loginfout').textContent = 'Je krijgt een mail om een (nieuw) wachtwoord te kiezen.'; })\n    .catch(function (err) { $('loginfout').textContent = err.message; });\n}\nfunction nieuwToken() {\n  return firebase('securetoken.googleapis.com/v1/token?', 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(verversToken), true)\n    .then(function (j) { idToken = j.id_token; verversToken = j.refresh_token; bewaar('saRT', verversToken); });\n}\nfunction toonLogin(fout) {\n  $('app').hidden = true; $('loginscherm').hidden = false;\n  $('loginknop').disabled = false; $('loginknop').textContent = 'Inloggen'; $('loginfout').textContent = fout || '';\n}\nfunction uitloggen() { bewaar('saRT', ''); idToken = verversToken = ''; toonLogin(''); }\n\n/** Roept een functie op de server aan, met een vers inlogbewijs. */\nfunction server(naam, args, ok, mis) {\n  var doe = function () {\n    var r = google.script.run.withSuccessHandler(ok).withFailureHandler(function (e) {\n      var m = String((e && e.message) || e).replace(/^Error:\\s*/, '');\n      if (mis) mis(m); else toast(m);\n    });\n    r[naam].apply(r, [idToken].concat(args || []));\n  };\n  if (verversToken) nieuwToken().then(doe, function () { toonLogin('Je login is verlopen. Log opnieuw in.'); }); else doe();\n}\nfunction laad() {\n  server('saGegevens', [], function (d) {\n    D = d; $('loginscherm').hidden = true; $('app').hidden = false;\n    $('wie').textContent = D.ik; $('dashlink').href = D.dashboardUrl;\n    teken();\n  }, function (m) { if (!D) toonLogin(m); else toast(m); });\n}\nfunction bewaarSA(soort, obj, klaar) {\n  server('saOpslaan', [soort, obj], function (d) { D = d; teken(); sluit(); toast(klaar || 'Opgeslagen'); },\n    function (m) { var f = $('vfout'); if (f && !$('venster').hidden) f.textContent = m; else toast(m); laad(); });\n}\n\n/* ---------- Hulp ---------- */\nfunction bedrijfNaam(id) { var b = D.bedrijven.filter(function (x) { return x._id === id; })[0]; return b ? b.naam : '?'; }\nfunction site(id) { return D.sites.filter(function (x) { return x._id === id; })[0]; }\nfunction siteNaam(id) { var s = site(id); return s ? bedrijfNaam(s.bedrijf) + ' ' + s.naam + ' (' + s.nummer + ')' : id; }\nfunction groepNaam(id) { var g = D.groepen.filter(function (x) { return x._id === id; })[0]; return g ? g.naam : id; }\nfunction schakelaar(aan, actie, label) {\n  return '<label class=\"schakel\" title=\"' + esc(label || '') + '\"><input type=\"checkbox\" aria-label=\"' + esc(label || '') + '\"' + (aan ? ' checked' : '') + ' onchange=\"' + actie + '\"><span></span></label>';\n}\nfunction siteKopie(s) {\n  return { id: s._id, naam: s.naam, bedrijf: s.bedrijf, nummer: s.nummer, actief: s.actief, onderdelen: JSON.parse(JSON.stringify(s.onderdelen)),\n    logos: s.logos || [], verval: { links: (s.verval && s.verval.links) || '' } };\n}\n\n/* ---------- Tabs ---------- */\nArray.prototype.forEach.call(document.querySelectorAll('#nav button'), function (b) {\n  b.onclick = function () { tab = b.getAttribute('data-t'); teken(); };\n});\nfunction teken() {\n  Array.prototype.forEach.call(document.querySelectorAll('#nav button'), function (b) { b.classList.toggle('aan', b.getAttribute('data-t') === tab); });\n  var wacht = D.gebruikers.filter(function (u) { return u.status === 'Wacht'; }).length;\n  document.querySelector('#nav [data-t=gebruikers]').textContent = 'Gebruikers' + (wacht ? ' (' + wacht + ' wachten)' : '');\n  $('inhoud').innerHTML = { sites: tekenSites, meldingen: tekenMeldingen, gebruikers: tekenGebruikers, groepen: tekenGroepen, bedrijven: tekenBedrijven }[tab]();\n}\n\n/* ---------- Sites: alles aan/uit ---------- */\nfunction tekenSites() {\n  if (!D.sites.length) return '<div class=\"kaart\"><p class=\"leeg\">Nog geen sites. Voer eerst \"Verhuizen naar Firebase\" uit (menu in de Google Sheet), of maak hieronder een site.</p>' +\n    '<div class=\"knoppen\"><button class=\"k hoofd\" onclick=\"siteVenster()\">+ Nieuwe site</button></div></div>';\n  var html = '<div class=\"knoppen\"><button class=\"k hoofd\" onclick=\"siteVenster()\">+ Nieuwe site</button></div><div class=\"grid\">';\n  D.sites.slice().sort(function (a, b) { return siteNaam(a._id).localeCompare(siteNaam(b._id)); }).forEach(function (s) {\n    var p = D.perSite[s._id] || { open: 0, vandaag: 0 };\n    var b = D.bedrijven.filter(function (x) { return x._id === s.bedrijf; })[0];\n    var aan = s.actief && (!b || b.actief !== false);\n    html += '<div class=\"kaart' + (aan ? '' : ' uit') + '\"><h2>' + esc(bedrijfNaam(s.bedrijf) + ' ' + s.naam) + ' <span class=\"pil grijs\">' + esc(s.nummer) + '</span>' +\n      (aan ? '<span class=\"pil groen\">Aan</span>' : '<span class=\"pil rood\">Uit</span>') + '</h2>' +\n      '<p class=\"klein\">' + p.open + ' open meldingen · ' + p.vandaag + ' meldingen vandaag' + (b && b.actief === false ? ' · <b>bedrijf staat uit</b>' : '') + '</p>' +\n      '<div class=\"rij\"><b>Hele site</b>' + schakelaar(s.actief, \"zetSite('\" + s._id + \"', null, this.checked)\", 'Hele site aan of uit') + '</div>';\n    Object.keys(D.onderdelen).forEach(function (k) {\n      html += '<div class=\"rij\"><span>' + esc(D.onderdelen[k]) + '</span>' + schakelaar(s.onderdelen[k] !== false, \"zetSite('\" + s._id + \"', '\" + k + \"', this.checked)\", D.onderdelen[k]) + '</div>';\n    });\n    html += '<p class=\"klein\">Standaardgroep voor nieuwe mensen: <select onchange=\"bewaarSA(\\'standaardGroep\\', {site: \\'' + s._id + '\\', groep: this.value})\">' +\n      '<option value=\"\">(geen)</option>' + D.groepen.filter(function (g) { return (g.sites || []).indexOf(s._id) >= 0; }).map(function (g) {\n        return '<option value=\"' + esc(g._id) + '\"' + (g._id === s.standaardGroep ? ' selected' : '') + '>' + esc(g.naam) + '</option>';\n      }).join('') + '</select></p>' +\n      '<p class=\"klein\">Vervaldatums: ' + (s.verval && s.verval.links ? 'gekoppeld (' + esc(s.verval.links) + ')' : '<b>nog niet gekoppeld</b>') + '</p>' +\n      '<div class=\"knoppen\"><button class=\"k\" onclick=\"siteVenster(\\'' + s._id + '\\')\">Wijzigen</button>' +\n      '<a class=\"k\" href=\"' + esc(p.kuisploeg) + '\" target=\"_blank\" rel=\"noopener\">Kuisploeg-pagina</a>' +\n      '<button class=\"k\" onclick=\"meldSite=\\'' + s._id + '\\'; tab=\\'meldingen\\'; teken()\">Meldingen</button></div></div>';\n  });\n  return html + '</div>';\n}\nfunction zetSite(id, onderdeel, aan) {\n  var o = siteKopie(site(id));\n  if (onderdeel) o.onderdelen[onderdeel] = aan; else o.actief = aan;\n  if (!onderdeel && !aan && !confirm('Hele site uitzetten? De QR-codes tonen dan \"tijdelijk niet actief\" en niemand van deze site kan nog inloggen.')) { teken(); return; }\n  bewaarSA('site', o, aan ? 'Aangezet' : 'Uitgezet');\n}\nfunction siteVenster(id) {\n  var s = id ? siteKopie(site(id)) : { naam: '', bedrijf: (D.bedrijven[0] || {})._id, nummer: '', actief: true, onderdelen: {}, logos: [], verval: { links: '' } };\n  $('vinhoud').innerHTML = '<h3>' + (id ? 'Site wijzigen' : 'Nieuwe site') + '</h3>' +\n    '<label class=\"t\" for=\"s-bedrijf\">Bedrijf</label><select id=\"s-bedrijf\">' + D.bedrijven.map(function (b) {\n      return '<option value=\"' + esc(b._id) + '\"' + (b._id === s.bedrijf ? ' selected' : '') + '>' + esc(b.naam) + '</option>'; }).join('') + '</select>' +\n    '<label class=\"t\" for=\"s-naam\">Naam van de site (bv. Aarschot)</label><input type=\"text\" id=\"s-naam\" value=\"' + esc(s.naam) + '\">' +\n    '<label class=\"t\" for=\"s-nr\">Sitenummer (bv. 0438) – dit vullen mensen in bij het registreren</label><input type=\"text\" id=\"s-nr\" inputmode=\"numeric\" value=\"' + esc(s.nummer) + '\">' +\n    '<label class=\"t\" for=\"s-logos\">Logo\\'s op de scanpagina (links, één per regel)</label><input type=\"text\" id=\"s-logos\" value=\"' + esc((s.logos || []).join(' ')) + '\" placeholder=\"https://… https://…\">' +\n    '<label class=\"t\" for=\"s-verval\">Vervaldatums uit de Automaten app (document met de links, bv. heistExpiryShare/links)</label><input type=\"text\" id=\"s-verval\" value=\"' + esc(s.verval.links) + '\">' +\n    (id ? '' : '<p class=\"klein\">Er worden meteen twee groepen gemaakt: Sodexo (ziet alles) en ' + 'de klant (ziet alleen de drankdatums).</p>') +\n    '<div class=\"fout\" id=\"vfout\"></div><div class=\"knoppen\"><button class=\"k hoofd\" id=\"s-ok\">Opslaan</button>' +\n    (id ? '<button class=\"k weg\" id=\"s-weg\">Verwijderen</button>' : '') + '<button class=\"k\" onclick=\"sluit()\">Annuleren</button></div>';\n  $('venster').hidden = false;\n  $('s-ok').onclick = function () {\n    s.bedrijf = $('s-bedrijf').value; s.naam = $('s-naam').value; s.nummer = $('s-nr').value;\n    s.logos = $('s-logos').value.split(/\\s+/).filter(Boolean); s.verval = { links: $('s-verval').value.trim() };\n    bewaarSA('site', s);\n  };\n  if (id) $('s-weg').onclick = function () {\n    if (!confirm('Site verwijderen? Dat kan alleen als er nog geen QR-codes of meldingen zijn.')) return;\n    server('saVerwijderen', ['site', id], function (d) { D = d; sluit(); teken(); toast('Verwijderd'); }, function (m) { $('vfout').textContent = m; });\n  };\n}\n\n/* ---------- Meldingen van alle sites ---------- */\nfunction tekenMeldingen() {\n  var html = '<div class=\"kaart\"><h2>Meldingen <select onchange=\"meldSite=this.value; teken()\"><option value=\"\">Alle sites</option>' +\n    D.sites.map(function (s) { return '<option value=\"' + esc(s._id) + '\"' + (s._id === meldSite ? ' selected' : '') + '>' + esc(siteNaam(s._id)) + '</option>'; }).join('') +\n    '</select></h2><p class=\"klein\">Open meldingen en alles van vandaag. De volledige weekoverzichten staan op het dashboard.</p>';\n  var rijen = [];\n  D.sites.forEach(function (s) {\n    if (meldSite && s._id !== meldSite) return;\n    ((D.perSite[s._id] || {}).meldingen || []).forEach(function (m) { m._site = s._id; rijen.push(m); });\n  });\n  rijen.sort(function (a, b) { return (a.status === 'Open' ? 0 : 1) - (b.status === 'Open' ? 0 : 1) || b.tijd - a.tijd; });\n  if (!rijen.length) return html + '<p class=\"leeg\">Geen open meldingen en niets gemeld vandaag.</p></div>';\n  html += '<table><tr><th>Wanneer</th><th>Site</th><th>Wat</th><th>Locatie</th><th>Opmerking</th><th>Door</th><th>Status</th><th></th></tr>';\n  rijen.forEach(function (m) {\n    var st = m.soort === 'Blij' ? '<span class=\"pil groen\">😊 Tevreden</span>' : m.status === 'Open' ? '<span class=\"pil oranje\">Open</span>' : '<span class=\"pil groen\">Opgelost</span>';\n    html += '<tr><td>' + wanneer(m.tijd) + '</td><td>' + esc(site(m._site).naam) + '</td><td>' + esc(m.soort === 'Blij' ? '' : m.probleem) + '</td><td>' + esc(m.locatie) +\n      '</td><td>' + esc(m.opmerking) + '</td><td>' + esc(m.naam) + (m.telefoon ? '<br><span class=\"klein\">' + esc(m.telefoon) + '</span>' : '') + '</td><td>' + st +\n      (m.opgelostDoor ? '<br><span class=\"klein\">' + esc(m.opgelostDoor) + '</span>' : '') + '</td><td style=\"white-space:nowrap\">' +\n      (m.status === 'Open' ? '<button class=\"k\" onclick=\"melding(\\'' + m._site + '\\',' + m.id + ',\\'ok\\')\">Opgelost</button> ' : '') +\n      '<button class=\"k weg\" onclick=\"melding(\\'' + m._site + '\\',' + m.id + ',\\'weg\\')\" aria-label=\"Verwijderen\">✕</button></td></tr>';\n  });\n  return html + '</table></div>';\n}\nfunction melding(s, id, wat) {\n  if (wat === 'weg' && !confirm('Deze melding verwijderen?')) return;\n  server('saMelding', [s, id, wat], function (d) { D = d; teken(); toast(wat === 'weg' ? 'Verwijderd' : 'Op opgelost gezet'); });\n}\n\n/* ---------- Gebruikers ---------- */\nfunction tekenGebruikers() {\n  var l = D.gebruikers.slice().sort(function (a, b) { return (a.status === 'Wacht' ? 0 : 1) - (b.status === 'Wacht' ? 0 : 1) || a.naam.localeCompare(b.naam); });\n  var html = '<div class=\"kaart\"><h2>Gebruikers (' + l.length + ')</h2><p class=\"klein\">Nieuwe mensen registreren in de app met e-mail, wachtwoord en sitenummer. ' +\n    'Zet ze hier in één of meer groepen: de groep bepaalt welke sites en wat ze zien.</p><table><tr><th>Naam</th><th>Status</th><th>Groepen</th><th>Ziet sites</th><th>Laatst gezien</th><th></th></tr>';\n  l.forEach(function (u) {\n    var st = u.superadmin ? '<span class=\"pil groen\">Superadmin</span>' : u.status === 'Actief' ? '<span class=\"pil groen\">Actief</span>' :\n      u.status === 'Wacht' ? '<span class=\"pil oranje\">Wacht</span>' : '<span class=\"pil rood\">' + esc(u.status) + '</span>';\n    html += '<tr><td><b>' + esc(u.naam) + '</b><br><span class=\"klein\">' + esc(u.email) + '</span>' +\n      (u.gevraagdeSite && u.status === 'Wacht' ? '<br><span class=\"klein\">vraagt: ' + esc(siteNaam(u.gevraagdeSite)) + '</span>' : '') + '</td><td>' + st + '</td><td>' +\n      (u.groepen.map(groepNaam).map(esc).join('<br>') || '<span class=\"klein\">geen</span>') + '</td><td>' +\n      (u.sites.map(function (x) { return esc(site(x) ? site(x).naam : x); }).join(', ') || '<span class=\"klein\">–</span>') + '</td><td>' + wanneer(u.laatstGezien) + '</td><td>' +\n      (u.superadmin ? '' : '<button class=\"k\" onclick=\"gebruikerVenster(\\'' + esc(u.email) + '\\')\">Wijzigen</button>') + '</td></tr>';\n  });\n  return html + '</table></div>';\n}\nfunction gebruikerVenster(email) {\n  var u = D.gebruikers.filter(function (x) { return x.email === email; })[0];\n  var voorstel = u.groepen.length ? u.groepen : (u.gevraagdeSite && site(u.gevraagdeSite) && site(u.gevraagdeSite).standaardGroep ? [site(u.gevraagdeSite).standaardGroep] : []);\n  $('vinhoud').innerHTML = '<h3>' + esc(u.naam) + '</h3><p class=\"klein\">' + esc(u.email) + (u.gevraagdeSite ? ' · vroeg toegang tot ' + esc(siteNaam(u.gevraagdeSite)) : '') + '</p>' +\n    '<label class=\"t\" for=\"g-status\">Status</label><select id=\"g-status\">' + ['Actief', 'Wacht', 'Geweigerd'].map(function (x) {\n      return '<option' + (x === (u.status === 'Wacht' ? 'Actief' : u.status) ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' +\n    '<label class=\"t\">Groepen</label><div class=\"vinkjes\">' + D.groepen.map(function (g) {\n      return '<label><input type=\"checkbox\" class=\"g-groep\" value=\"' + esc(g._id) + '\"' + (voorstel.indexOf(g._id) >= 0 ? ' checked' : '') + '>' + esc(g.naam) + '</label>'; }).join('') + '</div>' +\n    '<label class=\"vinkjes\" style=\"margin-top:6px\"><label><input type=\"checkbox\" id=\"g-reg\"' + (u.registraties ? ' checked' : '') + '>Mag registraties zien (als zijn groep dat mag)</label></label>' +\n    '<div class=\"fout\" id=\"vfout\"></div><div class=\"knoppen\"><button class=\"k hoofd\" id=\"g-ok\">Opslaan</button><button class=\"k weg\" id=\"g-weg\">Verwijderen</button><button class=\"k\" onclick=\"sluit()\">Annuleren</button></div>';\n  $('venster').hidden = false;\n  $('g-ok').onclick = function () {\n    var groepen = Array.prototype.filter.call(document.querySelectorAll('.g-groep'), function (x) { return x.checked; }).map(function (x) { return x.value; });\n    bewaarSA('gebruiker', { email: email, status: $('g-status').value, groepen: groepen, registraties: $('g-reg').checked });\n  };\n  $('g-weg').onclick = function () {\n    if (!confirm(u.naam + ' verwijderen? Die persoon moet dan opnieuw toegang vragen.')) return;\n    server('saVerwijderen', ['gebruiker', email], function (d) { D = d; sluit(); teken(); toast('Verwijderd'); }, function (m) { $('vfout').textContent = m; });\n  };\n}\n\n/* ---------- Groepen ---------- */\nfunction tekenGroepen() {\n  var r = Object.keys(D.rechten);\n  var html = '<div class=\"kaart\"><h2>Groepen <button class=\"k hoofd\" onclick=\"groepVenster()\">+ Nieuwe groep</button></h2>' +\n    '<p class=\"klein\">Een groep bepaalt welke sites iemand ziet en wat. Bv. Duracell = alleen de drankdatums, Sodexo = alles van hun site(s). Een groep kan meerdere sites hebben.</p>' +\n    '<table><tr><th>Groep</th><th>Sites</th>' + r.map(function (k) { return '<th class=\"c\">' + esc(D.rechten[k]) + '</th>'; }).join('') + '<th>Leden</th><th></th></tr>';\n  D.groepen.slice().sort(function (a, b) { return a.naam.localeCompare(b.naam); }).forEach(function (g) {\n    var leden = D.gebruikers.filter(function (u) { return u.groepen.indexOf(g._id) >= 0; }).length;\n    html += '<tr><td><b>' + esc(g.naam) + '</b></td><td>' + (g.sites || []).map(function (s) { return esc(site(s) ? site(s).naam : s); }).join(', ') + '</td>' +\n      r.map(function (k) { return '<td class=\"c\">' + (g.rechten && g.rechten[k] ? '✓' : '') + '</td>'; }).join('') +\n      '<td class=\"c\">' + leden + '</td><td><button class=\"k\" onclick=\"groepVenster(\\'' + esc(g._id) + '\\')\">Wijzigen</button></td></tr>';\n  });\n  return html + '</table></div>';\n}\nfunction groepVenster(id) {\n  var g = id ? JSON.parse(JSON.stringify(D.groepen.filter(function (x) { return x._id === id; })[0])) : { naam: '', sites: [], rechten: { meldingen: true, registraties: true } };\n  $('vinhoud').innerHTML = '<h3>' + (id ? 'Groep wijzigen' : 'Nieuwe groep') + '</h3>' +\n    '<label class=\"t\" for=\"r-naam\">Naam (bv. Sodexo Heist en Aarschot)</label><input type=\"text\" id=\"r-naam\" value=\"' + esc(g.naam) + '\">' +\n    '<label class=\"t\">Sites</label><div class=\"vinkjes\">' + D.sites.map(function (s) {\n      return '<label><input type=\"checkbox\" class=\"r-site\" value=\"' + esc(s._id) + '\"' + ((g.sites || []).indexOf(s._id) >= 0 ? ' checked' : '') + '>' + esc(siteNaam(s._id)) + '</label>'; }).join('') + '</div>' +\n    '<label class=\"t\">Mag zien of doen</label><div class=\"vinkjes\">' + Object.keys(D.rechten).map(function (k) {\n      return '<label><input type=\"checkbox\" class=\"r-recht\" value=\"' + k + '\"' + (g.rechten && g.rechten[k] ? ' checked' : '') + '>' + esc(D.rechten[k]) + '</label>'; }).join('') + '</div>' +\n    '<div class=\"fout\" id=\"vfout\"></div><div class=\"knoppen\"><button class=\"k hoofd\" id=\"r-ok\">Opslaan</button>' +\n    (id ? '<button class=\"k weg\" id=\"r-weg\">Verwijderen</button>' : '') + '<button class=\"k\" onclick=\"sluit()\">Annuleren</button></div>';\n  $('venster').hidden = false;\n  $('r-ok').onclick = function () {\n    var rechten = {};\n    Array.prototype.forEach.call(document.querySelectorAll('.r-recht'), function (x) { rechten[x.value] = x.checked; });\n    bewaarSA('groep', { id: id || '', naam: $('r-naam').value,\n      sites: Array.prototype.filter.call(document.querySelectorAll('.r-site'), function (x) { return x.checked; }).map(function (x) { return x.value; }), rechten: rechten });\n  };\n  if (id) $('r-weg').onclick = function () {\n    if (!confirm('Groep \"' + g.naam + '\" verwijderen? De leden verliezen de toegang die ze via deze groep hadden.')) return;\n    server('saVerwijderen', ['groep', id], function (d) { D = d; sluit(); teken(); toast('Verwijderd'); }, function (m) { $('vfout').textContent = m; });\n  };\n}\n\n/* ---------- Bedrijven ---------- */\nfunction tekenBedrijven() {\n  var html = '<div class=\"kaart\"><h2>Bedrijven <button class=\"k hoofd\" onclick=\"bedrijfVenster()\">+ Nieuw bedrijf</button></h2>' +\n    '<p class=\"klein\">Zet je een bedrijf uit, dan staan al zijn sites uit (QR-codes, app en dashboard).</p>';\n  D.bedrijven.forEach(function (b) {\n    var n = D.sites.filter(function (s) { return s.bedrijf === b._id; });\n    html += '<div class=\"rij\"><div><b>' + esc(b.naam) + '</b><br><span class=\"klein\">' + n.length + ' site(s): ' + n.map(function (s) { return esc(s.naam + ' ' + s.nummer); }).join(', ') + '</span></div>' +\n      '<div style=\"display:flex;gap:10px;align-items:center\"><button class=\"k\" onclick=\"bedrijfVenster(\\'' + esc(b._id) + '\\')\">Wijzigen</button>' +\n      schakelaar(b.actief !== false, \"zetBedrijf('\" + b._id + \"', this.checked)\", 'Bedrijf aan of uit') + '</div></div>';\n  });\n  return html + (D.bedrijven.length ? '' : '<p class=\"leeg\">Nog geen bedrijven.</p>') + '</div>';\n}\nfunction zetBedrijf(id, aan) {\n  var b = D.bedrijven.filter(function (x) { return x._id === id; })[0];\n  if (!aan && !confirm(b.naam + ' volledig uitzetten? Alle sites van dit bedrijf stoppen dan.')) { teken(); return; }\n  bewaarSA('bedrijf', { id: id, naam: b.naam, actief: aan }, aan ? 'Aangezet' : 'Uitgezet');\n}\nfunction bedrijfVenster(id) {\n  var b = id ? D.bedrijven.filter(function (x) { return x._id === id; })[0] : { naam: '', actief: true };\n  $('vinhoud').innerHTML = '<h3>' + (id ? 'Bedrijf wijzigen' : 'Nieuw bedrijf') + '</h3><label class=\"t\" for=\"b-naam\">Naam</label><input type=\"text\" id=\"b-naam\" value=\"' + esc(b.naam) + '\">' +\n    '<div class=\"fout\" id=\"vfout\"></div><div class=\"knoppen\"><button class=\"k hoofd\" id=\"b-ok\">Opslaan</button>' + (id ? '<button class=\"k weg\" id=\"b-weg\">Verwijderen</button>' : '') +\n    '<button class=\"k\" onclick=\"sluit()\">Annuleren</button></div>';\n  $('venster').hidden = false;\n  $('b-ok').onclick = function () { bewaarSA('bedrijf', { id: id || '', naam: $('b-naam').value, actief: b.actief !== false }); };\n  if (id) $('b-weg').onclick = function () {\n    if (!confirm('Bedrijf verwijderen?')) return;\n    server('saVerwijderen', ['bedrijf', id], function (d) { D = d; sluit(); teken(); toast('Verwijderd'); }, function (m) { $('vfout').textContent = m; });\n  };\n}\nfunction sluit() { $('venster').hidden = true; }\n\n// Start: onthouden login gebruiken\nverversToken = lees('saRT');\nif (verversToken) { $('loginknop').disabled = true; $('loginknop').textContent = 'Bezig…'; nieuwToken().then(laad, function () { toonLogin(''); }); }\nsetInterval(function () { if (D && idToken && $('venster').hidden) laad(); }, 120000);\n</script>\n</body>\n</html>\n";
var PRIVACY_HTML = "<!DOCTYPE html>\n<html lang=\"nl\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Privacyverklaring – YP Software Solutions</title>\n<style>\n  * { box-sizing: border-box; }\n  body { margin: 0; background: #F5F6F7; color: #17202A; font-family: -apple-system, \"Segoe UI\", Roboto, sans-serif; font-size: 15px; line-height: 1.55; }\n  header { background: #fff; border-top: 6px solid #0B6E78; border-bottom: 1px solid #E3E6EA; padding: 18px 20px 14px; position: relative; }\n  header h1 { margin: 0; font-size: 22px; padding-right: 130px; }\n  header p { margin: 4px 0 0; color: #56606B; font-size: 13px; }\n  .taal { position: absolute; top: 16px; right: 14px; display: flex; background: #F0F2F4; border-radius: 999px; padding: 3px; }\n  .taal button { border: none; background: transparent; font: inherit; font-size: 13px; font-weight: 700; color: #56606B; padding: 6px 10px; border-radius: 999px; cursor: pointer; }\n  .taal button.aan { background: #0B6E78; color: #fff; }\n  main { max-width: 760px; margin: 0 auto; padding: 8px 18px 40px; }\n  h2 { font-size: 18px; margin: 28px 0 8px; color: #0B6E78; }\n  h3 { font-size: 15px; margin: 18px 0 6px; }\n  table { border-collapse: collapse; width: 100%; background: #fff; border-radius: 10px; overflow: hidden; font-size: 14px; }\n  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #EEF0F2; vertical-align: top; }\n  th { background: #FAFBFC; font-size: 13px; color: #56606B; }\n  .kaart { background: #fff; border-radius: 12px; padding: 12px 14px; }\n  a { color: #0B6E78; }\n  footer { text-align: center; color: #56606B; font-size: 12px; padding: 0 16px 30px; }\n  [hidden] { display: none !important; }\n</style>\n</head>\n<body>\n<header>\n  <div class=\"taal\" role=\"group\" aria-label=\"Taal / Langue / Language\">\n    <button type=\"button\" id=\"t-nl\" lang=\"nl\" onclick=\"zetTaal('nl')\">NL</button>\n    <button type=\"button\" id=\"t-fr\" lang=\"fr\" onclick=\"zetTaal('fr')\">FR</button>\n    <button type=\"button\" id=\"t-en\" lang=\"en\" onclick=\"zetTaal('en')\">EN</button>\n  </div>\n  <h1 id=\"kop\">Privacyverklaring</h1>\n  <p id=\"sub\">Cleaning Melding &amp; Automaten app · versie van 7 december 2026</p>\n</header>\n\n<!-- ======================= NEDERLANDS ======================= -->\n<main lang=\"nl\" id=\"nl\">\n  <h2>1. Wie zijn wij?</h2>\n  <p>Deze privacyverklaring geldt voor de apps en QR-webpagina's van <b>YP Software Solutions</b>:</p>\n  <ul>\n    <li><b>Cleaning Melding</b>: meldingen en complimenten over sanitair en schoonmaak via QR-codes, registraties van de schoonmaakploeg en een overzicht voor de kuisploeg;</li>\n    <li><b>Automaten app</b>: beheer van drank-, snack- en koffieautomaten, voorraad en houdbaarheidsdata, en meldingen over koffieautomaten via QR-codes.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp<br>E-mail: <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Rolverdeling.</b> De apps worden gebruikt op de site van een bedrijf (de <i>klant</i>). Voor gegevens die op een site van de klant worden verzameld, is de klant verwerkingsverantwoordelijke en treedt YP Software Solutions op als verwerker namens de klant. Voor de gebruikersaccounts en de technische werking van de apps is YP Software Solutions verwerkingsverantwoordelijke.</p>\n\n  <h2>2. Welke gegevens verwerken we?</h2>\n  <p>We verzamelen alleen wat nodig is om een melding op te volgen of de apps te laten werken.</p>\n\n  <h3>Cleaning Melding – QR-pagina voor meldingen</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td>Alles in orde of er is een probleem, en welk probleem</td><td>Ja</td></tr>\n    <tr><td>Opmerking of compliment</td><td>Nee</td></tr>\n    <tr><td><b>Je naam</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Intern personeelsnummer</td><td>Nee</td></tr>\n    <tr><td>GSM- of intern telefoonnummer om je terug te bellen</td><td>Nee</td></tr>\n    <tr><td>Locatie van de QR-code, tijdstip en gekozen taal</td><td>Automatisch</td></tr>\n  </table>\n  <p>Opmerkingen in het Frans of Engels worden automatisch naar het Nederlands vertaald met Google Translate. Het origineel blijft bij de melding staan.</p>\n\n  <h3>Cleaning Melding – registratiepagina en overzicht van de kuisploeg</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td><b>Je naam</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Aangevinkte taken, locatie en tijdstip</td><td>Ja</td></tr>\n    <tr><td>Wie een melding als opgelost heeft gezet, en wanneer</td><td>Automatisch</td></tr>\n  </table>\n  <p>Je naam en gekozen taal worden ook in de browser van je gsm bewaard, zodat je ze niet telkens opnieuw moet typen.</p>\n\n  <h3>Automaten app – QR-pagina voor een koffieautomaat</h3>\n  <table>\n    <tr><th>Gegevens</th><th>Verplicht?</th></tr>\n    <tr><td>Welk probleem er is</td><td>Ja</td></tr>\n    <tr><td>Opmerking</td><td>Nee</td></tr>\n    <tr><td><b>Je naam</b> en <b>je e-mailadres</b></td><td><b>Ja</b></td></tr>\n    <tr><td>Maximaal 2 extra e-mailadressen</td><td>Nee</td></tr>\n    <tr><td>Automaat, locatie, tijdstip, referentienummer en taal</td><td>Automatisch</td></tr>\n  </table>\n  <p>Je krijgt een ontvangstbevestiging per e-mail en een tweede e-mail zodra het probleem is opgelost. De melding, met je naam en e-mailadres, wordt doorgestuurd naar de ontvangers die voor die automaat zijn ingesteld (bv. de cateraar of de klant).</p>\n\n  <h3>Gebruikers van de apps en het dashboard</h3>\n  <ul>\n    <li><b>Inloggen</b> via Firebase Authentication: met e-mail en wachtwoord, of bij Cleaning Melding ook met een Google-account.</li>\n    <li><b>Bewaard over jou:</b> naam, e-mailadres, status, rol en toegangsrechten, datum van aanvraag en wanneer je laatst actief was.</li>\n    <li><b>Logboek:</b> aanmelden, afmelden, ontgrendelen, bezoeken aan het dashboard en wijzigingen in de voorraad, met tijdstip. Wanneer iemand het dashboard van Cleaning Melding opent of lang openhoudt, krijgen de beheerders een pushmelding.</li>\n    <li><b>Pushmeldingen:</b> een code van je toestel (push-token) om meldingen te sturen.</li>\n    <li><b>Vingerafdruk:</b> de Automaten app kan je ontgrendelen met vingerafdruk of gezichtsherkenning. Dat gebeurt volledig door Android; de app krijgt je vingerafdruk nooit te zien.</li>\n  </ul>\n\n  <h3>Automaten app – foto's</h3>\n  <p>De camera wordt gebruikt om barcodes en QR-codes te scannen, een houdbaarheidsdatum van een etiket te lezen en voorraad te tellen. Die foto's worden op het toestel zelf verwerkt. Je kan ook een foto van een product opslaan. Het gaat altijd om foto's van producten, niet van personen.</p>\n\n  <h3>Wat we niet verwerken</h3>\n  <p>Geen GPS-locatie van je toestel, geen contacten, geen gevoelige gegevens, geen advertenties en geen tracking- of marketingcookies.</p>\n\n  <h2>3. Waarom en op welke grondslag?</h2>\n  <table>\n    <tr><th>Doel</th><th>Rechtsgrond (AVG art. 6)</th></tr>\n    <tr><td>Meldingen ontvangen, opvolgen en doorsturen. Je naam is verplicht om misbruik te voorkomen en om te weten bij wie we terechtkunnen met vragen.</td><td>Gerechtvaardigd belang van de klant</td></tr>\n    <tr><td>Je terugbellen</td><td>Toestemming (je vult je nummer zelf in)</td></tr>\n    <tr><td>Je per e-mail op de hoogte houden van je koffiemelding</td><td>Gerechtvaardigd belang</td></tr>\n    <tr><td>Accounts aanmaken, goedkeuren en beveiligen; logboeken</td><td>Uitvoering van de overeenkomst, beveiliging</td></tr>\n    <tr><td>Schoonmaak, voorraad en houdbaarheid opvolgen en rapporteren</td><td>Gerechtvaardigd belang van de klant</td></tr>\n    <tr><td>Foutopsporing en updates</td><td>Gerechtvaardigd belang van YP Software Solutions</td></tr>\n  </table>\n  <p>We gebruiken de gegevens niet voor andere doelen en verkopen ze nooit.</p>\n\n  <h2>4. Wie kan de gegevens zien?</h2>\n  <ul>\n    <li>Goedgekeurde gebruikers, volgens hun rol. Op het overzicht voor de kuisploeg zijn open meldingen met de naam van de melder zichtbaar.</li>\n    <li>De beheerders (YP Software Solutions en de beheerders van de klant).</li>\n    <li>De ontvangers die per koffieautomaat zijn ingesteld.</li>\n    <li>Technische dienstverleners: Google (Sheets, Docs, Apps Script, Gmail, Translate), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) en GitHub (alleen app-updates).</li>\n  </ul>\n\n  <h2>5. Waar worden de gegevens bewaard?</h2>\n  <p>Cleaning Melding: in een Google Sheet van YP Software Solutions. Automaten app: in Google Cloud Firestore (Firebase) en in een Google Doc voor de koffiemeldingen. Google kan gegevens ook buiten de Europese Economische Ruimte verwerken, op basis van de standaardcontractbepalingen van de Europese Commissie en het EU-VS Data Privacy Framework.</p>\n\n  <h2>6. Hoe lang bewaren we de gegevens?</h2>\n  <table>\n    <tr><th>Gegevens</th><th>Bewaartermijn</th></tr>\n    <tr><td>Meldingen en complimenten</td><td>12 maanden</td></tr>\n    <tr><td>Naam, intern nummer en telefoonnummer bij een melding</td><td>3 maanden nadat de melding is opgelost</td></tr>\n    <tr><td>Koffiemeldingen</td><td>12 maanden</td></tr>\n    <tr><td>Naam en e-mailadressen bij een koffiemelding</td><td>3 maanden nadat de melding is opgelost</td></tr>\n    <tr><td>Registraties van de schoonmaakploeg</td><td>24 maanden</td></tr>\n    <tr><td>Logboeken van aanmeldingen en dashboardbezoeken</td><td>6 maanden</td></tr>\n    <tr><td>Gebruikersaccounts</td><td>Verwijderd na 12 maanden zonder gebruik, of wanneer de gebruiker vertrekt</td></tr>\n    <tr><td>Automaten, voorraad en houdbaarheid</td><td>Zolang de klant de app gebruikt</td></tr>\n  </table>\n  <p>Na deze termijnen bewaren we alleen nog anonieme aantallen (bv. het aantal meldingen per plaats per maand). Wanneer een klant stopt, verwijderen we diens gegevens binnen 60 dagen, tenzij de klant een export vraagt.</p>\n\n  <h2>7. Beveiliging</h2>\n  <p>Alleen goedgekeurde gebruikers kunnen inloggen. Wachtwoorden worden beheerd door Firebase Authentication en zijn nooit leesbaar voor ons. Alle verbindingen zijn versleuteld (HTTPS).</p>\n\n  <h2>8. Toestemmingen op je gsm</h2>\n  <table>\n    <tr><th>Toestemming</th><th>Waarvoor</th></tr>\n    <tr><td>Internet en netwerkstatus</td><td>Gegevens ophalen en versturen</td></tr>\n    <tr><td>Meldingen</td><td>Nieuwe meldingen, toegangsaanvragen, houdbaarheid en voorraad</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Een link op een NFC-sticker schrijven</td></tr>\n    <tr><td>Camera (Automaten app)</td><td>Barcodes, QR-codes, etiketten en productfoto's</td></tr>\n    <tr><td>Vingerafdruk (Automaten app)</td><td>De app ontgrendelen</td></tr>\n    <tr><td>Apps installeren (Automaten app)</td><td>Updates installeren</td></tr>\n  </table>\n\n  <h2>9. Jouw rechten</h2>\n  <p>Je hebt het recht om je gegevens in te zien, te laten verbeteren of verwijderen, de verwerking te laten beperken, bezwaar te maken en je gegevens op te vragen. Gaf je toestemming (bv. voor je telefoonnummer), dan kan je die altijd intrekken. Mail naar <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a>; we antwoorden binnen één maand.</p>\n  <p>Ben je niet tevreden, dan kan je klacht indienen bij de Gegevensbeschermingsautoriteit, Drukpersstraat 35, 1000 Brussel – <a href=\"https://www.gegevensbeschermingsautoriteit.be\" target=\"_blank\" rel=\"noopener\">www.gegevensbeschermingsautoriteit.be</a>.</p>\n\n  <h2>10. Minderjarigen</h2>\n  <p>De apps zijn bedoeld voor gebruik op de werkplek en niet gericht op kinderen jonger dan 16 jaar.</p>\n\n  <h2>11. Wijzigingen</h2>\n  <p>We kunnen deze verklaring aanpassen als de apps veranderen. De datum bovenaan toont de laatste versie.</p>\n</main>\n\n<!-- ======================= FRANÇAIS ======================= -->\n<main lang=\"fr\" id=\"fr\" hidden>\n  <h2>1. Qui sommes-nous ?</h2>\n  <p>Cette déclaration de confidentialité s'applique aux applications et aux pages web QR de <b>YP Software Solutions</b> :</p>\n  <ul>\n    <li><b>Cleaning Melding</b> : signalements et compliments sur les sanitaires et le nettoyage via des codes QR, enregistrements de l'équipe de nettoyage et aperçu pour l'équipe ;</li>\n    <li><b>Automaten app</b> : gestion des distributeurs de boissons, de snacks et de café, du stock et des dates de péremption, et signalements sur les machines à café via des codes QR.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp (Belgique)<br>E-mail : <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Répartition des rôles.</b> Les applications sont utilisées sur le site d'une entreprise (le <i>client</i>). Pour les données collectées sur un site du client, le client est responsable du traitement et YP Software Solutions agit comme sous-traitant pour le compte du client. Pour les comptes utilisateurs et le fonctionnement technique des applications, YP Software Solutions est responsable du traitement.</p>\n\n  <h2>2. Quelles données traitons-nous ?</h2>\n  <p>Nous ne collectons que ce qui est nécessaire pour traiter un signalement ou faire fonctionner les applications.</p>\n\n  <h3>Cleaning Melding – page QR de signalement</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td>Tout est en ordre ou il y a un problème, et lequel</td><td>Oui</td></tr>\n    <tr><td>Remarque ou compliment</td><td>Non</td></tr>\n    <tr><td><b>Votre nom</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Numéro interne du personnel</td><td>Non</td></tr>\n    <tr><td>Numéro de GSM ou interne pour vous rappeler</td><td>Non</td></tr>\n    <tr><td>Emplacement du code QR, heure et langue choisie</td><td>Automatique</td></tr>\n  </table>\n  <p>Les remarques en français ou en anglais sont automatiquement traduites en néerlandais avec Google Traduction. L'original reste joint au signalement.</p>\n\n  <h3>Cleaning Melding – page d'enregistrement et aperçu de l'équipe de nettoyage</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td><b>Votre nom</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Tâches cochées, emplacement et heure</td><td>Oui</td></tr>\n    <tr><td>Qui a marqué un signalement comme résolu, et quand</td><td>Automatique</td></tr>\n  </table>\n  <p>Votre nom et la langue choisie sont aussi conservés dans le navigateur de votre GSM, pour ne pas devoir les retaper.</p>\n\n  <h3>Automaten app – page QR d'une machine à café</h3>\n  <table>\n    <tr><th>Données</th><th>Obligatoire ?</th></tr>\n    <tr><td>Quel est le problème</td><td>Oui</td></tr>\n    <tr><td>Remarque</td><td>Non</td></tr>\n    <tr><td><b>Votre nom</b> et <b>votre adresse e-mail</b></td><td><b>Oui</b></td></tr>\n    <tr><td>Au maximum 2 adresses e-mail supplémentaires</td><td>Non</td></tr>\n    <tr><td>Machine, emplacement, heure, numéro de référence et langue</td><td>Automatique</td></tr>\n  </table>\n  <p>Vous recevez un accusé de réception par e-mail, puis un second e-mail dès que le problème est résolu. Le signalement, avec votre nom et votre adresse e-mail, est transmis aux destinataires configurés pour cette machine (par ex. le traiteur ou le client).</p>\n\n  <h3>Utilisateurs des applications et du tableau de bord</h3>\n  <ul>\n    <li><b>Connexion</b> via Firebase Authentication : avec e-mail et mot de passe, ou pour Cleaning Melding aussi avec un compte Google.</li>\n    <li><b>Données conservées :</b> nom, adresse e-mail, statut, rôle et droits d'accès, date de la demande et dernière activité.</li>\n    <li><b>Journal :</b> connexions, déconnexions, déverrouillages, consultations du tableau de bord et modifications du stock, avec l'heure. Quand quelqu'un ouvre le tableau de bord de Cleaning Melding ou le laisse ouvert longtemps, les administrateurs reçoivent une notification.</li>\n    <li><b>Notifications push :</b> un code de votre appareil (jeton push) pour envoyer des notifications.</li>\n    <li><b>Empreinte digitale :</b> l'Automaten app peut être déverrouillée par empreinte digitale ou reconnaissance faciale. Cela est entièrement géré par Android ; l'application ne voit jamais votre empreinte.</li>\n  </ul>\n\n  <h3>Automaten app – photos</h3>\n  <p>L'appareil photo sert à scanner des codes-barres et des codes QR, à lire une date de péremption sur une étiquette et à compter le stock. Ces photos sont traitées sur l'appareil même. Vous pouvez aussi enregistrer une photo d'un produit. Il s'agit toujours de photos de produits, jamais de personnes.</p>\n\n  <h3>Ce que nous ne traitons pas</h3>\n  <p>Pas de localisation GPS de votre appareil, pas de contacts, pas de données sensibles, pas de publicité et pas de cookies de suivi ou de marketing.</p>\n\n  <h2>3. Pourquoi et sur quelle base ?</h2>\n  <table>\n    <tr><th>Finalité</th><th>Base légale (RGPD art. 6)</th></tr>\n    <tr><td>Recevoir, suivre et transmettre les signalements. Votre nom est obligatoire pour éviter les abus et savoir à qui s'adresser en cas de question.</td><td>Intérêt légitime du client</td></tr>\n    <tr><td>Vous rappeler</td><td>Consentement (vous indiquez vous-même votre numéro)</td></tr>\n    <tr><td>Vous tenir informé par e-mail de votre signalement café</td><td>Intérêt légitime</td></tr>\n    <tr><td>Créer, approuver et sécuriser les comptes ; journaux</td><td>Exécution du contrat, sécurité</td></tr>\n    <tr><td>Suivre et rapporter le nettoyage, le stock et les dates de péremption</td><td>Intérêt légitime du client</td></tr>\n    <tr><td>Correction d'erreurs et mises à jour</td><td>Intérêt légitime de YP Software Solutions</td></tr>\n  </table>\n  <p>Nous n'utilisons pas les données à d'autres fins et ne les vendons jamais.</p>\n\n  <h2>4. Qui peut voir les données ?</h2>\n  <ul>\n    <li>Les utilisateurs approuvés, selon leur rôle. Sur l'aperçu de l'équipe de nettoyage, les signalements ouverts sont visibles avec le nom de la personne qui a signalé.</li>\n    <li>Les administrateurs (YP Software Solutions et les administrateurs du client).</li>\n    <li>Les destinataires configurés pour chaque machine à café.</li>\n    <li>Prestataires techniques : Google (Sheets, Docs, Apps Script, Gmail, Traduction), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) et GitHub (uniquement les mises à jour de l'application).</li>\n  </ul>\n\n  <h2>5. Où les données sont-elles conservées ?</h2>\n  <p>Cleaning Melding : dans une Google Sheet de YP Software Solutions. Automaten app : dans Google Cloud Firestore (Firebase) et dans un Google Doc pour les signalements café. Google peut aussi traiter des données en dehors de l'Espace économique européen, sur la base des clauses contractuelles types de la Commission européenne et du EU-US Data Privacy Framework.</p>\n\n  <h2>6. Combien de temps conservons-nous les données ?</h2>\n  <table>\n    <tr><th>Données</th><th>Durée de conservation</th></tr>\n    <tr><td>Signalements et compliments</td><td>12 mois</td></tr>\n    <tr><td>Nom, numéro interne et téléphone liés à un signalement</td><td>3 mois après la résolution du signalement</td></tr>\n    <tr><td>Signalements café</td><td>12 mois</td></tr>\n    <tr><td>Nom et adresses e-mail liés à un signalement café</td><td>3 mois après la résolution du signalement</td></tr>\n    <tr><td>Enregistrements de l'équipe de nettoyage</td><td>24 mois</td></tr>\n    <tr><td>Journaux de connexion et de consultation du tableau de bord</td><td>6 mois</td></tr>\n    <tr><td>Comptes utilisateurs</td><td>Supprimés après 12 mois d'inactivité, ou au départ de l'utilisateur</td></tr>\n    <tr><td>Distributeurs, stock et dates de péremption</td><td>Tant que le client utilise l'application</td></tr>\n  </table>\n  <p>Après ces délais, nous ne conservons que des chiffres anonymes (par ex. le nombre de signalements par endroit et par mois). Si un client arrête, nous supprimons ses données dans les 60 jours, sauf s'il demande un export.</p>\n\n  <h2>7. Sécurité</h2>\n  <p>Seuls les utilisateurs approuvés peuvent se connecter. Les mots de passe sont gérés par Firebase Authentication et ne nous sont jamais lisibles. Toutes les connexions sont chiffrées (HTTPS).</p>\n\n  <h2>8. Autorisations sur votre GSM</h2>\n  <table>\n    <tr><th>Autorisation</th><th>Utilisation</th></tr>\n    <tr><td>Internet et état du réseau</td><td>Recevoir et envoyer des données</td></tr>\n    <tr><td>Notifications</td><td>Nouveaux signalements, demandes d'accès, péremption et stock</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Écrire un lien sur un autocollant NFC</td></tr>\n    <tr><td>Appareil photo (Automaten app)</td><td>Codes-barres, codes QR, étiquettes et photos de produits</td></tr>\n    <tr><td>Empreinte digitale (Automaten app)</td><td>Déverrouiller l'application</td></tr>\n    <tr><td>Installer des applications (Automaten app)</td><td>Installer les mises à jour</td></tr>\n  </table>\n\n  <h2>9. Vos droits</h2>\n  <p>Vous avez le droit d'accéder à vos données, de les faire rectifier ou effacer, d'en limiter le traitement, de vous y opposer et d'en obtenir une copie. Si vous avez donné votre consentement (par ex. pour votre numéro de téléphone), vous pouvez le retirer à tout moment. Écrivez à <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a> ; nous répondons dans un délai d'un mois.</p>\n  <p>Si vous n'êtes pas satisfait, vous pouvez introduire une plainte auprès de l'Autorité de protection des données, rue de la Presse 35, 1000 Bruxelles – <a href=\"https://www.autoriteprotectiondonnees.be\" target=\"_blank\" rel=\"noopener\">www.autoriteprotectiondonnees.be</a>.</p>\n\n  <h2>10. Mineurs</h2>\n  <p>Les applications sont destinées à un usage sur le lieu de travail et ne s'adressent pas aux enfants de moins de 16 ans.</p>\n\n  <h2>11. Modifications</h2>\n  <p>Nous pouvons adapter cette déclaration si les applications changent. La date en haut indique la dernière version.</p>\n</main>\n\n<!-- ======================= ENGLISH ======================= -->\n<main lang=\"en\" id=\"en\" hidden>\n  <h2>1. Who are we?</h2>\n  <p>This privacy statement applies to the apps and QR web pages of <b>YP Software Solutions</b>:</p>\n  <ul>\n    <li><b>Cleaning Melding</b>: reports and compliments about restrooms and cleaning via QR codes, logs by the cleaning team and an overview for the cleaning crew;</li>\n    <li><b>Automaten app</b>: management of drink, snack and coffee machines, stock and expiry dates, and coffee machine reports via QR codes.</li>\n  </ul>\n  <p class=\"kaart\">YP Software Solutions – Yves Polaster<br>Testeltsesteenweg 51, 3201 Langdorp (Belgium)<br>Email: <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a></p>\n  <p><b>Roles.</b> The apps are used at a company's site (the <i>client</i>). For data collected at a client's site, the client is the controller and YP Software Solutions acts as processor on the client's behalf. For user accounts and the technical operation of the apps, YP Software Solutions is the controller.</p>\n\n  <h2>2. What data do we process?</h2>\n  <p>We only collect what is needed to follow up a report or to make the apps work.</p>\n\n  <h3>Cleaning Melding – QR report page</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td>All good or there is a problem, and which problem</td><td>Yes</td></tr>\n    <tr><td>Comment or compliment</td><td>No</td></tr>\n    <tr><td><b>Your name</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Staff number</td><td>No</td></tr>\n    <tr><td>Mobile or internal phone number so we can call you back</td><td>No</td></tr>\n    <tr><td>Location of the QR code, time and chosen language</td><td>Automatic</td></tr>\n  </table>\n  <p>Comments in French or English are automatically translated into Dutch with Google Translate. The original stays with the report.</p>\n\n  <h3>Cleaning Melding – cleaning log page and cleaning crew overview</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td><b>Your name</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Tasks ticked, location and time</td><td>Yes</td></tr>\n    <tr><td>Who marked a report as solved, and when</td><td>Automatic</td></tr>\n  </table>\n  <p>Your name and chosen language are also stored in your phone's browser, so you don't have to type them again.</p>\n\n  <h3>Automaten app – QR page for a coffee machine</h3>\n  <table>\n    <tr><th>Data</th><th>Required?</th></tr>\n    <tr><td>What the problem is</td><td>Yes</td></tr>\n    <tr><td>Comment</td><td>No</td></tr>\n    <tr><td><b>Your name</b> and <b>your email address</b></td><td><b>Yes</b></td></tr>\n    <tr><td>Up to 2 extra email addresses</td><td>No</td></tr>\n    <tr><td>Machine, location, time, reference number and language</td><td>Automatic</td></tr>\n  </table>\n  <p>You receive a confirmation email, and a second email as soon as the problem is fixed. The report, with your name and email address, is forwarded to the recipients set up for that machine (e.g. the caterer or the client).</p>\n\n  <h3>Users of the apps and the dashboard</h3>\n  <ul>\n    <li><b>Sign-in</b> via Firebase Authentication: with email and password, or for Cleaning Melding also with a Google account.</li>\n    <li><b>Stored about you:</b> name, email address, status, role and access rights, date of request and when you were last active.</li>\n    <li><b>Log:</b> sign-ins, sign-outs, unlocks, dashboard visits and stock changes, with time. When someone opens the Cleaning Melding dashboard or keeps it open for a long time, the administrators get a notification.</li>\n    <li><b>Push notifications:</b> a code for your device (push token) to send notifications.</li>\n    <li><b>Fingerprint:</b> the Automaten app can be unlocked with your fingerprint or face. This is handled entirely by Android; the app never sees your fingerprint.</li>\n  </ul>\n\n  <h3>Automaten app – photos</h3>\n  <p>The camera is used to scan barcodes and QR codes, to read an expiry date from a label and to count stock. These photos are processed on the device itself. You can also save a photo of a product. These are always photos of products, never of people.</p>\n\n  <h3>What we do not process</h3>\n  <p>No GPS location of your device, no contacts, no sensitive data, no advertising and no tracking or marketing cookies.</p>\n\n  <h2>3. Why, and on what legal basis?</h2>\n  <table>\n    <tr><th>Purpose</th><th>Legal basis (GDPR art. 6)</th></tr>\n    <tr><td>Receiving, following up and forwarding reports. Your name is required to prevent misuse and so we know whom to contact with questions.</td><td>Legitimate interest of the client</td></tr>\n    <tr><td>Calling you back</td><td>Consent (you enter your number yourself)</td></tr>\n    <tr><td>Keeping you informed by email about your coffee report</td><td>Legitimate interest</td></tr>\n    <tr><td>Creating, approving and securing accounts; logs</td><td>Performance of the contract, security</td></tr>\n    <tr><td>Following up and reporting on cleaning, stock and expiry dates</td><td>Legitimate interest of the client</td></tr>\n    <tr><td>Troubleshooting and updates</td><td>Legitimate interest of YP Software Solutions</td></tr>\n  </table>\n  <p>We do not use the data for any other purpose and never sell it.</p>\n\n  <h2>4. Who can see the data?</h2>\n  <ul>\n    <li>Approved users, according to their role. On the cleaning crew overview, open reports are visible with the name of the person who reported them.</li>\n    <li>The administrators (YP Software Solutions and the client's administrators).</li>\n    <li>The recipients set up for each coffee machine.</li>\n    <li>Technical service providers: Google (Sheets, Docs, Apps Script, Gmail, Translate), Google Firebase (Authentication, Firestore, Cloud Messaging, Hosting) and GitHub (app updates only).</li>\n  </ul>\n\n  <h2>5. Where is the data stored?</h2>\n  <p>Cleaning Melding: in a Google Sheet owned by YP Software Solutions. Automaten app: in Google Cloud Firestore (Firebase) and in a Google Doc for coffee reports. Google may also process data outside the European Economic Area, based on the European Commission's standard contractual clauses and the EU-US Data Privacy Framework.</p>\n\n  <h2>6. How long do we keep the data?</h2>\n  <table>\n    <tr><th>Data</th><th>Retention period</th></tr>\n    <tr><td>Reports and compliments</td><td>12 months</td></tr>\n    <tr><td>Name, staff number and phone number with a report</td><td>3 months after the report is solved</td></tr>\n    <tr><td>Coffee reports</td><td>12 months</td></tr>\n    <tr><td>Name and email addresses with a coffee report</td><td>3 months after the report is solved</td></tr>\n    <tr><td>Cleaning team logs</td><td>24 months</td></tr>\n    <tr><td>Logs of sign-ins and dashboard visits</td><td>6 months</td></tr>\n    <tr><td>User accounts</td><td>Deleted after 12 months without use, or when the user leaves</td></tr>\n    <tr><td>Machines, stock and expiry dates</td><td>As long as the client uses the app</td></tr>\n  </table>\n  <p>After these periods we only keep anonymous counts (e.g. the number of reports per place per month). When a client stops, we delete its data within 60 days, unless the client asks for an export.</p>\n\n  <h2>7. Security</h2>\n  <p>Only approved users can sign in. Passwords are managed by Firebase Authentication and are never readable by us. All connections are encrypted (HTTPS).</p>\n\n  <h2>8. Permissions on your phone</h2>\n  <table>\n    <tr><th>Permission</th><th>Used for</th></tr>\n    <tr><td>Internet and network state</td><td>Receiving and sending data</td></tr>\n    <tr><td>Notifications</td><td>New reports, access requests, expiry dates and stock</td></tr>\n    <tr><td>NFC (Cleaning Melding)</td><td>Writing a link to an NFC sticker</td></tr>\n    <tr><td>Camera (Automaten app)</td><td>Barcodes, QR codes, labels and product photos</td></tr>\n    <tr><td>Fingerprint (Automaten app)</td><td>Unlocking the app</td></tr>\n    <tr><td>Install apps (Automaten app)</td><td>Installing updates</td></tr>\n  </table>\n\n  <h2>9. Your rights</h2>\n  <p>You have the right to access your data, have it corrected or deleted, restrict its processing, object to it and receive a copy. If you gave consent (e.g. for your phone number), you can withdraw it at any time. Email <a href=\"mailto:yves.polaster@gmail.com\">yves.polaster@gmail.com</a>; we reply within one month.</p>\n  <p>If you are not satisfied, you can lodge a complaint with the Belgian Data Protection Authority, Rue de la Presse 35, 1000 Brussels – <a href=\"https://www.dataprotectionauthority.be\" target=\"_blank\" rel=\"noopener\">www.dataprotectionauthority.be</a>.</p>\n\n  <h2>10. Minors</h2>\n  <p>The apps are intended for use in the workplace and are not aimed at children under 16.</p>\n\n  <h2>11. Changes</h2>\n  <p>We may update this statement when the apps change. The date at the top shows the latest version.</p>\n</main>\n\n<footer>© 2026 YP Software Solutions – Yves Polaster</footer>\n\n<script>\n  var KOP = {\n    nl: ['Privacyverklaring', 'Cleaning Melding & Automaten app · versie van 7 december 2026'],\n    fr: ['Déclaration de confidentialité', 'Cleaning Melding & Automaten app · version du 7 décembre 2026'],\n    en: ['Privacy statement', 'Cleaning Melding & Automaten app · version of 7 December 2026']\n  };\n  function zetTaal(t) {\n    if (!KOP[t]) t = 'nl';\n    ['nl', 'fr', 'en'].forEach(function (x) {\n      document.getElementById(x).hidden = x !== t;\n      document.getElementById('t-' + x).classList.toggle('aan', x === t);\n    });\n    document.documentElement.lang = t;\n    document.getElementById('kop').textContent = KOP[t][0];\n    document.getElementById('sub').textContent = KOP[t][1];\n    document.title = KOP[t][0] + ' – YP Software Solutions';\n    try { localStorage.setItem('privacyTaal', t); } catch (e) { }\n  }\n  var START_TAAL = '';\n  var gekozen = START_TAAL;\n  try { if (!gekozen) gekozen = new URLSearchParams(location.search).get('taal') || ''; } catch (e) { }\n  try { if (!gekozen) gekozen = localStorage.getItem('privacyTaal') || ''; } catch (e) { }\n  if (!KOP[gekozen]) { var nav = (navigator.language || '').toLowerCase(); gekozen = /^fr/.test(nav) ? 'fr' : /^en/.test(nav) ? 'en' : 'nl'; }\n  zetTaal(gekozen);\n</script>\n</body>\n</html>\n";
