import { readFileSync } from 'node:fs';
import path from 'node:path';

// 仓库根目录，测试与脚本均以此为基准读取源码文本
const root = path.resolve(__dirname, '..', '..');

// 读取仓库内脚本源码，用于校验执行顺序
function readScript(relativePath: string): string {
  return readFileSync(path.join(root, relativePath), 'utf8');
}

describe('install-all rust order', () => {
  it('builds rust after binaries, verifies it, and runs before worker bundle', () => {
    const text = readScript('scripts/install-all.mjs');
    const binaries = text.indexOf("run('pnpm', ['run', 'binaries:download'])");
    const rust = text.indexOf('scripts/ide-rust/build.ts');
    const verify = text.indexOf('scripts/ide-rust/verify.ts');
    const worker = text.indexOf("run('node', ['scripts/bundle-ide-tool.mjs'])");
    expect(binaries).toBeGreaterThan(-1);
    expect(rust).toBeGreaterThan(binaries);
    expect(verify).toBeGreaterThan(rust);
    expect(worker).toBeGreaterThan(verify);
  });
});

describe('package rust order', () => {
  it('runs release rust build then verify serially before the parallel phase', () => {
    const text = readScript('scripts/package-timer.mjs');
    const rust = text.indexOf('scripts/ide-rust/build.ts --ensure --profile release');
    const verify = text.indexOf('scripts/ide-rust/verify.ts');
    const parallel = text.indexOf('await runParallel(parallelTasks)');
    expect(rust).toBeGreaterThan(-1);
    expect(verify).toBeGreaterThan(rust);
    expect(parallel).toBeGreaterThan(verify);
  });
});
