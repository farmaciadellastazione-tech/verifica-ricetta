// canale-eparine.js — canale di erogazione dell'enoxaparina (DPC o convenzionata).
//
// Fonti: circ. Federfarma Liguria FF.Lig 0100 del 23/10/2026 (allegata la nota
// Regione Liguria Prot-2026-0524156 del 21/10/2026), FF.Lig 0105 del 13/11/2026 e
// FF.Lig 0107 del 18/11/2026 (allegata la nota Regione Prot-2026-0573324).
//   • Ricette SSN redatte fino al 15/11/2026 → DPC, entro i 30 gg di validità.
//   • Dal 16/11/2026: sigla "DPC" sulla riga dell'enoxaparina (indicazione A-PHT, profilassi
//     TVP in chirurgia generale/ortopedica) → DPC; nessuna sigla → convenzionata.
//     La sigla può stare in coda o sotto la riga del farmaco oppure nel campo
//     della nota AIFA (circ. 0107); la scritta stampata "contiene farmaci in DPC
//     nella regione di prescrizione" non conta.
//   • Biosimilari: il marchio prescritto non si sostituisce; con il solo principio
//     attivo il farmacista può fornire un analogo.
//   • Ricetta mista (righe con e senza sigla DPC): niente doppio canale, l'assistito
//     sceglie il farmaco più urgente (DGR 375/2024, circ. FF.Lig 0047 del 30/04/2024).
//     Dal 16/11/2026 la ricetta mista prevale su DPC/convenzionata; fino al 15/11
//     le sigle non decidono il canale dell'enoxaparina, quindi sigle diverse
//     danno "da verificare" (è mista solo se gli altri farmaci sono convenzionati).
// Riguarda SOLO l'enoxaparina: le altre EBPM non sono citate dalle circolari.
//
// Logica pura, come fofi-match.js: caricata da index.html via <script src> e dai
// test vitest via import. La decisione la prende questo codice, non Gemini.

// Risposte di Gemini accettate come "mista" (dopo minuscole e senza virgolette).
const VARIANTI_MISTA = new Set(['mista', 'misto', 'miste', 'misti', 'ricetta mista', 'mixed']);

const DATA_NUOVE_REGOLE = 20261116; // yyyymmdd: dal 16/11/2026 conta la sigla DPC

// Marchi citati dalla circolare 0100 ("Rovi" compare come "Enoxaparina Rovi").
const MARCHI_ENOXAPARINA = ['inhixa', 'clexane', 'ghemaxan', 'rovinadil', 'rovi'];

function _parole(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/).filter(Boolean);
}

function _haMarchio(farmaco) {
  return _parole(farmaco).some(w => MARCHI_ENOXAPARINA.includes(w));
}

function isEnoxaparina(farmaco) {
  const w = _parole(farmaco);
  return w.some(x => x.startsWith('enoxaparin')) || _haMarchio(farmaco);
}

// 'yyyy-mm-dd' (campo data del modulo) oppure 'dd/mm/yyyy', 'dd-mm-yy', 'dd.mm.yyyy'
// (letta dalla foto) → numero yyyymmdd; null se assente o non valida.
function parseDataRicetta(s) {
  const t = String(s || '').trim();
  let y, m, d, r;
  if ((r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/))) {
    [d, m, y] = [+r[1], +r[2], +r[3]];
    if (y < 100) y += 2000;
  } else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // es. 31/11
  return y * 10000 + m * 100 + d;
}

