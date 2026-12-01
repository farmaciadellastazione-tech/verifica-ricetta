import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canaleEnoxaparina, isEnoxaparina, parseDataRicetta, azioneUrgenteEnox } from '../canale-eparine.js';

// Regole: circ. FF.Lig 0100 del 23/10/2026 (+ nota Regione Liguria
// Prot-2026-0524156) e FF.Lig 0105 del 13/11/2026.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('isEnoxaparina — riconosce i medicinali interessati', () => {
  it('principio attivo e marchi citati dalla circolare', () => {
    for (const f of ['Enoxaparina', 'ENOXAPARINA SODICA 4000 UI', 'Inhixa', 'CLEXANE', 'Clexane T', 'Ghemaxan', 'Rovinadil', 'Enoxaparina Rovi'])
      expect(isEnoxaparina(f)).toBe(true);
  });

  it('altre eparine e farmaci non c\'entrano', () => {
    for (const f of ['Fraxiparina', 'Fragmin', 'Fluxum', 'Arixtra', 'eparina sodica', 'Tachipirina', 'Seleparina', '', null])
      expect(isEnoxaparina(f)).toBe(false);
  });
});

describe('parseDataRicetta — formati accettati', () => {
  it('ISO del campo data del modulo', () => {
    expect(parseDataRicetta('2026-11-15')).toBe(20261115);
  });

  it('formato italiano letto dalla foto', () => {
    expect(parseDataRicetta('16/11/2026')).toBe(20261116);
    expect(parseDataRicetta('3-12-2026')).toBe(20261203);
    expect(parseDataRicetta('16.11.26')).toBe(20261116);
  });

  it('date assenti o non valide → null', () => {
    for (const d of ['', null, undefined, 'illeggibile', '32/11/2026', '16/13/2026'])
      expect(parseDataRicetta(d)).toBeNull();
  });
});

