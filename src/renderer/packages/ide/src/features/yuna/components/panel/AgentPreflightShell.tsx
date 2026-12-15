/**
 * 用户气泡正下方的「过程区」统一壳。
 *
 * 把 AI 在产出实际结果（file_edit / 命令围栏 / 收尾总结）之前的所有过程性内容
 * （思考 / 搜索 / 读取）统一收纳到一个二态容器中：
 *
 * - `expanded`：完整展示过程内容，正文可粘底跟随流式。
 * - `collapsed`：只剩 head 一行 summary。
 *
 * 自动默认值：
 * - 流式期间且尚无结果 (`liveTurn && !hasOutcome`)：`expanded`，让用户能看到实时过程。
 * - 流式期间已出现结果：`collapsed`，把版面让给正文答案（答案恒在壳外的助手气泡里）。
 * - 回合结束后：若已有 outcome，默认 `collapsed`；否则保持 `expanded`。
 *
 * 关键不变量：
 * - 壳内只装过程单元，正文答案永远在壳外渲染，因此收起不会吞掉答案。
 * - 用户手动 toggle 过后，自动逻辑全部失效，完全交给用户。
 * - toggle 行为是真正的二值取反：开 ↔ 关。
 */
import {
	memo,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type ReactNode,
} from 'react';
import { useI18n } from '../../i18n';
import type { TurnTokenUsage } from '../../types/ipcTypes';

type DisplayState = 'collapsed' | 'expanded';

type Props = {
	children: ReactNode;
	/** 本回合是否仍在进行（awaitingReply && isLast） */
	liveTurn?: boolean;
	/** 本回合下方是否已出现实际结果（正文 / 工具卡 / 命令围栏） */
	hasOutcome?: boolean;
	/** 壳内是否有可展开的过程内容；无内容时只渲染壳头状态行 */
	hasBody?: boolean;
	/** 思考阶段：用于 head 文案与 spinner */
	phase?: 'thinking' | 'streaming' | 'done';
	/** 回合已结束、只剩后台任务在跑：head 显示等待后台结果，而不是转圈「正在思考…」 */
	awaitingAsyncWork?: boolean;
	/** 结束等待：取消该线程后台任务并收敛等待态（仅 awaitingAsyncWork 时渲染入口） */
	onStopAwaitingAsyncWork?: () => void;
	/** 请求诊断状态补充（如「流静默 138s」），以括号并进壳头文案 */
	statusNote?: string;
	/** done 阶段可在末尾展示 token 用量 */
	tokenUsage?: TurnTokenUsage | null;
	/** 贴底时跳过高度动画，避免外层 follow-bottom 与 max-height transition 互相拉扯 */
	instantToggle?: boolean;
	/** 点击展开/收起时读取最新外层贴底状态，避免使用父级上一次 render 的旧快照 */
	shouldInstantToggle?: () => boolean;
	/** 展开/收起提交到 DOM 后通知父级同步重算外层补高 */
	onLayoutChange?: () => void;
};

function defaultDisplayState(hasOutcome: boolean): DisplayState {
	return hasOutcome ? 'collapsed' : 'expanded';
}

