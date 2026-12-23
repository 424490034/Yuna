// info 面板浮层控制器装配测试：MCP 列表/回调接入配置，技能与知识库透传回归
import { createRef } from 'react';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { useComposerAtMention } from '../../../../../../../agent-chat/src/hooks/useComposerAtMention';
import { useComposerKnowledgeBases } from '../../../../../../../agent-chat/src/hooks/useComposerKnowledgeBases';
import { useComposerSlashCommand } from '../../../../../../../agent-chat/src/hooks/useComposerSlashCommand';
import { useComposerUrlCompletion } from '../../../../../../../agent-chat/src/hooks/useComposerUrlCompletion';
import { useUrlCompletionSchemes } from '../../../../../../../agent-chat/src/apis/urlCompletion';
import { useAppShellSettings, useAppShellSettingsOptional, useAppShellWorkspace } from '../../../../../../../agent-chat/src/components/shell/appShellContexts';
import { useComposerMcpMenu } from '../../../../../../../agent-chat/src/components/panel/useComposerMcpMenu';
import { useComposerOverlaysController } from '../../../../../../../agent-chat/src/components/panel/useComposerOverlaysController';
import type { UseComposerOverlaysControllerParams } from '../../../../../../../agent-chat/src/components/panel/composerOverlaysTypes';
import type { ComposerPlusMcpItem } from '../../../../../../../agent-chat/src/components/menus/ComposerPlusMenu';

jest.mock('../../../../../../../agent-chat/src/components/panel/useComposerMcpMenu', () => ({ useComposerMcpMenu: jest.fn() }));
jest.mock('../../../../../../../agent-chat/src/hooks/useComposerAtMention', () => ({ useComposerAtMention: jest.fn() }));
jest.mock('../../../../../../../agent-chat/src/hooks/useComposerKnowledgeBases', () => ({
	useComposerKnowledgeBases: jest.fn(),
}));
jest.mock('../../../../../../../agent-chat/src/hooks/useComposerSlashCommand', () => ({ useComposerSlashCommand: jest.fn() }));
jest.mock('../../../../../../../agent-chat/src/hooks/useComposerUrlCompletion', () => ({ useComposerUrlCompletion: jest.fn() }));
jest.mock('../../../../../../../agent-chat/src/apis/urlCompletion', () => ({ useUrlCompletionSchemes: jest.fn() }));
// info 联网搜索入口可用性由独立 hook 提供，装配测试直接给定判定
let mockWebSearchAvailable = true;
jest.mock('../../../../../../../agent-chat/src/hooks/useWebSearchAvailability', () => ({
	useWebSearchAvailability: () => ({ available: mockWebSearchAvailable, loaded: true }),
	notifyWebSearchConfigChanged: jest.fn(),
}));
jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellSettings: jest.fn(),
	// info 可选读取与必选读取共享同一 mock 值，保证两条读取路径看到相同设置
	useAppShellSettingsOptional: jest.fn(),
	useAppShellWorkspace: jest.fn(),
	// info MCP 资源 hook 依赖壳通道；装配测试给定空壳（不发起真实请求）
	useAppShellChromeCore: () => ({ shell: null }),
}));
// info 文件图标模块依赖 react-dom/server（常驻 MessagePort），与控制器装配无关
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));

const mockedUseMcpMenu = useComposerMcpMenu as jest.MockedFunction<typeof useComposerMcpMenu>;
const mockedUseAtMention = useComposerAtMention as jest.MockedFunction<typeof useComposerAtMention>;
const mockedUseKnowledgeBases = useComposerKnowledgeBases as jest.MockedFunction<
	typeof useComposerKnowledgeBases
>;
const mockedUseSlashCommand = useComposerSlashCommand as jest.MockedFunction<
	typeof useComposerSlashCommand
>;
const mockedUseUrlCompletion = useComposerUrlCompletion as jest.MockedFunction<
	typeof useComposerUrlCompletion
>;
const mockedUseUrlSchemes = useUrlCompletionSchemes as jest.MockedFunction<
	typeof useUrlCompletionSchemes
>;
const mockedUseSettings = useAppShellSettings as jest.MockedFunction<typeof useAppShellSettings>;
const mockedUseSettingsOptional = useAppShellSettingsOptional as jest.MockedFunction<
	typeof useAppShellSettingsOptional
>;
const mockedUseWorkspace = useAppShellWorkspace as jest.MockedFunction<typeof useAppShellWorkspace>;