describe('canaleEnoxaparina — decisione del canale', () => {
  const base = { tipo: 'ssn', farmaci: ['Inhixa 4000 UI'] };

  it('nessuna enoxaparina → null (niente riquadro)', () => {
    expect(canaleEnoxaparina({ ...base, farmaci: ['Fraxiparina'], data: '20/11/2026', siglaDpc: 'presente' })).toBeNull();
  });

  it('ricetta bianca o non SSN → null (vendita privata, il canale non si pone)', () => {
    expect(canaleEnoxaparina({ ...base, tipo: 'bianca', data: '20/11/2026', siglaDpc: 'assente' })).toBeNull();
    expect(canaleEnoxaparina({ ...base, tipo: 'veterinaria', data: '20/11/2026' })).toBeNull();
  });

  it('redatta fino al 15/11/2026 → DPC anche senza sigla', () => {
    for (const siglaDpc of ['presente', 'assente', 'non_visibile', undefined]) {
      const r = canaleEnoxaparina({ ...base, data: '15/11/2026', siglaDpc });
      expect(r.canale).toBe('DPC');
      expect(r.motivo).toMatch(/15\/11\/2026/);
    }
    expect(canaleEnoxaparina({ ...base, data: '2026-10-30', siglaDpc: 'assente' }).canale).toBe('DPC');
  });

  it('dal 16/11/2026 con sigla DPC nel campo note → DPC', () => {
    expect(canaleEnoxaparina({ ...base, data: '16/11/2026', siglaDpc: 'presente' }).canale).toBe('DPC');
  });

  it('dal 16/11/2026 con campo note visibile e senza sigla → CONVENZIONATA', () => {
    const r = canaleEnoxaparina({ ...base, data: '16/11/2026', siglaDpc: 'assente' });
    expect(r.canale).toBe('CONVENZIONATA');
    expect(r.motivo).toMatch(/ticket/i);
  });

  it('dal 16/11/2026 con campo note non visibile → DA_VERIFICARE a video', () => {
    for (const siglaDpc of ['non_visibile', undefined, '', 'boh']) {
      const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc });
      expect(r.canale).toBe('DA_VERIFICARE');
      expect(r.motivo).toMatch(/a video/i);
    }
  });

  it('campo note non visibile: indica dove guardare (riquadro a destra, DEM stampata/PDF o ricetta rossa)', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'non_visibile' });
    expect(r.motivo).toMatch(/a destra/i);
    expect(r.motivo).toMatch(/PDF/);
    expect(r.motivo).toMatch(/rossa/i);
    expect(r.motivo).toMatch(/nota AIFA/i);
    expect(r.motivo).toMatch(/colonna NOTA/);
  });

  it('sigla non visibile: dice di cercarla anche accanto o sotto la riga del farmaco (circ. 0107)', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'non_visibile' });
    expect(r.motivo).toMatch(/sotto la riga del farmaco/i);
    expect(r.motivo).toMatch(/contiene farmaci in DPC/i);
  });

  it('data non leggibile: dice di cercare la sigla anche sotto la riga del farmaco, non solo nel campo note', () => {
    const r = canaleEnoxaparina({ ...base, data: '', siglaDpc: 'non_visibile' });
    expect(r.motivo).toMatch(/sotto la riga del farmaco/i);
  });

  it('ogni messaggio dice che conta solo la sigla della riga dell\'enoxaparina', () => {
    for (const [data, siglaDpc] of [['', 'presente'], ['20/11/2026', 'assente'], ['20/11/2026', 'non_visibile']]) {
      const r = canaleEnoxaparina({ ...base, data, siglaDpc });
      expect(r.motivo).toMatch(/riga dell'enoxaparina/i);
    }
  });

  it('sigla presente (dal 16/11): anche il messaggio DPC parla della riga dell\'enoxaparina', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'presente' });
    expect(r.canale).toBe('DPC');
    expect(r.motivo).toMatch(/riga dell'enoxaparina/i);
  });

  // Requisito cambiato il 1/12/2026 (DGR Liguria 375/2024, circ. FF.Lig 0047): le
  // righe con sigle diverse non sono un dubbio di lettura ma una ricetta mista.
  it('non verificabile: il messaggio copre la riga assente dalla foto e non manda a decidere riga per riga', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'non_visibile' });
    expect(r.motivo).toMatch(/non compare nella foto/i);
    expect(r.motivo).not.toMatch(/riga per riga/i);
  });

  // DGR Liguria 375/2024 (circ. FF.Lig 0047 del 30/04/2024): ricetta mista DPC +
  // convenzionata non erogabile nel doppio canale: l'assistito sceglie il
  // farmaco piu' urgente e si eroga solo quello.
  it('ricetta mista (righe con e senza DPC) → MISTA: scegliere un solo canale', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'mista' });
    expect(r.canale).toBe('MISTA');
    expect(r.motivo).toMatch(/un solo canale/i);
    expect(r.motivo).toMatch(/non si possono erogare/i);
    expect(r.motivo).toMatch(/più urgente/i);
    expect(r.motivo).toMatch(/DGR 375/);
  });

  it('valore di Gemini con maiuscole o spazi: viene normalizzato', () => {
    expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: ' Presente ' }).canale).toBe('DPC');
    expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'ASSENTE' }).canale).toBe('CONVENZIONATA');
    expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'Mista' }).canale).toBe('MISTA');
  });

  it('data non leggibile: il messaggio ricorda che DPC e convenzionata non si mescolano', () => {
    const r = canaleEnoxaparina({ ...base, data: '', siglaDpc: 'mista' });
    expect(r.canale).toBe('DA_VERIFICARE');
    expect(r.motivo).toMatch(/un solo canale/i);
  });

  it('sigla assente: il messaggio parla della sigla sulla ricetta, non solo del campo note', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'assente' });
    expect(r.motivo).toMatch(/sulla ricetta/i);
  });

  it('data non leggibile → DA_VERIFICARE, si chiede di controllare la data', () => {
    const r = canaleEnoxaparina({ ...base, data: '', siglaDpc: 'presente' });
    expect(r.canale).toBe('DA_VERIFICARE');
    expect(r.motivo).toMatch(/data/i);
  });

  it('marchio prescritto → non sostituibile (biosimilare)', () => {
    const r = canaleEnoxaparina({ ...base, farmaci: ['Clexane 6000 UI'], data: '20/11/2026', siglaDpc: 'presente' });
    expect(r.sostituzione).toMatch(/non sostituibile/i);
  });

  it('solo principio attivo → il farmacista può scegliere il medicinale', () => {
    const r = canaleEnoxaparina({ ...base, farmaci: ['Enoxaparina 4000 UI'], data: '20/11/2026', siglaDpc: 'presente' });
    expect(r.sostituzione).toMatch(/può fornire/i);
  });

  // code review build 149: fino al 15/11/2026 l'enoxaparina e' DPC con o senza
  // sigla, quindi "mista" letta dalle sigle non prova la ricetta mista: da
  // verificare (e' mista solo se gli altri farmaci sono in convenzionata).
  it('sigle miste su ricetta redatta fino al 15/11/2026 → DA_VERIFICARE, mista solo se altri farmaci in convenzionata', () => {
    const r = canaleEnoxaparina({ ...base, data: '10/11/2026', siglaDpc: 'mista' });
    expect(r.canale).toBe('DA_VERIFICARE');
    expect(r.motivo).toMatch(/convenzionata/i);
    expect(r.motivo).toMatch(/DGR 375/);
    expect(azioneUrgenteEnox(r)).toBeNull();
  });

  // code review build 150: con la data illeggibile la ricetta potrebbe essere di
  // prima del 16/11 (sigle non decisive): niente azione urgente, messaggio condizionale.
  it('sigle miste con data illeggibile: da verificare, niente azione urgente, dipende dalla data', () => {
    const r = canaleEnoxaparina({ ...base, data: '', siglaDpc: 'mista' });
    expect(r.canale).toBe('DA_VERIFICARE');
    expect(r.mista).toBe(false);
    expect(azioneUrgenteEnox(r)).toBeNull();
    expect(r.motivo).toMatch(/dal 16\/11\/2026[^.]*mista/i);
  });

  it('risposte negate o dubbie di Gemini ("non mista", "non_visibile (mista?)") non diventano MISTA; "miste" sì', () => {
    for (const v of ['non mista', 'non è mista', 'non_visibile (mista?)'])
      expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: v }).canale).not.toBe('MISTA');
    expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'miste' }).canale).toBe('MISTA');
  });

  it('DPC con sigla: il messaggio ricorda di controllare che gli altri farmaci non siano in convenzionata', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'presente' });
    expect(r.motivo).toMatch(/convenzionata[^.]*un solo canale/i);
  });

  it('"misto" (variante del modello di riserva) → MISTA', () => {
    expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'misto' }).canale).toBe('MISTA');
  });

  it('varianti "ricetta mista" e "mista" tra virgolette → MISTA; "mistero" no', () => {
    expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'ricetta mista' }).canale).toBe('MISTA');
    expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: '"mista"' }).canale).toBe('MISTA');
    expect(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'mistero' }).canale).toBe('DA_VERIFICARE');
  });

  it('azioneUrgenteEnox in modalità "già spedita": verifica di conformità, non istruzione al paziente', () => {
    const mista = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'mista' });
    const a = azioneUrgenteEnox(mista, 'gia-spedita');
    expect(a).toMatch(/verificare/i);
    expect(a).not.toMatch(/l'assistito sceglie/i);
  });

  it('azioneUrgenteEnox: azione urgente solo per la ricetta mista', () => {
    const mista = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'mista' });
    expect(azioneUrgenteEnox(mista)).toMatch(/più urgente/i);
    expect(azioneUrgenteEnox(mista)).toMatch(/DGR 375/);
    expect(azioneUrgenteEnox(canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'presente' }))).toBeNull();
    expect(azioneUrgenteEnox(null)).toBeNull();
  });

  it('enoxaparina tra più farmaci: basta che ci sia', () => {
    const r = canaleEnoxaparina({ ...base, farmaci: ['Tachipirina', 'Ghemaxan'], data: '20/11/2026', siglaDpc: 'assente' });
    expect(r.canale).toBe('CONVENZIONATA');
  });
});

