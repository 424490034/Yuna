// info 会话级设置视图：按 threadId 隔离 runtime override 层
jest.mock('../prompts/modelPromptSettings', () => ({
  isModelPromptSettingsId: (id: string) =>
    id === 'agent.modelPromptTemplates' || id === 'agent.modelDelegationTiers',
  notifyModelPromptSettingsChanged: jest.fn().mockResolvedValue(undefined),
}));

import { registerSetting, lookupSetting, clearSettingsForTests } from './settingsRegistryCore';
import { getSessionSettings, disposeSessionSettings, clearSessionSettingsForTests } from './sessionOverridesCore';
import { notifyModelPromptSettingsChanged } from '../prompts/modelPromptSettings';

/** 缓存失效通知 mock */
const notifyMock = jest.mocked(notifyModelPromptSettingsChanged);

// info 每个用例前清空注册表与会话视图
beforeEach(() => {
  clearSettingsForTests();
  clearSessionSettingsForTests();
});

describe('sessionOverridesCore', () => {
  it('不同 threadId 的 override 互不影响', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('missing');
    const t1 = getSessionSettings('thread-1');
    const t2 = getSessionSettings('thread-2');
    t1.override(handle, true);
    expect(t1.get(handle)).toBe(true);
    expect(t2.get(handle)).toBe(false);
  });

  it('dispose 后 override 消失', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('missing');
    const t1 = getSessionSettings('thread-x');
    t1.override(handle, true);
    disposeSessionSettings('thread-x');
    expect(getSessionSettings('thread-x').get(handle)).toBe(false);
  });

  it('同一 threadId 重复获取返回同一实例', () => {
    expect(getSessionSettings('thread-same')).toBe(getSessionSettings('thread-same'));
  });

  it('每模型提示配置持久化后触发提示缓存失效', () => {
    registerSetting({ id: 'agent.modelPromptTemplates', type: 'record', default: {} });
    const handle = lookupSetting('agent.modelPromptTemplates');
    if (!handle) throw new Error('missing');
    notifyMock.mockClear();
    getSessionSettings('thread-prompt').set(handle, { claude: 'custom.base' }, 'global');
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });

  it('非每模型提示设置持久化不触发提示缓存失效', () => {
    registerSetting({ id: 'agent.otherFlag', type: 'boolean', default: false });
    const handle = lookupSetting('agent.otherFlag');
    if (!handle) throw new Error('missing');
    notifyMock.mockClear();
    getSessionSettings('thread-other').set(handle, true, 'global');
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
