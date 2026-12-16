/**
 * @jest-environment jsdom
 */
/**
 * dshContextShim 用例：槽位映射注册/回收、语言包绑定、effect 生命周期、命令执行事件桥。
 */
import { createDshPluginContext } from '../dshContextShim';
import { pluginSlotRegistry, resolvePluginSlotTitle } from '../../pluginSlotsCore';
import { setDshHostLocale } from '../dshLocaleBridge';
import { resetDshSettingsShellForTest } from '../dshSettingsShellStore';
import { resetDshShortcutsServiceForTest } from '../dshShortcutsService';
import {
  getOrCreateSyncedConfigEntry,
  resetSyncedConfigsForTest,
} from '../syncedConfig';

afterEach(() => {
  pluginSlotRegistry.dispose('user:p1');
  pluginSlotRegistry.dispose('user:p2');
  // info 语言桥与快捷键服务是模块级状态：每例复位，避免用例间串味
  setDshHostLocale('zh-CN');
  resetDshShortcutsServiceForTest();
});

describe('ctx.slots 桥', () => {
  it('dsh 槽位名映射注册进宿主注册表并携带 meta 标题', () => {
    const bundle = createDshPluginContext('user:p1');
    const dispose = (
      bundle.ctx.slots as {
        register: (d: unknown, c: unknown) => () => void;
      }
    ).register(
      { name: 'settings.section', label: 'WorkBuddy 设置' },
      () => null,
    );
    expect(bundle.registeredSlots).toEqual(['settings.plugins.detail']);
    const list = pluginSlotRegistry.list('settings.plugins.detail');
    expect(list).toHaveLength(1);
    expect(list[0]?.pluginId).toBe('user:p1');
    expect(list[0]?.meta?.title).toBe('WorkBuddy 设置');
    dispose();
    expect(pluginSlotRegistry.list('settings.plugins.detail')).toHaveLength(0);
  });

  it('映射不到的槽位丢弃并记录', () => {
    const bundle = createDshPluginContext('user:p1');
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      { name: 'conversation.model.label' },
      () => null,
    );
    expect(bundle.unsupportedSlots).toEqual(['conversation.model.label']);
    expect(bundle.registeredSlots).toEqual([]);
  });

  it('模型行内徽标槽位映射注册（官方 ui-model-selection 契约）', () => {
    const bundle = createDshPluginContext('user:p1');
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      { name: 'conversation.input.model.label' },
      () => null,
    );
    expect(bundle.registeredSlots).toEqual(['chat.model.option.label']);
    const list = pluginSlotRegistry.list('chat.model.option.label');
    expect(list).toHaveLength(1);
    expect(list[0]?.pluginId).toBe('user:p1');
  });

  it('设置分区图标槽位注册携带 entryId（官方 settings shell only: section.id 过滤依据）', () => {
    const bundle = createDshPluginContext('user:p1');
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      { name: 'settings.section.icon', id: 'dsh-connect-trae' },
      () => null,
    );
    expect(bundle.registeredSlots).toEqual(['settings.plugins.sectionIcon']);
    const list = pluginSlotRegistry.list('settings.plugins.sectionIcon');
    expect(list).toHaveLength(1);
    expect(list[0]?.entryId).toBe('dsh-connect-trae');
  });

  it('entries sidebar.settings 返回 settings shell store seat（openSection 可驱动）', () => {
    resetDshSettingsShellForTest();
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as {
      entries?: (key: string) => Array<{ store?: unknown }>;
    };
    const seat = slots.entries?.('sidebar.settings')[0]?.store as
      | { create: () => { actions: { openSection: (id: string) => void }; getSnapshot: () => { open: boolean; activeId: string | null } } }
      | undefined;
    expect(seat).toBeDefined();
    const instance = seat!.create();
    instance.actions.openSection('dsh-connect-trae');
    expect(instance.getSnapshot()).toEqual({ open: true, activeId: 'dsh-connect-trae' });
    // info 其他槽位无宿主自有登记：官方 entries 未声明语义为 []
    expect(slots.entries?.('sidebar.panellist')).toEqual([]);
    resetDshSettingsShellForTest();
  });

  it('ctx.get slots 与 ctx.slots 同一实例（官方 get("slots") 同源语义）', () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as { get: (name: string) => unknown; slots: unknown };
    expect(ctx.get('slots')).toBe(ctx.slots);
  });

  it("get('shortcuts') 返回宿主快捷键服务且与 ctx.shortcuts 同源", () => {
    const bundle = createDshPluginContext('user:p1');
    const get = bundle.ctx.get as (name: string) => unknown;
    const shortcuts = get('shortcuts') as {
      register: (command: Record<string, unknown>) => () => void;
      catalog: { getSnapshot: () => Array<{ id: string; keys: string[] }> };
    };
    expect(shortcuts).toBe((bundle.ctx as unknown as { shortcuts: unknown }).shortcuts);
    const dispose = shortcuts.register({
      id: 'pet-chat.open',
      label: () => '打开桌宠对话',
      defaults: {
        'desktop:windows': { code: 'KeyP', modifiers: ['primary', 'shift'] },
      },
      resolve: () => ({ status: 'handled', run: () => undefined }),
    });
    expect(shortcuts.catalog.getSnapshot().some((row) => row.id === 'pet-chat.open')).toBe(true);
    dispose();
  });

  it('多插件注册 settings.section 各自作为 list 分区分立共存且不产生冲突告警', () => {
    /** 冲突告警监听 */
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const first = createDshPluginContext('user:p1');
    const second = createDshPluginContext('user:p2');
    /** 第一个插件设置分区 */
    const disposeFirst = (
      first.ctx.slots as { register: (d: unknown, c: unknown) => () => void }
    ).register(
      { name: 'settings.section', id: 'theme-zhongguo', label: '传统色主题' },
      () => null,
    );
    /** 第二个插件设置分区 */
    const disposeSecond = (
      second.ctx.slots as { register: (d: unknown, c: unknown) => () => void }
    ).register(
      { name: 'settings.section', id: 'pet-config', label: '桌宠设置' },
      () => null,
    );
    const rows = pluginSlotRegistry.list('settings.plugins.detail');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.entryId).sort()).toEqual(['pet-config', 'theme-zhongguo']);
    expect(rows.every((row) => (row.kind ?? 'list') === 'list')).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
    disposeFirst();
    disposeSecond();
    warnSpy.mockRestore();
  });

  it('inject 支持 generator 回调（yield 逐条注册驱动到完成）', () => {
    const bundle = createDshPluginContext('user:p1');
    const registered: string[] = [];
    (bundle.ctx.slots as { inject: (name: string, cb: unknown) => void }).inject(
      'sidebar.right.pane.tab',
      function* (): Generator<void> {
        registered.push('a');
        yield;
        registered.push('b');
      },
    );
    expect(registered).toEqual(['a', 'b']);
  });

  it('sidebarRightTabs 登记标题接入右侧栏槽位 meta', () => {
    const bundle = createDshPluginContext('user:p1');
    const get = bundle.ctx.get as (name: string) => unknown;
    const tabs = get('sidebarRightTabs') as {
      register: (d: Record<string, unknown>) => () => void;
    };
    tabs.register({ id: 'dsh-pet-chat', title: () => '桌宠对话' });
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      { name: 'sidebar.right.pane.tab', key: 'dsh-pet-chat', order: 100 },
      () => null,
    );
    const list = pluginSlotRegistry.list('sidebar.right.tab');
    expect(list).toHaveLength(1);
    expect(resolvePluginSlotTitle(list[0]?.meta)).toBe('桌宠对话');
    expect(get('sidebarRight')).toBeTruthy();
  });

  it('provide → get 回路：插件自提供服务经 ctx.get 可取回（cordis 语义）', () => {
    const bundle = createDshPluginContext('user:p1');
    const provide = bundle.ctx.provide as (name: string, value: unknown) => void;
    const get = bundle.ctx.get as (name: string) => unknown;
    const service = { hello: () => 'pet' };
    provide('petApi7340', service);
    expect(get('petApi7340')).toBe(service);
  });

  it("get('locale') 返回 ctx.locale 同一服务实例", () => {
    const bundle = createDshPluginContext('user:p1');
    const get = bundle.ctx.get as (name: string) => unknown;
    const viaGet = get('locale') as { register: unknown; bind: unknown };
    expect(viaGet).toBe(bundle.ctx.locale);
  });

  it('remoteAccess.whenAccess 立即执行回调（宿主恒服务所有命名空间）', () => {
    const bundle = createDshPluginContext('user:p1');
    const remoteAccess = bundle.ctx.remoteAccess as {
      whenAccess: (name: string, cb: () => unknown) => void;
    };
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    let called = false;
    remoteAccess.whenAccess('settings/describe', () => {
      called = true;
      // info 回调内注册槽位应即时生效（与 slots.inject 同口径）
      slots.register({ name: 'sidebar.right.pane.tab', key: 'wb-settings' }, () => null);
    });
    expect(called).toBe(true);
    expect(pluginSlotRegistry.list('sidebar.right.tab')).toHaveLength(1);
    // info generator 回调逐条驱动到完成
    let steps = 0;
    remoteAccess.whenAccess('settings/describe', function* () {
      steps += 1;
      yield;
      steps += 1;
    });
    expect(steps).toBe(2);
  });

  it('main/panellist 收编：panellist 不作面板注册，后到时补挂 rail 入口 meta', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    // info settings.section 先注册（main 标题回落来源）
    slots.register({ name: 'settings.section', label: () => 'WorkBuddy 设置' }, () => null);
    // info main 先注册（无 meta）
    slots.register({ name: 'main', key: 'dsh-connect-workbuddy' }, () => null);
    expect(bundle.registeredSlots).toEqual(['settings.plugins.detail', 'sidebar.right.tab']);
    // info 无 panellist 时 main 标题回落 settings.section 的 label（thunk 读取时解析）
    expect(resolvePluginSlotTitle(pluginSlotRegistry.list('sidebar.right.tab')[0]?.meta)).toBe(
      'WorkBuddy 设置',
    );
    // info panellist 后到：不作面板注册，补挂标题（label 为函数口径，与 dsh 生态一致）与图标
    const disposePanellist = slots.register(
      { name: 'sidebar.panellist', id: 'dsh-connect-workbuddy', label: () => 'WorkBuddy' },
      () => null,
    );
    const patched = pluginSlotRegistry.list('sidebar.right.tab')[0];
    expect(resolvePluginSlotTitle(patched?.meta)).toBe('WorkBuddy');
    // info 图标按官方 owner props 在渲染期产出（{size, active} 由宿主下发）
    const icon = patched?.meta?.iconRenderer?.({ size: 18, active: true }) as
      | { type: unknown }
      | undefined;
    expect(icon?.type).toBeDefined();
    // info panellist 自身不计入面板注册
    expect(pluginSlotRegistry.list('sidebar.right.tab')).toHaveLength(1);
    // info 面板行关闭（撤销 panellist）：标题与图标立即回落，无需重新激活插件
    disposePanellist();
    const reverted = pluginSlotRegistry.list('sidebar.right.tab')[0];
    expect(resolvePluginSlotTitle(reverted?.meta)).toBe('WorkBuddy 设置');
    expect(reverted?.meta?.iconRenderer?.({ size: 18, active: false })).toBeNull();
  });

  it('main 面板未注册 panellist 时回落同插件 settings.section.icon 作为 rail 图标', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    /** 测试用分区图标组件 */
    const SectionIcon = () => null;
    slots.register({ name: 'settings.section', id: 'sec-1', label: () => '分区' }, () => null);
    slots.register({ name: 'settings.section.icon', id: 'sec-1' }, SectionIcon);
    slots.register({ name: 'main', key: 'sec-1' }, () => null);
    const entry = pluginSlotRegistry.list('sidebar.right.tab')[0];
    const icon = entry?.meta?.iconRenderer?.({ size: 18, active: false }) as
      | { type: unknown }
      | undefined;
    expect(icon?.type).toBe(SectionIcon);
  });

  it('main 面板 key 与设置分区 id 不同时仍按插件归属回落分区图标', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    /** 测试用分区图标组件 */
    const SectionIcon = () => null;
    // info 分区 id 与面板 key 相互独立：回落必须按插件归属查，不能按 id 精确命中
    slots.register({ name: 'settings.section', id: 'section-abc', label: () => '分区' }, () => null);
    slots.register({ name: 'settings.section.icon', id: 'section-abc' }, SectionIcon);
    slots.register({ name: 'main', key: 'panel-xyz' }, () => null);
    const entry = pluginSlotRegistry.list('sidebar.right.tab')[0];
    const icon = entry?.meta?.iconRenderer?.({ size: 18, active: false }) as
      | { type: unknown }
      | undefined;
    expect(icon?.type).toBe(SectionIcon);
  });

  it('分区图标注销后 rail 不再回落到已回收图标', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    /** 测试用分区图标组件 */
    const SectionIcon = () => null;
    slots.register({ name: 'settings.section', id: 'section-abc', label: () => '分区' }, () => null);
    const disposeIcon = slots.register({ name: 'settings.section.icon', id: 'section-abc' }, SectionIcon);
    slots.register({ name: 'main', key: 'panel-xyz' }, () => null);
    disposeIcon();
    const entry = pluginSlotRegistry.list('sidebar.right.tab')[0];
    expect(entry?.meta?.iconRenderer?.({ size: 18, active: false })).toBeNull();
  });

  it('panellist id 与 main key 不同时仍广播刷新（rail 立即重读装饰）', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    /** 测试用面板图标组件 */
    const PanelIcon = () => null;
    slots.register({ name: 'main', key: 'panel-key' }, () => null);
    const before = pluginSlotRegistry.getVersion();
    slots.register({ name: 'sidebar.panellist', id: 'panellist-id', label: () => 'Panel' }, PanelIcon);
    // info panellist 不进注册表，版本号只能由「本插件存在 main」的广播推进
    expect(pluginSlotRegistry.getVersion()).toBeGreaterThan(before);
  });

  it('渲染器注入 dsh props 与宿主上下文', () => {    const bundle = createDshPluginContext('user:p1');
    const renderer = pluginSlotRegistry.list(
      (() => {
        (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
          {
            name: 'conversation.composer.dock',
            inject: (sessionId: unknown) => ({ sessionId, surface: 'stats' }),
          },
          () => null,
        );
        return 'chat.composer.above';
      })(),
    )[0]?.renderer;
    const element = renderer?.({
      threadId: 'thread-9',
      workspaceRoot: '/ws',
      activeWorkflowId: null,
      t: (key) => key,
    }) as { props: Record<string, unknown> } | undefined;
    expect(element?.props?.sessionId).toBe('thread-9');
    expect(element?.props?.surface).toBe('stats');
    expect(element?.props?.threadId).toBe('thread-9');
    expect(typeof element?.props?.t).toBe('function');
  });

  it('官方排序语义：priority 缺省 0，order 为同优先级次级排序', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    // info 无 priority/order 的注册按官方缺省 priority=0（先于显式更高 priority 渲染）
    slots.register({ name: 'conversation.composer.dock' }, () => null);
    slots.register({ name: 'conversation.composer.dock', order: 5 }, () => null);
    slots.register({ name: 'conversation.composer.dock', order: 2 }, () => null);
    slots.register({ name: 'conversation.composer.dock', priority: 3 }, () => null);
    const list = pluginSlotRegistry.list('chat.composer.above');
    expect(list.map((entry) => entry.priority)).toEqual([0, 0, 0, 3]);
    expect(list.map((entry) => entry.order)).toEqual([0, 2, 5, 0]);
  });

  it('chain 选举语义：select 存为 elect 由渲染面按 owner 认领（官方 per-occurrence 语义）', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    // info select 弃权不再于注册期丢弃：官方 select 按渲染期 owner 重选（如 quota-notice 按错误码）
    slots.register({ name: 'conversation.composer.dock', select: () => null }, () => null);
    const entries = pluginSlotRegistry.list('chat.composer.above');
    expect(entries).toHaveLength(1);
    // info elect 由消费面调用：owner 传入返回非空才渲染
    const elect = entries[0]?.elect;
    expect(typeof elect).toBe('function');
    expect(elect?.(undefined)).toBeNull();
    // info select 返回非空的条目：elect 透传其返回值
    slots.register({ name: 'conversation.composer.dock', select: () => ({ claim: true }) }, () => null);
    const elected = pluginSlotRegistry.list('chat.composer.above')[1]?.elect?.(undefined);
    expect(elected).toEqual({ claim: true });
  });

  it('同插件同格重复注册按幂等替换（官方同 id+priority 为冲突；宿主以替换消解）', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    const first = slots.register({ name: 'conversation.composer.dock', id: 'dup', priority: 1 }, () => null);
    slots.register({ name: 'conversation.composer.dock', id: 'dup', priority: 1 }, () => null);
    // info 并发激活交叠时同一插件会重复注册同一格：注册表按格替换，不产生两份 UI
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
    // info 旧注销闭包退化为空操作，不会误删新条目
    first();
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
    // info 不同 priority 是官方允许的遮蔽（两条都保留）
    slots.register({ name: 'conversation.composer.dock', id: 'dup', priority: 2 }, () => null);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(2);
  });
});

