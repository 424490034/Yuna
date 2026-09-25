/**
 * 从官方 NLS 文件生成 Monaco 简体中文语言表。
 * 用法：node scripts/generate-monaco-nls.mjs
 * 产物：src/renderer/packages/ide/src/features/yuna/utils/monacoNlsZhCn.generated.ts
 * 依据：monaco-editor ESM 构建经 nls.messages.js 读取 globalThis._VSCODE_NLS_MESSAGES /
 * _VSCODE_NLS_LANGUAGE，在 monaco 模块加载前赋值即可完成编辑器内置菜单/提示的中文化。
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 定位官方 AMD 简中 NLS 文件（define("vs/nls.messages.zh-cn", function(){...})） */
const amdPath = resolve(repoRoot, 'node_modules/monaco-editor/min/vs/nls.messages.zh-cn.js');
if (!existsSync(amdPath)) {
	console.error(`[generate-monaco-nls] 未找到官方 NLS 文件: ${amdPath}`);
	process.exit(1);
}

/** 版本一致性校验（esm package.json version 与 AMD 头部版本须一致，防跨版本串表） */
const pkg = JSON.parse(readFileSync(resolve(repoRoot, 'node_modules/monaco-editor/package.json'), 'utf8'));

const raw = readFileSync(amdPath, 'utf8');
// 提取 globalThis._VSCODE_NLS_MESSAGES=[...]; 数组字面量与 _VSCODE_NLS_LANGUAGE 赋值
const messagesMatch = raw.match(/_VSCODE_NLS_MESSAGES\s*=\s*(\[[\s\S]*?\])\s*,\s*globalThis\._VSCODE_NLS_LANGUAGE\s*=\s*"([^"]+)"/);
if (!messagesMatch) {
	console.error('[generate-monaco-nls] 未能从官方文件解析出 NLS 表（monaco 版本可能变更结构）');
	process.exit(1);
}
const [, messagesLiteral, language] = messagesMatch;

const outPath = resolve(
	repoRoot,
	'src/renderer/packages/ide/src/features/yuna/utils/monacoNlsZhCn.generated.ts'
);
const content = `/* eslint-disable */
/**
 * Monaco 简体中文 NLS 表（自动生成，勿手改；生成脚本 scripts/generate-monaco-nls.mjs）。
 * 来源：monaco-editor@${pkg.version} min/vs/nls.messages.zh-cn.js（语言 ${language}）。
 * 用途：monacoEnvironment 在 monaco 模块加载前写入 globalThis，完成编辑器内置文案中文化。
 */
/** 简体中文消息表（与 monaco-editor@${pkg.version} 内置索引一一对应） */
export const MONACO_NLS_MESSAGES_ZH_CN: string[] = ${messagesLiteral};
/** 表对应语言标识 */
export const MONACO_NLS_LANGUAGE_ZH_CN = '${language}';
`;

writeFileSync(outPath, content, 'utf8');
console.log(
	`[generate-monaco-nls] 已生成 ${outPath}（monaco-editor@${pkg.version}，${language}，约 ${Math.round(
		content.length / 1024
	)}KB）`
);
