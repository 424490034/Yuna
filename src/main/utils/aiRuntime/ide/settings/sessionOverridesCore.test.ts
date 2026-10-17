// info 会话级设置视图：按 threadId 隔离 runtime override 层
import { registerSetting, lookupSetting, clearSettingsForTests } from './settingsRegistryCore';
import { getSessionSettings, disposeSessionSettings, clearSessionSettingsForTests } from './sessionOverridesCore';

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
});
