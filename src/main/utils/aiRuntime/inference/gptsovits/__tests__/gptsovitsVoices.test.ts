/**
 * gptsovitsVoices.test — 音色增删改查与权重扫描
 * @jest-environment node
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 临时数据目录 */
let dataDir = ''

jest.mock('../gptsovitsSettings', () => ({
  resolveGptSovitsDataDir: () => dataDir,
}))

import {
  addGptSovitsVoice,
  getDefaultGptSovitsVoice,
  removeGptSovitsVoice,
  scanGptSovitsWeights,
  setDefaultGptSovitsVoice,
  updateGptSovitsVoice,
} from '../gptsovitsVoices'

/** 创建临时目录 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gptsovits-voices-'))
}

/** 创建权重与参考音频 */
function makeAssets(root: string): { ckpt: string; pth: string; ref: string } {
  const ckpt = path.join(root, 'voice.ckpt')
  const pth = path.join(root, 'voice.pth')
  const ref = path.join(root, 'ref.wav')
  fs.writeFileSync(ckpt, 'ckpt')
  fs.writeFileSync(pth, 'pth')
  fs.writeFileSync(ref, 'wav')
  return { ckpt, pth, ref }
}

describe('gptsovitsVoices', () => {
  beforeEach(() => {
    dataDir = makeTempDir()
  })

  it('新增音色后成为默认且参考音频复制到数据目录', async () => {
    const assets = makeAssets(dataDir)
    const list = await addGptSovitsVoice({
      label: '测试音色',
      gpt: assets.ckpt,
      sovits: assets.pth,
      refAudio: assets.ref,
      promptText: '你好',
      promptLang: 'zh',
      textLang: 'zh',
    })

    expect(list.ready).toBe(true)
    expect(list.voices).toHaveLength(1)
    expect(list.default).toBe(list.voices[0].id)
    const voice = await getDefaultGptSovitsVoice()
    expect(voice?.label).toBe('测试音色')
    expect(voice?.refAudio.startsWith(path.join(dataDir, 'refs'))).toBe(true)
    expect(fs.existsSync(voice?.refAudio ?? '')).toBe(true)
  })

  it('更新与删除音色保持列表一致', async () => {
    const assets = makeAssets(dataDir)
    const list = await addGptSovitsVoice({
      label: 'A',
      gpt: assets.ckpt,
      sovits: assets.pth,
      refAudio: assets.ref,
      promptText: '台词',
      promptLang: 'zh',
      textLang: 'zh',
    })
    const id = list.voices[0].id
    const updated = await updateGptSovitsVoice(id, { label: 'B' })
    expect(updated.voices[0].label).toBe('B')
    expect((await setDefaultGptSovitsVoice(id)).default).toBe(id)

    const removed = await removeGptSovitsVoice(id)
    expect(removed.voices).toHaveLength(0)
    expect(removed.default).toBe('')
  })

  it('扫描目录返回 ckpt 与 pth 列表', async () => {
    const root = makeTempDir()
    fs.mkdirSync(path.join(root, 'nested'), { recursive: true })
    fs.writeFileSync(path.join(root, 'a.ckpt'), '')
    fs.writeFileSync(path.join(root, 'nested', 'b.pth'), '')

    const scan = await scanGptSovitsWeights(root)

    expect(scan.ckpt).toEqual([path.join(root, 'a.ckpt')])
    expect(scan.pth).toEqual([path.join(root, 'nested', 'b.pth')])
  })

  it('缺少台词或权重时拒绝新增', async () => {
    const assets = makeAssets(dataDir)
    await expect(
      addGptSovitsVoice({
        label: 'bad',
        gpt: assets.ckpt,
        sovits: assets.pth,
        refAudio: assets.ref,
        promptText: '',
        promptLang: 'zh',
        textLang: 'zh',
      }),
    ).rejects.toThrow('参考台词不能为空')
  })
})
