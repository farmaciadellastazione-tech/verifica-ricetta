import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// 22/12/2026: a dicembre GitHub ha eseguito 0-2 delle 4 corse FOFI programmate
// al giorno (tre giorni a zero), spesso con ore di ritardo; idem le regole. Più
// corse programmate: quelle che partono recuperano quelle saltate. E il 21/12
// l'installazione dei pacchetti Ubuntu (apt-get, codice 100) ha fermato la corsa.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const wf = f => readFileSync(resolve(ROOT, '.github/workflows', f), 'utf8');

// Ore UTC (lun-sab) coperte dalle righe cron del file, con i minuti usati.
function orariCron(yml) {
  const ore = new Set();
  const minuti = new Set();
  for (const [, min, h, , , dow] of yml.matchAll(/- cron: '(\S+) (\S+) (\S+) (\S+) (\S+)'/g)) {
    expect(dow).toBe('1-6');
    minuti.add(Number(min));
    for (const parte of h.split(',')) {
      const [range, passo] = parte.split('/');
      const [da, a] = range.includes('-') ? range.split('-').map(Number) : [Number(range), Number(range)];
      for (let o = da; o <= a; o += Number(passo || 1)) ore.add(o);
    }
  }
  return { ore: [...ore].sort((x, y) => x - y), minuti: [...minuti] };
}

describe('orari dei workflow programmati', () => {
  it('FOFI: ogni ora dalle 6 alle 19 UTC (7-20 in Italia d\'inverno), lun-sab', () => {
    const { ore, minuti } = orariCron(wf('fofi-update.yml'));
    for (let o = 6; o <= 19; o++) expect(ore, `ora ${o}`).toContain(o);
  });

  it('regole: almeno 5 corse al giorno, distribuite tra le 6 e le 18 UTC', () => {
    const { ore } = orariCron(wf('regole-update.yml'));
    expect(ore.length).toBeGreaterThanOrEqual(5);
    expect(Math.min(...ore)).toBeLessThanOrEqual(6);
    expect(Math.max(...ore)).toBeGreaterThanOrEqual(18);
  });

  it('niente minuti tondi (:00, :30): a quell\'ora GitHub è più carico', () => {
    for (const f of ['fofi-update.yml', 'regole-update.yml']) {
      for (const m of orariCron(wf(f)).minuti) expect([0, 30], `${f} minuto ${m}`).not.toContain(m);
    }
  });

  it('una corsa alla volta (concurrency) in entrambi, ora che sono più fitte', () => {
    for (const f of ['fofi-update.yml', 'regole-update.yml']) {
      expect(wf(f), f).toMatch(/\nconcurrency:\s*\n\s+group: [^\n]+\n\s+cancel-in-progress: false/);
    }
  });
});

describe('installazione dei pacchetti Ubuntu con nuovi tentativi', () => {
  for (const f of ['fofi-update.yml', 'regole-update.yml']) {
    it(`${f}: apt-get riprova 3 volte prima di fallire`, () => {
      const passo = wf(f).match(/- name: Installa dipendenze[\s\S]*?(?=\n\s*- name:|\n\s*#)/)[0];
      expect(passo).toMatch(/for i in 1 2 3; do/);
      expect(passo).toMatch(/apt-get update[^\n]*&&[^\n]*apt-get install[^\n]*&& break/);
      expect(passo).toMatch(/sleep \d+/);
      expect(passo).toMatch(/exit 1/);
    });
  }
});
