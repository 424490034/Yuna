// info 从 omp 包 dump 工具目录的 name/description/parameters（TypeBox 即 JSON Schema）
// info Phase 1 五件套 + Phase 2 扩展（bash/ast_grep/ast_edit）+ Phase 3 debug（DAP）
// info 产物：build/ide-tool-poc/generated/ide-tool-catalog.json → 拷贝到 src/main/utils/ai/tools/ide/proxy/
// info 运行：bun build/ide-tool-poc/dump-tools.ts

import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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

// info 后处理：把上游描述里与本仓库运行时不符的片段统一收口（catalog 生成即修正）
function patchCatalogDesc(name: string, from: string, to: string): void {
  const entry = out[name] as { description?: unknown } | undefined;
  if (entry && typeof entry.description === 'string') {
    entry.description = entry.description.split(from).join(to);
  }
}
const globEntry = out.glob as { description?: string } | undefined;
if (globEntry && typeof globEntry.description === 'string') {
  globEntry.description = globEntry.description.split(', omp://**/*.md').join('').split('omp://**/*.md').join('');
  if (!globEntry.description.includes('collapse to their content')) {
    globEntry.description += ' `{a,b}` alternates; braces without a comma (`{rule}*.md`) collapse to their content (`rule*.md`), not literal braces; use `[{}]` for literal braces.';
  }
}
patchCatalogDesc('edit', '`read`/`search`', '`read`/`grep`');
patchCatalogDesc('bash', 'usually move to background job `bg_N`', 'usually move to a background job');
patchCatalogDesc('bash', '`timeout: 0` for watchers and long jobs.', 'watchers SHOULD set a finite `timeout`; `timeout: 0` disables the deadline (only for intentionally unbounded jobs).');
const bashEntry = out.bash as { description?: string } | undefined;
if (bashEntry && typeof bashEntry.description === 'string') {
  bashEntry.description = bashEntry.description.split(String.fromCharCode(10)).filter((line) => !line.startsWith('- `o2ctl')).join(String.fromCharCode(10));
}
const evalEntry = out.eval as { description?: string } | undefined;
if (evalEntry && typeof evalEntry.description === 'string' && !evalEntry.description.includes('auto-background')) {
  const autoBg = 'Long cells may auto-background and deliver later; the kernel stays busy. `timeout: 0` disables the cell deadline, not the foreground wait.';
  const NL2 = String.fromCharCode(10) + String.fromCharCode(10);
  if (evalEntry.description.includes('Printing an image or figure attaches it.')) {
    evalEntry.description = evalEntry.description.replace('Printing an image or figure attaches it.', 'Printing an image or figure attaches it.' + NL2 + autoBg);
  } else {
    evalEntry.description += ' ' + autoBg;
  }
}

// info 跨工具纪律补丁（幂等）：禁止 shell 版 grep/rg/ls/find 改用内置工具；read 并行化与图片问答
function appendCatalogDesc(name: string, marker: string, text: string): void {
  const entry = out[name] as { description?: unknown } | undefined;
  if (entry && typeof entry.description === 'string' && !entry.description.includes(marker)) {
    entry.description = `${entry.description}${String.fromCharCode(10)}${text}`;
  }
}
appendCatalogDesc(
  'bash',
  'NEVER use shell `grep`/`rg`',
  'NEVER use shell `grep`/`rg`; use built-in `grep`. List directories with `read` and find paths with `glob`; NEVER use `ls`/`find`. Avoid `head`/`tail`/redirection: output is captured, truncated, and saved as an artifact.',
);
appendCatalogDesc(
  'grep',
  'MUST use instead of shell `grep`/`rg`',
  'MUST use instead of shell `grep`/`rg`. Broad searches may time out → narrow scope or use `glob` first.',
);
appendCatalogDesc(
  'read',
  'SHOULD parallelize independent reads',
  'SHOULD parallelize independent reads. Use `read` (not browser) for web content. `?q=<question>` on an image asks a vision model and returns text (works on any model); prefer a bare image path when the active model supports image input.',
);

mkdirSync('generated', { recursive: true });
writeFileSync('generated/ide-tool-catalog.json', `${JSON.stringify(out, null, 2)}\n`);
console.log(`dumped ${names.length} tools to generated/ide-tool-catalog.json`);
// info 落地：把生成物同步到主进程代理目录（相对脚本文件解析，cwd 无关；失败仅告警）
try {
  copyFileSync('generated/ide-tool-catalog.json', fileURLToPath(new URL('../../src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json', import.meta.url)));
  console.log('copied generated catalog to src proxy');
} catch (error) {
  console.error('[dump] copy to proxy failed:', error instanceof Error ? error.message : String(error));
}