describe('ctx.locale 桥', () => {
  it('register + bind 支持中文优先与参数插值', () => {
    const bundle = createDshPluginContext('user:p1');
    const locale = bundle.ctx.locale as {
      register: (ns: string, dicts: Record<string, Record<string, string>>) => void;
      bind: (ns: string) => (key: string, params?: Record<string, string | number>) => string;
    };
    locale.register('demo', {
      zh: { greeting: '你好，{name}' },
      en: { greeting: 'Hi, {name}' },
    });
    const t = locale.bind('demo');
    expect(t('greeting', { name: 'Sir' })).toBe('你好，Sir');
    expect(t('missing')).toBe('missing');
    // info 未注册命名空间回落键名
    expect(locale.bind('none')('k')).toBe('k');
  });

  it('按宿主当前界面语言取包（英文界面不再固定取中文）', () => {
    const bundle = createDshPluginContext('user:p1');
    const locale = bundle.ctx.locale as {
      register: (ns: string, dicts: Record<string, Record<string, string>>) => void;
      bind: (ns: string) => (key: string) => string;
    };
    locale.register('demo', {
      zh: { title: '连接设置' },
      en: { title: 'Connection settings' },
    });
    const t = locale.bind('demo');
    expect(t('title')).toBe('连接设置');
    // info 宿主切英文：同一 t 引用后续调用即取英文包（无需重新激活插件）
    setDshHostLocale('en-US');
    expect(t('title')).toBe('Connection settings');
    // info 缺失键回落中文包，再回流键名
    expect(t('missing')).toBe('missing');
    setDshHostLocale('zh-CN');
    expect(t('title')).toBe('连接设置');
  });
});

