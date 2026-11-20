/** 基线前置条件检查测试。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkIdeToolPrerequisites } from '../setup';

/** 创建临时项目根目录。 */
function createRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'omp-baseline-setup-'));
}

/** 写入指定相对路径文件。 */
function touch(root: string, relativePath: string): void {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, 'ready', 'utf8');
}

describe('checkIdeToolPrerequisites', () => {
  it('缺少 Bun 与 worker 时列出全部缺失项', () => {
    const root = createRoot();
    try {
      const status = checkIdeToolPrerequisites({ rootDir: root, platform: 'win32', arch: 'x64' });
      expect(status.missing).toEqual([
        path.join('resources', 'binaries', 'win32-x64', 'bun.exe'),
        path.join('resources', 'binaries', 'win32-x64', '.bun-version'),
        path.join('build', 'ide', 'dist', 'ide-tool-worker.js'),
      ]);
      expect(status.installHint).toContain('download-binaries.js');
      expect(status.installHint).toContain('bundle-ide-tool.mjs');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('Bun 与 worker 齐全时返回空缺失列表', () => {
    const root = createRoot();
    try {
      touch(root, 'resources/binaries/win32-x64/bun.exe');
      touch(root, 'resources/binaries/win32-x64/.bun-version');
      touch(root, 'build/ide/dist/ide-tool-worker.js');
      const status = checkIdeToolPrerequisites({ rootDir: root, platform: 'win32', arch: 'x64' });
      expect(status.missing).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('非 Windows 平台按无后缀 Bun 名称检查', () => {
    const root = createRoot();
    try {
      touch(root, 'resources/binaries/linux-x64/bun');
      touch(root, 'resources/binaries/linux-x64/.bun-version');
      const status = checkIdeToolPrerequisites({ rootDir: root, platform: 'linux', arch: 'x64' });
      expect(status.missing).toEqual([path.join('build', 'ide', 'dist', 'ide-tool-worker.js')]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
