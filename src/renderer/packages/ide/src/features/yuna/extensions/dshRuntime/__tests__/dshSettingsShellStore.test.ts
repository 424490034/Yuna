/**
 * @jest-environment node
 */
/**
 * dshSettingsShellStore 单元测试 — 官方 settings shell store seat 契约。
 *
 * 契约口径（dsh-connect-workbuddy/trae 从发行宿主实读确认）：
 *   init {open:false, activeId:void 0}；actions open/close/select/openSection；
 *   seat.create() 钉住唯一存活实例（插件读 entries('sidebar.settings')[0].store）。
 */
import { getDshSettingsShellStore, resetDshSettingsShellForTest, type DshSettingsShellSnapshot } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSettingsShellStore';

describe('dshSettingsShellStore', () => {
  beforeEach(() => {
    resetDshSettingsShellForTest();
  });

  it('初始快照为关闭且无分区（官方 init 形态）', () => {
    const instance = getDshSettingsShellStore().create();
    expect(instance.getSnapshot()).toEqual({ open: false, activeId: null });
  });

  it('openSection 展开面板并落分区（openSection = activeId + open 一步到位）', () => {
    const instance = getDshSettingsShellStore().create();
    instance.actions.openSection('dsh-connect-trae');
    expect(instance.getSnapshot()).toEqual({ open: true, activeId: 'dsh-connect-trae' });
  });

  it('close 收起并清空分区；select 仅切换不改展开态；open 仅展开', () => {
    const instance = getDshSettingsShellStore().create();
    instance.actions.openSection('dsh-connect-trae');
    instance.actions.close();
    expect(instance.getSnapshot()).toEqual({ open: false, activeId: null });

    instance.actions.open();
    expect(instance.getSnapshot().open).toBe(true);
    expect(instance.getSnapshot().activeId).toBeNull();

    instance.actions.select('other');
    expect(instance.getSnapshot()).toEqual({ open: true, activeId: 'other' });
  });

  it('create() 钉住唯一存活实例（官方 pinned instance 语义）', () => {
    const seat = getDshSettingsShellStore();
    const first = seat.create();
    const second = seat.create();
    expect(second).toBe(first);
    second.actions.openSection('dsh-connect-qoder');
    expect(first.getSnapshot().activeId).toBe('dsh-connect-qoder');
  });

  it('快照变更广播订阅者（uSES 消费面）', () => {
    const seat = getDshSettingsShellStore();
    const seen: DshSettingsShellSnapshot[] = [];
    const unsubscribe = seat.subscribe(() => {
      seen.push(seat.getSnapshot());
    });
    seat.create().actions.openSection('dsh-connect-trae');
    unsubscribe();
    seat.create().actions.close();
    expect(seen).toEqual([{ open: true, activeId: 'dsh-connect-trae' }]);
  });
});
