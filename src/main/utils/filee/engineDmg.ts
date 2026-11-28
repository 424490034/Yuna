// info Filee macOS 磁盘映像解包
// info 挂载 dmg 后将应用包复制到暂存目录，并始终卸载

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** 执行命令并等待完成 */
function run(command: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('磁盘映像操作超时'))
    }, timeoutMs)
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`${path.basename(command)} 失败（${code ?? -1}）：${stderr.slice(-300)}`))
    })
  })
}

/**
 * 解包 macOS dmg 中的应用包
 * @param id 组件标识
 * @param file dmg 路径
 * @param target 目标目录
 */
export async function extractDmg(id: string, file: string, target: string): Promise<void> {
  if (process.platform !== 'darwin') throw new Error(`${id} 仅支持 macOS 磁盘映像`)
  const appName = id === 'libreoffice' ? 'LibreOffice.app' : id === 'calibre' ? 'calibre.app' : null
  if (!appName) throw new Error(`未指定 ${id} 的应用包`)
  const mount = path.join(path.dirname(target), `.mount-${Date.now().toString(36)}`)
  fs.mkdirSync(mount, { recursive: true })
  let attached = false
  try {
    await run('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, file], 3 * 60_000)
    attached = true
    const source = path.join(mount, appName)
    if (!fs.existsSync(source)) throw new Error(`磁盘映像缺少 ${appName}`)
    fs.mkdirSync(target, { recursive: true })
    await run('/usr/bin/ditto', [source, path.join(target, appName)], 10 * 60_000)
  } finally {
    if (attached) {
      await run('/usr/bin/hdiutil', ['detach', mount], 30_000).catch(() => undefined)
    }
    fs.rmSync(mount, { recursive: true, force: true })
  }
}
