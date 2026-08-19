/**
 * typecheck-split.mjs
 * 串行运行 main / renderer 两个独立 TS 编译单元的类型检查。
 * 每个编译单元运行在独立子进程，前一个进程结束后内存归还系统，
 * 峰值内存约为单程序全量校验的一半。
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');

// 分区编译单元：先后校验，任一失败整体退出非 0
const projects = ['tsconfig.main.json', 'tsconfig.renderer.json'];

let failed = false;

for (const project of projects) {
  const result = spawnSync(
    process.execPath,
    // 内存上限是 node 启动参数，必须位于 tsc 路径之前（tsc 不识别 V8 flag）
    ['--max-old-space-size=8192', tsc, '--noEmit', '--incremental', '-p', project],
    { cwd: root, stdio: 'inherit' },
  );

  if (result.status !== 0) {
    failed = true;
  }
}

process.exit(failed ? 1 : 0);
