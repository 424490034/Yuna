/**
 * 模型库的筛选、排序、统计与格式化纯逻辑。
 */
import type {
  LocalLlmCapabilitiesResponse,
  LocalLlmModelSummary,
} from '../../../../../../../shared/localLlm/contracts';
import type { LocalLlmBackendKind } from '../../../../../../../shared/localLlm/contracts';
import { clampPercent } from './modelFormat';

// 模型状态筛选值
export type ModelStatusFilter = 'all' | 'ready' | 'loading' | 'idle' | 'unavailable';

// 模型排序字段
export type ModelSortKey = 'name' | 'parameters' | 'context' | 'memory' | 'status';

// 排序方向
export type SortDirection = 'asc' | 'desc';

// 模型状态归类
export type ModelStatusKey = 'ready' | 'loading' | 'idle' | 'unavailable';

// 模型库筛选条件
export interface ModelLibraryFilters {
  // 关键词
  query: string;
  // 系列；all 表示不过滤
  family: string;
  // 量化方式；all 表示不过滤
  quantization: string;
  // 状态归类；all 表示不过滤
  status: ModelStatusFilter;
}

// 模型库排序配置
export interface ModelLibrarySort {
  // 排序字段
  key: ModelSortKey;
  // 排序方向
  direction: SortDirection;
}

// 将模型归类为用于筛选与徽标的状态
export function classifyModel(model: LocalLlmModelSummary): ModelStatusKey {
  const state = model.instanceState;
  if (state === 'ready' || state === 'busy' || state === 'idle') {
    return 'ready';
  }
  if (state === 'queued' || state === 'loading' || state === 'unloading') {
    return 'loading';
  }
  if (!model.loadable) {
    return 'unavailable';
  }
  return 'idle';
}

// 状态排序权重：就绪优先，其次加载中、未加载、不可加载
const STATUS_ORDER: Record<ModelStatusKey, number> = {
  ready: 0,
  loading: 1,
  idle: 2,
  unavailable: 3,
};

// 判断模型是否匹配关键词（展示名、ID、系列、量化）
export function matchesModelQuery(model: LocalLlmModelSummary, query: string): boolean {
  // 关键词按空白拆分后要求全部命中
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return true;
  }
  // 拼接可搜索字段
  const haystack = [
    model.displayName,
    model.id,
    model.family ?? '',
    model.quantization ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

// 按搜索、系列、量化与状态筛选模型
export function filterModels(
  models: readonly LocalLlmModelSummary[],
  filters: ModelLibraryFilters,
): LocalLlmModelSummary[] {
  return models.filter((model) => {
    if (!matchesModelQuery(model, filters.query)) {
      return false;
    }
    if (filters.family !== 'all' && model.family !== filters.family) {
      return false;
    }
    if (filters.quantization !== 'all' && model.quantization !== filters.quantization) {
      return false;
    }
    return filters.status === 'all' || classifyModel(model) === filters.status;
  });
}

// 比较两个模型并按指定字段与方向排序
export function compareModels(
  left: LocalLlmModelSummary,
  right: LocalLlmModelSummary,
  sort: ModelLibrarySort,
): number {
  // 名称比较使用数字感知与基础灵敏度
  const byName =
    left.displayName.localeCompare(right.displayName, 'zh-CN', {
      numeric: true,
      sensitivity: 'base',
    }) || left.id.localeCompare(right.id);
  // 各字段的原始升序比较结果
  let result = 0;
  switch (sort.key) {
    case 'parameters':
      result = (left.parameterCount ?? -1) - (right.parameterCount ?? -1);
      break;
    case 'context':
      result = (left.contextLength ?? -1) - (right.contextLength ?? -1);
      break;
    case 'memory':
      result = (left.estimatedMemoryBytes ?? -1) - (right.estimatedMemoryBytes ?? -1);
      break;
    case 'status':
      result = STATUS_ORDER[classifyModel(left)] - STATUS_ORDER[classifyModel(right)];
      break;
    default:
      result = byName;
      break;
  }
  if (sort.key !== 'name') {
    result = result === 0 ? byName : result * (sort.direction === 'asc' ? 1 : -1);
  }
  return result;
}

// 返回排序后的新数组，不修改原列表
export function sortModels(
  models: readonly LocalLlmModelSummary[],
  sort: ModelLibrarySort,
): LocalLlmModelSummary[] {
  return [...models].sort((left, right) => compareModels(left, right, sort));
}

// 结合筛选与排序得到最终列表
export function selectVisibleModels(
  models: readonly LocalLlmModelSummary[],
  filters: ModelLibraryFilters,
  sort: ModelLibrarySort,
): LocalLlmModelSummary[] {
  return sortModels(filterModels(models, filters), sort);
}

// 从可空文本集合中提取去重且升序的选项
export function collectDistinctValues(values: ReadonlyArray<string | null>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value)))).sort(
    (left, right) => left.localeCompare(right, 'zh-CN', { numeric: true, sensitivity: 'base' }),
  );
}

// 估算指定后端可用的内存上限；无法判断时返回 null
export function resolveMemoryCapacityBytes(
  capabilities: LocalLlmCapabilitiesResponse | null,
  backend?: LocalLlmBackendKind,
): number | null {
  if (!capabilities) {
    return null;
  }
  // 硬件信息
  const hardware = capabilities.hardware;
  if (backend === 'cpu') {
    return hardware.totalMemoryBytes;
  }
  if (backend) {
    // 仅统计后端匹配的显卡
    const matched = hardware.gpus
      .filter((gpu) => gpu.backend === backend)
      .map((gpu) => gpu.memoryBytes);
    return matched.length > 0 ? Math.max(...matched) : null;
  }
  // 未指定后端时优先使用最大显存，其次使用系统内存
  const gpuBytes = hardware.gpus.map((gpu) => gpu.memoryBytes);
  return gpuBytes.length > 0 ? Math.max(...gpuBytes) : hardware.totalMemoryBytes;
}

// 计算显存估算占可用上限的百分比；无法计算时返回 null
export function getMemoryUsagePercent(
  estimatedBytes: number | null,
  capacityBytes: number | null,
): number | null {
  if (
    estimatedBytes === null ||
    capacityBytes === null ||
    !Number.isFinite(estimatedBytes) ||
    !Number.isFinite(capacityBytes) ||
    capacityBytes <= 0
  ) {
    return null;
  }
  return clampPercent((estimatedBytes / capacityBytes) * 100);
}
