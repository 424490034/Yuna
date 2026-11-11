import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { ensureDirectoryPath } from '../ensureDirectoryPath'

/** 临时工作根目录 */
let workDir = ''

beforeEach(async () => {
  workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ensure-dir-'))
})

afterEach(async () => {
  await fs.promises.rm(workDir, { recursive: true, force: true })
})

describe('ensureDirectoryPath', () => {
  it('目标不存在时递归创建', async () => {
    const target = path.join(workDir, 'a', 'b', 'c')
    await ensureDirectoryPath(target)
    expect((await fs.promises.stat(target)).isDirectory()).toBe(true)
  })

  it('目标已是目录时保持原样', async () => {
    const target = path.join(workDir, 'keep')
    await fs.promises.mkdir(target)
    await fs.promises.writeFile(path.join(target, 'x.txt'), 'x', 'utf8')
    await ensureDirectoryPath(target)
    expect(await fs.promises.readFile(path.join(target, 'x.txt'), 'utf8')).toBe('x')
  })

  it('同名文件占用目录位置时清理并重建', async () => {
    const target = path.join(workDir, 'tts')
    await fs.promises.writeFile(target, 'not a directory', 'utf8')
    await ensureDirectoryPath(target)
    expect((await fs.promises.stat(target)).isDirectory()).toBe(true)
  })

  it('祖先路径被文件占用时逐级自愈（ENOTDIR 场景）', async () => {
    const blockedParent = path.join(workDir, 'onnx-community')
    const target = path.join(blockedParent, 'Kokoro-82M-v1.1-zh-ONNX')
    await fs.promises.writeFile(blockedParent, 'blocked', 'utf8')
    await ensureDirectoryPath(target)
    expect((await fs.promises.stat(blockedParent)).isDirectory()).toBe(true)
    expect((await fs.promises.stat(target)).isDirectory()).toBe(true)
  })
})
