/** 分片计划测试。 */
import type { DiscoveredTestFile } from '../types';
import { createShardPlan } from '../shard';

/** 构造测试文件清单。 */
function file(path: string, testCount: number, sizeBytes = 100): DiscoveredTestFile {
  return {
    path,
    dirKey: path.slice(0, path.lastIndexOf('/')),
    testCount,
    sizeBytes,
  };
}

/** 提取各分片用例总量。 */
function testLoads(plans: ReturnType<typeof createShardPlan>): number[] {
  return plans.map((plan) => plan.totalTests).sort((left, right) => left - right);
}

describe('createShardPlan', () => {
  it('按用例数量均分且不丢失文件', () => {
    const files = [
      file('src/a/1.test.ts', 9),
      file('src/a/2.test.ts', 8),
      file('src/b/3.test.ts', 7),
      file('src/b/4.test.ts', 6),
      file('src/c/5.test.ts', 5),
      file('src/c/6.test.ts', 4),
    ];
    const plans = createShardPlan({ files, mode: 'count', shardCount: 3 });
    expect(plans).toHaveLength(3);
    expect(testLoads(plans)).toEqual([13, 13, 13]);
    const collected = plans.flatMap((plan) => plan.files.map((entry) => entry.path)).sort();
    expect(collected).toEqual(files.map((entry) => entry.path).sort());
    expect(new Set(plans.map((plan) => plan.id))).toEqual(new Set([0, 1, 2]));
  });

  it('按目录分组时不拆分同一目录', () => {
    const files = [
      file('src/main/a/1.test.ts', 2),
      file('src/main/a/2.test.ts', 2),
      file('src/renderer/b/1.test.ts', 2),
      file('src/renderer/b/2.test.ts', 2),
    ];
    const plans = createShardPlan({ files, mode: 'directory', shardCount: 2 });
    const shardByDir = new Map<string, number>();
    for (const plan of plans) {
      for (const entry of plan.files) {
        const key = entry.path.slice(0, entry.path.lastIndexOf('/'));
        const previous = shardByDir.get(key);
        if (previous === undefined) {
          shardByDir.set(key, plan.id);
        } else {
          expect(previous).toBe(plan.id);
        }
      }
    }
    expect(new Set(shardByDir.values()).size).toBe(2);
  });

  it('超大目录按文件拆分以保持均衡', () => {
    const files = [
      file('src/main/big/1.test.ts', 5),
      file('src/main/big/2.test.ts', 5),
      file('src/main/big/3.test.ts', 5),
      file('src/main/big/4.test.ts', 5),
      file('src/main/small/1.test.ts', 1),
      file('src/main/tiny/1.test.ts', 1),
    ];
    const plans = createShardPlan({ files, mode: 'directory', shardCount: 2 });
    expect(testLoads(plans)).toEqual([11, 11]);
  });

  it('按历史耗时均衡分片', () => {
    const files = [
      file('src/a/1.test.ts', 1),
      file('src/a/2.test.ts', 1),
      file('src/a/3.test.ts', 1),
      file('src/a/4.test.ts', 1),
    ];
    const durationByPath = {
      'src/a/1.test.ts': 1000,
      'src/a/2.test.ts': 600,
      'src/a/3.test.ts': 400,
      'src/a/4.test.ts': 500,
    };
    const plans = createShardPlan({
      files,
      mode: 'time',
      shardCount: 2,
      durationByPath,
    });
    expect(
      plans.map((plan) => plan.estimatedMs).sort((left, right) => left - right),
    ).toEqual([1100, 1400]);
  });

  it('分片数多于文件数时只返回非空分片', () => {
    const plans = createShardPlan({
      files: [file('src/a/1.test.ts', 1), file('src/b/2.test.ts', 1)],
      mode: 'count',
      shardCount: 4,
    });
    expect(plans).toHaveLength(2);
    expect(plans.every((plan) => plan.files.length === 1)).toBe(true);
  });

  it('相同输入产生稳定结果', () => {
    const files = [
      file('src/b/2.test.ts', 3),
      file('src/a/1.test.ts', 5),
      file('src/c/3.test.ts', 4),
    ];
    const first = createShardPlan({ files, mode: 'count', shardCount: 2 });
    const second = createShardPlan({ files, mode: 'count', shardCount: 2 });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});
