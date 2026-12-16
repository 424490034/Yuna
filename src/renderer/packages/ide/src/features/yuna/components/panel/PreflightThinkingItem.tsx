/**
 * 在 AgentPreflightShell 内显示的「思考」条目。
 *
 * B 方案：与 ActivityRow（已搜索 / 已读取）使用同一种条目样式，不再独立紫色头。
 * - head 一行：闪烁圆点 + "思考中…" / "已思考 X.Xs"，点击标题可独立收起/展开正文
 * - body：思考正文（淡灰 markdown），通过 ref-collapse-grid 平滑展开/收起
 */
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useI18n } from '../../i18n';
import { stripDynamicUiFences } from './widgetBlockUtils';
import { ThinkingProseToggle } from './ThinkingProseToggle';
import { useThinkingProseView } from './useThinkingProseView';

type Phase = 'thinking' | 'streaming' | 'done';

type Props = {
	phase: Phase;
	elapsedSeconds: number;
	chunks?: Array<{ id: string; text: string }>;
	streamingThinking?: string;
};

/** 展开/收起切换节流间隔：避免连点抖动 */
const TOGGLE_THROTTLE_MS = 200;

export const PreflightThinkingItem = memo(function PreflightThinkingItem({
	phase,
	elapsedSeconds,
	chunks,
	streamingThinking = '',
}: Props) {
	const { t } = useI18n();
	// info 思考正文是否收起为单行（用户可独立收起，不受外层壳影响）
	const [collapsed, setCollapsed] = useState(false);
	// info 上次切换时间戳，节流防连点
	const lastToggleAtRef = useRef(0);

	const renderChunks = useMemo(() => {
		if (Array.isArray(chunks) && chunks.length > 0) {
			return chunks.filter((c) => c.text.trim().length > 0);
		}
		if (!streamingThinking.trim()) return [] as Array<{ id: string; text: string }>;
		return [{ id: 'fallback-thinking', text: streamingThinking }];
	}, [chunks, streamingThinking]);

	// info 剥离思考流中的 dynamic-ui 围栏草稿，避免壳内渲染大段 HTML 文本卡顿（与壳外思考块保持一致）
	const fullReasoningBody = useMemo(
		() => stripDynamicUiFences(renderChunks.map((c) => c.text).join('\n\n')),
		[renderChunks]
	);
	// info 完成态默认仅渲染 prose，流式阶段仍展示完整思考
	const { body: reasoningBody, proseOnly, canToggle, toggleProseOnly } =
		useThinkingProseView({ phase, fullText: fullReasoningBody });
	const hasBody = reasoningBody.trim().length > 0;

	// info 点击思考用时标题：展开 ↔ 收起
	const onToggleCollapse = useCallback(() => {
		const now = Date.now();
		if (now - lastToggleAtRef.current < TOGGLE_THROTTLE_MS) {
			return;
		}
		lastToggleAtRef.current = now;
		setCollapsed((value) => !value);
	}, []);

	const sec = Math.max(0, elapsedSeconds);
	const secLabel = sec < 10 ? sec.toFixed(1) : String(Math.round(sec));
	const headline =
		phase === 'thinking' ? t('thought.thinking') : t('thought.for', { sec: secLabel });

	return (
		<div className={`ref-preflight-thinking ${phase === 'done' ? 'is-done' : 'is-pending'}`}>
			<div className="ref-preflight-thinking-head">
				<span
					className={`ref-preflight-thinking-dot ref-preflight-thinking-dot--${phase}`}
					aria-hidden
				/>
				<button
					type="button"
					className="ref-preflight-thinking-toggle"
					aria-expanded={!collapsed}
					disabled={!hasBody}
					onClick={onToggleCollapse}
				>
					<span className="ref-preflight-thinking-label">{headline}</span>
					{hasBody ? (
						<span
							className={`ref-preflight-thinking-chev ${collapsed ? '' : 'is-open'}`}
							aria-hidden
						>
							<svg
								className="ref-preflight-thinking-chev-svg"
								width="11"
								height="11"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="2.2"
								strokeLinecap="round"
								strokeLinejoin="round"
							>
								<path d="M6 9l6 6 6-6" />
							</svg>
						</span>
					) : null}
				</button>
				{canToggle ? (
					<ThinkingProseToggle proseOnly={proseOnly} onToggle={toggleProseOnly} />
				) : null}
			</div>
			<div className={`ref-collapse-grid ${hasBody && !collapsed ? 'is-open' : ''}`}>
				<div className="ref-collapse-inner">
					{hasBody ? (
						<div className="ref-preflight-thinking-body">
							<div className="ref-md-root ref-thought-md-root">
								<ReactMarkdown remarkPlugins={[remarkGfm]}>{reasoningBody}</ReactMarkdown>
							</div>
						</div>
					) : null}
				</div>
			</div>
		</div>
	);
});
