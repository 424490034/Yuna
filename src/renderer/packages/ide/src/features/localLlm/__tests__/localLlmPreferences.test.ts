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
import { readLegacyPreferenceValues } from '../../../../../agent-chat/src/utils/localStoreMigration';
import { writeVramCalibration } from '../utils/localLlmCalibration';

beforeEach(() => {
  window.localStorage.clear();
});

describe('localLlmPreferences', () => {
  it('写入的偏好与校准键不会被宿主旧 localStorage 迁移规则清除', () => {
    const model = makeModel({ contextLength: 8192 });
    writeSavedLoadForm(model.id, createLoadPresetForm(model));
    writeModelLibraryPreferences({
      filters: { query: '', family: 'all', quantization: 'all', status: 'all' },
      sort: { key: 'name', direction: 'asc' },
      selectedId: model.id,
    });
    writeModelLabels({ [model.id]: '常用' });
    if (typeof writeVramCalibration === 'function') {
      writeVramCalibration('k1', 1024);
    }
    // 真实迁移收集函数不应把本模块的键识别为历史 yuna 键
    expect(Object.keys(readLegacyPreferenceValues()).length).toBe(0);
  });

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
    window.localStorage.setItem('local-llm-model-library-v1', '{bad');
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
