// build-veterinari-db.mjs — prepara veterinari-db.json dal dataset ufficiale
// "Farmaci veterinari" del Ministero della Salute (licenza IODL 2.0, aggiornato
// ogni giorno). Il sito non consente la lettura diretta dall'app (niente CORS).
//
// Uso: node tools/build-veterinari-db.mjs --write            (scarica e scrive)
//      node tools/build-veterinari-db.mjs file.csv --aggiornato gg/mm/aaaa [--write]
// Dopo --write: node tools/bump-build.mjs (cache PWA) e i test.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const SITO = 'https://www.dati.salute.gov.it';
const PAGINA = `${SITO}/page-data/it/dataset/farmaci-veterinari/page-data.json`;
const COLONNE = ['medicinale_veterinario', 'codice_aic', 'codice_gtin', 'descrizione_confezione', 'principio_attivo', 'specie', 'atc_vet',
  'ragione_sociale', 'modalita_prescrizione', 'data_inizio_commercializzazione', 'data_fine_commercializzazione', 'informazioni_aggiuntive'];
const MIN_CONFEZIONI = 8000; // sotto: file incompleto, non si scrive

// CSV con ";" e campi tra virgolette (che possono contenere ";")
export function leggiCsv(testo) {
  const t = testo.replace(/^\uFEFF/, '');
  const righe = [];
  let riga = [], campo = '', dentro = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dentro) {
      if (c !== '"') campo += c;
      else if (t[i + 1] === '"') { campo += '"'; i++; } else dentro = false;
    } else if (c === '"' && campo === '') dentro = true;
    else if (c === ';') { riga.push(campo); campo = ''; }
    else if (c === '\n') { riga.push(campo.replace(/\r$/, '')); righe.push(riga); riga = []; campo = ''; }
    else campo += c;
  }
  if (campo || riga.length) { riga.push(campo.replace(/\r$/, '')); righe.push(riga); }
  return righe;
}

// Alcuni campi arrivano con la codifica applicata due volte ("UNITÃ€", "Â ")
function pulisci(s) {
  let t = String(s || '');
  if (/[ÂÃâ]/.test(t) && [...t].every(c => c.charCodeAt(0) < 256)) {
    const prova = Buffer.from(t, 'latin1').toString('utf8');
    if (!prova.includes('\uFFFD')) t = prova;
  }
  t = t.replace(/Â(?=\s|$)/g, '').replace(/Ã[\u0080-\u00BF]?/g, '').replace(/[\u0000-\u001F\u007F-\u00A0]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t === '-' ? '' : t;
}

// "CANI - CANI - N/A - USO ORALE|GATTI - ..." -> "CANI, GATTI"
function specie(s) {
  return [...new Set(pulisci(s).split('|').map(x => x.split(' - ')[0].trim()).filter(x => /^[A-Z ]{3,}$/.test(x)))].join(', ');
}

// Formato compatto: le stringhe ripetute stanno in tabelle, le confezioni uguali
// per tutto il resto sono raggruppate. Lettura: vetProdotto (veterinari-core.js).
export function costruisciDb(righe, { aggiornato } = {}) {
  const testa = (righe[0] || []).map(x => x.trim());
  if (testa.join(';') !== COLONNE.join(';')) throw new Error(`Colonne inattese: ${testa.join(';').slice(0, 200)}`);
  const tab = { principi: [], specie: [], ditte: [], modalita: [], info: [] };
  const mappe = Object.fromEntries(Object.keys(tab).map(k => [k, new Map()]));
  const idx = (k, v) => { if (!mappe[k].has(v)) { mappe[k].set(v, tab[k].length); tab[k].push(v); } return mappe[k].get(v); };
  const gruppi = new Map();
  for (const r of righe.slice(1)) {
    if (r.length !== COLONNE.length || !/^\d{9}$/.test(r[1])) continue;
    const p = [pulisci(r[0]), idx('principi', pulisci(r[4])), (r[6].match(/^Q[A-Z]\d{2}[A-Z]{0,2}\d{0,2}/) || [''])[0],
      idx('specie', specie(r[5])), idx('ditte', pulisci(r[7])), idx('modalita', pulisci(r[8])), idx('info', pulisci(r[11]))];
    const chiave = JSON.stringify(p);
    if (!gruppi.has(chiave)) gruppi.set(chiave, [...p, []]);
    const fine = pulisci(r[10]);
    gruppi.get(chiave)[7].push(fine ? [r[1], pulisci(r[3]), fine] : [r[1], pulisci(r[3])]);
  }
  return { aggiornato, fonte: 'Ministero della Salute, open data "Farmaci veterinari" (IODL 2.0)', ...tab, prodotti: [...gruppi.values()] };
}

async function scarica() {
  const r = await fetch(PAGINA);
  if (!r.ok) throw new Error(`Pagina del dataset: HTTP ${r.status}`);
  const m = (await r.text()).match(/\/sites\/default\/files\/opendata\/FRM_VET_[\w-]*?_(\d{4})(\d{2})(\d{2})\.csv/);
  if (!m) throw new Error('Indirizzo del CSV non trovato nella pagina del dataset');
  const f = await fetch(SITO + m[0]);
  if (!f.ok) throw new Error(`CSV: HTTP ${f.status}`);
  return { testo: await f.text(), aggiornato: `${m[3]}/${m[2]}/${m[1]}` };
}

async function main() {
  const arg = process.argv.slice(2);
  const file = arg.find((x, i) => !x.startsWith('--') && arg[i - 1] !== '--aggiornato');
  const data = arg.includes('--aggiornato') ? arg[arg.indexOf('--aggiornato') + 1] : '';
  if (file && !/^\d{2}\/\d{2}\/\d{4}$/.test(data)) throw new Error('Con un file locale serve --aggiornato gg/mm/aaaa');
  const { testo, aggiornato } = file ? { testo: readFileSync(file, 'utf8'), aggiornato: data } : await scarica();
  const db = costruisciDb(leggiCsv(testo), { aggiornato });
  const n = db.prodotti.reduce((t, p) => t + p[7].length, 0);
  if (n < MIN_CONFEZIONI) throw new Error(`Solo ${n} confezioni: file incompleto, non scrivo`);
  const json = JSON.stringify(db);
  console.log(`Aggiornato al ${aggiornato}: ${n} confezioni, ${db.prodotti.length} prodotti, ${Math.round(json.length / 1024)} KB`);
  if (arg.includes('--write')) {
    writeFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'veterinari-db.json'), json + '\n');
    console.log('Scritto veterinari-db.json. Ora: node tools/bump-build.mjs e npm test');
  }
}
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch(e => { console.error(e.message); process.exitCode = 1; });
