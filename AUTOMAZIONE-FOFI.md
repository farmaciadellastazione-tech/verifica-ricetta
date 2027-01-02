# Automazione aggiornamento FOFI (GitHub Actions)

Il workflow [`.github/workflows/fofi-update.yml`](.github/workflows/fofi-update.yml)
controlla ogni mattina la casella della farmacia: se è arrivato un nuovo Excel
*"Segnalazioni urgenti FOFI"* dall'Ordine (`ordinesp@fofiruf.it`), aggiorna
`fofi-db.js`, bumpa versione + cache, lancia i test e **apre una Pull Request su
`dev`** con l'elenco delle nuove circolari. Tu controlli il diff e fai merge.

**Non tocca mai `main`** (la produzione resta a conferma manuale) e accede alla
mail in **sola lettura**. Se il formato dell'Excel cambia, il job **fallisce in
modo rumoroso** invece di committare dati sbagliati.

---

## Setup una-tantum (~10 minuti)

Serve dare al workflow una credenziale Gmail propria (sola lettura), indipendente
dal tuo accesso. Si fa con tre "secret" del repository.

### 1. Abilita la Gmail API e crea le credenziali OAuth

1. Vai su [Google Cloud Console](https://console.cloud.google.com/) → crea (o scegli)
   un progetto.
2. **API e servizi → Libreria** → cerca **Gmail API** → *Abilita*.
3. **API e servizi → Schermata consenso OAuth** → tipo *Esterno* → inserisci come
   *utente di test* l'indirizzo `farmaciadellastazione@gmail.com`.
4. **API e servizi → Credenziali → Crea credenziali → ID client OAuth** → tipo
   *Applicazione web* → in *URI di reindirizzamento autorizzati* aggiungi
   `https://developers.google.com/oauthplayground` → *Crea*.
5. Copia **ID client** e **Client secret**.

### 2. Ottieni il Refresh token (con OAuth Playground)

1. Apri [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/).
2. Ingranaggio (⚙, in alto a destra) → spunta *Use your own OAuth credentials* →
   incolla **ID client** e **Client secret**.
3. A sinistra, nel campo *Input your own scopes*, scrivi:
   `https://www.googleapis.com/auth/gmail.readonly` → **Authorize APIs** →
   accedi con `farmaciadellastazione@gmail.com` e concedi.
4. **Exchange authorization code for tokens** → copia il **Refresh token**.

### 3. Aggiungi i secret al repository

GitHub → repo `verifica-ricetta` → **Settings → Secrets and variables → Actions →
New repository secret**. Crea i tre:

| Nome | Valore |
|------|--------|
| `GMAIL_CLIENT_ID` | l'ID client del punto 1 |
| `GMAIL_CLIENT_SECRET` | il client secret del punto 1 |
| `GMAIL_REFRESH_TOKEN` | il refresh token del punto 2 |

---

## Provarla

Scorciatoia: in `banca-dati.html` il pulsante **🔄 Aggiorna ora** apre
direttamente la pagina del workflow su GitHub (serve essere loggati).

- GitHub → scheda **Actions** → *Aggiornamento banca dati FOFI* → **Run workflow**
  (sul branch `dev`). Se non ci sono circolari nuove, il job termina senza fare
  nulla; altrimenti compare una PR verso `dev`.

> Lo **scheduler automatico** (lun-sab alle 07:13, 11:13, 15:13, 18:13 ora solare; un'ora
> dopo con l'ora legale; GitHub può ritardare anche di ore o saltare un giro,
> soprattutto agli orari tondi: per questo il minuto è 13) parte solo quando il workflow è
> presente sul **branch di default** del repo (`main`): finché resta solo su
> `dev`, usalo a mano con *Run workflow*. Dopo il merge su `main` (con la tua
> conferma) gira da solo.

## Cosa fa, passo per passo

1. `tools/fetch-fofi-email.mjs` — legge la mail (ultimi 30 giorni) da tre fonti:
   - Excel cumulativo dell'Ordine (formato storico, **sospeso dal 3/11/2026**);
   - **PDF delle singole circolari FOFI** linkati (rufblob) nelle mail di
     `ordinesp@fofiruf.it`: testo via `pdftotext`, parsing in `fofi-avvisi.js`;
   - **inoltri di Federfarma La Spezia** (`info@federfarmalaspezia.it`) con oggetto
     "furto/smarrimento/falsificazione…" di un medico: voci senza numero
     (`n:null`, `src:"Federfarma SP"`, `d`=data mail, `k`=Message-ID per la deduplica).
     Gli allegati PDF scansionati (es. ATSL: `pdftotext` legge solo il timbro di
     protocollo) passano per **OCR** (`pdftoppm` + `tesseract -l ita`). Le voci già
     salvate con solo l'oggetto vengono rilette automaticamente (finestra 45 giorni)
     e il loro testo sostituito, solo se l'OCR produce testo utile.
     Il testo OCR va nel campo **`ocr`**, consultabile nella pagina Banca dati
     (riquadro "Testo dell'allegato") ma **escluso dal matching**: le lettere degli
     ospedali contengono decine di nomi estranei (amministrativi, infermieri,
     direttori) che farebbero scattare il banner per ogni omonimo. L'allarme resta
     sull'oggetto della mail. La pagina di accompagnamento ATSL ("invio copia
     smarrimento/furto…") viene scartata.
2. `tools/build-fofi-db.mjs --write` (Excel) e `tools/apply-fofi-entries.mjs --write`
   (PDF/Federfarma) — accodano solo le voci nuove (deterministico, nessuna AI).
   A mano: `node tools/apply-fofi-entries.mjs 16130.pdf 16132.pdf --date 03/11/2026 --write`.
   Se non arriva nulla da 21 giorni, il passo "Controllo banca dati ferma" fa
   **fallire il job** (mail di GitHub): probabile nuovo cambio di formato.
3. `tools/bump-build.mjs` — incrementa `APP_BUILD`/data in `index.html` e allinea
   `CACHE_NAME` in `sw.js` (invalida la cache delle PWA installate).
4. `npm test` — la suite deve passare.
5. Apre/aggiorna la PR `auto/fofi-update` → `dev`.

## Se qualcosa va storto

- **`Errore 403: access_denied` durante l'autorizzazione** ("app in fase di test,
  accessibile solo ai tester approvati"): l'account non è tra gli utenti di test.
  Vai su **Schermata consenso OAuth → Utenti di test → Aggiungi utenti** e inserisci
  `farmaciadellastazione@gmail.com`, poi riprova. **Lascia l'app in stato "Test"**
  (non pubblicarla): in Test lo scope `gmail.readonly` funziona per i tuoi utenti di
  test senza verifica Google. All'avviso "app non verificata" → *Avanzate → Vai a… (non sicura)*.
- **Job fallito su "fetch mail"**: token scaduto/revocato o quota → rigenera il
  refresh token (passo 2) e aggiorna il secret.
- **Job fallito su build/test**: probabile cambio di formato dell'Excel → apri
  il log, aggiorna `fofi-xlsx.js` e i test, poi rilancia.
- **Job fallito su "Controllo banca dati ferma"**: nessuna segnalazione da 21+
  giorni. Controlla le ultime mail dell'Ordine/Federfarma: se il formato è cambiato
  aggiorna `fofi-avvisi.js` (+ test in `tests/fofi-avvisi.test.js`).
- **Prova senza deploy**: *Run workflow* con **dry_run** spuntato mostra le voci
  che verrebbero aggiunte senza aprire PR né toccare `main`.
- La FOFI ha anche una sezione sul suo sito (*La professione del farmacista →
  Furti/Smarrimenti/falsificazioni*, accesso con codice fiscale): non è
  automatizzabile, serve come consultazione manuale.
- In ogni caso la banca dati **non** viene modificata finché la PR non è approvata.

---

# Automazione regole di prescrizione (note AIFA, riclassificazioni, DPC)

Workflow `.github/workflows/regole-update.yml`, lun-sab alle 07:17 e 13:47 (ora solare).

1. `tools/update-regole.mjs` legge le mail di `federfarmalaspezia.it` e
   `fofiruf.it` degli ultimi 30 giorni. Tiene solo quelle con oggetto
   pertinente (`circolarePertinente` in `regole-core.js`: AIFA/note, RRS
   riclassificazioni, DPC, modalità di prescrizione/erogazione).
2. Ricava il testo di corpo mail e allegati PDF/docx (OCR per le scansioni) e
   lo passa a Gemini, che restituisce le regole con una **citazione testuale**.
3. `validaRegola` scarta le regole la cui citazione non si trova nel testo
   della circolare, senza farmaci citati o con data non valida; scarta anche
   doppioni (promemoria) ed enoxaparina (la gestisce `canale-eparine.js`).
4. Apre/aggiorna la PR `auto/regole-update` → `dev`, che tocca solo
   `regole-prescrizione.js`. **Nessun merge automatico**: la descrizione
   mostra regola + citazione per ciascuna voce. Per togliere una regola si
   cancella la sua riga nel branch della PR.
5. Al merge in `dev` il job `bump` aggiorna build e cache PWA. In produzione la
   regola arriva con la propagazione dev → main della pipeline FOFI (o con un
   merge manuale).

**Avvisi dalla casella dell'ufficio dell'Ordine** (`mail@ordinefarmacistisp.it`,
dal 31/12/2026): testo libero, a volte con dati dei pazienti. Il workflow li
**segnala soltanto** nella PR ("Avviso dell'Ordine SP del …: DA VALUTARE A MANO"),
con la sola data perché PR e log sono pubblici. Il revisore legge la mail e
inserisce la voce **su `dev`** con `tools/apply-fofi-entries.mjs` (`k` = Message-ID,
niente dati del paziente), non nel branch della PR: la corsa successiva lo
riscrive e la voce andrebbe persa. La PR va poi mergiata anche se la mail non
riguardava ricette: chiusa senza merge, l'avviso viene riproposto. La pipeline FOFI, che pubblica da sola, non legge questa casella.

Secret necessari: `GMAIL_USER`, `GMAIL_APP_PASSWORD` (già presenti) e
**`GEMINI_API_KEY`** (Settings → Secrets and variables → Actions).

Prima esecuzione / recupero arretrato: *Actions → Aggiornamento regole di
prescrizione → Run workflow* con `giorni` = 60.

Una PR chiusa senza merge vale come rifiuto: le circolari restano tra le
esaminate solo se mergiate, quindi alla corsa successiva verrebbero
riproposte. Per rifiutare definitivamente una regola, meglio cancellarne la
riga nel branch e mergiare (la circolare resta in `REGOLE_ESAMINATE`).

---

# Automazione prontuario veterinario

Workflow `.github/workflows/veterinari-update.yml`, ogni lunedì mattina (tre
tentativi). Scarica l'open data "Farmaci veterinari" del Ministero della Salute
e, se è cambiato, apre (o aggiorna) una PR su `dev` con l'elenco di medicinali
nuovi, tolti e con ricetta cambiata. **Non viene unita da sola.** Dopo l'unione
in `dev` la build si aggiorna da sola; in produzione arriva con il primo
aggiornamento FOFI o con un merge manuale.

Si ferma in errore se il file ha oltre il 10% di confezioni in meno. Se i test
falliscono la PR si apre lo stesso, con l'avviso in cima. A mano:
`node tools/build-veterinari-db.mjs --write`, poi `node tools/bump-build.mjs`.
