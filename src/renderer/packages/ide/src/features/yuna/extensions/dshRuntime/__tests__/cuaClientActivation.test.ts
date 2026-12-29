/**
 * @jest-environment jsdom
 */
/**
 * CUA 客户端 bundle 实激活探针：以真实 @deepseek-ai/dsh-cua/lib/client.js 走宿主模块图与
 * 上下文桥，校验官方 CUA 权限面板、设置页、审批卡、会话活动与资源提供者在宿主装配链路可用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { activateDshClientModule, resetDshClientActivationsForTest } from '../dshClientActivator';
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
} from '../../pluginClientLoader';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { PluginSlotOutlet } from '../../../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import { collectDshModuleStylesheets, resetDshModulesForTest } from '../dshModuleRegistry';
import { bindDshConfigFormsShell, resetDshConfigFormsForTest } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge';
import { sessionPanelActivityHub } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSessionPanelActivityHub';
import { createDshPluginContext } from '../dshContextShim';
import { dshPrimitivesModule } from '../dshPrimitives';

/** 读取真实 CUA 客户端 bundle 源码 */
function readCuaClientSource(): string {
  const file = path.join(process.cwd(), 'node_modules', '@deepseek-ai', 'dsh-cua', 'lib', 'client.js');
  return fs.readFileSync(file, 'utf8');
}

/** fake shell 调用记录 */
interface InvokeCall {
  /** 通道名 */
  channel: string;
  /** 调用载荷 */
  payload: unknown;
}

/** 测试中可切换的 ui-cua 行配置值 */
let rowConfig: Record<string, unknown> = {
  enabled: true,
  blockSystemInput: true,
  blockPreview: false,
  blockAnimations: false,
};

/** 调用记录 */
let invokeCalls: InvokeCall[] = [];

/**
 * 构造 fake 平台 shell（宿主行配置 + cordis remoteCall 应答）
 *
 * @returns fake shell
 */
function createFakeShell(): NonNullable<Window['yunaShell']> {
  const invoke = jest.fn(async (channel: string, payload?: unknown): Promise<unknown> => {
    invokeCalls.push({ channel, payload });
    if (channel === 'plugins:getHostRowConfig') {
      return { ok: true, values: { ...rowConfig } };
    }
    if (channel === 'plugins:saveHostRowConfig') {
      const record = (payload ?? {}) as { config?: Record<string, unknown> };
      rowConfig = { ...rowConfig, ...(record.config ?? {}) };
      return { ok: true, values: { ...rowConfig }, hotUpdated: true };
    }
    if (channel === 'cordis:remoteCall') {
      const record = (payload ?? {}) as { namespace?: string; method?: string };
      const endpoint = `${record.namespace ?? ''}/${record.method ?? ''}`;
      switch (endpoint) {
        case 'cuaAccess/systemInputConfiguration':
          return { ok: true, value: { blocked: true, writable: true } };
        case 'cuaAccess/previewAvailable':
          return { ok: true, value: false };
        case 'cuaAccess/animationsAvailable':
          return { ok: true, value: true };
        case 'cuaAccess/systemStatus':
          return {
            ok: true,
            value: {
              platform: 'windows',
              sessionLocked: false,
              captureAvailable: true,
              elevated: false,
              helper: { name: 'helper' },
            },
          };
        case 'cuaAccess/applications':
          return { ok: true, value: { allowedApps: [], blockedApps: [], persistentAvailable: true } };
        case 'cuaAccess/applicationIcons':
          return { ok: true, value: {} };
        case 'pluginInventory/list':
          return {
            ok: true,
            value: { entries: [{ enabled: true, moduleName: '@deepseek-ai/dsh-cua-windows' }] },
          };
        default:
          return { ok: false, error: { code: 'gateway/not-found', message: `missing ${endpoint}` } };
      }
    }
    return { ok: false, error: 'unhandled-channel' };
  });
  return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/**
 * 受控求值器：直接执行 bundle 源码（jsdom 下 window 全局可用）
 *
 * @param source bundle 源码
 * @returns 空模块导出（真实导出经 __ModuleLoader__ 图求值）
 */
async function evalSource(source: string): Promise<Record<string, unknown>> {
  new Function(source)();
  return {};
}

/**
 * 等待微任务与短定时器收敛
 *
 * @param times 微任务轮数
 */
async function settle(times = 4): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setTimeout(resolve, 10));
}

