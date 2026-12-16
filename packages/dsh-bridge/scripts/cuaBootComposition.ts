/**
 * 生成用于 boot 冒烟的最小 composition：复用生产生成器，剔除 bridge 插件行
 * （bridge 需要侧信道 socket，冒烟阶段不提供）。
 */
import { writeFileSync } from 'node:fs'
import { parse, stringify } from 'yaml'

import { buildDshCompositionYaml } from '../../../src/main/utils/aiRuntime/runtimes/dsh/compositionBuilder'

const out = process.argv[2]
if (!out) throw new Error('用法: tsx cuaBootComposition.ts <输出路径>')

const yaml = buildDshCompositionYaml({
  providerName: 'smoke',
  api: 'openai-completions',
  baseUrl: 'https://example.invalid/v1',
  modelConfig: {
    id: 'smoke-model',
    contextWindow: 128000,
    maxTokens: 8192,
    input: ['text'],
  },
  workspacePath: process.cwd(),
  dshRoot: process.env.DSH_HOME ?? process.cwd(),
  sessionsRoot: process.env.YUAN_DSH_SESSIONS ?? process.cwd(),
  permissionMode: 'default',
  persona: '',
  customBase: false,
  skillDirs: [],
})

const rows = (parse(yaml) as Array<{ id: string }>)
writeFileSync(out, stringify(rows.filter((row) => row.id !== 'yuan-bridge'), { lineWidth: 0 }), 'utf8')
console.log('已写入 ' + out + '，行数 ' + rows.length)
