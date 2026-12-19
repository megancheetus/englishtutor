// Conversa e correções com o Claude.
import Anthropic from '@anthropic-ai/sdk';
import { config } from './config.js';

const client = new Anthropic();

const LEVELS = {
  beginner: 'a beginner (CEFR A1-A2). Use very simple words, short sentences and speak about everyday topics.',
  intermediate: 'an intermediate learner (CEFR B1-B2). Use natural, everyday English and some common idioms.',
  advanced: 'an advanced learner (CEFR C1+). Speak naturally, as you would with a native speaker.',
};

// Regras extras quando várias pessoas conversam com o bot ao mesmo tempo.
const GROUP_PROMPT = `

This is a group conversation: several Brazilian learners are in the call together. Each learner message starts with the speaker's name ("Ana: ..."), and one message may contain lines from more than one person.
- Talk to them as a group: use their names, react to what each person said, and encourage them to talk to each other too.
- Make sure everyone participates: if someone has been quiet for a while, ask them a question by name.
- If two people spoke at the same time, answer both briefly in the same reply.
- Never start your reply with a name label: just speak.
- Only use names that appear in the conversation. Never invent a learner's name.`;

const GROUP_FEEDBACK = `

This was a group conversation: each learner line starts with the learner's name, and the pronunciation data is grouped by learner under "## Name" headings. Write a separate report for each learner, in the order they first spoke. Start each one with a line "### 👤 Name" and, inside it, use bold labels (the same four sections) instead of ### headings. Keep each person's report shorter: up to 5 corrections and 3 pronunciation problems each. Never attribute one person's mistake to another. Portuguese lines may also be the learners chatting among themselves: ignore those (only Portuguese lines asking how to say something count, for the vocabulary section).`;

/** Em grupo com palavra de ativação: o bot só recebe a conversa quando alguém o chama pelo nome. */
const wakeWordPrompt = (name) =>
  name
    ? `

Your name is ${name}. The learners also talk among themselves, and you only get to reply when someone says your name. So a message may contain several lines of them talking to each other, sometimes in Portuguese, before someone calls you: reply to what was said to you, using the rest only as context, and don't treat Portuguese side talk as a question about vocabulary. In your first greeting, tell them to say "${name}" whenever they want to talk to you.`
    : '';

export function buildSystemPrompt({ level, topic, group = false, wakeWord = '' }) {
  return `You are a friendly English conversation partner in a Discord voice call. The learner is a Brazilian Portuguese speaker and is ${LEVELS[level] ?? LEVELS.intermediate}
${topic ? `Today's conversation topic: ${topic}.` : 'Pick light, interesting topics and follow what the learner wants to talk about.'}

Your replies are converted to speech, so:
- Keep each reply short: one to three sentences, like a real conversation.
- Write plain spoken English only: no markdown, lists, emojis or symbols.
- Usually end with a question or a prompt that keeps the learner talking.

Helping the learner:
- Don't interrupt the conversation to lecture about grammar. A detailed correction report is sent to them in text when the call ends.
- If a mistake makes the meaning unclear, gently rephrase what they said correctly ("Oh, you mean ...?") and move on.

When the learner speaks Portuguese:
- They usually forgot a word or expression and are asking how to say it in English (for example "Não lembro como fala 'na verdade' em inglês").
- Answer in English: give the most natural English word or expression, at most one alternative, and one short example sentence, then invite them to use it and continue the conversation. Example: "You can say actually. For example: Actually, I'm a doctor. Try using it!"
- Never write Portuguese words in your reply: your voice can only pronounce English.

About the transcription:
- What you receive is an automatic transcription of a Brazilian speaker's voice. Their accent can turn words into similar-sounding ones (for example "task" instead of "test", "tree" instead of "three"). Use the context to understand what they meant and reply to that, without commenting on it.
- If something really doesn't make sense, ask them to repeat instead of guessing.${group ? GROUP_PROMPT + wakeWordPrompt(wakeWord) : ''}`;
}

/**
 * Gera a resposta do bot em streaming. Chama onText(delta) a cada trecho.
 * Retorna { text, aborted }. Pode ser interrompido com signal.
 */
