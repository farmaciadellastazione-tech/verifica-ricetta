import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Pulsante "Leggi ricetta" sotto la foto (build 188): dopo lo scatto si avvia
// l'analisi senza scorrere fino al pulsante in fondo al modulo.
const HTML = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../index.html'), 'utf8');

function corpoFunzione(nome) {
  const m = HTML.match(new RegExp(`function ${nome}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
  return m ? m[0] : '';
}

describe('pulsante "Leggi ricetta" vicino alla foto', () => {
  it('sta nella scheda della foto, subito dopo le miniature, e avvia analizza()', () => {
    const card = HTML.slice(HTML.indexOf('id="img-thumbs"'), HTML.indexOf('<!-- Dati manuali -->'));
    expect(card).toMatch(/<button[^>]*id="btn-leggi"[^>]*onclick="analizza\(\)"[^>]*>[^<]*Leggi ricetta<\/button>/);
  });

  it('parte nascosto e compare solo con almeno una foto', () => {
    expect(HTML).toMatch(/<button[^>]*id="btn-leggi"[^>]*style="display:none;?"/);
    const r = corpoFunzione('renderImgThumbs');
    expect(r).toMatch(/btn-leggi/);
    expect(r).toMatch(/images\.length > 0/);
  });

  it('durante l\'analisi si disattiva, e torna normale alla fine o se si abbandona', () => {
    expect(corpoFunzione('aggiornaBtnLeggi')).toMatch(/Lettura in corso/);
    const an = corpoFunzione('analizza');
    expect(an).toMatch(/aggiornaBtnLeggi\(true\)/);
    expect(an.slice(an.indexOf('finally {'))).toMatch(/aggiornaBtnLeggi\(false\)/);
    expect(corpoFunzione('abbandonaAnalisi')).toMatch(/aggiornaBtnLeggi\(false\)/);
  });

  it('il pulsante in fondo resta con il suo nome', () => {
    expect(HTML).toMatch(/id="btn-analizza" onclick="analizza\(\)">📋 Genera checklist pre-spedizione<\/button>/);
  });
});

describe('errore dopo "Leggi ricetta"', () => {
  it('il messaggio d\'errore (in fondo al modulo) viene portato in vista', () => {
    expect(corpoFunzione('mostraErrore')).toMatch(/scrollIntoView/);
  });
});
