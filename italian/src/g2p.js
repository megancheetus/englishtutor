// Converte texto em italiano para fonemas (IPA no estilo do espeak).
// O italiano se escreve quase como se fala, então regras simples cobrem a maioria das palavras.
// Limites: a sílaba tônica é a penúltima, a não ser que tenha acento escrito ("città") ou esteja numa
// lista/regra de exceções (telefono, bellissimo, prendere...). Palavras fora disso podem sair com a
// tônica errada. "e"/"o" fechados e abertos não são diferenciados (só "è"/"ò" viram ɛ/ɔ).
// Usado pela voz (Kokoro) e pela avaliação de pronúncia.

const VOWEL = /[aeiouàèéìíîòóùú]/;
const FRONT = /[eièéìíî]/;
const ACCENTED = { à: 'a', è: 'ɛ', é: 'e', ì: 'i', í: 'i', î: 'i', ò: 'ɔ', ó: 'o', ù: 'u', ú: 'u' };
const VOICED = /[bdgvlmnr]/;
const LIQUID = new Set(['r', 'l']);
const OBSTRUENT = new Set(['p', 'b', 't', 'd', 'k', 'ɡ', 'f', 'v']);

// Palavras curtas que não levam acento na frase (artigos, preposições, pronomes átonos...).
const UNSTRESSED = new Set(
  'il lo la i gli le l un uno una di a da in con su per tra fra e ed o od ma se che non mi ti si ci vi ne del dello della dei degli delle al allo alla ai agli alle dal dallo dalla dai dagli dalle nel nello nella nei negli nelle sul sullo sulla sui sugli sulle col coi'.split(' '),
);

// Palavras comuns acentuadas na antepenúltima sílaba (a regra geral é a penúltima).
const ANTEPENULT = new Set(
  [
    'libero telefono musica camera macchina pagina tavola numero piccolo piccola piccoli piccole medico medici subito semplice semplici facile facili difficile difficili utile utili simpatico simpatica simpatici sabato domenica abito ultimo ultima unico unica giovane giovani isola epoca tavolo popolo anima stomaco esempio articolo capitolo vengono dicono fanno sindaco mobile nobile fragile docile agile ottimo ottima pessimo pessima massimo minimo prossimo prossima pratica pratico logica politica fisica grafica tecnica storico classico comico tipico tipica ' +
    // verbos na 3ª pessoa do plural (eles falam, trabalham...)
    'parlano lavorano abitano cantano mangiano studiano giocano chiamano aspettano guardano ascoltano pensano tornano entrano restano amano cercano comprano pagano portano usano arrivano',
  ].join(' ').split(' '),
);
// Infinitivos em -ere acentuados na penúltima (os outros, como prendere e scrivere, são na antepenúltima).
const ERE_PENULT = new Set('avere vedere sapere potere dovere volere tenere cadere piacere parere rimanere sedere godere valere tacere giacere dolere'.split(' '));

/** Quantas sílabas antes do fim fica a tônica: 2 = penúltima, 3 = antepenúltima. */
function stressFromEnd(word) {
  if (ANTEPENULT.has(word)) return 3;
  if (/(issim[oaie]|[aio]bil[ei]|evol[ei])$/.test(word)) return 3; // bellissimo, possibile, piacevole
  if (/[^i]ere$/.test(word) && !ERE_PENULT.has(word)) return 3; // prendere, scrivere (bicchiere não)
  if (/[^u]ono$/.test(word)) return 3; // vivono, scrivono (buono e suono não)
  return 2;
}

const isVowel = (ch) => Boolean(ch) && VOWEL.test(ch);
const isFront = (ch) => Boolean(ch) && FRONT.test(ch);

