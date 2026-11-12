/**
 * OneBot 本地 TTS 合成到文件单测（WAV 头、未就绪降级、推理失败）
 * @jest-environment node
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { synthesizeToWavFile } from '../onebotTtsSynth'

// info 测试输出目录
let outDir = ''

// info 每个用例使用独立临时目录
beforeEach(() => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onebot-tts-test-'))
})

// info 清理临时目录
afterEach(() => {
  fs.rmSync(outDir, { recursive: true, force: true })
})

describe('synthesizeToWavFile 成功路径', () => {
  it('写出合法 WAV 文件并返回路径', async () => {
    const samples = new Float32Array([0, 0.5, -0.5])
    const pipeline = jest.fn().mockResolvedValue({
      audio: samples,
      sampling_rate: 24_000,
    })
    const loadPipeline = jest.fn().mockResolvedValue(pipeline)

    const result = await synthesizeToWavFile({
      text: '你好',
      model: 'mms-en',
      outDir,
      deps: { isReady: async () => true, loadPipeline },
    })

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(path.basename(result.filePath)).toMatch(/^onebot-tts-.+\.wav$/)
    expect(fs.existsSync(result.filePath)).toBe(true)
    const wav = await fs.promises.readFile(result.filePath)
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE')
    expect(wav.readUInt32LE(24)).toBe(24_000)
    expect(wav.readUInt16LE(34)).toBe(16)
    expect(wav.readUInt32LE(40)).toBe(samples.length * 2)
    expect(wav.length).toBe(44 + samples.length * 2)
    expect(pipeline).toHaveBeenCalledWith('你好', {})
  })

  it('GPT-SoVITS 指定音色时透传 voice', async () => {
    const pipeline = jest.fn().mockResolvedValue({
      audio: new Float32Array([0.1]),
      sampling_rate: 24_000,
    })

    await synthesizeToWavFile({
      text: '音色',
      model: 'gptsovits',
      voice: 'zf_xiaobei',
      outDir,
      deps: { isReady: async () => true, loadPipeline: jest.fn().mockResolvedValue(pipeline) },
    })

    expect(pipeline).toHaveBeenCalledWith('音色', { voice: 'zf_xiaobei' })
  })

  it('输出目录不存在时自动递归创建', async () => {
    const nested = path.join(outDir, 'nested', 'deep')
    const pipeline = jest.fn().mockResolvedValue({
      audio: new Float32Array([0.2]),
      sampling_rate: 24_000,
    })

    const result = await synthesizeToWavFile({
      text: '建目录',
      model: 'mms-en',
      outDir: nested,
      deps: { isReady: async () => true, loadPipeline: jest.fn().mockResolvedValue(pipeline) },
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(fs.existsSync(result.filePath)).toBe(true)
    }
  })
})

describe('synthesizeToWavFile 降级路径', () => {
  it('模型未就绪返回失败且不加载 pipeline、不写文件', async () => {
    const loadPipeline = jest.fn()

    const result = await synthesizeToWavFile({
      text: '未就绪',
      model: 'mms-en',
      outDir,
      deps: { isReady: async () => false, loadPipeline },
    })

    expect(result).toEqual({ ok: false, reason: '本地语音模型未下载' })
    expect(loadPipeline).not.toHaveBeenCalled()
    expect(fs.readdirSync(outDir)).toHaveLength(0)
  })

  it('pipeline 抛错返回失败而不是抛出', async () => {
    const pipeline = jest.fn().mockRejectedValue(new Error('boom'))
    const loadPipeline = jest.fn().mockResolvedValue(pipeline)

    const result = await synthesizeToWavFile({
      text: '失败',
      model: 'mms-en',
      outDir,
      deps: { isReady: async () => true, loadPipeline },
    })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toContain('boom')
    }
    expect(fs.readdirSync(outDir)).toHaveLength(0)
  })

  it('pipeline 返回无法识别结果时返回失败', async () => {
    const pipeline = jest.fn().mockResolvedValue({ foo: 1 })

    const result = await synthesizeToWavFile({
      text: '格式错误',
      model: 'mms-en',
      outDir,
      deps: { isReady: async () => true, loadPipeline: jest.fn().mockResolvedValue(pipeline) },
    })

    expect(result.ok).toBe(false)
  })
})
