/**
 * typecheck-split.mjs
 * 并行运行 main / renderer 两个独立 TS 编译单元的类型检查。
 * 使用 tsgo（TypeScript 原生编译器）替代 tsc，约 10 倍提速；
 * 两单元并行执行，峰值内存为两进程并存（约 3GB）。
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// tsgo 是原生二进制，通过包内 bin 脚本启动
const tsgo = path.join(root, 'node_modules', '@typescript', 'native-preview', 'bin', 'tsgo');

// 分区编译单元：并行校验，任一失败整体退出非 0
const projects = ['tsconfig.main.json', 'tsconfig.renderer.json'];

const results = await Promise.all(
  projects.map(
    (project) =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [tsgo, '--noEmit', '-p', project], {
          cwd: root,
          stdio: 'inherit',
        });
        child.on('close', (code) => resolve(code === 0));
      }),
  ),
);

process.exit(results.every(Boolean) ? 0 : 1);
