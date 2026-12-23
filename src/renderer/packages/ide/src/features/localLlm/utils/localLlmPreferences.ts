/**
 * 本地 LLM 管理页的界面偏好持久化。
 *
 * 只保存筛选、排序、上次选中模型与每模型加载表单，不保存运行态快照；
 * localStorage 不可用或内容损坏时一律回落到默认值。
 */
import type { LoadPresetFormState } from './loadPreset';
import type {
  ModelLibraryFilters,
  ModelLibrarySort,
  ModelStatusFilter,
} from './modelLibrary';

// 键名统一使用 local-llm 前缀：不带 yuna 前缀可避免宿主启动时的历史 localStorage 迁移逻辑将其清除
const MODEL_LIBRARY_PREFERENCES_KEY = 'local-llm-model-library-v1';

// 每模型加载表单存储键前缀
const LOAD_FORM_PREFERENCES_PREFIX = 'local-llm-load-form-v1.';

// 模型自定义标签存储键
const MODEL_LABELS_KEY = 'local-llm-model-labels-v1';

// 模型库持久化偏好
export interface StoredModelLibraryPreferences {
  // 搜索与筛选条件
  filters: ModelLibraryFilters;
  // 排序配置
  sort: ModelLibrarySort;
  // 上次选中的模型 ID
  selectedId: string | null;
}

// 判断运行时值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 读取 localStorage，不可用时返回 null
function readStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

// 读取模型库偏好并校验字段
export function readModelLibraryPreferences(): StoredModelLibraryPreferences | null {
  const storage = readStorage();
  if (!storage) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(MODEL_LIBRARY_PREFERENCES_KEY) ?? 'null',
    );
    if (!isRecord(parsed) || !isRecord(parsed.filters) || !isRecord(parsed.sort)) {
      return null;
    }
    const filters = parsed.filters;
    const sort = parsed.sort;
    if (
      typeof filters.query !== 'string' ||
      typeof filters.family !== 'string' ||
      typeof filters.quantization !== 'string' ||
      typeof filters.status !== 'string'
    ) {
      return null;
    }
    if (
      typeof sort.key !== 'string' ||
      (sort.direction !== 'asc' && sort.direction !== 'desc')
    ) {
      return null;
    }
    return {
      filters: {
        query: filters.query,
        family: filters.family,
        quantization: filters.quantization,
        status: filters.status as ModelStatusFilter,
      },
      sort: {
        key: sort.key as ModelLibrarySort['key'],
        direction: sort.direction,
      },
      selectedId: typeof parsed.selectedId === 'string' ? parsed.selectedId : null,
    };
  } catch {
    return null;
  }
}

// 写入模型库偏好；写入失败不影响页面使用
export function writeModelLibraryPreferences(preferences: StoredModelLibraryPreferences): void {
  const storage = readStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(MODEL_LIBRARY_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // 存储配额或安全策略失败时静默回退到本次页面内存状态
  }
}

// 读取指定模型保存的加载表单
export function readSavedLoadForm(modelId: string): Partial<LoadPresetFormState> | null {
  const storage = readStorage();
  if (!storage) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(LOAD_FORM_PREFERENCES_PREFIX + modelId) ?? 'null',
    );
    return isRecord(parsed) ? (parsed as Partial<LoadPresetFormState>) : null;
  } catch {
    return null;
  }
}

// 保存指定模型的加载表单
export function writeSavedLoadForm(modelId: string, form: LoadPresetFormState): void {
  const storage = readStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(LOAD_FORM_PREFERENCES_PREFIX + modelId, JSON.stringify(form));
  } catch {
    // 存储失败不影响加载参数提交
  }
}

// 读取模型自定义标签（模型 ID → 标签）
export function readModelLabels(): Record<string, string> {
  const storage = readStorage();
  if (!storage) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(storage.getItem(MODEL_LABELS_KEY) ?? '{}');
    if (!isRecord(parsed)) {
      return {};
    }
    const labels: Record<string, string> = {};
    for (const [modelId, label] of Object.entries(parsed)) {
      if (typeof label === 'string' && label.trim().length > 0) {
        labels[modelId] = label.trim();
      }
    }
    return labels;
  } catch {
    return {};
  }
}

// 写入模型自定义标签；空标签会被忽略以回落到模型默认名
export function writeModelLabels(labels: Record<string, string>): void {
  const storage = readStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(MODEL_LABELS_KEY, JSON.stringify(labels));
  } catch {
    // 存储失败不影响页面使用
  }
}
