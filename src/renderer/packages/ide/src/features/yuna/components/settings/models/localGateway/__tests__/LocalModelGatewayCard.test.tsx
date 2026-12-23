// info 本地模型网关卡片 API Key 脱敏与显隐切换测试

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { LocalModelGatewayView } from '../../../../../../../../../agent-chat/src/vendor/shared/ide/localModelGateway';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { LocalModelGatewayCard } from '../../../../../../../../../agent-chat/src/components/settings/models/localGateway/LocalModelGatewayCard';

// info 完整 API Key（用于断言明文/脱敏切换）
const FULL_KEY = 'sk-yuna-lgw-4a1ad5bbbc1b459795863e7cbd522339';
// info 默认脱敏形态（前 16 位 + 省略号）
const MASKED_KEY = 'sk-yuna-lgw-4a1a…';

// info 构造最小可用网关视图
function makeGateway(): LocalModelGatewayView {
  return {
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
    apiKey: FULL_KEY,
    port: 23400,
    enabled: true,
    visibleHosts: ['127.0.0.1'],
    createdAt: 0,
    updatedAt: 0,
    status: { running: true, starting: false, providers: {}, anchors: {} },
    availableHosts: ['127.0.0.1'],
  };
}

// info 渲染卡片（依赖 i18n 上下文）
function renderCard(): void {
  render(
    <I18nProvider>
      <LocalModelGatewayCard
        gateway={makeGateway()}
        busy={false}
        onToggle={jest.fn()}
        onEdit={jest.fn()}
        onRemove={jest.fn().mockResolvedValue(undefined)}
        onChangeVisibleHosts={jest.fn()}
        onResetProvider={jest.fn()}
      />
    </I18nProvider>,
  );
}

// info API Key 脱敏与显隐
describe('LocalModelGatewayCard API Key', () => {
  it('masks the key by default and reveals it on demand', () => {
    renderCard();
    expect(screen.getByText(MASKED_KEY)).toBeInTheDocument();
    expect(screen.queryByText(FULL_KEY)).toBeNull();

    fireEvent.click(screen.getByLabelText('显示'));
    expect(screen.getByText(FULL_KEY)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('隐藏'));
    expect(screen.getByText(MASKED_KEY)).toBeInTheDocument();
    expect(screen.queryByText(FULL_KEY)).toBeNull();
  });
});
