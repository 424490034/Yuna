import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { computeClampedPopoverLayout, POPOVER_VIEW_MARGIN, type ClampedPopoverLayout } from '../../utils/anchorPopoverLayout';
import { useI18n } from '../../i18n';
import type { McpServerStatus } from '../../types/mcpTypes';
import type { CodeCliMenuItem } from '../../hooks/useAcpCliMenu';

export type ComposerMode = 'agent' | 'plan' | 'team' | 'debug' | 'ask';

export type ComposerPlusSkillItem = {
	id: string;
	name: string;
	slug: string;
	description: string;
};

export type ComposerPlusMcpItem = {
	id: string;
	name: string;
	enabled: boolean;
	transport: string;
	status: McpServerStatus['status'];
	error?: string;
	toolsCount: number;
};

/** 知识库菜单项（id 为知识库主键，供 kb__search 直接寻址） */
export type ComposerPlusKnowledgeBaseItem = {
	id: number;
	name: string;
	description?: string;
};

const MODE_IDS: ComposerMode[] = ['agent', 'plan', 'team', 'debug', 'ask'];
const PLUS_SUBMENU_WIDTH = 320;
const PLUS_SUBMENU_GAP = 10;
const PLUS_SUBMENU_EST_HEIGHT = 280;

type PlusSubLayout = {
	left: number;
	top?: number;
	bottom?: number;
	maxHeight: number;
};

/** 首帧估算高度（hint + 模式行 + 分隔 + 子项） */
const plusMenuEstHeight = () => MODE_IDS.length * 48 + 180;

/** 主栏无纵向滚动时 scrollHeight 常等于 clientHeight，不能反映真实内容高度 */
function measurePlusMainContentHeight(mainRoot: HTMLElement): number {
	if (mainRoot.scrollHeight > mainRoot.clientHeight + 2) {
		return mainRoot.scrollHeight;
	}
	const cs = getComputedStyle(mainRoot);
	const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
	let body = 0;
	for (const c of Array.from(mainRoot.children)) {
		if (!(c instanceof HTMLElement)) {
			continue;
		}
		const ccs = getComputedStyle(c);
		body +=
			c.offsetHeight + parseFloat(ccs.marginTop) + parseFloat(ccs.marginBottom);
	}
	return Math.ceil(padY + body);
}

/** 子栏为 flex+内层 list 滚动时，根节点 scrollHeight 不可靠，用结构累加更接近真实内容高度 */
function measurePlusSubmenuContentHeight(subRoot: HTMLElement): number {
	const cs = getComputedStyle(subRoot);
	const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
	const gap = parseFloat(cs.rowGap) || parseFloat(cs.columnGap) || parseFloat(cs.gap) || 10;
	const head = subRoot.querySelector('.ref-plus-submenu-head');
	const list = subRoot.querySelector('.ref-plus-submenu-list');
	const foot = subRoot.querySelector('.ref-plus-submenu-footer');
	let body = 0;
	if (head instanceof HTMLElement) {
		body += head.offsetHeight;
	}
	if (list instanceof HTMLElement) {
		body += list.scrollHeight;
	}
	if (foot instanceof HTMLElement) {
		body += foot.offsetHeight;
	}
	const blocks = [head, list, foot].filter((n) => n instanceof HTMLElement).length;
	const gaps = blocks >= 2 ? gap * (blocks - 1) : 0;
	return Math.ceil(padY + body + gaps);
}

function IconAgent({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<rect x="5" y="8" width="14" height="10" rx="2" />
			<path d="M9 8V6a3 3 0 0 1 6 0v2" strokeLinecap="round" />
			<circle cx="9.5" cy="13" r="1" fill="currentColor" stroke="none" />
			<circle cx="14.5" cy="13" r="1" fill="currentColor" stroke="none" />
		</svg>
	);
}

function IconPlan({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M8 6h13M8 12h13M8 18h13" strokeLinecap="round" />
			<circle cx="5" cy="6" r="1.5" fill="currentColor" stroke="none" />
			<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
			<circle cx="5" cy="18" r="1.5" fill="currentColor" stroke="none" />
		</svg>
	);
}

function IconDebug({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M12 4v2M8 6l-1 2M16 6l1 2M6 10h12M8 14l-1 4M16 14l1 4M9 20h6" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconTeam({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="7" cy="9" r="2" />
			<circle cx="12" cy="7" r="2" />
			<circle cx="17" cy="9" r="2" />
			<path d="M4 18a3 3 0 0 1 6 0M9 18a3 3 0 0 1 6 0M14 18a3 3 0 0 1 6 0" strokeLinecap="round" />
		</svg>
	);
}

