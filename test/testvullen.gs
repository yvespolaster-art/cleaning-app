
/* ---------- Enkel in de test-Sheet: verzonnen gegevens klaarzetten (functie testVullen) ---------- */
function testVullen() {
  if (!/test/.test(FS_PROJECT)) throw new Error('Alleen voor het testproject');
  var ss = SpreadsheetApp.openById(TEST_SHEET), nu = new Date();
  if (!/TEST/.test(ss.getName())) throw new Error('Geen test-Sheet');
  installeer();
  var blad = function (n, kop, rijen) {
    var s = ss.getSheetByName(n) || ss.insertSheet(n); s.clearContents();
    var d = [kop].concat(rijen); s.getRange(1, 1, d.length, kop.length).setNumberFormat('@').setValues(d);
  };
  blad(TAB_BEDRIJVEN, KOP_BEDRIJVEN, [['B1', 'Voorbeeld Bakkerij', ''], ['B2', 'Voorbeeld Kantoor', '']]);
  blad(TAB_SITES, KOP_SITES, [['T101', 'B1', 'Gent', ''], ['T102', 'B1', 'Brugge', ''], ['T201', 'B2', 'Hasselt', '']]);
  blad(TAB_GEBRUIKERS, KOP_GEBRUIKERS, [['klant@voorbeeld.test', 'Klant', 'An', 'Actief', 'Bedrijfsadmin', '', '', '', '', 'B1', ''],
    ['kijker@voorbeeld.test', 'Ploeg', 'Jo', 'Actief', 'Gebruiker', '', '', '', '', 'B1', 'T101']]);
  var loc = []; [['a', 38, 'T101'], ['b', 23, 'T201']].forEach(function (x) { for (var i = 0; i < x[1]; i++) loc.push([x[0] + i, '', '', 'WC', '', '', 'WC ' + i, '', 'Sanitair', '', '', x[2]]); });
  blad(TAB_LOCATIES, KOP_LOCATIES, loc);
  ss.getSheetByName(TAB_LOCATIES).getRange(2, 8, loc.length, 1).setNumberFormat('General').setValue(nu);
  [[TAB_MELDINGEN, KOP_MELDINGEN], [TAB_REGISTRATIES, KOP_REGISTRATIES], [TAB_VOORRAAD, KOP_VOORRAAD], [TAB_VOORRAADLOG, KOP_VOORRAADLOG], [TAB_BESTELLIJST, KOP_BESTELLIJST]]
    .forEach(function (x) { blad(x[0], x[1], []); ss.getSheetByName(x[0]).getDataRange().setNumberFormat('General'); });
  var w = function (v) {
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(w) } };
    if (v && typeof v === 'object') return { mapValue: { fields: velden(v) } };
    return fsWaarde_(v);
  }, velden = function (o) { var f = {}; Object.keys(o).forEach(function (k) { f[k] = w(o[k]); }); return f; };
  var over = function (n) { return new Date(Date.now() + n * 864e5).toISOString().slice(0, 10); }, stock = {};
  [[90, 'Drankmagazijn', 'Cola (blikje)', 96], [60, 'Drankmagazijn', 'Water (flesje)', 48], [40, 'Cafetaria', 'Cola (blikje)', 12], [5, 'Cafetaria', 'Fanta (blikje)', 4],
    [50, 'Snoep magazijn', 'Mars', 32], [20, 'Snoep automaat', 'Mars', 7]].forEach(function (x) { stock['batch:' + over(x[0]) + '|' + x[1] + '|' + x[2]] = x[3]; });
  var dash = function (naam, sites, rol) { return { email: naam + '@voorbeeld.test', status: 'approved', role: rol, sites: sites, createdAt: nu, sections: ['meldingen', 'registraties', 'drank', 'snoep', 'koffie'] }; };
  // Alles van een vorige test weg, dan opnieuw vullen.
  var weg = []; ['siteSchakelaars', 'siteLicenties', 'upgradeAanvragen'].forEach(function (n) { fsLijst_(n).forEach(function (d) { weg.push({ delete: fsNaam_(n + '/' + d.id) }); }); });
  if (weg.length) fsCommit_(weg);
  fsCommit_([['heistMembers/test-baas', { email: 'baas@voorbeeld.test', status: 'admin', site: '1460', superadmin: true }],
    ['heistMembers/test-ploeg', { email: 'ploeg@voorbeeld.test', status: 'admin', site: 'T101' }],
    ['dashboardUsers/test-klant', dash('klant', ['T101', 'T102'], 'admin')], ['dashboardUsers/test-kijker', dash('kijker', ['T101'], 'kijker')],
    ['sites/T101', { name: 'Gent', company: 'Voorbeeld Bakkerij' }], ['sites/T102', { name: 'Brugge', company: 'Voorbeeld Bakkerij' }], ['sites/T201', { name: 'Hasselt', company: 'Voorbeeld Kantoor' }],
    ['sites/T101/heistInventory/current', { stock: stock, packs: { 'cola (blikje)': 24 }, lastLogId: '' }]
  ].map(function (x) { return { update: { name: fsNaam_(x[0]), fields: velden(x[1]) } }; }));
  // Testgebruikers met een bevestigd e-mailadres; het wachtwoord staat enkel op de laptop, hier alleen de hash.
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/projects/' + FS_PROJECT + '/accounts:batchCreate', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FS_PROJECT },
    payload: JSON.stringify({ hashAlgorithm: 'SHA256', rounds: 1, allowOverwrite: true, users: ['baas', 'klant', 'kijker', 'ploeg'].map(function (n) {
      return { localId: 'test-' + n, email: n + '@voorbeeld.test', emailVerified: true, displayName: n, passwordHash: TEST_HASH }; }) }) });
  if (r.getResponseCode() !== 200 || JSON.parse(r.getContentText()).error) throw new Error('Gebruikers: ' + r.getContentText().slice(0, 300));
  CacheService.getScriptCache().removeAll(['siteSchakelaars']);
  syncNaarFirestore();
  console.log('Testgegevens klaar: ' + loc.length + ' QR-codes');
}
