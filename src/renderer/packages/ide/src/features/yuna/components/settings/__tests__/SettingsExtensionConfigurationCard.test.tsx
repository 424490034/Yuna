/**
 * SettingsExtensionConfigurationCard.test — 扩展配置区块（列表 + 弹框）契约测试。
 * 覆盖：仅声明配置的扩展入列 / 列表展示 displayName 与配置项数 / 点击行开弹框 /
 * 统一保存按钮逐键提交并投影宿主 / 取消关闭弹框。
 * 外部依赖（RPC 客户端与宿主投影）全部 mock，断言消费者视角的可见行为。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsExtensionConfigurationCard } from '../../../../../../../agent-chat/src/components/settings/SettingsExtensionConfigurationCard';
import type {
	ExtConfigurationContribution,
	ExtConfigurationValues,
} from '../../../../../../../agent-chat/src/extensions/extensionsClient';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
	globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info RPC 客户端 mock（按 action 记录调用）
const mockListContributions = jest.fn<Promise<ExtConfigurationContribution[]>, []>();
const mockGetValues = jest.fn<Promise<ExtConfigurationValues>, []>();
const mockSetValue = jest.fn<
	Promise<Record<string, ExtConfigurationValues[string][string]>>,
	[extensionId: string, key: string, value: ExtConfigurationValues[string][string]]
>();
const mockApplyToHost = jest.fn<Promise<void>, [ExtConfigurationValues]>();

jest.mock('../../../../../../../agent-chat/src/extensions/extensionsClient', () => ({
	listConfigurationContributions: () => mockListContributions(),
	getExtensionConfiguration: () => mockGetValues(),
	setExtensionConfigurationValue: (
		extensionId: string,
		key: string,
		value: ExtConfigurationValues[string][string]
	) => mockSetValue(extensionId, key, value),
}));

jest.mock('../../../../../../../agent-chat/src/extensions/extConfigurationRuntime', () => ({
	applyExtensionConfigurationToHost: (values: ExtConfigurationValues) => mockApplyToHost(values),
}));

// info getServePort mock（logo URL 构造；jsdom 无真实后端，img 加载失败走 onError 回落）
jest.mock('../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
	getServePort: () => 34567,
}));

/** 声明样例（一个带 icon/displayName，一个无 icon） */
const CONTRIBS: ExtConfigurationContribution[] = [
	{
		extensionId: 'demo.pretty',
		title: '演示',
		displayName: 'Demo Pretty',
		icon: 'media/icon.png',
		version: '1.0.0',
		properties: {
			'demo.enabled': { type: 'boolean', default: true },
			'demo.mode': { type: 'string', enum: ['medium', 'high'], default: 'medium' },
		},
	},
	{
		extensionId: 'demo.plain',
		title: 'Plain',
		displayName: null,
		icon: null,
		version: '2.1.0',
		properties: { 'plain.name': { type: 'string' } },
	},
];

/** 已保存值样例 */
const SAVED: ExtConfigurationValues = { 'demo.pretty': { 'demo.enabled': false } };

beforeEach(() => {
	mockListContributions.mockReset().mockResolvedValue(CONTRIBS);
	mockGetValues.mockReset().mockResolvedValue(SAVED);
	mockSetValue.mockReset().mockImplementation(async () => ({}));
	mockApplyToHost.mockReset().mockResolvedValue(undefined);
});

/** 渲染卡片（包 I18nProvider） */
function renderCard() {
	return render(
		<I18nProvider>
			<SettingsExtensionConfigurationCard />
		</I18nProvider>
	);
}

describe('SettingsExtensionConfigurationCard — 列表', () => {
	it('按扩展分行渲染：displayName 优先、展示配置项数与版本', async () => {
		renderCard();
		await waitFor(() => expect(screen.getByTestId('ext-config-row-demo.pretty')).toBeInTheDocument());
		expect(screen.getByTestId('ext-config-row-demo.plain')).toBeInTheDocument();
		expect(screen.getByText('Demo Pretty')).toBeInTheDocument();
		// info 无 displayName 的扩展回落声明标题
		expect(screen.getByText('Plain')).toBeInTheDocument();
		expect(screen.getByText('2 项配置 · v1.0.0')).toBeInTheDocument();
		expect(screen.getByText('1 项配置 · v2.1.0')).toBeInTheDocument();
	});

	it('加载失败时展示错误文案且不渲染列表', async () => {
		mockListContributions.mockReset().mockRejectedValue(new Error('rpc-down'));
		renderCard();
		await waitFor(() => expect(screen.getByText('rpc-down')).toBeInTheDocument());
		expect(screen.queryByTestId('ext-config-row-demo.pretty')).not.toBeInTheDocument();
	});
});

describe('SettingsExtensionConfigurationCard — 弹框', () => {
	it('点击行打开弹框，控件按已保存值/默认值初始化', async () => {
		renderCard();
		await waitFor(() => expect(screen.getByTestId('ext-config-row-demo.pretty')).toBeInTheDocument());
		fireEvent.click(screen.getByTestId('ext-config-row-demo.pretty'));
		// info 弹框出现，扩展 id 在页脚展示
		await waitFor(() => expect(screen.getByText('demo.pretty')).toBeInTheDocument());
		// info 布尔控件反映已保存值 false（而非默认 true）
		const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
		expect(checkbox.checked).toBe(false);
		// info 枚举控件按默认值选中 medium
		const select = screen.getByRole('combobox') as HTMLSelectElement;
		expect(select.value).toBe('medium');
	});

	it('修改后点保存：逐键提交并投影宿主，随后关闭弹框', async () => {
		renderCard();
		await waitFor(() => expect(screen.getByTestId('ext-config-row-demo.pretty')).toBeInTheDocument());
		fireEvent.click(screen.getByTestId('ext-config-row-demo.pretty'));
		await waitFor(() => expect(screen.getByRole('checkbox')).toBeInTheDocument());

		// info 勾选布尔项（false → true）
		fireEvent.click(screen.getByRole('checkbox'));
		// info 保存
		fireEvent.click(screen.getByRole('button', { name: '保存' }));
		await waitFor(() => expect(mockSetValue).toHaveBeenCalledTimes(2));
		expect(mockSetValue).toHaveBeenCalledWith('demo.pretty', 'demo.enabled', true);
		expect(mockSetValue).toHaveBeenCalledWith('demo.pretty', 'demo.mode', 'medium');
		expect(mockApplyToHost).toHaveBeenCalledTimes(1);
		// info 保存成功后弹框关闭（antd 关闭动画结束后 Modal 从 DOM 卸载）
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});

	it('取消关闭弹框：不发生任何写入', async () => {
		renderCard();
		await waitFor(() => expect(screen.getByTestId('ext-config-row-demo.pretty')).toBeInTheDocument());
		fireEvent.click(screen.getByTestId('ext-config-row-demo.pretty'));
		await waitFor(() => expect(screen.getByRole('checkbox')).toBeInTheDocument());
		fireEvent.click(screen.getByRole('checkbox'));
		fireEvent.click(screen.getByRole('button', { name: '取消' }));
		expect(mockSetValue).not.toHaveBeenCalled();
		// info 弹框关闭（antd 关闭动画结束后 Modal 从 DOM 卸载；写入零发生已在上行断言）
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});
});
