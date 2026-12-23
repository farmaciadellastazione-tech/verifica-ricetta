import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// O.M. 16/6/2009 (GU 141) come modificata dall'O.M. 8/10/2009 (GU 246), comma 1-bis:
// documento dell'acquirente (oggi art. 45 c. 6-bis: su ricetta bianca, + conservazione
// 2 anni) per le composizioni TRANSITATE in sez. D dopo il 15/6/2009:
//  a/b) codeina, diidrocodeina oltre 100 mg per unita' (o oltre 2,5% p/v);
//  c/d) ossicodone orale oltre 10 mg per unita' (o oltre 2,5% p/v), rettale oltre 20 mg;
//  e)   fentanyl, idrocodone, idromorfone, morfina, ossimorfone non parenterali;
//  f)   buprenorfina transdermica.
// Poi tramadolo (DL 36/2014), tapentadolo, remimazolam. Conferma: scheda UFI Oxycontin
// 20 mg del 23/12/2026 (documento sulla bianca, 2 anni).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const { prodottiDaRispostaAifa, farmaciRaggruppa, farmaciSezioneStupefacenti, farmaciAdempimenti, cercaDpc, contingentato } = globalThis;
const fixture = n => JSON.parse(readFileSync(resolve(ROOT, `tests/fixtures/aifa/${n}.json`), 'utf8'));
const DPC = { cerca: r => cercaDpc(r), contingentato: r => contingentato(r) };
const gruppo = (nome, forma) => {
  const p = prodottiDaRispostaAifa(fixture(nome)).prodotti.find(x => x.forma.toLowerCase().startsWith(forma.toLowerCase()));
  if (!p) throw new Error(`${nome}: ${forma} non trovata`);
  return farmaciRaggruppa(p, DPC).gruppi[0];
};
const sez = (nome, forma) => gruppo(nome, forma).esito.stupefacente;

describe('sez. D: dopo il 15/6/2009 secondo le ordinanze (Che ricetta serve?)', () => {
  it.each([
    ['oxycontin', '20 mg'], ['oxycontin', '40 mg'], ['oxycontin', '80 mg'],
    ['depalgos', '20 mg'], ['targin', '20 mg'], ['targin', '40 mg'],
    ['transtec', '35 mcg/h'],
  ])('%s %s: documento sulla bianca, 2 anni', (n, f) => {
    const s = sez(n, f);
    expect(s).toMatchObject({ sezione: 'D', documento: true });
    expect(s.testo).toMatch(/2 anni/);
  });

  it.each([
    ['oxycontin', '5 mg'], ['oxycontin', '10 mg'], ['depalgos', '5 mg'], ['depalgos', '10 mg'],
    ['targin', '10 mg'], ['targin', '2.5 mg ,5 mg'], ['tachidol', '500 mg/30 mg COMPRESSA'],
  ])('%s %s: gia\' in sez. D prima del 2009, niente documento, 6 mesi', (n, f) => {
    const s = sez(n, f);
    expect(s).toMatchObject({ sezione: 'D', documento: false });
    expect(s.testo).toMatch(/6 mesi/);
  });

  it('morfina e fentanil non parenterali (RNR): documento anche senza dosaggio', () => {
    expect(farmaciSezioneStupefacenti(['MORFINA SOLFATO'], ['RNR'])).toMatchObject({ documento: true });
    expect(farmaciSezioneStupefacenti(['FENTANIL'], ['RNR'], 'CEROTTO TRANSDERMICO')).toMatchObject({ documento: true });
    expect(farmaciSezioneStupefacenti(['IDROMORFONE CLORIDRATO'], ['RNR'])).toMatchObject({ documento: true });
  });

  it('ossicodone senza dosaggio leggibile: dipende dalla dose, l\'app lo dice', () => {
    const s = farmaciSezioneStupefacenti(['OSSICODONE CLORIDRATO'], ['RNR']);
    expect(s.documento).toBeNull();
    expect(s.testo).toMatch(/10 mg/);
    const t = farmaciAdempimenti({ ricetta: globalThis.farmaciRicetta(['RNR']), regimi: [{ codice: 'RNR' }], classe: globalThis.farmaciClasse('C'), pt: false, stupefacente: s, dpc: null })
      .map(a => a.testo).join('\n');
    expect(t).toMatch(/oltre 10 mg[^\n]*documento/);
    expect(t).toMatch(/6 mesi/);
  });

  it('ossicodone in soluzione: oltre 2,5% p/v (25 mg/ml)', () => {
    expect(farmaciSezioneStupefacenti(['OSSICODONE CLORIDRATO'], ['RNR'], '10 mg/ml SOLUZIONE ORALE').documento).toBe(false);
  });

  it('codeina oltre 100 mg per unita\': documento', () => {
    expect(farmaciSezioneStupefacenti(['CODEINA FOSFATO'], ['RNR'], '120 mg COMPRESSA').documento).toBe(true);
  });

  it('buprenorfina non transdermica: non transitata (esclusa dall\'ordinanza)', () => {
    expect(farmaciSezioneStupefacenti(['BUPRENORFINA'], ['RNR'], '0.2 mg COMPRESSA SUBLINGUALE').documento).toBe(false);
  });
});

describe('prompt: elenchi pre/post 15/6/2009 secondo le ordinanze', () => {
  const righe = html.split('\n');
  it('nessuna riga mette morfina orale, fentanil cerotti, Durogesic, MS Contin, Jurnista o Transtec tra i PRE', () => {
    for (const r of righe.filter(l => /PRE-15\/6\/2009|pre-2009|PRIMA del 15/i.test(l))) {
      const pre = r.split(/POST-15\/6\/2009|DOPO il 15|post-2009/i)[0];
      expect(pre, r.slice(0, 140)).not.toMatch(/MS Contin|Oramorph|Durogesic|Jurnista|Transtec|Abstral|Effentora|fentanil cerott|morfina orale/i);
    }
  });
  it('il prompt cita le ordinanze e la soglia dei 10 mg di ossicodone', () => {
    expect(html).toMatch(/O\.M\. 16\/6\/2009/);
    expect(html).toMatch(/8\/10\/2009/);
    expect(html).toMatch(/ossicodone[^.\n]*oltre 10 mg/i);
    expect(html).toMatch(/codeina[^.\n]*oltre 100 mg/i);
  });
});
