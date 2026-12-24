/**
 * 清理修复状态卡 / 完成卡（CL5）
 * 运行中展示轮次、批次与已修复/未修复/跳过计数，并提供停止入口；
 * 完成或失败后切换为完成卡，保留已修复/未修复/跳过与失败上下文摘要。
 */
import { useCallback } from 'react';
import styled, { keyframes } from 'styled-components';
import { useI18n } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';
import type { CleanseRunSnapshot } from '../../../../../../agent-chat/src/types/cleanseTypes';

type Props = {
	/** 清理运行态快照（null=无运行，渲染 null） */
	cleanse: CleanseRunSnapshot | null;
	/** 停止清理运行 */
	onStop: () => void;
	/** 关闭完成卡/失败卡 */
	onDismiss: () => void;
	/** 停止请求进行中（禁用按钮防重复提交） */
	stopping?: boolean;
};

// info 卡片容器（composer 上方，沿用 void 主题边框与背景令牌）
const Card = styled.section`
	display: flex;
	flex-direction: column;
	gap: ${Spacing.SM};
	padding: ${Spacing.SM} ${Spacing.MD};
	border: 1px solid var(--void-border-soft);
	border-radius: ${Radius.Medium};
	background: var(--void-bg-1);
	color: var(--void-fg-2);
`;

// info 卡片头部（标题 + 状态点 + 关闭/停止动作）
const Header = styled.header`
	display: flex;
	align-items: center;
	gap: ${Spacing.SM};
`;

// info 标题（卡片主标题字号/字重沿用既有共享类规格）
const Title = styled.span`
	flex: 1;
	min-width: 0;
	color: var(--void-fg-1);
	font-size: ${FontSize.Small};
	font-weight: ${FontWeight.SemiBold};
`;

// info 状态点脉冲动画
const pulse = keyframes`
	0%,
	100% {
		opacity: 1;
	}
	50% {
		opacity: 0.35;
	}
`;

// info 运行指示点（脉冲成功色）
const PulseDot = styled.span`
	width: 6px;
	height: 6px;
	flex: none;
	border-radius: ${Radius.Full};
	background: var(--void-status-success);
	animation: ${pulse} 1.6s ease-in-out infinite;
`;

// info 失败指示点（错误色，无动画）
const ErrorDot = styled.span`
	width: 6px;
	height: 6px;
	flex: none;
	border-radius: ${Radius.Full};
	background: var(--void-status-error);
`;

// info 元信息行（轮次/批次/计数）
const MetaLine = styled.div`
	display: flex;
	flex-wrap: wrap;
	gap: ${Spacing.XS} ${Spacing.MD};
	font-size: ${FontSize.XSmall};
	color: var(--void-fg-3);
`;

// info 计数项（标签 + 数值）
const MetaItem = styled.span`
	display: inline-flex;
	align-items: baseline;
	gap: ${Spacing.XS};
`;

// info 计数数值（弱强调）
const MetaValue = styled.strong`
	color: var(--void-fg-1);
	font-weight: ${FontWeight.Medium};
`;

// info 完成卡统计网格（已修复/未修复/跳过三列）
const Stats = styled.div`
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: ${Spacing.SM};
`;

// info 统计单元（数值 + 标签）
const Stat = styled.div`
	display: flex;
	flex-direction: column;
	gap: 2px;
	padding: ${Spacing.XS} ${Spacing.SM};
	border-radius: ${Radius.Small};
	background: var(--void-accent-soft);
`;

// info 统计数值
const StatValue = styled.span`
	color: var(--void-fg-1);
	font-size: ${FontSize.Small};
	font-weight: ${FontWeight.SemiBold};
`;

// info 统计标签
const StatLabel = styled.span`
	color: var(--void-fg-3);
	font-size: ${FontSize.XSmall};
`;

// info 跳过/失败明细列表
const DetailList = styled.ul`
	display: flex;
	flex-direction: column;
	gap: 2px;
	margin: 0;
	padding: 0;
	list-style: none;
	font-size: ${FontSize.XSmall};
	color: var(--void-fg-3);
`;

// info 明细行（单行省略，保持卡片紧凑）
const DetailItem = styled.li`
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
`;

// info 文本动作按钮（停止/关闭）
const TextButton = styled.button`
	flex: none;
	border: none;
	background: transparent;
	padding: 0 ${Spacing.XS};
	color: var(--void-accent-cool);
	font-size: ${FontSize.XSmall};
	font-weight: ${FontWeight.Medium};
	cursor: pointer;
	&:disabled {
		color: var(--void-fg-3);
		cursor: not-allowed;
	}
`;

