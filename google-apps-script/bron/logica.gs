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
var SCAN_HTML = "";
var OVERZICHT_HTML = "";
var REG_HTML = "";
var DASH_HTML = "";
var SA_HTML = "";
var PRIVACY_HTML = "";
