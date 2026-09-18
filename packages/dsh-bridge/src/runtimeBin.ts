// dsh 运行时自建启动入口（替代已停发的 dsh-sdk-jsonrpc-demo bin）：
// 基于 @deepseek-ai/dsh-app-boot 的 boot() 拉起 composition；
// composition 路径经 YUAN_DSH_CONFIG 环境变量传入（密钥只进子进程环境变量，绝不入 YAML）；
// stdin EOF / SIGTERM / SIGINT 触发有界优雅退出，fail-loud 保证启动失败可见。
import { boot, FAIL_LOUD_RELEASE_TIMEOUT_MS, installFailLoud, resolveConfigPath } from '@deepseek-ai/dsh-app-boot'

// 运行时名（fail-loud 诊断标识）
const name = 'yuan-dsh-runtime'
// composition 配置路径（宿主经环境变量注入）
const configPath = process.env.YUAN_DSH_CONFIG
if (!configPath) throw new Error('A Yuan DSH composition path is required')

// 进行中的 boot promise
let booting: ReturnType<typeof boot> | null = null
// 是否已进入退出流程
let exiting = false

// 释放 boot 上下文的 fiber
async function release(): Promise<void> {
  const ctx = await booting?.catch(() => undefined)
  await ctx?.fiber.dispose()
}

// 有界退出：release 超时后强制退出，绝不悬挂子进程
async function disposeAndExit(code: number): Promise<void> {
  if (exiting) return
  exiting = true
  const timeout = setTimeout(() => process.exit(code), FAIL_LOUD_RELEASE_TIMEOUT_MS)
  try {
    await release()
  } finally {
    clearTimeout(timeout)
    process.exit(code)
  }
}

installFailLoud(name, process, release)
process.stdin.on('end', () => void disposeAndExit(0))
process.on('SIGTERM', () => void disposeAndExit(0))
process.on('SIGINT', () => void disposeAndExit(130))

booting = boot(name, resolveConfigPath(configPath, undefined))
await booting
process.stdin.resume()
