// info 复现+回归测试：编辑抽屉 modelBindings 回填与交互（实机反馈三症状定位后的守护用例）
/**
 * 实机反馈：①编辑已有网关看不到改动（身份配置行没出现）②模型无法选择 ③已有配置不回填。
 * 根因：模型多选未挂 Form.Item name（未注册字段），Form.useWatch 深路径经 getFieldsValue()
 * 过滤未注册字段永远拿到 undefined。修复为注册字段 + 受控组件值映射后，此用例守护不回归。
 */
import { describe, expect, it } from '@jest/globals';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { LocalModelGatewayEditDrawer } from '../../../../../../../../../agent-chat/src/components/settings/models/localGateway/LocalModelGatewayEditDrawer';
import type { ProviderAccount } from '../../../../../../../../../agent-chat/src/types/codeCli';
import type { LocalModelGatewayView } from '../../../../../../../../../agent-chat/src/vendor/shared/ide/localModelGateway';

// info 测试账户（与实机 SA·Custom-customb2 场景同构；夹具仅含本用例消费字段）
const accounts = [
  {
    id: 'custom-customb2',
    label: 'Custom-customb2',
    apiProtocol: 'openai-chat' as const,
    model: 'glm-5.3-flash',
    fallbackModels: ['glm-4.7'],
    metadata: { customModels: [] },
  },
] as unknown as ProviderAccount[];

// info 已有网关视图（模拟 list 返回的真实数据形态）
const gateway: LocalModelGatewayView = {
  id: 'lmg-a61f7603',
  name: 'SA·Custom-customb2',
  mode: 'single',
  providers: [
    {
      providerId: 'custom-customb2',
      providerLabel: 'Custom-customb2',
      priority: 1,
      models: [
        { modelId: 'glm-5.3-flash', modelLabel: 'glm-5.3-flash' },
        { modelId: 'glm-4.7', modelLabel: 'glm-4.7' },
      ],
    },
  ],
  failover: { errorThreshold: 3, cooldownMs: 60000, disableProviderOnFailover: true },
  protocol: 'openai-chat',
  lanEnabled: false,
} as unknown as LocalModelGatewayView;

// info i18n 替换为直接回显 key（只断言行为不断言文案）
jest.mock('../../../../../../../../../agent-chat/src/i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

// info watcher 批处理 settle 等待（macroTask + React rerender）
const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

describe('LocalModelGatewayEditDrawer modelBindings 回填与交互', () => {
  it('编辑模式：已有配置回填（供应商/模型 tags/身份行出现）', async () => {
    render(
      <LocalModelGatewayEditDrawer
        open
        gateway={gateway}
        accounts={accounts}
        submitting={false}
        onClose={() => {}}
        onSubmit={async () => true}
      />,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Custom-customb2').length).toBeGreaterThan(0);
    });
    await settle();

    const shown = document.body.textContent ?? '';
    expect(shown).toContain('glm-5.3-flash');
    expect(shown).toContain('glm-4.7');
    // info 全局身份区块渲染（Divider 标题 + 全局 Select，无 per-model 身份行）
    expect(shown).toContain('settings.localModelGateway.identityTitle');
    expect(document.querySelectorAll('.ref-local-gateway-model-identity-row').length).toBe(0);
    // info 不出现「必选」校验错误
    expect(shown).not.toContain('settings.localModelGateway.modelsRequired');
  });

  it('新增模式：默认账户首个模型自动预选', async () => {
    render(
      <LocalModelGatewayEditDrawer
        open
        gateway={null}
        accounts={accounts}
        submitting={false}
        onClose={() => {}}
        onSubmit={async () => true}
      />,
    );
    await settle();

    expect(document.body.textContent).toContain('glm-5.3-flash');
    expect(document.querySelectorAll('.ref-local-gateway-model-identity-row').length).toBe(0);
  });

  it('编辑模式：提交值保留 modelBindings 与身份配置', async () => {
    const submitted: unknown[] = [];
    render(
      <LocalModelGatewayEditDrawer
        open
        gateway={gateway}
        accounts={accounts}
        submitting={false}
        onClose={() => {}}
        onSubmit={async (values) => {
          submitted.push(values);
          return true;
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Custom-customb2').length).toBeGreaterThan(0);
    });
    await settle();

    fireEvent.click(screen.getByText('common.save'));
    await waitFor(() => expect(submitted.length).toBe(1));

    const first = submitted[0] as {
      providers: { models: { modelId: string; providerIdentity?: string }[] }[];
    };
    expect(first.providers[0].models.map((model) => model.modelId)).toEqual([
      'glm-5.3-flash',
      'glm-4.7',
    ]);
    expect(first.providers[0].models[0].providerIdentity).toBeUndefined();
  });
});
