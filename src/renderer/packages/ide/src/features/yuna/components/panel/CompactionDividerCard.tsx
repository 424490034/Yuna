/**
 * 压缩救援分隔线（Q1 形态：细线 + 左侧徽标 + 查看压缩前入口）：
 * 消息流中 meta.compactionDivider 条目的展示组件；
 * showDivider 关闭整块隐藏；showSavings 关闭时徽标不含节省 token 数。
 */
import { useCallback } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n/I18nContext';
import { readCompactionDividerMeta } from './compactionDividerView';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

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

// info 细线容器（Q1：细线 + 徽标形态，弱化视觉不破版）
const DividerRow = styled.div`
	display: flex;
	align-items: center;
	gap: ${Spacing.SM};
	padding: ${Spacing.XS} 0;
	color: ${Color.TextSecondary};
	font-size: ${FontSize.XSmall};
`;

// info 左侧细线
const DividerLine = styled.span`
	flex: 1;
	height: 1px;
	background: ${Color.BorderColor};
	min-width: ${Spacing.LG};
`;

// info 徽标（压缩点标记：已压缩 · 前→后 token）
const DividerBadge = styled.span`
	flex: none;
	display: inline-flex;
	align-items: center;
	gap: ${Spacing.XS};
	padding: 2px ${Spacing.SM};
	border-radius: ${Radius.Full};
	background: ${Color.PrimaryLight};
	color: ${Color.TextSecondary};
	font-size: ${FontSize.XSmall};
	font-weight: ${FontWeight.Medium};
	white-space: nowrap;
`;

// info 查看压缩前入口（链接形态按钮；请求进行中禁用防重复触发）
const ExpandLink = styled.button`
	flex: none;
	border: none;
	background: transparent;
	padding: 0;
	color: ${Color.Primary};
	font-size: ${FontSize.XSmall};
	cursor: pointer;
	&:hover {
		text-decoration: underline;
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

	/** 查看压缩前入口点击（回调存在才挂载） */
	const handleExpand = useCallback(() => {
		onExpand?.();
	}, [onExpand]);

	if (!showDivider || !divider) {
		return null;
	}

	/** 徽标文案：节省开关关闭时仅展示前→后 token（AC5） */
	const badgeText = showSavings
		? t('agent.compactionDivider.badgeSavings', {
				before: divider.tokensBefore ?? 0,
				after: divider.tokensAfter ?? 0,
				freed: divider.freedTokens ?? 0,
			})
		: t('agent.compactionDivider.badge', {
				before: divider.tokensBefore ?? 0,
				after: divider.tokensAfter ?? 0,
			});

	return (
		<DividerRow data-role="compaction-divider" aria-label={t('agent.compactionDivider.ariaLabel')}>
			<DividerBadge data-role="compaction-divider-badge">{badgeText}</DividerBadge>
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
	);
}
