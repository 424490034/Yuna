/**
 * ConfigList.test — 编码 CLI 供应商配置列表渲染测试
 * 覆盖：空态协议提示兜底 / 供应商卡片渲染与当前项标记
 */
import { render, screen } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { ProviderAccount } from '../../../../../../../../agent-chat/src/types/codeCli';
import { ConfigList } from '../../../../../../../../agent-chat/src/components/settings/codeCli/ConfigList';

// info 供应商图标走打包资源（import.meta.glob），jest 环境以固定 stub 替换
jest.mock('../../../../../../../../agent-chat/src/utils/providerIcons', () => ({
	getProviderIconUrl: () => 'mock://provider-icon',
}));

// info 构造最小可用的供应商账户（仅覆盖必填字段，渲染链路不依赖其余字段）
function makeProvider(overrides: Partial<ProviderAccount> = {}): ProviderAccount {
	return {
		id: 'acct-deepseek-1',
		vendorId: 'deepseek',
		label: 'DeepSeek 账户',
		authMode: 'api_key',
		enabled: true,
		isDefault: false,
		createdAt: '',
		updatedAt: '',
		...overrides,
	};
}

// info 以 I18nProvider 包裹渲染（组件可见文案依赖 useI18n 上下文）
function renderWithI18n(ui: React.ReactElement): ReturnType<typeof render> {
	return render(<I18nProvider>{ui}</I18nProvider>);
}

describe('ConfigList', () => {
	it('providers 为空时展示空态标题与 emptyHint 协议说明', () => {
		renderWithI18n(
			<ConfigList
				toolName="Claude Code"
				providers={[]}
				providerConfigs={{}}
				currentProviderId={null}
				resolveMeta={() => ({ providerName: '' })}
				onConfigure={jest.fn()}
				onToggleCurrent={jest.fn()}
				onReorder={jest.fn()}
				emptyHint="缺少 Anthropic 兼容协议的模型供应商"
			/>,
		);

		expect(screen.getByText('缺少匹配的模型供应商')).toBeInTheDocument();
		expect(screen.getByText(/缺少 Anthropic 兼容协议的模型供应商/)).toBeInTheDocument();
	});

	it('渲染供应商卡片且当前项以停用按钮标记', () => {
		const provider = makeProvider();
		renderWithI18n(
			<ConfigList
				toolName="Claude Code"
				providers={[provider]}
				providerConfigs={{}}
				currentProviderId={provider.id}
				resolveMeta={() => ({ providerName: 'DeepSeek 官方', modelName: 'deepseek-chat' })}
				onConfigure={jest.fn()}
				onToggleCurrent={jest.fn()}
				onReorder={jest.fn()}
			/>,
		);

		// info 供应商展示名与模型名经 resolveMeta 返回
		expect(screen.getByText('DeepSeek 官方')).toBeInTheDocument();
		expect(screen.getByText('deepseek-chat')).toBeInTheDocument();
		// info 当前项标记：旧实现为 isCurrent ? '停用' : '启用' 的按钮文案差异
		expect(screen.getByRole('button', { name: /停用/ })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /启用/ })).not.toBeInTheDocument();
	});
});
