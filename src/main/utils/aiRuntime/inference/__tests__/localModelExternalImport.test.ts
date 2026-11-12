/**
 * localModelExternalImport.test — 四类本地模型外部目录登记
 * @jest-environment node
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 路径与登记替身 */
const mockState: {
  root: string
  paths: Record<string, string>
} = { root: '', paths: {} }

jest.mock('../localModelPaths', () => {
  const nodeFs = jest.requireActual<typeof import('node:fs')>('node:fs')
  const nodeOs = jest.requireActual<typeof import('node:os')>('node:os')
  const nodePath = jest.requireActual<typeof import('node:path')>('node:path')
  const root = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'external-import-'))
  mockState.root = root
  return {
    EMBEDDING_MODELS_DIR: nodePath.join(root, 'embedding'),
    OCR_MODELS_DIR: nodePath.join(root, 'ocr'),
    STT_MODELS_DIR: nodePath.join(root, 'stt'),
    TTS_MODELS_DIR: nodePath.join(root, 'tts'),
  }
})

jest.mock('../localModelSettings', () => ({
  getExternalModelPath: (kind: string, key: string) => mockState.paths[`${kind}:${key}`] ?? '',
  setExternalModelPath: (kind: string, key: string, dir: string | null) => {
    if (dir) mockState.paths[`${kind}:${key}`] = dir
    else delete mockState.paths[`${kind}:${key}`]
    return {}
  },
}))

import { clearExternalModel, importExternalModel } from '../localModelExternalImport'
import { LOCAL_MODELS } from '../localModelCatalog'

/** 创建临时目录 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'external-model-src-'))
}

describe('localModelExternalImport', () => {
  beforeEach(() => {
    mockState.paths = {}
  })

  it('embedding 目录登记为链接且清除后保留原目录', async () => {
    const source = makeTempDir()
    fs.writeFileSync(path.join(source, LOCAL_MODELS.embedding.readyFile), 'x')

    const result = await importExternalModel({ kind: 'embedding', dir: source })

    expect(result.ok).toBe(true)
    const link = path.join(
      mockState.root,
      'embedding',
      ...LOCAL_MODELS.embedding.repo.split('/'),
    )
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true)
    expect(fs.existsSync(path.join(link, LOCAL_MODELS.embedding.readyFile))).toBe(true)

    expect(await clearExternalModel('embedding', LOCAL_MODELS.embedding.repo)).toBe(true)
    expect(fs.existsSync(link)).toBe(false)
    expect(fs.existsSync(path.join(source, LOCAL_MODELS.embedding.readyFile))).toBe(true)
  })

  it('缺少必需文件时拒绝登记并返回缺失项', async () => {
    const source = makeTempDir()
    const result = await importExternalModel({ kind: 'embedding', dir: source })

    expect(result.ok).toBe(false)
    expect(result.missing).toEqual([LOCAL_MODELS.embedding.readyFile])
  })

  it('STT 目录登记写入与下载服务一致的档位标记', async () => {
    const source = makeTempDir()
    fs.writeFileSync(path.join(source, 'config.json'), '{}')
    fs.writeFileSync(path.join(source, 'model.onnx'), 'x')

    const result = await importExternalModel({ kind: 'stt', tier: 'base', dir: source })

    expect(result.ok).toBe(true)
    const marker = JSON.parse(
      fs.readFileSync(path.join(mockState.root, 'stt', '.ready.json'), 'utf8'),
    ) as { modelId: string }
    expect(marker.modelId).toBe('base')
    expect(await clearExternalModel('stt', 'Xenova/whisper-base')).toBe(true)
  })

  it('OCR 目录登记成功后使用外部路径', async () => {
    const source = makeTempDir()
    const weights = LOCAL_MODELS.ocr.weights
    for (const name of [
      weights.detection.fileName,
      weights.recognition.fileName,
      LOCAL_MODELS.ocr.dictionary.fileName,
    ]) {
      fs.writeFileSync(path.join(source, name), 'x')
    }

    const result = await importExternalModel({ kind: 'ocr', dir: source })

    expect(result.ok).toBe(true)
    expect(mockState.paths['ocr:ocr']).toBe(source)
    expect(await clearExternalModel('ocr', 'ocr')).toBe(true)
    expect(fs.existsSync(path.join(source, weights.detection.fileName))).toBe(true)
  })
})
