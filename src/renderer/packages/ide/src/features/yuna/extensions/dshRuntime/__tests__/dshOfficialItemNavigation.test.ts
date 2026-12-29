/**
 * @jest-environment jsdom
 */
/**
 * 官方条目深链导航用例：插件条目打开设置页并落生态、插件设置分区走 settings shell store。
 */
import {
  consumeDshOfficialItem,
  getPendingDshOfficialItem,
  openDshPluginNavigationItem,
  requestDshOfficialItem,
  resetDshOfficialItemNavigationForTest,
  subscribeDshOfficialItem,
} from '../../../../../../../agent-chat/src/extensions/dshOfficialItemNavigation';
import {
  PLUGIN_SETTINGS_OPEN_EVENT,
  pluginSlotRegistry,
  resetPluginSlotRegistryForTest,
} from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import {
  getDshSettingsShellStore,
  resetDshSettingsShellForTest,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSettingsShellStore';

describe('dshOfficialItemNavigation', () => {
  beforeEach(() => {
    resetDshOfficialItemNavigationForTest();
    resetDshSettingsShellForTest();
    resetPluginSlotRegistryForTest();
  });

  afterEach(() => {
    resetDshOfficialItemNavigationForTest();
    resetDshSettingsShellForTest();
    resetPluginSlotRegistryForTest();
  });

  it('官方条目打开设置并落生态，同时派发既有设置打开事件', () => {
    const settingsDetail: unknown[] = [];
    const pluginDetail: unknown[] = [];
    const onSettings = (event: Event): void => {
      settingsDetail.push((event as CustomEvent).detail);
    };
    const onPlugin = (event: Event): void => {
      pluginDetail.push((event as CustomEvent).detail);
    };
    window.addEventListener('yuna-shell:openSettings', onSettings);
    window.addEventListener(PLUGIN_SETTINGS_OPEN_EVENT, onPlugin);
    try {
      openDshPluginNavigationItem('ui-cua');
    } finally {
      window.removeEventListener('yuna-shell:openSettings', onSettings);
      window.removeEventListener(PLUGIN_SETTINGS_OPEN_EVENT, onPlugin);
    }
    expect(getPendingDshOfficialItem()).toMatchObject({ itemId: 'ui-cua' });
    expect(settingsDetail).toEqual([{ nav: 'ecosystem' }]);
    expect(pluginDetail).toEqual([{ sectionId: 'ui-cua' }]);
  });

  it('已注册的 settings.section 走 settings shell store 打开分区', () => {
    const dispose = pluginSlotRegistry.register({
      slotId: 'settings.section',
      pluginId: 'user:custom-section',
      entryId: 'custom-section',
      renderer: () => null,
    });
    try {
      openDshPluginNavigationItem('custom-section');
    } finally {
      dispose();
    }
    expect(getDshSettingsShellStore().getSnapshot()).toEqual({ open: true, activeId: 'custom-section' });
    expect(getPendingDshOfficialItem()).toBeNull();
  });

  it('请求与消费只清除对应 token，并通知订阅者', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeDshOfficialItem(listener);
    requestDshOfficialItem('ui-cua');
    const first = getPendingDshOfficialItem();
    expect(first).not.toBeNull();
    requestDshOfficialItem('ui-cua');
    const second = getPendingDshOfficialItem();
    expect(second?.token).not.toBe(first?.token);
    expect(listener).toHaveBeenCalledTimes(2);
    consumeDshOfficialItem(first?.token ?? -1);
    expect(getPendingDshOfficialItem()).toBe(second);
    expect(listener).toHaveBeenCalledTimes(2);
    consumeDshOfficialItem(second?.token ?? -1);
    expect(getPendingDshOfficialItem()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
  });
});
