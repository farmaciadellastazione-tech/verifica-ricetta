import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../scanner-cartella.js';

const { scanDisponibile, scanTipoFile, scanInizia, scanControlla, scanSegnaNoto, scanCancella } = globalThis;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

// Cartella finta con la stessa forma di FileSystemDirectoryHandle
function cartella(iniziali = {}) {
  const f = new Map(Object.entries(iniziali));
  return {
    f,
    async *values() {
      for (const name of [...f.keys()]) {
        yield { kind: 'file', name, getFile: async () => { if (f.get(name).bloccato) throw new Error('bloccato'); return { ...f.get(name) }; } };
      }
    },
    async removeEntry(n) { if (!f.delete(n)) throw new Error('assente'); },
  };
}
const nomi = r => r.pronti.map(p => p.nome);

describe('scanControlla — quali scansioni si caricano', () => {
  it('i file già presenti non si caricano mai, nemmeno se cambiano dopo', async () => {
    const d = cartella({ 'vecchia.jpg': { size: 10, lastModified: 1 } });
    const s = await scanInizia(d);
    expect(s.precedenti).toBe(1);
    d.f.set('vecchia.jpg', { size: 99, lastModified: 5 });
    for (let i = 0; i < 3; i++) expect(nomi(await scanControlla(d, s))).toEqual([]);
  });

  it('un file nuovo si carica solo quando ha smesso di crescere', async () => {
    const d = cartella();
    const s = await scanInizia(d);
    d.f.set('a.jpg', { size: 0, lastModified: 1 });
    expect(nomi(await scanControlla(d, s))).toEqual([]);
    expect(nomi(await scanControlla(d, s))).toEqual([]);
    d.f.set('a.jpg', { size: 50, lastModified: 2 });
    expect(nomi(await scanControlla(d, s))).toEqual([]);
    expect(nomi(await scanControlla(d, s))).toEqual(['a.jpg']);
  });

  it('un file bloccato dallo scanner si riprova', async () => {
    const d = cartella();
    const s = await scanInizia(d);
    d.f.set('a.jpg', { size: 5, lastModified: 1, bloccato: true });
    await scanControlla(d, s);
    expect(nomi(await scanControlla(d, s))).toEqual([]);
    d.f.set('a.jpg', { size: 5, lastModified: 1 });
    await scanControlla(d, s);
    expect(nomi(await scanControlla(d, s))).toEqual(['a.jpg']);
  });

  it('fronte e retro in ordine di arrivo', async () => {
    const d = cartella();
    const s = await scanInizia(d);
    d.f.set('b.jpg', { size: 5, lastModified: 20 });
    d.f.set('z.jpg', { size: 5, lastModified: 10 });
    await scanControlla(d, s);
    expect(nomi(await scanControlla(d, s))).toEqual(['z.jpg', 'b.jpg']);
  });

  it('dopo la cancellazione lo stesso nome vale per la pagina successiva', async () => {
    const d = cartella();
    const s = await scanInizia(d);
    d.f.set('scan.jpg', { size: 5, lastModified: 1 });
    await scanControlla(d, s);
    expect(nomi(await scanControlla(d, s))).toEqual(['scan.jpg']);
    scanSegnaNoto(s, 'scan.jpg');
    expect(nomi(await scanControlla(d, s))).toEqual([]); // non si ricarica
    expect(await scanCancella(d, 'scan.jpg')).toBe(true);
    await scanControlla(d, s);
    d.f.set('scan.jpg', { size: 7, lastModified: 2 });
    await scanControlla(d, s);
    expect(nomi(await scanControlla(d, s))).toEqual(['scan.jpg']);
  });

  it('PDF e TIFF si segnalano una volta sola, gli altri file si ignorano', async () => {
    const d = cartella();
    const s = await scanInizia(d);
    d.f.set('a.pdf', { size: 5, lastModified: 1 });
    d.f.set('a.tmp', { size: 5, lastModified: 1 });
    expect((await scanControlla(d, s)).nonSupportati).toBe(1);
    expect(await scanControlla(d, s)).toEqual({ pronti: [], nonSupportati: 0 });
  });

  it('cancellazione non riuscita → false, senza errori', async () => {
    expect(await scanCancella(cartella(), 'x.jpg')).toBe(false);
  });
});

describe('scanTipoFile / scanDisponibile', () => {
  it('riconosce i formati', () => {
    expect(['A.JPG', 'a.jpeg', 'a.png'].map(scanTipoFile)).toEqual(['immagine', 'immagine', 'immagine']);
    expect(['a.pdf', 'a.TIF', 'a.tiff'].map(scanTipoFile)).toEqual(['non-supportato', 'non-supportato', 'non-supportato']);
    expect(scanTipoFile('desktop.ini')).toBe('altro');
  });
  it('solo Chrome/Edge da computer', () => {
    const w = (userAgent, extra = {}) => ({ showDirectoryPicker() {}, indexedDB: {}, navigator: { userAgent }, ...extra });
    expect(scanDisponibile(w('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158'))).toBe(true);
    expect(scanDisponibile(w('Mozilla/5.0 (Linux; Android 15) Chrome/158 Mobile'))).toBe(false);
    expect(scanDisponibile(w('Mozilla/5.0 (Windows NT 10.0) Firefox/150', { showDirectoryPicker: undefined }))).toBe(false);
  });
});

describe('collegamento con index.html', () => {
  const corpo = nome => (HTML.match(new RegExp(`function ${nome}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`)) || [''])[0];

  it('script incluso e in cache', () => {
    expect(HTML).toContain('<script src="scanner-cartella.js"></script>');
    expect(readFileSync(resolve(ROOT, 'sw.js'), 'utf8')).toContain("'./scanner-cartella.js'");
  });
  it('il pulsante parte nascosto', () => {
    expect(HTML).toMatch(/<button[^>]*id="btn-scanner"[^>]*style="display:none;"/);
  });
  it('l\'ascolto si ferma con l\'analisi, il menu, Clear e Nuova verifica', () => {
    expect(corpo('analizza')).toMatch(/fermaScanner\(\)/);
    expect(corpo('abbandonaAnalisi')).toMatch(/fermaScanner\(\)/);
    expect(corpo('nuovaVerifica')).toMatch(/abbandonaAnalisi\(\)/);
  });
  it('si cancella solo dopo aver aggiunto la pagina, e l\'analisi non parte da sola', () => {
    const c = corpo('caricaScansione');
    expect(c.indexOf('images.push(')).toBeGreaterThan(-1);
    expect(c.indexOf('scanCancella(')).toBeGreaterThan(c.indexOf('images.push('));
    expect(c + corpo('cicloScanner')).not.toMatch(/analizza\(/);
  });
});