describe('caricamento nell\'app', () => {
  it('index.html include canale-eparine.js e sw.js lo mette in cache', () => {
    expect(readFileSync(resolve(ROOT, 'index.html'), 'utf8')).toMatch(/<script src="canale-eparine\.js"><\/script>/);
    expect(readFileSync(resolve(ROOT, 'sw.js'), 'utf8')).toMatch(/'\.\/canale-eparine\.js'/);
  });

  it('il prompt dice a Gemini che il campo note è il riquadro a destra, su DEM (stampa/PDF) e rossa', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/a destra/i);
    expect(riga).toMatch(/PDF/);
    expect(riga).toMatch(/rossa/i);
  });

  it('il prompt indica le caselle della nota AIFA (NOTA CUF) e che "DPC" lì non è una nota AIFA errata', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const riga = html.split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/NOTA CUF/);
    expect(riga).toMatch(/non e' una nota AIFA/i);
    // anche le regole operative sulle note AIFA devono escludere la sigla DPC
    const regole = html.slice(html.indexOf('REGOLE OPERATIVE PER CONTROLLO NOTE AIFA'), html.indexOf('FARMACI CHE RICHIEDONO SPECIALISTA'));
    expect(regole).toMatch(/"DPC"/);
  });

  // circ. FF.Lig 0107 del 18/11/2026: la sigla DPC puo' stare in coda alla riga
  // del farmaco, a capo sotto la riga (caso reale sfuggito il 1/12/2026) o nella
  // colonna NOTA; la scritta stampata "contiene farmaci in DPC..." non conta.
  it('il prompt cerca la sigla DPC anche in coda o sotto la riga del farmaco (circ. 0107)', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/0107/);
    expect(riga).toMatch(/in coda alla riga del farmaco/i);
    expect(riga).toMatch(/a capo/i);
    expect(riga).toMatch(/INHIXA\*6SIR 4000UI 0\.4ML/);
  });

  // Riprogettazione 02/12/2026 (approvata dal titolare): Gemini riporta la sigla DPC
  // riga per riga nel campo "righe"; presente/assente/mista/non_visibile li calcola
  // siglaDpcDaRighe (tests/controlli-ricetta.test.js). Questi test sostituiscono
  // quelli sulle frasi di decisione che prima stavano nel prompt.
  it('lo schema JSON chiede le righe di prescrizione (farmaco, confezioni, dpc, non sostituibile)', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/"righe": \[/);
    for (const campo of ['"farmaco"', '"confezioni"', '"dpc": "si" \| "no" \| "illeggibile"', '"non_sostituibile": "si" \| "no" \| "illeggibile"', '"motivazione_ns"'])
      expect(html).toMatch(new RegExp(campo));
  });

  it('lo schema JSON chiede formato, regione ed esenzione della ricetta e non ha piu\' "nota_dpc"', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/"ricetta": \{/);
    expect(html).toMatch(/"formato": "rossa" \| "dematerializzata" \| "sasn" \| "ricalco" \| "bianca"/);
    expect(html).toMatch(/"regione": "liguria" \| "altra" \| "non_leggibile"/);
    expect(html).toMatch(/"esenzione"/);
    expect(html).not.toMatch(/"nota_dpc"/);
  });

  it('il prompt dell\'enoxaparina non contiene piu\' regole di decisione: riporta la sigla nelle righe', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/campo "righe"/);
    expect(riga).not.toMatch(/-> "presente"/);
    expect(riga).not.toMatch(/-> "mista"/);
  });

  it('l\'app ricava la sigla DPC dalle righe e carica controlli-ricetta.js (anche in cache)', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/siglaDpc: siglaDpcDaRighe\(r\.righe[,)]/);
    const iEnox = html.indexOf('<script src="canale-eparine.js"></script>');
    const iCtrl = html.indexOf('<script src="controlli-ricetta.js"></script>');
    expect(iCtrl).toBeGreaterThan(iEnox);
    expect(readFileSync(resolve(ROOT, 'sw.js'), 'utf8')).toMatch(/'\.\/controlli-ricetta\.js'/);
  });

  it('l\'app aggiunge i controlli del sistema alla checklist (anche in stampa)', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/controlliRicetta\(r, \{ tipo: tipoSelezionato \}\)/);
  });

  it('con controlli del sistema non "ok" il verdetto VALIDA diventa ATTENZIONE (intestazione coerente)', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/r\.verdetto === 'VALIDA' && ctrlSistema\.length/);
    // il calcolo avviene prima dell'intestazione (cls/label)
    const i = html.indexOf('function mostraRisultati(r) {');
    expect(html.indexOf('ctrlSistema', i)).toBeLessThan(html.indexOf('const cls =', i));
  });

  it('il prompt: confezioni per ricetta, DPC su rossa di altra regione e SASN li controlla il sistema', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/numero di confezioni[^\n]*lo controlla il sistema/i);
    const fuori = html.split('\n').find(l => l.startsWith('- FUORI REGIONE'));
    expect(fuori).toMatch(/rossa[^\n]*altra regione[^\n]*non[^\n]*DPC/i);
    const sasn = html.split('\n').find(l => l.startsWith('- RICETTA SASN'));
    expect(sasn).toMatch(/DPC[^\n]*convenzionat/i);
  });

  it('il riquadro dell\'enoxaparina ha ancora lo stile MISTA', () => {
    expect(readFileSync(resolve(ROOT, 'index.html'), 'utf8')).toMatch(/MISTA:\s*\{/);
  });

  // code review build 150: con l'enoxaparina il controllo di Gemini contraddiceva
  // il riquadro (fino al 15/11) o lo duplicava: con l'enoxaparina lo fa l'app.
  // (Il caso "scheda bianca su foto SSN" lo copre gia' il controllo di discordanza tipo.)
  it('il prompt: con l\'enoxaparina il controllo ricetta mista lo fa il sistema, Gemini no', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/NON aggiungere[^.]*ricetta mista/i);
    expect(riga).not.toMatch(/aggiungilo comunque/i);
  });

  it('l\'app mette l\'azione urgente della ricetta mista e il riquadro resta in stampa se la ricetta e\' mista', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/azioneUrgenteEnox\(canaleEnox, statoRicetta\)/);
    expect(html).toMatch(/canaleEnox\.mista \? '' : 'print-hide'/);
  });

  it('lo stile MISTA non usa i colori del banner FOFI', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => /^\s*MISTA:\s*\{/.test(l));
    expect(riga).toBeTruthy();
    expect(riga).not.toMatch(/#FDECEA|#FFF0F0|#F7C1C1|#F1A9A0/i);
  });

  it('le regole SSN sulle note AIFA ammettono la sigla DPC anche in coda o sotto la riga', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const regole = html.slice(html.indexOf('REGOLE OPERATIVE PER CONTROLLO NOTE AIFA'), html.indexOf('FARMACI CHE RICHIEDONO SPECIALISTA'));
    expect(regole).toMatch(/"DPC"[^\n]*sotto la riga/);
  });

  it('il prompt ignora la scritta "contiene farmaci in DPC nella regione di prescrizione"', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/contiene farmaci in DPC nella regione di prescrizione/i);
    expect(riga).toMatch(/NON e' la sigla/i);
  });

  it('il prompt descrive il promemoria DEM (colonna NOTA dopo QTA, "---" = vuota) e le caselle barrate con # sulla rossa', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/QTA/);
    expect(riga).toMatch(/"---"/);
    expect(riga).toMatch(/# # #/);
  });
});

