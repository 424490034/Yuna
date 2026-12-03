/**
 * @jest-environment node
 */
/**
 * pluginSlotAliasMap 单元测试：dsh 槽位名映射、宿主同名放行、未知名丢弃。
 */
import { HOST_SLOT_IDS } from '../pluginSlotsCore';
import { mapPluginSlotId } from '../pluginSlotAliasMap';

describe('mapPluginSlotId', () => {
  it('宿主内置槽位名原样放行', () => {
    for (const slotId of HOST_SLOT_IDS) {
      expect(mapPluginSlotId(slotId)).toBe(slotId);
    }
  });

  it('dsh 槽位名映射到语义对应的宿主槽位', () => {
    expect(mapPluginSlotId('settings.section')).toBe('settings.plugins.detail');
    expect(mapPluginSlotId('conversation.input.right')).toBe('chat.composer.actions');
    expect(mapPluginSlotId('conversation.composer.dock')).toBe('chat.composer.above');
    expect(mapPluginSlotId('sidebar.right.pane.tab')).toBe('sidebar.right.tab');
  });

  it('映射结果必须落在宿主词表内', () => {
    for (const dshName of [
      'settings.section',
      'conversation.input.right',
      'conversation.composer.dock',
      'sidebar.right.pane.tab',
    ]) {
      expect(HOST_SLOT_IDS).toContain(mapPluginSlotId(dshName));
    }
  });

  it('未知名与空白名返回 null（丢弃）', () => {
    expect(mapPluginSlotId('shell.overlay')).toBeNull();
    expect(mapPluginSlotId('main')).toBeNull();
    expect(mapPluginSlotId('settings.section.icon')).toBeNull();
    expect(mapPluginSlotId('  ')).toBeNull();
    expect(mapPluginSlotId('')).toBeNull();
  });

  it('首尾空白被归一后映射', () => {
    expect(mapPluginSlotId(' settings.section ')).toBe('settings.plugins.detail');
  });
});
