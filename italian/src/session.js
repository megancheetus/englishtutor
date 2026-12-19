// Uma conversa de voz: escuta o aluno, transcreve, pergunta ao Claude e fala a resposta.
import { Readable } from 'node:stream';
import {
  AudioPlayerStatus,
  EndBehaviorType,
  NoSubscriberBehavior,
  StreamType,
  createAudioPlayer,
  createAudioResource,
} from '@discordjs/voice';
import OpusScript from 'opusscript';
import { config } from './config.js';
import { discordPcmToWhisper, rms } from './audio.js';
import { transcribe } from './stt.js';
import { synthesize } from './tts.js';
import { buildFeedback, buildSystemPrompt, streamReply } from './tutor.js';
import { CostTracker, formatUsd } from './cost.js';
import { analyzePronunciation } from './pronunciation.js';
import { mentionsWakeWord } from './wakeword.js';

const GREETING_PROMPT = '[The learner has just joined the voice call. Greet them in Italian in one short sentence and start the conversation.]';
const GROUP_GREETING_PROMPT = '[The learners have just joined the voice call. Greet everyone in Italian in one short sentence and start the conversation.]';
const MIN_SECONDS = 0.4;
const MIN_VOLUME = 0.004;
// Depois que alguém chama o bot, as próximas falas dessa pessoa com menos que isto de intervalo também
// recebem resposta: é a continuação de uma frase que o silêncio cortou ("Marquinhos, I like..." + "pizza").
const FOLLOW_UP_MS = 8000;

export class Session {
  constructor({ connection, voiceChannel, textChannel, userId, level, topic, group = false }) {
    this.connection = connection;
    this.voiceChannel = voiceChannel;
    this.channelId = voiceChannel.id;
    this.group = group; // em grupo, conversa com todos na call
    this.greeting = group ? GROUP_GREETING_PROMPT : GREETING_PROMPT;
    this.lastCaller = null; // { userId, at }: quem chamou o bot por último, para aceitar a continuação
    this.wakeWord = group ? config.wakeWord : ''; // em grupo, só responde quando chamam este nome
    this.textChannel = textChannel;
    this.userId = userId;
    this.level = level;
    this.system = buildSystemPrompt({ level, topic, group, wakeWord: this.wakeWord });
    this.history = [];
    this.closed = false;
    this.cost = new CostTracker(config.claudeModel);
    this.pronunciation = [];
    this.pronunciationChain = Promise.resolve();

    this.listening = new Set(); // quem está sendo ouvido agora
    this.generation = 0; // muda a cada interrupção, para descartar falas antigas
    this.abort = null;
    this.turnChain = Promise.resolve();
    this.ttsChain = Promise.resolve();
    this.playChain = Promise.resolve();

    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
    this.player.on('error', (err) => console.error('[Player]', err.message));
    connection.subscribe(this.player);

    this.onSpeakingStart = this.onSpeakingStart.bind(this);
    connection.receiver.speaking.on('start', this.onSpeakingStart);
  }

  /** O bot abre a conversa. */
  start() {
    if (this.group) {
      // Diz ao Claude quem está na call, para ele não inventar nomes na saudação.
      const names = [...this.voiceChannel.members.values()].filter((m) => !m.user.bot).map((m) => this.nameOf(m.id));
      if (names.length) this.greeting = this.greeting.replace('The learners have', `The learners (${names.join(', ')}) have`);
    }
    this.history.push({ role: 'user', content: this.greeting });
    this.turnChain = this.turnChain.then(() => this.respond()).catch((e) => this.fail(e));
  }

  onSpeakingStart(userId) {
    if (this.closed || !this.canHear(userId)) return;
    if (config.bargeIn && this.isBusy()) this.interrupt();
    if (!this.listening.has(userId)) this.listen(userId);
  }

  /** Sozinho: só quem deu /join. Em grupo: qualquer pessoa da call (menos outros bots). */
  canHear(userId) {
    if (!this.group) return userId === this.userId;
    return !this.voiceChannel.members.get(userId)?.user.bot;
  }

  /** Nome que aparece no chat e que o Claude usa para chamar a pessoa (o do /nome, se a pessoa definiu). */
  nameOf(userId) {
    return config.spokenNames?.[userId] ?? this.voiceChannel.members.get(userId)?.displayName ?? 'Learner';
  }

  isBusy() {
    return this.abort !== null || this.player.state.status !== AudioPlayerStatus.Idle;
  }

  /** Para de falar e cancela a resposta em andamento. */
  interrupt() {
    this.generation++;
    this.abort?.abort();
    this.player.stop(true);
  }