// code review build 152: il riquadro non deve dire "DPC" quando il formato lo esclude
// (Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto E.11).
describe('canaleEnoxaparina — formato della ricetta', () => {
  const base = { tipo: 'ssn', farmaci: ['Inhixa 4000 UI'], data: '20/11/2026', siglaDpc: 'presente' };

  it('sigla DPC su ricetta SASN → CONVENZIONATA', () => {
    const r = canaleEnoxaparina({ ...base, formato: 'sasn' });
    expect(r.canale).toBe('CONVENZIONATA');
    expect(r.motivo).toMatch(/SASN/);
  });

  it('sigla DPC su rossa di altra regione → DA_VERIFICARE: non dispensabile in DPC', () => {
    const r = canaleEnoxaparina({ ...base, formato: 'rossa', regione: 'altra' });
    expect(r.canale).toBe('DA_VERIFICARE');
    expect(r.motivo).toMatch(/altra regione/i);
    expect(r.motivo).toMatch(/E\.11/);
  });

  it('anche le ricette fino al 15/11 (DPC per data) seguono il formato', () => {
    expect(canaleEnoxaparina({ ...base, data: '10/11/2026', formato: 'sasn' }).canale).toBe('CONVENZIONATA');
  });

  it('dematerializzata di altra regione o rossa ligure → DPC invariato', () => {
    expect(canaleEnoxaparina({ ...base, formato: 'dematerializzata', regione: 'altra' }).canale).toBe('DPC');
    expect(canaleEnoxaparina({ ...base, formato: 'rossa', regione: 'liguria' }).canale).toBe('DPC');
  });
});