/** 清理修复状态卡（无运行渲染 null） */
export function CleanseStatusCard({ cleanse, onStop, onDismiss, stopping = false }: Props) {
	const { t } = useI18n();

	/** 停止清理（透传宿主回调） */
	const handleStop = useCallback(() => {
		if (!stopping) {
			onStop();
		}
	}, [onStop, stopping]);

	/** 关闭完成卡/失败卡 */
	const handleDismiss = useCallback(() => {
		onDismiss();
	}, [onDismiss]);

	if (!cleanse) {
		return null;
	}

	/** 跳过总数（缺失检查器 + 无法定位诊断） */
	const skippedTotal = cleanse.skipped.length + cleanse.unlocatable;

	if (cleanse.phase === 'running') {
		return (
			<Card data-role="cleanse-status-card" role="status">
				<Header>
					<PulseDot aria-hidden />
					<Title>{t('agent.cleanseStatus.running')}</Title>
					<TextButton
						type="button"
						data-role="cleanse-status-stop"
						title={stopping ? t('app.stopPending') : t('agent.cleanseStatus.stopHint')}
						aria-label={stopping ? t('app.stopPending') : t('agent.cleanseStatus.stopHint')}
						disabled={stopping}
						onClick={handleStop}
					>
						{stopping ? t('app.stopPending') : t('agent.cleanseStatus.stop')}
					</TextButton>
				</Header>
				<MetaLine data-role="cleanse-status-meta">
					<MetaItem>
						{t('agent.cleanseStatus.round', { round: cleanse.round })}
					</MetaItem>
					<MetaItem>
						{t('agent.cleanseStatus.batch', { current: cleanse.currentBatch, total: cleanse.totalBatches })}
					</MetaItem>
					<MetaItem>
						{t('agent.cleanseStatus.repaired')}
						<MetaValue>{cleanse.repaired}</MetaValue>
					</MetaItem>
					<MetaItem>
						{t('agent.cleanseStatus.remaining')}
						<MetaValue>{cleanse.remaining}</MetaValue>
					</MetaItem>
					<MetaItem>
						{t('agent.cleanseStatus.skipped')}
						<MetaValue>{skippedTotal}</MetaValue>
					</MetaItem>
				</MetaLine>
			</Card>
		);
	}

	if (cleanse.phase === 'failed') {
		return (
			<Card data-role="cleanse-completion-card" role="alert">
				<Header>
					<ErrorDot aria-hidden />
					<Title>{t('agent.cleanseStatus.failed')}</Title>
					<TextButton type="button" data-role="cleanse-card-dismiss" onClick={handleDismiss}>
						{t('agent.cleanseStatus.dismiss')}
					</TextButton>
				</Header>
				<MetaLine>{cleanse.error ?? t('agent.cleanseStatus.failedUnknown')}</MetaLine>
			</Card>
		);
	}

	return (
		<Card data-role="cleanse-completion-card" role="status">
			<Header>
				<Title>
					{cleanse.phase === 'aborted'
						? t('agent.cleanseStatus.aborted')
						: cleanse.remaining === 0
							? t('agent.cleanseStatus.completedClean')
							: t('agent.cleanseStatus.completedUnresolved')}
				</Title>
				<TextButton type="button" data-role="cleanse-card-dismiss" onClick={handleDismiss}>
					{t('agent.cleanseStatus.dismiss')}
				</TextButton>
			</Header>
			<Stats data-role="cleanse-completion-stats">
				<Stat>
					<StatValue>{cleanse.repaired}</StatValue>
					<StatLabel>{t('agent.cleanseStatus.repaired')}</StatLabel>
				</Stat>
				<Stat>
					<StatValue>{cleanse.remaining}</StatValue>
					<StatLabel>{t('agent.cleanseStatus.remaining')}</StatLabel>
				</Stat>
				<Stat>
					<StatValue>{skippedTotal}</StatValue>
					<StatLabel>{t('agent.cleanseStatus.skipped')}</StatLabel>
				</Stat>
			</Stats>
			{cleanse.skipped.length > 0 ? (
				<DetailList data-role="cleanse-completion-skipped">
					{cleanse.skipped.slice(0, 3).map((item) => (
						<DetailItem key={`${item.label}-${item.reason}`}>
							{t('agent.cleanseStatus.skippedItem', { label: item.label, reason: item.reason })}
						</DetailItem>
					))}
				</DetailList>
			) : null}
			{cleanse.failureCount > 0 ? (
				<MetaLine>{t('agent.cleanseStatus.failureCount', { count: cleanse.failureCount })}</MetaLine>
			) : null}
		</Card>
	);
}
