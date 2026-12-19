# Italian Tutor: versão em italiano do bot

Versão em **italiano** do bot de conversação. Funciona igual à versão em inglês: entra na sua call, conversa com você por voz e, no fim, manda um relatório de correções (em português) no chat.

```
Você fala → Whisper (local, italiano/português) → Claude Haiku 5.5 (API) → Kokoro, voz italiana (local) → bot fala na call
                 └→ modelo de fonemas (local) → seção "Pronúncia" do relatório
```

Esta pasta usa **o mesmo bot do Discord** da versão em inglês: ela lê o `.env` da pasta de cima, então não tem nada para configurar. Ela tem o próprio `settings.json` (o `/config` do italiano não muda o do inglês) e reaproveita o `node_modules` e os modelos já baixados, então **não precisa de `npm install`**.

> ⚠️ **Ligue só um dos dois por vez** (inglês ou italiano). É o mesmo bot: com os dois ligados, os dois responderiam aos comandos. Ao iniciar, cada versão registra os comandos dela.

## O que muda em relação à versão em inglês

- **Voz:** o Kokoro tem duas vozes em italiano: `if_sara` (feminina, padrão) e `im_nicola` (masculina). Como a biblioteca kokoro-js só converte inglês em fonemas, o arquivo `src/g2p.js` converte o texto italiano usando as regras de pronúncia do italiano.
  - Limite: a sílaba tônica é a penúltima, a não ser que a palavra tenha acento escrito (*città*, *perché*) ou esteja na lista de exceções (*telefono*, *bellissimo*, *prendere*...). Algumas palavras podem sair com a tônica no lugar errado. Para corrigir uma, adicione-a à lista `ANTEPENULT` em `src/g2p.js`.
- **Transcrição:** o Whisper escolhe entre italiano e português. Por isso o modo precisa usar um modelo **multilíngue** (`Xenova/whisper-small` ou `Xenova/whisper-base`; os modelos `.en` não servem).
- **Esqueceu uma palavra?** Pergunte em português, por exemplo: *"Não lembro como fala 'na verdade' em italiano"*. O bot responde em italiano com a expressão e um exemplo.
- **Relatório:** dá atenção aos erros típicos de brasileiros no italiano: palavras do português "italianizadas", artigos e preposições, *essere* x *avere*, e na pronúncia: "tchi"/"dji", final "e"/"o" virando "i"/"u", "r" e "gli"/"gn".
- **Pronúncia:** a avaliação ignora consoantes dobradas, vogal aberta/fechada e posição da tônica, porque as regras de `g2p.js` não sabem prever essas coisas com segurança. É um guia, não substitui um professor.

## Como rodar

1. Feche a janela do bot em inglês, se estiver aberta.
2. Dê dois cliques em `italian/iniciar-bot.bat` (ou rode `npm start` dentro da pasta `italian`).

Para voltar ao inglês, feche essa janela e abra o `iniciar-bot.bat` da pasta principal.

Se quiser mudar alguma variável só no italiano (por exemplo `TTS_VOICE=im_nicola`), crie um `italian/.env` só com ela: ele tem prioridade sobre o `.env` principal.

## Como usar

Os comandos são os mesmos da versão em inglês:

| Comando | O que faz |
|---|---|
| `/join` | O bot entra na sua call e cumprimenta em italiano. Opções: `nivel` e `tema` (por exemplo "al ristorante"). |
| `/feedback` | Manda o relatório de correções até agora, sem sair da call. |
| `/leave` | Encerra a conversa e manda o relatório. |
| `/config` | Mostra ou muda as configurações. Em `voz:` aparecem Sara e Nicola. |
| `/nome` | Define como o bot fala o seu nome no modo em grupo. |

As configurações desta versão ficam em `italian/settings.json`, separadas das do inglês. Mudar a voz ou ligar o modo em grupo aqui não muda nada na versão em inglês, e vice-versa.

### Modo em grupo

Funciona igual ao do inglês (veja o [README principal](../README.md#modo-em-grupo)):

1. `/config grupo:True` (vale a partir do próximo `/join`).
2. Todos entram na call e alguém dá `/join`. O bot cumprimenta cada um pelo nome.
3. Para falar com o bot, chame-o pelo nome em qualquer parte da frase: *"Marquinhos, come stai?"* ou *"Cosa ne pensi, Marquinhos?"*.

- O bot escuta todos, mas só responde quando é chamado. O resto, inclusive a conversa entre vocês em português, fica anotado como contexto e entra no relatório.
- Depois de chamar o bot, as suas próximas falas com menos de 8 segundos de intervalo também recebem resposta, para não perder uma frase cortada por uma pausa.
- `/nome pronuncia:` ajusta como a voz italiana fala o seu nome. Se o bot estiver na call, ele pergunta na hora: *"Ciao Jean! Si pronuncia così il tuo nome?"*.
- O relatório sai separado por pessoa.
- Para trocar o nome do bot: `/config ativacao:` (o padrão é **Marquinhos**; `nenhuma` faz ele responder a todas as falas).

## Limitações

- **Sílaba tônica:** algumas palavras sem acento escrito podem sair com a tônica no lugar errado (veja acima como corrigir).
- **Vogais abertas e fechadas:** a voz não diferencia *é* de *e* fechado nem *ò* de *o* fechado quando a palavra não tem acento escrito. Isso quase nunca atrapalha a compreensão.
- **Testes:** esta versão passou nos testes com áudio gerado (a voz do bot transcrita pelo Whisper, com 90 a 100% dos sons certos), mas ainda foi pouco usada em calls de verdade. Se algo sair estranho, compare com a versão em inglês, que já foi testada em grupo.

## Arquivos

| Arquivo | O que faz |
|---|---|
| `src/g2p.js` | Novo: converte texto italiano em fonemas (para a voz e para a avaliação de pronúncia). |
| `src/tts.js` | Usa as vozes italianas do Kokoro com os fonemas do `g2p.js`. |
| `src/stt.js` | Whisper escolhendo entre italiano e português. |
| `src/tutor.js` | Instruções do parceiro de conversa e do relatório, voltadas para o italiano. |
| `src/pronunciation.js` | Compara os sons ouvidos com a pronúncia italiana esperada. |
| `src/wakeword.js` | Reconhece a palavra de ativação (igual ao do inglês). |
| Os outros | Iguais aos da versão em inglês. |