describe('collegamento nell\'app (code review build 152)', () => {
  const html = () => readFileSync(resolve(ROOT, 'index.html'), 'utf8');

  // Aggiornato con la build 154: la regola "senza foto niente righe dal modulo" e'
  // ora in righeDaUsare (testata in controlli-ricetta.test.js); qui si verifica
  // che il risultato passi sempre da li'.
  it('senza foto le righe non vengono dal modulo: il risultato passa sempre da righeDaUsare', () => {
    expect(html()).toMatch(/result = \{ \.\.\.result, \.\.\.datiRighe \};/);
  });

  it('la completezza delle righe e formato/regione arrivano alle funzioni del sistema', () => {
    expect(html()).toMatch(/siglaDpcDaRighe\(r\.righe, \{ complete: r\.ricetta\?\.righe_complete === true \}\)/);
    expect(html()).toMatch(/formato: r\.ricetta\?\.formato,\s*regione: r\.ricetta\?\.regione/);
  });

  it('lo schema chiede se tutte le righe sono nella foto e chiarisce confezioni vs unita\' per confezione', () => {
    expect(html()).toMatch(/"righe_complete": true \| false/);
    expect(html()).toMatch(/NON sono confezioni le unita'/);
  });

  it('ultimoRisultato contiene anche i controlli del sistema (per "Correggi e riverifica")', () => {
    expect(html()).toMatch(/ultimoRisultato = \{ \.\.\.r, controlli: \[\.\.\.\(r\.controlli \|\| \[\]\), \.\.\.ctrlSistema\] \}/);
  });
});

// code review build 153: il formato vale anche per la ricetta mista.
describe('canaleEnoxaparina — formato e ricetta mista', () => {
  const base = { tipo: 'ssn', farmaci: ['Inhixa 4000 UI'], data: '20/11/2026', siglaDpc: 'mista' };

  it('SASN con sigle miste → CONVENZIONATA (su SASN non c\'e\' DPC), niente flag mista', () => {
    const r = canaleEnoxaparina({ ...base, formato: 'sasn' });
    expect(r.canale).toBe('CONVENZIONATA');
    expect(r.mista).toBe(false);
  });

  it('SASN redatta fino al 15/11 con sigle miste → CONVENZIONATA', () => {
    expect(canaleEnoxaparina({ ...base, data: '10/11/2026', formato: 'sasn' }).canale).toBe('CONVENZIONATA');
  });

  it('rossa di altra regione con sigle miste → DA_VERIFICARE (DPC non dispensabile), niente flag mista', () => {
    const r = canaleEnoxaparina({ ...base, formato: 'rossa', regione: 'altra' });
    expect(r.canale).toBe('DA_VERIFICARE');
    expect(r.motivo).toMatch(/E\.11/);
    expect(r.mista).toBe(false);
  });
});

describe('collegamento nell\'app — righe dalla sola foto (code review build 153)', () => {
  it('index.html usa righeDaUsare e conserva le righe della foto per "Correggi e riverifica"', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/righeDaUsare\(\{ risultato: result, conFoto: images\.length > 0, precedenti: righeDaFoto \}\)/);
    expect(html).toMatch(/righeDaFoto = null;/); // azzerate con "Nuova verifica"
  });
});

