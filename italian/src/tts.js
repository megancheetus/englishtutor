// Voz local com Kokoro (roda no processador via ONNX), usando as vozes italianas.
// O kokoro-js só sabe converter inglês em fonemas, então o texto italiano passa pelo g2p.js
// e os fonemas vão direto para o modelo.
import { KokoroTTS } from 'kokoro-js';
import { config } from './config.js';
import { toDiscordPcm } from './audio.js';
import { italianToKokoro } from './g2p.js';

let tts;

export async function loadTts() {
  console.log('[TTS] Carregando Kokoro (na primeira vez ele é baixado)...');
  tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'fp32', // no processador, fp32 é ~3x mais rápido que q8
    device: 'cpu',
  });
  console.log('[TTS] Pronto.');
}

/** Texto -> PCM pronto para tocar no Discord. */
export async function synthesize(text) {
  const phonemes = italianToKokoro(text);
  if (!phonemes) return null;
  const { input_ids } = tts.tokenizer(phonemes, { truncation: true });
  const audio = await tts.generate_from_ids(input_ids, { voice: config.ttsVoice, speed: config.ttsSpeed });
  return toDiscordPcm(audio.audio, audio.sampling_rate);
}
