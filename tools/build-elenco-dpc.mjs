#!/usr/bin/env node
// Aggiorna l'Elenco A DPC della Liguria (dpc-liguria.js) dal foglio allegato alla
// circolare Federfarma Liguria "DPC. Aggiornamento elenco A".
//
// L'allegato e' un .xls (formato Excel 97): aprirlo in Excel/LibreOffice e
// salvarlo come CSV (separatore ; o ,; va bene anche il CSV di Excel in italiano,
// Windows-1252). Poi:
//
//   node tools/build-elenco-dpc.mjs elenco.csv --aggiornato 29/05/2026 --vigore 08/06/2026 --fonte "circ. FF.Lig 0053/2026"
//       anteprima (conteggi, nessuna scrittura)
//   ... --write
//       riscrive solo il blocco <elenco-a> di dpc-liguria.js (--aggiornato,
//       --vigore e --fonte sono obbligatori: sono la fonte citata nei messaggi)
//
// I contingentati (PDF scansionato) restano a mano in dpc-liguria.js.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { csvRighe, vociDaTabella, impostaCampoElenco, testoCsv } = require('../dpc-core.js');

const args = process.argv.slice(2);
const opt = nome => { const i = args.indexOf(`--${nome}`); return i >= 0 ? args[i + 1] : undefined; };
const CON_VALORE = ['--aggiornato', '--vigore', '--fonte'];
const file = args.find((a, i) => !a.startsWith('--') && !CON_VALORE.includes(args[i - 1]));
if (!file) {
  console.error('Uso: node tools/build-elenco-dpc.mjs elenco.csv --aggiornato gg/mm/aaaa --vigore gg/mm/aaaa --fonte "circ. FF.Lig NNNN/AAAA" [--write]');
  process.exit(1);
}

// Le uscite dalla DPC con data successiva all'entrata in vigore restano in elenco.
const voci = vociDaTabella(csvRighe(testoCsv(readFileSync(resolve(file)))), opt('vigore'));
const attive = voci.filter(v => v[3] === 0).length;
console.log(`Voci: ${voci.length} (in distribuzione ${attive}, ad esaurimento ${voci.length - attive})`);
console.log(`Principi attivi: ${new Set(voci.map(v => v[1].toUpperCase())).size}`);

if (!args.includes('--write')) {
  console.log('Anteprima: aggiungere --write per aggiornare dpc-liguria.js');
  process.exit(0);
}

const mancanti = ['aggiornato', 'vigore', 'fonte'].filter(c => !opt(c));
if (mancanti.length) {
  console.error(`Con --write servono anche: ${mancanti.map(c => '--' + c).join(', ')}`);
  process.exit(1);
}

const DATA = resolve(ROOT, 'dpc-liguria.js');
let src = readFileSync(DATA, 'utf8');
const blocco = voci.map(v => '    ' + JSON.stringify(v) + ',').join('\n');
const re = /\/\* <elenco-a> \*\/[\s\S]*?\/\* <\/elenco-a> \*\//;
if (!re.test(src)) throw new Error('marcatori <elenco-a> non trovati in dpc-liguria.js');
src = src.replace(re, () => `/* <elenco-a> */\n${blocco}\n    /* </elenco-a> */`);
for (const campo of ['aggiornato', 'vigore', 'fonte']) src = impostaCampoElenco(src, campo, opt(campo));
writeFileSync(DATA, src);
console.log('Scritto dpc-liguria.js. Ricordarsi: npm test e node tools/bump-build.mjs');
