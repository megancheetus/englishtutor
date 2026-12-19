// Avaliação de pronúncia: compara os sons que você falou com a pronúncia esperada de cada palavra.
//  - O que você falou: modelo wav2vec2 que reconhece fonemas (sons), não palavras.
//  - O esperado: pronúncia americana de cada palavra, gerada pelo espeak (phonemizer).
import fs from 'node:fs';
import path from 'node:path';
import { AutoModelForCTC, AutoProcessor } from '@huggingface/transformers';
import { phonemize } from 'phonemizer';
import { config } from './config.js';

const REPO = 'onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX';
const VOCAB_FILE = path.resolve('.cache', 'phoneme-vocab.json');

let model;
let processor;
let idToToken;
let units; // símbolos do vocabulário, do maior para o menor (para separar a pronúncia esperada)

// Variações que não são erro (o espeak e o modelo escrevem o mesmo som de jeitos diferentes).
const NORMALIZE = {
  ɐ: ['ə'], ᵻ: ['ɪ'], ɾ: ['t'], ɫ: ['l'], r: ['ɹ'], ʔ: [],
  i: ['iː'], u: ['uː'], ɑ: ['ɑː'], ɔ: ['ɔː'], ɜː: ['ɜ'], əʊ: ['oʊ'],
  ɚ: ['ə', 'ɹ'], əl: ['ə', 'l'], ɑːɹ: ['ɑː', 'ɹ'], ɔːɹ: ['ɔː', 'ɹ'], oːɹ: ['ɔː', 'ɹ'],
  ɛɹ: ['ɛ', 'ɹ'], ɪɹ: ['ɪ', 'ɹ'], ʊɹ: ['ʊ', 'ɹ'], aɪɚ: ['aɪ', 'ə', 'ɹ'], aɪə: ['aɪ', 'ə'],
  iə: ['iː', 'ə'], ts: ['t', 's'], 'n̩': ['n'], 'l̩': ['l'],
};
const normalize = (tokens) => tokens.flatMap((t) => NORMALIZE[t] ?? [t]);

// Palavras curtas que na fala normal são "reduzidas" (ex.: "a" vira "ə", "to" vira "tə"). Não avaliamos.
const FUNCTION_WORDS = new Set(
  // Palavras com "h" (have, he, his...) ficam de fora desta lista: trocar o "h" por "r" é um erro comum de brasileiros.
  'a an the to of and or but for from at as is am are was were be been i you your them us that than can could would'.split(' '),
);

async function loadVocab() {
  if (!fs.existsSync(VOCAB_FILE)) {
    const res = await fetch(`https://huggingface.co/${REPO}/resolve/main/vocab.json`);
    if (!res.ok) throw new Error(`não consegui baixar o vocabulário de fonemas (${res.status})`);
    fs.mkdirSync(path.dirname(VOCAB_FILE), { recursive: true });
    fs.writeFileSync(VOCAB_FILE, await res.text());
  }
  return JSON.parse(fs.readFileSync(VOCAB_FILE, 'utf8'));
}

export const isPronunciationLoaded = () => Boolean(model);

