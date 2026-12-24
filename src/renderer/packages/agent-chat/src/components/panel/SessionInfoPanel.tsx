import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { TFunction } from '../../i18n';
import { YunaScopedPortal } from '../../utils/YunaScopedPortal';
import { formatTokenCount } from '../../utils/tokenFormat';
import { formatSessionCost, sumSessionCostTokens } from '../../utils/sessionInfoFormat';
import type { ComposerContextMeterState } from './ComposerGitBranchRow';
import type { ComposerCostData } from './ComposerCostPill';
import { ComposerContextMeter } from './ComposerContextMeter';
import { IconCloseSmall, IconDoc } from '../common/icons';

/** 会话信息面板数据：全部来自当前会话快照，缺失字段由调用方传 null 以隐藏对应行 */
export interface SessionInfoData {
	/* 会话线程 id（缺失不渲染身份行） */
	threadId: string | null;
	/* 工作区绝对路径（缺失不渲染身份行） */
	workspace: string | null;
	/* 当前生效模型名（缺失不渲染身份行） */
	model: string | null;
	/* 当前会话消息数（缺失不渲染统计项） */
	messageCount: number | null;
	/* 上下文计量数据（缺失整块隐藏） */
	contextMeter: ComposerContextMeterState | null;
	/* 会话费用与 token 汇总（缺失隐藏 Tokens/Cost） */
	cost: ComposerCostData | null;
}

/** 会话信息面板属性 */
export interface SessionInfoPanelProps {
	/* 翻译函数 */
	t: TFunction;
	/* 会话快照；无会话时传 null 不渲染入口 */
	data: SessionInfoData | null;
	/* 受控打开态；缺省由组件内部管理 */
	open?: boolean;
	/* 打开态变更回调（受控用法必传） */
	onOpenChange?: (open: boolean) => void;
}

/* 身份行 / 统计项渲染模型 */
type InfoRow = { key: string; label: string; value: string };

