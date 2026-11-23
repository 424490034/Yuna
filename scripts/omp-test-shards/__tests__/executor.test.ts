/** 分片执行器失败路径测试。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runShard, runShardAsync } from '../executor';
import type { ShardPlan } from '../types';

/** 构造仅含一个文件的分片计划。 */
function plan(): ShardPlan {
  return {
    id: 0,
    mode: 'count',
    files: [
      {
        path: 'src/main/a.test.ts',
        testCount: 1,
        sizeBytes: 10,
        estimatedMs: 100,
      },
    ],
    totalTests: 1,
    estimatedMs: 100,
  };
}

describe('runShard', () => {
  it('缺少本地 Jest 时给出明确错误', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-shards-no-jest-'));
    try {
      expect(() =>
        runShard({
          rootDir,
          plan: plan(),
          outputDir: path.join(rootDir, 'out'),
        }),
      ).toThrow('未找到本地 Jest');
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('异步执行器缺少本地 Jest 时同样明确报错', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-shards-no-jest-async-'));
    try {
      await expect(
        runShardAsync({
          rootDir,
          plan: plan(),
          outputDir: path.join(rootDir, 'out'),
        }),
      ).rejects.toThrow('未找到本地 Jest');
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });
});