// code review build 154.
describe('canaleEnoxaparina — messaggi con formato e sigle miste', () => {
  const base = { tipo: 'ssn', farmaci: ['Inhixa 4000 UI'], data: '20/11/2026', siglaDpc: 'mista' };

  it('rossa di altra regione con sigle miste: il messaggio parla delle righe con sigla DPC, non dell\'enoxaparina', () => {
    const r = canaleEnoxaparina({ ...base, formato: 'rossa', regione: 'altra' });
    expect(r.motivo).toMatch(/righe con (la )?sigla "?DPC"?/i);
    expect(r.motivo).not.toMatch(/^Ricetta rossa cartacea di un'altra regione: non dispensabile in DPC/);
  });

  it('SASN con data illeggibile: resta il promemoria di controllare la data', () => {
    expect(canaleEnoxaparina({ ...base, data: '', formato: 'sasn' }).motivo).toMatch(/data/i);
  });
});

describe('collegamento nell\'app — righe precedenti solo per "Correggi e riverifica" (code review build 154)', () => {
  it('correggiERiverifica segna la correzione; analizza azzera le righe precedenti fuori dalla correzione', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const iCorr = html.indexOf('function correggiERiverifica() {');
    expect(html.indexOf('correzioneInCorso = true;', iCorr)).toBeGreaterThan(iCorr);
    const iAn = html.indexOf('async function analizza() {');
    const iAzzera = html.indexOf('if (!correzioneInCorso) righeDaFoto = null;', iAn);
    expect(iAzzera).toBeGreaterThan(iAn);
    expect(iAzzera).toBeLessThan(html.indexOf('righeDaUsare(', iAn));
  });
});

