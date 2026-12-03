/**
 * @jest-environment node
 */
/**
 * pluginSlotsCore 单元测试：注册/排序/注销、按插件回收、槽位声明校验。
 */
import {
  createPluginSlotRegistry,
  HOST_SLOT_IDS,
  resolveDeclaredSlots,
  type PluginSlotRegistration,
} from '../pluginSlotsCore';

/** 造注册项 */
function makeRegistration(overrides: Partial<PluginSlotRegistration> = {}): PluginSlotRegistration {
  return {
    slotId: 'chat.composer.above',
    pluginId: 'plugin-a',
    renderer: () => null,
    ...overrides,
  };
}

describe('createPluginSlotRegistry', () => {
  it('注册后可列出', () => {
    const registry = createPluginSlotRegistry();
    registry.register(makeRegistration());
    expect(registry.list('chat.composer.above')).toHaveLength(1);
    expect(registry.list('other.slot')).toEqual([]);
  });

  it('按优先级升序排列，同优先级按注册序', () => {
    const registry = createPluginSlotRegistry();
    registry.register(makeRegistration({ pluginId: 'p-default' }));
    registry.register(makeRegistration({ pluginId: 'p-late', priority: 200 }));
    registry.register(makeRegistration({ pluginId: 'p-early', priority: 10 }));
    registry.register(makeRegistration({ pluginId: 'p-default-2' }));
    expect(registry.list('chat.composer.above').map((item) => item.pluginId)).toEqual([
      'p-early',
      'p-default',
      'p-default-2',
      'p-late',
    ]);
  });

  it('注销只移除本次注册项且幂等', () => {
    const registry = createPluginSlotRegistry();
    const dispose = registry.register(makeRegistration({ pluginId: 'p1' }));
    registry.register(makeRegistration({ pluginId: 'p2' }));
    dispose();
    dispose();
    expect(registry.list('chat.composer.above').map((item) => item.pluginId)).toEqual(['p2']);
  });

  it('按插件回收跨槽位全部贡献', () => {
    const registry = createPluginSlotRegistry();
    registry.register(makeRegistration({ pluginId: 'p1', slotId: 'chat.composer.above' }));
    registry.register(makeRegistration({ pluginId: 'p1', slotId: 'sidebar.right.tab' }));
    registry.register(makeRegistration({ pluginId: 'p2', slotId: 'chat.composer.above' }));
    expect(registry.dispose('p1')).toBe(2);
    expect(registry.list('chat.composer.above').map((item) => item.pluginId)).toEqual(['p2']);
    expect(registry.list('sidebar.right.tab')).toEqual([]);
  });

  it('空槽位 id 或空插件 id 的注册被忽略', () => {
    const registry = createPluginSlotRegistry();
    const dispose = registry.register(makeRegistration({ slotId: '  ' }));
    expect(registry.list('  ')).toEqual([]);
    registry.register(makeRegistration({ pluginId: '  ' }));
    expect(registry.list('chat.composer.above')).toEqual([]);
    expect(() => dispose()).not.toThrow();
  });

  it('槽位 id 首尾空白被归一', () => {
    const registry = createPluginSlotRegistry();
    registry.register(makeRegistration({ slotId: ' chat.composer.above ' }));
    expect(registry.list('chat.composer.above')).toHaveLength(1);
  });

  it('版本号随注册/注销单调递增且订阅被通知', () => {
    const registry = createPluginSlotRegistry();
    const versions: number[] = [];
    const unsubscribe = registry.subscribe(() => {
      versions.push(registry.getVersion());
    });
    const initial = registry.getVersion();
    const dispose = registry.register(makeRegistration());
    expect(registry.getVersion()).toBeGreaterThan(initial);
    dispose();
    expect(registry.getVersion()).toBeGreaterThan(initial + 1);
    expect(versions).toHaveLength(2);
    unsubscribe();
    // info 取消订阅后不再收到通知
    registry.register(makeRegistration());
    expect(versions).toHaveLength(2);
  });

  it('按插件回收递增版本号，空回收不递增', () => {
    const registry = createPluginSlotRegistry();
    registry.register(makeRegistration({ pluginId: 'p1' }));
    const before = registry.getVersion();
    expect(registry.dispose('missing')).toBe(0);
    expect(registry.getVersion()).toBe(before);
    expect(registry.dispose('p1')).toBe(1);
    expect(registry.getVersion()).toBeGreaterThan(before);
  });
});

describe('resolveDeclaredSlots', () => {
  it('宿主槽位通过，其余标记不支持', () => {
    const result = resolveDeclaredSlots(['chat.composer.above', 'custom.slot', '  ']);
    expect(result.supported).toEqual(['chat.composer.above']);
    expect(result.unsupported).toEqual(['custom.slot']);
  });

  it('内置槽位表包含关键扩展点', () => {
    expect(HOST_SLOT_IDS).toEqual(
      expect.arrayContaining([
        'chat.composer.above',
        'chat.message.after',
        'sidebar.right.tab',
        'settings.plugins.detail',
      ]),
    );
  });

  it('空声明返回空结果', () => {
    expect(resolveDeclaredSlots([])).toEqual({ supported: [], unsupported: [] });
  });
});
