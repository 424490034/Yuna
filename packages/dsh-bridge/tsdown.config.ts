import { createRequire } from 'node:module'
import path from 'node:path'

import { defineConfig } from 'tsdown'

import { DSH_RUNTIME_ENTRY_NAMES } from './src/runtimeEntries.ts'

const require_ = createRequire(import.meta.url)
const { version: dshLlmVersion } = require_('@deepseek-ai/dsh-llm/package.json') as { version: string }
// 全部入口映射：自有 bin/plugin 用源文件，dsh 包用其真实入口
const runtimeEntries = Object.fromEntries(
  Object.entries(DSH_RUNTIME_ENTRY_NAMES).map(([specifier, entryName]) => [
    entryName,
    specifier === '@yuan-platform/dsh-bridge/plugin'
      ? path.join(import.meta.dirname, 'src/plugin.ts')
      : specifier === '@yuan-platform/dsh-bridge/bin'
        ? path.join(import.meta.dirname, 'src/runtimeBin.ts')
        : require_.resolve(specifier)
  ])
)

// 独立 tsconfig（无 references）是 rolldown-plugin-dts 生成声明的必要条件
export default defineConfig([
  {
    entry: { index: 'src/index.ts' },
    outDir: 'dist',
    format: ['esm', 'cjs'],
    clean: true,
    dts: true,
    tsconfig: 'tsconfig.json'
  },
  {
    // 完整的 dsh 子进程 JS 运行时：全部入口预打包为 dist/runtime/*.mjs，
    // noExternal 内联一切 JS 依赖，仅原生模块保持 external（随 node_modules 分发）
    entry: runtimeEntries,
    outDir: 'dist/runtime',
    format: ['esm'],
    clean: false,
    dts: false,
    external: [
      '@deepseek-ai/dsh-sandbox-windows-acl',
      '@deepseek-ai/node-addon-landlock-run',
      'koffi',
      'node-pty',
      'sharp'
    ],
    noExternal: () => true,
    plugins: [
      {
        name: 'isolate-dsh-windows-sandbox',
        transform(code, id) {
          if (!/[\\/]@deepseek-ai[\\/]dsh-sandbox-local[\\/]lib[\\/]index\.js$/.test(id)) return
          // 官方沙箱在 macOS/Linux 上也静态导入 Win32 绑定；
          // 保持 ACL 包 external，改为按平台动态导入以便其独立 runner 可解析
          const windowsImport =
            'import { AclWriteGrant, isTempRootInsideWorkspace, registerAclDiagnosisSkill, tempWriteSid, workspaceWriteSid } from "@deepseek-ai/dsh-sandbox-windows-acl";'
          if (!code.includes(windowsImport)) throw new Error('Could not isolate the DSH Windows sandbox import')
          return code.replace(
            windowsImport,
            'const { AclWriteGrant, isTempRootInsideWorkspace, registerAclDiagnosisSkill, tempWriteSid, workspaceWriteSid } = process.platform === "win32" ? await import("@deepseek-ai/dsh-sandbox-windows-acl") : {};'
          )
        }
      },
      {
        name: 'inline-dsh-llm-version',
        transform(code, id) {
          if (!/[\\/]@deepseek-ai[\\/]dsh-llm[\\/]lib[\\/]index\.js$/.test(id)) return
          const packageVersion = /createRequire\(import\.meta\.url\)\((["'])\.\.\/package\.json\1\)/
          if (!packageVersion.test(code)) throw new Error('Could not inline the DSH LLM package version')
          return code.replace(packageVersion, `({ version: ${JSON.stringify(dshLlmVersion)} })`)
        }
      }
    ],
    minify: true,
    hash: false,
    tsconfig: 'tsconfig.json'
  }
])
