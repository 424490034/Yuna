/**
 * @jest-environment node
 */
// info 网关目录静态依赖断言：整个目录（含测试）不得出现旧域 Agent 标识
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// info 旧域 Agent 标识（运行时拼接，避免断言文件自身命中）
const LEGACY_AGENT = ['System', 'AiAgent'].join('');

// info 递归收集目录下的 TypeScript 源文件
function collectSources(dir: string): string[] {
  const files: string[] = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const child = path.join(dir, item.name);
    if (item.isDirectory()) {
      files.push(...collectSources(child));
    } else if (item.isFile() && child.endsWith('.ts')) {
      files.push(child);
    }
  }
  return files;
}

describe('gateway 旧域 Agent 依赖', () => {
  // info 网关目录内所有 TypeScript 文件均不得引用旧域 Agent
  it('gateway 目录不再引用旧域 Agent', () => {
    // info 网关根目录
    const root = path.join(__dirname, '..');
    // info 命中旧域 Agent 标识的文件
    const offenders = collectSources(root)
      .filter((file) => readFileSync(file, 'utf8').includes(LEGACY_AGENT))
      .map((file) => path.relative(root, file));

    expect(offenders).toEqual([]);
  });
});
