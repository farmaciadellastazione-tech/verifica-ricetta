import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

// Nel browser gli <script src> classici condividono lo spazio globale: una
// funzione con lo stesso nome in due file sostituisce silenziosamente l'altra
// (vitest invece importa ogni file isolato e non se ne accorge). Caso reale del
// 04/12/2026: _parole di dpc-core.js avrebbe sostituito quella di
// canale-eparine.js (riconoscimento dell'enoxaparina).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+\.js)"><\/script>/g)].map(m => m[1]);

function caricaComeNelBrowser() {
  const ctx = vm.createContext({ console });
  ctx.globalThis = ctx;
  for (const s of scripts) vm.runInContext(readFileSync(resolve(ROOT, s), 'utf8'), ctx, { filename: s });
  return ctx;
}

describe('script della pagina caricati insieme come nel browser', () => {
  it('si caricano tutti senza errori di nomi duplicati', () => {
    expect(scripts).toEqual(expect.arrayContaining(['canale-eparine.js', 'dpc-core.js', 'dpc-liguria.js', 'controlli-ricetta.js']));
    expect(() => caricaComeNelBrowser()).not.toThrow();
  });

  // (const/let doppi fanno gia' fallire il caricamento qui sopra; le function
  // invece si sostituiscono senza errori)
  it('nessuna funzione di primo livello definita in due file diversi', () => {
    const dove = new Map();
    const doppie = [];
    for (const s of scripts) {
      const src = readFileSync(resolve(ROOT, s), 'utf8');
      for (const m of src.matchAll(/^(?:async\s+)?function\s+([\w$]+)/gm)) {
        const nome = m[1];
        if (dove.has(nome) && dove.get(nome) !== s) doppie.push(`${nome}: ${dove.get(nome)} e ${s}`);
        dove.set(nome, s);
      }
    }
    expect(doppie).toEqual([]);
  });

  it('enoxaparina e DPC funzionano insieme', () => {
    const ctx = caricaComeNelBrowser();
    expect(ctx.isEnoxaparina('INHIXA*6SIR 4000UI')).toBe(true);
    expect(ctx.isEnoxaparina('Eliquis 5 mg')).toBe(false);
    expect(ctx.cercaDpc({ farmaco: 'Nustendi' })?.principio).toMatch(/BEMPEDOICO/);
  });
});
