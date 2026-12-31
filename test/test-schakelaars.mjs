// Test van de schakelaars en pakketten in het Cleaning-script. Alles in het geheugen, niets gaat naar Google.
import {join} from "node:path";
import {maakScript} from "./nep-google.mjs";
const T = n => n.padEnd(120, "x");
const w = maakScript([join(import.meta.dirname, "..", "google-apps-script", "Code.gs")], {wie: {
  [T("baas")]: {uid: "baas", email: "yves.polaster@gmail.com"}, [T("ploeg")]: {uid: "ploeg", email: "ploeg@voorbeeld.test", key: "AIzaSyAPqb"},
  [T("klant")]: {uid: "klant", email: "klant@voorbeeld.test"}}});
let ok = 0, nok = 0;
const is = (naam, a, b = true) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { nok++; console.log("FOUT", naam, "\n   kreeg", JSON.stringify(a), "\n   wou  ", JSON.stringify(b)); } };
const bladen = {
  Bedrijven: [["ID", "Naam", "Aangemaakt"], ["B1", "Voorbeeld Bakkerij", ""]],
  Sites: [["Code", "BedrijfID", "Naam", "Aangemaakt"], ["T101", "B1", "Gent", ""], ["T102", "B1", "Brugge", ""]],
  Gebruikers: [["Email", "Naam", "Voornaam", "Status", "Rol", "Aangevraagd", "LaatstGezien", "PushToken", "Registraties", "Bedrijf", "Site"],
    ["ploeg@voorbeeld.test", "Ploeg", "P", "Actief", "Gebruiker", new Date(), new Date(), "gsm-ploeg", "", "B1", "T101"],
    ["admin@voorbeeld.test", "Admin", "A", "Actief", "Bedrijfsadmin", new Date(), new Date(), "gsm-admin", "", "B1", ""]],
  Locaties: [["ID", "Gebouw", "Verdieping", "Ruimte", "Plaats", "Nummer", "Naam", "Aangemaakt", "Soort", "Keuzes", "Kleur", "Site"],
    ["g1", "", "", "WC", "", "", "WC Gent", "", "Sanitair", "", "", "T101"], ["g2", "", "", "WC", "", "", "Reg Gent", "", "Registratie", "", "", "T101"],
    ["b1", "", "", "WC", "", "", "WC Brugge", "", "Sanitair", "", "", "T102"], ["h1", "", "", "WC", "", "", "WC Heist", "", "Sanitair", "", "", ""]],
  Instellingen: [["Instelling", "Waarde"], ["Logo 1", "https://voorbeeld.test/logo.png"], ["Logo 2", ""]]};
for (const [n, d] of Object.entries(bladen)) { w.vers().SpreadsheetApp.getActive().insertSheet(n).d = d; }
const pagina = p => w.get({...p, html: "1"}).data;
const meld = (locId, extra) => w.post({fn: "verstuurMelding", args: [{locId, soort: "Probleem", probleem: "Zeep op", naam: "Jan", ...extra}]});
const app = (action, wie = "ploeg", p = {}) => w.get({action, token: T(wie), ...p});
const LEEG = {uit: []};

// Zonder schakelaars: alles zoals vroeger
is("pagina werkt", /Voorbeeld|WC Gent/.test(pagina({loc: "g1"}).html));
is("talen zichtbaar", !/class="taal" style="display:none"/.test(pagina({loc: "g1"}).html) && /ALLEEN_NL = false/.test(pagina({loc: "g1"}).html));
is("logo zichtbaar", pagina({loc: "g1"}).html.includes("logo.png"));
is("registratiepagina", /Reg Gent/.test(pagina({loc: "g2"}).html));
is("melding", meld("g1"), {ok: true, data: {dubbel: false}});
is("push naar ploeg en admin", w.push.map(m => m.token).sort(), ["gsm-admin", "gsm-ploeg"]);
is("melding Brugge", meld("b1").ok); is("melding Heist", meld("h1").ok);
is("app ziet enkel Gent", app("meldingen").data.map(m => m.locatie), ["WC Gent"]);
is("status zonder uit", app("status").data.uit, []);
is("registratie", w.post({fn: "verstuurRegistratie", args: [{locId: "g2", naam: "An", taken: ["vloer"]}]}).ok);
is("app registraties", app("registraties").data.length, 1);
is("overzicht alles", w.post({fn: "overzichtData", args: [""]}).data.meldingen.length, 3);
is("schakelaars", w.get({action: "schakelaars"}).data, {alles: true, uitSites: [], qrUit: {}});

