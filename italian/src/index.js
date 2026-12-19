import {
  Client,
  GatewayIntentBits,
  MessageFlags,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';
import { VoiceConnectionStatus, entersState, joinVoiceChannel } from '@discordjs/voice';
import { config } from './config.js';
import { ensureStt, loadStt } from './stt.js';
import { loadTts } from './tts.js';
import { isPronunciationLoaded, loadPronunciation } from './pronunciation.js';
import { MODES, VOICES, applyMode, describeSettings, loadSettings, saveSettings } from './settings.js';
import { Session } from './session.js';

const commands = [
  new SlashCommandBuilder()
    .setName('join')
    .setDescription('O bot entra na sua call para praticar italiano')
    .addStringOption((o) =>
      o
        .setName('nivel')
        .setDescription('Seu nível de italiano')
        .addChoices(
          { name: 'Iniciante', value: 'beginner' },
          { name: 'Intermediário', value: 'intermediate' },
          { name: 'Avançado', value: 'advanced' },
        ),
    )
    .addStringOption((o) =>
      o.setName('tema').setDescription('Tema da conversa (ex: viagem, comida, trabalho)'),
    ),
  new SlashCommandBuilder()
    .setName('config')
    .setDescription('Mostra ou muda as configurações do bot (sem opções: mostra as atuais)')
    .addStringOption((o) =>
      o
        .setName('modo')
        .setDescription('Rápido: responde mais rápido, sem pronúncia. Completo: entende melhor o sotaque e avalia pronúncia.')
        .addChoices(...Object.entries(MODES).map(([value, m]) => ({ name: m.label, value }))),
    )
    .addStringOption((o) =>
      o.setName('voz').setDescription('Voz do bot').addChoices(...VOICES),
    )
    .addNumberOption((o) =>
      o.setName('velocidade').setDescription('Velocidade da fala (1 = normal, 0.8 = mais devagar)').setMinValue(0.5).setMaxValue(1.5),
    )
    .addIntegerOption((o) =>
      o
        .setName('silencio')
        .setDescription('Milissegundos de silêncio para o bot saber que você terminou (padrão 1000)')
        .setMinValue(300)
        .setMaxValue(3000),
    )
    .addBooleanOption((o) =>
      o.setName('interromper').setDescription('O bot para de falar quando você começa a falar?'),
    )
    .addBooleanOption((o) => o.setName('pronuncia').setDescription('Avaliar sua pronúncia no relatório?'))
    .addBooleanOption((o) =>
      o.setName('grupo').setDescription('Modo em grupo: o bot conversa com todos na call (vale a partir do próximo /join)'),
    )
    .addStringOption((o) =>
      o
        .setName('ativacao')
        .setDescription('Em grupo, só responde quando chamam este nome (ex.: Marquinhos). "nenhuma" desliga')
        .setMaxLength(30),
    ),
  new SlashCommandBuilder().setName('feedback').setDescription('Mostra as correções até agora, sem sair da call'),
  new SlashCommandBuilder().setName('leave').setDescription('Encerra a conversa e envia o relatório de correções'),
  new SlashCommandBuilder()
    .setName('nome')
    .setDescription('Como o bot deve falar o seu nome no modo em grupo')
    .addStringOption((o) =>
      o
        .setName('pronuncia')
        .setDescription('Escreva como o nome soa (ex.: Jean). Sem nada: volta a usar o nome do Discord')
        .setMaxLength(30),
    ),
].map((c) => c.toJSON());

/** @type {Map<string, Session>} um por servidor */
const sessions = new Map();

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

const INVITE = `https://discord.com/oauth2/authorize?client_id=${config.clientId}&scope=bot+applications.commands&permissions=3148800`;
const rest = new REST().setToken(config.discordToken);

client.once('clientReady', async () => {
  const guilds = [...client.guilds.cache.values()];
  if (!guilds.length) {
    console.error(`\n⚠️  O bot não está em nenhum servidor. Convide-o com este link e reinicie:\n  ${INVITE}\n`);
    process.exit(1);
  }
  const results = await Promise.all(guilds.map(registerCommands));
  if (!results.some(Boolean)) {
    console.error(
      '\n⚠️  Não consegui registrar os comandos em nenhum servidor.\n' +
        `Convide o bot de novo com este link (ele inclui a permissão de comandos) e reinicie:\n  ${INVITE}\n`,
    );
    process.exit(1);
  }
  console.log(`Bot online como ${client.user.tag} em ${guilds.length} servidor(es). Use /join numa call.`);
});

// Adicionado a um servidor novo (ex.: grupo de amigos): registra os comandos lá também, sem reiniciar.
client.on('guildCreate', (guild) => registerCommands(guild));

/** Registra /join, /config, /feedback e /leave num servidor (comandos de servidor aparecem na hora). */
async function registerCommands(guild) {
  try {
    await rest.put(Routes.applicationGuildCommands(config.clientId, guild.id), { body: commands });
    console.log(`[Discord] Comandos registrados em "${guild.name}".`);
    return true;
  } catch (err) {
    console.warn(`[Discord] Não consegui registrar os comandos em "${guild.name}" (${err.message}).`);
    return false;
  }
}

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === 'join') await join(interaction);
    else if (interaction.commandName === 'config') await configure(interaction);
    else if (interaction.commandName === 'feedback') await feedback(interaction, false);
    else if (interaction.commandName === 'leave') await feedback(interaction, true);
    else if (interaction.commandName === 'nome') await setSpokenName(interaction);
  } catch (err) {
    console.error(err);
    const msg = { content: `⚠️ Erro: ${err.message}`, flags: MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) await interaction.followUp(msg).catch(() => {});
    else await interaction.reply(msg).catch(() => {});
  }
});

