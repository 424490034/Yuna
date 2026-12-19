/**
 * 模型库筛选、排序、状态归类与格式化纯逻辑测试。
 */
import type { LocalLlmModelSummary } from '../../../../../../../shared/localLlm/contracts';
import {
  classifyModel,
  collectDistinctValues,
  filterModels,
  getMemoryUsagePercent,
  resolveMemoryCapacityBytes,
  selectVisibleModels,
  sortModels,
  type ModelLibraryFilters,
} from '../utils/modelLibrary';
import {
  formatBytes,
  formatContextLength,
  formatParameters,
  formatPercent,
} from '../utils/modelFormat';
import { READY_SNAPSHOT, makeModel } from './helpers/localLlmTestUtils';

// 已就绪模型
const READY_MODEL = makeModel({});
// 不可加载模型
const UNAVAILABLE_MODEL = makeModel({
  id: 'llama-3-8b',
  displayName: 'Llama 3 8B',
  family: 'llama',
  quantization: 'Q8_0',
  parameterCount: 8_030_261_248,
  contextLength: 8192,
  estimatedMemoryBytes: 8_589_934_592,
  loadable: false,
  instanceId: null,
  instanceState: null,
});
// 加载中模型
const LOADING_MODEL = makeModel({
  id: 'mistral-7b',
  displayName: 'Mistral 7B',
  family: 'mistral',
  quantization: 'Q4_0',
  parameterCount: 7_241_732_096,
  contextLength: 32768,
  estimatedMemoryBytes: 4_831_838_208,
  loadable: true,
  instanceId: 'inst-2',
  instanceState: 'loading',
});
// 未加载模型
const IDLE_MODEL = makeModel({
  id: 'gemma-2b',
  displayName: 'Gemma 2B',
  family: 'gemma',
  quantization: 'F16',
  parameterCount: 2_614_000_000,
  contextLength: 8192,
  estimatedMemoryBytes: 4_294_967_296,
  loadable: true,
  instanceId: null,
  instanceState: null,
});
// 测试用模型全集
const MODELS: LocalLlmModelSummary[] = [
  READY_MODEL,
  UNAVAILABLE_MODEL,
  LOADING_MODEL,
  IDLE_MODEL,
];

// 构造筛选条件
function filters(overrides: Partial<ModelLibraryFilters> = {}): ModelLibraryFilters {
  return { query: '', family: 'all', quantization: 'all', status: 'all', ...overrides };
}

describe('模型库纯逻辑', () => {
  it('按关键词、系列、量化与状态筛选', () => {
    expect(filterModels(MODELS, filters({ query: 'qwen' })).map((m) => m.id)).toEqual([
      READY_MODEL.id,
    ]);
    // 关键词要求全部命中
    expect(filterModels(MODELS, filters({ query: 'llama q8' })).map((m) => m.id)).toEqual([
      UNAVAILABLE_MODEL.id,
    ]);
    // 量化关键词命中两个模型
    expect(filterModels(MODELS, filters({ query: 'q4' }))).toHaveLength(2);
    expect(filterModels(MODELS, filters({ family: 'mistral' }))[0].id).toBe('mistral-7b');
    expect(filterModels(MODELS, filters({ quantization: 'F16' }))[0].id).toBe('gemma-2b');
    expect(filterModels(MODELS, filters({ status: 'ready' }))[0].id).toBe(READY_MODEL.id);
    expect(filterModels(MODELS, filters({ status: 'loading' }))[0].id).toBe('mistral-7b');
    expect(filterModels(MODELS, filters({ status: 'idle' }))[0].id).toBe('gemma-2b');
    expect(filterModels(MODELS, filters({ status: 'unavailable' }))[0].id).toBe('llama-3-8b');
    // 空关键词返回全部
    expect(filterModels(MODELS, filters({ query: '   ' }))).toHaveLength(4);
  });

  it('按名称、参数量、上下文、显存与状态排序', () => {
    expect(sortModels(MODELS, { key: 'name', direction: 'asc' }).map((m) => m.id)).toEqual([
      'gemma-2b',
      'llama-3-8b',
      'mistral-7b',
      READY_MODEL.id,
    ]);
    expect(
      sortModels(MODELS, { key: 'parameters', direction: 'desc' }).map((m) => m.id),
    ).toEqual(['llama-3-8b', READY_MODEL.id, 'mistral-7b', 'gemma-2b']);
    expect(sortModels(MODELS, { key: 'context', direction: 'desc' })[0].id).toBe('mistral-7b');
    expect(sortModels(MODELS, { key: 'memory', direction: 'desc' }).map((m) => m.id)).toEqual([
      READY_MODEL.id,
      'llama-3-8b',
      'mistral-7b',
      'gemma-2b',
    ]);
    expect(sortModels(MODELS, { key: 'status', direction: 'asc' }).map((m) => m.id)).toEqual([
      READY_MODEL.id,
      'mistral-7b',
      'gemma-2b',
      'llama-3-8b',
    ]);
    // 不修改原数组
    expect(MODELS[0].id).toBe(READY_MODEL.id);
  });

  it('组合筛选与排序', () => {
    expect(
      selectVisibleModels(MODELS, filters({ query: 'q4', status: 'loading' }), {
        key: 'name',
        direction: 'asc',
      }).map((m) => m.id),
    ).toEqual(['mistral-7b']);
    expect(selectVisibleModels(MODELS, filters({ query: '不存在' }), {
      key: 'name',
      direction: 'asc',
    })).toEqual([]);
  });

  it('归类模型状态', () => {
    expect(classifyModel(READY_MODEL)).toBe('ready');
    expect(classifyModel(LOADING_MODEL)).toBe('loading');
    expect(classifyModel(IDLE_MODEL)).toBe('idle');
    expect(classifyModel(UNAVAILABLE_MODEL)).toBe('unavailable');
  });

  it('格式化容量、参数量、上下文与百分比', () => {
    expect(formatBytes(12884901888)).toBe('12.0 GB');
    expect(formatBytes(4683073952)).toBe('4.36 GB');
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(null)).toBe('—');
    expect(formatParameters(7_615_616_512)).toBe('7.6B');
    expect(formatParameters(2_614_000_000)).toBe('2.6B');
    expect(formatParameters(null)).toBe('—');
    expect(formatContextLength(32768)).toBe('32K');
    expect(formatContextLength(8192)).toBe('8K');
    expect(formatContextLength(null)).toBe('—');
    expect(formatPercent(42.4)).toBe('42%');
    expect(formatPercent(150)).toBe('100%');
    expect(formatPercent(null)).toBe('—');
  });

  it('提取去重选项', () => {
    const values = collectDistinctValues(['qwen2.5', null, 'llama', 'mistral', 'llama']);
    expect(values).toHaveLength(3);
    expect(values).toEqual(expect.arrayContaining(['llama', 'mistral', 'qwen2.5']));
  });

  it('按后端估算内存上限与占用比例', () => {
    const capabilities = READY_SNAPSHOT.capabilities;
    expect(resolveMemoryCapacityBytes(capabilities, 'cuda')).toBe(25769803776);
    expect(resolveMemoryCapacityBytes(capabilities, 'cpu')).toBe(68719476736);
    expect(resolveMemoryCapacityBytes(capabilities)).toBe(25769803776);
    expect(resolveMemoryCapacityBytes(null, 'cuda')).toBeNull();
    expect(getMemoryUsagePercent(12884901888, 25769803776)).toBe(50);
    expect(getMemoryUsagePercent(null, 25769803776)).toBeNull();
    expect(getMemoryUsagePercent(1, 0)).toBeNull();
  });
});
