import { defineConfig } from 'tsdown'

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
    // 运行于 dsh Node 子进程：仅 ESM；@deepseek-ai/* 由子进程运行时解析
    entry: { plugin: 'src/plugin.ts' },
    outDir: 'dist',
    format: ['esm'],
    clean: false,
    dts: false,
    external: [/^@deepseek-ai\//],
    tsconfig: 'tsconfig.json'
  }
])
