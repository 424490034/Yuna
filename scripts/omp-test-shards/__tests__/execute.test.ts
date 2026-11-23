/** 分片执行聚合测试。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPlannedShard, executeShard, executeShardAsync } from '../execute';
import type { ShardPlan } from '../types';

/** 构造单个文件的分片计划。 */
function plan(): ShardPlan {
  return {
    id: 0,
    mode: 'count',
    files: [
      {
        path: 'src/main/a.test.ts',
        testCount: 2,
        sizeBytes: 20,
        estimatedMs: 200,
      },
    ],
    totalTests: 2,
    estimatedMs: 200,
  };
}

/** 基础执行选项。 */
const OPTIONS = { runInBand: false, chunkTimeoutMs: 30_000 };

describe('buildPlannedShard', () => {
  it('按计划构造未执行分片', () => {
    const shard = buildPlannedShard(plan());
    expect(shard.status).toBe('planned');
    expect(shard.numTotalTests).toBe(2);
    expect(shard.files).toEqual([
      {
        path: 'src/main/a.test.ts',
        testCount: 2,
        estimatedMs: 200,
        durationMs: 0,
        status: 'planned',
      },
    ]);
  });
});

describe('executeShard', () => {
  it('运行器不可用时归类为环境失败且不泄露本机路径', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-shards-exec-'));
    try {
      const executed = executeShard(plan(), rootDir, path.join(rootDir, 'jest'), OPTIONS);
      expect(executed.report.status).toBe('error');
      expect(executed.failures).toHaveLength(1);
      expect(executed.failures[0]?.category).toBe('environment');
      expect(executed.failures[0]?.reason).toBe('runner-error');
      expect(executed.failures[0]?.message).not.toContain(rootDir);
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('异步路径在运行器不可用时同样安全回退', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-shards-exec-async-'));
    try {
      const executed = await executeShardAsync(
        plan(),
        rootDir,
        path.join(rootDir, 'jest'),
        OPTIONS,
      );
      expect(executed.report.status).toBe('error');
      expect(executed.failures[0]?.category).toBe('environment');
      expect(executed.failures[0]?.message).not.toContain(rootDir);
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });
});
