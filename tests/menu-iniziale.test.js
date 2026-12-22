import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Menu iniziale di index.html (build 187): 5 voci, la verifica si apre da hash
// (#spedita / #da-spedire) così il tasto indietro del telefono torna al menu.
// vistaDaHash è definita dentro index.html: la si estrae dal sorgente.
const DIR = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(resolve(DIR, '../index.html'), 'utf8');
const src = HTML.match(/function vistaDaHash\(hash\) \{[\s\S]*?\n\}/);
const vistaDaHash = src && new Function(`${src[0]}; return vistaDaHash;`)();

function corpoFunzione(nome) {
  const m = HTML.match(new RegExp(`function ${nome}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
  return m ? m[0] : '';
}

describe('vistaDaHash — quale schermata mostrare', () => {
  it('è definita in index.html', () => {
    expect(typeof vistaDaHash).toBe('function');
  });

  it('senza hash (apertura dell\'app) → menu', () => {
    expect(vistaDaHash('')).toEqual({ vista: 'menu' });
    expect(vistaDaHash('#')).toEqual({ vista: 'menu' });
    expect(vistaDaHash('#menu')).toEqual({ vista: 'menu' });
  });

  it('#spedita → verifica con stato "già spedita"', () => {
    expect(vistaDaHash('#spedita')).toEqual({ vista: 'verifica', stato: 'gia-spedita' });
  });

  it('#da-spedire → verifica con stato "da spedire"', () => {
    expect(vistaDaHash('#da-spedire')).toEqual({ vista: 'verifica', stato: 'da-spedire' });
  });

  it('hash sconosciuto → menu', () => {
    expect(vistaDaHash('#boh')).toEqual({ vista: 'menu' });
  });
});

describe('menu iniziale — struttura', () => {
  const menu = (HTML.match(/<div id="menu-section"[\s\S]*?<!-- \/menu-section -->/) || [''])[0];

  it('esiste il menu con 5 voci nell\'ordine richiesto', () => {
    const voci = [...menu.matchAll(/class="menu-voce[^"]*"[^>]*?(?:href="([^"]+)"|onclick="([^"]+)")/g)]
      .map(m => m[1] || m[2]);
    expect(voci).toEqual(['#spedita', '#da-spedire', 'farmaci.html', 'banca-dati.html', 'clearSessione()']);
  });

  it('la quinta voce si chiama "Clear"', () => {
    expect(menu).toMatch(/Clear/);
  });

  it('"Nuova verifica" non riporta al menu (lavoro a raffica)', () => {
    const nv = corpoFunzione('nuovaVerifica');
    expect(nv).not.toBe('');
    expect(nv).not.toMatch(/mostraVista|location\.hash|menu-section/);
  });

  it('Clear pulisce la sessione ma non tocca la chiave Gemini', () => {
    const cl = corpoFunzione('clearSessione');
    expect(cl).toMatch(/nuovaVerifica\(\)/);
    expect(cl).not.toMatch(/localStorage|api-key/);
  });
});

describe('pagine secondarie — tornano al menu', () => {
  for (const f of ['banca-dati.html', 'farmaci.html']) {
    it(`${f}: il link indietro dice "menu"`, () => {
      const h = readFileSync(resolve(DIR, '..', f), 'utf8');
      expect(h).toMatch(/<a class="back-link" href="index.html">&larr; Torna al menu<\/a>/);
    });
  }
});
