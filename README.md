# figurinha-com-som

Envia figurinha com som no WhatsApp a partir de um vídeo, GIF ou imagem.

O script entra na conta como aparelho conectado (Baileys), sobe uma imagem WebP de 512x512 e um áudio Ogg Opus,
e liga os dois numa mensagem de figurinha com som. Ele não escuta mensagens: abre a conexão, envia e fecha.

## Requisitos

- Node.js 20 ou mais novo
- FFmpeg com libopus e o pacote webp (`img2webp`, `cwebp`, `webpmux`)

No Mac: `brew install ffmpeg webp`

## Instalação

```
npm install
npm test
```

O teste confere a montagem da mensagem sem conectar em nada.

## Uso

Conectar a conta (uma vez):

```
node figurinha.js entrar --codigo 5518999999999
```

Aparece um código de 8 letras. No celular: Aparelhos conectados > Conectar um aparelho >
Conectar com número de telefone, e digite o código. Deixe o WhatsApp aberto até o script dizer "Pronto".
Sem `--codigo`, aparece um QR no terminal.

Ver como fica, sem enviar:

```
node figurinha.js previa video.mp4
```

Enviar para a conversa com você mesmo:

```
node figurinha.js enviar video.mp4
```

Opções do envio:

- `--audio som.mp3` usa outro som no lugar do som do vídeo (serve também para foto com áudio)
- `--para 5518999999999` envia para outro número

O mais seguro é enviar para você mesmo, favoritar a figurinha no celular e mandar pelo app.

## Limites

- vídeo: até 10 s; som: até 9,9 s
- a imagem é cortada no centro para ficar quadrada
- WebP de até 1 MB; se passar, o script reduz tamanho e qualidade sozinho

## Cuidados

- Não é a API oficial do WhatsApp. O número pode ser bloqueado; use com moderação e nunca para envio em massa.
- A pasta `sessao/` é a credencial da conta. Ela fica fora do git e não deve ser copiada nem compartilhada.
- Para desligar: desconecte o aparelho "Chrome" em Aparelhos conectados e apague a pasta `sessao/`.

## Como funciona

A Baileys 7.0.0 não tem os dois campos do protobuf da figurinha com som:

- `Message.audioStickerMessage` (campo 134, FutureProofMessage)
- `StickerMessage.audioMessage` (campo 26, AudioMessage)

`src/protobuf-figurinha-som.js` acrescenta os dois em tempo de execução, envolvendo os codificadores gerados,
sem alterar `node_modules`.

Detalhes que já deram problema:

- o pareamento por código só funciona com o aparelho identificado como Chrome;
- o áudio é convertido em duas passadas (estéreo 64k e depois mono 32k), senão o celular não toca;
- a sessão é gravada de forma atômica e o script espera a gravação antes de fechar;
- a sincronização inicial não pode ser desligada, porque o envio depende dela.
