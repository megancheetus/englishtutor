// Conversões de áudio entre o formato do Discord e o dos modelos.
// Discord: PCM 16-bit, 48 kHz, estéreo. Whisper: float32, 16 kHz, mono. Kokoro: float32, 24 kHz, mono.

/** PCM s16le 48 kHz estéreo -> Float32 16 kHz mono (para o Whisper). */
export function discordPcmToWhisper(pcm) {
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const frames = Math.floor(samples.length / 2);
  const outLength = Math.floor(frames / 3);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    // Média de 3 frames (filtro passa-baixa simples) e dos 2 canais.
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      const f = (i * 3 + k) * 2;
      sum += samples[f] + samples[f + 1];
    }
    out[i] = sum / (6 * 32768);
  }
  return out;
}

/** Float32 mono em qualquer taxa -> PCM s16le 48 kHz estéreo (para tocar no Discord). */
export function toDiscordPcm(float32, sampleRate) {
  const ratio = 48000 / sampleRate;
  const outFrames = Math.floor(float32.length * ratio);
  const out = Buffer.alloc(outFrames * 4);
  for (let i = 0; i < outFrames; i++) {
    const pos = i / ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, float32.length - 1);
    const t = pos - i0;
    let v = float32[i0] * (1 - t) + float32[i1] * t;
    v = Math.max(-1, Math.min(1, v));
    const s = Math.round(v * 32767);
    out.writeInt16LE(s, i * 4);
    out.writeInt16LE(s, i * 4 + 2);
  }
  return out;
}

/** Volume médio (RMS) de um Float32Array, para descartar ruído. */
export function rms(float32) {
  let sum = 0;
  for (let i = 0; i < float32.length; i++) sum += float32[i] * float32[i];
  return Math.sqrt(sum / Math.max(1, float32.length));
}
