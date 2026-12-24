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
  resolvePluginSlotTitle,
  type RenderablePluginSlotRegistration,
} from '../../../../../../agent-chat/src/extensions/pluginSlotsCore';

/** 造注册项 */
function makeRegistration(
  overrides: Partial<RenderablePluginSlotRegistration> = {},
): RenderablePluginSlotRegistration {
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

  it('按优先级升序排列，同优先级按注册序（官方缺省 priority=0）', () => {
    const registry = createPluginSlotRegistry();
    registry.register(makeRegistration({ pluginId: 'p-default' }));
    registry.register(makeRegistration({ pluginId: 'p-late', priority: 200 }));
    registry.register(makeRegistration({ pluginId: 'p-early', priority: 10 }));
    registry.register(makeRegistration({ pluginId: 'p-default-2' }));
    // info 官方 SlotCore 缺省 priority=0：无显式 priority 的条目排最前（0 < 10 < 200）
    expect(registry.list('chat.composer.above').map((item) => item.pluginId)).toEqual([
      'p-default',
      'p-default-2',
      'p-early',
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

  // ── 第四轮 P0 官方契约 ──

  it('listSingle shadowing：同 priority 后到者胜', () => {
    const registry = createPluginSlotRegistry();
    registry.register(makeRegistration({ pluginId: 'p-first', kind: 'single' }));
    registry.register(makeRegistration({ pluginId: 'p-second', kind: 'single' }));
    registry.register(makeRegistration({ pluginId: 'p-low-priority', kind: 'single', priority: -5 }));
    const winner = registry.listSingle('chat.composer.above');
    // info 官方 single：同格同 priority 后到 shadowing（-5 更优排序但格内胜者是 p-second）
    expect(winner?.pluginId).toBe('p-second');
  });

  it('listKeyed shadowing：同格后到者胜，异格互不影响', () => {
    const registry = createPluginSlotRegistry();
    const slotId = 'chat.model.option.label';
    registry.register(makeRegistration({ slotId, pluginId: 'p1', kind: 'keyed', cellKey: 'model-a' }));
    registry.register(makeRegistration({ slotId, pluginId: 'p2', kind: 'keyed', cellKey: 'model-a' }));
    registry.register(makeRegistration({ slotId, pluginId: 'p3', kind: 'keyed', cellKey: 'model-b' }));
    expect(registry.listKeyed(slotId, 'model-a')?.pluginId).toBe('p2');
    expect(registry.listKeyed(slotId, 'model-b')?.pluginId).toBe('p3');
    expect(registry.listKeyed(slotId, 'model-c')).toBeUndefined();
  });

  it('listHoc：低 order 在外层，精确 hocKey 替换同 id 全部通配层', () => {
    const registry = createPluginSlotRegistry();
    registry.register(
      makeRegistration({ pluginId: 'p-outer', kind: 'hoc', order: 0, entryId: 'shared' }),
    );
    registry.register(
      makeRegistration({ pluginId: 'p-inner', kind: 'hoc', order: 5, entryId: 'shared' }),
    );
    // info 精确 hocKey 条目替换同 entryId 的全部通配层（官方 hoc key 精确替换语义）
    registry.register(
      makeRegistration({ pluginId: 'p-precise', kind: 'hoc', order: 2, hocKey: 'shared', entryId: 'shared' }),
    );
    const layers = registry.listHoc('chat.composer.above');
    expect(layers.map((item) => item.pluginId)).toEqual(['p-precise']);
    // info 无精确层时通配层全保留
    const plain = createPluginSlotRegistry();
    plain.register(makeRegistration({ pluginId: 'a', kind: 'hoc', order: 0, entryId: 'x' }));
    plain.register(makeRegistration({ pluginId: 'b', kind: 'hoc', order: 5, entryId: 'x' }));
    expect(plain.listHoc('chat.composer.above').map((item) => item.pluginId)).toEqual(['a', 'b']);
  });

  it('abdicate 后条目从可见面消失（幸存者顶上），恢复需重新注册', () => {
    const registry = createPluginSlotRegistry();
    const second = makeRegistration({ pluginId: 'p-fallback', entryId: 'row-2' });
    registry.register(makeRegistration({ pluginId: 'p-crash', entryId: 'row-1' }));
    registry.register(second);
    // info abdicate 用 list 返回的注册项引用上报（官方 reportEntryError 传 entry 对象；
    //      registry.register 内部做了浅拷贝，原始入参对象与表内条目不是同一引用）
    const crashed = registry.list('chat.composer.above').find((item) => item.pluginId === 'p-crash')!;
    registry.abdicate('chat.composer.above', crashed);
    expect(registry.list('chat.composer.above').map((item) => item.pluginId)).toEqual(['p-fallback']);
  });

  it('Factory 轴：registerFactory/listFactory 独立于槽位轴', () => {
    const registry = createPluginSlotRegistry();
    registry.registerFactory('settings.section.view', makeRegistration({ pluginId: 'p1' }));
    expect(registry.listFactory('settings.section.view')).toHaveLength(1);
    expect(registry.list('settings.section.view')).toEqual([]);
    registry.dispose('p1');
    expect(registry.listFactory('settings.section.view')).toEqual([]);
  });

  it('list 条目 id 同 priority 冲突软告警（官方为抛错；宿主降级告警）', () => {
    const registry = createPluginSlotRegistry();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    registry.register(makeRegistration({ pluginId: 'p1', entryId: 'dup', priority: 0 }));
    registry.register(makeRegistration({ pluginId: 'p2', entryId: 'dup', priority: 0 }));
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it('同插件同格重注册按幂等替换，不叠加两份 UI', () => {
    const registry = createPluginSlotRegistry();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    registry.register(makeRegistration({ pluginId: 'p1', entryId: 'panel', slotId: 'sidebar.right.tab' }));
    registry.register(makeRegistration({ pluginId: 'p1', entryId: 'panel', slotId: 'sidebar.right.tab' }));
    expect(registry.list('sidebar.right.tab')).toHaveLength(1);
    // info 同插件重注册是宿主内部幂等面，不属于跨插件冲突，不告警
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('同插件 keyed 同格重注册按幂等替换（model.label 等行内 seat）', () => {
    const registry = createPluginSlotRegistry();
    const slotId = 'chat.model.option.label';
    registry.register(makeRegistration({ slotId, pluginId: 'p1', kind: 'keyed', cellKey: 'm1' }));
    registry.register(makeRegistration({ slotId, pluginId: 'p1', kind: 'keyed', cellKey: 'm1' }));
    expect(registry.list(slotId)).toHaveLength(1);
    expect(registry.listKeyed(slotId, 'm1')?.pluginId).toBe('p1');
  });

  it('不同 priority 的同格注册视为遮蔽，不算重复', () => {
    const registry = createPluginSlotRegistry();
    registry.register(makeRegistration({ pluginId: 'p1', entryId: 'panel', priority: 0 }));
    registry.register(makeRegistration({ pluginId: 'p1', entryId: 'panel', priority: 5 }));
    expect(registry.list('chat.composer.above')).toHaveLength(2);
  });

  it('resolvePluginSlotTitle 读取时解析 thunk 并过滤空值', () => {
    expect(resolvePluginSlotTitle({ title: ' 面板 ' })).toBe('面板');
    expect(resolvePluginSlotTitle({ title: () => 'Panel' })).toBe('Panel');
    expect(resolvePluginSlotTitle({ title: () => '  ' })).toBeUndefined();
    expect(
      resolvePluginSlotTitle({
        title: () => {
          throw new Error('boom');
        },
      }),
    ).toBeUndefined();
    expect(resolvePluginSlotTitle(undefined)).toBeUndefined();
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
