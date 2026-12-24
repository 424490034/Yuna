/**
 * VersionStatusCard.test — 编码 CLI 版本状态卡渲染测试
 * 覆盖：未安装态安装按钮 / gateway 模式网关卡 / 可升级态升级按钮与版本号
 */
import { render, screen } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { VersionStatus } from '../../../../../../../../agent-chat/src/hooks/codeCli/types';
import { VersionStatusCard } from '../../../../../../../../agent-chat/src/components/settings/codeCli/VersionStatusCard';

// info 构造最小可用的版本状态（仅覆盖必填字段）
function makeStatus(overrides: Partial<VersionStatus> = {}): VersionStatus {
	return {
		installed: false,
		current: null,
		latest: null,
		canUpgrade: false,
		...overrides,
	};
}

// info 以 I18nProvider 包裹渲染（组件可见文案依赖 useI18n 上下文）
function renderWithI18n(ui: React.ReactElement): ReturnType<typeof render> {
	return render(<I18nProvider>{ui}</I18nProvider>);
}

// info 默认完整 Props（各用例按需覆盖）
function makeProps(overrides: Partial<Parameters<typeof VersionStatusCard>[0]> = {}) {
	return {
		toolId: 'claude-code',
		toolName: 'Claude Code',
		status: makeStatus(),
		onInstall: jest.fn(),
		onUpgrade: jest.fn(),
		onRemove: jest.fn(),
		onLaunch: jest.fn(),
		onStop: jest.fn(),
		...overrides,
	};
}

describe('VersionStatusCard', () => {
	it('未安装态展示安装按钮与最新版本号', () => {
		renderWithI18n(
			<VersionStatusCard
				{...makeProps({ status: makeStatus({ installed: false, latest: '1.2.3' }) })}
			/>,
		);

		// info 安装按钮（文案经 i18n，I18nProvider 默认 zh-CN）
		expect(screen.getByRole('button', { name: /安装/ })).toBeInTheDocument();
		// info 未安装时展示最新版本号
		expect(screen.getByText('最新版本')).toBeInTheDocument();
		expect(screen.getByText('v1.2.3')).toBeInTheDocument();
	});

	it('gateway 模式渲染网关卡：状态文案 + 仪表盘与启停按钮', () => {
		renderWithI18n(
			<VersionStatusCard
				{...makeProps({
					toolId: 'openclaw',
					toolName: 'OpenClaw',
					gatewayMode: true,
					gatewayRunning: true,
					onOpenDashboard: jest.fn(),
				})}
			/>,
		);

		// info 运行中状态文案
		expect(screen.getByText('网关运行中')).toBeInTheDocument();
		// info 仪表盘按钮与停止按钮（运行中主操作为停止）
		expect(screen.getByRole('button', { name: /打开仪表盘/ })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /停止/ })).toBeInTheDocument();
		// info 网关卡说明文案
		expect(
			screen.getByText(/OpenClaw 网关由独立服务管理/),
		).toBeInTheDocument();
		// info 不应出现安装链路按钮
		expect(screen.queryByRole('button', { name: /^安装$/ })).not.toBeInTheDocument();
	});

	it('可升级态展示升级按钮与目标版本号', () => {
		renderWithI18n(
			<VersionStatusCard
				{...makeProps({
					status: makeStatus({
						installed: true,
						current: '1.0.0',
						latest: '2.0.0',
						canUpgrade: true,
					}),
				})}
			/>,
		);

		// info 升级按钮（文案经 i18n）
		expect(screen.getByRole('button', { name: /升级/ })).toBeInTheDocument();
		// info 当前版本与可升级目标版本号同时展示
		expect(screen.getByText('v1.0.0')).toBeInTheDocument();
		expect(screen.getByText('v2.0.0')).toBeInTheDocument();
	});
});