export async function loadPronunciation() {
  if (model) return;
  console.log('[Pronúncia] Carregando o modelo de fonemas (na primeira vez ele é baixado)...');
  const vocab = await loadVocab();
  idToToken = Object.fromEntries(Object.entries(vocab).map(([token, id]) => [id, token]));
  units = Object.keys(vocab)
    .filter((t) => !/^<.*>$/.test(t) && !/[0-9.\[^:"A-Z?]/.test(t))
    .sort((a, b) => b.length - a.length);
  processor = await AutoProcessor.from_pretrained(REPO);
  if (config.phonemeDevice === 'dml') {
    try {
      model = await AutoModelForCTC.from_pretrained(REPO, { device: 'dml', dtype: 'fp32' });
    } catch (err) {
      console.warn(`[Pronúncia] Placa de vídeo indisponível (${err.message.split('\n')[0]}). Usando o processador.`);
    }
  }
  model ??= await AutoModelForCTC.from_pretrained(REPO, { device: 'cpu', dtype: 'fp32' });
  console.log('[Pronúncia] Pronto.');
}

/** Sons reconhecidos no áudio (decodificação CTC gulosa). */
async function recognizePhonemes(audio16k) {
  const inputs = await processor(audio16k);
  const { logits } = await model(inputs);
  const [, frames, size] = logits.dims;
  const data = logits.data;
  const out = [];
  let previous = -1;
  for (let f = 0; f < frames; f++) {
    let best = 0;
    let bestValue = -Infinity;
    for (let v = 0; v < size; v++) {
      const x = data[f * size + v];
      if (x > bestValue) {
        bestValue = x;
        best = v;
      }
    }
    const token = idToToken[best];
    if (best !== previous && token && !token.startsWith('<')) out.push(token);
    previous = best;
  }
  return normalize(out);
}

/** Pronúncia esperada de uma palavra, separada nos mesmos símbolos que o modelo usa. */
async function expectedPhonemes(word) {
  const [ipa = ''] = await phonemize(word, 'en-us');
  const s = ipa.replace(/[ˈˌ\s-]/g, '');
  const out = [];
  for (let i = 0; i < s.length; ) {
    const unit = units.find((u) => s.startsWith(u, i));
    if (unit) {
      out.push(unit);
      i += unit.length;
    } else {
      i++; // símbolo que o modelo não conhece: ignora
    }
  }
  return normalize(out);
}

/** Alinhamento de Levenshtein entre o esperado e o ouvido. */
function align(expected, heard) {
  const n = expected.length;
  const m = heard.length;
  const d = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sub = d[i - 1][j - 1] + (expected[i - 1].p === heard[j - 1] ? 0 : 1);
      d[i][j] = Math.min(sub, d[i - 1][j] + 1, d[i][j - 1] + 1);
    }
  }
  const ops = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (expected[i - 1].p === heard[j - 1] ? 0 : 1)) {
      ops.push({ type: expected[i - 1].p === heard[j - 1] ? 'ok' : 'sub', exp: expected[i - 1], heard: heard[j - 1] });
      i--;
      j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ type: 'del', exp: expected[i - 1] });
      i--;
    } else {
      ops.push({ type: 'ins', heard: heard[j - 1] });
      j--;
    }
  }
  return ops.reverse();
}

/**
 * Analisa uma frase falada.
 * Devolve { accuracy, words: [{ word, expected, heard, errors }] } só com as palavras que tiveram diferença.
 */
export async function analyzePronunciation(audio16k, text) {
  const words = (text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || []).slice(0, 60);
  if (!words.length) return null;

  const expected = [];
  const perWord = [];
  for (const [w, word] of words.entries()) {
    const phones = await expectedPhonemes(word);
    perWord.push({ word, expected: phones.join(''), heard: '', errors: 0, size: phones.length });
    for (const p of phones) expected.push({ p, w });
  }
  const heard = await recognizePhonemes(audio16k);

  let lastWord = 0;
  let correct = 0;
  for (const op of align(expected, heard)) {
    const w = op.exp ? op.exp.w : lastWord; // som a mais conta para a palavra anterior (ex.: "testi")
    if (op.exp) lastWord = op.exp.w;
    if (op.type === 'ok' || FUNCTION_WORDS.has(perWord[w].word)) {
      if (op.exp) correct++;
    } else {
      perWord[w].errors++;
    }
    if (op.heard) perWord[w].heard += op.heard;
  }

  return {
    accuracy: expected.length ? correct / expected.length : 1,
    words: perWord.filter((x) => x.errors > 0).map(({ word, expected: e, heard: h, errors }) => ({ word, expected: e, heard: h || '(nada)', errors })),
  };
}
