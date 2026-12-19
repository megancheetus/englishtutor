// Palavra de ativação do modo em grupo (ex.: "Marquinhos, what do you think?").
// O Whisper escreve nomes próprios de jeitos diferentes (Marquinho, Markinhos, Mark in us...),
// então a comparação é pela "forma sonora" da palavra, com tolerância a pequenas diferenças.

/** Reduz uma palavra ao som aproximado: marquinhos, markinhos e marquinho viram todos "markinu". */
export function soundKey(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // tira acentos
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/([^aeiou])e$/, '$1') // "e" mudo do inglês (nose, mike)
    .replace(/qu/g, 'k')
    .replace(/ck/g, 'k')
    .replace(/ch/g, 'x')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/nh|ny/g, 'n')
    .replace(/ph/g, 'f')
    .replace(/h/g, '')
    .replace(/y/g, 'i')
    .replace(/w/g, 'u')
    .replace(/z/g, 's')
    .replace(/o/g, 'u') // o/u e e/i se confundem na fala e na transcrição
    .replace(/e/g, 'i')
    .replace(/(.)\1+/g, '$1') // letras repetidas
    .replace(/s$/, ''); // Marquinho = Marquinhos
}

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

const MIN_SIMILARITY = 0.8;

/**
 * A fala chama o bot? Procura a palavra em qualquer lugar da frase, também quando o Whisper a separa ("Mark in us").
 * No começo ou no fim da frase, onde as pessoas chamam alguém, aceita mais variações: o Whisper costuma
 * encurtar o nome ("Markings", "Marking", "Marks"). No meio da frase a regra é rígida ("I'm marking the tests").
 */
export function mentionsWakeWord(text, wakeWord) {
  const target = soundKey(wakeWord);
  if (!target) return true;
  // Cada trecho entre pontuações ("The Marks. Ok, let me test it.") tem o seu começo e fim.
  for (const clause of text.split(/[.,!?;:…]+/)) {
    const words = clause.split(/[^\p{L}']+/u).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      for (let n = 1; n <= 3 && i + n <= words.length; n++) {
        const key = soundKey(words.slice(i, i + n).join(''));
        const atEdge = i === 0 || i + n === words.length;
        if (atEdge && key.length >= 4 && target.startsWith(key)) return true; // "Marks": começo do nome
        if (Math.abs(key.length - target.length) > 2) continue;
        if (!atEdge && key.at(-1) !== target.at(-1)) continue; // no meio, o final tem que soar igual (marking ≠ Marquinhos)
        if (1 - distance(key, target) / Math.max(key.length, target.length) >= MIN_SIMILARITY) return true;
      }
    }
  }
  return false;
}
