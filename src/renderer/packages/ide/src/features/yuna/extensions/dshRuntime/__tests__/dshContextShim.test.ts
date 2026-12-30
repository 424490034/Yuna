/**
 * @jest-environment jsdom
 */
/**
 * dshContextShim 用例：槽位映射注册/回收、语言包绑定、effect 生命周期、命令执行事件桥。
 */
import { renderHook } from '@testing-library/react';
import { createDshPluginContext, getDshRootStandardProps } from '../dshContextShim';
import { dshConversationRuntime } from '../dshConversationRuntime';
import { pluginSlotRegistry, resolvePluginSlotTitle, PLUGIN_SETTINGS_OPEN_EVENT } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { setDshHostLocale } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshLocaleBridge';
import { resetDshSettingsShellForTest } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSettingsShellStore';
import { resetDshShortcutsServiceForTest } from '../dshShortcutsService';
import {
  getOrCreateSyncedConfigEntry,
  resetSyncedConfigsForTest,
} from '../syncedConfig';

afterEach(() => {
  pluginSlotRegistry.dispose('user:p1');
  pluginSlotRegistry.dispose('user:p2');
  // info spec 声明是宿主级常驻状态：测试间全量复位，避免声明跨用例泄漏（官方声明即常驻）
  pluginSlotRegistry.resetRegistryForTest();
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
    expect(bundle.registeredSlots).toEqual(['settings.section']);
    const list = pluginSlotRegistry.list('settings.section');
    expect(list).toHaveLength(1);
    expect(list[0]?.pluginId).toBe('user:p1');
    expect(list[0]?.meta?.title).toBe('WorkBuddy 设置');
    dispose();
    expect(pluginSlotRegistry.list('settings.section')).toHaveLength(0);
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
    expect(bundle.registeredSlots).toEqual(['settings.section.icon']);
    const list = pluginSlotRegistry.list('settings.section.icon');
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
    // info panellist 现为真实注册槽（官方 list/root 语义）；未注册时官方 entries 为空数组语义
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
    const rows = pluginSlotRegistry.list('settings.section');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.entryId).sort()).toEqual(['pet-config', 'theme-zhongguo']);
    expect(rows.every((row) => (row.kind ?? 'list') === 'list')).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
    disposeFirst();
    disposeSecond();
    warnSpy.mockRestore();
  });

  it('inject 支持 generator 回调（yield 逐条注册驱动到完成）并返回幂等释放器', () => {
    const bundle = createDshPluginContext('user:p1');
    const registered: string[] = [];
    const slots = bundle.ctx.slots as { inject: (name: string, cb: unknown) => () => void };
    const dispose = slots.inject(
      'sidebar.right.pane.tab',
      function* (): Generator<void> {
        registered.push('a');
        yield;
        registered.push('b');
      },
    );
    expect(registered).toEqual(['a', 'b']);
    // info inject 返回可调用释放器（官方语义：可随 ctx.effect 登记）
    expect(typeof dispose).toBe('function');
    dispose();
    dispose();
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

  it('remoteAccess.whenAccess 立即执行回调并返回幂等释放器（宿主恒服务所有命名空间）', () => {
    const bundle = createDshPluginContext('user:p1');
    const remoteAccess = bundle.ctx.remoteAccess as {
      whenAccess: (name: string, cb: () => unknown) => () => void;
    };
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    let called = false;
    const disposeAccess = remoteAccess.whenAccess('settings/describe', () => {
      called = true;
      // info 回调内注册槽位应即时生效（与 slots.inject 同口径）
      slots.register({ name: 'sidebar.right.pane.tab', key: 'wb-settings' }, () => null);
    });
    expect(called).toBe(true);
    expect(typeof disposeAccess).toBe('function');
    // info 释放器回收回调内登记的槽位资源
    disposeAccess();
    expect(pluginSlotRegistry.list('sidebar.right.tab')).toHaveLength(0);
    // info generator 回调逐条驱动到完成
    let steps = 0;
    remoteAccess.whenAccess('settings/describe', function* () {
      steps += 1;
      yield;
      steps += 1;
    });
    expect(steps).toBe(2);
  });

  it('main/panellist 收编：panellist 真实注册 + rail 装饰，后到时补挂 rail 入口 meta', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void };
    // info settings.section 先注册（main 标题回落来源）
    slots.register({ name: 'settings.section', label: () => 'WorkBuddy 设置' }, () => null);
    // info main 先注册（无 meta）
    slots.register({ name: 'main', key: 'dsh-connect-workbuddy' }, () => null);
    expect(bundle.registeredSlots).toEqual(['settings.section', 'sidebar.right.tab']);
    // info 无 panellist 时 main 标题回落 settings.section 的 label（thunk 读取时解析）
    expect(resolvePluginSlotTitle(pluginSlotRegistry.list('sidebar.right.tab')[0]?.meta)).toBe(
      'WorkBuddy 设置',
    );
    // info panellist 后到：真实注册进 sidebar.panellist 槽 + 补挂标题（label 为函数口径）与图标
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
    // info panellist 真实条目进官方槽位（不在 sidebar.right.tab 面板体系内）
    expect(pluginSlotRegistry.list('sidebar.right.tab')).toHaveLength(1);
    const panellistEntries = pluginSlotRegistry.entries('sidebar.panellist');
    expect(panellistEntries).toHaveLength(1);
    expect(panellistEntries[0]?.pluginId).toBe('user:p1');
    expect(panellistEntries[0]?.options?.id).toBe('dsh-connect-workbuddy');
    // info 面板行关闭（撤销 panellist）：装饰与真实条目一并回收，标题与图标立即回落
    disposePanellist();
    const reverted = pluginSlotRegistry.list('sidebar.right.tab')[0];
    expect(resolvePluginSlotTitle(reverted?.meta)).toBe('WorkBuddy 设置');
    expect(reverted?.meta?.iconRenderer?.({ size: 18, active: false })).toBeNull();
    expect(pluginSlotRegistry.entries('sidebar.panellist')).toHaveLength(0);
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
  it('addLanguage 支持旧版插件语言目录登记、重复报错与 disposer 回收', () => {
    const bundle = createDshPluginContext('user:p1');
    const locale = bundle.ctx.locale as {
      addLanguage: (descriptor: { id: string; label?: string; fallback?: string }) => () => void;
    };
    const dispose = locale.addLanguage({ id: 'de', label: 'Deutsch', fallback: 'en' });
    expect(typeof dispose).toBe('function');
    expect(() => locale.addLanguage({ id: 'de', label: 'Deutsch' })).toThrow(/already registered/);
    dispose();
    expect(() => locale.addLanguage({ id: 'de', label: 'Deutsch', fallback: 'en' })).not.toThrow();
  });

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

  it('get 命中 commandUi 与宿主服务；未登记软依赖返回 undefined；provide 仅登记', () => {
    const bundle = createDshPluginContext('user:p1');
    const get = bundle.ctx.get as (name: string) => unknown;
    expect(get('commandUi')).toBeTruthy();
    // info sessions 已由降级服务承接（官方 sessions 消费面：稳定空快照）
    expect(get('sessions')).toBeDefined();
    // info 未登记软依赖仍返回 undefined
    expect(get('no-such-service')).toBeUndefined();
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

  it('keyed kind：显式 key 注册走 keyed（cellKey 进格键，宿主出口 shadowing 消费）', () => {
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

  it('store seat：同一实例的 useStore 在多次渲染间保持引用稳定', () => {
    const bundle = createDshPluginContext('user:p1');
    const storeSeat = {
      create: () => {
        const snapshot = { open: false };
        return {
          getSnapshot: () => snapshot,
          subscribe: () => () => undefined,
          actions: {},
        };
      },
    };
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      { name: 'sidebar.workspaces', store: storeSeat },
      () => null,
    );
    const entry = pluginSlotRegistry.list('sidebar.workspaces')[0];
    const context = { threadId: null, workspaceRoot: null, activeWorkflowId: null, t: (key: string) => key };
    const first = entry?.renderer?.(context) as { props: Record<string, unknown> } | undefined;
    const second = entry?.renderer?.(context) as { props: Record<string, unknown> } | undefined;
    expect(typeof first?.props.useStore).toBe('function');
    expect(second?.props.useStore).toBe(first?.props.useStore);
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

  it('conversationEvents / conversationViews 暴露宿主运行时注册表并支持 ctx 属性访问', () => {
    const bundle = createDshPluginContext('user:p1');
    const get = bundle.ctx.get as (name: string) => unknown;
    expect(get('conversationEvents')).toBe(dshConversationRuntime.events);
    expect(get('conversationViews')).toBe(dshConversationRuntime.views);
    expect((bundle.ctx as unknown as { conversationEvents?: unknown }).conversationEvents)
      .toBe(dshConversationRuntime.events);
    expect((bundle.ctx as unknown as { conversationViews?: unknown }).conversationViews)
      .toBe(dshConversationRuntime.views);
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

  it('spec(key)：官方 catalog 权威报告（含 scope），未声明回落 list/root', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as { spec: (key?: string) => { kind: string; scope?: string } };
    // info 官方 catalog：model.label 为 single/session（行内非交互徽标）
    expect(slots.spec('conversation.input.model.label')).toEqual({ kind: 'single', scope: 'session' });
    expect(slots.spec('conversation.composer.dock')).toEqual({ kind: 'list', scope: 'session' });
    expect(slots.spec('main')).toEqual({ kind: 'keyed', scope: 'root' });
    expect(slots.spec('shell.quota-notice')).toEqual({ kind: 'chain', scope: 'root' });
    // info 宿主自有表面按注册期首次声明或缺省 list/root 报告
    expect(slots.spec('chat.model.option.label')).toEqual({ kind: 'list', scope: 'root' });
    expect(slots.spec('not-in-catalog')).toEqual({ kind: 'list', scope: 'root' });
    expect(slots.spec()).toEqual({ kind: 'list', scope: 'root' });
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

describe('第五轮 P0：官方 SlotCore 方法面与宿主服务面', () => {
  it('entries/entriesOfSlot 复用注册表同对象引用且 entriesOfSlot 依赖槽位声明', () => {
    const bundle = createDshPluginContext('user:p1');
    const slots = bundle.ctx.slots as {
      register: (d: unknown, c: unknown) => () => void;
      entries: (k: string) => readonly unknown[];
      entriesOfSlot: (k: string) => readonly unknown[];
      subscribe: (listener: () => void) => () => void;
      getVersion: (k?: string) => number;
    };
    // info 未声明官方槽：entriesOfSlot 返回空（官方 NO_ENTRIES 语义）
    expect(slots.entriesOfSlot('plugins.item')).toEqual([]);
    slots.register({ name: 'plugins.item', id: 'row-1' }, () => null);
    const raw = slots.entries('plugins.item');
    const effective = slots.entriesOfSlot('plugins.item');
    // info 官方身份语义：entries/entriesOfSlot 与注册表同一对象引用（dshmarket reconcile 依赖）
    expect(raw).toBe(pluginSlotRegistry.entries('plugins.item'));
    expect(effective).toBe(pluginSlotRegistry.entriesOfSlot('plugins.item'));
    expect(effective).toHaveLength(1);
    expect((effective[0] as { options?: { id?: string } }).options?.id).toBe('row-1');
    // info subscribe/getVersion 透传注册表
    let notified = 0;
    const off = slots.subscribe(() => {
      notified += 1;
    });
    const before = slots.getVersion('plugins.item');
    const disposeRow = slots.register({ name: 'plugins.item', id: 'row-2' }, () => null);
    disposeRow();
    expect(notified).toBeGreaterThan(0);
    expect(slots.getVersion('plugins.item')).toBeGreaterThanOrEqual(before);
    off();
  });

  it('locale.register 三参重载：BCP 47 校验、重复 locale 抛错、disposer 移除自身贡献', () => {
    const bundle = createDshPluginContext('user:p1');
    const locale = bundle.ctx.locale as {
      register: (ns: string, a?: unknown, b?: unknown) => (() => void) | void;
      bind: (ns: string) => (key: string) => string;
    };
    // info 非法 BCP 47 抛错
    expect(() => locale.register('demo', 'not a locale', { title: 'x' })).toThrow();
    const first = locale.register('demo', 'zh-CN', { title: '中文标题' }) as () => void;
    // info 同 ns 重复 locale 抛错（官方语义）
    expect(() => locale.register('demo', 'zh-CN', { title: 'y' })).toThrow();
    locale.register('demo', 'en', { title: 'English title' });
    expect(locale.bind('demo')('title')).toBe('中文标题');
    // info disposer 幂等移除自身贡献
    first();
    first();
    expect(locale.bind('demo')('title')).toBe('English title');
  });

  it('locale.register 二参重载返回 disposer：注销后文案回落键名', () => {
    const bundle = createDshPluginContext('user:p1');
    const locale = bundle.ctx.locale as {
      register: (ns: string, dicts?: unknown) => (() => void) | void;
      bind: (ns: string) => (key: string) => string;
    };
    const dispose = locale.register('ctxEffectNs', {
      zh: { nav: '市场' },
      en: { nav: 'Market' },
    }) as () => void;
    expect(locale.bind('ctxEffectNs')('nav')).toBe('市场');
    dispose();
    expect(locale.bind('ctxEffectNs')('nav')).toBe('nav');
  });

  it('普通 props face 的 inject 原样透传（不把函数值误登记为 hooks）', () => {
    const bundle = createDshPluginContext('user:p1');
    const onOpen = () => undefined;
    (bundle.ctx.slots as { register: (d: unknown, c: unknown) => () => void }).register(
      {
        name: 'conversation.input.dock',
        inject: () => ({ onOpen, hooks: { scope: { getSnapshot: () => ({ value: true }), subscribe: () => () => undefined } } }),
      },
      () => null,
    );
    const entry = pluginSlotRegistry.list('chat.composer.above')[0];
    // info hooks 表解析进 injectHooks；普通 props 键不进 hook 名表
    expect(entry?.injectHooks?.scope).toBeDefined();
    expect(entry?.injectHooks?.onOpen).toBeUndefined();
    // info 渲染面：hooks 翻成 useScope，普通 props 原样透传
    const renderer = entry?.renderer;
    const element = renderer?.({
      threadId: null,
      workspaceRoot: null,
      activeWorkflowId: null,
      t: (key) => key,
    }) as { props: Record<string, unknown> } | undefined;
    expect(element?.props?.onOpen).toBe(onOpen);
    expect(typeof element?.props?.useScope).toBe('function');
  });

  it('remote.$on 订阅宿主事件并返回退订（plugin-manager/changed 桥）', () => {
    const bundle = createDshPluginContext('user:p1');
    const remote = bundle.ctx.remote as {
      $on: (event: string, handler: (payload?: unknown) => void) => () => void;
    };
    const listener = jest.fn();
    const off = remote.$on('plugin-manager/changed', listener);
    (bundle.ctx as unknown as { emit: (name: string, payload?: unknown) => void }).emit('plugin-manager/changed', { n: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0]).toEqual({ n: 1 });
    off();
    off();
    (bundle.ctx as unknown as { emit: (name: string, payload?: unknown) => void }).emit('plugin-manager/changed', { n: 2 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('layout 服务提供 panelInfo 快照与 selectPanel 动作（mnemon/dshmarket 消费面）', () => {
    const bundle = createDshPluginContext('user:p1');
    const layout = (bundle.ctx.get as (name: string) => unknown)('layout') as {
      panelInfo: { getSnapshot: () => { activePanelId: string | null }; subscribe: (l: () => void) => () => void };
      selectPanel: (id: string | null) => void;
    };
    expect(layout.panelInfo.getSnapshot().activePanelId).toBeNull();
    let seen: string | null | undefined;
    const off = layout.panelInfo.subscribe(() => {
      seen = layout.panelInfo.getSnapshot().activePanelId;
    });
    expect(() => layout.selectPanel('mnemon')).toThrow('main panel "mnemon" is not registered');
    (bundle.ctx.slots as { register: (definition: unknown, component: unknown) => () => void }).register(
      { name: 'main', key: 'mnemon' }, () => null,
    );
    layout.selectPanel('mnemon');
    expect(seen).toBe('mnemon');
    layout.selectPanel(null);
    expect(seen).toBeNull();
    off();
  });

  it('pluginNavigation.openBundle/openList 派发导航事件', () => {
    const seen: Array<Record<string, unknown>> = [];
    const listener = (event: Event): void => {
      seen.push((event as CustomEvent<Record<string, unknown>>).detail);
    };
    window.addEventListener(PLUGIN_SETTINGS_OPEN_EVENT, listener);
    const bundle = createDshPluginContext('user:p1');
    const navigation = bundle.ctx.pluginNavigation as {
      openBundle: (id?: string) => void;
      openList: () => void;
    };
    navigation.openBundle('dsh-market');
    navigation.openList();
    window.removeEventListener(PLUGIN_SETTINGS_OPEN_EVENT, listener);
    expect(seen).toEqual([{ sectionId: 'dsh-market' }, { sectionId: '' }]);
  });

  it('connection.isLoopback/rpc.call/api.host.openPath 提供官方消费面', async () => {
    const bundle = createDshPluginContext('user:p1');
    const connection = bundle.ctx.connection as {
      isLoopback: boolean;
      rpc: { call: (c: string, e: string, p?: unknown, s?: AbortSignal) => Promise<unknown> };
      api: { host: { openPath: (args: { path: string }) => Promise<{ result: { ok: boolean } }> } };
    };
    expect(connection.isLoopback).toBe(true);
    // info 未登记 channel 且无 shell 时按 RPC 错误拒绝（官方 not-found 语义）
    await expect(connection.rpc.call('/dsh-missing', 'Read/all')).rejects.toThrow();
    // info openPath 无 shell 时返回 ok:false（不抛错）
    const reply = await connection.api.host.openPath({ path: '/tmp/x' });
    expect(reply.result.ok).toBe(false);
  });

  it('rpc.call 未登记 channel 回落主进程桥并解包官方 envelope', async () => {
    // info 临时挂 shell 桩：invoke 按 channel 应答主进程桥 envelope
    const invoke = jest.fn(async (channel: string) => {
      expect(channel).toBe('cordis:connectionCall');
      return { ok: true, value: { status: 'ready' } };
    });
    (window as unknown as { yunaShell: { invoke: unknown } }).yunaShell = { invoke };
    try {
      const bundle = createDshPluginContext('user:p1');
      const connection = bundle.ctx.connection as {
        rpc: { call: (c: string, e: string, p?: unknown) => Promise<unknown> };
      };
      await expect(connection.rpc.call('/dsh-mnemon-read', 'status', { n: 1 })).resolves.toEqual({ status: 'ready' });
      expect(invoke).toHaveBeenCalledWith('cordis:connectionCall', {
        channel: '/dsh-mnemon-read',
        endpoint: 'status',
        payload: { n: 1 },
      });
      // info 桥侧失败（not-found envelope）归一为 DshRemoteError 上抛
      (invoke as jest.Mock).mockResolvedValueOnce({
        ok: false,
        error: { code: 'gateway/not-found', message: 'channel unavailable' },
      });
      await expect(connection.rpc.call('/dsh-missing', 'status', {})).rejects.toMatchObject({
        code: 'gateway/not-found',
      });
    } finally {
      delete (window as unknown as { yunaShell?: unknown }).yunaShell;
    }
  });

  it('官方 ui-action-cards turnTail 仍完成激活，但不与 IDE 自适应 frame 重复注册', () => {
    const bundle = createDshPluginContext('bundle:ui-action-cards');
    (bundle.ctx.slots as { register: (definition: unknown, component: unknown) => () => void }).register(
      {
        name: 'conversation.chat.turnTail',
        id: '@deepseek-ai/dsh-client-ui-action-cards',
        locale: 'actionCards',
      },
      () => null,
    );
    expect(bundle.registeredSlots).toEqual([]);
    expect(pluginSlotRegistry.list('chat.message.after')).toHaveLength(0);
  });

  it('get sessions/workspaces/uiSession/modules/settingsScope/pluginChanges/actionCards 提供降级服务面', () => {
    const bundle = createDshPluginContext('user:p1');
    const get = bundle.ctx.get as (name: string) => unknown;
    const sessions = get('sessions') as { list: { getSnapshot: () => { items: unknown[] } } };
    expect(sessions.list.getSnapshot().items).toEqual([]);
    const workspaces = get('workspaces') as { list: { getSnapshot: () => { recentWorkspaceId?: string } } };
    expect(workspaces.list.getSnapshot()).toBeDefined();
    expect(get('uiSession')).toBeDefined();
    const modules = get('modules') as { list: () => string[]; get: (id: string) => unknown };
    expect(Array.isArray(modules.list())).toBe(true);
    expect(get('settingsScope')).toBeDefined();
    expect(get('skillsScope')).toBeDefined();
    const changes = get('pluginChanges') as { bundle: (l?: unknown) => () => void };
    expect(typeof changes.bundle).toBe('function');
    const cards = get('actionCards') as { register: (c?: unknown) => () => void };
    expect(typeof cards.register).toBe('function');
    // info inputTriggers.sessionOf 无会话时 undefined
    const triggers = get('inputTriggers') as { sessionOf: (scope?: unknown) => string | undefined };
    expect(() => triggers.sessionOf()).toThrow('requires a retained IDE Session scope');
  });

  it('根标准 props 跨次读取保持 hook 身份稳定，scope 快照不会反复触发渲染', () => {
    const first = getDshRootStandardProps();
    const second = getDshRootStandardProps();
    expect(second.useSessions).toBe(first.useSessions);
    expect(second.useScope).toBe(first.useScope);
    expect(second.useTheme).toBe(first.useTheme);
    expect(second.useResource).toBe(first.useResource);
    const useScope = first.useScope as () => { value: boolean };
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      if (renders > 5) throw new Error('scope snapshot loop');
      return useScope();
    });
    expect(result.current).toEqual({ value: true });
    expect(renders).toBeLessThanOrEqual(2);
  });
});
