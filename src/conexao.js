// Conecta à conta como aparelho conectado e devolve o socket quando a conexão abre.
// Não escuta mensagens: só abre, envia e fecha.
// A sessão fica em ./sessao. Essa pasta vale como a senha da conta: não copie nem compartilhe.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import makeWASocket, {
  Browsers,
  BufferJSON,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import qrcode from 'qrcode-terminal'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const PASTA_SESSAO = path.join(RAIZ, 'sessao')
const ARQUIVO_CREDS = path.join(PASTA_SESSAO, 'creds.json')

const logger = pino({ level: process.env.LOG_BAILEYS || 'silent' })

// Gravações de credencial em andamento. Fechar o processo antes delas
// terminarem deixava o creds.json pela metade e perdia a sessão.
let gravacoes = Promise.resolve()

function gravarCredsAtomico(creds) {
  gravacoes = gravacoes.then(async () => {
    const temporario = `${ARQUIVO_CREDS}.${process.pid}.tmp`
    await fs.promises.writeFile(temporario, JSON.stringify(creds, BufferJSON.replacer), { mode: 0o600 })
    await fs.promises.rename(temporario, ARQUIVO_CREDS)
  }).catch((err) => {
    console.error(`Falha ao gravar a sessão: ${err.message}`)
  })
  return gravacoes
}

export function aguardarGravacao() {
  return gravacoes
}

function sessaoRegistrada() {
  if (!fs.existsSync(ARQUIVO_CREDS)) return false
  let creds
  try {
    creds = JSON.parse(fs.readFileSync(ARQUIVO_CREDS, 'utf8'))
  } catch {
    throw new Error('o arquivo sessao/creds.json está corrompido; desconecte o aparelho no celular, apague a pasta sessao e rode "entrar" de novo')
  }
  return Boolean(creds?.me?.id)
}

/**
 * numeroParaCodigo: se informado (só dígitos, com DDI), pede código de 8 letras
 * em vez de QR. No celular: Aparelhos conectados > Conectar aparelho > Conectar com número.
 * exigirSessao: para o envio; falha na hora em vez de ficar esperando um pareamento.
 */
export function conectar({ numeroParaCodigo, exigirSessao = false } = {}) {
  fs.mkdirSync(PASTA_SESSAO, { recursive: true, mode: 0o700 })
  fs.chmodSync(PASTA_SESSAO, 0o700)

  if (exigirSessao && !sessaoRegistrada()) {
    return Promise.reject(new Error('nenhuma conta conectada; rode "node figurinha.js entrar" primeiro'))
  }

  return new Promise((resolve, reject) => {
    let tentativas = 0

    const abrir = async () => {
      tentativas += 1
      const { state } = await useMultiFileAuthState(PASTA_SESSAO)
      const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }))

      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger,
        browser: Browsers.macOS('Chrome'),
        markOnlineOnConnect: false,
        syncFullHistory: false,
        generateHighQualityLinkPreview: false,
      })
      sock.ev.on('creds.update', () => gravarCredsAtomico(state.creds))

      let codigoPedido = false
      sock.ev.on('connection.update', async (u) => {
        const { connection, lastDisconnect, qr } = u

        if (qr && !state.creds.registered) {
          if (exigirSessao) {
            sock.end(undefined)
            reject(new Error('a sessão salva não vale mais; rode "node figurinha.js entrar" de novo'))
            return
          }
          if (numeroParaCodigo && !codigoPedido) {
            codigoPedido = true
            try {
              const codigo = await sock.requestPairingCode(numeroParaCodigo)
              console.log(`\nCódigo para conectar: ${codigo.slice(0, 4)}-${codigo.slice(4)}`)
              console.log('No celular: Aparelhos conectados > Conectar aparelho > Conectar com número de telefone.\n')
            } catch (err) {
              reject(new Error(`não consegui pedir o código: ${err.message}`))
            }
          } else if (!numeroParaCodigo) {
            console.log('\nNo celular: Aparelhos conectados > Conectar aparelho, e leia o QR abaixo.\n')
            qrcode.generate(qr, { small: true })
          }
        }

        if (connection === 'open') {
          resolve(sock)
          return
        }

        if (connection === 'close') {
          const codigo = lastDisconnect?.error?.output?.statusCode
          if (codigo === DisconnectReason.loggedOut) {
            reject(new Error('a sessão foi desconectada pelo celular; apague a pasta sessao e conecte de novo'))
            return
          }
          // Depois do pareamento o WhatsApp pede para reabrir a conexão (restartRequired, 515).
          if (tentativas < 5) {
            setTimeout(abrir, 1500)
          } else {
            reject(new Error(`a conexão fechou (código ${codigo ?? 'desconhecido'})`))
          }
        }
      })
    }

    abrir().catch(reject)
  })
}

/** Espera a primeira sincronização depois do pareamento (traz o mapeamento de contas que o envio usa). */
export function aguardarSincronizacaoInicial(sock, limiteMs = 30_000) {
  return new Promise((resolve) => {
    const fim = setTimeout(resolve, limiteMs)
    sock.ev.on('messaging-history.set', ({ isLatest }) => {
      if (isLatest) {
        clearTimeout(fim)
        // Margem para gravar as chaves que chegam junto.
        setTimeout(resolve, 3000)
      }
    })
  })
}

export async function desconectar(sock) {
  await aguardarGravacao()
  // end() fecha o socket sem desconectar o aparelho; logout() desconectaria.
  try {
    sock.end(undefined)
  } catch {
    // já fechado
  }
  await aguardarGravacao()
}
