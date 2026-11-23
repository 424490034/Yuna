/** 报告流水线端到端测试。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPipeline, runPipelineAsync } from '../pipeline';
import type { BaselineReport } from '../types';

/** 固定 git 信息，保证报告可重复。 */
const GIT = { commit: 'abc1234', branch: 'test/shard-pipeline' };

/** 固定生成时间。 */
const GENERATED_AT = '2026-11-22T00:00:00.000Z';

/** 创建包含样例测试的临时仓库。 */
function createRepo(): string {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-shards-pipeline-'));
  const sampleDir = path.join(rootDir, 'sample');
  fs.mkdirSync(sampleDir, { recursive: true });
  fs.writeFileSync(
    path.join(sampleDir, 'alpha.test.ts'),
    "describe('alpha', () => {\n  it('a1', () => {});\n  it('a2', () => {});\n});\n",
    'utf8',
  );
  fs.writeFileSync(
    path.join(sampleDir, 'beta.test.ts'),
    "describe('beta', () => {\n  it('b1', () => {});\n});\n",
    'utf8',
  );
  return rootDir;
}

/** 读取生成的 JSON 报告。 */
function readReport(file: string): BaselineReport {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as BaselineReport;
}

/** 基础流水线选项。 */
function baseOptions(rootDir: string, outDir: string) {
  return {
    rootDir,
    mode: 'count' as const,
    shardCount: 2,
    outDir,
    dryRun: true,
    runInBand: false,
    chunkTimeoutMs: 60_000,
    generatedAt: GENERATED_AT,
    git: GIT,
  };
}

describe('runPipeline', () => {
  it('dry-run 生成计划与 JSON/Markdown 报告', () => {
    const rootDir = createRepo();
    const outDir = path.join(rootDir, 'out');
    try {
      const result = runPipeline(baseOptions(rootDir, outDir));
      expect(fs.existsSync(result.jsonPath)).toBe(true);
      expect(fs.existsSync(result.markdownPath)).toBe(true);
      const report = readReport(result.jsonPath);
      expect(report.summary.shardCount).toBe(2);
      expect(report.summary.fileCount).toBe(2);
      expect(report.summary.totalTests).toBe(3);
      expect(report.shards.every((shard) => shard.status === 'planned')).toBe(true);
      expect(fs.readFileSync(result.markdownPath, 'utf8')).toContain(
        '# 全量测试分片基线报告',
      );
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('相同输入重复执行产生一致报告', () => {
    const rootDir = createRepo();
    const outDir = path.join(rootDir, 'out');
    try {
      const first = runPipeline(baseOptions(rootDir, outDir));
      const firstJson = fs.readFileSync(first.jsonPath, 'utf8');
      const second = runPipeline(baseOptions(rootDir, outDir));
      const secondJson = fs.readFileSync(second.jsonPath, 'utf8');
      expect(secondJson).toBe(firstJson);
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('time 模式缺少历史耗时文件时报错', () => {
    const rootDir = createRepo();
    try {
      expect(() =>
        runPipeline({
          ...baseOptions(rootDir, path.join(rootDir, 'out')),
          mode: 'time',
        }),
      ).toThrow('time 模式需要 --durations');
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('并行分片缺少运行器时按计划顺序安全回退为环境失败', async () => {
    const rootDir = createRepo();
    const outDir = path.join(rootDir, 'out');
    try {
      const result = await runPipelineAsync({
        ...baseOptions(rootDir, outDir),
        dryRun: false,
        jobs: 4,
      });
      const report = readReport(result.jsonPath);
      expect(report.summary.shardCount).toBe(2);
      expect(report.shards.map((shard) => shard.id)).toEqual([0, 1]);
      expect(report.shards.every((shard) => shard.status === 'error')).toBe(true);
      expect(report.failures).toHaveLength(2);
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('没有测试文件时报错', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-shards-empty-'));
    try {
      expect(() =>
        runPipeline(baseOptions(rootDir, path.join(rootDir, 'out'))),
      ).toThrow('未发现测试文件');
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });
});
