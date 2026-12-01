#!/usr/bin/env node
// Uso:
//   node figurinha.js entrar                       conecta a conta pelo QR (uma vez)
//   node figurinha.js entrar --codigo 5511999998888  conecta por código de 8 letras
//   node figurinha.js enviar <arquivo> [--audio som.mp3] [--para 5511999998888]
//   node figurinha.js previa <arquivo> [--audio som.mp3]   só converte, sem conectar
// Sem --para, a figurinha vai para a conversa com você mesmo.

import fs from 'node:fs'
import path from 'node:path'
import { aguardarSincronizacaoInicial, conectar, desconectar } from './src/conexao.js'
import { destinoPadrao, enviarFigurinha, jidDoNumero } from './src/envio.js'
import { montarFigurinha } from './src/midia.js'

function lerArgs(argv) {
  const [comando, ...resto] = argv
  const opcoes = { posicionais: [] }
  for (let i = 0; i < resto.length; i++) {
    const a = resto[i]
    if (a.startsWith('--')) opcoes[a.slice(2)] = resto[++i]
    else opcoes.posicionais.push(a)
  }
  return { comando, opcoes }
}

function descrever({ webp, som }) {
  const tipo = webp.animada ? `animada, ${webp.quadros} quadros a ${webp.fps} fps` : 'parada'
  console.log(`Imagem: ${webp.lado}x${webp.lado}, ${tipo}, ${(webp.buffer.length / 1024).toFixed(0)} KB`)
  console.log(som ? `Som: ${som.segundos} s, ${(som.buffer.length / 1024).toFixed(0)} KB` : 'Som: nenhum (vai como figurinha comum)')
}

async function main() {
  const { comando, opcoes } = lerArgs(process.argv.slice(2))

  if (comando === 'entrar') {
    const sock = await conectar({ numeroParaCodigo: opcoes.codigo?.replace(/\D/g, '') })
    console.log(`Conectado como ${destinoPadrao(sock)}. Esperando a sincronização inicial (até 30 s)...`)
    await aguardarSincronizacaoInicial(sock)
    await desconectar(sock)
    console.log('Pronto. Sessão salva em ./sessao.')
    return
  }

  if (comando === 'previa' || comando === 'enviar') {
    const entrada = opcoes.posicionais[0]
    if (!entrada) throw new Error(`informe o arquivo: node figurinha.js ${comando} <video|gif|imagem>`)
    const figurinha = await montarFigurinha({ entrada: path.resolve(entrada), audio: opcoes.audio && path.resolve(opcoes.audio) })
    try {
      descrever(figurinha)
      if (comando === 'previa') {
        const saida = path.resolve('previa')
        fs.mkdirSync(saida, { recursive: true })
        fs.writeFileSync(path.join(saida, 'figurinha.webp'), figurinha.webp.buffer)
        if (figurinha.som) fs.writeFileSync(path.join(saida, 'som.ogg'), figurinha.som.buffer)
        console.log(`Prévia salva em ${saida}`)
        return
      }

      console.log('[1/4] conectando...')
      const sock = await conectar({ exigirSessao: true })
      console.log('[2/4] conectado')
      try {
        const destino = opcoes.para ? jidDoNumero(opcoes.para) : destinoPadrao(sock)
        const { messageId, comSom } = await enviarFigurinha(sock, destino, figurinha)
        console.log(`Enviada ${comSom ? 'com som' : 'sem som'} para ${destino} (id ${messageId}).`)
        // Dá tempo ao socket de terminar o envio antes de fechar.
        await new Promise((r) => setTimeout(r, 3000))
      } finally {
        await desconectar(sock)
      }
    } finally {
      fs.rmSync(figurinha.pasta, { recursive: true, force: true })
    }
    return
  }

  console.log('Comandos: entrar | previa <arquivo> | enviar <arquivo> [--audio arquivo] [--para numero]')
  process.exitCode = 1
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => {
    console.error(`Erro: ${err.message}`)
    process.exit(1)
  })