/** 只读会话信息面板：消息操作栏 icon 入口 + 浮层，展示身份、上下文与消息/Token/费用统计 */
export function SessionInfoPanel({ t, data, open: controlledOpen, onOpenChange }: SessionInfoPanelProps) {
	/* 非受控浮层开合态 */
	const [internalOpen, setInternalOpen] = useState(false);
	/* 是否受控（外部负责唯一打开实例） */
	const isControlled = controlledOpen !== undefined;
	/* 当前浮层开合态 */
	const open = isControlled ? controlledOpen : internalOpen;
	/* 入口点击节流时间戳：拦截同一动作的重复触发 */
	const toggleGuardRef = useRef(0);
	/* 浮层节点：打开后聚焦以支持 Esc 关闭 */
	const panelRef = useRef<HTMLDivElement | null>(null);
	/* 当前线程 id：切换会话时收起浮层，避免展示旧会话数据 */
	const threadId = data?.threadId ?? null;
	/* 上一次线程 id：仅在线程真正变化时关闭，避免挂载/重渲染触发无谓 setState */
	const prevThreadIdRef = useRef(threadId);

	/** 写入开合态：受控时通知外部，非受控时更新内部状态 */
	const setOpen = useCallback(
		(next: boolean) => {
			if (!isControlled) {
				setInternalOpen(next);
			}
			onOpenChange?.(next);
		},
		[isControlled, onOpenChange]
	);

	/** 开合入口：250ms 节流，防止连点造成反复开关 */
	const toggle = useCallback(() => {
		const now = Date.now();
		if (now - toggleGuardRef.current < 250) {
			return;
		}
		toggleGuardRef.current = now;
		setOpen(!open);
	}, [open, setOpen]);

	/** 关闭浮层（幂等，关闭按钮与遮罩共用） */
	const close = useCallback(() => {
		setOpen(false);
	}, [setOpen]);

	/** 会话切换时收起旧浮层（仅线程真正变化时触发，避免重渲染反复写父级状态） */
	useEffect(() => {
		if (prevThreadIdRef.current === threadId) {
			return;
		}
		prevThreadIdRef.current = threadId;
		setOpen(false);
	}, [setOpen, threadId]);

	/** 打开后聚焦面板，保证键盘可关闭 */
	useEffect(() => {
		if (open) {
			panelRef.current?.focus();
		}
	}, [open]);

	/* 身份行：仅保留真实存在的字段，不臆造占位 */
	const identityRows = useMemo<InfoRow[]>(() => {
		if (!data) {
			return [];
		}
		const rows: InfoRow[] = [];
		if (data.threadId) {
			rows.push({ key: 'threadId', label: t('agent.sessionInfo.threadId'), value: data.threadId });
		}
		if (data.workspace) {
			rows.push({ key: 'workspace', label: t('agent.sessionInfo.workspace'), value: data.workspace });
		}
		if (data.model) {
			rows.push({ key: 'model', label: t('agent.sessionInfo.model'), value: data.model });
		}
		return rows;
	}, [data, t]);

	/* 统计项：消息数 / Token / 费用，缺字段整项隐藏 */
	const stats = useMemo<InfoRow[]>(() => {
		if (!data) {
			return [];
		}
		const items: InfoRow[] = [];
		if (typeof data.messageCount === 'number') {
			items.push({ key: 'messages', label: t('agent.sessionInfo.messages'), value: String(data.messageCount) });
		}
		const tokens = sumSessionCostTokens(data.cost?.tokens ?? null);
		if (tokens !== null) {
			items.push({ key: 'tokens', label: t('agent.sessionInfo.tokens'), value: formatTokenCount(tokens, { hideZeroDecimals: true }) });
		}
		if (data.cost && typeof data.cost.sessionCost === 'number') {
			items.push({ key: 'cost', label: t('agent.sessionInfo.cost'), value: formatSessionCost(data.cost.sessionCost, data.cost.currency) });
		}
		return items;
	}, [data, t]);

	/* 上下文计量快照：供数值文案与环形组件共用 */
	const contextMeter = data?.contextMeter ?? null;

	/* 上下文明细：复用计量数据的已用/上限口径 */
	const contextUsageText = useMemo<string | null>(() => {
		if (!contextMeter) {
			return null;
		}
		const max = Math.max(1, contextMeter.maxTokens);
		const used = Math.max(0, contextMeter.usedEstimate.tokens);
		const percent = Math.min(100, Math.max(0, Math.round((used / max) * 100)));
		return t('agent.sessionInfo.contextUsage', {
			used: formatTokenCount(used, { hideZeroDecimals: true }),
			max: formatTokenCount(contextMeter.maxTokens, { hideZeroDecimals: true }),
			percent,
		});
	}, [contextMeter, t]);

	/** 浮层键盘：Esc 关闭 */
	const handleKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				close();
			}
		},
		[close]
	);

	// 无会话快照时不渲染入口，避免空面板
	if (!data) {
		return null;
	}

	return (
		<>
			<button
				type="button"
				className="ref-turn-actions__btn"
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-label={t('agent.sessionInfo.trigger')}
				title={t('agent.sessionInfo.trigger')}
				onClick={toggle}
			>
				<span className="ref-turn-actions__icon" aria-hidden>
					<IconDoc />
				</span>
			</button>
			{open ? (
				<YunaScopedPortal>
					<div className="ref-session-info-overlay" role="presentation" onMouseDown={close}>
						<div
							ref={panelRef}
							className="ref-session-info-panel ref-settings-agent-card"
							role="dialog"
							aria-modal="true"
							aria-labelledby="ref-session-info-title"
							tabIndex={-1}
							onMouseDown={(event) => event.stopPropagation()}
							onKeyDown={handleKeyDown}
						>
							<header className="ref-session-info-head">
								<span id="ref-session-info-title" className="ref-settings-agent-card-title">
									{t('agent.sessionInfo.title')}
								</span>
								<button
									type="button"
									className="ref-session-info-close"
									aria-label={t('common.close')}
									title={t('common.close')}
									onClick={close}
								>
									<IconCloseSmall />
								</button>
							</header>

							{/* 身份区块：仅渲染真实字段 */}
							{identityRows.length > 0 ? (
								<section className="ref-session-info-section">
									<div className="ref-session-info-section-title">{t('agent.sessionInfo.identity')}</div>
									{identityRows.map((row) => (
										<div key={row.key} className="ref-session-info-field">
											<span className="ref-session-info-label">{row.label}</span>
											<span className="ref-session-info-value" title={row.value}>
												{row.value}
											</span>
										</div>
									))}
								</section>
							) : null}

							{/* 上下文区块：复用输入区环形计量，附带数值明细 */}
							{contextMeter && contextUsageText ? (
								<section className="ref-session-info-section">
									<div className="ref-session-info-section-title">{t('agent.sessionInfo.context')}</div>
									<div className="ref-session-info-context">
										<ComposerContextMeter
											maxTokens={contextMeter.maxTokens}
											windowTokens={contextMeter.windowTokens}
											usedEstimate={contextMeter.usedEstimate}
											isDefaultMax={contextMeter.isDefaultMax}
											isMaxContext={contextMeter.isMaxContext}
											compactedThisTurn={contextMeter.compactedThisTurn}
											preCompactTokens={contextMeter.preCompactTokens ?? null}
											t={t}
										/>
										<span className="ref-session-info-context-text">{contextUsageText}</span>
									</div>
								</section>
							) : null}

							{/* 统计区块：Messages / Tokens / Cost 双列自适应 */}
							{stats.length > 0 ? (
								<section className="ref-session-info-section">
									<div className="ref-session-info-section-title">{t('agent.sessionInfo.stats')}</div>
									<div className="ref-session-info-stats">
										{stats.map((item) => (
											<div key={item.key} className="ref-session-info-stat">
												<span className="ref-session-info-stat-label">{item.label}</span>
												<span className="ref-session-info-stat-value">{item.value}</span>
											</div>
										))}
									</div>
								</section>
							) : null}
						</div>
					</div>
				</YunaScopedPortal>
			) : null}
		</>
	);
}
