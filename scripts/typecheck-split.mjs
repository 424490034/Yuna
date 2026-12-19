/**
 * typecheck-split.mjs
 * 运行 main / renderer 两个独立 TS 编译单元的类型检查。
 * 使用 tsgo（TypeScript 原生编译器）替代 tsc，约 10 倍提速；
 * 默认逐单元串行（峰值约 2.5GB，防换页卡顿），--parallel 显式双单元并行（峰值约 4.4GB）。
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// tsgo 是原生二进制，通过包内 bin 脚本启动
const tsgo = path.join(root, 'node_modules', '@typescript', 'native-preview', 'bin', 'tsgo');

// 分区编译单元：任一失败整体退出非 0
const projects = ['tsconfig.main.json', 'tsconfig.renderer.json'];

// 串行是默认模式（内存友好）；仅显式传 --parallel 才双单元并行，--serial 保留兼容
const serial = !process.argv.includes('--parallel');

/** 执行单个编译单元的类型检查 */
function runProject(project) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [tsgo, '--noEmit', '-p', project], {
      cwd: root,
      stdio: 'inherit',
    });
    child.on('close', (code) => resolve(code === 0));
  });
}

if (serial) {
  // 串行模式：逐单元跑完释放再起下一个，峰值锁定单 tsgo 内存
  const results = [];
  for (const project of projects) {
    results.push(await runProject(project));
  }
  process.exit(results.every(Boolean) ? 0 : 1);
} else {
  // 并行模式：双单元同时执行，总时长最短
  const results = await Promise.all(projects.map((project) => runProject(project)));
  process.exit(results.every(Boolean) ? 0 : 1);
}
