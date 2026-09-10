/**
 * bundledTypescriptLsp — 内置 TypeScript LSP 探测
 *
 * 在常见路径下查找 typescript-language-server 的 `cli.mjs`（应用旁 node_modules 或
 * 向上遍历目录）；应用不将该包列为 dependencies，未找到时返回空。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ScopedLspServerConfig } from './pluginLspTypes';

/** 探测 typescript-language-server 的 cli.mjs 绝对路径（未找到返回 null） */
export function resolveBundledTypescriptLanguageServerCli(appPath: string): string | null {
  const candidates = [
    path.join(appPath, 'node_modules', 'typescript-language-server', 'lib', 'cli.mjs'),
    path.join(path.dirname(appPath), 'node_modules', 'typescript-language-server', 'lib', 'cli.mjs'),
    path.join(process.cwd(), 'node_modules', 'typescript-language-server', 'lib', 'cli.mjs'),
    typeof __dirname !== 'undefined' ? path.join(__dirname, '..', 'node_modules', 'typescript-language-server', 'lib', 'cli.mjs') : '',
  ];
  for (const p of candidates) {
    if (!p) continue;
    try {
      const abs = path.resolve(p);
      if (fs.existsSync(abs)) return abs;
    } catch {
      // info 单个候选路径异常继续尝试
    }
  }
  let d = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
  for (let i = 0; i < 12; i++) {
    const tryP = path.join(d, 'node_modules', 'typescript-language-server', 'lib', 'cli.mjs');
    if (fs.existsSync(tryP)) return path.resolve(tryP);
    const parent = path.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  return null;
}

/** 内置 TypeScript LSP 的 scoped 配置（探测失败返回空表） */
export function getBuiltinTypescriptScopedServers(appPath: string): Record<string, ScopedLspServerConfig> {
  const cli = resolveBundledTypescriptLanguageServerCli(appPath);
  if (!cli) return {};

  const nodeCmd = process.platform === 'win32' ? 'node.exe' : 'node';
  return {
    'plugin:yuna-builtin:typescript': {
      command: nodeCmd,
      args: [cli, '--stdio'],
      extensionToLanguage: {
        '.ts': 'typescript',
        '.tsx': 'typescriptreact',
        '.mts': 'typescript',
        '.cts': 'typescript',
        '.js': 'javascript',
        '.jsx': 'javascriptreact',
        '.mjs': 'javascript',
        '.cjs': 'javascript',
      },
      transport: 'stdio',
      scope: 'builtin',
      source: 'yuna-builtin',
    },
  };
}
