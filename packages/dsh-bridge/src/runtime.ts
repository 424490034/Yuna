import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

import { DSH_RUNTIME_ENTRY_NAMES, type DshRuntimeEntrySpecifier } from './runtimeEntries'

const require_ = createRequire(import.meta.url)

// 解析 dsh 运行时入口的绝对路径（node_modules 内的真实入口，供构建期预打包使用）
export function resolveDshRuntimeEntry(specifier: string): string {
  return require_.resolve(specifier)
}

// 解析预打包运行时条目的产物路径（dist/runtime/<name>.mjs），
// 打包后应用与开发模式统一走该产物，不再依赖 node_modules 解析
export function resolveBundledDshRuntimeEntry(specifier: DshRuntimeEntrySpecifier): string {
  const entryName = DSH_RUNTIME_ENTRY_NAMES[specifier]
  if (!entryName) throw new Error(`Unknown bundled DSH runtime entry: ${specifier}`)
  return fileURLToPath(new URL(`./runtime/${entryName}.mjs`, import.meta.url))
}
