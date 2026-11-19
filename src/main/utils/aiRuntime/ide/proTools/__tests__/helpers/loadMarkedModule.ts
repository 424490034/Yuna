/**
 * 测试辅助：加载真实 marked ESM 模块。
 * Jest 以 CommonJS 运行，这里读取 marked 发布文件并转译后执行，避免使用替代实现。
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** 读取、转译并执行 marked ESM 发布文件 */
export function loadMarkedModule(): typeof import('marked') {
  const packageJsonPath = require.resolve('marked/package.json');
  const entryPath = path.join(path.dirname(packageJsonPath), 'lib', 'marked.esm.js');
  const source = readFileSync(entryPath, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const moduleRecord: { exports: Record<string, unknown> } = { exports: {} };
  const execute = new Function('exports', 'require', 'module', '__filename', '__dirname', output);
  execute(moduleRecord.exports, require, moduleRecord, entryPath, path.dirname(entryPath));
  return moduleRecord.exports as unknown as typeof import('marked');
}
