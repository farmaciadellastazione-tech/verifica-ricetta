import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { caricaRegole, corpoUtile, esaminaCircolare, allegatiDaLink } from '../tools/update-regole.mjs';
import { regoleToDbFile } from '../regole-core.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LEVOTUSS = readFileSync(resolve(ROOT, 'tests/fixtures/regole/231-levotuss.txt'), 'utf8');
const RISPOSTA_LEVOTUSS = JSON.stringify({ regole: [{
  tipo: 'riclassificazione', farmaci: ['Levotuss'], regola: 'Classe C dal 31/10/2026: su SSN non rimborsabile.',
  dal: '31/10/2026', estratto: 'dalla classe A in classe C con decorrenza 31 ottobre 2026',
}] });
const base = { subject: '231 -RRS- LEVOTUSS', testo: LEVOTUSS, d: '30/10/2026', msgId: '<msg-231@federfarma>', apiKey: 'AIza-chiave-di-prova', regoleEsistenti: [] };
describe('update-regole — helper', () => {
  it('caricaRegole rilegge il file generato', () => {
    const db = { regole: [{ tipo: 'dpc', farmaci: ['x'], regola: 'r', dal: '01/01/2027', estratto: 'e', fonte: 'f', d: '', k: '<k>' }], esaminate: ['<k>'] };
    expect(caricaRegole(regoleToDbFile(db))).toEqual(db);
  });

  it('corpoUtile toglie il piè di pagina di Federfarma (non è contenuto)', () => {
    const corpo = 'Buongiorno riceviamo da Federfarma Genova le note regionali.\nCordiali saluti\nLa segreteria\n\n[cid:image001.png@01DD5D4B.9F866BA0]\nC.so Nazionale 222\n19125 La Spezia\nINFORMAZIONI STRETTAMENTE CONFIDENZIALI';
    expect(corpoUtile(corpo)).toBe('Buongiorno riceviamo da Federfarma Genova le note regionali.\nCordiali saluti\nLa segreteria');
    expect(corpoUtile('[cid:image001.png@01DD6850.B0876AC0]\nC.so Nazionale 222\n19125 La Spezia')).toBe('');
    expect(corpoUtile(undefined)).toBe('');
  });
});

// Bug 28/11/2026: dentro il ciclo delle mail `const key = messageId` nascondeva
// la chiave Gemini → a Gemini arrivava il Message-ID → API_KEY_INVALID.
describe('esaminaCircolare — a Gemini va la chiave API, non il Message-ID', () => {
  it('passa apiKey a Gemini e usa msgId solo come k della regola', async () => {
    const chiamate = [];
    const gemini = async (prompt, k) => { chiamate.push(k); return RISPOSTA_LEVOTUSS; };
    const r = await esaminaCircolare({ ...base, gemini });
    expect(chiamate).toEqual(['AIza-chiave-di-prova']);
    expect(r.esito).toBe('letta');
    expect(r.regole).toHaveLength(1);
    expect(r.regole[0]).toMatchObject({ tipo: 'riclassificazione', k: '<msg-231@federfarma>', fonte: '231 -RRS- LEVOTUSS', d: '30/10/2026' });
  });

  it('chiave rifiutata da Gemini → esito chiave_rifiutata (la corsa si ferma)', async () => {
    const gemini = async () => { const e = new Error('HTTP 400 API_KEY_INVALID: API key not valid.'); e.chiaveRifiutata = true; throw e; };
    const r = await esaminaCircolare({ ...base, gemini });
    expect(r.esito).toBe('chiave_rifiutata');
    expect(r.errore).toContain('API_KEY_INVALID');
  });

  it('altro errore o risposta troncata → esito errore, nessuna regola', async () => {
    expect((await esaminaCircolare({ ...base, gemini: async () => { throw new Error('HTTP 500'); } })).esito).toBe('errore');
    const t = await esaminaCircolare({ ...base, gemini: async () => '{"regole":[{"tipo":' });
    expect(t.esito).toBe('errore');
    expect(t.regole).toEqual([]);
  });

  it('regola già presente → scartata come doppione', async () => {
    const prima = await esaminaCircolare({ ...base, gemini: async () => RISPOSTA_LEVOTUSS });
    const r = await esaminaCircolare({ ...base, regoleEsistenti: prima.regole, gemini: async () => RISPOSTA_LEVOTUSS });
    expect(r.regole).toEqual([]);
    expect(r.scartate[0].problemi.join()).toMatch(/già presente/);
  });
});

// 17/12/2026: l'Ordine non allega i PDF ma li linka (rufblob) nel corpo della
// mail. Prima la pipeline regole leggeva solo gli allegati MIME.
describe('allegatiDaLink — PDF linkati nel corpo della mail', () => {
  const PDF = readFileSync(resolve(ROOT, 'tests/fixtures/regole/regione-denosumab-dpc.pdf'));
  const URL1 = 'https://rufblob.blob.core.windows.net/rufpublic/attachment38559e7e-8c4c-4693-9cb5-0ac46ea36ddc.pdf';
  const URL2 = 'https://rufblob.blob.core.windows.net/rufpublic/attachment599b3ee7-9611-47f8-bf9c-bcccfc956d86.pdf';
  const html = `<p>Allegati</p><a href="${URL1}">Prot-2026-0623149-biosimilari DPC.pdf (Url: ${URL1})</a>`
    + `<a href="${URL2}">Prot-2026-0614174-circolare dematerializzata stupe-1.pdf</a>`;
  const tmp = mkdtempSync(join(tmpdir(), 'regole-test-'));

  it('scarica i PDF linkati e ne estrae il testo', async () => {
    const chiesti = [];
    const scarica = async u => { chiesti.push(u); return { ok: true, status: 200, arrayBuffer: async () => PDF }; };
    const letti = await allegatiDaLink(html, tmp, scarica);
    expect(chiesti).toEqual([URL1, URL2]);
    expect(letti).toHaveLength(2);
    expect(letti[0].testo).toMatch(/denosumab 60 mg\/ml/);
  });

  it('un link non scaricabile si salta senza bloccare gli altri', async () => {
    const scarica = async u => u === URL1
      ? { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }
      : { ok: true, status: 200, arrayBuffer: async () => PDF };
    const letti = await allegatiDaLink(html, tmp, scarica);
    expect(letti).toHaveLength(1);
    const errore = async () => { throw new Error('rete assente'); };
    expect(await allegatiDaLink(html, tmp, errore)).toEqual([]);
  });

  it('senza link non scarica nulla', async () => {
    const scarica = async () => { throw new Error('non doveva scaricare'); };
    expect(await allegatiDaLink('<p>nessun allegato</p>', tmp, scarica)).toEqual([]);
    expect(await allegatiDaLink(undefined, tmp, scarica)).toEqual([]);
  });
});