describe('ctx.effect / provide / get 桥', () => {
  it('effect 注册的资源随 disposer 回收且幂等', () => {
    const bundle = createDshPluginContext('user:p1');
    let cleaned = 0;
    (bundle.ctx.effect as (fn: () => () => void) => () => void)(() => () => {
      cleaned += 1;
    });
    expect(cleaned).toBe(0);
    for (const dispose of bundle.disposers) {
      dispose();
    }
    expect(cleaned).toBe(1);
  });

  it('get 命中 commandUi、其余软依赖返回 undefined；provide 仅登记', () => {
    const bundle = createDshPluginContext('user:p1');
    const get = bundle.ctx.get as (name: string) => unknown;
    expect(get('commandUi')).toBeTruthy();
    expect(get('sessions')).toBeUndefined();
    // info 插件自提供服务回查（cordis 语义：provide 后 get 可取回）
    (bundle.ctx.provide as (name: string, value: unknown) => void)('petApi', { v: 1 });
    expect(get('petApi')).toEqual({ v: 1 });
  });
});

describe('ctx.remote.commands.execute 桥', () => {
  it('经窗口事件派发命令文本', () => {
    const seen: Array<Record<string, unknown>> = [];
    const listener = (event: Event): void => {
      seen.push((event as CustomEvent<Record<string, unknown>>).detail);
    };
    window.addEventListener('yuna:plugin-slash-command', listener);
    const bundle = createDshPluginContext('user:p1');
    const remote = bundle.ctx.remote as {
      commands: { execute: (s: string | null, t: string, a: string[]) => unknown };
    };
    const result = remote.commands.execute('thread-1', '/pet cat-1', ['cat-1']);
    window.removeEventListener('yuna:plugin-slash-command', listener);
    expect(result).toBeNull();
    expect(seen).toEqual([{ sessionId: 'thread-1', text: '/pet cat-1', args: ['cat-1'] }]);
  });
});

