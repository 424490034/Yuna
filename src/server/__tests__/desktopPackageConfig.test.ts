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
});
