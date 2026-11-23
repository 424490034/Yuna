import path from 'node:path';
import { verifyDesktopPackageFile } from './verify-desktop-package';

/**
 * CLI 入口
 */
const main = async (): Promise<void> => {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const configIndex = args.indexOf('--config');
  const configPath = path.resolve(
    configIndex >= 0
      ? (args[configIndex + 1] ?? 'package.json')
      : 'package.json',
  );
  const rootIndex = args.indexOf('--root');
  const rootDir = path.resolve(
    rootIndex >= 0 ? (args[rootIndex + 1] ?? '.') : path.dirname(configPath),
  );
  const checks = await verifyDesktopPackageFile(configPath, { rootDir });
  const failed = checks.filter((item) => !item.ok);
  if (json) {
    process.stdout.write(
      `${JSON.stringify({ configPath, checks, failed: failed.length }, null, 2)}\n`,
    );
  } else {
    checks.forEach((item) => {
      process.stdout.write(
        `${item.ok ? 'PASS' : 'FAIL'}\t${item.id}\t${item.detail}\n`,
      );
    });
    process.stdout.write(
      `桌面安装包配置与集成：${checks.length - failed.length}/${checks.length} 通过\n`,
    );
  }
  if (failed.length > 0) {
    process.exitCode = 1;
  }
};

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
