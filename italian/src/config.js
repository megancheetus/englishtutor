import path from 'node:path';
import dotenv from 'dotenv';

// Pasta da versão italiana: o settings.json e o .cache ficam nela, separados da versão em inglês.
export const ROOT = path.resolve(import.meta.dirname, '..');
// Usa o mesmo bot da versão em inglês: lê o .env da pasta de cima.
// Um italian/.env (opcional) tem prioridade, para mudar alguma variável só no italiano (ex.: TTS_VOICE).
dotenv.config({ path: [path.join(ROOT, '.env'), path.join(ROOT, '..', '.env')], quiet: true });

function required(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Faltando a variável ${name} no arquivo .env (veja .env.example).`);
    process.exit(1);
  }
  return value;
}

export const config = {
  discordToken: required('DISCORD_TOKEN'),
  clientId: required('DISCORD_CLIENT_ID'),
  // Não é mais obrigatório: os comandos são registrados em todos os servidores em que o bot está.
  guildId: process.env.DISCORD_GUILD_ID,

  claudeModel: process.env.CLAUDE_MODEL || 'claude-haiku-5-5',

  // Precisa ser multilíngue (entende italiano e português). whisper-small lida melhor com sotaque;
  // Xenova/whisper-base é mais rápido, mas erra mais.
  whisperModel: process.env.WHISPER_MODEL || 'Xenova/whisper-small',
  whisperDtype: process.env.WHISPER_DTYPE || 'fp32',
  // dml = usa a placa de vídeo (DirectML, Windows) para a parte pesada; cpu = só processador.
  whisperDevice: process.env.WHISPER_DEVICE || 'dml',

  // Avaliação de pronúncia (modelo que reconhece os sons que você fala).
  pronunciation: (process.env.PRONUNCIATION || 'true') === 'true',
  phonemeDevice: process.env.PHONEME_DEVICE || 'dml',

  ttsVoice: process.env.TTS_VOICE || 'if_sara',
  ttsSpeed: Number(process.env.TTS_SPEED || 1),

  // Quanto silêncio (ms) indica que você terminou de falar.
  silenceMs: Number(process.env.SILENCE_MS || 1000),
  // Se você falar enquanto o bot fala, ele para e te escuta.
  bargeIn: (process.env.BARGE_IN || 'true') === 'true',
  // Modo em grupo: o bot conversa com todos na call, não só com quem deu /join.
  groupMode: (process.env.GROUP_MODE || 'false') === 'true',
  // Em grupo, o bot só responde quando alguém fala este nome ("Marquinhos, ..."). Vazio = responde a todas as falas.
  wakeWord: process.env.WAKE_WORD ?? 'Marquinhos',
  // Como o bot fala o nome de cada pessoa no modo em grupo (definido com /nome), pelo ID do Discord.
  spokenNames: {},
};
