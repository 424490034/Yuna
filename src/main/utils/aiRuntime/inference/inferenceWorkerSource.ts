import { l2normalize } from './pooling'
import { workerResumableFetchFactory } from './resilientDownload'
import { inferenceWorkerProxySource } from './inferenceWorkerProxy'
import { createSocksProxyDispatcher } from './socksProxyDispatcher'

// 推理 Worker 源码
// 以 eval'd worker_threads 源码字符串形式运行

export const inferenceWorkerSource = `
const { parentPort } = require('node:worker_threads')

// info esbuild keepNames 辅助垫片：工厂 toString 产物含 __name 调用，eval 环境需先定义
if (typeof globalThis.__name !== 'function') {
  globalThis.__name = (fn) => fn
}

let cacheDir = null
let appPath = null
let transformers = null
let ppu = null
let resumableFetch = null
const pipelines = new Map()
const paddleServices = new Map()

const createWorkerResumableFetch = ${workerResumableFetchFactory.toString()}

const createSocksProxyDispatcher = ${createSocksProxyDispatcher.toString()}

${inferenceWorkerProxySource}

const l2normalize = ${l2normalize.toString()}

function getTransformers() {
  if (!transformers) {
    const { createRequire } = require('node:module')
    const projectRequire = createRequire((appPath || process.cwd()) + '/')
    transformers = projectRequire('@huggingface/transformers')
  }
  return transformers
}

async function getPpu() {
  if (!ppu) {
    const { createRequire } = require('node:module')
    const { pathToFileURL } = require('node:url')
    const projectRequire = createRequire((appPath || process.cwd()) + '/')
    const entry = projectRequire.resolve('ppu-paddle-ocr')
    ppu = await import(pathToFileURL(entry).href)
  }
  return ppu
}

function pipelineKey(repo, dtype, source) {
  return repo + '|' + dtype + '|' + source.remoteHost
}

function getPipeline(id, repo, dtype, source, withProgress) {
  const key = pipelineKey(repo, dtype, source)
  let promise = pipelines.get(key)
  if (!promise) {
    promise = (async () => {
      const { pipeline, env } = getTransformers()
      env.allowRemoteModels = false
      if (cacheDir) {
        env.cacheDir = cacheDir
        // info 可续传 fetch：自动重试 + Range 断点续传，边车存于缓存目录 .resume
        if (!resumableFetch) resumableFetch = createWorkerResumableFetch()
        env.fetch = resumableFetch(require('node:path').join(cacheDir, '.resume'), workerFetchImpl)
      }
      env.remoteHost = source.remoteHost
      env.remotePathTemplate = source.remotePathTemplate
      const options = { dtype, device: 'cpu', revision: source.revision }
      if (withProgress) {
        options.progress_callback = (p) => {
          parentPort.postMessage({
            type: 'progress',
            id,
            status: p.status,
            file: p.file,
            loaded: p.loaded,
            total: p.total,
            progress: p.progress
          })
        }
      }
      return pipeline('feature-extraction', repo, options)
    })()
    pipelines.set(key, promise)
    promise.catch(() => pipelines.delete(key))
  }
  return promise
}

async function handleEmbed(msg) {
  const extractor = await getPipeline(msg.id, msg.modelRepo, msg.dtype, msg.source, false)
  const vectors = []
  for (const text of msg.texts) {
    const output = await extractor(text, { pooling: 'none', normalize: false })
    const seq = output.dims[1]
    const tokens = output.tolist()[0]
    vectors.push(l2normalize(tokens[seq - 1]))
  }
  parentPort.postMessage({ type: 'result', id: msg.id, embeddings: vectors })
}

async function handleLoad(msg) {
  await getPipeline(msg.id, msg.modelRepo, msg.dtype, msg.source, true)
  parentPort.postMessage({ type: 'result', id: msg.id, embeddings: null })
}

async function handleCountTokens(msg) {
  const extractor = await getPipeline(msg.id, msg.modelRepo, msg.dtype, msg.source, false)
  const tokenCounts = msg.texts.map((text) => extractor.tokenizer.encode(text, { add_special_tokens: true }).length)
  parentPort.postMessage({ type: 'result', id: msg.id, tokenCounts })
}

function ocrKey(paths) {
  return paths.detection + '|' + paths.recognition + '|' + paths.charactersDictionary
}

function getPaddleService(modelPaths) {
  const key = ocrKey(modelPaths)
  let promise = paddleServices.get(key)
  if (!promise) {
    promise = (async () => {
      const { PaddleOcrService } = await getPpu()
      const service = new PaddleOcrService({
        model: {
          detection: modelPaths.detection,
          recognition: modelPaths.recognition,
          charactersDictionary: modelPaths.charactersDictionary
        },
        session: { executionProviders: ['cpu'] }
      })
      await service.initialize()
      return service
    })()
    paddleServices.set(key, promise)
    promise.catch(() => paddleServices.delete(key))
  }
  return promise
}

async function handleOcr(msg) {
  const fs = require('node:fs')
  const service = await getPaddleService(msg.modelPaths)
  const buffer = fs.readFileSync(msg.imagePath)
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  const result = await service.recognize(arrayBuffer)
  const lines = []
  if (Array.isArray(result.lines)) {
    for (const entry of result.lines) {
      const items = Array.isArray(entry) ? entry : [entry]
      for (const item of items) {
        if (!item || typeof item.text !== 'string' || !item.box) continue
        const box = item.box
        if (![box.x, box.y, box.width, box.height].every((n) => typeof n === 'number' && Number.isFinite(n))) continue
        lines.push({
          text: item.text,
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          confidence: typeof item.confidence === 'number' ? item.confidence : undefined,
        })
      }
    }
  }
  parentPort.postMessage({ type: 'result', id: msg.id, text: result.text, lines })
}

// 语音转写管线缓存（按仓库 + 模型目录复用）
const asrPipelines = new Map()

function asrKey(repo, modelsDir) {
  return repo + '|' + modelsDir
}

function getAsrPipeline(repo, modelsDir) {
  const key = asrKey(repo, modelsDir)
  let promise = asrPipelines.get(key)
  if (!promise) {
    promise = (async () => {
      const { pipeline, env } = getTransformers()
      // info 模型已就绪，禁止远程下载，离线缓存缺失时直接报错由上层回退
      env.allowRemoteModels = false
      env.cacheDir = modelsDir
      return pipeline('automatic-speech-recognition', repo, {
        dtype: 'q8',
        cache_dir: modelsDir,
      })
    })()
    asrPipelines.set(key, promise)
    promise.catch(() => asrPipelines.delete(key))
  }
  return promise
}

function extractAsrText(result) {
  if (Array.isArray(result)) {
    return result.map((item) => extractAsrText(item)).join(' ').trim()
  }
  if (result && typeof result === 'object' && typeof result.text === 'string') {
    return result.text
  }
  return ''
}

async function handleStt(msg) {
  const pipeline = await getAsrPipeline(msg.modelRepo, msg.modelsDir)
  const options = { task: 'transcribe', chunk_length_s: 30 }
  if (msg.language) {
    options.language = msg.language
  }
  const result = await pipeline(msg.audio, options)
  parentPort.postMessage({ type: 'result', id: msg.id, text: extractAsrText(result) })
}

parentPort.on('message', (msg) => {
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'init') {
    cacheDir = msg.cacheDir
    appPath = msg.appPath
    configureInferenceWorkerProxy(msg.proxy)
    if (msg.onnxRuntimeBindingPath) process.env.YUAN_ONNXRUNTIME_BINDING_PATH = msg.onnxRuntimeBindingPath
    return
  }
  const run =
    msg.type === 'embedding.embed'
      ? handleEmbed
      : msg.type === 'embedding.load'
        ? handleLoad
        : msg.type === 'embedding.countTokens'
          ? handleCountTokens
          : msg.type === 'ocr.recognize'
            ? handleOcr
            : msg.type === 'stt.transcribe'
              ? handleStt
              : null
  if (!run) {
    parentPort.postMessage({ type: 'error', id: msg.id, message: 'unknown message type: ' + msg.type })
    return
  }
  run(msg).catch((err) => {
    parentPort.postMessage({ type: 'error', id: msg.id, message: err && err.message ? err.message : String(err) })
  })
})
`