// info 测试用 MCP 菜单数据与回调
const MCP_SERVERS: ComposerPlusMcpItem[] = [
	{ id: 'srv-1', name: 'Docs', enabled: true, transport: 'stdio', status: 'connected', toolsCount: 2 },
];
const mockToggleMcp = jest.fn(async () => undefined);
const mockRetryMcp = jest.fn(async () => undefined);
const mockReloadMcp = jest.fn();

// info 构造控制器入参（各 ref 独立）
function buildParams(): UseComposerOverlaysControllerParams {
	return {
		slot: 'bottom',
		plusMenuOpen: true,
		setPlusMenuOpen: () => undefined,
		composerMode: 'agent',
		setComposerSegments: () => undefined,
		setInlineResendSegments: () => undefined,
		composerRichHeroRef: createRef<HTMLDivElement>(),
		composerRichBottomRef: createRef<HTMLDivElement>(),
		composerRichInlineRef: createRef<HTMLDivElement>(),
		plusAnchorHeroRef: createRef<HTMLDivElement>(),
		plusAnchorBottomRef: createRef<HTMLDivElement>(),
		plusAnchorInlineRef: createRef<HTMLDivElement>(),
	};
}

beforeEach(() => {
	mockWebSearchAvailable = true;
	mockToggleMcp.mockClear();
	mockRetryMcp.mockClear();
	mockReloadMcp.mockClear();
	mockedUseMcpMenu.mockReturnValue({
		servers: MCP_SERVERS,
		loading: false,
		error: false,
		reload: mockReloadMcp,
		toggle: mockToggleMcp,
		retry: mockRetryMcp,
	});
	mockedUseAtMention.mockReturnValue({
		atMenuOpen: false,
		atMenuItems: [],
		atMenuFileSearchLoading: false,
		atMenuBreadcrumb: null,
		atCaretRect: null,
		atMenuHighlight: 0,
		openAtSubmenu: jest.fn(),
		setAtMenuHighlight: jest.fn(),
		applyAtSelection: jest.fn(),
		handleAtKeyDown: jest.fn(() => false),
		closeAtMenu: jest.fn(),
		syncAtFromRich: jest.fn(),
		syncKnowledgeBaseChip: jest.fn(),
	} as unknown as ReturnType<typeof useComposerAtMention>);
	mockedUseKnowledgeBases.mockReturnValue({
		bases: [{ id: 12, name: '产品库', description: '说明' }],
		selectedIds: [12],
		selectedNames: ['产品库'],
		toggle: jest.fn(),
		add: jest.fn(),
		remove: jest.fn(),
		refresh: jest.fn(async () => undefined),
		loading: false,
		error: false,
	});
	mockedUseSlashCommand.mockReturnValue({
		slashMenuOpen: false,
		slashQuery: '',
		slashMenuRows: [],
		slashMenuHighlight: 0,
		slashCaretRect: null,
		setSlashMenuHighlight: jest.fn(),
		applySlashSelection: jest.fn(),
		closeSlashMenu: jest.fn(),
		handleSlashKeyDown: jest.fn(() => false),
	} as unknown as ReturnType<typeof useComposerSlashCommand>);
	mockedUseUrlCompletion.mockReturnValue({
		urlMenuOpen: false,
		urlMenuItems: [],
		urlMenuHighlight: 0,
		urlCaretRect: null,
		setUrlMenuHighlight: jest.fn(),
		applyUrlSelection: jest.fn(),
		closeUrlMenu: jest.fn(),
		handleUrlKeyDown: jest.fn(() => false),
		syncUrlFromRich: jest.fn(),
	} as unknown as ReturnType<typeof useComposerUrlCompletion>);
	mockedUseUrlSchemes.mockReturnValue([
		{ data: undefined, loading: false },
		jest.fn(async () => ({ data: { schemes: [] } })),
	] as unknown as ReturnType<typeof useUrlCompletionSchemes>);
	// info 设置 mock 值提升为共享常量：必选与可选两条读取路径返回同一对象
	const mockSettingsValue = {
		mergedAgentCustomization: {
			commands: [],
			skills: [
				{ id: 's1', name: '代码审查', slug: 'code-review', description: '审查改动', enabled: true },
			],
		},
		promptTemplates: [],
		// info 嵌入抽屉沿用全局能力开关；内置浏览器不可用，@Browser 一律按外置语义
		capabilitySettings: { browserEngine: 'builtin', externalBrowserMode: 'auto', relayBrowser: 'auto' },
	} as unknown as ReturnType<typeof useAppShellSettings>;
	mockedUseSettings.mockReturnValue(mockSettingsValue);
	mockedUseSettingsOptional.mockReturnValue(mockSettingsValue);
	mockedUseWorkspace.mockReturnValue({
		workspace: null,
		searchFiles: async () => ({ items: [] }),
	} as unknown as ReturnType<typeof useAppShellWorkspace>);
});

