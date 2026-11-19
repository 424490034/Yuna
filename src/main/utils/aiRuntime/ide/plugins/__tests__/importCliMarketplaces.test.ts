/**
 * @jest-environment node
 */
// info CLI 市场导入用例：本地物化优先、远程源映射、幂等去重、失败软降级
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// info 隔离持久层：导入逻辑只关心调用与返回值
const loadKnownMarketplaces = jest.fn();
const addMarketplaceFromInput = jest.fn();
const addLocalDirectoryMarketplace = jest.fn();
jest.mock('../marketplaceStore', () => ({
  loadKnownMarketplaces: (...args: unknown[]) => loadKnownMarketplaces(...args),
  addMarketplaceFromInput: (...args: unknown[]) => addMarketplaceFromInput(...args),
  addLocalDirectoryMarketplace: (...args: unknown[]) => addLocalDirectoryMarketplace(...args),
}));

import { importCliMarketplaces } from '../importCliMarketplaces';

// info 用例临时根目录
let tmpRoot: string;
// info 模拟家目录
let homeDir: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-cli-import-'));
  homeDir = path.join(tmpRoot, 'home');
  fs.mkdirSync(path.join(homeDir, '.claude', 'plugins'), { recursive: true });
  loadKnownMarketplaces.mockReset().mockReturnValue({});
  addMarketplaceFromInput.mockReset().mockImplementation(async (input: string) => ({ name: `remote-${path.basename(input)}`, replaced: false }));
  addLocalDirectoryMarketplace.mockReset().mockImplementation(async (dir: string) => ({ name: path.basename(dir), replaced: false }));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** 写 CLI known_marketplaces.json */
function writeCliConfig(entries: Record<string, unknown>): void {
  fs.writeFileSync(
    path.join(homeDir, '.claude', 'plugins', 'known_marketplaces.json'),
    JSON.stringify(entries, null, 2),
    'utf-8',
  );
}

/** 创建本地物化市场目录（含 marketplace.json） */
function makeMaterializedMarket(name: string): string {
  const dir = path.join(homeDir, '.claude', 'plugins', 'marketplaces', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'marketplace.json'), JSON.stringify({ name, plugins: [] }), 'utf-8');
  return dir;
}

describe('importCliMarketplaces', () => {
  test('本地物化目录原位接入（零网络）', async () => {
    const dir = makeMaterializedMarket('local-market');
    writeCliConfig({ 'local-market': { installLocation: dir } });

    const result = await importCliMarketplaces({ homeDir });

    expect(addLocalDirectoryMarketplace).toHaveBeenCalledWith(dir);
    expect(result.imported).toEqual([{ name: 'local-market', mode: 'local' }]);
    expect(result.failed).toEqual([]);
  });

  test('无本地物化时按 CLI 源类型映射远程源', async () => {
    writeCliConfig({
      'gh-market': { source: { source: 'github', repo: 'owner/repo' } },
      'git-market': { source: { source: 'git', url: 'https://example.com/m.git' } },
    });

    const result = await importCliMarketplaces({ homeDir });

    expect(addMarketplaceFromInput).toHaveBeenCalledWith('owner/repo');
    expect(addMarketplaceFromInput).toHaveBeenCalledWith('https://example.com/m.git');
    expect(result.imported).toEqual([
      { name: 'remote-repo', mode: 'remote' },
      { name: 'remote-m.git', mode: 'remote' },
    ]);
  });

  test('已存在同名市场时跳过（幂等）', async () => {
    const dir = makeMaterializedMarket('existing-market');
    writeCliConfig({ 'cli-name': { installLocation: dir } });
    loadKnownMarketplaces.mockReturnValue({
      'existing-market': { name: 'existing-market', source: { kind: 'directory', path: dir, raw: dir } },
    });

    const result = await importCliMarketplaces({ homeDir });

    expect(addLocalDirectoryMarketplace).not.toHaveBeenCalled();
    expect(result.imported).toEqual([]);
    expect(result.skipped).toEqual([{ name: 'existing-market', reason: 'already-exists' }]);
  });

  test('相同远程源不同 CLI 名称时按源去重', async () => {
    writeCliConfig({ 'cli-alias': { source: { source: 'github', repo: 'owner/repo' } } });
    loadKnownMarketplaces.mockReturnValue({
      'other-name': { name: 'other-name', source: { kind: 'github', repo: 'owner/repo', raw: 'owner/repo' } },
    });

    const result = await importCliMarketplaces({ homeDir });

    expect(addMarketplaceFromInput).not.toHaveBeenCalled();
    expect(result.skipped).toEqual([{ name: 'cli-alias', reason: 'duplicate-source' }]);
  });

  test('重复触发第二次全部跳过', async () => {
    const dir = makeMaterializedMarket('repeat-market');
    writeCliConfig({ 'repeat-market': { installLocation: dir } });

    await importCliMarketplaces({ homeDir });
    loadKnownMarketplaces.mockReturnValue({
      'repeat-market': { name: 'repeat-market', source: { kind: 'directory', path: dir, raw: dir } },
    });
    const second = await importCliMarketplaces({ homeDir });

    expect(addLocalDirectoryMarketplace).toHaveBeenCalledTimes(1);
    expect(second.imported).toEqual([]);
    expect(second.skipped).toEqual([{ name: 'repeat-market', reason: 'already-exists' }]);
  });

  test('installLocation 缺失时回落到 CLI 市场缓存目录', async () => {
    const dir = makeMaterializedMarket('fallback-market');
    writeCliConfig({ 'fallback-market': { source: { source: 'directory', path: '' } } });

    const result = await importCliMarketplaces({ homeDir });

    expect(addLocalDirectoryMarketplace).toHaveBeenCalledWith(dir);
    expect(result.imported).toEqual([{ name: 'fallback-market', mode: 'local' }]);
  });

  test('不支持源类型记录失败但不阻断其他市场', async () => {
    const dir = makeMaterializedMarket('good-market');
    writeCliConfig({
      'bad-market': { source: { source: 'npm' } },
      'good-market': { installLocation: dir },
    });

    const result = await importCliMarketplaces({ homeDir });

    expect(result.failed).toEqual([{ name: 'bad-market', error: 'unsupported-source' }]);
    expect(result.imported).toEqual([{ name: 'good-market', mode: 'local' }]);
  });

  test('单个市场导入抛错时记录原因继续处理', async () => {
    writeCliConfig({
      'broken-market': { source: { source: 'github', repo: 'owner/broken' } },
      'ok-market': { source: { source: 'github', repo: 'owner/ok' } },
    });
    addMarketplaceFromInput.mockRejectedValueOnce(new Error('network-down')).mockImplementationOnce(async () => ({
      name: 'ok',
      replaced: false,
    }));

    const result = await importCliMarketplaces({ homeDir });

    expect(result.failed).toEqual([{ name: 'broken-market', error: 'network-down' }]);
    expect(result.imported).toEqual([{ name: 'ok', mode: 'remote' }]);
  });

  test('CLI 配置不存在时返回空结果', async () => {
    const result = await importCliMarketplaces({ homeDir });
    expect(result).toEqual({ imported: [], failed: [], skipped: [] });
  });
});
