// info 本地模型网关用量分区渲染测试

import { render, screen } from '@testing-library/react';
import React from 'react';

import type { CostDashboardData } from '../../../../../../../../agent-chat/src/types/costDashboard';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { LocalGatewayUsageSection } from '../../../../../../../../agent-chat/src/components/settings/cost/LocalGatewayUsageSection';

// info 构造消耗统计明细行
function detail(patch: Partial<CostDashboardData['details'][number]>) {
  return {
    at: 1,
    modelId: 'glm-5',
    providerId: 'provider-a',
    threadId: '',
    mode: 'local-gateway',
    purpose: 'local-gateway',
    gatewayId: 'lmg-1',
    gatewayName: '测试网关',
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
    tokens: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, total: 120 },
    ...patch,
  };
}

// info 构造完整数据（仅分区使用的字段有意义）
const DATA = {
  ok: true,
  currency: 'USD',
  fromMs: 0,
  toMs: 10,
  totals: {},
  daily: [],
  weekly: [],
  monthly: [],
  byModel: [],
  byProvider: [],
  byPurpose: [],
  byKind: [],
  pricing: [],
  duplicatesSkipped: 0,
  details: [
    detail({ modelId: 'glm-5', total: 1.2 }),
    detail({ modelId: 'qwen-max', total: 0.8 }),
    detail({
      modelId: 'ide-model',
      providerId: 'provider-b',
      purpose: 'turn',
      mode: 'agent',
      gatewayId: undefined,
      gatewayName: undefined,
      total: 9,
    }),
  ],
} as unknown as CostDashboardData;

// info 分区渲染
describe('LocalGatewayUsageSection', () => {
  it('groups local gateway usage by gateway and model only', () => {
    render(
      <I18nProvider>
        <LocalGatewayUsageSection
          data={DATA}
          modelLabel={(modelId) => modelId}
          providerLabel={(providerId) => providerId}
        />
      </I18nProvider>,
    );

    expect(screen.getByText('本地模型网关用量')).toBeInTheDocument();
    expect(screen.getByText('测试网关')).toBeInTheDocument();
    expect(screen.getByText('glm-5')).toBeInTheDocument();
    expect(screen.getByText('qwen-max')).toBeInTheDocument();
    expect(screen.queryByText('ide-model')).toBeNull();
    expect(screen.getAllByText('provider-a').length).toBeGreaterThan(0);
  });
});
