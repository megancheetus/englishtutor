# English Tutor: bot de Discord para praticar inglês (e italiano) por voz

Um bot de Discord que entra na sua call e conversa com você em inglês, ou em italiano, por voz. No fim da conversa, ele manda no chat um relatório com as suas correções. Dá para praticar sozinho ou em grupo com os amigos.

> 🇮🇹 Também dá para praticar **italiano**: a versão fica na pasta [`italian/`](italian/README.md). Veja a seção [Versão em italiano](#versão-em-italiano).

```
Você fala → Whisper (local) → Claude Haiku 5.5 (API) → Kokoro (local) → bot fala na call
                 └→ modelo de fonemas (local) → seção "Pronúncia" do relatório
```

- **Esqueceu uma palavra?** Pergunte em português, por exemplo: *"Não lembro como fala 'na verdade' em inglês"*. O bot responde com a expressão em inglês e um exemplo, e a conversa continua.
- **Pronúncia:** um segundo modelo reconhece os sons que você falou e compara com a pronúncia americana de cada palavra. Os erros mais claros (como "tink" em vez de "think" ou o "i" extra em "testi") aparecem no relatório, com dicas de como corrigir. É uma avaliação automática: serve de guia, não substitui um professor.
- **Italiano:** a mesma experiência em italiano, com vozes italianas e relatório voltado para os erros de brasileiros.
- **Modo em grupo:** o bot conversa com todos na call, responde quando alguém o chama pelo nome ("Marquinhos, ...") e manda um relatório separado por pessoa.
- **Custo:** a transcrição e a voz rodam no seu PC, sem custo. A conversa usa o Claude Haiku 5.5, que custa por volta de US$ 0,01 a 0,02 por conversa de 20 minutos.

## Requisitos

- **Windows** com **Node.js 20.11 ou mais novo**. Em outros sistemas também funciona, mas use `WHISPER_DEVICE=cpu` e `PHONEME_DEVICE=cpu`, porque a aceleração pela placa de vídeo (DirectML) é só do Windows.
- Uma conta no Discord (para criar o bot) e uma chave da API do Claude.
- Uns 2 GB livres para os modelos, que são baixados na primeira execução.

## 1. Criar o bot no Discord

1. Acesse https://discord.com/developers/applications e clique em **New Application**.
2. Em **General Information**, copie o **Application ID**. Ele vai no `DISCORD_CLIENT_ID`.
3. Em **Bot**, clique em **Reset Token** e copie o token. Ele vai no `DISCORD_TOKEN`. Não mostre esse token para ninguém.
4. Convide o bot para o seu servidor com o link abaixo, trocando `SEU_CLIENT_ID` pelo seu Application ID:

   ```
   https://discord.com/oauth2/authorize?client_id=SEU_CLIENT_ID&scope=bot+applications.commands&permissions=3148800
   ```

   O link já pede as permissões de ver canais, enviar mensagens, conectar e falar. Você pode convidar o bot para quantos servidores quiser (o seu, o dos amigos...). Ele cria os comandos em todos, inclusive nos que forem adicionados com ele já ligado.

## 2. Chave da API do Claude

A chave é separada do plano Pro do claude.ai.

1. Crie uma conta em https://platform.claude.com e adicione créditos. O mínimo já dura meses nesse uso.
2. Em **API Keys**, crie uma chave e cole no `ANTHROPIC_API_KEY`.

## 3. Configurar e rodar

```powershell
copy .env.example .env    # depois preencha o .env
npm install               # só na primeira vez
npm start
```

Depois da primeira vez, você também pode só dar dois cliques em `iniciar-bot.bat`. Para desligar o bot, feche a janela.

Na primeira execução, o bot baixa os modelos de voz e transcrição. Ele está pronto quando aparece `Bot online como ...`.

> O `.env` guarda o token do bot e a chave da API. Ele fica fora do Git (veja o `.gitignore`): nunca o publique.

## 4. Como usar

1. Entre numa call num servidor em que o bot está.
2. Digite `/join`. Você pode escolher o nível (`nivel`) e um tema (`tema`, por exemplo "job interview").
3. Fale em inglês normalmente. Quando você para de falar por 1 segundo, o bot responde.
4. Use `/feedback` para ver as correções até o momento e `/leave` para encerrar e receber o relatório. Se você sair da call, o relatório é enviado automaticamente.

O chat também mostra o que o bot entendeu (🗣️, ou 🇧🇷 quando você falou português) e o que ele respondeu (🤖). Assim você vê se a transcrição está errando.

### Comandos

| Comando | O que faz |
|---|---|
| `/join` | O bot entra na sua call e começa a conversa. |
| `/feedback` | Manda o relatório de correções até agora, sem sair da call. |
| `/leave` | Encerra a conversa e manda o relatório. |
| `/config` | Mostra ou muda as configurações (veja abaixo). |
| `/nome` | Define como o bot fala o seu nome no modo em grupo. |

## Modo em grupo

Para praticar com amigos na mesma call:

1. `/config grupo:True` (vale a partir do próximo `/join`).
2. Todos entram na call e alguém dá `/join`.
3. Para falar com o bot, chame-o pelo nome em qualquer parte da frase: *"Marquinhos, what do you think?"* ou *"What do you think, Marquinhos?"*.

Como funciona:

- **O bot escuta todos**, mas só **responde quando é chamado**. O resto, inclusive a conversa entre vocês em português, fica anotado como contexto e entra no relatório.
- **O nome é reconhecido mesmo quando a transcrição erra.** O Whisper costuma escrever "Marquinhos" de vários jeitos ("Marquinho", "Markinhos", "Markings", "Marks", "Mark Quinn Hose"), e o bot reconhece todos. A comparação é aproximada (`src/wakeword.js`). No meio da frase ela é mais rígida, para "I'm marking the tests" não chamar o bot.
- **Frase cortada:** depois de chamar o bot, as suas próximas falas com menos de 8 segundos de intervalo contam como continuação e também recebem resposta.
- **Nomes:** o bot chama cada pessoa pelo nome do servidor. Como a voz é em inglês, alguns nomes saem estranhos. Cada um pode usar `/nome pronuncia:Jean` para escrever o nome do jeito que ele soa. Se o bot estiver na call, ele fala o nome na hora para você conferir.
- **Relatório:** sai separado por pessoa, cada um com correções, pronúncia, vocabulário e pontos fortes.
- **Fim da conversa:** quando todos saem da call ou alguém usa `/leave`.

Para trocar o nome do bot: `/config ativacao:Tutor`. Para ele voltar a responder a todas as falas, sem precisar ser chamado: `/config ativacao:nenhuma`.

Dica: no modo em grupo, deixe `interromper` desligado. Senão, qualquer barulho ou risada dos outros corta a fala do bot.

## Configurar pelo Discord: `/config`

- `/config` sem opções mostra as configurações atuais. Só você vê a resposta.
- `/config modo:` escolhe entre dois modos:
  - **⚡ Rápido:** usa o Whisper base (~0,8 s numa fala de 9 s) e desliga a avaliação de pronúncia. Ainda entende perguntas em português, mas erra mais com sotaque.
  - **🎯 Completo** (padrão): usa o Whisper small (~2 s numa fala de 9 s) e liga a avaliação de pronúncia. Entende melhor o sotaque.

  Os dois modelos ficam carregados, então a troca é instantânea, até no meio da conversa. Se quiser o modo rápido com pronúncia, use `/config modo:Rápido pronuncia:True`.
- `/config voz:` escolhe entre 10 vozes (americanas e britânicas). Se o bot estiver na call, ele fala uma frase de exemplo.
- `/config velocidade:` muda a velocidade da fala, de 0.5 a 1.5 (1 = normal, 0.85 = um pouco mais devagar).
- `/config silencio:` define quantos milissegundos de silêncio indicam que você terminou de falar (o padrão é 1000). Aumente para 1500 se o bot te cortar enquanto você pensa.
- `/config interromper:` define se o bot para de falar quando você começa a falar.
- `/config pronuncia:` liga ou desliga a avaliação de pronúncia no relatório.
- `/config grupo:` liga ou desliga o modo em grupo.
- `/config ativacao:` define a palavra de ativação do modo em grupo (padrão: **Marquinhos**; `nenhuma` desliga).

Dá para mudar várias opções de uma vez. As mudanças ficam salvas no arquivo `settings.json`, que tem prioridade sobre o `.env`. Elas valem para todos os servidores em que o bot está, e qualquer pessoa do servidor pode usar o `/config`.

## Versão em italiano

A pasta [`italian/`](italian/README.md) tem o mesmo bot, só que em italiano. Ela tem tudo da versão em inglês: conversa por voz, perguntas em português, relatório, pronúncia, modo em grupo com o "Marquinhos", `/nome` e continuação da frase.

**Como ligar:**

1. Configure a versão em inglês primeiro (passos 1 a 3). A versão italiana usa o mesmo `.env` e o mesmo `node_modules`, então não precisa de outro `npm install`.
2. Feche o bot em inglês, se estiver ligado. **Ligue só uma versão por vez**, porque as duas usam o mesmo bot do Discord.
3. Dê dois cliques em `italian/iniciar-bot.bat` (ou rode `npm start` dentro da pasta `italian`).

Ao ligar, cada versão registra os comandos dela no Discord. Para trocar de idioma, basta fechar uma versão e abrir a outra.

**O que muda:**

| | Inglês | Italiano |
|---|---|---|
| Vozes | 10 (americanas e britânicas) | Sara (`if_sara`, padrão) e Nicola (`im_nicola`) |
| Idiomas que o Whisper reconhece | inglês e português | italiano e português |
| Modelo do Whisper | qualquer um (`.en` só entende inglês) | precisa ser multilíngue (`whisper-small` ou `whisper-base`) |
| Pronúncia comparada com | dicionário de pronúncia americana | regras de pronúncia do italiano (`italian/src/g2p.js`) |
| Configurações (`/config`, `/nome`) | `settings.json` | `italian/settings.json` (separadas) |

O Kokoro, programa de voz, tem vozes italianas, mas só sabe converter texto em inglês para sons. Por isso a versão italiana tem um conversor próprio (`italian/src/g2p.js`), que aplica as regras de pronúncia do italiano: *c/g* antes de *e/i*, *gli*, *gn*, *sc*, consoantes dobradas e sílaba tônica. Ele erra a tônica de algumas palavras sem acento escrito. Quando você encontrar uma, é só incluí-la na lista `ANTEPENULT` do arquivo. Mais detalhes no [README da versão italiana](italian/README.md).

## Ajustes avançados (no `.env`, exigem reiniciar o bot)

| Variável | Padrão | Para que serve |
|---|---|---|
| `WHISPER_MODEL` | `Xenova/whisper-small` | Entende inglês e português. `Xenova/whisper-base.en` é ~2x mais rápido, mas só entende inglês e erra mais com sotaque. |
| `WHISPER_DEVICE` | `dml` | `dml` usa a placa de vídeo na parte pesada da transcrição. Use `cpu` se der erro. |
| `PRONUNCIATION` | `true` | Use `false` para desligar a avaliação de pronúncia. |
| `PHONEME_DEVICE` | `dml` | Igual ao `WHISPER_DEVICE`, para o modelo de pronúncia. |
| `TTS_VOICE` | `af_heart` | Voz do bot: `af_bella`, `af_nicole`, `am_michael`, `bf_emma` (britânica), `bm_george` (britânico)... |
| `TTS_SPEED` | `1` | Use `0.85` para o bot falar mais devagar. |
| `SILENCE_MS` | `1000` | Quanto silêncio indica que você terminou. Aumente se o bot te cortar enquanto você pensa. |
| `BARGE_IN` | `true` | Use `false` se o bot se interromper sozinho (acontece sem fone de ouvido). |
| `GROUP_MODE` | `false` | Liga o modo em grupo. |
| `WAKE_WORD` | `Marquinhos` | Palavra de ativação do modo em grupo. Vazio: responde a todas as falas. |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | Use `claude-sonnet-5-5` para conversas e correções melhores (cerca de 20x mais caro). |

## Velocidade medida (Ryzen 5 5600, placa de vídeo AMD)

- Transcrição (whisper-small, com a placa de vídeo): ~1,5 s numa frase curta, ~2 a 3 s numa fala de ~9 s
- Claude Haiku começa a responder: ~0,7 a 1 s
- Voz do primeiro pedaço da resposta: ~0,3 a 0,5 s
- Avaliação de pronúncia: ~0,2 a 0,5 s, em segundo plano (não atrasa a conversa)

O bot espera 1 s de silêncio para saber que você terminou. Ele começa a falar no primeiro pedaço da resposta (até a primeira vírgula ou ponto) enquanto o Claude ainda escreve o resto. A resposta começa uns 3 a 4 segundos depois que você para de falar.

O terminal mostra o tempo, quem falou e o custo de cada turno. O relatório do `/feedback` e do `/leave` termina com o custo total da conversa.

## Limitações conhecidas

- **Sotaque e idioma:** com sotaque, o Whisper às vezes marca uma frase em inglês como português. O bot confere as palavras da frase e corrige o idioma, mas frases muito curtas ainda podem sair erradas.
- **Ruído:** microfones com som de fundo geram falas vazias, que são descartadas. A supressão de ruído do Discord (Krisp) ajuda.
- **Pronúncia:** quando o áudio está ruim ou a frase é muito curta, a avaliação de pronúncia fica pouco confiável. O relatório tem instruções para ignorar esses casos.
- **Um bot, uma versão por vez:** a versão em inglês e a italiana usam o mesmo token, então não podem ficar ligadas juntas.
- **Tônica no italiano:** a versão italiana pode pôr a sílaba tônica no lugar errado em algumas palavras sem acento escrito (veja acima).

## Estrutura do projeto

| Caminho | O que é |
|---|---|
| `src/index.js` | Comandos do Discord e entrada/saída das calls. |
| `src/session.js` | Uma conversa: escuta, transcreve, pergunta ao Claude e fala a resposta (sozinho ou em grupo). |
| `src/tutor.js` | Instruções do parceiro de conversa e do relatório. |
| `src/stt.js` | Transcrição com o Whisper (inglês ou português). |
| `src/tts.js` | Voz com o Kokoro. |
| `src/pronunciation.js` | Avaliação de pronúncia (modelo de fonemas). |
| `src/wakeword.js` | Reconhecimento da palavra de ativação ("Marquinhos"). |
| `src/settings.js`, `src/config.js` | Configurações (`.env` e `settings.json`). |
| `src/audio.js`, `src/cost.js` | Conversão de áudio e cálculo do custo. |
| `italian/` | Versão em italiano: mesma estrutura do `src/`, mais o `italian/src/g2p.js` (conversor de texto italiano em sons). |
| `transcrever_audio.py` | Programa separado para transcrever arquivos de áudio (veja abaixo). |

## Extra: transcritor de arquivos de áudio

`Transcrever Audio.bat` abre um programa (Python + Tkinter) para transcrever arquivos de áudio com o Whisper, útil para estudar com podcasts e vídeos. Ele tem dois motores:

- **CPU (faster-whisper):** precisa de `pip install faster-whisper`.
- **GPU (whisper.cpp + Vulkan):** usa a placa de vídeo. Precisa do [whisper.cpp](https://github.com/ggml-org/whisper.cpp) compilado com Vulkan na pasta `whisper.cpp/`, que não vem neste repositório por ser grande. O programa procura o `whisper.cpp/build/bin/Release/whisper-cli.exe`.
