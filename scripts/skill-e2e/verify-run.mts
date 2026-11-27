/**
 * 独立验证入口：迁移 + 去重（绕过实机 DOM 时序与进程级缓存的一次性状态）
 * 由实机验证脚本以子进程方式调用，输出机器可读结果行。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { verifyMigration } from './verify-migration.mts';
import { verifyDedup } from './verify-dedup.mts';

/** 临时工作区根 */
async function main(): Promise<void> {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'yuna-verify-e2e-'));
  const out: Record<string, unknown> = {};
  try {
    out.migration = await verifyMigration(root);
    out.dedup = verifyDedup();
  } finally {
    await fs.promises.rm(root, { recursive: true, force: true });
  }
  // info 单行 JSON 便于父进程解析（子进程可能有其他输出）
  console.log('VERIFY_RESULT=' + JSON.stringify(out));
}

main().catch((e) => {
  console.error('VERIFY_FAIL', e);
  process.exitCode = 1;
});
