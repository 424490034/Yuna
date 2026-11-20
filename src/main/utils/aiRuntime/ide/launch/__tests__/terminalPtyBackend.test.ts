// info 真实 PTY 后端集成测试：在独立 Node 进程中运行短生命周期会话并回读结果

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

jest.setTimeout(20_000)

// tsx 命令行入口
const TSX_CLI = path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs')

// 在独立进程执行脚本
function runScript(scriptPath: string): Promise<{ stdout: string; stderr: string }> {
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
        resolve({ stdout, stderr })
      },
    )
  })
}

it('真实 PTY 后端可启动 node -e 并回读输出', async () => {
  // 临时目录
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-pty-real-'))
  // 会话实现入口
  const sessionModule = pathToFileURL(
    path.resolve(__dirname, '..', 'terminalPtySessionCore.ts'),
  ).href
  // 子进程脚本
  const scriptPath = path.join(tempDir, 'run.mts')
  fs.writeFileSync(
    scriptPath,
    [
      `import { createTerminalPtySession } from ${JSON.stringify(sessionModule)}`,
      'const session = createTerminalPtySession({',
      "  sessionId: 'real-pty',",
      '  command: {',
      "    providerId: 'node',",
      '    executable: process.execPath,',
      '    args: [\'-e\', \'process.stdout.write("pty-real-ok");process.exit(0)\'],',
      '    cwd: process.cwd(),',
      '  },',
      '  stopTimeoutMs: 2_000,',
      '})',
      'const exitInfo = new Promise((resolve) => session.onExit(resolve))',
      'session.start()',
      'const info = await exitInfo',
      'await session.stop()',
      'const snapshot = session.status()',
      'process.stdout.write(JSON.stringify({',
      '  exitCode: info.exitCode,',
      '  status: snapshot.status,',
      '  output: snapshot.output,',
      '}))',
      'process.exit(0)',
    ].join('\n'),
    'utf8',
  )

  try {
    // 子进程输出
    const { stdout } = await runScript(scriptPath)
    // 解析结果
    const result = JSON.parse(stdout) as { exitCode: number; status: string; output: string }
    expect(result.exitCode).toBe(0)
    expect(result.status).toBe('exited')
    expect(result.output).toContain('pty-real-ok')
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
})
