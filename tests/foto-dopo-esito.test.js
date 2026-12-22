import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Build 189 (22/12/2026): la foto si cancella dopo l'analisi solo se l'esito è
// positivo. Con problemi resta, e "Correggi e riverifica" la rimanda a Gemini
// insieme alle correzioni del modulo (prima la si perdeva subito: scelta del
// 06/06/2026 per la memoria su iPhone, rivista dal titolare).
const HTML = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../index.html'), 'utf8');
const src = HTML.match(/function fotoDaLiberare\(verdetto\) \{[\s\S]*?\n\}/);
const fotoDaLiberare = src && new Function(`${src[0]}; return fotoDaLiberare;`)();

function corpoFunzione(nome) {
  const m = HTML.match(new RegExp(`function ${nome}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
  return m ? m[0] : '';
}

describe('fotoDaLiberare — quando cancellare la foto dopo l\'esito', () => {
  it('è definita in index.html', () => {
    expect(typeof fotoDaLiberare).toBe('function');
  });

  it('esito positivo → la foto si libera (memoria su iPhone)', () => {
    expect(fotoDaLiberare('VALIDA')).toBe(true);
    expect(fotoDaLiberare('NON_NECESSARIA')).toBe(true);
  });

  it('esito con problemi → la foto resta per un nuovo controllo', () => {
    for (const v of ['NON_VALIDA', 'ATTENZIONE', 'SOSPETTA_FALSA', undefined, '', 'SCONOSCIUTO']) {
      expect(fotoDaLiberare(v), String(v)).toBe(false);
    }
  });
});

describe('analizza — usa il verdetto finale (dopo i controlli del sistema)', () => {
  it('la cancellazione dopo l\'esito dipende da fotoDaLiberare(ultimoRisultato.verdetto)', () => {
    const an = corpoFunzione('analizza');
    const dopoEsito = an.slice(an.indexOf('mostraRisultati(result);'), an.indexOf('} catch(err) {'));
    expect(dopoEsito).toMatch(/if \(fotoDaLiberare\(ultimoRisultato && ultimoRisultato\.verdetto\)\) rimuoviImg\(\);/);
    expect(dopoEsito.replace(/if \(fotoDaLiberare[^\n]*/, '')).not.toMatch(/rimuoviImg\(\)/);
  });

  it('Nuova verifica continua a liberare la foto', () => {
    expect(corpoFunzione('nuovaVerifica')).toMatch(/rimuoviImg\(/);
  });

  it('Correggi e riverifica non cancella la foto', () => {
    expect(corpoFunzione('correggiERiverifica')).not.toMatch(/rimuoviImg\(/);
  });
});

// Revisione 22/12/2026: con la foto che resta, "Correggi e riverifica" rilegge la
// foto. I nomi letti la prima volta (medico, farmaci) non devono sparire dal
// confronto FOFI: se la seconda lettura li legge diversamente l'allarme si perderebbe.
const srcDati = HTML.match(/function datiFotoFofi\(precedenti, nuovi, correzione\) \{[\s\S]*?\n\}/);
const datiFotoFofi = srcDati && new Function(`${srcDati[0]}; return datiFotoFofi;`)();

describe('datiFotoFofi — nomi letti dalla foto per il confronto FOFI', () => {
  it('è definita in index.html', () => {
    expect(typeof datiFotoFofi).toBe('function');
  });

  it('in correzione si aggiungono a quelli della prima lettura, senza doppioni', () => {
    expect(datiFotoFofi(['Rossi Mario', 'Depalgos'], ['Rossi M.', 'Depalgos'], true))
      .toEqual(['Rossi Mario', 'Depalgos', 'Rossi M.']);
    expect(datiFotoFofi(['Rossi Mario'], [], true)).toEqual(['Rossi Mario']);
  });

  it('ricetta nuova (non in correzione): solo quelli della foto appena letta', () => {
    expect(datiFotoFofi(['Rossi Mario'], ['Bianchi Luca'], false)).toEqual(['Bianchi Luca']);
  });

  it('analizza la usa con correzioneInCorso', () => {
    const an = corpoFunzione('analizza');
    expect(an).toMatch(/fofiDatiFoto = datiFotoFofi\(fofiDatiFoto, [^;]+, correzioneInCorso\);/);
  });
});
