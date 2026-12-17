import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GH_PASSO_AGGIORNATO, GH_WORKFLOW, ghPulisciToken, ghMessaggioErrore, ghAvviaAggiornamento,
  ghTrovaEsecuzione, ghCercaEsecuzione, ghCiSonoNovita, ghStatoEsecuzione,
} from '../fofi-dispatch.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz';

// fetch finto: registra le chiamate e restituisce la risposta indicata
function fakeFetch(risposta) {
  const chiamate = [];
  const fn = async (url, init = {}) => {
    chiamate.push({ url, init });
    if (risposta instanceof Error) throw risposta;
    return { status: risposta.status, ok: risposta.status >= 200 && risposta.status < 300, json: async () => risposta.body };
  };
  fn.chiamate = chiamate;
  return fn;
}

describe('ghPulisciToken', () => {
  it('accetta un token fine-grained e toglie spazi ai lati', () => {
    expect(ghPulisciToken(`  ${TOKEN}\n`)).toEqual({ token: TOKEN });
  });
  it('rifiuta vuoto, spazi interni e testo che non è un token', () => {
    expect(ghPulisciToken('').errore).toMatch(/Incolla/);
    expect(ghPulisciToken('github_pat_abc def').errore).toMatch(/spazi/);
    expect(ghPulisciToken('AIzaSyChiaveGeminiPerSbaglio12345678').errore).toMatch(/github_pat_/);
  });
});

describe('ghAvviaAggiornamento', () => {
  it('POST sul workflow FOFI, ref main, token nell\'header', async () => {
    const f = fakeFetch({ status: 204 });
    expect(await ghAvviaAggiornamento(TOKEN, f)).toEqual({ ok: true });
    const { url, init } = f.chiamate[0];
    expect(url).toBe('https://api.github.com/repos/farmaciadellastazione-tech/verifica-ricetta/actions/workflows/fofi-update.yml/dispatches');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ ref: 'main' });
    expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });
  it('anche 200 vale come avviato', async () => {
    expect((await ghAvviaAggiornamento(TOKEN, fakeFetch({ status: 200, body: {} }))).ok).toBe(true);
  });
  it('errori HTTP → messaggio comprensibile', async () => {
    const r = await ghAvviaAggiornamento(TOKEN, fakeFetch({ status: 401 }));
    expect(r).toMatchObject({ ok: false, status: 401 });
    expect(r.errore).toMatch(/scaduto/);
  });
  it('rete assente → messaggio di connessione', async () => {
    const r = await ghAvviaAggiornamento(TOKEN, fakeFetch(new TypeError('Failed to fetch')));
    expect(r.ok).toBe(false);
    expect(r.errore).toMatch(/connessione/);
  });
});

describe('ghMessaggioErrore', () => {
  it('distingue token scaduto, permessi, repository', () => {
    expect(ghMessaggioErrore(401)).toMatch(/scaduto/);
    expect(ghMessaggioErrore(403)).toMatch(/Actions: Read and write/);
    expect(ghMessaggioErrore(404)).toMatch(/verifica-ricetta/);
    expect(ghMessaggioErrore(502)).toMatch(/riprova/);
  });
});

