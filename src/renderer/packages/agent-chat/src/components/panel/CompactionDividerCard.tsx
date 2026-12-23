/**
 * 压缩救援分隔线（Q1 形态：细线 + 左侧徽标 + 查看压缩前入口）：
 * 消息流中 meta.compactionDivider 条目的展示组件；
 * showDivider 关闭整块隐藏；showSavings 关闭或 token 数值非结构化时徽标不含节省 token 数。
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n/I18nContext';
import {
	compactionDividerMethodLabelKey,
	formatCompactionTokenCount,
	normalizeCompactionDividerMethod,
	readCompactionDividerMeta,
} from './compactionDividerView';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

type Props = {
	/** 消息 meta（内含 compactionDivider 结构化数据） */
	meta: unknown;
	/** 展示开关：压缩分隔线（关闭整块不渲染；缺省开） */
	showDivider?: boolean;
	/** 展示开关：节省 token 数（关闭时徽标仅展示前→后；缺省开） */
	showSavings?: boolean;
	/** 查看压缩前入口回调（回调存在才挂载入口按钮） */
	onExpand?: () => void;
	/** 跳回请求进行中（入口按钮禁用防重复触发） */
	expanding?: boolean;
};

/** 窄面板断点（px）：行宽低于该值时徽标降级为短文案（全量徽标 ≈300px，加细线与入口后 ≈420px 起溢出） */
const NARROW_BREAKPOINT_PX = 420;

// info 细线容器（Q1：细线 + 徽标形态，弱化视觉不破版；颜色走 void 主题令牌）
const DividerRow = styled.div`
	display: flex;
	align-items: center;
	gap: ${Spacing.SM};
	padding: ${Spacing.XS} 0;
	color: var(--void-fg-2);
	font-size: ${FontSize.XSmall};
`;

// info 左侧细线（与压缩锚线同用 border-soft 弱化口径）
const DividerLine = styled.span`
	flex: 1;
	height: 1px;
	background: var(--void-border-soft);
	min-width: ${Spacing.LG};
`;

// info 徽标（压缩点标记：已压缩 · 前→后 token；主色淡底随主题令牌；可收缩防撑破行）
const DividerBadge = styled.span`
	flex: 0 1 auto;
	min-width: 0;
	max-width: 100%;
	display: inline-flex;
	align-items: center;
	gap: ${Spacing.XS};
	padding: 2px ${Spacing.SM};
	border-radius: ${Radius.Full};
	background: color-mix(in srgb, var(--void-accent) 10%, transparent);
	color: var(--void-fg-2);
	font-size: ${FontSize.XSmall};
	font-weight: ${FontWeight.SemiBold};
	white-space: nowrap;
`;

// info 徽标文本（行宽不足时省略号截断，兜底保证分隔线不横向撑破）
const BadgeText = styled.span`
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
`;

// info 查看压缩前入口（链接形态按钮；请求进行中禁用防重复触发；键盘焦点描边随主题）
const ExpandLink = styled.button`
	flex: none;
	border: none;
	background: transparent;
	padding: 0;
	color: var(--void-accent);
	font-size: ${FontSize.XSmall};
	cursor: pointer;
	white-space: nowrap;
	&:hover {
		text-decoration: underline;
	}
	&:focus-visible {
		outline: 2px solid var(--void-ring);
		outline-offset: 2px;
	}
	&:disabled {
		cursor: default;
		opacity: 0.6;
		text-decoration: none;
	}
`;

