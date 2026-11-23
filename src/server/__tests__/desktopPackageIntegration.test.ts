/**
 * @jest-environment node
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { verifyInstallerScript } from '../../../scripts/desktop-package/installer';
import { verifyRuntimeIntegration } from '../../../scripts/desktop-package/runtime';

/** 读取仓库文件 */
const readRepoFile = async (relativePath: string): Promise<string> =>
  readFile(path.join(process.cwd(), relativePath), 'utf8');

/** 判断检查是否全部通过 */
const allPassed = (checks: Array<{ ok: boolean }>): boolean =>
  checks.every((item) => item.ok);

describe('桌面安装器与运行时集成校验', () => {
  it('当前 installer.nsh 覆盖安装、协议、文件关联与卸载清理', async () => {
    const source = await readRepoFile('assets/installer.nsh');
    const checks = verifyInstallerScript(source, { executableName: 'yuna' });
    expect(checks.filter((item) => !item.ok)).toEqual([]);
    expect(allPassed(checks)).toBe(true);
  });

  it('缺少 magnet 安装注册时失败', async () => {
    const source = await readRepoFile('assets/installer.nsh');
    const broken = source.replace(
      'WriteRegStr HKCR "magnet" "URL Protocol" ""',
      '',
    );
    const checks = verifyInstallerScript(broken, { executableName: 'yuna' });
    expect(
      checks.find((item) => item.id === 'nsis-protocol-install-magnet')?.ok,
    ).toBe(false);
  });

  it('缺少 torrent OpenWithProgids 卸载清理时失败', async () => {
    const source = await readRepoFile('assets/installer.nsh');
    const broken = source.replace(
      'DeleteRegValue HKCR ".torrent\\OpenWithProgids" "Yuna.torrent"',
      '',
    );
    const checks = verifyInstallerScript(broken, { executableName: 'yuna' });
    expect(
      checks.find((item) => item.id === 'nsis-torrent-openwith-uninstall')?.ok,
    ).toBe(false);
  });

  it('缺少当前用户协议覆盖清理时失败', async () => {
    const source = await readRepoFile('assets/installer.nsh');
    const broken = source.replace(
      'DeleteRegKey HKCU "Software\\Classes\\yuna"',
      '',
    );
    const checks = verifyInstallerScript(broken, { executableName: 'yuna' });
    expect(
      checks.find((item) => item.id === 'nsis-current-user-protocol-cleanup')
        ?.ok,
    ).toBe(false);
  });

  it('当前主进程接入单实例、托盘与自启', async () => {
    const base = process.cwd();
    const checks = verifyRuntimeIntegration({
      main: await readFile(
        path.join(base, 'src/main/main.ts'),
        'utf8',
      ),
      appSettingsRuntime: await readFile(
        path.join(base, 'src/main/utils/appSettings/runtime.ts'),
        'utf8',
      ),
      appSettingsConfig: await readFile(
        path.join(base, 'src/main/utils/appSettings/config.ts'),
        'utf8',
      ),
      protocolRegistration: await readFile(
        path.join(base, 'src/main/utils/aria2/core/ProtocolRegistration.ts'),
        'utf8',
      ),
      tray: await readFile(
        path.join(base, 'src/main/utils/tray/index.tsx'),
        'utf8',
      ),
    });
    expect(checks.filter((item) => !item.ok)).toEqual([]);
  });

  it('主进程缺少单实例锁时失败', async () => {
    const main = await readRepoFile('src/main/main.ts');
    const checks = verifyRuntimeIntegration({
      main: main.replace('app.requestSingleInstanceLock()', ''),
      appSettingsRuntime: '',
      appSettingsConfig: '',
      protocolRegistration: '',
      tray: '',
    });
    expect(
      checks.find((item) => item.id === 'runtime-single-instance')?.ok,
    ).toBe(false);
  });
});