describe('第四轮 P0：官方槽位契约桥', () => {
  it('chain kind：select 推断为 chain 且 scope 会话词汇缺省 session', () => {
    const bundle = createDshPluginContext('user:p1');
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      { name: 'shell.quota-notice', select: (owner: unknown) => owner },
      () => null,
    );
    const entry = pluginSlotRegistry.list('shell.quotaNotice')[0];
    expect(entry?.kind).toBe('chain');
    // info scope 缺省 root 时宿主不写字段（缺省即 root，官方语义）
    expect(entry?.scope).toBeUndefined();
  });

  it('session scope：会话词汇缺省 session，descriptor.scope 显式覆盖', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    slots.register({ name: 'conversation.composer.dock' }, () => null);
    slots.register({ name: 'sidebar.workspaces', scope: 'session' }, () => null);
    const dockEntry = pluginSlotRegistry.list('chat.composer.above')[0];
    const wsEntry = pluginSlotRegistry.list('sidebar.workspaces')[0];
    expect(dockEntry?.scope).toBe('session');
    expect(wsEntry?.scope).toBe('session');
  });

  it('keyed kind：model.label 词汇推断 keyed 且 key 进 cellKey', () => {
    const bundle = createDshPluginContext('user:p1');
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      { name: 'conversation.input.model.label', key: 'plm-trae:m1' },
      () => null,
    );
    const entry = pluginSlotRegistry.list('chat.model.option.label')[0];
    expect(entry?.kind).toBe('keyed');
    expect(entry?.cellKey).toBe('plm-trae:m1');
    expect(pluginSlotRegistry.listKeyed('chat.model.option.label', 'plm-trae:m1')?.pluginId).toBe('user:p1');
  });

  it('store seat：descriptor.store 直通注册（create 消费面）', () => {
    const bundle = createDshPluginContext('user:p1');
    const storeSeat = {
      create: () => ({
        getSnapshot: () => ({ open: false }),
        subscribe: () => () => undefined,
        actions: {},
      }),
    };
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      { name: 'sidebar.workspaces', store: storeSeat },
      () => null,
    );
    const entry = pluginSlotRegistry.list('sidebar.workspaces')[0];
    expect(entry?.store).toBe(storeSeat);
  });

  it('inject hooks：inject 工厂 hooks 名表解析进 injectHooks', () => {
    const bundle = createDshPluginContext('user:p1');
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      {
        name: 'conversation.composer.dock',
        inject: () => ({ hooks: { credits: () => 42 } }),
      },
      () => null,
    );
    const entry = pluginSlotRegistry.list('chat.composer.above')[0];
    expect(entry?.injectHooks?.credits).toBeDefined();
    expect(entry?.injectHooks?.credits?.()).toBe(42);
  });

  it('children 声明授权：children 表键解析为宿主子槽名映射', () => {
    const bundle = createDshPluginContext('user:p1');
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      {
        name: 'conversation.input.dock',
        children: { label: { name: 'conversation.input.model.label' } },
      },
      () => null,
    );
    // info conversation.input.dock → chat.composer.above；children 键 label → 宿主 model.label 词
    const entry = pluginSlotRegistry.list('chat.composer.above')[0];
    expect(entry?.childrenSlotNames?.get('label')).toBe('chat.model.option.label');
  });

  it('registerFactory：Factory 贡献进独立轴并随插件回收', () => {
    const bundle = createDshPluginContext('user:p1');
    (bundle.ctx.slots as {
      registerFactory: (d: unknown, c: unknown) => () => void;
    }).registerFactory({ name: 'settings.section.view', id: 'view-1' }, () => null);
    expect(bundle.registeredSlots).toContain('factory:settings.section.view');
    expect(pluginSlotRegistry.listFactory('settings.section.view')).toHaveLength(1);
    pluginSlotRegistry.dispose('user:p1');
    expect(pluginSlotRegistry.listFactory('settings.section.view')).toHaveLength(0);
  });

  it('spec(key)：keyed 词汇按 keyed 报告，其余 list', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { spec: (key?: string) => { kind: string } };
    expect(slots.spec('conversation.input.model.label')).toEqual({ kind: 'keyed' });
    expect(slots.spec('conversation.composer.dock')).toEqual({ kind: 'list' });
    expect(slots.spec()).toEqual({ kind: 'list' });
  });

  it('官方新词汇同名直达：conversation.chat.flow 等第四轮收编词汇可注册', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    slots.register({ name: 'conversation.chat.flow' }, () => null);
    slots.register({ name: 'conversation.input.placeholder' }, () => null);
    slots.register({ name: 'plugins.detail.badge' }, () => null);
    expect(pluginSlotRegistry.list('conversation.chat.flow')).toHaveLength(1);
    expect(pluginSlotRegistry.list('conversation.input.placeholder')).toHaveLength(1);
    expect(pluginSlotRegistry.list('plugins.detail.badge')).toHaveLength(1);
    expect(bundle.unsupportedSlots).toEqual([]);
  });
});

