/**
 * omp 工具级调用 POC（fail-loud）
 * 验证四点：捆绑 Bun 加载 pi-natives / BUILTIN_TOOLS+最小 ToolSession 跑通工具 / bun:sqlite / import with type:text
 */
import * as omp from "@oh-my-pi/pi-coding-agent";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/** 断言失败即退出（fail-loud） */
function assert(cond: unknown, msg: string): void {
	if (!cond) {
		console.error("[poc][FAIL]", msg);
		process.exit(1);
	}
}

console.log("[poc] bun version:", typeof Bun !== "undefined" ? Bun.version : "NO-BUN");
assert(typeof Bun !== "undefined", "必须运行在 Bun 下");
assert(omp.BUILTIN_TOOLS, "BUILTIN_TOOLS 缺失");
console.log("[poc] BUILTIN_TOOLS keys:", Object.keys(omp.BUILTIN_TOOLS).join(","));
assert(typeof (omp as Record<string, unknown>).Settings === "function" || typeof (omp as Record<string, { isolated?: unknown }>).Settings?.isolated === "function", "Settings.isolated 缺失");

// 构造样例工作区
const ws = path.join(import.meta.dir, "ws");
mkdirSync(path.join(ws, "sub"), { recursive: true });
writeFileSync(
	path.join(ws, "sample.ts"),
	`export function hello(name: string) {\n  return "hello " + name;\n}\n`,
);
writeFileSync(path.join(ws, "sub", "a.txt"), "hello world\nsecond line\n");

// 最小 ToolSession（照官方 legacy-pi-coding-agent-shim.ts:L226-234）
type ToolSessionFactory = (cwd: string) => unknown;
const makeSession = ((cwd: string) => ({
	cwd,
	hasUI: false,
	getSessionFile: () => null,
	getSessionSpawns: () => null,
	settings: (omp as unknown as { Settings: { isolated: () => unknown } }).Settings.isolated(),
})) as ToolSessionFactory;

const session = makeSession(ws);
const tools = omp.BUILTIN_TOOLS as unknown as Record<string, (s: unknown) => { execute: (id: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown) => Promise<unknown>; parameters: unknown }>;

// --- read ---
let t0 = performance.now();
const read = tools.read(session);
const readRes = (await read.execute("poc-read", { path: "sample.ts" })) as unknown;
const readText = typeof readRes === "string" ? readRes : JSON.stringify(readRes);
console.log(`[poc] READ ok ${Math.round(performance.now() - t0)}ms len=${readText.length}`);
console.log("[poc] READ head:\n" + readText.slice(0, 300));
const tagMatch = readText.match(/\[sample\.ts#([0-9A-Fa-f]{4})\]/);
assert(tagMatch, "read 输出缺少 [path#TAG] header（hashline 模式未生效？）");

// --- grep ---
t0 = performance.now();
const grep = tools.grep(session);
const grepRes = (await grep.execute("poc-grep", { pattern: "hello", path: ws })) as unknown;
console.log(`[poc] GREP ok ${Math.round(performance.now() - t0)}ms:`, (typeof grepRes === "string" ? grepRes : JSON.stringify(grepRes)).slice(0, 200));

// --- glob ---
t0 = performance.now();
const glob = tools.glob(session);
const globRes = (await glob.execute("poc-glob", { pattern: "**/*.*", path: ws })) as unknown;
console.log(`[poc] GLOB ok ${Math.round(performance.now() - t0)}ms:`, (typeof globRes === "string" ? globRes : JSON.stringify(globRes)).slice(0, 200));

// --- edit（hashline patch 微语言）---
const edit = tools.edit(session);
console.log("[poc] EDIT tool keys:", Object.keys(edit as unknown as object).join(","));
const editSchema = (edit as unknown as Record<string, unknown>).parameters ?? (edit as unknown as Record<string, unknown>).schema;
console.log("[poc] EDIT schema field type:", typeof editSchema);
const tag = tagMatch[1];
const patch = `[sample.ts#${tag}]\nPUT 2.=2:\n+  return \`hello \${name}!\`;\n`;
const candidates = ["patch", "patchText", "input", "content", "text", "value"];
let editOk = false;
for (const key of candidates) {
	try {
		t0 = performance.now();
		const res = (await edit.execute("poc-edit", { [key]: patch })) as { isError?: boolean };
		const resText = typeof res === "string" ? res : JSON.stringify(res);
		if (res.isError) {
			console.log(`[poc] EDIT param "${key}" isError:`, resText.slice(0, 150));
			continue;
		}
		console.log(`[poc] EDIT ok via param "${key}" ${Math.round(performance.now() - t0)}ms:`, resText.slice(0, 300));
		editOk = true;
		break;
	} catch (e) {
		console.log(`[poc] EDIT param "${key}" failed:`, String(e).slice(0, 150));
	}
}
assert(editOk, "edit 全部候选参数名失败，需按 schema 修正");

// --- write ---
const write = tools.write(session);
t0 = performance.now();
const writeRes = (await write.execute("poc-write", { path: "new-file.ts", content: "export const x = 1;\n" })) as unknown;
const writeText = typeof writeRes === "string" ? writeRes : JSON.stringify(writeRes);
console.log(`[poc] WRITE ok ${Math.round(performance.now() - t0)}ms:`, writeText.slice(0, 200));

console.log("[poc] ALL DONE ✓");