function IconAsk({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" strokeLinejoin="round" />
		</svg>
	);
}

function IconGlobe({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="12" r="10" />
			<path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
		</svg>
	);
}

function IconImage({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<rect x="3" y="5" width="18" height="14" rx="2" />
			<circle cx="8.5" cy="10" r="1.5" fill="currentColor" stroke="none" />
			<path d="M21 17l-5-5-4 4-2-2-4 4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconWarn({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M12 3L2.5 20h19L12 3z" strokeLinejoin="round" />
			<path d="M12 10v4" strokeLinecap="round" />
			<circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
		</svg>
	);
}

function IconBook({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
			<path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
		</svg>
	);
}

function IconPersona({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="8" r="3.4" />
			<path d="M5 20c0-3.4 3.1-6 7-6s7 2.6 7 6" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconChip({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<rect x="4" y="4" width="16" height="16" rx="2" />
			<path d="M9 9h6M9 13h4" strokeLinecap="round" />
		</svg>
	);
}

function IconChevRight({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconCheck({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
			<path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function modeIcon(id: ComposerMode) {
	switch (id) {
		case 'agent':
			return <IconAgent />;
		case 'plan':
			return <IconPlan />;
		case 'team':
			return <IconTeam />;
		case 'debug':
			return <IconDebug />;
		case 'ask':
			return <IconAsk />;
		default:
			return <IconAgent />;
	}
}

function displayMcpStatus(item: ComposerPlusMcpItem): McpServerStatus['status'] {
	if (!item.enabled) {
		return 'disabled';
	}
	return item.status === 'disconnected' ? 'stopped' : item.status;
}

function mcpStatusTone(status: McpServerStatus['status']): 'ok' | 'warn' | 'err' | 'muted' {
	switch (status) {
		case 'connected':
			return 'ok';
		case 'connecting':
			return 'warn';
		case 'error':
			return 'err';
		default:
			return 'muted';
	}
}

function mcpStatusLabel(status: McpServerStatus['status'], translate: (key: string) => string) {
	switch (status) {
		case 'connected':
			return translate('mcp.status.connected');
		case 'connecting':
			return translate('mcp.status.connecting');
		case 'error':
			return translate('mcp.status.error');
		case 'disabled':
			return translate('mcp.status.disabled');
		case 'stopped':
			return translate('mcp.status.stopped');
		case 'disconnected':
			return translate('mcp.status.disconnected');
		default:
			return translate('mcp.status.notStarted');
	}
}

type Props = {
	open: boolean;
	onClose: () => void;
	anchorRef: React.RefObject<HTMLElement | null>;
	mode: ComposerMode;
	onSelectMode: (m: ComposerMode) => void;
	// info 禁用模式（嵌入宿主缺少对应 UI 时置灰并给出说明）
	disabledModes?: ComposerMode[];
	onPickImages?: () => Promise<void> | void;
	// info 本轮联网搜索开关（宿主传入时展示切换行）
	webSearch?: boolean;
	onToggleWebSearch?: (next: boolean) => void;
	skills?: ComposerPlusSkillItem[];
	onInsertSkill?: (slug: string, name: string) => Promise<void> | void;
	onOpenSkillSettings?: () => void;
	mcpServers?: ComposerPlusMcpItem[];
	// info MCP 列表/状态加载中（为空时展示 loading，不误报“未配置”）
	mcpLoading?: boolean;
	// info MCP 列表/状态加载失败（展示错误态与重试入口）
	mcpError?: boolean;
	// info 重新拉取 MCP 列表/状态
	onReloadMcp?: () => void;
	onToggleMcpServer?: (id: string, nextEnabled: boolean) => Promise<void> | void;
	// info 重试单个 MCP server 连接（复用宿主 /mcp/retry 端点）
	onRetryMcpServer?: (id: string) => Promise<void> | void;
	onOpenMcpSettings?: () => void;
	knowledgeBases?: ComposerPlusKnowledgeBaseItem[];
	// info 知识库列表请求进行中（展示加载态，避免误报空列表）
	knowledgeBasesLoading?: boolean;
	// info 知识库列表请求失败（展示错误态，避免误报空列表）
	knowledgeBasesError?: boolean;
	selectedKnowledgeBaseIds?: number[];
	onToggleKnowledgeBase?: (id: number) => void;
	// info 编码 CLI ACP 菜单项（三级条件链合成，undefined 时不渲染入口）
	codeCliItems?: CodeCliMenuItem[];
	// info 选中某 CLI 启动 ACP 会话
	onSelectCodeCli?: (cliId: string) => void;
	// info 打开编码 CLI 设置
	onOpenCodeCliSettings?: () => void;
	// info 当前线程 ACP 绑定的 CLI id（非空 = 智能体+ 行高亮为当前模式，模式行取消高亮）
	acpActiveCliId?: string | null;
	// info 当前生效人设名称（+ 菜单悬浮展示）
	activePersonaName?: string;
	// info 打开人设设置页（传入时渲染人设入口）
	onOpenPersonaSettings?: () => void;
	// info 弹层挂载容器；嵌入面板传 .yuna-scope，未传时保持挂载 body
	container?: HTMLElement | null;
};

export function ComposerPlusMenu({
	open,
	onClose,
	anchorRef,
	mode,
	onSelectMode,
	disabledModes = [],
	onPickImages,
	webSearch = false,
	onToggleWebSearch,
	skills = [],
	onInsertSkill,
	onOpenSkillSettings,
	mcpServers = [],
	mcpLoading = false,
	mcpError = false,
	onReloadMcp,
	onToggleMcpServer,
	onRetryMcpServer,
	onOpenMcpSettings,
	knowledgeBases = [],
	knowledgeBasesLoading = false,
	knowledgeBasesError = false,
	selectedKnowledgeBaseIds = [],
	onToggleKnowledgeBase,
	codeCliItems,
	onSelectCodeCli,
	onOpenCodeCliSettings,
	acpActiveCliId,
	activePersonaName,
	onOpenPersonaSettings,
	container,
}: Props) {
	const { t } = useI18n();
	const modes = useMemo(
		() => MODE_IDS.map((id) => ({ id, label: t(`composer.mode.${id}`) })),
		[t]
	);
	// info 禁用模式集合：渲染置灰行并给出不可用说明
	const disabledModeSet = useMemo(() => new Set(disabledModes), [disabledModes]);
	const plusMainRef = useRef<HTMLDivElement>(null);
	const plusSubRef = useRef<HTMLDivElement>(null);
	const [submenu, setSubmenu] = useState<'skills' | 'mcp' | 'knowledge' | 'codecli' | null>(null);
	const [pickingImages, setPickingImages] = useState(false);
	const [busyMcpIds, setBusyMcpIds] = useState<string[]>([]);
	const [rendered, setRendered] = useState(open);
	const [mainLayout, setMainLayout] = useState<ClampedPopoverLayout>({
		placement: 'below',
		left: 0,
		width: 280,
		top: 120,
		maxHeightPx: 380,
		minHeightPx: 160,
	});
	const [subLayout, setSubLayout] = useState<PlusSubLayout | null>(null);

	const runLayout = useCallback(() => {
		const el = anchorRef.current;
		if (!el) {
			return;
		}
		const r = el.getBoundingClientRect();
		/* 与 getBoundingClientRect 同一套布局视口坐标；避免 visualViewport 与 document.body.style.zoom 组合时和 r 不一致 */
		const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
		const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
		const w = Math.min(300, Math.max(260, vw - 2 * POPOVER_VIEW_MARGIN));
		const est = plusMenuEstHeight();
		const mainEl = plusMainRef.current;
		let mainNatural = est;
		if (mainEl && mainEl.scrollHeight > 48) {
			mainNatural = measurePlusMainContentHeight(mainEl);
		}
		if (mainNatural < 80) {
			mainNatural = est;
		}
		const mainL = computeClampedPopoverLayout(r, {
			viewportWidth: vw,
			viewportHeight: vh,
			menuWidth: w,
			contentHeight: mainNatural,
			preferAboveNearViewportBottom: true,
		});
		setMainLayout(mainL);

		// info 子菜单布局测量仅在已展开某个子菜单时进行
		if (submenu === null) {
			setSubLayout(null);
			return;
		}
		const subEl = plusSubRef.current;
		const subNatural = subEl ? measurePlusSubmenuContentHeight(subEl) : PLUS_SUBMENU_EST_HEIGHT;
		const mainRight = mainL.left + mainL.width;
		const canRight =
			mainRight + PLUS_SUBMENU_GAP + PLUS_SUBMENU_WIDTH <= vw - POPOVER_VIEW_MARGIN;
		const canLeft = mainL.left - PLUS_SUBMENU_GAP - PLUS_SUBMENU_WIDTH >= POPOVER_VIEW_MARGIN;
		const side: 'left' | 'right' = canRight || !canLeft ? 'right' : 'left';
		const subLeft =
			side === 'right'
				? mainRight + PLUS_SUBMENU_GAP
				: Math.max(POPOVER_VIEW_MARGIN, mainL.left - PLUS_SUBMENU_WIDTH - PLUS_SUBMENU_GAP);
		const hardCap = Math.max(120, Math.floor(vh * 0.88));
		if (mainL.placement === 'below') {
			const top = mainL.top ?? 0;
			const avail = Math.max(0, vh - POPOVER_VIEW_MARGIN - top);
			const maxH = Math.max(120, Math.min(subNatural, avail, hardCap));
			setSubLayout({ left: subLeft, top, maxHeight: maxH });
		} else {
			const bottom = mainL.bottom ?? 0;
			const avail = Math.max(0, vh - POPOVER_VIEW_MARGIN - bottom);
			const maxH = Math.max(120, Math.min(subNatural, avail, hardCap));
			setSubLayout({ left: subLeft, bottom, maxHeight: maxH });
		}
	}, [anchorRef, submenu]);

	useLayoutEffect(() => {
		if (!open) {
			return;
		}
		runLayout();
		const id0 = requestAnimationFrame(() => {
			runLayout();
			requestAnimationFrame(() => runLayout());
		});
		const ro =
			typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => runLayout()) : null;
		if (ro) {
			if (plusMainRef.current) {
				ro.observe(plusMainRef.current);
			}
			if (plusSubRef.current) {
				ro.observe(plusSubRef.current);
			}
		}
		const onWin = () => runLayout();
		window.addEventListener('resize', onWin);
		window.addEventListener('scroll', onWin, true);
		const vv = window.visualViewport;
		vv?.addEventListener('resize', onWin);
		vv?.addEventListener('scroll', onWin);
		return () => {
			cancelAnimationFrame(id0);
			ro?.disconnect();
			window.removeEventListener('resize', onWin);
			window.removeEventListener('scroll', onWin, true);
			vv?.removeEventListener('resize', onWin);
			vv?.removeEventListener('scroll', onWin);
		};
	}, [open, runLayout, submenu]);

	useEffect(() => {
		if (!open) {
			return;
		}
		const onDoc = (e: MouseEvent) => {
			const target = e.target as Node;
			if (
				plusMainRef.current?.contains(target) ||
				plusSubRef.current?.contains(target) ||
				anchorRef.current?.contains(target)
			) {
				return;
			}
			onClose();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				onClose();
			}
		};
		document.addEventListener('mousedown', onDoc);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('mousedown', onDoc);
			document.removeEventListener('keydown', onKey);
		};
	}, [open, onClose, anchorRef]);

	useEffect(() => {
		if (open) {
			setRendered(true);
			return;
		}
		if (!rendered) {
			return;
		}
		const id = window.setTimeout(() => setRendered(false), 120);
		return () => window.clearTimeout(id);
	}, [open, rendered]);

	useEffect(() => {
		if (open || rendered) {
			return;
		}
		setSubmenu(null);
		setPickingImages(false);
		setBusyMcpIds([]);
	}, [open, rendered]);

	const handlePickImages = useCallback(async () => {
		if (!onPickImages || pickingImages) {
			return;
		}
		setPickingImages(true);
		try {
			await Promise.resolve(onPickImages());
			onClose();
		} finally {
			setPickingImages(false);
		}
	}, [onClose, onPickImages, pickingImages]);

	const handleInsertSkill = useCallback(
		async (slug: string, name: string) => {
			if (!onInsertSkill) {
				return;
			}
			await Promise.resolve(onInsertSkill(slug, name));
			onClose();
		},
		[onClose, onInsertSkill]
	);

	const handleToggleMcp = useCallback(
		async (id: string, nextEnabled: boolean) => {
			if (!onToggleMcpServer || busyMcpIds.includes(id)) {
				return;
			}
			setBusyMcpIds((prev) => [...prev, id]);
			try {
				await Promise.resolve(onToggleMcpServer(id, nextEnabled));
			} finally {
				setBusyMcpIds((prev) => prev.filter((entry) => entry !== id));
			}
		},
		[busyMcpIds, onToggleMcpServer]
	);

	// info 重试单个错误 MCP server 连接（复用 /mcp/retry；请求期间置忙防重复点击）
	const handleRetryMcp = useCallback(
		async (id: string) => {
			if (!onRetryMcpServer || busyMcpIds.includes(id)) {
				return;
			}
			setBusyMcpIds((prev) => [...prev, id]);
			try {
				await Promise.resolve(onRetryMcpServer(id));
			} finally {
				setBusyMcpIds((prev) => prev.filter((entry) => entry !== id));
			}
		},
		[busyMcpIds, onRetryMcpServer]
	);

	if (!rendered) {
		return null;
	}

	// info 不用 `submenuOpen` 布尔别名做条件：TS 会把别名的析取条件收窄成首个成立分支，
	// info 导致子菜单体内`submenu === 'knowledge'` 被判为恒假；此处保留原判断语义
	const submenuOpen = submenu !== null;

	return createPortal(
		<>
			<div
				ref={plusMainRef}
				className={`ref-plus-menu ${mainLayout.placement === 'above' ? 'ref-plus-menu--above' : ''} ${!open ? 'is-closing' : ''}`}
				style={{
					position: 'fixed',
					left: mainLayout.left,
					width: mainLayout.width,
					maxHeight: mainLayout.maxHeightPx,
					overflowY: 'auto',
					...(mainLayout.placement === 'below'
						? { top: mainLayout.top ?? 0 }
						: { bottom: mainLayout.bottom ?? 0 }),
				}}
				role="menu"
				aria-label={t('composer.plusMenuAria')}
			>
				<div
					className="ref-plus-menu-modes"
					role="group"
					aria-label={t('composer.plusMenuModes')}
					onMouseEnter={() => setSubmenu(null)}
				>
					{modes.map((m) => {
						// info 当前模式是否被宿主禁用（缺少计划审批/团队会话等 UI）
						const modeDisabled = disabledModeSet.has(m.id);
						// info 禁用原因文案（缺省无提示）
						const modeDisabledTitle = modeDisabled ? t('composer.modeUnavailableEmbedded') : undefined;
						return (
						<Fragment key={m.id}>
							{/* info ACP 入口（传入菜单项即渲染，任意模式可选）：位于模式切换区；绑定态高亮为当前模式 */}
							{m.id === 'plan' && codeCliItems ? (
								<button
									type="button"
									className={`ref-plus-menu-row ref-plus-menu-row--sub ${submenu === 'codecli' || acpActiveCliId ? 'is-active' : ''}`}
									role="menuitemradio"
									aria-checked={Boolean(acpActiveCliId)}
									aria-haspopup="menu"
									aria-expanded={submenu === 'codecli'}
									onMouseEnter={() => setSubmenu('codecli')}
									onFocus={() => setSubmenu('codecli')}
								>
									<span className="ref-plus-menu-ico">
										<IconChip />
									</span>
									{/* info 菜单名「智能体+」：+ 为右上角上标（数学平方同位） */}
									<span className="ref-plus-menu-label">
										{t('composer.plusCodeCliLabel')}
										<sup className="ref-plus-menu-sup">+</sup>
									</span>
									<IconChevRight className="ref-plus-menu-chev" />
								</button>
							) : null}
							<button
								type="button"
								role="menuitemradio"
								// info ACP 绑定态由「智能体+」行承载选中态，内置模式行取消高亮（防双选中）
								aria-checked={mode === m.id && !acpActiveCliId}
								className={`ref-plus-menu-row ref-plus-menu-row--mode ref-plus-menu-row--${m.id} ${mode === m.id && !acpActiveCliId ? 'is-active' : ''}`}
								disabled={modeDisabled}
								title={modeDisabledTitle}
								onMouseEnter={() => setSubmenu(null)}
								onClick={() => {
									// info 禁用模式不切换，保留当前模式
									if (modeDisabled) {
										return;
									}
									onSelectMode(m.id);
									onClose();
								}}
							>
								<span className="ref-plus-menu-ico">{modeIcon(m.id)}</span>
								<span className="ref-plus-menu-label">{m.label}</span>
								<span className="ref-plus-menu-check" aria-hidden>
									{mode === m.id && !acpActiveCliId ? <IconCheck /> : null}
								</span>
							</button>
						</Fragment>
						);
					})}
				</div>
				<div className="ref-plus-menu-sep" role="separator" />
				<button
					type="button"
					className="ref-plus-menu-row ref-plus-menu-row--sub"
					role="menuitem"
					onMouseEnter={() => setSubmenu(null)}
					onFocus={() => setSubmenu(null)}
					onClick={() => void handlePickImages()}
					disabled={pickingImages}
				>
					<span className="ref-plus-menu-ico">
						<IconImage />
					</span>
					<span className="ref-plus-menu-label">{t('composer.plusImage')}</span>
				</button>
				{onToggleWebSearch ? (
					<button
						type="button"
						className={`ref-plus-menu-row ref-plus-menu-row--sub ref-plus-menu-row--web-search ${webSearch ? 'is-active' : ''}`}
						role="menuitemcheckbox"
						aria-checked={webSearch}
						onMouseEnter={() => setSubmenu(null)}
						onFocus={() => setSubmenu(null)}
						onClick={() => onToggleWebSearch(!webSearch)}
					>
						<span className="ref-plus-menu-ico">
							<IconGlobe />
						</span>
						<span className="ref-plus-menu-label">{t('composer.plusWebSearch')}</span>
						<span className="ref-plus-menu-check" aria-hidden>
							{webSearch ? <IconCheck /> : null}
						</span>
					</button>
				) : null}
				<button
					type="button"
					className={`ref-plus-menu-row ref-plus-menu-row--sub ${submenu === 'skills' ? 'is-active' : ''}`}
					role="menuitem"
					aria-haspopup="menu"
					aria-expanded={submenu === 'skills'}
					onMouseEnter={() => setSubmenu('skills')}
					onFocus={() => setSubmenu('skills')}
				>
					<span className="ref-plus-menu-ico">
						<IconBook />
					</span>
					<span className="ref-plus-menu-label">{t('composer.plusSkills')}</span>
					<IconChevRight className="ref-plus-menu-chev" />
				</button>
				<button
					type="button"
					className={`ref-plus-menu-row ref-plus-menu-row--sub ${submenu === 'mcp' ? 'is-active' : ''}`}
					role="menuitem"
					aria-haspopup="menu"
					aria-expanded={submenu === 'mcp'}
					onMouseEnter={() => setSubmenu('mcp')}
					onFocus={() => setSubmenu('mcp')}
				>
					<span className="ref-plus-menu-ico">
						<IconChip />
					</span>
					<span className="ref-plus-menu-label">{t('composer.plusMcp')}</span>
					<IconChevRight className="ref-plus-menu-chev" />
				</button>
				<button
					type="button"
					className={`ref-plus-menu-row ref-plus-menu-row--sub ${submenu === 'knowledge' ? 'is-active' : ''}`}
					role="menuitem"
					aria-haspopup="menu"
					aria-expanded={submenu === 'knowledge'}
					onMouseEnter={() => setSubmenu('knowledge')}
					onFocus={() => setSubmenu('knowledge')}
				>
					<span className="ref-plus-menu-ico">
						<IconBook />
					</span>
					<span className="ref-plus-menu-label">{t('composer.plusKnowledge')}</span>
					{selectedKnowledgeBaseIds.length > 0 ? (
						<span className="ref-plus-menu-badge">{selectedKnowledgeBaseIds.length}</span>
					) : null}
					<IconChevRight className="ref-plus-menu-chev" />
				</button>
				{onOpenPersonaSettings ? (
					<button
						type="button"
						className="ref-plus-menu-row ref-plus-menu-row--sub"
						role="menuitem"
						title={
							activePersonaName
								? t('composer.plusPersonaCurrent', { name: activePersonaName })
								: t('composer.plusPersona')
						}
						onMouseEnter={() => setSubmenu(null)}
						onFocus={() => setSubmenu(null)}
						onClick={() => {
							onOpenPersonaSettings();
							onClose();
						}}
					>
						<span className="ref-plus-menu-ico">
							<IconPersona />
						</span>
						<span className="ref-plus-menu-label">{t('composer.plusPersona')}</span>
					</button>
				) : null}
			</div>

			{submenuOpen && subLayout ? (
				<div
					ref={plusSubRef}
					className={`ref-plus-submenu ${mainLayout.placement === 'above' ? 'ref-plus-submenu--above' : ''} ${!open ? 'is-closing' : ''}`}
					style={{
						position: 'fixed',
						left: subLayout.left,
						width: PLUS_SUBMENU_WIDTH,
						maxHeight: subLayout.maxHeight,
						...(subLayout.top !== undefined
							? { top: subLayout.top }
							: { bottom: subLayout.bottom ?? 0 }),
					}}
					role="menu"
					aria-label={
						submenu === 'skills'
							? t('composer.plusSkills')
							: submenu === 'knowledge'
								? t('composer.plusKnowledge')
								: submenu === 'codecli'
									? t('composer.plusCodeCli')
									: t('composer.plusMcp')
					}
				>
					{/* info ACP 子菜单：已安装 CLI 菜单项（禁用项悬浮 title 展示原因，点击选中启动） */}
					{submenu === 'codecli' ? (
						<>
							<div className="ref-plus-submenu-head">
								<div className="ref-plus-submenu-title">{t('composer.plusCodeCli')}</div>
								<div className="ref-plus-submenu-note">{t('composer.plusCodeCliHint')}</div>
							</div>
							<div className="ref-plus-submenu-list">
								{codeCliItems && codeCliItems.length > 0 ? (
									codeCliItems.map((item) => (
										<button
											key={item.cliId}
											type="button"
											className="ref-plus-submenu-item"
											disabled={!item.enabled}
											title={
												item.enabled
													? undefined
													: item.disabledReason === 'provider_inactive'
														? t('composer.plusCodeCliDisabledProvider')
														: t('composer.plusCodeCliDisabledAcpOff')
											}
											onClick={() => {
												onSelectCodeCli?.(item.cliId);
												onClose();
											}}
										>
											<div className="ref-plus-submenu-item-top">
												<span className="ref-plus-submenu-item-title">{item.name}</span>
												{!item.enabled ? (
													<span
														className="ref-plus-submenu-item-warn"
														aria-label={
															item.disabledReason === 'provider_inactive'
																? t('composer.plusCodeCliDisabledProvider')
																: t('composer.plusCodeCliDisabledAcpOff')
														}
													>
														<IconWarn />
													</span>
												) : null}
											</div>
										</button>
									))
								) : (
									<div className="ref-plus-submenu-empty">{t('composer.plusCodeCliEmpty')}</div>
								)}
							</div>
							<button
								type="button"
								className="ref-plus-submenu-footer"
								onClick={() => {
									onOpenCodeCliSettings?.();
									onClose();
								}}
							>
								{t('composer.plusOpenCodeCliSettings')}
							</button>
						</>
					) : submenu === 'knowledge' ? (
						<>
							<div className="ref-plus-submenu-head">
								<div className="ref-plus-submenu-title">{t('composer.plusKnowledge')}</div>
								<div className="ref-plus-submenu-note">{t('composer.plusKnowledgeHint')}</div>
							</div>
							<div className="ref-plus-submenu-list">
								{knowledgeBasesLoading ? (
									<div className="ref-plus-submenu-empty" role="status">
										{t('composer.plusKnowledgeLoading')}
									</div>
								) : knowledgeBasesError ? (
									<div className="ref-plus-submenu-empty" role="alert">
										{t('composer.plusKnowledgeLoadFailed')}
									</div>
								) : knowledgeBases.length > 0 ? (
									knowledgeBases.map((base) => {
										const checked = selectedKnowledgeBaseIds.includes(base.id);
										return (
											<div key={base.id} className="ref-plus-mcp-item">
												<div className="ref-plus-mcp-item-copy">
													<div className="ref-plus-mcp-item-top">
														<span className="ref-plus-submenu-item-title">{base.name}</span>
														<span className="ref-plus-submenu-item-chip">#{base.id}</span>
													</div>
													{base.description ? (
														<div className="ref-plus-submenu-item-desc">{base.description}</div>
													) : null}
												</div>
												<label className="ref-plus-switch">
													<input
														type="checkbox"
														checked={checked}
														onChange={() => onToggleKnowledgeBase?.(base.id)}
													/>
													<span className="ref-plus-switch-track">
														<span className="ref-plus-switch-thumb" />
													</span>
												</label>
											</div>
										);
									})
								) : (
									<div className="ref-plus-submenu-empty">{t('composer.plusKnowledgeEmpty')}</div>
								)}
							</div>
						</>
					) : submenu === 'skills' ? (
						<>
							<div className="ref-plus-submenu-head">
								<div className="ref-plus-submenu-title">{t('composer.plusSkills')}</div>
								<div className="ref-plus-submenu-note">{t('composer.plusSkillsHint')}</div>
							</div>
							<div className="ref-plus-submenu-list">
								{skills.length > 0 ? (
									skills.map((skill) => (
										<button
											key={skill.id}
											type="button"
											className="ref-plus-submenu-item"
											onClick={() => void handleInsertSkill(skill.slug, skill.name)}
											title={`./${skill.slug}`}
										>
											<div className="ref-plus-submenu-item-top">
												<span className="ref-plus-submenu-item-title">{skill.name}</span>
												<span className="ref-plus-submenu-item-chip">./{skill.slug}</span>
											</div>
											<div className="ref-plus-submenu-item-desc">
												{skill.description || t('composer.plusUseSkill')}
											</div>
										</button>
									))
								) : (
									<div className="ref-plus-submenu-empty">{t('composer.plusSkillsEmpty')}</div>
								)}
							</div>
							<button
								type="button"
								className="ref-plus-submenu-footer"
								onClick={() => {
									onOpenSkillSettings?.();
									onClose();
								}}
							>
								{t('composer.plusOpenSkillSettings')}
							</button>
						</>
					) : (
						<>
							<div className="ref-plus-submenu-head">
								<div className="ref-plus-submenu-title">{t('composer.plusMcp')}</div>
								<div className="ref-plus-submenu-note">{t('composer.plusMcpHint')}</div>
							</div>
							<div className="ref-plus-submenu-list">
								{mcpLoading && mcpServers.length === 0 ? (
									<div className="ref-plus-submenu-empty" role="status">
										<span className="ref-inline-spinner" aria-hidden />
										<span>{t('composer.plusMcpLoading')}</span>
									</div>
								) : mcpError && mcpServers.length === 0 ? (
									<div className="ref-plus-submenu-empty ref-plus-submenu-error" role="alert">
										<span>{t('composer.plusMcpLoadFailed')}</span>
										{onReloadMcp ? (
											<button
												type="button"
												className="ref-link-ghost"
												onClick={() => onReloadMcp()}
											>
												{t('extensions.retry')}
											</button>
										) : null}
									</div>
								) : mcpServers.length > 0 ? (
									<>
										{mcpError ? (
											<div className="ref-plus-mcp-load-error" role="alert">
												<span>{t('composer.plusMcpLoadFailed')}</span>
												{onReloadMcp ? (
													<button
														type="button"
														className="ref-link-ghost"
														onClick={() => onReloadMcp()}
													>
														{t('extensions.retry')}
													</button>
												) : null}
											</div>
										) : null}
										{mcpServers.map((server) => {
										const status = displayMcpStatus(server);
										const statusTone = mcpStatusTone(status);
										const busy = busyMcpIds.includes(server.id);
										return (
											<div key={server.id} className="ref-plus-mcp-item">
												<div className="ref-plus-mcp-item-copy">
													<div className="ref-plus-mcp-item-top">
														<span className="ref-plus-submenu-item-title">{server.name}</span>
														<span className={`ref-plus-mcp-status ref-plus-mcp-status--${statusTone}`}>
															{mcpStatusLabel(status, t)}
														</span>
													</div>
													<div className="ref-plus-submenu-item-desc">
														{server.transport}
														{' · '}
														{server.toolsCount > 0 ? t('mcp.toolsCount', { count: server.toolsCount }) : t('mcp.noTools')}
													</div>
													{server.error ? (
														<div className="ref-plus-mcp-item-error">
															{server.error}
															{onRetryMcpServer ? (
																<button
																	type="button"
																	className="ref-link-ghost"
																	disabled={busy}
																	aria-busy={busy}
																	onClick={() => void handleRetryMcp(server.id)}
																>
																	{t('extensions.retry')}
																</button>
															) : null}
														</div>
													) : null}
												</div>
												<label className={`ref-plus-switch ${busy ? 'is-busy' : ''}`}>
													<input
														type="checkbox"
														checked={server.enabled}
														disabled={busy}
														onChange={(e) => void handleToggleMcp(server.id, e.target.checked)}
													/>
													<span className="ref-plus-switch-track">
														<span className="ref-plus-switch-thumb" />
													</span>
												</label>
											</div>
										);
									})}
								</>
								) : (
									<div className="ref-plus-submenu-empty">{t('composer.plusMcpEmpty')}</div>
								)}
							</div>
							<button
								type="button"
								className="ref-plus-submenu-footer"
								onClick={() => {
									onOpenMcpSettings?.();
									onClose();
								}}
							>
								{t('composer.plusOpenMcpSettings')}
							</button>
						</>
					)}
				</div>
			) : null}
		</>,
		container ?? document.body
	);
}

export function composerModeLabel(id: ComposerMode, translate: (key: string) => string): string {
	return translate(`composer.mode.${id}`);
}

export function ComposerModeIcon({ mode, className }: { mode: ComposerMode; className?: string }) {
	return <span className={className}>{modeIcon(mode)}</span>;
}