describe('useComposerOverlaysController MCP 接入', () => {
	// info 控制器把 MCP 列表与启停/重试回调写进 + 菜单配置
	it('+ 菜单配置包含 MCP 列表与回调', () => {
		const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
		const { result } = renderHook(() => useComposerOverlaysController(buildParams()), { wrapper });
		const plusMenu = result.current.config.plusMenu;

		expect(mockedUseMcpMenu).toHaveBeenCalledWith(true);
		expect(plusMenu.mcpServers).toBe(MCP_SERVERS);
		expect(plusMenu.mcpLoading).toBe(false);
		expect(plusMenu.mcpError).toBe(false);
		expect(plusMenu.onReloadMcp).toBe(mockReloadMcp);
		expect(plusMenu.onToggleMcpServer).toBe(mockToggleMcp);
		expect(plusMenu.onRetryMcpServer).toBe(mockRetryMcp);
		expect(plusMenu.onOpenMcpSettings).toBeUndefined();
	});

	// info 技能与知识库既有透传行为回归
	it('技能与知识库仍透传到菜单', () => {		const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
		const { result } = renderHook(() => useComposerOverlaysController(buildParams()), { wrapper });
		const plusMenu = result.current.config.plusMenu;

		expect(plusMenu.skills).toEqual([
			{ id: 's1', name: '代码审查', slug: 'code-review', description: '审查改动' },
		]);
		expect(plusMenu.knowledgeBases).toEqual([{ id: 12, name: '产品库', description: '说明' }]);
		expect(plusMenu.selectedKnowledgeBaseIds).toEqual([12]);
	});

	// info 宿主传入受控知识库时优先使用，并停止内部列表刷新
	it('宿主受控知识库优先于内部 hook', () => {
		const controlled = {
			bases: [{ id: 7, name: '宿主库', description: '宿主维护' }],
			selectedIds: [7],
			toggle: jest.fn(),
			add: jest.fn(),
			remove: jest.fn(),
			refresh: jest.fn(async () => undefined),
			loading: false,
			error: false,
		};
		const params = { ...buildParams(), knowledgeBases: controlled };
		const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
		const { result } = renderHook(() => useComposerOverlaysController(params), { wrapper });
		const plusMenu = result.current.config.plusMenu;

		expect(mockedUseKnowledgeBases).toHaveBeenCalledWith(false);
		expect(plusMenu.knowledgeBases).toEqual(controlled.bases);
		expect(plusMenu.selectedKnowledgeBaseIds).toEqual([7]);

		plusMenu.onToggleKnowledgeBase?.(7);
		expect(controlled.toggle).toHaveBeenCalledWith(7);
	});

	// info 嵌入抽屉 @ 菜单：浏览器一律外置语义（不查询内置浏览器），不再携带旧电脑操作开关
	it('@ 菜单沿外置浏览器语义且无旧电脑操作开关', () => {
		const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
		renderHook(() => useComposerOverlaysController(buildParams()), { wrapper });
		const lastCall = mockedUseAtMention.mock.calls[mockedUseAtMention.mock.calls.length - 1];
		const opts = lastCall?.[2];

		expect(opts?.browserExternal).toBe(true);
		expect(opts && 'computerEnabled' in opts).toBe(false);
	});

	// info 未配置可用搜索源时不向菜单下发联网搜索入口
	it('联网搜索不可用时不提供开关', () => {
		mockWebSearchAvailable = false;
		const onToggleWebSearch = jest.fn();
		const params = { ...buildParams(), webSearch: true, onToggleWebSearch };
		const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
		const { result } = renderHook(() => useComposerOverlaysController(params), { wrapper });

		expect(result.current.config.plusMenu.webSearch).toBe(false);
		expect(result.current.config.plusMenu.onToggleWebSearch).toBeUndefined();
	});

	// info 可用时透传宿主开关状态与切换回调
	it('联网搜索可用时透传开关与回调', () => {
		const onToggleWebSearch = jest.fn();
		const params = { ...buildParams(), webSearch: true, onToggleWebSearch };
		const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
		const { result } = renderHook(() => useComposerOverlaysController(params), { wrapper });

		expect(result.current.config.plusMenu.webSearch).toBe(true);
		expect(result.current.config.plusMenu.onToggleWebSearch).toBe(onToggleWebSearch);
	});
});
