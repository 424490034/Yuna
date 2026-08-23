import { createRequire } from 'node:module'

const require_ = createRequire(import.meta.url)

// 解析 dsh 运行时入口的绝对路径
export function resolveDshRuntimeEntry(specifier: string): string {
  return require_.resolve(specifier)
}