// code review build 155.
describe('canaleEnoxaparina — rossa di altra regione: data', () => {
  const base = { tipo: 'ssn', farmaci: ['Inhixa 4000 UI'], siglaDpc: 'mista', formato: 'rossa', regione: 'altra' };

  it('fino al 15/11 con sigle miste: l\'enoxaparina e\' DPC con o senza sigla, quindi non dispensabile', () => {
    const r = canaleEnoxaparina({ ...base, data: '10/11/2026' });
    expect(r.canale).toBe('DA_VERIFICARE');
    expect(r.motivo).toMatch(/15\/11\/2026/);
    expect(r.motivo).not.toMatch(/vanno valutate per il canale convenzionato/);
  });

  it('data illeggibile: resta l\'invito a controllare la data', () => {
    expect(canaleEnoxaparina({ ...base, data: '' }).motivo).toMatch(/Data di redazione non leggibile/);
    expect(canaleEnoxaparina({ ...base, siglaDpc: 'presente', data: '' }).motivo).toMatch(/Data di redazione non leggibile/);
  });
});

describe('collegamento nell\'app — correzione e analisi fallita (code review build 155)', () => {
  it('correzioneInCorso si azzera solo dopo un\'analisi riuscita (dopo righeDaUsare)', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const iAn = html.indexOf('async function analizza() {');
    const iRighe = html.indexOf('righeDaUsare(', iAn);
    const iReset = html.indexOf('correzioneInCorso = false;', iAn);
    expect(iReset).toBeGreaterThan(iRighe);
  });
});

describe('schema e analisi fallita (code review build 156)', () => {
  const html = () => readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  it('lo schema chiede l\'esenzione come elenco di codici, uno per elemento', () => {
    expect(html()).toMatch(/"esenzione": \["048", "E01"\]/);
  });

  it('se l\'analisi fallisce la correzione si chiude: il nuovo tentativo non riusa righe di un\'altra ricetta', () => {
    const h = html();
    const iCatch = h.indexOf('  } catch(err) {', h.indexOf('async function analizza() {'));
    expect(h.slice(iCatch, iCatch + 200)).toMatch(/correzioneInCorso = false;/);
  });
});

describe('collegamento nell\'app — controlli su farmaci specifici', () => {
  it('index.html chiama controlliFarmaci con stato, data e data odierna; le sole informazioni non abbassano il verdetto', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/controlliFarmaci\(r, \{ tipo: tipoSelezionato, stato: statoRicetta, data: [^}]*oggi: new Date\(\) \}\)/);
    expect(html).toMatch(/farmaciSistema\.filter\(c => c\.stato !== 'info'\)/);
  });
});

describe('collegamento nell\'app — Paxlovid (code review build 159)', () => {
  const html = () => readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  it('controlliFarmaci riceve anche il farmaco del modulo e quelli letti', () => {
    expect(html()).toMatch(/farmaciModulo: \[document\.getElementById\('f-farmaco'\)\.value, \.\.\.\(Array\.isArray\(r\.farmaci\) \? r\.farmaci : \[\]\)\]/);
  });

  it('un errore bloccante porta il verdetto a NON_VALIDA e limita il punteggio', () => {
    expect(html()).toMatch(/ctrlSistema\.some\(c => c\.bloccante\)/);
    expect(html()).toMatch(/verdetto: 'NON_VALIDA'/);
  });
});
