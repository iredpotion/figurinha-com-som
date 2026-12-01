// A Baileys 7.0.0 não conhece a figurinha com som. Faltam dois campos no protobuf:
//   Message.audioStickerMessage = 134   (FutureProofMessage, que embrulha um Message)
//   StickerMessage.audioMessage  = 26   (AudioMessage)
// Em vez de reescrever o código gerado em node_modules, os dois codificadores
// são envolvidos em tempo de execução: o original grava os campos que conhece
// e o envoltório acrescenta o campo que falta no fim da mesma mensagem.
// O código gerado chama os codificadores aninhados pela propriedade
// (t.proto.Message.StickerMessage.encode), então o envoltório vale também
// dentro de deviceSentMessage e de FutureProofMessage.

import { proto } from '@whiskeysockets/baileys'

const CAMPO_FIGURINHA_COM_SOM = 134
const CAMPO_AUDIO_NA_FIGURINHA = 26
const TIPO_COM_TAMANHO = 2

let aplicado = false

export function habilitarFigurinhaComSom() {
  if (aplicado) return
  aplicado = true

  const codificarMensagem = proto.Message.encode
  proto.Message.encode = function (m, w) {
    const writer = codificarMensagem.call(this, m, w)
    if (m && m.audioStickerMessage != null) {
      proto.Message.FutureProofMessage.encode(
        m.audioStickerMessage,
        writer.uint32((CAMPO_FIGURINHA_COM_SOM << 3) | TIPO_COM_TAMANHO).fork(),
      ).ldelim()
    }
    return writer
  }

  const codificarFigurinha = proto.Message.StickerMessage.encode
  proto.Message.StickerMessage.encode = function (m, w) {
    const writer = codificarFigurinha.call(this, m, w)
    if (m && m.audioMessage != null) {
      proto.Message.AudioMessage.encode(
        m.audioMessage,
        writer.uint32((CAMPO_AUDIO_NA_FIGURINHA << 3) | TIPO_COM_TAMANHO).fork(),
      ).ldelim()
    }
    return writer
  }
}

export const CAMPOS = { CAMPO_FIGURINHA_COM_SOM, CAMPO_AUDIO_NA_FIGURINHA }