export const AgentPreflightShell = memo(function AgentPreflightShell({
	children,
	liveTurn = false,
	hasOutcome = false,
	hasBody = true,
	phase = 'thinking',
	awaitingAsyncWork = false,
	onStopAwaitingAsyncWork,
	statusNote,
	tokenUsage,
	instantToggle = false,
	shouldInstantToggle,
	onLayoutChange,
}: Props) {
	const { t } = useI18n();

	const [displayState, setDisplayState] = useState<DisplayState>(() =>
		defaultDisplayState(hasOutcome)
	);
	// info 折叠壳懒挂载：历史会话收起的过程区不渲染内容（仅保留壳头一行），首次展开才挂载并保持挂载。
	// info 20+ 轮历史会话中每轮工具过程 markdown（最重的工具调用/JSON 内容）原先折叠时也全量解析进 DOM，
	// info 是打开历史/上滚加载卡顿的主因；流式 liveTurn 默认展开不受影响。
	const [bodyMounted, setBodyMounted] = useState(() => liveTurn || displayState === 'expanded');
	useEffect(() => {
		if (displayState === 'expanded') {
			setBodyMounted(true);
		}
	}, [displayState]);
	const [toggleInstantOverride, setToggleInstantOverride] = useState(false);
	const userToggledRef = useRef(false);
	const prevLiveTurnRef = useRef(liveTurn);

	const resolveInstantToggle = useCallback(
		() => shouldInstantToggle?.() ?? instantToggle,
		[instantToggle, shouldInstantToggle]
	);

	// 首个结果出现（正文开始输出 / 工具卡出现）即收起壳，把版面让给结果。
	// 只在 false→true 那一次介入：壳内已不含结果内容，收起不会遮挡任何输出。
	useEffect(() => {
		if (!liveTurn || !hasOutcome || userToggledRef.current) return;
		setToggleInstantOverride(resolveInstantToggle());
		setDisplayState('collapsed');
	}, [liveTurn, hasOutcome, resolveInstantToggle]);

	// 仅在 liveTurn 真正发生 true→false 跳变（即回合结束）那一刻应用一次默认收起策略。
	// 回合结束且无结果时保持展开，让用户继续看过程与后台任务状态。
	useEffect(() => {
		const wasLive = prevLiveTurnRef.current;
		prevLiveTurnRef.current = liveTurn;
		if (!wasLive || liveTurn) return;
		if (userToggledRef.current) return;
		const next = defaultDisplayState(hasOutcome);
		const id = setTimeout(() => {
			setToggleInstantOverride(resolveInstantToggle());
			setDisplayState(next);
		}, 600);
		return () => clearTimeout(id);
	}, [liveTurn, hasOutcome, resolveInstantToggle]);

	const bodyRef = useRef<HTMLDivElement>(null);
	const pinnedToBottomRef = useRef(true);

	const onBodyScroll = useCallback(() => {
		const el = bodyRef.current;
		if (!el) return;
		const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
		pinnedToBottomRef.current = distFromBottom < 40;
	}, []);

	useLayoutEffect(() => {
		if (displayState === 'collapsed' || !pinnedToBottomRef.current) return;
		// info 每个流式 chunk 合并到一帧内写滚动，避免渲染阶段同步读写布局造成抖动
		const rafId = window.requestAnimationFrame(() => {
			const el = bodyRef.current;
			if (el) el.scrollTop = el.scrollHeight;
		});
		return () => window.cancelAnimationFrame(rafId);
	}, [children, displayState]);

	const didMountLayoutRef = useRef(false);
	useLayoutEffect(() => {
		if (!didMountLayoutRef.current) {
			didMountLayoutRef.current = true;
			return;
		}
		onLayoutChange?.();
	}, [displayState, onLayoutChange]);

	useEffect(() => {
		if (displayState === 'expanded') {
			pinnedToBottomRef.current = true;
			const el = bodyRef.current;
			if (el) el.scrollTop = el.scrollHeight;
		}
	}, [displayState]);

	useLayoutEffect(() => {
		if (!toggleInstantOverride) return;
		const id = window.requestAnimationFrame(() => setToggleInstantOverride(false));
		return () => window.cancelAnimationFrame(id);
	}, [displayState, toggleInstantOverride]);

	/** 真正的二值取反：collapsed ↔ expanded。点击后锁定，自动逻辑不再生效。 */
	const onToggle = useCallback(() => {
		userToggledRef.current = true;
		setToggleInstantOverride(resolveInstantToggle());
		setDisplayState((s) => (s === 'expanded' ? 'collapsed' : 'expanded'));
	}, [resolveInstantToggle]);

	const isOpen = displayState === 'expanded';
	const useInstantToggle = instantToggle || toggleInstantOverride;
	const isPending = liveTurn && phase !== 'done';
	const headLabel = isPending
		? t('agent.preflight.working')
		: awaitingAsyncWork
			? t('agent.preflight.awaitingAsyncWork')
			: hasOutcome
				? t('agent.preflight.summary.done')
				: t('agent.preflight.summary.idle');

	return (
		<div
			className={`ref-preflight-shell ${isPending ? 'is-pending' : 'is-done'}`}
			data-state={displayState}
		>
			<div className="ref-preflight-shell-header">
				<button
					type="button"
					className="ref-preflight-shell-toggle"
					aria-expanded={isOpen}
					onClick={onToggle}
					disabled={!hasBody}
				>
					<span className="ref-preflight-shell-icon" aria-hidden>
						{isPending ? <SpinnerIcon /> : <ProcessIcon />}
					</span>
					<span className="ref-preflight-shell-heading">
						<span className="ref-preflight-shell-summary">
							{/* info 进行中壳头复用流光文字，承接原「正在思考」状态行的视觉 */}
							{isPending ? (
								<span className="ref-live-thinking-status-text" data-text={headLabel}>
									{headLabel}
								</span>
							) : (
								headLabel
							)}
						</span>
						{statusNote ? (
							<span className="ref-preflight-shell-status-note">
								{t('agent.preflight.statusNote', { note: statusNote })}
							</span>
						) : null}
					</span>
					{hasBody ? (
						<span
							className="ref-preflight-shell-chevron"
							data-state={displayState}
							aria-hidden
						>
							{isOpen ? <ChevronDown /> : <ChevronRight />}
						</span>
					) : null}
				</button>
				{awaitingAsyncWork && onStopAwaitingAsyncWork ? (
					<button
						type="button"
						className="ref-preflight-shell-stop"
						title={t('agent.preflight.stopAwaiting')}
						aria-label={t('agent.preflight.stopAwaiting')}
						onClick={onStopAwaitingAsyncWork}
					>
						<StopIcon />
					</button>
				) : null}
			</div>

			{hasBody ? (
				<div
					className={`ref-preflight-shell-collapse ${isOpen ? 'is-open' : ''}${useInstantToggle ? ' instant-toggle' : ''}`}
				>
					<div
						ref={bodyRef}
						className={`ref-preflight-shell-body ${isPending ? 'ref-preflight-shell-body--live' : ''}`}
						onScroll={onBodyScroll}
					>
						{bodyMounted ? children : null}
						{phase === 'done' && tokenUsage && (tokenUsage.inputTokens || tokenUsage.outputTokens) ? (
							<div className="ref-preflight-shell-usage">
								{t('usage.tokens', {
									input: (tokenUsage.inputTokens ?? 0).toLocaleString(),
									output: (tokenUsage.outputTokens ?? 0).toLocaleString(),
								})}
							</div>
						) : null}
					</div>
				</div>
			) : null}
		</div>
	);
});

function ProcessIcon() {
	return (
		<svg
			width="13"
			height="13"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<circle cx="11" cy="11" r="8" />
			<path d="M21 21l-4.35-4.35" />
		</svg>
	);
}

/** 停止等待图标（实心方块）：结束该线程后台任务并收敛等待态 */
function StopIcon() {
	return (
		<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
			<rect x="6" y="6" width="12" height="12" rx="1.5" />
		</svg>
	);
}

function SpinnerIcon() {
	return (
		<svg
			className="ref-preflight-shell-spinner"
			width="13"
			height="13"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			aria-hidden
		>
			<path d="M12 2a10 10 0 0 1 10 10" />
		</svg>
	);
}

function ChevronDown() {
	return (
		<svg
			width="11"
			height="11"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<path d="M6 9l6 6 6-6" />
		</svg>
	);
}

function ChevronRight() {
	return (
		<svg
			width="11"
			height="11"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<path d="M9 6l6 6-6 6" />
		</svg>
	);
}
