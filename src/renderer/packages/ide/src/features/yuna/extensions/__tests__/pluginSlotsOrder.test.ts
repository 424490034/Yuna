/**
 * @jest-environment node
 */
/**
 * 官方 SlotCore 语义保持一致用例（块3深度）：order 次级排序 / select 选举 / 同 cell 重复告警。
 */
import {
  createPluginSlotRegistry,
  type PluginSlotRegistration,
  type RenderablePluginSlotRegistration,
} from '../../../../../../agent-chat/src/extensions/pluginSlotsCore';

/** 建注册项（省略公共字段） */
function reg(
  slotId: string,
  pluginId: string,
  overrides: Partial<RenderablePluginSlotRegistration> = {},
): RenderablePluginSlotRegistration {
  return {
    slotId,
    pluginId,
    renderer: () => null,
    ...overrides,
  };
}

describe('官方 SlotCore 排序语义（order 次级排序）', () => {
  it('同 priority 内按 order 升序，order 缺省 0；不同 priority 仍以 priority 为先', () => {
    const registry = createPluginSlotRegistry();
    const ids: string[] = [];
    const track = (r: PluginSlotRegistration) => {
      registry.register(r);
      ids.push(r.pluginId);
    };
    // 注册顺序故意乱序：验证排序不依赖注册序
    track(reg('s', 'b', { priority: 0 }));
    track(reg('s', 'z', { priority: 0, order: 5 }));
    track(reg('s', 'a', { priority: 1 }));
    track(reg('s', 'c', { priority: 0, order: 2 }));
    const order = registry.list('s').map((entry) => entry.pluginId);
    expect(order).toEqual(['b', 'c', 'z', 'a']);
  });
});