// Basic: 25 QR, NL, geen registraties, geen dashboard, geen logo
w.zet("T101", {uit: ["c.talen", "c.dashboard", "c.personen", "c.voorraad", "c.registraties", "c.logos", "c.sites", "c.verbruik", "c.pdf"], maxQr: 25});
is("Basic: enkel NL", /class="taal" style="display:none"/.test(pagina({loc: "g1"}).html) && /ALLEEN_NL = true/.test(pagina({loc: "g1"}).html));
is("Basic: geen logo", pagina({loc: "g1"}).html.includes("logo.png"), false);
is("Basic: oude registratie-QR", pagina({loc: "g2"}).title, "Niet actief");
is("Basic: registreren geweigerd", w.post({fn: "verstuurRegistratie", args: [{locId: "g2", naam: "An", taken: ["vloer"]}]}), {ok: false, error: "Niet actief."});
is("Basic: app geen registraties", [app("status").data.registraties, app("status").data.soortenUit, app("registraties").data.length], [false, ["Registratie"], 0]);
is("Basic: gegevens blijven", w.bladen.get("Registraties").d.length, 2);
is("Brugge onveranderd", /ALLEEN_NL = false/.test(pagina({loc: "b1"}).html));
const nieuw = (n, p = {}) => app("locatieOpslaan", "ploeg", {soort: "Sanitair", ruimte: "WC " + n, naam: "WC " + n, ...p});
is("Basic: sanitair zonder registratie-QR", "registratie" in nieuw(1).data, false);
for (let i = 2; i <= 23; i++) nieuw(i);
is("25 QR bereikt", w.bladen.get("Locaties").d.filter(r => r[11] === "T101").length, 25);
is("26e geweigerd", [nieuw(99).ok, nieuw(99).code], [false, "MAX_QR"]);
is("bestaande wijzigen mag", nieuw(1, {id: "g1", naam: "WC Gent"}).ok);
is("Registratie-QR maken geweigerd", app("locatieOpslaan", "ploeg", {soort: "Registratie", ruimte: "x", naam: "x"}).error, "Niet actief.");
w.zet("T101", {maxQr: 26});
is("laatste plaats: geen registratie-QR erbij", nieuw(50).data.registratie, "vol");
is("hoofdbeheerder kiest site", app("locatieOpslaan", "baas", {soort: "Douche", ruimte: "D", naam: "D", site: "T102"}).data.site, "T102");

// Onderdelen los
w.zet("T101", {uit: ["c.push"]}); w.push.length = 0;
is("push uit: melding wel", meld("g1", {probleem: "Vuil"}).ok); is("push uit: geen push", w.push.length, 0);
w.zet("T101", {uit: ["c.overzicht"]});
is("overzicht uit", pagina({overzicht: "1", site: "T101"}).title, "Niet actief");
is("overzicht uit: data", w.post({fn: "overzichtData", args: ["T101"]}).error, "Niet actief.");
is("overzicht zonder site: Gent weg", w.post({fn: "overzichtData", args: [""]}).data.meldingen.map(m => m.locatie).sort(), ["WC Brugge", "WC Heist"]);
const idVan = loc => w.bladen.get("Meldingen").d.find(r => r[2] === loc)[0];
is("oplossen waar overzicht uit staat", w.post({fn: "oplossenWeb", args: [idVan("g1"), "Jan", ""]}).error, "Niet actief.");
is("oplossen van andere site", w.post({fn: "oplossenWeb", args: [idVan("b1"), "Jan", "T101"]}).ok, false);
is("oplossen eigen site", w.post({fn: "oplossenWeb", args: [idVan("b1"), "Jan", "T102"]}).data, {al: false, door: "Jan"});
is("overzichtspagina geeft site mee", /oplossenWeb\(m\.id, naam, "T102"\)/.test(pagina({overzicht: "1", site: "T102"}).html));
w.zet("T101", {uit: ["c.meldingen", "c.app", "c.push", "c.overzicht", "c.nfc", "c.talen", "c.dashboard", "c.logos"]});
is("meldingen uit: Niet actief", pagina({loc: "g1"}).title, "Niet actief");
is("meldingen uit: geweigerd", meld("g1", {probleem: "Vuil"}), {ok: false, error: "Niet actief."});
is("app dicht", [app("status").ok, app("status").code], [false, "BUITEN_GEBRUIK"]);
is("registratie werkt nog", /Reg Gent/.test(pagina({loc: "g2"}).html));

