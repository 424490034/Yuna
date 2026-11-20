// info 真实短生命周期 PTY 桥接集成测试：独立进程中创建、读取输出并接收退出

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

jest.setTimeout(20_000)

// tsx 命令行入口
const TSX_CLI = path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs')

// 在独立进程执行脚本
function runScript(scriptPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [TSX_CLI, scriptPath],
      { cwd: process.cwd(), timeout: 15_000, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`${error.message}\n${stderr}`))
          return
        }
        resolve(stdout)
      },
    )
  })
}

it('真实 PTY 会话可创建、回读输出并触发退出事件', async () => {
  // 临时目录
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-session-pty-real-'))
  // 桥接实现入口
  const bridgeModule = pathToFileURL(
    path.resolve(__dirname, '..', 'terminalSessionPtyBridgeCore.ts'),
  ).href
  // 服务实现入口
  const serviceModule = pathToFileURL(
    path.resolve(__dirname, '..', '..', 'aiRuntime', 'ide', 'launch', 'terminalPtyServiceCore.ts'),
  ).href
  // 子进程脚本
  const scriptPath = path.join(tempDir, 'run.mts')
  fs.writeFileSync(
    scriptPath,
    [
      `import { createTerminalPtyService } from ${JSON.stringify(serviceModule)}`,
      `import { createTerminalSessionPtyBridge } from ${JSON.stringify(bridgeModule)}`,
      'const service = createTerminalPtyService({',
      '  cwd: process.cwd(),',
      '  specs: [{',
      "    id: 'node',",
      "    platforms: ['win32', 'posix'],",
      '    executables: [process.execPath],',
      '    buildArgs: () => [\'-e\', \'process.stdout.write("bridge-real-ok");process.exit(0)\'],',
      '  }],',
      '})',
      'const bridge = createTerminalSessionPtyBridge(service)',
      'let exitEvent = null',
      'const exited = new Promise((resolve) => {',
      '  const timer = setTimeout(() => resolve(\'timeout\'), 8000)',
      '  bridge.onExit((event) => {',
      '    exitEvent = event',
      '    clearTimeout(timer)',
      '    resolve(event)',
      '  })',
      '})',
      "const created = bridge.create({ sessionId: 'real-bridge', providerId: 'node' })",
      'await exited',
      'await new Promise((resolve) => setTimeout(resolve, 50))',
      "const output = bridge.output('real-bridge')",
      'const status = bridge.status(\'real-bridge\')',
      'await bridge.cleanup()',
      'process.stdout.write(JSON.stringify({',
      '  created: created.ok,',
      '  status: status?.status,',
      '  exitCode: exitEvent?.exitCode,',
      '  output: output?.output,',
      '}))',
      'process.exit(0)',
    ].join('\n'),
    'utf8',
  )

  try {
    // 子进程输出
    const stdout = await runScript(scriptPath)
    // 解析结果
    const result = JSON.parse(stdout) as {
      created: boolean
      status: string
      exitCode: number
      output: string
    }
    expect(result.created).toBe(true)
    expect(result.status).toBe('exited')
    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('bridge-real-ok')
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
})
