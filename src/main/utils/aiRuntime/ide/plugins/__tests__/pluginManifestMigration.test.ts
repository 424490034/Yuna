/**
 * @jest-environment node
 */
// info 清单迁移用例：新命名空间清单优先，旧生态位置保持兼容
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isRecognizedPluginDirectorySync,
  pluginContentRootFromManifestPath,
  resolveClaudePluginManifestPathSync,
  resolveMarketplaceManifestPathSync,
  resolvePluginManifestPathSync,
  writeJsonAtomic,
} from '../pluginFs';

// info 用例临时根目录
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-migrate-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** 在指定相对位置写清单并返回插件目录 */
function makeDir(name: string, manifestRel: string): string {
  const dir = path.join(tmpRoot, name);
  fs.mkdirSync(path.dirname(path.join(dir, manifestRel)), { recursive: true });
  writeJsonAtomic(path.join(dir, manifestRel), { name });
  return dir;
}

describe('插件清单迁移兼容', () => {
  test('.omp-plugin/plugin.json 可被识别且优先于 .claude-plugin', () => {
    const dir = makeDir('p1', '.omp-plugin/plugin.json');
    fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
    writeJsonAtomic(path.join(dir, '.claude-plugin', 'plugin.json'), { name: 'legacy' });
    expect(resolveClaudePluginManifestPathSync(dir)).toBe(path.join(dir, '.omp-plugin', 'plugin.json'));
    expect(resolvePluginManifestPathSync(dir)).toBe(path.join(dir, '.omp-plugin', 'plugin.json'));
    expect(isRecognizedPluginDirectorySync(dir)).toBe(true);
    expect(pluginContentRootFromManifestPath(path.join(dir, '.omp-plugin', 'plugin.json'))).toBe(dir);
  });

  test('仅有 .claude-plugin 时旧位置继续可用', () => {
    const dir = makeDir('p2', '.claude-plugin/plugin.json');
    expect(resolveClaudePluginManifestPathSync(dir)).toBe(path.join(dir, '.claude-plugin', 'plugin.json'));
    expect(resolvePluginManifestPathSync(dir)).toBe(path.join(dir, '.claude-plugin', 'plugin.json'));
  });
});

describe('市场清单迁移兼容', () => {
  test('.omp-plugin/marketplace.json 优先于 .claude-plugin 与根位置', () => {
    const dir = path.join(tmpRoot, 'mkt1');
    fs.mkdirSync(path.join(dir, '.omp-plugin'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
    writeJsonAtomic(path.join(dir, '.omp-plugin', 'marketplace.json'), { name: 'omp' });
    writeJsonAtomic(path.join(dir, '.claude-plugin', 'marketplace.json'), { name: 'claude' });
    writeJsonAtomic(path.join(dir, 'marketplace.json'), { name: 'root' });
    expect(resolveMarketplaceManifestPathSync(dir)).toBe(path.join(dir, '.omp-plugin', 'marketplace.json'));
  });

  test('缺少 .omp-plugin 时回落到 .claude-plugin 再回落到根位置', () => {
    const claudeDir = path.join(tmpRoot, 'mkt2');
    fs.mkdirSync(path.join(claudeDir, '.claude-plugin'), { recursive: true });
    writeJsonAtomic(path.join(claudeDir, '.claude-plugin', 'marketplace.json'), { name: 'claude' });
    writeJsonAtomic(path.join(claudeDir, 'marketplace.json'), { name: 'root' });
    expect(resolveMarketplaceManifestPathSync(claudeDir)).toBe(path.join(claudeDir, '.claude-plugin', 'marketplace.json'));

    const rootDir = path.join(tmpRoot, 'mkt3');
    fs.mkdirSync(rootDir, { recursive: true });
    writeJsonAtomic(path.join(rootDir, 'marketplace.json'), { name: 'root' });
    expect(resolveMarketplaceManifestPathSync(rootDir)).toBe(path.join(rootDir, 'marketplace.json'));
  });
});