// Dashboard met de rechten van de klant
w.docs.set("dashboardUsers/klant", {status: "approved", role: "admin", sites: ["T101", "T102"], sections: []});
is("dashboard Gent dicht", w.post({fn: "fbDashboard", args: [T("klant"), "T101", ""]}).error, "Niet actief.");
is("dashboard Brugge open", w.post({fn: "fbDashboard", args: [T("klant"), "T102", ""]}).data.registraties, []);
w.docs.set("heistMembers/baas", {superadmin: true});
is("hoofdbeheerder ziet Gent", w.post({fn: "fbDashboard", args: [T("baas"), "T101", ""]}).data.registraties.length, 1);

// Einde van de licentie
const dag = 86400000;
w.zet("T101", {totC: new Date(Date.now() - 1000)});
is("licentie voorbij: pagina", pagina({loc: "g1"}).title, "Niet actief"); is("licentie voorbij: app", app("status").ok, false);
is("licentie C telt niet voor A", w.get({action: "schakelaars"}).data.uitSites, []);
w.zet("T101", {totA: new Date(Date.now() - 1000)});
is("licentie A voorbij: oude app", w.get({action: "schakelaars"}).data.uitSites, ["T101"]); is("Cleaning werkt dan nog", /WC Gent/.test(pagina({loc: "g1"}).html));
w.zet("T101", {totA: new Date(Date.now() + 5 * dag), totC: new Date(Date.now() + 30 * dag)});
w.docs.set("sites/T101", {name: "Gent", company: "Voorbeeld Bakkerij"});
w.vers().testperiodesControleren_(); w.vers().testperiodesControleren_();
is("één mail, enkel Automaten app", [w.mails.length, /Bakkerij Gent \(T101\), Automaten app/.test(w.mails[0]?.body), /Cleaning/.test(w.mails[0]?.body.split("\n\n")[1])], [1, true, false]);
w.zet("T101", {totA: new Date(Date.now() + 6 * dag)}); w.vers().testperiodesControleren_();
is("nieuwe einddatum: opnieuw mail", w.mails.length, 2);

// Oude instelling per bedrijf: site met eigen schakelaars volgt die
w.props.set("SCHAKELAARS", JSON.stringify({alles: true, bedrijven: {"voorbeeld bakkerij": {naam: "Voorbeeld Bakkerij", stand: "uit", sites: []}}}));
is("oude instelling", [/WC Gent/.test(pagina({loc: "g1"}).html), pagina({loc: "b1"}).title], [true, "Tijdelijk buiten gebruik"]);
w.props.set("SCHAKELAARS", JSON.stringify({alles: false}));
is("hoofdknop uit", pagina({loc: "g1"}).title, "Tijdelijk buiten gebruik"); w.props.delete("SCHAKELAARS");

// Firestore antwoordt niet: laatst bekende stand
w.zet("T101", {uit: ["c.talen"], maxQr: 25}); pagina({loc: "g1"}); w.cache.clear(); w.fout = true;
is("storing: laatst bekende stand", /ALLEEN_NL = true/.test(pagina({loc: "g1"}).html)); w.fout = false; w.cache.clear();
const voor = w.lezingen; for (let i = 0; i < 20; i++) pagina({loc: "g1"});
is("20 scans, 1 keer lezen", w.lezingen - voor, 1);
w.zet("T101", null); is("schakelaars weg: alles aan", /ALLEEN_NL = false/.test(pagina({loc: "g1"}).html)); is("onthouden stand opgeruimd", w.props.has("SS_T101"), false);
console.log(ok + " geslaagd, " + nok + " mislukt"); process.exit(nok ? 1 : 0);
