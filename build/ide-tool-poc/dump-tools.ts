// info 从 omp 包 dump 工具目录的 name/description/parameters（TypeBox 即 JSON Schema）
// info Phase 1 五件套 + Phase 2 扩展（bash/ast_grep/ast_edit）+ Phase 3 debug（DAP）
// info 产物：build/ide-tool-poc/generated/ide-tool-catalog.json → 拷贝到 src/main/utils/ai/tools/ide/proxy/
// info 运行：bun build/ide-tool-poc/dump-tools.ts

import { mkdirSync, writeFileSync } from 'node:fs';

import { BUILTIN_TOOLS, HIDDEN_TOOLS, Settings } from '@oh-my-pi/pi-coding-agent';
import { toolWireSchema } from '@oh-my-pi/pi-ai';

// info 最小 ToolSession（shim 形态，edit 描述走 full 密度变体）
const session = {
  cwd: process.cwd(),
  hasUI: false,
  getSessionFile: () => null,
  getSessionSpawns: () => null,
  settings: Settings.isolated(),
};

const names = ['read', 'write', 'edit', 'grep', 'glob', 'bash', 'ast_grep', 'ast_edit', 'think', 'hub', 'github', 'checkpoint', 'rewind', 'debug', 'lsp', 'eval'];
const out: Record<string, unknown> = {};

const failed: string[] = [];
for (const name of names) {
  try {
  const factory = (BUILTIN_TOOLS as Record<string, unknown>)[name] ?? (HIDDEN_TOOLS as Record<string, unknown>)[name];
  if (typeof factory !== 'function') throw new Error(`工厂缺失: ${name}`);
  const tool = await factory(session);
  if (!tool) throw new Error(`工厂返回空: ${name}`);
  // info parameters 是 ArkType 可调用校验器，须经 toolWireSchema 转 JSON Schema（与 LLM wire 同源）
  out[name] = {
    name: tool.name,
    description: tool.description,
    parameters: toolWireSchema(tool),
  };
  } catch (error) {
    failed.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.error(`[dump] failed=${failed.length}${failed.length ? ' :: ' + failed.join(' | ') : ''}`);

mkdirSync('generated', { recursive: true });
writeFileSync('generated/ide-tool-catalog.json', `${JSON.stringify(out, null, 2)}\n`);
console.log(`dumped ${names.length} tools to generated/ide-tool-catalog.json`);
