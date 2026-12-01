// Teste sem rede: confere que a mensagem codificada tem o aninhamento
// 134 > 1 > 26 > 26, que o envio para você mesmo (deviceSentMessage) mantém
// o mesmo aninhamento, e que a figurinha sem som não ganha o campo 134.

import assert from 'node:assert/strict'
import protobuf from 'protobufjs/minimal.js'
import { proto } from '@whiskeysockets/baileys'
import { habilitarFigurinhaComSom } from './src/protobuf-figurinha-som.js'
import { montarMensagem } from './src/envio.js'

habilitarFigurinhaComSom()

function campos(bytes) {
  const r = protobuf.Reader.create(bytes)
  const lista = []
  while (r.pos < r.len) {
    const tag = r.uint32()
    const numero = tag >>> 3
    const tipo = tag & 7
    if (tipo === 2) lista.push({ numero, valor: r.bytes() })
    else { r.skipType(tipo); lista.push({ numero }) }
  }
  return lista
}
const campo = (bytes, n) => campos(bytes).find((c) => c.numero === n)?.valor

const sticker = () => proto.Message.StickerMessage.fromObject({
  url: 'https://exemplo/figurinha', mimetype: 'image/webp', isAnimated: true, width: 512, height: 512,
})
const audio = proto.Message.AudioMessage.fromObject({
  url: 'https://exemplo/som', mimetype: 'audio/ogg; codecs=opus', seconds: 3, ptt: false,
})

// 1. Com som
const comSom = proto.Message.encode(montarMensagem(sticker(), audio)).finish()
const futureProof = campo(comSom, 134)
assert.ok(futureProof, 'falta o campo 134 (audioStickerMessage)')
const interna = campo(futureProof, 1)
assert.ok(interna, 'falta FutureProofMessage.message')
const figurinha = campo(interna, 26)
assert.ok(figurinha, 'falta Message.stickerMessage')
const som = campo(figurinha, 26)
assert.ok(som, 'falta StickerMessage.audioMessage (26)')
const somDecodificado = proto.Message.AudioMessage.decode(som)
assert.equal(somDecodificado.url, 'https://exemplo/som')
assert.equal(somDecodificado.seconds, 3)
assert.equal(proto.Message.StickerMessage.decode(figurinha).url, 'https://exemplo/figurinha')
assert.equal(campo(comSom, 26), undefined, 'stickerMessage não deve ficar no nível de fora')
console.log('ok  com som: 134 > 1 > 26 > 26')

// 2. Envio para você mesmo passa por deviceSentMessage (campo 31 > 2)
const paraMim = proto.Message.encode({
  deviceSentMessage: { destinationJid: '5511999998888@s.whatsapp.net', message: montarMensagem(sticker(), audio) },
}).finish()
const dsm = campo(paraMim, 31)
assert.ok(dsm, 'falta deviceSentMessage')
const dentro = campo(dsm, 2)
assert.ok(campo(campo(campo(campo(dentro, 134), 1), 26), 26), 'o som se perdeu dentro de deviceSentMessage')
console.log('ok  para você mesmo: 31 > 2 > 134 > 1 > 26 > 26')

// 3. Sem som: figurinha comum, sem o campo 134
const semSom = proto.Message.encode(montarMensagem(sticker(), null)).finish()
assert.equal(campo(semSom, 134), undefined)
assert.ok(campo(semSom, 26))
assert.equal(campo(campo(semSom, 26), 26), undefined)
console.log('ok  sem som: figurinha comum (26), sem 134')