  listen(userId) {
    this.listening.add(userId);
    const stream = this.connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: config.silenceMs },
    });
    const decoder = new OpusScript(48000, 2, OpusScript.Application.VOIP);
    const chunks = [];

    stream.on('data', (packet) => {
      try {
        chunks.push(Buffer.from(decoder.decode(packet)));
      } catch {
        // pacote corrompido: ignora
      }
    });
    stream.on('error', (err) => console.error('[Receiver]', err.message));
    stream.once('close', () => {
      this.listening.delete(userId);
      decoder.delete();
      const pcm = Buffer.concat(chunks);
      this.turnChain = this.turnChain.then(() => this.handleUtterance(pcm, userId)).catch((e) => this.fail(e));
    });
  }

  async handleUtterance(pcm, userId) {
    if (this.closed) return;
    const audio = discordPcmToWhisper(pcm);
    if (audio.length < 16000 * MIN_SECONDS || rms(audio) < MIN_VOLUME) return;

    const started = Date.now();
    const { text, language } = await transcribe(audio);
    const speaker = this.group ? this.nameOf(userId) : null;
    console.log(`[STT] ${Date.now() - started} ms (${language}) ${speaker ? `${speaker}: ` : ''}${text || '(nada)'}`);
    if (!text || this.closed) return;

    this.post(`${language === 'pt' ? '🇧🇷' : '🗣️'} **${speaker ?? 'Você'}:** ${text}`);
    if (config.pronunciation && language === 'it') this.queuePronunciation(audio, text, speaker);
    const line = speaker ? `${speaker}: ${text}` : text;
    const last = this.history.at(-1);
    // Resposta anterior foi interrompida antes de começar (ou duas pessoas falaram seguido): junta as falas.
    if (last?.role === 'user') last.content += speaker ? `\n${line}` : ` ${line}`;
    else this.history.push({ role: 'user', content: line });

    if (this.wakeWord) {
      const followUp = this.lastCaller?.userId === userId && Date.now() - this.lastCaller.at < FOLLOW_UP_MS;
      if (!followUp && !mentionsWakeWord(text, this.wakeWord)) {
        console.log(`[Grupo] Ninguém chamou "${this.wakeWord}": só anotei a fala.`);
        return;
      }
      if (followUp && !mentionsWakeWord(text, this.wakeWord)) console.log(`[Grupo] Continuação da fala de ${speaker}: respondo.`);
      this.lastCaller = { userId, at: Date.now() };
    }
    await this.respond();
  }

  async respond() {
    const gen = ++this.generation;
    const controller = new AbortController();
    this.abort = controller;

    let pending = '';
    let spokeFirstChunk = false;
    const sendSentences = (final) => {
      // Para começar a falar mais cedo, o primeiro pedaço pode terminar numa vírgula ("Oh, nice, ...").
      if (!spokeFirstChunk) {
        const first = pending.match(/^([^.!?…]{6,}?[,;:—])\s+/);
        if (first) {
          this.speak(first[1], gen);
          pending = pending.slice(first[0].length);
          spokeFirstChunk = true;
        }
      }
      let match;
      while ((match = pending.match(/^(.+?[.!?…]+["')\]]*)\s+/s))) {
        this.speak(match[1], gen);
        pending = pending.slice(match[0].length);
        spokeFirstChunk = true;
      }
      if (final && pending.trim()) {
        this.speak(pending.trim(), gen);
        pending = '';
      }
    };

    const started = Date.now();
    let firstToken = true;
    const { text, aborted, usage } = await streamReply({
      system: this.system,
      messages: this.history,
      signal: controller.signal,
      onText: (delta) => {
        if (firstToken) {
          console.log(`[Claude] primeira palavra em ${Date.now() - started} ms`);
          firstToken = false;
        }
        pending += delta;
        sendSentences(false);
      },
    });
    if (this.abort === controller) this.abort = null;
    if (!aborted) sendSentences(true);

    const turnCost = this.cost.add(usage);
    console.log(
      `[Custo] turno: ${formatUsd(turnCost)} (entrada: ${usage?.input_tokens ?? 0} normal + ` +
        `${usage?.cache_creation_input_tokens ?? 0} gravada no cache + ${usage?.cache_read_input_tokens ?? 0} lida do cache; ` +
        `saída: ${usage?.output_tokens ?? 0}) | total da conversa: ${formatUsd(this.cost.total)}`,
    );

    const reply = text.trim();
    if (reply) {
      this.history.push({ role: 'assistant', content: reply });
      this.post(`🤖 **Bot:** ${reply}${aborted ? ' *(interrompido)*' : ''}`);
    }
  }

  /** Fala uma frase de exemplo (usado quando a voz ou a velocidade mudam). */
  preview(text) {
    if (!this.closed) this.speak(text, this.generation);
  }

  /** Avalia a pronúncia em segundo plano, sem atrasar a resposta. */
  queuePronunciation(audio, text, speaker) {
    this.pronunciationChain = this.pronunciationChain
      .then(async () => {
        const started = Date.now();
        const result = await analyzePronunciation(audio, text);
        if (!result) return;
        // O nome do bot ("Marquinhos") não é inglês: fora da avaliação.
        if (this.wakeWord) result.words = result.words.filter((w) => !mentionsWakeWord(w.word, this.wakeWord));
        this.pronunciation.push({ text, speaker, ...result });
        const words = result.words.map((w) => `${w.word} /${w.expected}/→/${w.heard}/`).join(', ');
        console.log(`[Pronúncia] ${Date.now() - started} ms, ${(result.accuracy * 100).toFixed(0)}% dos sons certos. ${words}`);
      })
      .catch((err) => console.error('[Pronúncia]', err));
  }

  /** Junta as palavras com diferença de pronúncia de toda a conversa, para o relatório (em grupo, por pessoa). */
  pronunciationSummary() {
    if (!this.group) return summarizePronunciation(this.pronunciation);
    const bySpeaker = new Map();
    for (const sentence of this.pronunciation) {
      bySpeaker.set(sentence.speaker, [...(bySpeaker.get(sentence.speaker) ?? []), sentence]);
    }
    return [...bySpeaker.entries()].map(([name, list]) => `## ${name}\n${summarizePronunciation(list)}`).join('\n\n');
  }

  /** Sintetiza uma frase (em ordem) e a coloca na fila para tocar. */
  speak(sentence, gen) {
    const pcm = (this.ttsChain = this.ttsChain
      .then(() => (gen === this.generation ? synthesize(sentence) : null))
      .catch((err) => {
        console.error('[TTS]', err);
        return null;
      }));
    this.playChain = this.playChain.then(async () => {
      const audio = await pcm;
      if (audio && gen === this.generation && !this.closed) await this.play(audio);
    });
  }

  play(pcm) {
    return new Promise((resolve) => {
      const onState = (_, next) => {
        if (next.status === AudioPlayerStatus.Idle) {
          this.player.off('stateChange', onState);
          resolve();
        }
      };
      this.player.on('stateChange', onState);
      this.player.play(createAudioResource(Readable.from([pcm]), { inputType: StreamType.Raw }));
    });
  }

  async feedback() {
    const history = this.history.filter((m) => m.content !== this.greeting);
    await this.pronunciationChain; // espera terminar a análise das últimas frases
    const report = await buildFeedback({
      history,
      level: this.level,
      pronunciation: this.pronunciationSummary(),
      group: this.group,
    });
    this.cost.add(report.usage);
    console.log(`[Custo] relatório incluído | total da conversa: ${formatUsd(this.cost.total)}`);
    await this.post(`📝 **Relatório da conversa**\n${report.text}\n\n${this.cost.summary()}`);
  }

  async post(text) {
    try {
      for (let i = 0; i < text.length; i += 1900) {
        await this.textChannel.send(text.slice(i, i + 1900));
      }
    } catch (err) {
      console.error('[Chat]', err.message);
    }
  }

  fail(err) {
    console.error('[Sessão]', err);
    this.post(`⚠️ Erro: ${err.message}`);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.interrupt();
    this.connection.receiver.speaking.off('start', this.onSpeakingStart);
    this.connection.destroy();
  }
}

/** Resumo das palavras com diferença de pronúncia de uma lista de frases. */
function summarizePronunciation(sentences) {
  if (!sentences.length) return '';
  const byWord = new Map();
  let accuracy = 0;
  for (const sentence of sentences) {
    accuracy += sentence.accuracy;
    for (const w of sentence.words) {
      const entry = byWord.get(w.word) ?? { expected: w.expected, heard: new Set(), times: 0 };
      entry.heard.add(w.heard);
      entry.times++;
      byWord.set(w.word, entry);
    }
  }
  const lines = [...byWord.entries()]
    .sort((a, b) => b[1].times - a[1].times)
    .slice(0, 30)
    .map(([word, e]) => `- ${word}: expected /${e.expected}/, heard ${[...e.heard].map((h) => `/${h}/`).join(' ')} (${e.times}x)`);
  const avg = Math.round((accuracy / sentences.length) * 100);
  return `Average phoneme accuracy: ${avg}% over ${sentences.length} sentences.\n${lines.join('\n') || '(no differences found)'}`;
}
