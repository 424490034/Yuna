/**
 * 本地 LLM 管理页界面偏好持久化测试。
 */
import {
  readModelLabels,
  readModelLibraryPreferences,
  readSavedLoadForm,
  writeModelLibraryPreferences,
  writeSavedLoadForm,
  writeModelLabels,
} from '../utils/localLlmPreferences';
import { createLoadPresetForm } from '../utils/loadPreset';
import { READY_SNAPSHOT, makeModel } from './helpers/localLlmTestUtils';

beforeEach(() => {
  window.localStorage.clear();
});

describe('localLlmPreferences', () => {
  it('模型库偏好可写入并读回', () => {
    const preferences = {
      filters: { query: 'qwen', family: 'qwen', quantization: 'Q4_K_M', status: 'ready' as const },
      sort: { key: 'memory' as const, direction: 'desc' as const },
      selectedId: 'qwen2.5',
    };
    writeModelLibraryPreferences(preferences);
    expect(readModelLibraryPreferences()).toEqual(preferences);
  });

  it('空白或损坏内容回退为 null', () => {
    expect(readModelLibraryPreferences()).toBeNull();
    window.localStorage.setItem('yuna.local-llm.model-library.v1', '{bad');
    expect(readModelLibraryPreferences()).toBeNull();
    expect(readSavedLoadForm('missing')).toBeNull();
  });

  it('每模型加载表单可写入并读回', () => {
    const form = { ...createLoadPresetForm(makeModel({ contextLength: 8192 })), gpuLayers: 20 };
    writeSavedLoadForm('qwen2.5', form);
    expect(readSavedLoadForm('qwen2.5')).toMatchObject({ gpuLayers: 20, contextSize: 8192 });
    expect(READY_SNAPSHOT.models.length).toBeGreaterThan(0);
  });

  it('模型自定义标签可写入并读回，空标签被忽略', () => {
    writeModelLabels({ qwen: '我的 Qwen', empty: '   ' });
    expect(readModelLabels()).toEqual({ qwen: '我的 Qwen' });
  });
});
