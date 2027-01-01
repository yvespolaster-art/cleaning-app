// Maakt een versie van Code.gs voor de test-Sheet: alles wijst naar het testproject, niets naar de echte omgeving.
// Gebruik: node test/maak-testscript.mjs <sdkconfig.json van het testproject> <uitvoer.gs> [adres van de test-web-app]
import {readFileSync, writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
const [config, uit, webapp = "https://voorbeeld.invalid/exec"] = process.argv.slice(2);
const {projectId: P, apiKey: K} = JSON.parse(readFileSync(config, "utf8").match(/\{[\s\S]*\}/)[0]);
if (!/test/.test(P)) throw new Error("Geen testproject: " + P);
let t = readFileSync(join(import.meta.dirname, "..", "google-apps-script", "Code.gs"), "utf8");
t = t.replace(/https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/g, webapp).replace(/AIza[\w-]{35}/g, K)
  .replace(/cleaning-melding-app|colastock-dadcc|sodexo-meldingen/g, P);
if (process.env.SHEET) t = t.replace(/SpreadsheetApp\.getActive\(\)/g, `SpreadsheetApp.openById("${process.env.SHEET}")`);
// Los script (niet in de Sheet zelf): een documentslot bestaat daar niet.
t = t.replace(/getDocumentLock/g, "getScriptLock");
const hash = createHash("sha256").update(JSON.parse(readFileSync(join(import.meta.dirname, "../../pakketten-werk/test-omgeving/testgebruikers.json"), "utf8")).wachtwoord).digest("base64");
if (process.env.SHEET) t += `\nvar TEST_SHEET = "${process.env.SHEET}", TEST_HASH = "${hash}";` + readFileSync(join(import.meta.dirname, "testvullen.gs"), "utf8");
const over = t.match(/cleaning-melding-app|colastock-dadcc|sodexo-meldingen|AKfycb[\w-]+/g)?.filter(x => !webapp.includes(x));
if (over?.length) throw new Error("Nog echte adressen: " + over);
writeFileSync(uit, t); console.log("klaar", t.length, [...new Set(t.match(/AIza[\w-]+/g))].length + " sleutel");
