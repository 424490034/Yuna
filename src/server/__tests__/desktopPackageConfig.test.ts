/**
 * @jest-environment node
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { verifyDesktopPackageConfig } from '../../../scripts/verify-desktop-package';

/** 读取仓库 package.json */
const loadPackage = async (): Promise<Record<string, unknown>> =>
  JSON.parse(
    await readFile(path.join(process.cwd(), 'package.json'), 'utf8'),
  ) as Record<string, unknown>;

/** 判断检查是否全部通过 */
const allPassed = (
  checks: Array<{ ok: boolean }>,
): boolean => checks.every((item) => item.ok);

describe('桌面安装包配置校验', () => {
  it('当前配置协议、文件关联与资源完整', async () => {
    const checks = verifyDesktopPackageConfig(await loadPackage());
    const failed = checks.filter((item) => !item.ok);
    expect(failed).toEqual([]);
    expect(allPassed(checks)).toBe(true);
  });

  it('缺少 magnet 协议时失败', async () => {
    const pkg = await loadPackage();
    const build = pkg.build as Record<string, unknown>;
    build.protocols = [
      {
        name: 'Yuna Protocol',
        schemes: ['yuna'],
      },
    ];
    const checks = verifyDesktopPackageConfig(pkg);
    expect(checks.find((item) => item.id === 'protocol-magnet')?.ok).toBe(
      false,
    );
  });

  it('缺少 Linux MimeType 时失败', async () => {
    const pkg = await loadPackage();
    const build = pkg.build as Record<string, unknown>;
    const linux = build.linux as Record<string, unknown>;
    delete linux.mimeTypes;
    const checks = verifyDesktopPackageConfig(pkg);
    expect(
      checks.find((item) => item.id === 'linux-mime-x-scheme-handler/yuna')
        ?.ok,
    ).toBe(false);
  });

  it('NSIS 不是向导式安装或不允许改目录时失败', async () => {
    const pkg = await loadPackage();
    const build = pkg.build as Record<string, unknown>;
    const nsis = build.nsis as Record<string, unknown>;
    nsis.oneClick = true;
    nsis.allowToChangeInstallationDirectory = false;
    const checks = verifyDesktopPackageConfig(pkg);
    expect(checks.find((item) => item.id === 'nsis-one-click')?.ok).toBe(false);
    expect(checks.find((item) => item.id === 'nsis-change-dir')?.ok).toBe(
      false,
    );
  });

  it('Windows 可执行名不是 yuna 时失败', async () => {
    const pkg = await loadPackage();
    const build = pkg.build as Record<string, unknown>;
    const win = build.win as Record<string, unknown>;
    win.executableName = 'other';
    const checks = verifyDesktopPackageConfig(pkg);
    expect(
      checks.find((item) => item.id === 'win-executable-name')?.ok,
    ).toBe(false);
  });

  it('NSIS include 文件缺失时失败', async () => {
    const pkg = await loadPackage();
    const build = pkg.build as Record<string, unknown>;
    const nsis = build.nsis as Record<string, unknown>;
    nsis.include = './assets/not-found.nsh';
    const checks = verifyDesktopPackageConfig(pkg, {
      rootDir: process.cwd(),
    });
    expect(
      checks.find((item) => item.id === 'nsis-include-exists')?.ok,
    ).toBe(false);
  });

  it('macOS torrent 缺少 MIME 类型时失败', async () => {
    const pkg = await loadPackage();
    const build = pkg.build as Record<string, unknown>;
    const mac = build.mac as Record<string, unknown>;
    const associations = mac.fileAssociations as Array<
      Record<string, unknown>
    >;
    delete associations[0].mimeType;
    const checks = verifyDesktopPackageConfig(pkg);
    expect(checks.find((item) => item.id === 'mac-torrent-mime')?.ok).toBe(
      false,
    );
  });
});
