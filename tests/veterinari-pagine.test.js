import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../veterinari-core.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leggi = f => readFileSync(resolve(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const html = leggi('index.html'), farmaci = leggi('farmaci.html'), sw = leggi('sw.js');
const corpo = n => (html.match(new RegExp(`function ${n}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`)) || [''])[0];
const da = html.indexOf('function getRequisiti() {'), a = html.indexOf('\nasync function analizza() {', da);
const prompt = (tipo, stato = 'da-spedire') => new Function('tipoSelezionato', 'statoRicetta', 'document', 'fofiHits', 'fofiTotale', 'images',
  html.slice(da, a) + '; return buildPrompt();')(tipo, stato, { getElementById: id => ({ value: id === 'f-rev' ? 'REV123' : id === 'f-animale' ? 'cane Fido' : '' }), querySelectorAll: () => [] }, [], 0, []);

describe('index.html — ricetta veterinaria', () => {
  it('istruzioni proprie, con i dati REV e animale solo nella parte variabile', () => {
    const p = prompt('veterinaria');
    expect(p.fisso).toMatch(/218\/2023/);
    expect(p.fisso).not.toMatch(/FLUNITRAZEPAM|193\/2006/);
    expect(p.fisso).not.toMatch(/REV123|Fido/);
    expect(p.variabile).toMatch(/REV123[\s\S]*Fido/);
  });
  it('gli altri tipi non ricevono regole o dati veterinari', () => {
    for (const t of ['bianca', 'ssn', 'stupefacenti']) expect(prompt(t).variabile).not.toMatch(/REV123|Fido/);
  });
  it('tolte le righe superate (timbro, prezzo, D.Lgs. 193/2006)', () => {
    expect(html).not.toMatch(/193\/2006/);
    expect(html).not.toMatch(/Veterinaria: "Apporre prezzo/);
    expect(html).not.toMatch(/Veterinaria: prezzo \+ timbro/);
  });
  it('campi: REV e animale solo per la veterinaria, svuotati da Nuova verifica', () => {
    expect(corpo('visibilitaCondizionale')).toMatch(/'rev-row'/);
    expect(corpo('visibilitaCondizionale')).toMatch(/'animale-row'/);
    expect(corpo('visibilitaCondizionale')).toMatch(/'cf-row'/);
    expect(corpo('nuovaVerifica')).toMatch(/'f-rev','f-animale'/);
  });
  it('i controlli del sistema entrano nel risultato', () => {
    expect(corpo('mostraRisultati')).toMatch(/controlliVeterinari\(/);
    expect(corpo('analizza')).toMatch(/await caricaVeterinari\(\)/);
  });
  it('script inclusi e dati in cache', () => {
    expect(html).toContain('<script src="veterinari-core.js"></script>');
    expect(farmaci).toContain("s.src = 'veterinari-core.js'");
    expect(sw).toContain("'./veterinari-core.js'");
    expect(sw).toContain("'./veterinari-db.json'");
  });
});

describe('farmaci.html (voce 3)', () => {
  it('cerca anche nel prontuario veterinario e ne cita la fonte', () => {
    expect(farmaci).toMatch(/vetCerca\(/);
    expect(farmaci).toMatch(/Ministero della Salute/);
    expect(farmaci).toMatch(/id="vet-aggiornato"/);
  });
});

describe('nessuna funzione doppia tra veterinari-core.js e le pagine', () => {
  it('nomi unici', () => {
    const nomi = t => [...t.matchAll(/^(?:async )?function (\w+)|^(?:const|let) (\w+)/gm)].map(m => m[1] || m[2]);
    const core = new Set(nomi(leggi('veterinari-core.js')));
    for (const f of ['farmaci.html', 'farmaci-core.js', 'dpc-core.js', 'dpc-liguria.js', 'index.html', 'controlli-ricetta.js', 'fofi-match.js']) {
      expect(nomi(leggi(f)).filter(n => core.has(n)), f).toEqual([]);
    }
  });
});

describe('veterinari-db.json', () => {
  const db = JSON.parse(leggi('veterinari-db.json'));
  const { vetCerca, vetSezione } = globalThis;
  it('completo, datato e con farmaci noti', () => {
    expect(db.aggiornato).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(db.prodotti.reduce((n, p) => n + p[7].length, 0)).toBeGreaterThan(8000);
    expect(vetCerca('apoquel', db).prodotti.length).toBeGreaterThan(0);
    expect(vetSezione(vetCerca('soliphen', db).prodotti[0])).toBe('C');
  });
  it('niente caratteri rovinati', () => { expect(JSON.stringify(db)).not.toMatch(/Ã.|Â /); });
});
