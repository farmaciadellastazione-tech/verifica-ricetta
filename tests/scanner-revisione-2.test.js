import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../scanner-cartella.js';

// Seconda revisione del 02/01/2027 (build 205-206), prima del merge.
const { scanInizia, scanSegnaNoto, scanCancella } = globalThis;
const HTML = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../index.html'), 'utf8').replace(/\r\n/g, '\n');
const corpo = nome => (HTML.match(new RegExp(`function ${nome}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`)) || [''])[0];

describe('"Leggi ricetta" aspetta la scansione in corso', () => {
  const a = corpo('analizza');
  it('si ferma se la HP è stata avviata o una pagina è a metà caricamento', () => {
    expect(a).toMatch(/ascolto\.attesa \|\| ascolto\.caricando/);
    expect(a.indexOf('ascolto.attesa')).toBeLessThan(a.indexOf('fermaScanner()'));
  });
  it('cartella non leggibile → avviso, non analisi silenziosa', () => {
    expect(a).toMatch(/catch \(e\) \{[^}]*mostraStatoScanner\([^}]*return;/);
  });
  it('dice sempre come procedere senza aspettare', () => {
    expect(a.match(/Ferma lo scanner/g).length).toBeGreaterThanOrEqual(3);
  });
});

describe('"Scansiona ora"', () => {
  it('riporta a zero i 5 minuti e non parte con 4 foto', () => {
    expect(corpo('avviaScansione')).toMatch(/\.ultima = .*Date\.now\(\)/);
    expect(corpo('avviaScansione')).toMatch(/images\.length >= MAX_IMAGES/);
  });
  it('torna attivo quando arriva la pagina, non dopo un tempo fisso', () => {
    expect(corpo('avviaScansione')).not.toMatch(/setTimeout/);
    expect(corpo('caricaScansione')).toMatch(/s\.attesa = 0/);
  });
  it('se non arriva nulla lo dice, con la cartella giusta', () => {
    expect(corpo('cicloScanner')).toMatch(/SCAN_ATTESA_HP_MS[\s\S]*ScansioniRicette/);
  });
  it('con la quarta foto aggiunta a mano l\'ascolto si ferma', () => {
    expect(corpo('handleFotoSelezionata')).toMatch(/images\.length >= MAX_IMAGES\) fermaScanner\(/);
  });
});

describe('file riscritto o ripetuto con lo stesso nome', () => {
  it('se cambia mentre si carica, torna tra i nuovi', async () => {
    const f = { size: 9, lastModified: 2 };
    const dir = { async *values() {}, getFileHandle: async () => ({ getFile: async () => f }), removeEntry: async () => { throw new Error('non va cancellato'); } };
    const s = await scanInizia(dir);
    scanSegnaNoto(s, 'scan.jpg');
    expect(await scanCancella(dir, 'scan.jpg', { size: 5, lastModified: 1 }, s)).toBe(false);
    expect(s.noti.has('scan.jpg')).toBe(false);
  });
  it('i tentativi valgono per quel file, non per il nome', () => {
    expect(corpo('caricaScansione')).toMatch(/const chiave = `\$\{p\.nome\}\|\$\{p\.file\.size\}\|\$\{p\.file\.lastModified\}`/);
  });
});
