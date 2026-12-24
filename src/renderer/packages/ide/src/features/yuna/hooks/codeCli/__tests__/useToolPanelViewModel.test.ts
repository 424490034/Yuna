// info useToolPanelViewModel 契约测试
// info 用例 1：store 同值发布不换引用；gateway 变化不带动工具配置切片
// info 用例 2：同一 store 下不同 toolId 的协议过滤互不串扰
import { act, renderHook } from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { CodeCliConfigs } from '../../../../../../../agent-chat/src/vendor/shared/types/codeCli';
import { CLI_API_GATEWAY_PROVIDER_ID } from '../../../../../../../agent-chat/src/vendor/shared/types/codeCli';
import { CLI_TOOL_PROVIDER_MAP } from '../../../../../../../agent-chat/src/components/settings/codeCli/cliTools';
import type { ProviderAccount } from '../../../../../../../agent-chat/src/types/codeCli';
import { createCodeCliStore } from '../../../../../../../agent-chat/src/hooks/codeCli/store/codeCliStore';
import { CodeCliStoreProvider } from '../../../../../../../agent-chat/src/hooks/codeCli/store/codeCliStoreHooks';
import { EMPTY_GATEWAY, EMPTY_MANAGED } from '../../../../../../../agent-chat/src/hooks/codeCli/store/codeCliStable';
import type {
  CodeCliActions,
  CodeCliMetaSlice,
  CodeCliSnapshot,
} from '../../../../../../../agent-chat/src/hooks/codeCli/store/codeCliStoreTypes';
import { useToolPanelViewModel } from '../../../../../../../agent-chat/src/hooks/codeCli/useToolPanelViewModel';

// info 单点 mock ide 包 useRequest：全部 apis hooks 经它发请求
jest.mock('../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest', () => ({
  useRequest: () => [
    { loading: false, data: undefined, requestBody: undefined },
    jest.fn(() => Promise.resolve({ data: undefined })),
    jest.fn(),
  ],
}));

// info Anthropic 协议账户
const anthropicAccount: ProviderAccount = {
  id: 'acct-anthropic',
  vendorId: 'anthropic',
  label: 'Anthropic 官方',
  authMode: 'api_key',
  apiProtocol: 'anthropic-messages',
  enabled: true,
  isDefault: false,
  createdAt: '',
  updatedAt: '',
};

// info OpenAI 兼容协议账户
const openaiAccount: ProviderAccount = {
  id: 'acct-openai',
  vendorId: 'openai',
  label: 'OpenAI 兼容',
  authMode: 'api_key',
  apiProtocol: 'openai-completions',
  enabled: true,
  isDefault: false,
  createdAt: '',
  updatedAt: '',
};

// info 供应商账户稳定列表
const stableAccounts: ProviderAccount[] = [anthropicAccount, openaiAccount];

// info 稳定操作集（视图模型只读取引用）
function buildActions(): CodeCliActions {
  const noop = async (): Promise<void> => undefined;
  return {
    writeConfig: async () => undefined,
    clearConfig: noop,
    refreshConfigs: noop,
    refreshProviders: noop,
    install: noop,
    upgrade: async () => undefined,
    remove: async () => true,
    getDependents: async () => [],
    gatewayStart: noop,
    gatewayStop: noop,
    gatewayOpenDashboard: noop,
    dshLaunch: noop,
    dshStop: async () => true,
    dshOpenWebUi: noop,
    hermesLaunch: noop,
    hermesStop: async () => true,
    hermesOpenWebUi: noop,
    refreshBinary: () => undefined,
    onCustomToolsChanged: () => undefined,
  };
}

// info 稳定元信息切片（引用恒定，模拟真实 store 的 useCallback 产物）
const stableMeta: CodeCliMetaSlice = {
  models: [],
  modelsLoading: false,
  terminals: [],
  filterProviders: (toolId, candidate) => {
    const filterFn = CLI_TOOL_PROVIDER_MAP[toolId];
    return filterFn ? filterFn(candidate).filter((p) => p.enabled) : [];
  },
  makeModelFilter: () => () => true,
  resolveProviderMeta: (provider) => ({ providerName: provider.label, modelName: undefined }),
};

