// Configurações que podem ser mudadas pelo comando /config.
// Ficam salvas em settings.json e têm prioridade sobre o .env.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const FILE = path.resolve('settings.json');
const EDITABLE = ['mode', 'ttsVoice', 'ttsSpeed', 'silenceMs', 'bargeIn', 'pronunciation', 'groupMode', 'wakeWord', 'spokenNames'];

/** Modos: qual Whisper usar e se avalia pronúncia. */
export const MODES = {
  rapido: {
    label: '⚡ Rápido',
    description: 'Whisper base (~0,8 s), sem avaliação de pronúncia. Entende português, mas erra mais com sotaque.',
    whisperModel: 'Xenova/whisper-base',
    pronunciation: false,
  },
  completo: {
    label: '🎯 Completo',
    description: 'Whisper small (~1,5 a 2,5 s), com avaliação de pronúncia. Entende melhor o sotaque.',
    whisperModel: 'Xenova/whisper-small',
    pronunciation: true,
  },
};

export const VOICES = [
  { name: 'Heart (americana, feminina)', value: 'af_heart' },
  { name: 'Bella (americana, feminina)', value: 'af_bella' },
  { name: 'Nicole (americana, feminina, suave)', value: 'af_nicole' },
  { name: 'Sarah (americana, feminina)', value: 'af_sarah' },
  { name: 'Michael (americano, masculino)', value: 'am_michael' },
  { name: 'Fenrir (americano, masculino)', value: 'am_fenrir' },
  { name: 'Puck (americano, masculino)', value: 'am_puck' },
  { name: 'Emma (britânica, feminina)', value: 'bf_emma' },
  { name: 'George (britânico, masculino)', value: 'bm_george' },
  { name: 'Fable (britânico, masculino)', value: 'bm_fable' },
];

/** Aplica um modo: troca o Whisper (a pronúncia só muda se não vier junto no mesmo comando). */
export function applyMode(mode, changes = {}) {
  const m = MODES[mode];
  if (!m) return changes;
  return { mode, whisperModel: m.whisperModel, pronunciation: m.pronunciation, ...changes };
}

export function loadSettings() {
  if (!fs.existsSync(FILE)) return;
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (saved.mode && MODES[saved.mode]) config.whisperModel = MODES[saved.mode].whisperModel;
    for (const key of EDITABLE) if (key in saved) config[key] = saved[key];
    console.log('[Config] Configurações salvas carregadas de settings.json.');
  } catch (err) {
    console.warn(`[Config] Ignorando settings.json com erro: ${err.message}`);
  }
}

export function saveSettings(changes) {
  Object.assign(config, changes);
  const current = Object.fromEntries(EDITABLE.filter((key) => config[key] !== undefined).map((key) => [key, config[key]]));
  fs.writeFileSync(FILE, JSON.stringify(current, null, 2));
}

export function describeSettings() {
  const voice = VOICES.find((v) => v.value === config.ttsVoice)?.name ?? config.ttsVoice;
  const mode = Object.values(MODES).find((m) => m.whisperModel === config.whisperModel);
  return [
    `🚦 **Modo:** ${mode ? `${mode.label} — ${mode.description}` : `personalizado (${config.whisperModel})`}`,
    `🗣️ **Voz:** ${voice}`,
    `⏩ **Velocidade da fala:** ${config.ttsSpeed}`,
    `⏱️ **Silêncio para terminar sua fala:** ${config.silenceMs} ms`,
    `✋ **Parar de falar quando você fala:** ${config.bargeIn ? 'sim' : 'não'}`,
    `📝 **Avaliação de pronúncia:** ${config.pronunciation ? 'ligada' : 'desligada'}`,
    `👥 **Modo em grupo:** ${config.groupMode ? 'ligado (conversa com todos na call)' : 'desligado (só com quem deu /join)'} — vale a partir do próximo /join`,
    `🔔 **Palavra de ativação (só em grupo):** ${config.wakeWord ? `"${config.wakeWord}" — só respondo quando me chamam por esse nome` : 'nenhuma — respondo a todas as falas'} — vale a partir do próximo /join`,
  ].join('\n');
}
