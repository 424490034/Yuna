// info 子进程工作池测试夹具：生成临时真实 JSONL worker 脚本

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** worker 脚本源码 */
export const POOL_WORKER_SOURCE = `
const readline = require('node:readline')
const timers = new Map()
const rl = readline.createInterface({ input: process.stdin })
function reply(message) { process.stdout.write(JSON.stringify(message) + '\\n') }
rl.on('line', (line) => {
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.type === 'shutdown') { process.exit(0) }
  if (message.type === 'cancel') {
    const timer = timers.get(message.id)
    if (timer) { clearTimeout(timer); timers.delete(message.id) }
    return
  }
  const id = message.id
  switch (message.method) {
    case 'echo':
      reply({ id, result: { echo: message.params?.value ?? null } })
      break
    case 'pid':
      reply({ id, result: { pid: process.pid } })
      break
    case 'slow': {
      const timer = setTimeout(() => {
        timers.delete(id)
        reply({ id, result: { done: true, pid: process.pid } })
      }, message.params?.ms ?? 300)
      timers.set(id, timer)
      break
    }
    case 'crash':
      process.exit(3)
      break
    default:
      reply({ id, error: { message: 'unknown method', code: 'unknown-method' } })
  }
})
`

/** 夹具句柄 */
export interface PoolWorkerFixture {
  /** 临时 worker 脚本路径 */
  workerPath: string
  /** 删除临时目录 */
  dispose(): void
}

/** 创建临时 worker 夹具 */
export function createPoolWorkerFixture(): PoolWorkerFixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subprocess-pool-test-'))
  const workerPath = path.join(dir, 'worker.cjs')
  fs.writeFileSync(workerPath, POOL_WORKER_SOURCE, 'utf8')
  return {
    workerPath,
    dispose(): void {
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}