/** Uma palavra -> lista de fonemas { p, vowel, accented }. */
function wordToPhones(word) {
  const s = word;
  const out = [];
  const add = (p, extra = {}) => out.push({ p, vowel: false, ...extra });
  const prevIsVowel = () => out.length > 0 && out.at(-1).vowel;
  let i = 0;

  // Depois de "ci", "gi" e "sci", o "i" antes de outra vogal não é pronunciado (ciao, giorno, lascia).
  const skipSilentI = () => {
    if (s[i] === 'i' && isVowel(s[i + 1])) i++;
  };

  while (i < s.length) {
    const c = s[i];
    const n = s[i + 1];
    const n2 = s[i + 2];

    if (isVowel(c)) {
      const accented = c in ACCENTED;
      const base = ACCENTED[c] ?? c;
      // "i"/"u" antes de outra vogal viram semivogal (piano, buono), menos em mio, tuo, due, via...
      const shortWordEnd = i + 2 === s.length && !out.some((x) => x.vowel);
      if (!accented && (c === 'i' || c === 'u') && isVowel(n) && !shortWordEnd) {
        add(c === 'i' ? 'j' : 'w');
      } else {
        out.push({ p: base, vowel: true, accented });
      }
      i++;
      continue;
    }

    switch (c) {
      case 'h':
        i++;
        break;
      case 'c':
        if (n === 'c' && isFront(n2)) {
          add('t'), add('tʃ'), (i += 2), skipSilentI();
        } else if (n === 'c' && s[i + 2] === 'h') {
          add('k'), add('k'), (i += 3);
        } else if (n === 'c') {
          add('k'), add('k'), (i += 2);
        } else if (n === 'h') {
          add('k'), (i += 2);
        } else if (isFront(n)) {
          add('tʃ'), (i += 1), skipSilentI();
        } else {
          add('k'), i++;
        }
        break;
      case 'g':
        if (n === 'g' && isFront(n2)) {
          add('d'), add('dʒ'), (i += 2), skipSilentI();
        } else if (n === 'g' && n2 === 'h') {
          add('ɡ'), add('ɡ'), (i += 3);
        } else if (n === 'g') {
          add('ɡ'), add('ɡ'), (i += 2);
        } else if (n === 'h') {
          add('ɡ'), (i += 2);
        } else if (n === 'l' && n2 === 'i') {
          if (prevIsVowel()) add('ʎ');
          add('ʎ');
          i += 3;
          if (!isVowel(s[i])) out.push({ p: 'i', vowel: true, accented: false }); // gli, figli
        } else if (n === 'n') {
          if (prevIsVowel()) add('ɲ');
          add('ɲ');
          i += 2;
        } else if (isFront(n)) {
          add('dʒ'), (i += 1), skipSilentI();
        } else if (n === 'u' && isVowel(n2)) {
          add('ɡ'), add('w'), (i += 2);
        } else {
          add('ɡ'), i++;
        }
        break;
      case 's':
        if (n === 'c' && isFront(n2)) {
          if (prevIsVowel()) add('ʃ');
          add('ʃ');
          i += 2;
          skipSilentI();
        } else if (n === 'c' && n2 === 'h') {
          add('s'), add('k'), (i += 3);
        } else if (n === 's') {
          add('s'), add('s'), (i += 2);
        } else {
          const voiced = (prevIsVowel() && isVowel(n)) || (Boolean(n) && VOICED.test(n));
          add(voiced ? 'z' : 's');
          i++;
        }
        break;
      case 'z':
        if (n === 'z') add('t'), add('ts'), (i += 2);
        else add(i === 0 ? 'dz' : 'ts'), i++;
        break;
      case 'q':
        add('k');
        i += n === 'u' ? 2 : 1;
        if (n === 'u') add('w');
        break;
      case 'n':
        // "n" antes de som de k/g (anche, lungo) é pronunciado no fundo da boca.
        add((n === 'c' && !isFront(n2)) || (n === 'g' && !isFront(n2) && n2 !== 'n') || n === 'q' || n === 'k' ? 'ŋ' : 'n');
        if (n === 'n') add('n'), i++;
        i++;
        break;
      case 'x':
        add('k'), add('s'), i++;
        break;
      case 'y':
        out.push({ p: 'i', vowel: true, accented: false });
        i++;
        break;
      default:
        if (/[bdfjklmprtvw]/.test(c)) {
          add(c);
          if (n === c) add(c), i++; // consoante dobrada (palla, mamma)
        }
        i++;
    }
  }
  return out;
}

/** Marca a sílaba tônica (ˈ antes da vogal) e o alongamento da vogal tônica em sílaba aberta (casa -> kˈaːza). */
function stressWord(word, phones) {
  const nuclei = phones.map((x, i) => (x.vowel ? i : -1)).filter((i) => i >= 0);
  if (!nuclei.length) return phones.map((x) => x.p);

  const accented = nuclei.filter((i) => phones[i].accented);
  let stressed;
  if (accented.length) stressed = accented.at(-1);
  else if (nuclei.length >= 3) stressed = nuclei.at(-stressFromEnd(word));
  else if (nuclei.length === 2) stressed = nuclei[0];
  else if (!UNSTRESSED.has(word)) stressed = nuclei[0];

  let long = false;
  if (stressed !== undefined && stressed !== nuclei.at(-1)) {
    const a = phones[stressed + 1];
    const b = phones[stressed + 2];
    const c = phones[stressed + 3];
    long =
      (a && !a.vowel && b?.vowel) || // uma consoante e depois vogal
      (a && OBSTRUENT.has(a.p) && b && LIQUID.has(b.p) && c?.vowel); // libro, quadro
  }

  return phones.map((x, i) => (i === stressed ? `ˈ${x.p}${long ? 'ː' : ''}` : x.p));
}

const TOKEN = /[a-zàèéìíîòóùú]+(?:['’][a-zàèéìíîòóùú]+)*['’]?|[.,!?;:…—]+/g;

/**
 * Texto -> lista de palavras, cada uma com { word, phones } (phones sem marcas de acento)
 * e a frase completa em IPA, com acento e pontuação.
 */
export function italianToIpa(text) {
  const words = [];
  let ipa = '';
  for (const token of text.toLowerCase().match(TOKEN) ?? []) {
    if (/^[.,!?;:…—]+$/.test(token)) {
      ipa = ipa.trimEnd() + token + ' ';
      continue;
    }
    const word = token.replace(/['’]/g, ''); // l'amico -> lamico, c'è -> cè
    const phones = wordToPhones(word);
    if (!phones.length) continue;
    words.push({ word: token, phones: phones.map((x) => x.p) });
    ipa += stressWord(word, phones).join('') + ' ';
  }
  return { words, ipa: ipa.trim() };
}

// O Kokoro usa um símbolo só para os sons de "tch", "dj", "ts" e "dz".
const KOKORO = [
  ['tʃ', 'ʧ'],
  ['dʒ', 'ʤ'],
  ['ts', 'ʦ'],
  ['dz', 'ʣ'],
];

/** Texto em italiano -> fonemas no formato que a voz (Kokoro) entende. */
export function italianToKokoro(text) {
  let { ipa } = italianToIpa(text);
  for (const [from, to] of KOKORO) ipa = ipa.replaceAll(from, to);
  return ipa;
}
