/**
 * agentBehaviorSettingsCore 测试：部分补丁合并写入 + 归一落盘 + 通知联动
 */
jest.mock('../settingsRpc', () => ({
  settingsStore: {
    get: jest.fn(),
    set: jest.fn(),
  },
  readIdeSettingsFromDisk: jest.fn(),
}));

import { readAgentBehaviorState, writeAgentBehaviorState } from '../agentBehaviorSettingsCore';
import { settingsStore, readIdeSettingsFromDisk } from '../settingsRpc';
import { StoreStorageKey } from '../../../../../consts';

/** 取 jest.mock 生成的 settingsStore.get mock */
const getMock = settingsStore.get as jest.Mock;
/** 取 jest.mock 生成的 settingsStore.set mock */
const setMock = settingsStore.set as jest.Mock;
/** 取 jest.mock 生成的 readIdeSettingsFromDisk mock */
const diskMock = readIdeSettingsFromDisk as jest.Mock;

/** 空通知替身（断言调用即可，不触发真实广播） */
const makeNotify = () => {
  const fn = jest.fn().mockResolvedValue(undefined);
  return fn;
};

beforeEach(() => {
  getMock.mockReset();
  setMock.mockReset();
  diskMock.mockReset();
  getMock.mockReturnValue(undefined);
  diskMock.mockReturnValue(undefined);
});

describe('readAgentBehaviorState', () => {
  it('未配置时返回默认档（default/gated/空自定义/空名字/空性格补充）', async () => {
    const behavior = await readAgentBehaviorState();
    expect(behavior).toEqual({
      personality: 'default',
      delegationBias: 'gated',
      customIdentity: '',
      customPersona: '',
      agentName: '',
      userNickname: '',
      personalityNote: '',
    });
  });

  it('读取磁盘快照的 agentBehavior 切片', async () => {
    diskMock.mockReturnValue({
      agentBehavior: { personality: 'funny', delegationBias: 'eager' },
    });
    const behavior = await readAgentBehaviorState();
    expect(behavior.personality).toBe('funny');
    expect(behavior.delegationBias).toBe('eager');
  });
});

describe('writeAgentBehaviorState', () => {
  it('部分补丁只覆盖显式字段，未提供字段保留现值', async () => {
    diskMock.mockReturnValue({
      agentBehavior: {
        personality: 'funny',
        delegationBias: 'gated',
        customIdentity: '你的名字叫小柚。',
        customPersona: '',
      },
    });
    const notify = makeNotify();
    const result = await writeAgentBehaviorState(
      { customIdentity: '你是阿柚。' },
      { notifyPromptCatalogChanged: notify },
    );
    expect(result.ok).toBe(true);
    expect(result.behavior.personality).toBe('funny');
    expect(result.behavior.customIdentity).toBe('你是阿柚。');
    expect(setMock).toHaveBeenCalledWith(StoreStorageKey.IdeYunaSettingsStore, {
      agentBehavior: {
        personality: 'funny',
        delegationBias: 'gated',
        customIdentity: '你是阿柚。',
        customPersona: '',
        agentName: '',
        userNickname: '',
        personalityNote: '',
      },
    });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('非法值归一回落（personality 非法回 default；短人设置空）', async () => {
    const notify = makeNotify();
    const result = await writeAgentBehaviorState(
      { personality: 'bogus', customPersona: '太短' },
      { notifyPromptCatalogChanged: notify },
    );
    expect(result.behavior.personality).toBe('default');
    expect(result.behavior.customPersona).toBe('');
    expect(result.behavior.delegationBias).toBe('gated');
  });

  it('全字段写入正常落盘并保留快照其他键（名字体系 + 性格微调）', async () => {
    getMock.mockReturnValue({ otherKey: 1 });
    const notify = makeNotify();
    const result = await writeAgentBehaviorState(
      {
        personality: 'professional',
        delegationBias: 'eager',
        customIdentity: '',
        customPersona: '',
        agentName: '小柚',
        userNickname: 'Sir',
        personalityNote: '回复保持简洁，先给结论。',
      },
      { notifyPromptCatalogChanged: notify },
    );
    expect(result.behavior.personality).toBe('professional');
    expect(result.behavior.agentName).toBe('小柚');
    expect(result.behavior.userNickname).toBe('Sir');
    expect(result.behavior.personalityNote).toBe('回复保持简洁，先给结论。');
    expect(setMock).toHaveBeenCalledWith(StoreStorageKey.IdeYunaSettingsStore, {
      otherKey: 1,
      agentBehavior: {
        personality: 'professional',
        delegationBias: 'eager',
        customIdentity: '',
        customPersona: '',
        agentName: '小柚',
        userNickname: 'Sir',
        personalityNote: '回复保持简洁，先给结论。',
      },
    });
  });
});
