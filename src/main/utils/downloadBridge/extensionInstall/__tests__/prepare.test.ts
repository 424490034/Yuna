import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  hasPreparedExtensionManifest,
  isExtensionInstallBrowser,
  prepareExtensionManifest,
} from '../prepare';

describe('extensionInstall prepare', () => {
  let directory = '';

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-extension-'));
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  /** 写入源清单 */
  const writeSource = (name: string, manifest: object): void => {
    fs.writeFileSync(
      path.join(directory, name),
      JSON.stringify(manifest, null, 2),
    );
  };

  it('为 Chrome 与 Edge 复制标准 manifest.json', async () => {
    writeSource('manifest.chrome.json', {
      manifest_version: 3,
      name: 'Browser capture',
      version: '1.2.3',
    });

    for (const browser of ['chrome', 'edge'] as const) {
      const result = await prepareExtensionManifest(browser, directory);
      expect(result).toMatchObject({
        ok: true,
        browser,
        name: 'Browser capture',
        version: '1.2.3',
      });
      const prepared = JSON.parse(
        fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'),
      );
      expect(prepared.manifest_version).toBe(3);
      expect(await hasPreparedExtensionManifest(directory)).toBe(true);
    }
  });

  it('为 Firefox 使用 Firefox 源清单', async () => {
    writeSource('manifest.firefox.json', {
      manifest_version: 3,
      name: 'Browser capture',
      version: '2.0.0',
    });

    const result = await prepareExtensionManifest('firefox', directory);
    expect(result.ok).toBe(true);
    expect(result.sourcePath).toBe(
      path.join(directory, 'manifest.firefox.json'),
    );
  });

  it('源清单缺失时返回可诊断失败', async () => {
    const result = await prepareExtensionManifest('chrome', directory);
    expect(result.ok).toBe(false);
    expect(result.manifestPath).toBeNull();
    expect(result.reason).toBeTruthy();
  });

  it('源清单结构非法时拒绝生成', async () => {
    writeSource('manifest.chrome.json', { name: 'missing version' });
    const result = await prepareExtensionManifest('chrome', directory);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('manifest_version');
  });

  it('校验浏览器类型', () => {
    expect(isExtensionInstallBrowser('chrome')).toBe(true);
    expect(isExtensionInstallBrowser('firefox')).toBe(true);
    expect(isExtensionInstallBrowser('safari')).toBe(false);
    expect(isExtensionInstallBrowser(null)).toBe(false);
  });
});
