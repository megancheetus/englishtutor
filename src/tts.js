// Voz local com Kokoro (roda no processador via ONNX).
import { KokoroTTS } from 'kokoro-js';
import { config } from './config.js';
import { toDiscordPcm } from './audio.js';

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
  const audio = await tts.generate(text, { voice: config.ttsVoice, speed: config.ttsSpeed });
  return toDiscordPcm(audio.audio, audio.sampling_rate);
}
