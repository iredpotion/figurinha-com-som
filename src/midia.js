// Converte vídeo, GIF ou imagem no par que forma a figurinha com som:
//   - WebP 512x512 (animado quando a entrada tem movimento), com o EXIF de pacote do WhatsApp;
//   - Ogg Opus mono 32 kbps, o mesmo formato da mensagem de voz.
// O FFmpeg do Homebrew vem sem libwebp, então os quadros saem em PNG e o
// img2webp (pacote webp) monta a animação.

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MAX_VIDEO_SEG = 10
const MAX_AUDIO_SEG = 9.9
const MAX_WEBP_BYTES = 1_000_000

// Do maior para o menor; diminuir o quadro com qualidade alta fica melhor que 512 borrado.
const ESCADA_WEBP = [
  [512, 60, 15],
  [384, 60, 15],
  [320, 60, 15],
  [384, 45, 12],
  [320, 45, 12],
  [256, 45, 10],
  [320, 30, 10],
  [256, 30, 8],
  [256, 20, 8],
]

const EXTENSOES_IMAGEM = new Set(['.png', '.jpg', '.jpeg', '.webp', '.heic', '.bmp'])

function rodar(bin, args, timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${bin} falhou: ${(stderr || err.message || '').trim()}`))
      else resolve(stdout)
    })
  })
}

export async function examinar(arquivo) {
  const saida = await rodar('ffprobe', [
    '-v', 'error',
    '-show_entries', 'stream=codec_type',
    '-show_entries', 'format=duration',
    '-of', 'json',
    arquivo,
  ])
  const json = JSON.parse(saida)
  const streams = json.streams || []
  return {
    temAudio: streams.some((s) => s.codec_type === 'audio'),
    duracao: parseFloat(json.format?.duration || '0') || 0,
  }
}

function exifDoPacote({ pacote, autor }) {
  // Cabeçalho TIFF de 22 bytes usado pelo WhatsApp; bytes 14..17 guardam o tamanho do JSON.
  const cabecalho = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ])
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': 'figurinha-com-som',
    'sticker-pack-name': pacote,
    'sticker-pack-publisher': autor,
    emojis: [''],
  }), 'utf8')
  cabecalho.writeUInt32LE(json.length, 14)
  return Buffer.concat([cabecalho, json])
}

function ehImagemParada(arquivo) {
  return EXTENSOES_IMAGEM.has(path.extname(arquivo).toLowerCase())
}

async function gerarWebp(entrada, pasta, { pacote, autor }) {
  const parada = ehImagemParada(entrada)
  const exif = path.join(pasta, 'pacote.exif')
  fs.writeFileSync(exif, exifDoPacote({ pacote, autor }))

  for (const [lado, qualidade, fps] of ESCADA_WEBP) {
    const quadros = path.join(pasta, `q${lado}-${qualidade}-${fps}`)
    fs.mkdirSync(quadros, { recursive: true })
    const filtro = `scale=${lado}:${lado}:force_original_aspect_ratio=increase,crop=${lado}:${lado}`

    await rodar('ffmpeg', [
      '-y', '-v', 'error',
      ...(parada ? [] : ['-t', String(MAX_VIDEO_SEG)]),
      '-i', entrada,
      '-vf', parada ? filtro : `fps=${fps},${filtro}`,
      ...(parada ? ['-frames:v', '1'] : []),
      path.join(quadros, '%04d.png'),
    ])

    const pngs = fs.readdirSync(quadros).filter((f) => f.endsWith('.png')).sort()
      .map((f) => path.join(quadros, f))
    if (pngs.length === 0) throw new Error('o FFmpeg não extraiu nenhum quadro da entrada')

    const semExif = path.join(pasta, `sem-exif-${lado}-${qualidade}-${fps}.webp`)
    const animada = pngs.length > 1
    if (animada) {
      await rodar('img2webp', [
        '-loop', '0', '-lossy', '-q', String(qualidade), '-m', '4',
        '-d', String(Math.round(1000 / fps)),
        ...pngs,
        '-o', semExif,
      ])
    } else {
      await rodar('cwebp', ['-quiet', '-q', String(qualidade), pngs[0], '-o', semExif])
    }

    const final = path.join(pasta, `figurinha-${lado}.webp`)
    await rodar('webpmux', ['-set', 'exif', exif, semExif, '-o', final])

    const buffer = fs.readFileSync(final)
    if (buffer.length <= MAX_WEBP_BYTES) {
      return { buffer, lado, qualidade, fps, animada, quadros: pngs.length }
    }
  }
  throw new Error(`o WebP passou de ${MAX_WEBP_BYTES} bytes mesmo no menor degrau; use um trecho mais curto`)
}

async function gerarOpus(fonteAudio, pasta) {
  // Duas passadas: estéreo 64k e depois mono 32k. Em uma passada só, o celular
  // costuma mostrar "não foi possível tocar o som da figurinha".
  const intermediario = path.join(pasta, 'passo1.ogg')
  const final = path.join(pasta, 'som.ogg')
  await rodar('ffmpeg', [
    '-y', '-v', 'error', '-i', fonteAudio, '-vn',
    '-t', String(MAX_AUDIO_SEG),
    '-c:a', 'libopus', '-b:a', '64k', intermediario,
  ])
  await rodar('ffmpeg', [
    '-y', '-v', 'error', '-i', intermediario,
    '-ac', '1', '-c:a', 'libopus', '-b:a', '32k', final,
  ])
  const { duracao } = await examinar(final)
  return { buffer: fs.readFileSync(final), segundos: Math.max(1, Math.round(duracao)) }
}

/**
 * entrada: vídeo, GIF ou imagem. audio (opcional): arquivo de som que substitui o da entrada.
 * Devolve o WebP, o Ogg (ou null quando não há som) e a pasta temporária, que quem chama apaga.
 */
export async function montarFigurinha({ entrada, audio, pacote = 'Figurinhas com som', autor = '' }) {
  if (!fs.existsSync(entrada)) throw new Error(`arquivo não encontrado: ${entrada}`)
  if (audio && !fs.existsSync(audio)) throw new Error(`arquivo de áudio não encontrado: ${audio}`)

  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'figurinha-som-'))
  const webp = await gerarWebp(entrada, pasta, { pacote, autor })

  let fonteAudio = audio || null
  if (!fonteAudio && !ehImagemParada(entrada)) {
    const { temAudio } = await examinar(entrada)
    if (temAudio) fonteAudio = entrada
  }
  const som = fonteAudio ? await gerarOpus(fonteAudio, pasta) : null

  return { webp, som, pasta }
}
