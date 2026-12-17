// Avvio a richiesta dell'aggiornamento della banca dati FOFI dall'app
// (banca-dati.html), senza passare dalla pagina di GitHub.
//
// Il token GitHub NON sta nel codice (repo pubblico: vedi la chiave Gemini
// revocata): è un token fine-grained creato dal farmacista, valido solo per
// questo repository con permesso "Actions: Read and write", salvato nel
// localStorage del dispositivo. Le funzioni qui sono pure (fetch iniettato),
// così si provano in Node senza rete: tests/fofi-dispatch.test.js.

const GH_REPO = 'farmaciadellastazione-tech/verifica-ricetta';
const GH_WORKFLOW = 'fofi-update.yml';
const GH_REF = 'main'; // il cron gira dal workflow di main: stessa cosa a mano
const GH_TOKEN_STORAGE = 'github-token-fofi';
const GH_API = 'https://api.github.com';

// Passo del workflow che parte solo se sono arrivate segnalazioni nuove:
// se è "skipped" la mail non conteneva niente di nuovo.
const GH_PASSO_AGGIORNATO = 'Bump versione + cache PWA';

function ghHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

// Pulisce il token incollato (spazi, a capo) e controlla che abbia la forma
// di un token GitHub. Restituisce { token } oppure { errore }.
function ghPulisciToken(testo) {
  const token = String(testo || '').trim();
  if (!token) return { errore: 'Incolla il token GitHub.' };
  if (/\s/.test(token)) return { errore: 'Il token contiene spazi: copialo di nuovo per intero.' };
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) {
    return { errore: 'Non sembra un token GitHub (inizia con "github_pat_").' };
  }
  return { token };
}

// Messaggio per l'utente da uno stato HTTP di errore dell'API GitHub.
function ghMessaggioErrore(status) {
  if (status === 401) return 'Token non valido o scaduto: creane uno nuovo e incollalo qui sotto.';
  if (status === 403) return 'Il token non ha il permesso "Actions: Read and write" su questo repository.';
  if (status === 404) return 'Il token non dà accesso al repository verifica-ricetta (va scelto in "Repository access").';
  if (status === 422) return 'GitHub ha rifiutato l\'avvio (workflow disattivato?). Usa il collegamento a GitHub.';
  if (status === 429) return 'Troppe richieste a GitHub: riprova tra qualche minuto.';
  if (status >= 500) return 'GitHub non risponde in questo momento: riprova tra poco.';
  return `Errore GitHub (${status}).`;
}

// Avvia il workflow. Restituisce { ok: true } oppure { ok: false, errore, status }.
async function ghAvviaAggiornamento(token, fetchFn = fetch) {
  let resp;
  try {
    resp = await fetchFn(`${GH_API}/repos/${GH_REPO}/actions/workflows/${GH_WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: GH_REF }),
    });
  } catch (e) {
    return { ok: false, errore: 'Nessuna connessione: controlla la rete e riprova.' };
  }
  // 204 = avviato (alcune versioni dell'API rispondono 200 con i dettagli)
  if (resp.status === 204 || resp.status === 200) return { ok: true };
  return { ok: false, status: resp.status, errore: ghMessaggioErrore(resp.status) };
}

// Tra le esecuzioni avviate a mano, quella partita dopo il nostro avvio
// (con 60 s di tolleranza sugli orologi). null se non c'è ancora.
function ghTrovaEsecuzione(runs, avvioMs) {
  const candidate = (runs || [])
    .filter(r => r && r.event === 'workflow_dispatch' && Date.parse(r.created_at) >= avvioMs - 60000)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return candidate[0] || null;
}

async function ghCercaEsecuzione(token, avvioMs, fetchFn = fetch) {
  const resp = await fetchFn(
    `${GH_API}/repos/${GH_REPO}/actions/workflows/${GH_WORKFLOW}/runs?event=workflow_dispatch&per_page=5`,
    { headers: ghHeaders(token) });
  if (!resp.ok) throw new Error(ghMessaggioErrore(resp.status));
  const dati = await resp.json();
  return ghTrovaEsecuzione(dati.workflow_runs, avvioMs);
}

// Per un'esecuzione finita con successo: c'erano segnalazioni nuove?
// true / false, null se non si capisce (passo non trovato).
async function ghCiSonoNovita(token, runId, fetchFn = fetch) {
  const resp = await fetchFn(`${GH_API}/repos/${GH_REPO}/actions/runs/${runId}/jobs`, { headers: ghHeaders(token) });
  if (!resp.ok) return null;
  const dati = await resp.json();
  const passi = (dati.jobs || []).flatMap(j => j.steps || []);
  const passo = passi.find(p => p.name === GH_PASSO_AGGIORNATO);
  if (!passo) return null;
  if (passo.conclusion === 'success') return true;
  if (passo.conclusion === 'skipped') return false;
  return null;
}

// Stato da mostrare per un'esecuzione: { finito, esito, testo }.
// esito: 'in-corso' | 'aggiornato' | 'nessuna-novita' | 'fatto' | 'errore'.
// novita (da ghCiSonoNovita) serve solo a esecuzione finita con successo.
function ghStatoEsecuzione(run, novita) {
  if (!run) return { finito: false, esito: 'in-corso', testo: '⏳ Avviato, in attesa che GitHub lo prenda in carico…' };
  if (run.status !== 'completed') {
    return { finito: false, esito: 'in-corso', testo: run.status === 'in_progress'
      ? '⏳ Controllo della posta e aggiornamento in corso…'
      : '⏳ In coda su GitHub…' };
  }
  if (run.conclusion !== 'success') {
    return { finito: true, esito: 'errore', testo: `❌ Aggiornamento non riuscito (${run.conclusion || 'errore'}). Dettagli sul collegamento a GitHub.` };
  }
  if (novita === true) {
    return { finito: true, esito: 'aggiornato', testo: '✅ Nuove segnalazioni aggiunte. Tra un paio di minuti chiudi e riapri l\'app (o ricarica la pagina) per vederle.' };
  }
  if (novita === false) {
    return { finito: true, esito: 'nessuna-novita', testo: '✅ Fatto: nessuna segnalazione nuova nella posta. La banca dati è già aggiornata.' };
  }
  return { finito: true, esito: 'fatto', testo: '✅ Controllo completato. Se c\'erano novità, ricarica la pagina tra un paio di minuti.' };
}

// ── Export per browser + Node ────────────────────────────────────────────

const _ghExports = { GH_REPO, GH_WORKFLOW, GH_REF, GH_TOKEN_STORAGE, GH_PASSO_AGGIORNATO, ghPulisciToken, ghMessaggioErrore, ghAvviaAggiornamento, ghTrovaEsecuzione, ghCercaEsecuzione, ghCiSonoNovita, ghStatoEsecuzione };
Object.assign(globalThis, _ghExports);
if (typeof module !== 'undefined' && module.exports) module.exports = _ghExports;