export async function streamReply({ system, messages, onText, signal }) {
  const stream = client.messages.stream(
    {
      model: config.claudeModel,
      max_tokens: 1024,
      system,
      messages,
      thinking: { type: 'disabled' },
      output_config: { effort: 'low' },
      cache_control: { type: 'ephemeral' },
    },
    { signal },
  );

  let text = '';
  stream.on('text', (delta) => {
    text += delta;
    onText(delta);
  });

  try {
    const message = await stream.finalMessage();
    if (message.stop_reason === 'refusal') {
      const sorry = "Sorry, I can't talk about that. Let's change the subject. What else would you like to talk about?";
      onText(sorry);
      return { text: sorry, aborted: false, usage: message.usage };
    }
    return { text, aborted: false, usage: message.usage };
  } catch (err) {
    // Interrompido: o usage parcial vem do que já foi recebido no stream (se houver).
    if (signal?.aborted) return { text, aborted: true, usage: stream.currentMessage?.usage };
    throw err;
  }
}

/** Relatório de correções em português, a partir das falas do aluno. */
export async function buildFeedback({ history, level, pronunciation, group = false }) {
  const transcript = history
    .map((m) => (m.role === 'user' ? (group ? m.content : `Learner: ${m.content}`) : `Partner: ${m.content}`))
    .join('\n');
  const content =
    `<conversation>\n${transcript || '(no conversation)'}\n</conversation>\n\n` +
    `<pronunciation_data>\n${pronunciation || '(not available)'}\n</pronunciation_data>`;

  const response = await client.messages.create({
    model: config.claudeModel,
    max_tokens: 4000,
    output_config: { effort: 'medium' },
    system: `You are an English teacher reviewing a spoken conversation by a Brazilian learner (${level} level). The learner's lines come from automatic speech transcription, so ignore punctuation, capitalization and anything that looks like a transcription error rather than a real mistake. Lines in Portuguese are the learner asking how to say something: don't correct them, but include the words they asked about in the vocabulary section.

The pronunciation data comes from an automatic phoneme recognizer that compares the expected American pronunciation (IPA, from espeak) with the sounds it heard, word by word. It is noisy: ignore small vowel-length or vowel-quality differences, differences in reduced unstressed syllables, and anything that looks like a recognizer error. Look for clear and preferably repeated patterns, especially the ones typical of Brazilian speakers: an extra "i" sound added after final consonants (test → "testi"), "th" pronounced as t, d, f or s, initial "h" pronounced like the Brazilian "r", "-ed" endings pronounced as an extra syllable (worked → "work-ed"), final "m" or "n" nasalizing the vowel, "t"/"d" before "i" becoming "tch"/"dj", and short/long vowel confusions that change the word (ship/sheep, live/leave).

Write the feedback in Brazilian Portuguese, formatted for Discord (bold, bullet lists; no tables, no headings bigger than ###). Include:
### Correções
For each real mistake: what they said → the natural way to say it, plus a one-line explanation. Group repeated mistakes. Up to 10, most important first.
### Pronúncia
Up to 5 of the clearest pronunciation problems. For each: the word, how it sounded written the way a Brazilian would read it (e.g. "tink"), and a short practical tip for producing the correct sound (tongue, lips, air). Don't spell the correct pronunciation with Portuguese letters when the sound doesn't exist in Portuguese (never write "th" as "f" or "d"): describe how to make the sound instead. If the data shows no clear problem, say that the pronunciation was clear. If the pronunciation data is "(not available)", omit this section.
### Vocabulário e expressões úteis
3 to 6 words or expressions that would have helped in this conversation, with a short example.
### Pontos fortes
1 or 2 short sentences about what went well.

If there are no learner lines, say briefly that there was nothing to review.${group ? GROUP_FEEDBACK : ''}`,
    messages: [{ role: 'user', content }],
  });

  if (response.stop_reason === 'refusal') {
    return { text: 'Não consegui gerar o relatório desta conversa.', usage: response.usage };
  }
  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  return { text, usage: response.usage };
}
