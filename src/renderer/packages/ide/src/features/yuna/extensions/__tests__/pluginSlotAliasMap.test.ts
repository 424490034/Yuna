/**
 * @jest-environment node
 */
/**
 * pluginSlotAliasMap 单元测试：官方词汇表保持一致、宿主同名放行、未知名丢弃。
 *
 * 口径（块3）：官方 dsh SlotMap 词汇表中的槽位名是插件的权威写法，
 * 宿主表面按语义保持一致官方名（映射表随官方词汇演进，不随单个插件改动）。
 */
import { HOST_SLOT_IDS } from '../pluginSlotsCore';
import { mapPluginSlotId, listUnmappedOfficialSlotIds } from '../pluginSlotAliasMap';

describe('mapPluginSlotId', () => {
  it('宿主内置槽位名原样放行', () => {
    for (const slotId of HOST_SLOT_IDS) {
      expect(mapPluginSlotId(slotId)).toBe(slotId);
    }
  });

  it('官方 dsh 槽位名映射到语义对应的宿主槽位', () => {
    // info 既有保持一致（实测插件词汇）
    expect(mapPluginSlotId('settings.section')).toBe('settings.plugins.detail');
    expect(mapPluginSlotId('plugins.row.config')).toBe('settings.plugins.rowConfig');
    expect(mapPluginSlotId('conversation.input.right')).toBe('chat.composer.actions');
    expect(mapPluginSlotId('conversation.composer.dock')).toBe('chat.composer.above');
    expect(mapPluginSlotId('sidebar.right.pane.tab')).toBe('sidebar.right.tab');
    expect(mapPluginSlotId('main')).toBe('sidebar.right.tab');
    expect(mapPluginSlotId('shell.overlay')).toBe('shell.overlay');
    // info 官方 SlotMap 词汇表补齐（ui-conversation/ui-layout/ui-chat 声明面）
    expect(mapPluginSlotId('conversation.input.dock')).toBe('chat.composer.above');
    expect(mapPluginSlotId('conversation.input.left')).toBe('chat.composer.actions');
    expect(mapPluginSlotId('conversation.session.header.corner')).toBe('chat.header.right');
    expect(mapPluginSlotId('conversation.session.header.utilities')).toBe('chat.header.right');
    expect(mapPluginSlotId('conversation.chat.turnTail')).toBe('chat.message.after');
    expect(mapPluginSlotId('conversation.chat.assistant-actions')).toBe('chat.message.after');
    // info ui-model-selection 模型行内插件徽标（官方 ModelSelect renderModelLabel 契约）
    expect(mapPluginSlotId('conversation.input.model.label')).toBe('chat.model.option.label');
    // info 设置分区导航图标（官方 settings shell 按 only: section.id 过滤渲染，owner {size, active}）
    expect(mapPluginSlotId('settings.section.icon')).toBe('settings.plugins.sectionIcon');
    // info 帧级额度通知链（官方语义：条目按错误码认领可替换通用 Toast）
    expect(mapPluginSlotId('shell.quota-notice')).toBe('shell.quotaNotice');
  });

  it('映射结果必须落在宿主词表内', () => {
    for (const dshName of [
      'settings.section',
      'settings.section.icon',
      'plugins.row.config',
      'conversation.input.right',
      'conversation.composer.dock',
      'conversation.input.dock',
      'conversation.input.left',
      'conversation.input.model.label',
      'conversation.session.header.corner',
      'conversation.session.header.utilities',
      'conversation.chat.turnTail',
      'conversation.chat.assistant-actions',
      'sidebar.right.pane.tab',
      'main',
      'shell.overlay',
    ]) {
      expect(HOST_SLOT_IDS).toContain(mapPluginSlotId(dshName));
    }
  });

  it('未知名与空白名返回 null（丢弃）', () => {
    expect(mapPluginSlotId('settings.section.icons')).toBeNull();
    expect(mapPluginSlotId('conversation.model.label')).toBeNull();
    expect(mapPluginSlotId('  ')).toBeNull();
    expect(mapPluginSlotId('')).toBeNull();
  });

  it('首尾空白被归一后映射', () => {
    expect(mapPluginSlotId(' settings.section ')).toBe('settings.plugins.detail');
  });
});

describe('listUnmappedOfficialSlotIds', () => {
  it('宿主无表面对应的官方槽位按词表口径列出（诊断用，不随插件变化）', () => {
    const unmapped = listUnmappedOfficialSlotIds();
    // info 官方词汇表体量大，宿主只保持一致语义对应面；未保持一致面在此可查（数据演进，非常量断言）
    expect(unmapped).not.toContain('settings.section');
    expect(unmapped).not.toContain('shell.overlay');
    expect(unmapped.length).toBeGreaterThan(0);
  });
});