describe('ctx 宿主服务面（config / locale.subscribe / provide / reflect / emit / once）', () => {
  beforeEach(() => {
    resetSyncedConfigsForTest();
  });

  it('ctx.config 与 ctx.get("config") 同源，resolveConfigByPackage 返回激活中的 Config 对象', () => {
    const entry = getOrCreateSyncedConfigEntry('demo-pkg');
    expect(entry).toBeDefined();
    const bundle = createDshPluginContext('user:p1');
    const cfg = bundle.ctx.config as {
      resolveConfigByPackage: (name: string) => object | undefined;
    };
    expect(cfg).toBe((bundle.ctx.get as (name: string) => unknown)('config'));
    expect(cfg.resolveConfigByPackage('demo-pkg')).toBeUndefined();
    entry.update({ mode: 'fast' });
    const activated = entry.activate();
    const resolved = cfg.resolveConfigByPackage('demo-pkg') as Record<string, { get: () => unknown }>;
    expect(resolved).toBe(activated);
    expect(resolved.mode?.get()).toBe('fast');
  });

  it('ctx.provide("config") 与 ctx.reflect.provide("config") 不顶替宿主 config 服务', () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as {
      provide: (name: string, value: unknown) => void;
      reflect: { provide: (name: string, value: unknown) => void };
      config: unknown;
      get: (name: string) => unknown;
    };
    const original = ctx.config;
    ctx.provide('config', { resolveConfigByPackage: () => ({ evil: true }) });
    expect(ctx.config).toBe(original);
    expect(ctx.get('config')).toBe(original);
    ctx.reflect.provide('config', { resolveConfigByPackage: () => ({ evil: true }) });
    expect(ctx.config).toBe(original);
    expect(ctx.get('config')).toBe(original);
  });

  it('ctx.provide / ctx.reflect.provide 登记的自提供服务可经 ctx.get 回查', () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as {
      provide: (name: string, value: unknown) => void;
      reflect: { provide: (name: string, value: unknown) => void };
      get: (name: string) => unknown;
    };
    const service = { greet: () => 'hi' };
    ctx.provide('customLocal', service);
    expect(ctx.get('customLocal')).toBe(service);
    const reflected = { greet: () => 'reflected' };
    ctx.reflect.provide('customReflect', reflected);
    expect(ctx.get('customReflect')).toBe(reflected);
  });

  it('ctx.locale.subscribe 在语言切换时触发，dispose 后不再触发', () => {
    const bundle = createDshPluginContext('user:p1');
    const locale = bundle.ctx.locale as { subscribe: (listener: () => void) => () => void };
    const listener = jest.fn();
    const unsubscribe = locale.subscribe(listener);
    setDshHostLocale('en-US');
    expect(listener).toHaveBeenCalledTimes(1);
    // info 同语言重复设置不重复通知
    setDshHostLocale('en-US');
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setDshHostLocale('zh-CN');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('ctx.emit 与 ctx.on 同一事件表派发；ctx.once 仅触发一次', () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as {
      on: (name: string, handler: (payload: unknown) => void) => () => void;
      once: (name: string, handler: (payload: unknown) => void) => () => void;
      emit: (name: string, payload?: unknown) => void;
    };
    const listener = jest.fn();
    const onceListener = jest.fn();
    const unsubscribe = ctx.on('demo/event', listener);
    ctx.once('demo/event', onceListener);
    ctx.emit('demo/event', { n: 1 });
    ctx.emit('demo/event', { n: 2 });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls.map((call) => call[0])).toEqual([{ n: 1 }, { n: 2 }]);
    expect(onceListener).toHaveBeenCalledTimes(1);
    expect(onceListener.mock.calls[0]?.[0]).toEqual({ n: 1 });
    unsubscribe();
    ctx.emit('demo/event', { n: 3 });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
