// 门禁资源上限测试：校验 lint 分片入口、堆上限、Jest 并发与 typecheck 默认串行
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** 仓库根目录 */
const root = path.resolve(__dirname, '..', '..');

/** 根 package.json 中本测试关心的字段 */
interface RootPackageJson {
  /** npm 脚本清单 */
  scripts: Record<string, string>;
  /** Jest 默认配置 */
  jest: {
    /** 最大 worker 数 */
    maxWorkers?: number | string;
    /** 空闲 worker 内存上限 */
    workerIdleMemoryLimit?: string;
  };
}

/** 读取根 package.json */
function readPackageJson(): RootPackageJson {
  return JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as RootPackageJson;
}

describe('门禁资源上限', () => {
  it('全量 lint 走分片执行器，lint:fix 堆上限降到 4096', () => {
    const pkg = readPackageJson();
    expect(pkg.scripts.lint).toContain('scripts/lint-shard.mjs');
    expect(pkg.scripts['lint:fix']).toContain('--max-old-space-size=4096');
    expect(pkg.scripts['lint:fix']).not.toContain('--max-old-space-size=8192');
  });

  it('lint:changed 堆上限降到 4096', () => {
    const source = readFileSync(path.join(root, 'scripts', 'lint-changed.mjs'), 'utf8');
    expect(source).toContain("'--max-old-space-size=4096'");
    expect(source).not.toContain('--max-old-space-size=8192');
  });

  it('typecheck-split 默认串行，仅 --parallel 才并行', () => {
    const source = readFileSync(path.join(root, 'scripts', 'typecheck-split.mjs'), 'utf8');
    expect(source).toContain("const serial = !process.argv.includes('--parallel');");
  });

  it('Jest 配置了 maxWorkers 与 workerIdleMemoryLimit', () => {
    const pkg = readPackageJson();
    expect(pkg.jest.maxWorkers).toBeDefined();
    expect(Number(pkg.jest.maxWorkers)).toBeLessThanOrEqual(4);
    expect(pkg.jest.workerIdleMemoryLimit).toBe('1024MB');
  });

  it('lint-shard --dry-run 能划分出非空分片且分片数不超过默认上限', () => {
    /** 试运行输出 */
    const output = execFileSync(process.execPath, ['scripts/lint-shard.mjs', '--dry-run'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 120_000,
    });
    /** 分片行列表 */
    const shardLines = output.split(/\r?\n/).filter((line) => line.trim().startsWith('·'));
    expect(shardLines.length).toBeGreaterThan(0);
    expect(shardLines.length).toBeLessThanOrEqual(4);
    expect(output).toMatch(/共 \d+ 个源码文件/);
  });
});