beforeEach(() => {
  rowConfig = { enabled: true, blockSystemInput: true, blockPreview: false, blockAnimations: false };
  invokeCalls = [];
  resetDshClientActivationsForTest();
  resetDshModulesForTest();
  clearPluginClientCache();
  resetDshConfigFormsForTest();
  sessionPanelActivityHub.dispose();
  pluginSlotRegistry.dispose('bundle:ui-cua');
  const shell = createFakeShell();
  (window as unknown as { yunaShell?: unknown }).yunaShell = shell;
  bindDshConfigFormsShell(shell);
  configurePluginClientSourceFetcher(async () => readCuaClientSource());
  configurePluginClientModuleEvaluator(evalSource);
});

afterEach(() => {
  cleanup();
  pluginSlotRegistry.dispose('bundle:ui-cua');
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
  resetDshModulesForTest();
  resetDshClientActivationsForTest();
  resetDshConfigFormsForTest();
  sessionPanelActivityHub.dispose();
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
});

describe('CUA 客户端 bundle 激活', () => {
  it('真实 bundle 装配成功并登记权限面板/设置页/工具视图槽位与资源提供者', async () => {
    const result = await activateDshClientModule('bundle:ui-cua', 'http://127.0.0.1:7001/client.js');
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.unsupportedSlots).toEqual([]);
    expect(new Set(result.registeredSlots)).toEqual(
      new Set([
        'tool.call.toolview',
        'conversation.composer',
        'plugins.item',
        'plugins.item.preview',
        'plugins.item.control',
        'shell.overlay',
        'conversation.session.panel.activity.icon',
      ]),
    );
    await settle();

    // info 审批链与首次说明两个 composer 链项都已注册
    const composer = pluginSlotRegistry.list('conversation.composer');
    expect(composer).toHaveLength(2);
    expect(composer.every((entry) => typeof entry.component === 'function')).toBe(true);
    expect(composer[0].kind).toBe('chain');
    expect(composer[0].pluginId).toBe('bundle:ui-cua');
    expect(typeof composer[0].elect).toBe('function');
    expect(composer[0].elect?.({ pendingInteraction: { kind: 'question', questions: [] } })).toBeNull();
    const matched = composer[0].elect?.({
      pendingInteraction: {
        kind: 'question',
        questions: [
          {
            id: 'cua-app-access',
            intent: { kind: 'approval', approve: 'Allow', reject: 'Deny' },
          },
        ],
      },
    }) as { item?: { id?: string } } | null;
    expect(matched?.item?.id).toBe('cua-app-access');

    // info 设置页与插件行 control / toast / keyed 工具视图与活动图标
    const pluginItem = pluginSlotRegistry.list('plugins.item').find((entry) => entry.entryId === 'ui-cua');
    expect(pluginItem).toBeDefined();
    expect(typeof pluginItem?.meta?.title).toBe('function');
    const pluginTitle = (pluginItem?.meta?.title as (() => unknown) | undefined)?.();
    expect(typeof pluginTitle).toBe('string');
    expect(String(pluginTitle).length).toBeGreaterThan(0);
    expect(pluginSlotRegistry.listKeyed('plugins.item.control', 'ui-cua')).toBeDefined();
    expect(
      pluginSlotRegistry.list('shell.overlay').some((entry) => entry.entryId === 'cua-permission-outcome'),
    ).toBe(true);
    expect(pluginSlotRegistry.listKeyed('tool.call.toolview', 'cua')).toBeDefined();
    expect(
      pluginSlotRegistry.listKeyed('conversation.session.panel.activity.icon', 'computer-use-apps'),
    ).toBeDefined();

    // info 行配置 enabled=true 后活动装配完成：登记 computer-use-apps 观察者
    expect(sessionPanelActivityHub.entries().map((entry) => entry.id)).toContain('computer-use-apps');
    expect(invokeCalls.map((call) => call.channel)).toEqual(
      expect.arrayContaining(['cordis:remoteCall', 'plugins:getHostRowConfig']),
    );

    // info 样式表元数据可收集且 --dsw-* 别名层覆盖 CUA 样式变量
    const stylesheets = collectDshModuleStylesheets();
    const cuaStyle = stylesheets.find((sheet) => sheet.ownerId === '@deepseek-ai/dsh-cua');
    expect(cuaStyle).toBeDefined();
    const cssText = stylesheets
      .filter((sheet) => sheet.ownerId === '@deepseek-ai/dsh-cua')
      .map((sheet) => sheet.css)
      .join('\n');
    expect(cssText).toContain('--dsw-alias-label-primary');
    const hostCss = fs.readFileSync(
      path.join(process.cwd(), 'src/renderer/packages/agent-chat/src/styles/index.css'),
      'utf8',
    );
    const usedDswVars = new Set<string>();
    for (const match of cssText.matchAll(/var\((--dsw-[A-Za-z0-9-]+)/g)) {
      usedDswVars.add(match[1]);
    }
    const missingAliases = [...usedDswVars].filter((token) => !hostCss.includes(`${token}:`));
    expect(missingAliases).toEqual([]);
  });

  it('官方首次使用说明由专用 composer 链接管，伪造问题不会被匹配', async () => {
    const result = await activateDshClientModule('bundle:ui-cua', 'http://127.0.0.1:7005/client.js');
    expect(result.ok).toBe(true);
    await settle();
    const composer = pluginSlotRegistry.list('conversation.composer');
    const firstUsePayload = {
      pendingInteraction: {
        kind: 'question',
        questions: [
          {
            id: 'cua-first-use',
            question: 'New feature: computer use',
            detail:
              'DeepSeek Harness can now operate desktop apps for you. You will be asked to approve any app before the agent accesses it, actions run in the background whenever possible without taking over your mouse or keyboard unless you allow it, and pressing Stop in the conversation stops all operations. In Plugins → Computer use, you can turn this feature on or off and configure app permissions and preferences.',
            options: [{ label: 'Got it' }],
          },
        ],
      },
    };
    const matchedEntries = composer.filter((entry) => entry.elect?.(firstUsePayload));
    expect(matchedEntries).toHaveLength(1);
    const matched = composer
      .map((entry) => entry.elect?.(firstUsePayload))
      .find((value) => value != null) as { item?: { id?: string } } | null | undefined;
    expect(matched?.item?.id).toBe('cua-first-use');

    const spoofPayload = {
      pendingInteraction: {
        kind: 'question',
        questions: [
          {
            ...firstUsePayload.pendingInteraction.questions[0],
            detail: 'Model supplied lookalike text',
          },
        ],
      },
    };
    expect(composer.some((entry) => entry.elect?.(spoofPayload))).toBe(false);
  });

  it('官方 CUA 消费的 primitives 键在宿主共享模块全部可用', async () => {
    await activateDshClientModule('bundle:ui-cua', 'http://127.0.0.1:7002/client.js');
    const requiredKeys = [
      'Button',
      'DisclosureRow',
      'IconCursorOutlineRegular',
      'IconInspectOutlineRegular',
      'IconKeyboardOutlineRegular',
      'IconLayersOutlineRegular',
      'IconScreenshotOutlineRegular',
      'IconSettingsOutlineRegular',
      'IconSparkleRegular',
      'IconWarningOutlineRegular',
      'IconWindowOutlineRegular',
      'Modal',
      'Switch',
      'TextShimmer',
      'Toast',
    ];
    for (const key of requiredKeys) {
      expect(dshPrimitivesModule[key]).toBeDefined();
    }
  });

  it('plugins.item.preview 通过宿主图片工厂显示官方预览资产', async () => {
    const result = await activateDshClientModule('bundle:ui-cua', 'http://127.0.0.1:7008/client.js');
    expect(result.ok).toBe(true);
    await settle();
    const view = render(
      createElement(PluginSlotOutlet, {
        slotId: 'plugins.item.preview',
        context: { threadId: 'session-1', workspaceRoot: null, activeWorkflowId: null, t: (key: string) => key },
        entryKey: 'ui-cua',
      }),
    );
    await waitFor(() => {
      const image = view.container.querySelector('img');
      expect(image).toBeTruthy();
      expect(image?.getAttribute('src')).toMatch(/preview(\.zh)?-[^/]+\.svg$/);
      expect(image?.getAttribute('alt')).toBeTruthy();
    });
    view.unmount();
  });

  it('行配置 enabled=false 时不挂载会话活动，但权限面板槽位照常登记', async () => {
    rowConfig = { ...rowConfig, enabled: false };
    const result = await activateDshClientModule('bundle:ui-cua', 'http://127.0.0.1:7003/client.js');
    await settle();
    expect(result.ok).toBe(true);
    expect(pluginSlotRegistry.list('plugins.item').some((entry) => entry.entryId === 'ui-cua')).toBe(true);
    expect(sessionPanelActivityHub.entries()).toHaveLength(0);
  });

  it('设置页 blockAnimations 反向语义：blockAnimations=true 时「显示操作动画」开关为关，切换写回 false', async () => {
    rowConfig = { ...rowConfig, blockAnimations: true };
    const result = await activateDshClientModule('bundle:ui-cua', 'http://127.0.0.1:7004/client.js');
    expect(result.ok).toBe(true);
    await settle();
    const view = render(
      createElement(PluginSlotOutlet, {
        slotId: 'plugins.item',
        context: { threadId: 'session-1', workspaceRoot: null, activeWorkflowId: null, t: (key: string) => key },
        only: 'ui-cua',
      }),
    );
    await waitFor(() => {
      expect(screen.getByText('显示操作动画')).toBeTruthy();
    });
    // info 系统键鼠说明文案由宿主覆写为"开启后免再次确认"版本
    expect(screen.getByText(/无需再次确认/)).toBeTruthy();
    await settle();
    const toggle = screen.getByRole('switch', { name: '显示操作动画' }) as HTMLButtonElement;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await waitFor(() => {
      expect(toggle.disabled).toBe(false);
    });
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(rowConfig.blockAnimations).toBe(false);
    });
    expect(
      invokeCalls.some(
        (call) => call.channel === 'plugins:saveHostRowConfig' && JSON.stringify(call.payload).includes('blockAnimations'),
      ),
    ).toBe(true);
    view.unmount();
  });

  it('typert 描述符 mode=stream 挂载为流方法，直接方法经 cordis:remoteCall', async () => {
    const bundle = createDshPluginContext('bundle:ui-cua');
    const ctx = bundle.ctx as unknown as {
      remote: { $mount: (contribution: unknown) => Promise<() => Promise<void>> };
      get: (name: string) => unknown;
    };
    const dispose = await ctx.remote.$mount({
      package: '@deepseek-ai/dsh-cua',
      descriptors: [
        { namespace: 'cuaAccess', method: 'systemStatus', mode: undefined },
        { namespace: 'cuaAccess', method: 'sessionApps', mode: 'stream' },
      ],
      methods: {
        'cuaAccess/systemStatus': { service: 'cuaAccess' },
        'cuaAccess/sessionApps': { service: 'cuaAccess', mode: 'stream' },
      },
    });
    const namespace = ctx.get('remote.cuaAccess') as {
      systemStatus: () => Promise<{ ok: boolean; value?: unknown }>;
      sessionApps: (sessionId: string) => AsyncIterable<unknown>;
    };
    await expect(namespace.systemStatus()).resolves.toEqual({
      ok: true,
      value: expect.objectContaining({ platform: 'windows' }),
    });
    const stream = namespace.sessionApps('session-1');
    expect(typeof stream[Symbol.asyncIterator]).toBe('function');
    // info 流经 IPC 桥接：非 Electron 环境下直接失败（不误走直接 RPC）
    const iterator = stream[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toThrow('dsh remote stream requires Electron IPC');
    await dispose();
  });
});