/** 压缩救援分隔线组件（meta 无分隔线数据或 showDivider 关闭时渲染 null） */
export function CompactionDividerCard({
	meta,
	showDivider = true,
	showSavings = true,
	onExpand,
	expanding = false,
}: Props) {
	const { t } = useI18n();
	/** 分隔线结构化数据（非分隔线 meta 渲染 null，与非分隔线条目互不影响） */
	const divider = readCompactionDividerMeta(meta);
	/** 行宽量测目标（消息槽宽度即行宽，窄面板断点判定依据） */
	const rowRef = useRef<HTMLDivElement | null>(null);
	/** 实测行宽（px；未量测或不可量测时为 null，保持全量文案） */
	const [rowWidth, setRowWidth] = useState<number | null>(null);

	// 行宽探测（窄面板断点判定）：首帧同步量测 + ResizeObserver 跟随分栏拖拽；0 视为不可量测
	useLayoutEffect(() => {
		const el = rowRef.current;
		if (!el) {
			return;
		}
		const apply = (width: number) => {
			if (width > 0) {
				setRowWidth(width);
			}
		};
		apply(el.getBoundingClientRect().width);
		if (typeof ResizeObserver === 'undefined') {
			return;
		}
		const observer = new ResizeObserver((entries) => apply(entries[0]?.contentRect.width ?? 0));
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	/** 查看压缩前入口点击（回调存在才挂载） */
	const handleExpand = useCallback(() => {
		onExpand?.();
	}, [onExpand]);

	if (!showDivider || !divider) {
		return null;
	}

	/** 归一压缩方法（旧记录无 method 时回落 compacted，展示文案与既有「已压缩」一致） */
	const method = normalizeCompactionDividerMethod(divider.method);
	/** 方法标签文案（按方法区分：软压缩/交接/快照压缩/抖动压缩/远程压缩/已压缩） */
	const methodLabel = t(compactionDividerMethodLabelKey(method));
	/** 压缩前 token（非 number 视为缺失） */
	const tokensBefore = typeof divider.tokensBefore === 'number' ? divider.tokensBefore : undefined;
	/** 压缩后 token（非 number 视为缺失） */
	const tokensAfter = typeof divider.tokensAfter === 'number' ? divider.tokensAfter : undefined;
	/** 释放 token（节省徽标开关开启且为 number 时可用） */
	const freedTokens =
		showSavings && typeof divider.freedTokens === 'number' ? divider.freedTokens : undefined;
	/** 量级文案：节省可用展示前→后+释放；缺后值只展示前值；前值缺失不展示量级 */
	const amountText =
		tokensBefore === undefined
			? ''
			: tokensAfter === undefined
				? t('agent.compactionDivider.amountBefore', {
						before: formatCompactionTokenCount(tokensBefore),
					})
				: freedTokens !== undefined
					? t('agent.compactionDivider.amountSavings', {
							before: formatCompactionTokenCount(tokensBefore),
							after: formatCompactionTokenCount(tokensAfter),
							freed: formatCompactionTokenCount(freedTokens),
						})
					: t('agent.compactionDivider.amountRange', {
							before: formatCompactionTokenCount(tokensBefore),
							after: formatCompactionTokenCount(tokensAfter),
						});
	/** 保留原文条数文案（保留条数为 number 时展示，含 0） */
	const keptText =
		typeof divider.keptCount === 'number'
			? t('agent.compactionDivider.keptCount', { count: divider.keptCount })
			: '';
	/** snapcompact 帧数文案（仅快照压缩且帧数为正时展示） */
	const framesText =
		method === 'snapcompact' &&
		typeof divider.snapcompactFrames === 'number' &&
		divider.snapcompactFrames > 0
			? t('agent.compactionDivider.frames', { count: divider.snapcompactFrames })
			: '';
	/** 附属说明文案（保留条数 + 帧数；无内容时不渲染说明行） */
	const metaText = [keptText, framesText].filter(Boolean).join(' · ');
	/** 徽标全量文案（窄态移入 title 提示） */
	const fullBadgeText = amountText ? `${methodLabel} · ${amountText}` : methodLabel;
	/** 窄态判定：行宽实测值低于断点（未量测保持宽态全量文案） */
	const isNarrow = rowWidth !== null && rowWidth < NARROW_BREAKPOINT_PX;

	return (
		<>
			<DividerRow ref={rowRef} data-role="compaction-divider" aria-label={t('agent.compactionDivider.ariaLabel')}>
				<DividerBadge
					data-role="compaction-divider-badge"
					title={isNarrow ? fullBadgeText : undefined}
				>
					<BadgeText>
						<span className="ref-compaction-divider-method" data-role="compaction-divider-method">
							{methodLabel}
						</span>
						{!isNarrow && amountText ? (
							<>
								<span className="ref-compaction-divider-sep" aria-hidden>
									{' · '}
								</span>
								<span className="ref-compaction-divider-amount" data-role="compaction-divider-amount">
									{amountText}
								</span>
							</>
						) : null}
					</BadgeText>
				</DividerBadge>
				<DividerLine data-role="compaction-divider-line" aria-hidden />
				{onExpand ? (
					<ExpandLink
						type="button"
						data-role="compaction-divider-expand"
						disabled={expanding}
						aria-busy={expanding}
						onClick={handleExpand}
					>
						{expanding ? t('agent.compactionDivider.resuming') : t('agent.compactionDivider.expand')}
					</ExpandLink>
				) : null}
			</DividerRow>
			{metaText ? (
				<span
					className="ref-compaction-divider-meta"
					data-role="compaction-divider-meta"
				>
					{metaText}
				</span>
			) : null}
		</>
	);
}
