// info 本地模型网关面板渲染测试：可编辑网关、只读条目与 icon 按钮标题

import { render, screen } from '@testing-library/react';
import React from 'react';

import type {
  LocalModelGatewayReadonlyView,
  LocalModelGatewayView,
} from '../../../../../../../../../agent-chat/src/vendor/shared/ide/localModelGateway';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { messagesEn } from '../../../../../../../../../agent-chat/src/i18n/messages.en';
import { messagesZhCN } from '../../../../../../../../../agent-chat/src/i18n/messages.zh-CN';
import { LocalModelGatewayContent } from '../../../../../../../../../agent-chat/src/components/settings/models/localGateway/LocalModelGatewayContent';

// info 可编辑网关视图
const GATEWAY: LocalModelGatewayView = {
  id: 'gateway-1',
  name: '测试网关',
  mode: 'single',
  providers: [
    {
      providerId: 'provider-1',
      providerLabel: '测试供应商',
      priority: 1,
      models: [{ modelId: 'model-1', modelLabel: '测试模型' }],
    },
  ],
  failover: {
    errorThreshold: 3,
    cooldownMs: 60_000,
    disableProviderOnFailover: true,
  },
  protocol: 'openai-chat',
  lanEnabled: false,
  apiKey: 'sk-yuna-lgw-4a1ad5bbbc1b459795863e7cbd522339',
  port: 23400,
  enabled: true,
  visibleHosts: ['127.0.0.1'],
  createdAt: 0,
  updatedAt: 0,
  status: { running: true, starting: false, providers: {}, anchors: {} },
  availableHosts: ['127.0.0.1'],
};

// info 编码 CLI 只读条目
const READONLY: LocalModelGatewayReadonlyView = {
  id: 'codecli:claude-code',
  toolId: 'claude-code',
  toolLabel: 'Claude Code',
  providerId: 'provider-1',
  providerLabel: '测试供应商',
  modelId: 'model-1',
  modelLabel: '测试模型',
  baseUrl: 'http://127.0.0.1:23333',
  apiKey: 'sk-gateway',
  running: false,
};

// info 网关 hook 返回值
const mockHookValue = {
  gateways: [GATEWAY],
  availableHosts: ['127.0.0.1'],
  readonlyGateways: [READONLY],
  loading: false,
  saving: false,
  pendingIds: new Set<string>(),
  error: undefined,
  refreshing: false,
  refresh: jest.fn(),
  manualRefresh: jest.fn(),
  createGateway: jest.fn(),
  updateGateway: jest.fn(),
  removeGateway: jest.fn(),
  startGateway: jest.fn(),
  stopGateway: jest.fn(),
  resetProvider: jest.fn(),
};

jest.mock('../../../../../../../../../agent-chat/src/components/settings/models/localGateway/useLocalModelGateways', () => ({
  useLocalModelGateways: () => mockHookValue,
}));

jest.mock('../../../../../../../../../agent-chat/src/hooks/codeCli/useOpenClawProviderAccounts', () => ({
  useOpenClawProviderAccounts: () => ({ accounts: [] }),
}));

// info 面板渲染
describe('LocalModelGatewayContent', () => {
  it('renders editable and read-only gateways with icon actions', () => {
    render(
      <I18nProvider>
        <LocalModelGatewayContent />
      </I18nProvider>,
    );

    expect(screen.getByText('测试网关')).toBeInTheDocument();
    expect(screen.getAllByText('测试供应商').length).toBeGreaterThan(0);
    expect(screen.getAllByText('测试模型').length).toBeGreaterThan(0);
    expect(screen.getByText('编码 CLI 本地 API 网关（只读）')).toBeInTheDocument();
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
    expect(screen.getAllByText('测试网关').length).toBe(1);
    expect(screen.getAllByTitle('编辑').length).toBe(1);
    expect(screen.getByTitle('新增网关')).toBeInTheDocument();
    expect(screen.getByTitle('刷新')).toBeInTheDocument();
    expect(screen.getAllByTitle('复制').length).toBeGreaterThan(0);
    // info 本地 LLM 管理入口的文案键必须被词典收录，不能原样露出键名
    expect(screen.getByText('本地 LLM 管理')).toBeInTheDocument();
    expect(screen.getByText('管理本地模型模块、模型库与实例加载。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开本地 LLM 管理' })).toBeInTheDocument();
    expect(screen.queryByText('settings.localLlmManage.title')).not.toBeInTheDocument();
    expect(screen.queryByText('settings.localLlmManage.description')).not.toBeInTheDocument();
  });

  it('本地 LLM 管理入口在中英文词典中都有文案', () => {
    // info 入口卡片的全部文案键
    const keys = [
      'settings.localLlmManage.title',
      'settings.localLlmManage.description',
      'settings.localLlmManage.open',
    ];
    for (const key of keys) {
      expect(messagesZhCN[key]).toBeTruthy();
      expect(messagesEn[key]).toBeTruthy();
    }
  });
});