async function join(interaction) {
  const channel = interaction.member?.voice?.channel;
  if (!channel) {
    await interaction.reply({ content: 'Entre numa call primeiro e depois use /join.', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply();
  sessions.get(interaction.guildId)?.close();

  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false,
  });
  await entersState(connection, VoiceConnectionStatus.Ready, 20_000);

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      // Mudou de canal ou caiu rapidinho: espera reconectar.
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      endSession(interaction.guildId);
    }
  });

  const level = interaction.options.getString('nivel') ?? 'intermediate';
  const topic = interaction.options.getString('tema') ?? '';
  const session = new Session({
    connection,
    voiceChannel: channel,
    textChannel: interaction.channel,
    userId: interaction.user.id,
    level,
    topic,
    group: config.groupMode,
  });
  sessions.set(interaction.guildId, session);

  await interaction.editReply(
    `🎧 Entrei em **${channel.name}**. Nível: **${level}**${topic ? `, tema: **${topic}**` : ''}.\n` +
      (config.groupMode
        ? `👥 **Modo em grupo:** converso com todos na call${config.wakeWord ? ` e respondo quando me chamarem de **${config.wakeWord}**` : ''}. `
        : '') +
      'Fale em italiano normalmente. Use **/feedback** para ver correções e **/leave** para encerrar.',
  );
  session.start();
}

async function configure(interaction) {
  const o = interaction.options;
  let changes = {};
  if (o.getString('voz') !== null) changes.ttsVoice = o.getString('voz');
  if (o.getNumber('velocidade') !== null) changes.ttsSpeed = o.getNumber('velocidade');
  if (o.getInteger('silencio') !== null) changes.silenceMs = o.getInteger('silencio');
  if (o.getBoolean('interromper') !== null) changes.bargeIn = o.getBoolean('interromper');
  if (o.getBoolean('pronuncia') !== null) changes.pronunciation = o.getBoolean('pronuncia');
  if (o.getBoolean('grupo') !== null) changes.groupMode = o.getBoolean('grupo');
  if (o.getString('ativacao') !== null) {
    const word = o.getString('ativacao').trim();
    changes.wakeWord = /^(nenhuma|nenhum|off|-)$/i.test(word) ? '' : word;
  }
  if (o.getString('modo') !== null) changes = applyMode(o.getString('modo'), changes);

  if (!Object.keys(changes).length) {
    await interaction.reply({ content: `⚙️ **Configurações atuais**\n${describeSettings()}`, flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (changes.pronunciation && !isPronunciationLoaded()) await loadPronunciation();
  if (changes.whisperModel) await ensureStt(changes.whisperModel); // normalmente já está carregado
  saveSettings(changes);
  await interaction.editReply(`✅ Configurações salvas.\n${describeSettings()}`);

  if ('ttsVoice' in changes || 'ttsSpeed' in changes) {
    sessions.get(interaction.guildId)?.preview('Ciao! Adesso la mia voce è così. Continuiamo a parlare.');
  }
}

/** /nome: como o bot fala o nome da pessoa no modo em grupo. Vale na hora, até no meio da conversa. */
async function setSpokenName(interaction) {
  const spoken = interaction.options.getString('pronuncia')?.trim();
  const names = { ...config.spokenNames };
  if (spoken) names[interaction.user.id] = spoken;
  else delete names[interaction.user.id];
  saveSettings({ spokenNames: names });
  await interaction.reply({
    content: spoken
      ? `✅ No modo em grupo vou te chamar de **${spoken}**. Se eu estiver na call, vou falar o nome agora para você ouvir.`
      : '✅ Voltei a usar o seu nome do Discord.',
    flags: MessageFlags.Ephemeral,
  });
  if (spoken) sessions.get(interaction.guildId)?.preview(`Ciao ${spoken}! Si pronuncia così il tuo nome?`);
}

async function feedback(interaction, leave) {
  const session = sessions.get(interaction.guildId);
  if (!session) {
    await interaction.reply({ content: 'Não estou em nenhuma call. Use /join.', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply();
  if (leave) endSession(interaction.guildId, { silent: true });
  await session.feedback();
  await interaction.editReply(leave ? '👋 Conversa encerrada. Relatório enviado acima.' : '📝 Relatório enviado acima.');
}

function endSession(guildId, { silent = false } = {}) {
  const session = sessions.get(guildId);
  if (!session) return;
  sessions.delete(guildId);
  session.close();
  if (!silent) session.feedback().catch((e) => console.error(e));
}

// Se o aluno sair da call (em grupo: se todos saírem), o bot encerra e manda o relatório.
client.on('voiceStateUpdate', (oldState, newState) => {
  const session = sessions.get(oldState.guild.id);
  if (!session || oldState.channelId !== session.channelId || newState.channelId === session.channelId) return;
  if (session.group) {
    const people = session.voiceChannel.members.filter((m) => !m.user.bot).size;
    if (people === 0) endSession(oldState.guild.id);
  } else if (oldState.id === session.userId) {
    endSession(oldState.guild.id);
  }
});

loadSettings();
await loadStt();
await loadTts();
if (config.pronunciation) await loadPronunciation();
await client.login(config.discordToken);

// Deixa os modelos dos outros modos carregados em segundo plano, para a troca pelo /config ser instantânea.
for (const m of Object.values(MODES)) ensureStt(m.whisperModel).catch((e) => console.warn('[STT]', e.message));
if (!config.pronunciation) loadPronunciation().catch((e) => console.warn('[Pronúncia]', e.message));
