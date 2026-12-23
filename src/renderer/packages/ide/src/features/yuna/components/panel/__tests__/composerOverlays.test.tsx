/**
 * 面板内 Composer 浮层契约：
 * + / @ / 斜杠 / URL 四个菜单可打开并选择，且弹层挂载在 .yuna-scope 内；
 * 未提供配置时不渲染任何浮层（IDE 既有 AppShellOverlays 路径不变）。
 */
import { createRef, type RefObject } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider, createTranslate } from '../../../../../../../agent-chat/src/i18n';
import { ComposerOverlays, type ComposerOverlaysConfig } from '../../../../../../../agent-chat/src/components/panel/ComposerOverlays';
import type { CaretRectSnapshot } from '../../../../../../../agent-chat/src/utils/caretRectSnapshot';

// info jsdom 环境未内置 DOMRect：补最小实现供菜单定位使用
if (typeof globalThis.DOMRect === 'undefined') {
	class DomRectPolyfill {
		// info 左边界
		left: number;
		// info 上边界
		top: number;
		// info 右边界
		right: number;
		// info 下边界
		bottom: number;
		// info 宽度
		width: number;
		// info 高度
		height: number;
		// info 构造矩形
		constructor(left = 0, top = 0, width = 0, height = 0) {
			this.left = left;
			this.top = top;
			this.width = width;
			this.height = height;
			this.right = left + width;
			this.bottom = top + height;
		}
	}
	globalThis.DOMRect = DomRectPolyfill as unknown as typeof DOMRect;
}

// info pretext 依赖 ESM 文本测量包，jsdom 下不需要真实排版
jest.mock('../../../../../../../agent-chat/src/utils/pretextLayout', () => ({
	estimateAtMenuContentHeightPx: () => 100,
}));
// info 文件类型图标依赖 react-dom/server（MessagePort 常驻句柄），与浮层契约无关
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));

// info jsdom 未实现 scrollIntoView：菜单高亮滚动跟随补空实现
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
	Element.prototype.scrollIntoView = () => undefined;
}

// info 光标矩形快照：非空即触发菜单定位
const CARET_RECT: CaretRectSnapshot = { left: 10, top: 20, right: 10, bottom: 34, width: 0, height: 14 };

// info 构造一条可执行斜杠命令
function buildSlashRow() {
	return {
		kind: 'command' as const,
		row: {
			id: 'cmd-compact',
			name: 'compact',
			insert: { type: 'text' as const, text: '/compact ' },
			source: 'builtin' as const,
			label: '/compact',
			description: '压缩上下文',
		},
	};
}

// info 构造完整浮层配置；各菜单默认关闭，测试按需打开
function buildConfig(
	anchorRef: RefObject<HTMLDivElement | null>,
	overrides: {
		plusMenu?: Partial<ComposerOverlaysConfig['plusMenu']>;
		atMenu?: Partial<ComposerOverlaysConfig['atMenu']>;
		slashMenu?: Partial<ComposerOverlaysConfig['slashMenu']>;
		urlMenu?: Partial<ComposerOverlaysConfig['urlMenu']>;
	} = {}
): ComposerOverlaysConfig {
	return {
		plusMenu: {
			open: false,
			onClose: () => undefined,
			anchorRef,
			mode: 'agent',
			onSelectMode: () => undefined,
			...overrides.plusMenu,
		},
		atMenu: {
			open: false,
			items: [],
			highlightIndex: 0,
			caretRect: CARET_RECT,
			onHighlight: () => undefined,
			onSelect: () => undefined,
			onClose: () => undefined,
			...overrides.atMenu,
		},
		slashMenu: {
			open: false,
			query: '',
			rows: [],
			highlightIndex: 0,
			caretRect: CARET_RECT,
			onHighlight: () => undefined,
			onSelect: () => undefined,
			onClose: () => undefined,
			...overrides.slashMenu,
		},
		urlMenu: {
			open: false,
			items: [],
			highlightIndex: 0,
			caretRect: CARET_RECT,
			onHighlight: () => undefined,
			onSelect: () => undefined,
			onClose: () => undefined,
			...overrides.urlMenu,
		},
	};
}

// info 渲染到 .yuna-scope 作用域内，模拟嵌入宿主容器；锚点用于 + 菜单定位
function renderScoped(
	overrides: Parameters<typeof buildConfig>[1] = {},
	disabledModes?: ComposerOverlaysConfig['plusMenu']['disabledModes']
) {
	const anchorRef = createRef<HTMLDivElement>();
	return render(
		<div className="yuna-scope" data-testid="scope">
			<div ref={anchorRef} />
			<I18nProvider>
				<ComposerOverlays
					config={buildConfig(anchorRef, overrides)}
					disabledModes={disabledModes}
				/>
			</I18nProvider>
		</div>
	);
}

