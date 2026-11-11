// info Yuna Browser Relay 安装测试：扩展写入独立目录并用引擎版本盖章
import { readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const userDataDir = path.join(os.tmpdir(), `yuna-relay-test-${process.pid}`);

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => userDataDir,
  },
  shell: {
    openPath: jest.fn(async () => ''),
  },
}));

import {
  installBrowserRelayExtension,
  resolveBrowserRelayExtensionDir,
} from '../browserRelayCore';

describe('browserRelayCore 扩展安装', () => {
  afterEach(async () => {
    await rm(userDataDir, { recursive: true, force: true });
  });

  it('写入 Yuna 扩展目录并盖章引擎版本', async () => {
    const dir = await installBrowserRelayExtension('18.16.0');
    expect(dir).toBe(resolveBrowserRelayExtensionDir());

    const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as {
      name?: string;
      version_name?: string;
      icons?: Record<string, string>;
    };
    expect(manifest.name).toBe('yuna浏览器控件');
    expect(manifest.version_name).toBe('18.16.0');
    expect(manifest.icons?.['128']).toBe('icons/128.png');

    const icon = await readFile(path.join(dir, 'icons', '128.png'));
    expect(icon.length).toBeGreaterThan(0);

    const background = await readFile(path.join(dir, 'background.js'), 'utf8');
    expect(background.startsWith('const OMP_INSTALL_VERSION = "18.16.0";')).toBe(true);
  });

  it('引擎版本缺失时拒绝安装', async () => {
    await expect(installBrowserRelayExtension('')).rejects.toThrow(/引擎版本/);
  });
});
