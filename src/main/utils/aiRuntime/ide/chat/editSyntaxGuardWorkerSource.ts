/**
 * editSyntaxGuardWorkerSource — 语法守卫下沉 worker 的自包含 eval 源码。
 *
 * 口径：
 * - worker 内用 TypeScript 仅解析（createSourceFile + parseDiagnostics），不生成代码；
 * - 主线程只发原始文本与编辑区间，不发编译器对象；解析不适用的边界（超长文件/TS 不可用）降级括号启发式；
 * - 以 createRequire 从 app 根解析 typescript，兼容开发态与打包态；
 * - 与主线程守卫保持同口径的上限与行号语义。
 */

/** worker 内解析上限（与主线程 MAX_SCRIPT_GUARD_CHARS 一致） */
export const SYNTAX_GUARD_WORKER_MAX_CHARS = 2_000_000;

/** 障碍常量：单次报告语法问题上限（内联进 worker 源码） */
const MAX_ISSUES = 5;

/** worker 源码 */
export const syntaxGuardWorkerSource = `
'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { createRequire } = require('node:module');

const appPath = workerData && workerData.appPath ? workerData.appPath : process.cwd();
const projectRequire = createRequire(appPath + '/');
let ts;
try {
  ts = projectRequire('typescript');
} catch {
  ts = null;
}

const MAX_CHARS = ${SYNTAX_GUARD_WORKER_MAX_CHARS};
const MAX_ISSUES = ${MAX_ISSUES};

function guardBracketBalanceImpl(content) {
  const pairs = { ')': '(', ']': '[', '}': '{' };
  const counts = { '(': 0, '[': 0, '{': 0 };
  let state = 'code';
  let firstProblemLine = 0;
  let line = 1;
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    const next = content[i + 1];
    if (ch === '\\n') line += 1;
    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'line-comment'; i += 1; continue; }
      if (ch === '/' && next === '*') { state = 'block-comment'; i += 1; continue; }
      if (ch === "'") { state = 'single'; continue; }
      if (ch === '"') { state = 'double'; continue; }
      if (ch === '\`') { state = 'template'; continue; }
      if (ch === '(' || ch === '[' || ch === '{') { counts[ch] += 1; continue; }
      const expected = pairs[ch];
      if (expected) {
        if (counts[expected] > 0) counts[expected] -= 1;
        else if (firstProblemLine === 0) firstProblemLine = line;
      }
      continue;
    }
    if (state === 'line-comment') { if (ch === '\\n') state = 'code'; continue; }
    if (state === 'block-comment') {
      if (ch === '*' && next === '/') { state = 'code'; i += 1; }
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      if (ch === '\\\\') { i += 1; continue; }
      if ((ch === "'" && state === 'single') || (ch === '"' && state === 'double') || (ch === '\`' && state === 'template')) state = 'code';
      continue;
    }
  }
  const issues = [];
  if (firstProblemLine) issues.push({ line: firstProblemLine, message: '括号不平衡: 存在未配对的闭合括号' });
  if (counts['('] > 0) issues.push({ line: 1, message: '括号不平衡: 存在未闭合的圆括号 ' + counts['('] });
  if (counts['['] > 0) issues.push({ line: 1, message: '括号不平衡: 存在未闭合的方括号 ' + counts['['] });
  if (counts['{'] > 0) issues.push({ line: 1, message: '括号不平衡: 存在未闭合的花括号 ' + counts['{'] });
  return { checked: true, ok: issues.length === 0, source: 'heuristic', issues: issues.slice(0, MAX_ISSUES) };
}

function scriptKindOf(tsMod, fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tsx')) return tsMod.ScriptKind.TSX;
  if (lower.endsWith('.jsx')) return tsMod.ScriptKind.JSX;
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return tsMod.ScriptKind.JS;
  return tsMod.ScriptKind.TS;
}

function parseIssues(content, fileName) {
  if (!ts) return null;
  try {
    const source = ts.createSourceFile(fileName, content, ts.ScriptTarget.Latest, true, scriptKindOf(ts, fileName));
    const diagnostics = source.parseDiagnostics || [];
    return diagnostics.map((diag) => {
      let line = 1;
      if (typeof diag.start === 'number') line = source.getLineAndCharacterOfPosition(diag.start).line + 1;
      let message = diag.messageText;
      try { message = ts.flattenDiagnosticMessageText(diag.messageText, '\\n'); } catch { message = String(diag.messageText); }
      return { line, message: 'TS 语法错误: ' + message };
    });
  } catch {
    return null;
  }
}

function issueKey(issue) { return issue.line + ':' + issue.message; }

parentPort.on('message', (message) => {
  if (!message || typeof message !== 'object') return;
  const id = message.id;
  try {
    const ext = message.ext || '';
    if (ext === '.json') {
      let afterOk = true;
      const issues = [];
      try { JSON.parse(message.content); } catch (err) {
        afterOk = false;
        const msg = err && err.message ? String(err.message) : String(err);
        let line = 1;
        const m = /position (\\d+)/i.exec(msg);
        if (m) { const pos = Math.min(Number(m[1]), Math.max(message.content.length - 1, 0)); line = message.content.slice(0, pos).split('\\n').length; }
        issues.push({ line, message: 'JSON 解析失败: ' + msg });
      }
      let result = { checked: true, ok: afterOk, source: 'exact', issues };
      if (!afterOk && Array.isArray(message.ranges) && message.ranges.length > 0 && typeof message.baselineContent === 'string') {
        let beforeOk = true;
        try { JSON.parse(message.baselineContent); } catch { beforeOk = false; }
        if (!beforeOk) {
          const within = issues.filter((issue) => message.ranges.some((range) => issue.line >= range.startLine - 2 && issue.line <= range.endLine + 2));
          result = { checked: true, ok: within.length === 0, source: 'exact', issues: within };
        }
      }
      parentPort.postMessage({ id, ok: true, result });
      return;
    }
    if (message.content.length > MAX_CHARS) {
      parentPort.postMessage({ id, ok: true, result: guardBracketBalanceImpl(message.content) });
      return;
    }
    const fileName = 'source' + ext;
    const issues = parseIssues(message.content, fileName);
    if (issues === null) {
      parentPort.postMessage({ id, ok: true, result: guardBracketBalanceImpl(message.content) });
      return;
    }
    let filtered = issues;
    if (typeof message.baselineContent === 'string') {
      const baselineIssues = parseIssues(message.baselineContent, fileName) || [];
      const baselineKeys = new Set(baselineIssues.map(issueKey));
      filtered = issues.filter((issue) => !baselineKeys.has(issueKey(issue)));
    }
    if (Array.isArray(message.ranges) && message.ranges.length > 0) {
      filtered = filtered.filter((issue) => message.ranges.some((range) => issue.line >= range.startLine - 2 && issue.line <= range.endLine + 2));
    }
    parentPort.postMessage({ id, ok: true, result: { checked: true, ok: filtered.length === 0, source: 'compiler', issues: filtered.slice(0, MAX_ISSUES) } });
  } catch (error) {
    parentPort.postMessage({ id, ok: false, error: error && error.message ? String(error.message) : String(error) });
  }
});
`;