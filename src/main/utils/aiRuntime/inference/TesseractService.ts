import { Worker } from 'node:worker_threads'

import { app } from 'electron'

// Tesseract Worker 源码
const tesseractWorkerSource = `
const { parentPort } = require('node:worker_threads')

let Tesseract = null
let worker = null

async function getTesseract() {
  if (!Tesseract) {
    const { createRequire } = require('node:module')
    const projectRequire = createRequire((require('path').join(appPath, 'package.json')))
    Tesseract = projectRequire('tesseract.js')
  }
  return Tesseract
}

let appPath = null

parentPort.on('message', async (msg) => {
  if (msg.type === 'init') {
    appPath = msg.appPath
    return
  }
  if (msg.type === 'recognize') {
    try {
      const Tesseract = await getTesseract()
      worker = await Tesseract.createWorker(msg.langs || 'eng')
      const { data } = await worker.recognize(msg.imagePath)
      await worker.terminate()
      worker = null
      parentPort.postMessage({ type: 'result', id: msg.id, text: data.text })
    } catch (err) {
      if (worker) { try { await worker.terminate() } catch {} }
      worker = null
      parentPort.postMessage({ type: 'error', id: msg.id, message: err.message })
    }
    return
  }
})
`

/**
 * Tesseract OCR 服务
 * 在独立 Worker 中运行 tesseract.js 进行图片文字识别
 * 支持多语言包下载和识别
 */
class TesseractService {
  private worker: Worker | null = null
  private idSeq = 0

  // 获取 Worker 实例
  private ensureWorker(): Worker {
    if (this.worker) return this.worker
    this.worker = new Worker(tesseractWorkerSource, { eval: true })
    this.worker.unref()
    this.worker.postMessage({ type: 'init', appPath: app.getAppPath() })
    return this.worker
  }

  // 对图片进行 OCR 识别
  async recognize(imagePath: string, langs = 'eng', signal?: AbortSignal): Promise<{ text: string }> {
    const worker = this.ensureWorker()
    const id = String(++this.idSeq)

    return new Promise((resolve, reject) => {
      const onMessage = (msg: { type: string; id: string; text?: string; message?: string }) => {
        if (msg.id !== id) return
        cleanup()
        if (msg.type === 'result') {
          resolve({ text: msg.text ?? '' })
        } else if (msg.type === 'error') {
          reject(new Error(msg.message ?? 'tesseract recognition failed'))
        }
      }
      const cleanup = () => {
        worker.removeListener('message', onMessage)
        signal?.removeEventListener('abort', onAbort)
      }
      const onAbort = () => {
        cleanup()
        reject(new Error('tesseract recognition aborted'))
      }
      worker.on('message', onMessage)
      signal?.addEventListener('abort', onAbort, { once: true })
      worker.postMessage({ type: 'recognize', id, imagePath, langs })
    })
  }

  // 终止 Worker
  async terminate(): Promise<void> {
    if (!this.worker) return
    const w = this.worker
    this.worker = null
    await w.terminate()
  }
}

export const tesseractService = new TesseractService()