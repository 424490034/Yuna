// check-gate 入口：装配真实 effects 后交给执行流层判定与调度。
//
// 用法：
//   tsx scripts/check-gate.ts              指纹一致跳过，否则执行 check:fast
//   tsx scripts/check-gate.ts --force      跳过指纹判定强制检查
//   tsx scripts/check-gate.ts --dry-run    仅打印判定，不执行检查不写记录
// 记录落盘于 node_modules/.cache/check-gate/record.json；能力装配见 check-gate-effects.ts。
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseGateArgs } from './lib/check-gate-core';
import { createEffects } from './lib/check-gate-effects';
import { runCheckGate } from './lib/check-gate-run';

// 仓库根目录（本脚本位于 scripts/ 下）
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// 主流程：参数非法或执行异常统一非零退出，供 pre-commit 阻断
try {
  const options = parseGateArgs(process.argv.slice(2));
  process.exitCode = runCheckGate({ force: options.force, dryRun: options.dryRun, effects: createEffects(ROOT) });
} catch (error) {
  console.error(`[check-gate] ${(error as Error).message}`);
  process.exitCode = 1;
}