// farmaci: nomi letti dalla foto e/o digitati; tipo: tipoSelezionato;
// data: data di redazione; siglaDpc (da Gemini, normalizzato):
//   'presente'     sigla "DPC" sulla riga dell'enoxaparina (e su tutte le righe);
//   'assente'      riga dell'enoxaparina e suo campo note leggibili e nessuna sigla
//                  sulla ricetta: un campo note vuoto da solo NON basta (circ. 0107);
//   'mista'        sigla DPC su alcune righe e non su altre: ricetta mista, non
//                  erogabile nel doppio canale (DGR 375/2024, circ. FF.Lig 0047);
//   'non_visibile' (o altro) sigla illeggibile o riga dell'enoxaparina non in foto.
// formato/regione (campo "ricetta" letto da Gemini): un esito DPC su ricetta SASN
// diventa convenzionata, su rossa di altra regione "da verificare" (Disciplinare
// DPC 2023, Delibera ALiSa 130/2023, punto E.11).
// Restituisce null se il riquadro non serve.
function canaleEnoxaparina({ farmaci, tipo, data, siglaDpc, formato, regione } = {}) {
  const enox = (Array.isArray(farmaci) ? farmaci : [farmaci]).filter(isEnoxaparina);
  if (!enox.length || tipo !== 'ssn') return null;

  const sostituzione = enox.some(_haMarchio)
    ? 'Marchio prescritto non sostituibile: è un biosimilare.'
    : 'Prescritto il solo principio attivo: il farmacista può fornire un medicinale analogo (stesso dosaggio, forma e unità posologiche).';

  // Gemini (soprattutto i modelli di riserva) può rispondere "Presente", " ASSENTE "...
  // Varianti dei modelli di riserva: SOLO un elenco chiuso, niente ricerche
  // approssimate ("non mista" non deve diventare "mista").
  const grezzo = String(siglaDpc || '').toLowerCase().replace(/["'«»]/g, '').trim();
  const sigla = VARIANTI_MISTA.has(grezzo) ? 'mista' : grezzo;
  const giorno = parseDataRicetta(data);
  // Ricetta mista certa solo con data certa dal 16/11/2026: fino al 15/11
  // l'enoxaparina è DPC con o senza sigla, quindi le sigle diverse non la provano.
  let mista = sigla === 'mista' && giorno !== null && giorno >= DATA_NUOVE_REGOLE;
  let canale, motivo;
  if (giorno === null) {
    canale = 'DA_VERIFICARE';
    motivo = sigla === 'mista'
      ? `Data di redazione non leggibile: controllala. Le righe hanno sigle "DPC" diverse: se la ricetta è redatta dal 16/11/2026 è mista e si eroga un solo canale, il farmaco più urgente per l'assistito (DGR 375/2024, circ. FF.Lig 0047); se è fino al 15/11 l'enoxaparina va in DPC e la ricetta è mista solo se gli altri farmaci sono in convenzionata.`
      : `Data di redazione non leggibile: controllala. Fino al 15/11/2026 → DPC; dal 16/11/2026 decide la sigla "DPC" sulla riga dell'enoxaparina (in coda o sotto la riga del farmaco, o nel campo note). Se la ricetta ha righe con la sigla e righe senza è mista: si eroga un solo canale, il farmaco più urgente per l'assistito (DGR 375/2024).`;
  } else if (giorno < DATA_NUOVE_REGOLE) {
    if (sigla === 'mista') {
      canale = 'DA_VERIFICARE';
      motivo = `Ricetta redatta fino al 15/11/2026: l'enoxaparina si eroga in DPC con o senza sigla. La sigla "DPC" compare solo su alcune righe: se gli altri farmaci sono in convenzionata (non nell'Elenco A DPC) la ricetta è mista e si eroga un solo canale, il farmaco più urgente per l'assistito (DGR 375/2024, circ. FF.Lig 0047); se sono tutti in DPC si erogano insieme.`;
    } else {
      canale = 'DPC';
      motivo = 'Ricetta redatta fino al 15/11/2026: si eroga in DPC (entro i 30 giorni di validità), con o senza sigla.';
    }
  } else if (mista) {
    canale = 'MISTA';
    motivo = `Ricetta mista DPC + convenzionata (righe con la sigla "DPC" e righe senza): non si possono erogare i due canali sulla stessa ricetta (DGR 375/2024, circ. FF.Lig 0047). Si sceglie un solo canale: l'assistito indica il farmaco più urgente e si eroga solo quello; gli altri farmaci non si possono erogare con questa ricetta.`;
  } else if (sigla === 'presente') {
    canale = 'DPC';
    motivo = `Sigla "DPC" sulla riga dell'enoxaparina (profilassi TVP in chirurgia generale/ortopedica, A-PHT): ordine su GopenDPC. Se sulla ricetta ci sono anche farmaci in convenzionata la ricetta è mista: si eroga un solo canale (DGR 375/2024).`;
  } else if (sigla === 'assente') {
    canale = 'CONVENZIONATA';
    motivo = `Nessuna sigla "DPC" sulla ricetta: né sulla riga dell'enoxaparina (in coda, sotto o nel campo note) né sulle altre righe. Canale convenzionato, farmaco dal grossista e ticket regionale.`;
  } else {
    canale = 'DA_VERIFICARE';
    motivo = `Canale non determinabile: la sigla non si legge oppure la riga dell'enoxaparina non compare nella foto. Cerca la sigla in coda o sotto la riga del farmaco e a destra delle prescrizioni (colonna NOTA del promemoria DEM, stampato o in PDF, o caselle della nota AIFA della ricetta rossa), oppure sulla ricetta a video. Sigla "DPC" sulla riga dell'enoxaparina → DPC; nessuna sigla → convenzionata; sigla solo su alcune righe → ricetta mista, si eroga un solo canale (DGR 375/2024). La scritta "contiene farmaci in DPC nella regione di prescrizione" non conta (circ. FF.Lig 0107).`;
  }
  // Il formato vale anche per la ricetta mista: su SASN non c'e' DPC (tutto in
  // convenzionata), su rossa di altra regione la parte DPC non e' dispensabile.
  if (canale === 'DPC' || canale === 'MISTA' || sigla === 'mista') {
    const f = String(formato || '').toLowerCase().trim();
    if (f === 'sasn') {
      mista = false;
      canale = 'CONVENZIONATA';
      motivo = (giorno === null ? 'Data di redazione non leggibile: controllala. ' : '')
        + 'Ricetta SASN (personale navigante): i farmaci DPC si erogano in regime convenzionato, non in DPC (Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto E.11).';
    } else if (f === 'rossa' && String(regione || '').toLowerCase().trim() === 'altra') {
      const conSigleMiste = sigla === 'mista';
      mista = false;
      canale = 'DA_VERIFICARE';
      const fonte = ' (Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto E.11).';
      const prima = giorno !== null && giorno < DATA_NUOVE_REGOLE;
      motivo = (giorno === null ? 'Data di redazione non leggibile: controllala. ' : '') + (
        conSigleMiste && prima
          ? 'Ricetta rossa cartacea di un\'altra regione redatta fino al 15/11/2026: l\'enoxaparina è DPC con o senza sigla, quindi non è dispensabile in DPC, come le altre righe con la sigla DPC; solo la dematerializzata fuori regione lo è' + fonte
          : conSigleMiste
            ? 'Ricetta rossa cartacea di un\'altra regione con righe con la sigla "DPC" e righe senza: le righe con la sigla DPC non sono dispensabili in DPC (solo la dematerializzata fuori regione lo è); '
              + (giorno === null
                ? 'se la ricetta è redatta fino al 15/11/2026 non lo è nemmeno l\'enoxaparina (DPC con o senza sigla), dal 16/11 le righe senza sigla vanno valutate per il canale convenzionato'
                : 'le righe senza sigla vanno valutate per il canale convenzionato') + fonte
            : 'Ricetta rossa cartacea di un\'altra regione: non dispensabile in DPC, solo la dematerializzata fuori regione lo è' + fonte);
    }
  }
  return { canale, motivo, sostituzione, mista };
}

// Azione urgente da mettere in cima alle azioni del risultato (anche in stampa)
// quando la ricetta è mista; null negli altri casi. stato = statoRicetta: per una
// ricetta già spedita diventa una verifica di conformità.
function azioneUrgenteEnox(esito, stato) {
  if (!esito || !esito.mista) return null;
  return stato === 'gia-spedita'
    ? 'Ricetta mista DPC + convenzionata: verificare che non sia stata erogata sui due canali; doveva essere erogato un solo farmaco, il più urgente (DGR 375/2024, circ. FF.Lig 0047).'
    : 'Ricetta mista DPC + convenzionata: non erogare sui due canali. L\'assistito sceglie il farmaco più urgente e si eroga solo quello (DGR 375/2024, circ. FF.Lig 0047).';
}

// ── Export per browser + Node ────────────────────────────────────────────

const _exportsEparine = { canaleEnoxaparina, isEnoxaparina, parseDataRicetta, azioneUrgenteEnox };
Object.assign(globalThis, _exportsEparine);
if (typeof module !== 'undefined' && module.exports) module.exports = _exportsEparine;
