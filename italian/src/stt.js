// Transcrição local com Whisper (via ONNX).
// O Whisper (multilíngue) decide sozinho se você falou italiano ou português,
// na mesma passada da transcrição (sem custo extra).
// Mais de um modelo pode ficar carregado ao mesmo tempo, para trocar de modo na hora.
import { LogitsProcessor, LogitsProcessorList, pipeline } from '@huggingface/transformers';
import { config } from './config.js';

// Italiano e português soam parecidos e o sotaque brasileiro puxa para o português:
// em logits, português precisa ser ~7x mais provável que italiano.
// Sem empurrão para nenhum idioma: com o empurrão, o Whisper traduzia para o italiano falas ditas em português
// (teste em grupo de 18/12/2026). O erro contrário, italiano marcado como português, é corrigido depois
// pela contagem de palavras (TARGET_WORDS), porque nesse caso o texto sai em italiano mesmo.
const ITALIAN_BIAS = 0;

/** @type {Map<string, Promise<{ asr: any, tokens: Record<string, number> }>>} */
const loaded = new Map();

/** Restringe os primeiros tokens gerados: idioma (it/pt), tarefa (transcribe) e sem timestamps. */
class PrefixConstraint extends LogitsProcessor {
  constructor(allowedByPosition, italianToken) {
    super();
    this.allowedByPosition = allowedByPosition; // posição -> Set de tokens permitidos
    this.italianToken = italianToken;
  }

  _call(inputIds, logits) {
    for (let i = 0; i < inputIds.length; i++) {
      const position = inputIds[i].length;
      const allowed = this.allowedByPosition[position];
      if (!allowed) continue;
      const data = logits[i].data;
      for (let t = 0; t < data.length; t++) if (!allowed.has(t)) data[t] = -Infinity;
      // Sotaque brasileiro pode parecer português: só escolhe português se for bem mais provável.
      if (position === 1) data[this.italianToken] += ITALIAN_BIAS;
    }
    return logits;
  }
}

async function loadModel(name) {
  console.log(`[STT] Carregando ${name} (na primeira vez ele é baixado)...`);
  const load = (device) => pipeline('automatic-speech-recognition', name, { dtype: config.whisperDtype, device });
  let asr;
  if (config.whisperDevice === 'dml') {
    // A parte pesada (encoder) roda na placa de vídeo; o decoder fica no processador.
    try {
      asr = await load({ encoder_model: 'dml', decoder_model_merged: 'cpu' });
    } catch (err) {
      console.warn(`[STT] Placa de vídeo indisponível (${err.message.split('\n')[0]}). Usando o processador.`);
    }
  }
  asr ??= await load('cpu');

  const ids = asr.tokenizer.model.tokens_to_ids;
  const tokens = {
    sot: ids.get('<|startoftranscript|>'),
    it: ids.get('<|it|>'),
    pt: ids.get('<|pt|>'),
    transcribe: ids.get('<|transcribe|>'),
    noTimestamps: ids.get('<|notimestamps|>'),
  };
  if (tokens.it === undefined || tokens.pt === undefined) {
    throw new Error(`${name} só entende inglês. Use um modelo multilíngue (ex.: Xenova/whisper-small).`);
  }
  console.log(`[STT] ${name} pronto (entende italiano e português).`);
  return { asr, tokens };
}

/** Carrega um modelo (se ainda não estiver carregado). */
export function ensureStt(name = config.whisperModel) {
  if (!loaded.has(name)) {
    const promise = loadModel(name);
    promise.catch(() => loaded.delete(name)); // permite tentar de novo se falhar
    loaded.set(name, promise);
  }
  return loaded.get(name);
}

export async function loadStt() {
  await ensureStt(config.whisperModel);
}

// Frases que o Whisper costuma "inventar" quando só ouve ruído.
const HALLUCINATIONS = /^(you|thank you\.?|grazie\.?|grazie (a tutti|per (la visione|l'attenzione))[.!]?|sottotitoli.*|.*amara\.org.*|obrigad[oa]\.?|legendas? .*|\.+)$/i;

// Palavras bem comuns de cada idioma, para conferir o idioma que o Whisper escolheu.
// Com sotaque, ele às vezes marca como português uma frase que ele mesmo escreveu em italiano.
const TARGET_WORDS = new Set("io tu lui lei noi voi loro il lo gli le di che non sei è ho hai ha mi ti ci per una un con ma molto anche cosa questo questa perché grazie ciao bene oggi ieri sto stai fare voglio mio mia del della nel nella al alla".split(' '));
const PORTUGUESE_WORDS = new Set("eu você voce ele ela nós nos eles elas os um uma é de das dos em na nas para pra com não nao que isso essa esse este esta fala falar tá ta mas porque muito muita sim também tambem meu minha seu como lembro inglês ingles vou foi está estou".split(' '));

function countWords(text, words) {
  return (text.toLowerCase().replace(/’/g, "'").match(/[\p{L}']+/gu) ?? []).filter((w) => words.has(w)).length;
}

function clean(text) {
  const t = (text || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, '') // remove [BLANK_AUDIO], (music) etc.
    .replace(/\s+/g, ' ')
    .trim();
  // Frase começando com "-" é vício de legenda: o Whisper inventou (ex.: "- Thanks, guys.").
  return !t || t.startsWith('-') || HALLUCINATIONS.test(t) ? '' : t;
}

/**
 * Recebe Float32 16 kHz mono e usa o modelo escolhido em config.whisperModel.
 * Devolve { text, language: 'it' | 'pt' } (text = '' se não entendeu nada).
 */
export async function transcribe(audio16k) {
  const { asr, tokens } = await ensureStt(config.whisperModel);
  const { input_features } = await asr.processor(audio16k);
  const constraint = new PrefixConstraint(
    {
      1: new Set([tokens.it, tokens.pt]),
      2: new Set([tokens.transcribe]),
      3: new Set([tokens.noTimestamps]),
    },
    tokens.it,
  );
  const output = await asr.model.generate({
    inputs: input_features,
    decoder_input_ids: [tokens.sot],
    logits_processor: new LogitsProcessorList([constraint]),
    max_new_tokens: 200,
  });
  const ids = output.tolist()[0].map(Number);
  const text = clean(asr.tokenizer.decode(ids, { skip_special_tokens: true }));
  let language = ids[1] === tokens.pt ? 'pt' : 'it';
  if (language === 'pt' && countWords(text, TARGET_WORDS) > countWords(text, PORTUGUESE_WORDS)) language = 'it';
  return { text, language };
}
