/**
 * 自定义分享脚本单测（受控目录、执行边界、失败回退）
 *
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CUSTOM_SHARE_DIR_NAME,
  MAX_CUSTOM_SHARE_BYTES,
  normalizeCustomShareResult,
  resolveCustomShareScript,
  runCustomShare,
  type CustomShareImporter,
} from '../customShareCore';

/** 临时根目录 */
let tmpRoot: string;
/** 受控分享脚本目录 */
let shareDir: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-share-'));
  shareDir = path.join(tmpRoot, CUSTOM_SHARE_DIR_NAME);
  fs.mkdirSync(shareDir, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** 构造固定返回模块的导入器 */
function importerOf(module: unknown): CustomShareImporter {
  return async () => module as { default?: unknown };
}

/** 在受控目录写入候选脚本 */
function writeCandidate(name: string, content: string): void {
  fs.writeFileSync(path.join(shareDir, name), content, 'utf8');
}

describe('自定义分享脚本定位', () => {
  it('目录不存在时返回 null', async () => {
    fs.rmSync(shareDir, { recursive: true, force: true });
    await expect(resolveCustomShareScript(shareDir)).resolves.toBeNull();
  });

  it('按候选顺序命中首个存在的脚本', async () => {
    writeCandidate('share.js', 'module.exports = () => undefined;');
    writeCandidate('share.mjs', 'export default () => undefined;');
    const resolved = await resolveCustomShareScript(shareDir);
    expect(resolved).not.toBeNull();
    expect(path.basename(resolved ?? '')).toBe('share.mjs');
  });

  it('忽略非候选文件名', async () => {
    writeCandidate('custom-share.mjs', 'export default () => undefined;');
    await expect(resolveCustomShareScript(shareDir)).resolves.toBeNull();
  });

  it('拒绝超大脚本', async () => {
    writeCandidate('share.js', 'x'.repeat(MAX_CUSTOM_SHARE_BYTES + 1));
    await expect(resolveCustomShareScript(shareDir)).resolves.toBeNull();
  });

  it('拒绝目录占位', async () => {
    fs.mkdirSync(path.join(shareDir, 'share.js'));
    await expect(resolveCustomShareScript(shareDir)).resolves.toBeNull();
  });
});

describe('自定义分享脚本执行', () => {
  /** 片段文件路径 */
  const filePath = path.join(os.tmpdir(), 'clip-demo.md');

  it('无脚本时保持未处理，调用方继续主流程', async () => {
    const fn = jest.fn();
    const result = await runCustomShare({
      dir: shareDir,
      filePath,
      importer: importerOf({ default: fn }),
    });
    expect(result).toEqual({ handled: false });
    expect(fn).not.toHaveBeenCalled();
  });

  it('默认导入器可加载受控目录内的 cjs 脚本', async () => {
    writeCandidate('share.cjs', 'module.exports = () => ({ message: "已处理" });');
    const result = await runCustomShare({ dir: shareDir, filePath });
    expect(result).toEqual({ handled: true, message: '已处理' });
  });

  it('把片段路径传给脚本并识别字符串地址', async () => {
    writeCandidate('share.mjs', 'export default () => undefined;');
    const fn = jest.fn().mockResolvedValue('https://example.com/s/1');
    const result = await runCustomShare({
      dir: shareDir,
      filePath,
      importer: importerOf({ default: fn }),
    });
    expect(fn).toHaveBeenCalledWith(filePath);
    expect(result).toEqual({ handled: true, url: 'https://example.com/s/1' });
  });

  it('对象结果保留地址与提示', async () => {
    writeCandidate('share.mjs', 'export default () => undefined;');
    const result = await runCustomShare({
      dir: shareDir,
      filePath,
      importer: importerOf({
        default: async () => ({ url: 'https://example.com/s/2', message: '已发布' }),
      }),
    });
    expect(result).toEqual({
      handled: true,
      url: 'https://example.com/s/2',
      message: '已发布',
    });
  });

  it('非 http(s) 字符串按提示处理', async () => {
    writeCandidate('share.mjs', 'export default () => undefined;');
    const result = await runCustomShare({
      dir: shareDir,
      filePath,
      importer: importerOf({ default: async () => 'javascript:alert(1)' }),
    });
    expect(result).toEqual({ handled: true, message: 'javascript:alert(1)' });
  });

  it('脚本抛出异常时标记失败且不向调用方抛错', async () => {
    writeCandidate('share.mjs', 'export default () => undefined;');
    const result = await runCustomShare({
      dir: shareDir,
      filePath,
      importer: importerOf({
        default: async () => {
          throw new Error('publish failed');
        },
      }),
    });
    expect(result.handled).toBe(false);
    expect(result.error).toContain('publish failed');
  });

  it('默认导出非函数时标记失败', async () => {
    writeCandidate('share.mjs', 'export default 42;');
    const result = await runCustomShare({
      dir: shareDir,
      filePath,
      importer: importerOf({ default: 42 }),
    });
    expect(result.handled).toBe(false);
    expect(result.error).toContain('默认导出');
  });

  it('加载脚本失败时标记失败', async () => {
    writeCandidate('share.mjs', 'export default () => undefined;');
    const importer: CustomShareImporter = async () => {
      throw new Error('load failed');
    };
    const result = await runCustomShare({ dir: shareDir, filePath, importer });
    expect(result.handled).toBe(false);
    expect(result.error).toContain('load failed');
  });

  it('脚本超时后标记失败且不阻塞调用方', async () => {
    writeCandidate('share.mjs', 'export default () => undefined;');
    const result = await runCustomShare({
      dir: shareDir,
      filePath,
      importer: importerOf({ default: () => new Promise(() => undefined) }),
      timeoutMs: 10,
    });
    expect(result.handled).toBe(false);
    expect(result.error).toContain('超时');
  });

  it('脚本加载挂起时同样按超时失败并回退默认流程', async () => {
    writeCandidate('share.mjs', 'export default () => undefined;');
    /** 永不结算的模块导入 */
    const importer: CustomShareImporter = () =>
      new Promise<{ default?: unknown }>(() => undefined);
    const result = await runCustomShare({
      dir: shareDir,
      filePath,
      importer,
      timeoutMs: 10,
    });
    expect(result.handled).toBe(false);
    expect(result.error).toContain('超时');
  }, 1000);
});

describe('自定义分享结果归一', () => {
  it('空结果返回空对象', () => {
    expect(normalizeCustomShareResult(undefined)).toEqual({});
    expect(normalizeCustomShareResult(null)).toEqual({});
    expect(normalizeCustomShareResult('')).toEqual({});
  });

  it('仅把 http(s) 地址识别为可展示地址', () => {
    expect(
      normalizeCustomShareResult({ url: 'file:///etc/passwd', message: '本地文件' }),
    ).toEqual({ message: '本地文件' });
    expect(normalizeCustomShareResult({ url: 'ftp://example.com/a' })).toEqual({});
    expect(normalizeCustomShareResult('http://example.com/a')).toEqual({
      url: 'http://example.com/a',
    });
  });

  it('提示文本按上限截断', () => {
    const long = 'x'.repeat(5000);
    const result = normalizeCustomShareResult({ message: long });
    expect(result.message?.length).toBe(2000);
  });
});
