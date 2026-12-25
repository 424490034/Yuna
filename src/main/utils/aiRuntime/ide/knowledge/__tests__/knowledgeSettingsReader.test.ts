/**
 * knowledgeSettingsReader 单测：根快照读取与召回/回写设置归一。
 */
jest.mock('../../chat/ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: jest.fn(),
}));

import { getIdeYunaSettingsStore } from '../../chat/ideYunaSettingsStore';
import {
  KNOWLEDGE_WRITEBACK_SETTINGS_DEFAULTS,
  persistKnowledgeSettingsPatch,
  readKnowledgeRecallSettings,
  readKnowledgeSettingsView,
  readKnowledgeWritebackSettings,
  resolveKnowledgeWritebackSettings,
} from '../knowledgeSettingsReader';
import { KNOWLEDGE_RECALL_DEFAULTS } from '../knowledgeRecallSettingsCore';

const storeGetMock = jest.fn();
const storeSetMock = jest.fn();
const getStoreMock = getIdeYunaSettingsStore as jest.Mock;

describe('knowledgeSettingsReader', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    storeSetMock.mockReturnValue(undefined);
    getStoreMock.mockReturnValue({ get: storeGetMock, set: storeSetMock });
  });

  it('读取平铺 knowledge.* 召回设置', () => {
    storeGetMock.mockReturnValue({
      'knowledge.autoRecallLimit': 5,
      'knowledge.autoRecallMinScore': 0.35,
      'knowledge.recallMaxChars': 8000,
    });
    expect(readKnowledgeRecallSettings()).toEqual({
      autoRecallLimit: 5,
      autoRecallMinScore: 0.35,
      recallMaxChars: 8000,
    });
  });

  it('快照缺失或异常回退默认值', () => {
    storeGetMock.mockReturnValue(undefined);
    expect(readKnowledgeRecallSettings()).toEqual(KNOWLEDGE_RECALL_DEFAULTS);
    getStoreMock.mockImplementation(() => {
      throw new Error('store broken');
    });
    expect(readKnowledgeRecallSettings()).toEqual(KNOWLEDGE_RECALL_DEFAULTS);
  });

  it('回写设置合法值生效、非法回退默认', () => {
    expect(
      resolveKnowledgeWritebackSettings({
        'knowledge.writebackPolicy': 'proactive',
        'knowledge.writebackModelMode': 'session-only',
      }),
    ).toEqual({ writebackPolicy: 'proactive', writebackModelMode: 'session-only' });
    expect(
      resolveKnowledgeWritebackSettings({
        'knowledge.writebackPolicy': 'unknown',
        'knowledge.writebackModelMode': 123,
      }),
    ).toEqual(KNOWLEDGE_WRITEBACK_SETTINGS_DEFAULTS);
  });

  it('读取回写设置', () => {
    storeGetMock.mockReturnValue({ 'knowledge.writebackPolicy': 'proactive' });
    expect(readKnowledgeWritebackSettings()).toEqual({
      writebackPolicy: 'proactive',
      writebackModelMode: 'base-first',
    });
  });

  it('读取归一设置视图（召回 + 回写）', () => {
    storeGetMock.mockReturnValue({
      'knowledge.autoRecallLimit': 5,
      'knowledge.writebackPolicy': 'proactive',
    });
    expect(readKnowledgeSettingsView()).toEqual({
      recall: { autoRecallLimit: 5, autoRecallMinScore: 0.2, recallMaxChars: 5000 },
      writeback: { writebackPolicy: 'proactive', writebackModelMode: 'base-first' },
    });
  });

  it('persistKnowledgeSettingsPatch 校验类型、钳制数值并写平铺点分键', () => {
    storeGetMock.mockReturnValue({ 'memory.backend': 'local', 'knowledge.autoRecallLimit': 3 });
    const view = persistKnowledgeSettingsPatch({
      autoRecallLimit: 99,
      autoRecallMinScore: -1,
      recallMaxChars: 100,
      writebackPolicy: 'proactive',
      writebackModelMode: 'session-only',
    });
    expect(view).toEqual({
      recall: { autoRecallLimit: 10, autoRecallMinScore: 0, recallMaxChars: 500 },
      writeback: { writebackPolicy: 'proactive', writebackModelMode: 'session-only' },
    });
    expect(storeSetMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        'memory.backend': 'local',
        'knowledge.autoRecallLimit': 10,
        'knowledge.autoRecallMinScore': 0,
        'knowledge.recallMaxChars': 500,
        'knowledge.writebackPolicy': 'proactive',
        'knowledge.writebackModelMode': 'session-only',
      }),
    );
  });

  it('persistKnowledgeSettingsPatch 非法字段类型抛中文错误且不写入', () => {
    expect(() => persistKnowledgeSettingsPatch({ autoRecallLimit: '3' })).toThrow(/条数必须为数字/);
    expect(() => persistKnowledgeSettingsPatch({ autoRecallMinScore: Number.NaN })).toThrow(/最低相关性/);
    expect(() => persistKnowledgeSettingsPatch({ recallMaxChars: null as never })).toThrow(/字符预算/);
    expect(() => persistKnowledgeSettingsPatch({ writebackPolicy: 'bad' as never })).toThrow(/回写策略非法/);
    expect(() => persistKnowledgeSettingsPatch({ writebackModelMode: 'bad' as never })).toThrow(/回写模型模式非法/);
    expect(storeSetMock).not.toHaveBeenCalled();
  });
});
