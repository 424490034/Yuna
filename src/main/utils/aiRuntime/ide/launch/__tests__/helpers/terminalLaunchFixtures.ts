// info 终端启动测试辅助：临时目录、可执行夹具、Node 脚本与提供方规格工厂

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type { TerminalProviderSpec } from '../../terminalLaunchTypes'

// 创建临时目录
export function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

// 写入可执行夹具文件（POSIX 附加执行位）
export function writeExecutable(dir: string, name: string, content = 'fixture'): string {
  // 夹具文件绝对路径
  const file = path.join(dir, name)
  fs.writeFileSync(file, content, 'utf8')
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o755)
  }
  return file
}

// 写入 Node 脚本并返回绝对路径
export function writeScript(dir: string, name: string, source: string): string {
  // 脚本文件绝对路径
  const file = path.join(dir, name)
  fs.writeFileSync(file, source, 'utf8')
  return file
}

// 创建以 Node 执行为入口的终端提供方规格
export function createNodeProviderSpec(input: {
  id: string
  script: string
  args?: readonly string[]
}): TerminalProviderSpec {
  return {
    id: input.id,
    platforms: ['win32', 'posix'],
    executables: [process.execPath],
    buildArgs: (cwd: string) => [input.script, cwd, ...(input.args ?? [])],
  }
}
