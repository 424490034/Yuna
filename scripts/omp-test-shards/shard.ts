/** 分片计划：目录、用例数量、历史耗时三种策略。 */
import type {
  DiscoveredTestFile,
  ShardMode,
  ShardPlan,
  ShardPlanFile,
} from './types';

/** 未知耗时文件的保守估计。 */
const DEFAULT_DURATION_MS = 1000;

/** 单个用例的耗时估计，仅用于目录与数量模式。 */
const MS_PER_TEST_ESTIMATE = 100;

/** 分片输入。 */
export interface CreateShardPlanInput {
  /** 测试文件。 */
  files: DiscoveredTestFile[];
  /** 分片模式。 */
  mode: ShardMode;
  /** 分片数量。 */
  shardCount: number;
  /** 历史耗时映射，时间模式使用。 */
  durationByPath?: Record<string, number>;
}

/** 参与分配的最小单元。 */
interface ShardUnit {
  /** 文件列表。 */
  files: DiscoveredTestFile[];
  /** 权重。 */
  weight: number;
  /** 用例总量。 */
  totalTests: number;
  /** 稳定排序键。 */
  orderKey: string;
}

/** 构造计划文件项。 */
function toPlanFile(
  file: DiscoveredTestFile,
  estimatedMs: number,
): ShardPlanFile {
  return {
    path: file.path,
    testCount: file.testCount,
    sizeBytes: file.sizeBytes,
    estimatedMs,
  };
}

/** 按目录聚合为分配单元。 */
function buildDirectoryUnits(files: DiscoveredTestFile[]): ShardUnit[] {
  const groups = new Map<string, DiscoveredTestFile[]>();
  for (const file of files) {
    const group = groups.get(file.dirKey);
    if (group) {
      group.push(file);
    } else {
      groups.set(file.dirKey, [file]);
    }
  }
  return [...groups.entries()]
    .map(([dirKey, groupFiles]) => {
      const totalTests = groupFiles.reduce((sum, file) => sum + file.testCount, 0);
      return {
        files: groupFiles,
        weight: totalTests,
        totalTests,
        orderKey: dirKey,
      };
    })
    .sort((left, right) => left.orderKey.localeCompare(right.orderKey));
}

/** 按单文件聚合为分配单元。 */
function buildFileUnits(
  files: DiscoveredTestFile[],
  weightOf: (file: DiscoveredTestFile) => number,
): ShardUnit[] {
  return files
    .map((file) => ({
      files: [file],
      weight: weightOf(file),
      totalTests: file.testCount,
      orderKey: file.path,
    }))
    .sort((left, right) => left.orderKey.localeCompare(right.orderKey));
}

/** 使用最长处理时间优先策略分配到负载最低分片。 */
function balanceUnits(units: ShardUnit[], shardCount: number): ShardUnit[][] {
  const buckets: ShardUnit[][] = Array.from({ length: shardCount }, () => []);
  const loads = new Array<number>(shardCount).fill(0);
  const sorted = [...units].sort((left, right) => {
    if (right.weight !== left.weight) {
      return right.weight - left.weight;
    }
    return left.orderKey.localeCompare(right.orderKey);
  });
  for (const unit of sorted) {
    let target = 0;
    for (let index = 1; index < shardCount; index += 1) {
      if (loads[index] < loads[target]) {
        target = index;
      }
    }
    buckets[target]?.push(unit);
    loads[target] = (loads[target] ?? 0) + unit.weight;
  }
  return buckets;
}

/** 生成分片计划。 */
export function createShardPlan(input: CreateShardPlanInput): ShardPlan[] {
  const shardCount = Math.max(1, Math.floor(input.shardCount));
  const durationByPath = input.durationByPath;
  const weightOf = (file: DiscoveredTestFile): number => {
    if (input.mode === 'time') {
      return durationByPath?.[file.path] ?? DEFAULT_DURATION_MS;
    }
    return Math.max(1, file.testCount);
  };
  const baseUnits =
    input.mode === 'directory'
      ? buildDirectoryUnits(input.files)
      : buildFileUnits(input.files, weightOf);
  // info 超过单分片理想负载的大目录按文件拆开，避免单分片吞掉大部分用例
  const idealWeight =
    baseUnits.reduce((sum, unit) => sum + unit.weight, 0) / shardCount;
  const units =
    input.mode === 'directory'
      ? baseUnits.flatMap<ShardUnit>((unit) => {
          if (unit.files.length <= 1 || unit.weight <= idealWeight) {
            return [unit];
          }
          return unit.files.map((file) => ({
            files: [file],
            weight: Math.max(1, file.testCount),
            totalTests: file.testCount,
            orderKey: file.path,
          }));
        })
      : baseUnits;
  const buckets = balanceUnits(units, shardCount);

  const plans: ShardPlan[] = [];
  for (const bucket of buckets) {
    const bucketFiles = bucket.flatMap((unit) => unit.files);
    if (bucketFiles.length === 0) {
      continue;
    }
    bucketFiles.sort((left, right) => left.path.localeCompare(right.path));
    const files = bucketFiles.map((file) => {
      const estimatedMs =
        input.mode === 'time' ? weightOf(file) : file.testCount * MS_PER_TEST_ESTIMATE;
      return toPlanFile(file, estimatedMs);
    });
    const totalTests = files.reduce((sum, file) => sum + file.testCount, 0);
    const estimatedMs = files.reduce((sum, file) => sum + file.estimatedMs, 0);
    plans.push({
      id: plans.length,
      mode: input.mode,
      files,
      totalTests,
      estimatedMs,
    });
  }
  return plans;
}

/** 从历史报告提取文件耗时映射。 */
export function extractDurations(report: unknown): Record<string, number> {
  const durations: Record<string, number> = {};
  if (typeof report !== 'object' || report === null) {
    return durations;
  }
  const shards = (report as { shards?: unknown }).shards;
  if (!Array.isArray(shards)) {
    return durations;
  }
  for (const shard of shards) {
    if (typeof shard !== 'object' || shard === null) {
      continue;
    }
    const files = (shard as { files?: unknown }).files;
    if (!Array.isArray(files)) {
      continue;
    }
    for (const file of files) {
      if (typeof file !== 'object' || file === null) {
        continue;
      }
      const entry = file as { path?: unknown; durationMs?: unknown };
      if (typeof entry.path !== 'string') {
        continue;
      }
      if (typeof entry.durationMs === 'number' && entry.durationMs > 0) {
        durations[entry.path] = entry.durationMs;
      }
    }
  }
  return durations;
}
