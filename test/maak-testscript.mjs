// Maakt een versie van Code.gs voor de test-Sheet: alles wijst naar het testproject, niets naar de echte omgeving.
// Gebruik: node test/maak-testscript.mjs <sdkconfig.json van het testproject> <uitvoer.gs> [adres van de test-web-app]
import {readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
const [config, uit, webapp = "https://voorbeeld.invalid/exec"] = process.argv.slice(2);
const {projectId: P, apiKey: K} = JSON.parse(readFileSync(config, "utf8").match(/\{[\s\S]*\}/)[0]);
if (!/test/.test(P)) throw new Error("Geen testproject: " + P);
let t = readFileSync(join(import.meta.dirname, "..", "google-apps-script", "Code.gs"), "utf8");
t = t.replace(/https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/g, webapp).replace(/AIza[\w-]{35}/g, K)
  .replace(/cleaning-melding-app|colastock-dadcc|sodexo-meldingen/g, P);
if (process.env.SHEET) t = t.replace(/SpreadsheetApp\.getActive\(\)/g, `SpreadsheetApp.openById("${process.env.SHEET}")`);
const over = t.match(/cleaning-melding-app|colastock-dadcc|sodexo-meldingen|AKfycb[\w-]+/g)?.filter(x => !webapp.includes(x));
if (over?.length) throw new Error("Nog echte adressen: " + over);
writeFileSync(uit, t); console.log("klaar", t.length, [...new Set(t.match(/AIza[\w-]+/g))].length + " sleutel");
