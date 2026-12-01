// Sobe o WebP e o Ogg como dois arquivos e liga os dois numa mensagem só:
//   Message.audioStickerMessage (134) > FutureProofMessage.message > Message.stickerMessage
//     > StickerMessage.audioMessage (26)
// Sem som, cai na figurinha comum.

import { generateMessageIDV2, jidNormalizedUser, prepareWAMessageMedia } from '@whiskeysockets/baileys'
import pino from 'pino'
import { habilitarFigurinhaComSom } from './protobuf-figurinha-som.js'

const silencioso = pino({ level: 'silent' })

export function montarMensagem(stickerMessage, audioMessage) {
  if (!audioMessage) return { stickerMessage }
  stickerMessage.audioMessage = audioMessage
  return { audioStickerMessage: { message: { stickerMessage } } }
}

export function destinoPadrao(sock) {
  return jidNormalizedUser(sock.user.id)
}

export function jidDoNumero(numero) {
  const digitos = String(numero).replace(/\D/g, '')
  if (digitos.length < 10) throw new Error(`número inválido: ${numero} (use DDI + DDD + número, ex.: 5511999998888)`)
  return `${digitos}@s.whatsapp.net`
}

export async function enviarFigurinha(sock, destino, { webp, som }) {
  habilitarFigurinhaComSom()
  const opcoes = { upload: sock.waUploadToServer, logger: silencioso }

  console.log('[3/4] subindo a imagem e o som...')
  const { stickerMessage } = await prepareWAMessageMedia({ sticker: webp.buffer }, opcoes)
  stickerMessage.isAnimated = webp.animada
  stickerMessage.width = webp.lado
  stickerMessage.height = webp.lado

  let audioMessage = null
  if (som) {
    ;({ audioMessage } = await prepareWAMessageMedia(
      { audio: som.buffer, seconds: som.segundos, ptt: false },
      opcoes,
    ))
  }

  const mensagem = montarMensagem(stickerMessage, audioMessage)
  const messageId = generateMessageIDV2(sock.user.id)
  console.log(`[4/4] enviando para ${destino}...`)
  await sock.relayMessage(destino, mensagem, { messageId })
  return { messageId, comSom: Boolean(audioMessage) }
}
