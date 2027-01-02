// build-veterinari-db.mjs — prepara veterinari-db.json dal dataset ufficiale
// "Farmaci veterinari" del Ministero della Salute (licenza IODL 2.0, aggiornato
// ogni giorno). Il sito non consente la lettura diretta dall'app (niente CORS).
//
// Uso: node tools/build-veterinari-db.mjs --write            (scarica e scrive)
//      node tools/build-veterinari-db.mjs file.csv --aggiornato gg/mm/aaaa [--write]
//      --base vecchio.json   confronta: uscita 3 se i dati sono gli stessi, errore
//                            se mancano troppe confezioni; --gia-proposto pr.json
//                            idem per i dati di una PR aperta; --report file.md
// Ogni settimana lo esegue .github/workflows/veterinari-update.yml.
// Dopo --write: node tools/bump-build.mjs (cache PWA) e i test.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const SITO = 'https://www.dati.salute.gov.it';
const PAGINA = `${SITO}/page-data/it/dataset/farmaci-veterinari/page-data.json`;
const COLONNE = ['medicinale_veterinario', 'codice_aic', 'codice_gtin', 'descrizione_confezione', 'principio_attivo', 'specie', 'atc_vet',
  'ragione_sociale', 'modalita_prescrizione', 'data_inizio_commercializzazione', 'data_fine_commercializzazione', 'informazioni_aggiuntive'];
const MIN_CONFEZIONI = 8000; // sotto: file incompleto, non si scrive
const CALO_MAX = 0.1;        // oltre il 10% di confezioni in meno: quasi certo un file troncato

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

// ── Confronto tra due versioni ───────────────────────────────────────────

function perAic(db) {
  const m = new Map();
  for (const p of db.prodotti) {
    for (const c of p[7]) m.set(c[0], { aic: c[0], nome: p[0], modalita: db.modalita[p[5]], info: db.info[p[6]], atc: p[2], specie: db.specie[p[3]] });
  }
  return m;
}
export function stessiDati(a, b) {
  const s = d => JSON.stringify({ ...d, aggiornato: '' });
  return s(a) === s(b);
}
export function calo(a, b) {
  const n = perAic(a).size;
  return n ? Math.max(0, (n - perAic(b).size) / n) : 0;
}
// Cambi che contano in farmacia: tipo di ricetta, stupefacenti/riservati, ATC (validita'), specie.
export function confrontaDb(a, b) {
  const A = perAic(a), B = perAic(b);
  const cambiati = [];
  for (const [aic, x] of B) {
    const v = A.get(aic);
    if (!v) continue;
    const cosa = [['modalita', 'ricetta'], ['info', 'note'], ['atc', 'ATC'], ['specie', 'specie']]
      .filter(([k]) => v[k] !== x[k]).map(([k, n]) => `${n}: ${v[k] || 'nessuna'} → ${x[k] || 'nessuna'}`).join('; ');
    if (cosa) cambiati.push({ ...x, cosa });
  }
  return { nuovi: [...B.values()].filter(x => !A.has(x.aic)), tolti: [...A.values()].filter(x => !B.has(x.aic)), cambiati };
}
// Testo per la PR (pubblica): i dati esterni non devono creare menzioni, link o codice.
export function rapporto(a, b, max = 40) {
  const pulito = s => String(s).replace(/[@`<>[\]*_|#]/g, ' ').replace(/https?:\/\//g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const { nuovi, tolti, cambiati } = confrontaDb(a, b);
  const sezione = (titolo, voci) => {
    const righe = [...new Set(voci)];
    return `### ${titolo}: ${righe.length || 'nessuno'}\n` + righe.slice(0, max).map(x => `- ${x}\n`).join('') +
      (righe.length > max ? `- … e altri ${righe.length - max}\n` : '');
  };
  return [`Prontuario veterinario del Ministero: dal ${pulito(a.aggiornato)} al ${pulito(b.aggiornato)} (${perAic(a).size} → ${perAic(b).size} confezioni).`,
    sezione('Cambi di ricetta, stupefacenti, ATC o specie (da guardare)', cambiati.map(x => `${pulito(x.nome)} — ${pulito(x.cosa)}`)),
    sezione('Medicinali con confezioni nuove', nuovi.map(x => `${pulito(x.nome)} — ${pulito(x.modalita || 'regime non indicato')}`)),
    sezione('Medicinali con confezioni tolte', tolti.map(x => pulito(x.nome)))].join('\n\n');
}

// Il sito a volte non risponde: tre tentativi.
async function fetch3(url) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (r.ok || i === 3) return r;
    } catch (e) { if (i === 3) throw e; }
    await new Promise(ok => setTimeout(ok, i * 5000));
  }
}

async function scarica() {
  const r = await fetch3(PAGINA);
  if (!r.ok) throw new Error(`Pagina del dataset: HTTP ${r.status}`);
  const m = (await r.text()).match(/\/sites\/default\/files\/opendata\/FRM_VET_[\w-]*?_(\d{4})(\d{2})(\d{2})\.csv/);
  if (!m) throw new Error('Indirizzo del CSV non trovato nella pagina del dataset');
  const f = await fetch3(SITO + m[0]);
  if (!f.ok) throw new Error(`CSV: HTTP ${f.status}`);
  return { testo: await f.text(), aggiornato: `${m[3]}/${m[2]}/${m[1]}` };
}

async function main() {
  const arg = process.argv.slice(2);
  const CON_VALORE = ['--aggiornato', '--base', '--gia-proposto', '--report'];
  const valore = k => (arg.includes(k) ? arg[arg.indexOf(k) + 1] || '' : '');
  const file = arg.find((x, i) => !x.startsWith('--') && !CON_VALORE.includes(arg[i - 1]));
  const data = valore('--aggiornato');
  if (file && !/^\d{2}\/\d{2}\/\d{4}$/.test(data)) throw new Error('Con un file locale serve --aggiornato gg/mm/aaaa');
  const { testo, aggiornato } = file ? { testo: readFileSync(file, 'utf8'), aggiornato: data } : await scarica();
  const db = costruisciDb(leggiCsv(testo), { aggiornato });
  const n = db.prodotti.reduce((t, p) => t + p[7].length, 0);
  if (n < MIN_CONFEZIONI) throw new Error(`Solo ${n} confezioni: file incompleto, non scrivo`);
  const json = JSON.stringify(db);
  console.log(`Aggiornato al ${aggiornato}: ${n} confezioni, ${db.prodotti.length} prodotti, ${Math.round(json.length / 1024)} KB`);
  const leggi = f => JSON.parse(readFileSync(f, 'utf8'));
  if (valore('--base')) {
    const base = leggi(valore('--base'));
    const perso = calo(base, db);
    if (perso > CALO_MAX) throw new Error(`${Math.round(perso * 100)}% di confezioni in meno: file sospetto, non scrivo`);
    if (stessiDati(base, db) || (valore('--gia-proposto') && stessiDati(leggi(valore('--gia-proposto')), db))) {
      console.log('Nessuna novità da proporre.');
      process.exitCode = 3;
      return;
    }
    if (valore('--report')) writeFileSync(valore('--report'), rapporto(base, db) + '\n');
  }
  if (arg.includes('--write')) {
    writeFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'veterinari-db.json'), json + '\n');
    console.log('Scritto veterinari-db.json. Ora: node tools/bump-build.mjs e npm test');
  }
}
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch(e => { console.error(e.message); process.exitCode = 1; });
