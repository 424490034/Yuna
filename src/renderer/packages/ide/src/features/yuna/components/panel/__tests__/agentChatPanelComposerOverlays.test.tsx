/**
 * AgentChatPanel Composer 浮层契约：
 * 传入 composerOverlays 能力时在面板内渲染四个菜单并挂载 .yuna-scope；
 * 不传时保持 IDE 既有行为（由 AppShellOverlays 承载，面板内不渲染）。
 */
import { render } from '@testing-library/react';
import { AgentChatPanel } from '../AgentChatPanel';
import { I18nProvider } from '../../../i18n';
import { buildPanelProps } from './helpers/panelPropsFactory';

// info 富输入依赖 react-dom/server，与浮层契约无关，替换为空壳
jest.mock('../ComposerRichInput', () => ({
	ComposerRichInput: () => <div data-testid="composer-rich-input" />,
}));
// info DEV 日志判定依赖 import.meta，Jest 无法解析，直接关闭
jest.mock('../devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../utils/debugLog', () => ({ debugLog: () => undefined }));
jest.mock('../ChatMarkdown', () => ({ ChatMarkdown: () => null }));
jest.mock('../ChangeReviewBar', () => ({ ChangeReviewBar: () => null }));
jest.mock('../ChangeSummaryBar', () => ({ ChangeSummaryBar: () => null }));
jest.mock('../TeamPlanReviewPanel', () => ({ TeamPlanReviewPanel: () => null }));
jest.mock('../TeamPlanRevisionCard', () => ({ TeamPlanRevisionCard: () => null }));
jest.mock('../../common/TeamRoleAvatar', () => ({ TeamRoleAvatar: () => null }));
jest.mock('../../common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));
jest.mock('../AgentChatAcpBadge', () => ({ AgentChatAcpBadge: () => null }));
jest.mock('../AgentChatAcpStream', () => ({ AgentChatAcpStream: () => null }));
jest.mock('../AgentChatAcpPermissionCard', () => ({ AgentChatAcpPermissionCard: () => null }));
	jest.mock('../AgentChatAcpElicitationCard', () => ({ AgentChatAcpElicitationCard: () => null }));
jest.mock('../AgentChatAcpQueueBar', () => ({ AgentChatAcpQueueBar: () => null }));
jest.mock('../AgentChatAcpStatusCard', () => ({ AgentChatAcpStatusCard: () => null }));
jest.mock('../AgentChatUsageBar', () => ({ AgentChatUsageBar: () => null }));
jest.mock('../../services/ServiceListPanel', () => ({ ServiceListMount: () => null }));
jest.mock('../ComposerGitBranchRow', () => ({ ComposerGitBranchRow: () => null }));
// info 知识库列表走网络，浮层装配测试不关心其数据
jest.mock('../../../hooks/useComposerKnowledgeBases', () => ({
	useComposerKnowledgeBases: () => ({
		bases: [],
		selectedIds: [],
		selectedNames: [],
		toggle: () => undefined,
		add: () => undefined,
		remove: () => undefined,
		refresh: async () => undefined,
		loading: false,
		error: false,
	}),
}));
// info MCP 实时状态走 SSE，浮层装配测试不建立真实连接
jest.mock('../../../hooks/useMcpStatusEvents', () => ({
	useMcpStatusEvents: () => ({
		statuses: {},
		connected: false,
		reconnect: () => undefined,
		retryServer: async () => undefined,
	}),
}));
// info 联网搜索配置走网络，浮层装配测试按不可用处理
jest.mock('../../../hooks/useWebSearchAvailability', () => ({
	useWebSearchAvailability: () => ({ available: false, loaded: true }),
	notifyWebSearchConfigChanged: jest.fn(),
}));
// info 壳上下文：只提供浮层数据源所需最小切片
jest.mock('../../shell/appShellContexts', () => ({
	...jest.requireActual('../../shell/appShellContexts'),
	useAppShellChromeCore: () => ({
		shell: undefined,
		t: (key: string) => key,
		setLocale: () => undefined,
		locale: 'zh-CN',
	}),
	useAppShellGitMeta: () => ({ gitStatusOk: false }),
	useAppShellGitFiles: () => ({ gitChangedPaths: [], diffPreviews: {} }),
	useAppShellSettings: () => ({
		agentCustomization: {},
		mergedAgentCustomization: { commands: [], skills: [] },
		promptTemplates: [],
	}),
	useAppShellWorkspace: () => ({
		workspace: null,
		searchFiles: async () => ({ items: [] }),
	}),
}));
// info pretext 依赖 ESM 文本测量包，jsdom 下不需要真实排版
jest.mock('../../../utils/pretextLayout', () => ({
	estimateAtMenuContentHeightPx: () => 100,
}));
jest.mock('../../../utils/streamingStore', () => ({
	useStreaming: () => '',
	useStreamingThinking: () => '',
	useStreamingToolPreview: () => null,
	useLiveAssistantBlocks: () => ({ blocks: [] }),
	useThinkingTick: () => 0,
	useLiveAssistantActive: () => false,
	useLiveAssistantTodos: () => [],
}));

// info 渲染面板并包裹 yuna 作用域：浮层容器断言依赖真实 .yuna-scope
function renderPanel(options: { enabled: boolean }) {
	const base = buildPanelProps();
	const sharedComposerProps = { ...base.sharedComposerProps, plusMenuOpen: true };
	return render(
		<div className="yuna-scope">
			<I18nProvider>
				<AgentChatPanel
					{...base}
					sharedComposerProps={sharedComposerProps}
					composerOverlays={options.enabled ? { enabled: true } : undefined}
				/>
			</I18nProvider>
		</div>
	);
}

describe('AgentChatPanel Composer 浮层能力', () => {
	// info 传入能力：+ 菜单在面板内渲染并挂载 .yuna-scope
	it('传入 composerOverlays 时在 .yuna-scope 内渲染浮层', () => {
		const { container } = renderPanel({ enabled: true });

		const menu = container.querySelector('.ref-plus-menu');
		expect(menu).not.toBeNull();
		expect(container.querySelector('.yuna-scope')?.contains(menu)).toBe(true);
	});

	// info 不传能力：IDE 既有行为不变，面板内不渲染浮层
	it('不传 composerOverlays 时不渲染面板内浮层', () => {
		const { container } = renderPanel({ enabled: false });
		expect(container.querySelector('.ref-plus-menu')).toBeNull();
	});
});


