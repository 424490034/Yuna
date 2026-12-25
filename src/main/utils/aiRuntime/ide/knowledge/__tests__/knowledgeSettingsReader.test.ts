/**
 * knowledgeSettingsReader 单测：根快照读取与召回/回写设置归一。
 */
jest.mock('../../chat/ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: jest.fn(),
}));

import { getIdeYunaSettingsStore } from '../../chat/ideYunaSettingsStore';
import {
  KNOWLEDGE_WRITEBACK_SETTINGS_DEFAULTS,
  readKnowledgeRecallSettings,
  readKnowledgeWritebackSettings,
  resolveKnowledgeWritebackSettings,
} from '../knowledgeSettingsReader';
import { KNOWLEDGE_RECALL_DEFAULTS } from '../knowledgeRecallSettingsCore';

const storeGetMock = jest.fn();
const getStoreMock = getIdeYunaSettingsStore as jest.Mock;

describe('knowledgeSettingsReader', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getStoreMock.mockReturnValue({ get: storeGetMock });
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
});