describe('ghTrovaEsecuzione / ghCercaEsecuzione', () => {
  const avvio = Date.parse('2026-12-17T10:00:00Z');
  const runs = [
    { id: 1, event: 'workflow_dispatch', created_at: '2026-12-16T21:00:00Z' }, // vecchia
    { id: 2, event: 'workflow_dispatch', created_at: '2026-12-17T10:00:05Z' },
    { id: 3, event: 'schedule', created_at: '2026-12-17T10:00:09Z' },
  ];
  it('prende quella manuale partita dopo l\'avvio, non quelle vecchie o del cron', () => {
    expect(ghTrovaEsecuzione(runs, avvio).id).toBe(2);
    expect(ghTrovaEsecuzione(runs.slice(0, 1), avvio)).toBeNull();
    expect(ghTrovaEsecuzione(undefined, avvio)).toBeNull();
  });
  it('tolleranza di 60 s sull\'orologio del dispositivo', () => {
    expect(ghTrovaEsecuzione([{ id: 9, event: 'workflow_dispatch', created_at: '2026-12-17T09:59:20Z' }], avvio).id).toBe(9);
  });
  it('legge le esecuzioni dall\'API', async () => {
    const f = fakeFetch({ status: 200, body: { workflow_runs: runs } });
    expect((await ghCercaEsecuzione(TOKEN, avvio, f)).id).toBe(2);
    expect(f.chiamate[0].url).toMatch(/fofi-update\.yml\/runs\?event=workflow_dispatch/);
  });
});

describe('ghCiSonoNovita', () => {
  const jobs = conclusion => ({ status: 200, body: { jobs: [{ steps: [
    { name: 'Scarica le segnalazioni dalla mail', conclusion: 'success' },
    { name: GH_PASSO_AGGIORNATO, conclusion },
  ] }] } });
  it('passo di bump eseguito → novità; saltato → nessuna novità', async () => {
    expect(await ghCiSonoNovita(TOKEN, 5, fakeFetch(jobs('success')))).toBe(true);
    expect(await ghCiSonoNovita(TOKEN, 5, fakeFetch(jobs('skipped')))).toBe(false);
  });
  it('non si capisce → null', async () => {
    expect(await ghCiSonoNovita(TOKEN, 5, fakeFetch({ status: 200, body: { jobs: [] } }))).toBeNull();
    expect(await ghCiSonoNovita(TOKEN, 5, fakeFetch({ status: 500 }))).toBeNull();
  });
  it('il passo esiste davvero nel workflow (se lo si rinomina, va aggiornato anche qui)', () => {
    const yml = readFileSync(resolve(ROOT, '.github/workflows', GH_WORKFLOW), 'utf8');
    expect(yml.split(/\r?\n/).map(r => r.trim())).toContain(`- name: ${GH_PASSO_AGGIORNATO}`);
  });
});

describe('ghStatoEsecuzione', () => {
  it('in attesa, in coda, in corso', () => {
    expect(ghStatoEsecuzione(null)).toMatchObject({ finito: false, esito: 'in-corso' });
    expect(ghStatoEsecuzione({ status: 'queued' }).testo).toMatch(/coda/);
    expect(ghStatoEsecuzione({ status: 'in_progress' }).testo).toMatch(/in corso/);
  });
  it('finito: aggiornato / nessuna novità / non si sa / errore', () => {
    const ok = { status: 'completed', conclusion: 'success' };
    expect(ghStatoEsecuzione(ok, true).esito).toBe('aggiornato');
    expect(ghStatoEsecuzione(ok, false).esito).toBe('nessuna-novita');
    expect(ghStatoEsecuzione(ok, null).esito).toBe('fatto');
    expect(ghStatoEsecuzione({ status: 'completed', conclusion: 'failure' }, null)).toMatchObject({ finito: true, esito: 'errore' });
  });
});

describe('integrazione nella pagina', () => {
  it('banca-dati.html carica fofi-dispatch.js e il service worker lo mette in cache', () => {
    expect(readFileSync(resolve(ROOT, 'banca-dati.html'), 'utf8')).toContain('<script src="fofi-dispatch.js"></script>');
    expect(readFileSync(resolve(ROOT, 'sw.js'), 'utf8')).toContain("'./fofi-dispatch.js'");
  });
  it('nessun token scritto nel codice', () => {
    for (const f of ['banca-dati.html', 'fofi-dispatch.js']) {
      expect(readFileSync(resolve(ROOT, f), 'utf8')).not.toMatch(/(github_pat_|ghp_)[A-Za-z0-9_]{20,}/);
    }
  });
});