// info 构建 store 快照
function buildSnapshot(configs: CodeCliConfigs, actions: CodeCliActions): CodeCliSnapshot {
  return {
    configs,
    accounts: stableAccounts,
    statuses: {},
    installing: new Set<string>(),
    upgrading: new Set<string>(),
    customTools: [],
    meta: stableMeta,
    gateway: EMPTY_GATEWAY,
    dsh: EMPTY_MANAGED,
    hermes: EMPTY_MANAGED,
    sidebarTools: [],
    providerSummaries: {},
    actions,
  };
}

describe('codeCliStore 切片隔离', () => {
  it('同值配置发布不换引用；gateway 变化不带动工具配置切片', () => {
    const actions = buildActions();
    const store = createCodeCliStore();
    const configs: CodeCliConfigs = {
      t1: { providers: {}, current: null, installStatus: 'installed' },
      t2: { providers: {}, current: null, installStatus: 'not-installed' },
    };
    expect(store.publish(buildSnapshot(configs, actions))).toBe(true);
    const t1 = store.getToolConfig('t1');
    const t2 = store.getToolConfig('t2');

    // info 深拷贝但内容一致的配置：不产生变化
    const sameConfigs: CodeCliConfigs = JSON.parse(JSON.stringify(configs)) as CodeCliConfigs;
    expect(store.publish(buildSnapshot(sameConfigs, actions))).toBe(false);
    expect(store.getToolConfig('t1')).toBe(t1);

    // info gateway 变化：只换 gateway 切片，工具配置切片保持引用
    const gatewayChanged: CodeCliSnapshot = {
      ...buildSnapshot(configs, actions),
      gateway: { ...EMPTY_GATEWAY, isRunning: true },
    };
    expect(store.publish(gatewayChanged)).toBe(true);
    expect(store.getToolConfig('t1')).toBe(t1);
    expect(store.getToolConfig('t2')).toBe(t2);
    expect(store.getGateway().isRunning).toBe(true);
  });

  it('单工具配置变化只替换该工具切片', () => {
    const actions = buildActions();
    const store = createCodeCliStore();
    const base: CodeCliConfigs = {
      t1: { providers: {}, current: null, installStatus: 'installed' },
      t2: { providers: {}, current: null, installStatus: 'installed' },
    };
    store.publish(buildSnapshot(base, actions));
    const t2 = store.getToolConfig('t2');

    const changed: CodeCliConfigs = {
      ...base,
      t1: { providers: {}, current: 'p1', installStatus: 'installed' },
    };
    expect(store.publish(buildSnapshot(changed, actions))).toBe(true);
    expect(store.getToolConfig('t1').current).toBe('p1');
    expect(store.getToolConfig('t2')).toBe(t2);
  });
});

describe('useToolPanelViewModel 视图模型隔离', () => {
  it('toolId=claude-code 与 toolId=qwen-code 的 supportedProviders 协议过滤互不串扰', async () => {
    const actions = buildActions();
    const store = createCodeCliStore();
    store.publish(buildSnapshot({}, actions));
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(
        CodeCliStoreProvider,
        { store },
        React.createElement(App, null, React.createElement(I18nProvider, null, children)),
      );

    const claude = renderHook(() => useToolPanelViewModel('claude-code', {}), { wrapper });
    const qwen = renderHook(() => useToolPanelViewModel('qwen-code', {}), { wrapper });

    await act(async () => {
      await Promise.resolve();
    });

    // info claude 视图：网关虚拟条目 + anthropic 协议账户
    const claudeIds = claude.result.current.supportedProviders.map((p) => p.id);
    expect(claudeIds).toContain(CLI_API_GATEWAY_PROVIDER_ID);
    expect(claudeIds).toContain('acct-anthropic');
    expect(claudeIds).not.toContain('acct-openai');

    // info qwen 视图：网关虚拟条目 + openai 兼容协议账户
    const qwenIds = qwen.result.current.supportedProviders.map((p) => p.id);
    expect(qwenIds).toContain(CLI_API_GATEWAY_PROVIDER_ID);
    expect(qwenIds).toContain('acct-openai');
    expect(qwenIds).not.toContain('acct-anthropic');

    // info 工具元信息按 toolId 独立派生
    expect(claude.result.current.activeMeta.id).toBe('claude-code');
    expect(qwen.result.current.activeMeta.id).toBe('qwen-code');
  });
});
