/**
 * externalModelFs.test — 外部模型目录扫描与链接
 * @jest-environment node
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createDirLink, findFiles, removeDirLink } from '../externalModelFs'

/** 创建临时目录 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'external-model-'))
}

describe('externalModelFs', () => {
  it('递归查找目标文件', async () => {
    const root = makeTempDir()
    fs.mkdirSync(path.join(root, 'nested'), { recursive: true })
    fs.writeFileSync(path.join(root, 'nested', 'model.onnx'), 'x')
    fs.writeFileSync(path.join(root, 'config.json'), '{}')

    const found = await findFiles(root, ['model.onnx', 'config.json'])

    expect(found['model.onnx']).toBe(path.join(root, 'nested', 'model.onnx'))
    expect(found['config.json']).toBe(path.join(root, 'config.json'))
  })

  it('创建目录链接后移除链接不删除目标目录', async () => {
    const root = makeTempDir()
    const target = path.join(root, 'target')
    const link = path.join(root, 'link')
    fs.mkdirSync(target, { recursive: true })
    fs.writeFileSync(path.join(target, 'keep.txt'), 'keep')

    await createDirLink(link, target)
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true)
    expect(fs.existsSync(path.join(link, 'keep.txt'))).toBe(true)

    await removeDirLink(link)
    expect(fs.existsSync(link)).toBe(false)
    expect(fs.existsSync(path.join(target, 'keep.txt'))).toBe(true)
  })

  it('目标位置已有真实目录时拒绝覆盖', async () => {
    const root = makeTempDir()
    const target = path.join(root, 'target')
    const link = path.join(root, 'link')
    fs.mkdirSync(target, { recursive: true })
    fs.mkdirSync(link, { recursive: true })

    await expect(createDirLink(link, target)).rejects.toThrow('已被内置下载占用')
  })
})