describe('ComposerOverlays', () => {
	// info + 菜单：打开后可选择技能，选择回调携带 slug/name 并关闭菜单
	it('+ 菜单打开并选择技能', async () => {
		const onInsertSkill = jest.fn();
		const onClose = jest.fn();
		const t = createTranslate('zh-CN');
		const { container } = renderScoped({
			plusMenu: {
				open: true,
				onClose,
				onInsertSkill,
				skills: [{ id: 's1', name: '代码审查', slug: 'code-review', description: '审查改动' }],
			},
		});

		const menu = container.querySelector('.ref-plus-menu');
		expect(menu).not.toBeNull();
		expect(container.querySelector('.yuna-scope')?.contains(menu)).toBe(true);

		// info 悬停技能分组展开子菜单，再点击技能行
		const skillsRow = screen.getByText(t('composer.plusSkills')).closest('button');
		expect(skillsRow).not.toBeNull();
		fireEvent.mouseOver(skillsRow!);
		fireEvent.click(screen.getByText('代码审查'));
		expect(onInsertSkill).toHaveBeenCalledWith('code-review', '代码审查');
		// info 菜单在选择完成后异步关闭
		await waitFor(() => expect(onClose).toHaveBeenCalled());
	});

	// info + 菜单 MCP 分组：展示真实 server 状态，启停与重试回调接通
	it('+ 菜单 MCP 分组可启停并重试', async () => {
		const onToggleMcpServer = jest.fn();
		const onRetryMcpServer = jest.fn();
		const t = createTranslate('zh-CN');
		const { container } = renderScoped({
			plusMenu: {
				open: true,
				mcpServers: [
					{
						id: 'srv-1',
						name: 'Docs',
						enabled: true,
						transport: 'stdio',
						status: 'error',
						error: '连接失败',
						toolsCount: 2,
					},
				],
				onToggleMcpServer,
				onRetryMcpServer,
			},
		});

		expect(container.querySelector('.ref-plus-menu')).not.toBeNull();
		const mcpRow = screen.getByText(t('composer.plusMcp')).closest('button');
		expect(mcpRow).not.toBeNull();
		fireEvent.mouseOver(mcpRow!);

		expect(screen.getByText('Docs')).not.toBeNull();
		fireEvent.click(screen.getByRole('checkbox'));
		await waitFor(() => expect(onToggleMcpServer).toHaveBeenCalledWith('srv-1', false));

		fireEvent.click(screen.getByText(t('extensions.retry')));
		await waitFor(() => expect(onRetryMcpServer).toHaveBeenCalledWith('srv-1'));
	});

	// info + 菜单 MCP 加载中：展示 loading，不误报“未配置”
	it('+ 菜单 MCP 加载中展示 loading', () => {
		const t = createTranslate('zh-CN');
		renderScoped({
			plusMenu: {
				open: true,
				mcpServers: [],
				mcpLoading: true,
			},
		});

		const mcpRow = screen.getByText(t('composer.plusMcp')).closest('button');
		expect(mcpRow).not.toBeNull();
		fireEvent.mouseOver(mcpRow!);

		expect(screen.getByRole('status')).toHaveTextContent(t('composer.plusMcpLoading'));
		expect(screen.queryByText(t('composer.plusMcpEmpty'))).toBeNull();
	});

	// info + 菜单 MCP 失败：展示错误与重试入口
	it('+ 菜单 MCP 加载失败展示错误并可重试', () => {
		const t = createTranslate('zh-CN');
		const onReloadMcp = jest.fn();
		renderScoped({
			plusMenu: {
				open: true,
				mcpServers: [],
				mcpError: true,
				onReloadMcp,
			},
		});

		const mcpRow = screen.getByText(t('composer.plusMcp')).closest('button');
		expect(mcpRow).not.toBeNull();
		fireEvent.mouseOver(mcpRow!);

		expect(screen.getByRole('alert')).toHaveTextContent(t('composer.plusMcpLoadFailed'));
		fireEvent.click(screen.getByText(t('extensions.retry')));
		expect(onReloadMcp).toHaveBeenCalledTimes(1);
	});

	// info + 菜单知识库分组：刷新期间展示加载态，不误报空列表
	it('+ 菜单知识库刷新期间展示加载态', () => {
		const t = createTranslate('zh-CN');
		renderScoped({
			plusMenu: {
				open: true,
				knowledgeBases: [],
				knowledgeBasesLoading: true,
			},
		});

		const knowledgeRow = screen.getByText(t('composer.plusKnowledge')).closest('button');
		expect(knowledgeRow).not.toBeNull();
		fireEvent.mouseOver(knowledgeRow!);

		expect(screen.getByRole('status')).toHaveTextContent(t('composer.plusKnowledgeLoading'));
		expect(screen.queryByText(t('composer.plusKnowledgeEmpty'))).toBeNull();
	});

	// info + 菜单知识库分组：请求失败时展示错误提示，不误报空列表
	it('+ 菜单知识库加载失败时展示错误态', () => {
		const t = createTranslate('zh-CN');
		renderScoped({
			plusMenu: {
				open: true,
				knowledgeBases: [],
				knowledgeBasesError: true,
			},
		});

		const knowledgeRow = screen.getByText(t('composer.plusKnowledge')).closest('button');
		expect(knowledgeRow).not.toBeNull();
		fireEvent.mouseOver(knowledgeRow!);

		expect(screen.getByRole('alert')).toHaveTextContent(t('composer.plusKnowledgeLoadFailed'));
		expect(screen.queryByText(t('composer.plusKnowledgeEmpty'))).toBeNull();
	});

	// info @ 菜单：打开后展示候选并回调选中项
	it('@ 菜单打开并选择候选', () => {
		const onSelect = jest.fn();
		const { container } = renderScoped({
			atMenu: {
				open: true,
				items: [{ id: 'ws:docs/spec.md', label: 'spec.md', subtitle: 'docs/spec.md', insertText: '@docs/spec.md', icon: 'file' }],
				onSelect,
			},
		});

		const menu = container.querySelector('.ref-at-menu');
		expect(menu).not.toBeNull();
		expect(container.querySelector('.yuna-scope')?.contains(menu)).toBe(true);

		fireEvent.click(screen.getByText('spec.md'));
		expect(onSelect).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'ws:docs/spec.md', insertText: '@docs/spec.md' })
		);
	});

	// info 斜杠菜单：打开后展示命令并回调选中项
	it('斜杠菜单打开并选择命令', () => {
		const onSelect = jest.fn();
		const row = buildSlashRow();
		const { container } = renderScoped({ slashMenu: { open: true, query: '', rows: [row], onSelect } });

		const menu = container.querySelector('.ref-slash-menu');
		expect(menu).not.toBeNull();
		expect(container.querySelector('.yuna-scope')?.contains(menu)).toBe(true);

		// info 行标签由「/」与命令名分段渲染，按可执行行点击
		fireEvent.click(screen.getByRole('option'));
		expect(onSelect).toHaveBeenCalledWith(row);
	});

	// info URL 菜单：打开后展示补全项并回调选中项
	it('URL 菜单打开并选择候选', () => {
		const onSelect = jest.fn();
		const { container } = renderScoped({
			urlMenu: {
				open: true,
				items: [{ value: 'kb://12', label: '知识库 12', description: '文档库' }],
				onSelect,
			},
		});

		const menu = container.querySelector('.ref-url-menu');
		expect(menu).not.toBeNull();
		expect(container.querySelector('.yuna-scope')?.contains(menu)).toBe(true);

		fireEvent.click(screen.getByText('kb://12'));
		expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ value: 'kb://12' }));
	});

	// info 禁用模式：plan/team 行不可点击并给出说明 title，其余模式可用
	it('disabledModes 禁用模式行并给出说明 title', () => {
		const onSelectMode = jest.fn();
		const t = createTranslate('zh-CN');
		renderScoped({ plusMenu: { open: true, onSelectMode } }, ['plan', 'team']);

		const planRow = screen.getByText(t('composer.mode.plan')).closest('button');
		const teamRow = screen.getByText(t('composer.mode.team')).closest('button');
		const agentRow = screen.getByText(t('composer.mode.agent')).closest('button');

		expect(planRow).toBeDisabled();
		expect(teamRow).toBeDisabled();
		expect(planRow).toHaveAttribute('title', t('composer.modeUnavailableEmbedded'));
		expect(teamRow).toHaveAttribute('title', t('composer.modeUnavailableEmbedded'));
		expect(agentRow).not.toBeDisabled();

		fireEvent.click(planRow!);
		expect(onSelectMode).not.toHaveBeenCalled();
	});

	// info 未提供联网搜索开关时不渲染入口（未配置/未开启场景）
	it('未提供联网搜索开关时不渲染入口', () => {
		const t = createTranslate('zh-CN');
		renderScoped({ plusMenu: { open: true } });

		expect(screen.queryByText(t('composer.plusWebSearch'))).toBeNull();
		expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
	});

	// info 提供联网搜索开关时渲染入口并可切换
	it('提供联网搜索开关时渲染入口并可切换', () => {
		const t = createTranslate('zh-CN');
		const onToggleWebSearch = jest.fn();
		renderScoped({ plusMenu: { open: true, webSearch: false, onToggleWebSearch } });

		const row = screen.getByRole('menuitemcheckbox');
		expect(screen.getByText(t('composer.plusWebSearch'))).not.toBeNull();
		expect(row).toHaveAttribute('aria-checked', 'false');
		fireEvent.click(row);
		expect(onToggleWebSearch).toHaveBeenCalledWith(true);
	});

	// info 四个菜单均关闭时不渲染任何浮层（IDE 默认路径）
	it('全部关闭时不渲染浮层', () => {
		const { container } = renderScoped();
		expect(container.querySelector('.ref-plus-menu')).toBeNull();
		expect(container.querySelector('.ref-at-menu')).toBeNull();
		expect(container.querySelector('.ref-slash-menu')).toBeNull();
		expect(container.querySelector('.ref-url-menu')).toBeNull();
	});
});
