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

// Dalla revisione del codice (22/12/2026): analisi in corso, correzione, stampa, avvio.
describe('menu iniziale — casi limite', () => {
  it('tornare al menu durante un\'analisi la abbandona (niente risultati sopra il menu né stato cambiato)', () => {
    const mv = corpoFunzione('mostraVista');
    expect(mv).toMatch(/abbandonaAnalisi\(\)/);
    const an = corpoFunzione('analizza');
    expect(an).toMatch(/const mia = \+\+analisiCorrente;/);
    // la risposta arrivata dopo l'abbandono si scarta, prima di qualsiasi elaborazione
    const dopoRisposta = an.slice(an.indexOf('const data = await res.json();'));
    expect(dopoRisposta.split('\n')[1]).toMatch(/if \(mia !== analisiCorrente\) return;/);
    // né l'errore né il finally toccano la schermata di un'analisi abbandonata
    expect(an).toMatch(/catch\(err\) \{\s*\n\s*if \(mia !== analisiCorrente\) return;/);
    expect(an).toMatch(/finally \{\s*\n\s*if \(mia === analisiCorrente\)/);
  });

  it('Clear e Nuova verifica abbandonano l\'analisi in corso', () => {
    expect(corpoFunzione('nuovaVerifica')).toMatch(/abbandonaAnalisi\(\)/);
    const ab = corpoFunzione('abbandonaAnalisi');
    expect(ab).toMatch(/analisiCorrente\+\+/);
    expect(ab).toMatch(/loading-bar/);
  });

  it('"Correggi e riverifica": tornare dal menu non cancella foto e correzioni', () => {
    const mv = corpoFunzione('mostraVista');
    expect(mv).not.toMatch(/ultimoRisultato/);
  });

  it('il pulsante Menu e il menu non finiscono nella stampa per il medico', () => {
    const print = HTML.slice(HTML.indexOf('@media print'), HTML.indexOf('@media print') + 600);
    expect(print).toMatch(/#btn-menu/);
    expect(print).toMatch(/#menu-section/);
  });

  it('l\'avvio sta in uno script a parte: un errore nello script principale non blocca la verifica', () => {
    const avvio = HTML.match(/<script>\s*\/\/ Avvio[\s\S]*?<\/script>/);
    expect(avvio).not.toBeNull();
    expect(avvio[0]).toMatch(/mostraVista\(\)/);
    expect(avvio[0]).toMatch(/form-section/); // ripiego: mostra il modulo
    const principale = HTML.slice(0, HTML.indexOf(avvio[0]));
    expect(principale).not.toMatch(/\nmostraVista\(\);/);
  });
});
