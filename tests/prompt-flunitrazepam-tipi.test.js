import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Revisione build 201: la regola del flunitrazepam stava solo nel blocco "bianca"
// di getRequisiti(), che invia un solo blocco per tipo: con la scheda SSN non
// arrivava a Gemini. Qui si controlla il prompt davvero generato da buildPrompt().
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const da = html.indexOf('function getRequisiti() {');
const a = html.indexOf('\nasync function analizza() {', da);
const prompt = (tipo, stato) => new Function('tipoSelezionato', 'statoRicetta', 'document', 'fofiHits', 'fofiTotale', 'images',
  html.slice(da, a) + '; const p = buildPrompt(); return p.fisso + "\\n" + p.variabile;')(
  tipo, stato, { getElementById: () => ({ value: '' }), querySelectorAll: () => [] }, [], 0, []);

describe('prompt generato — flunitrazepam solo a ricalco, per ogni tipo e stato', () => {
  for (const tipo of ['ssn', 'bianca', 'stupefacenti']) {
    for (const stato of ['da-spedire', 'gia-spedita']) {
      it(`${tipo} / ${stato}: la regola generale arriva a Gemini`, () => {
        const r = prompt(tipo, stato).split('\n').find(x => /^- FLUNITRAZEPAM .*regola generale/.test(x));
        expect(r).toBeDefined();
        expect(r).toMatch(/Roipnol/);
        expect(r).toMatch(/NON a ricalco[^.]*"errore"/);
        expect(r).toMatch(/registro entrata\/uscita/);
      });
    }
  }

  it('la regola prioritaria sul documento non manda il Roipnol in sez. E', () => {
    const righe = prompt('bianca', 'da-spedire').split('\n')
      .filter(r => /^- Il documento NON e' richiesto per i farmaci in Sez\. E|^- DISAMBIGUAZIONE FORMA FARMACEUTICA/.test(r));
    expect(righe).toHaveLength(2);
    for (const r of righe) expect(r).toMatch(/ECCEZIONE: flunitrazepam \(Roipnol\)[^.]*SEZ\. A/);
  });
});
