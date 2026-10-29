/**
 * 循环运行状态行（AK5）：composer 附近状态条（「循环运行中 第 N/上限轮」）+ 停止入口。
 * 无循环（loop 为 null）时渲染 null 零痕迹；状态随推送刷新由宿主传入。
 */
import { useCallback } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n/I18nContext';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

/** 循环运行态快照（渲染所需最小形状；数据源为主进程 loop_state 推送） */
export type LoopStatusSnapshot = {
	/** 运行态（armed=待首个循环体 / running=循环体执行中） */
	status: 'armed' | 'running';
	/** 已完成循环轮数 */
	round: number;
	/** 轮数上限 */
	maxRounds: number;
};

type Props = {
	/** 循环运行态快照（null=无循环，渲染 null） */
	loop: LoopStatusSnapshot | null;
	/** 停止循环回调（宿主复用停止按钮语义） */
	onStop: () => void;
	/** 停止请求进行中（按钮禁用防重复提交） */
	stopping?: boolean;
};

// info 状态条容器（composer 上方细条，弱化视觉）
const Bar = styled.div`
	display: flex;
	align-items: center;
	gap: ${Spacing.SM};
	padding: ${Spacing.XS} ${Spacing.MD};
	border-radius: ${Radius.Small};
	background: ${Color.PrimaryLight};
	color: ${Color.TextSecondary};
	font-size: ${FontSize.XSmall};
	font-weight: ${FontWeight.Medium};
`;

// info 运行指示点（脉冲绿点）
const PulseDot = styled.span`
	width: 6px;
	height: 6px;
	border-radius: ${Radius.Full};
	background: ${Color.Success};
	flex: none;
`;

// info 停止入口（复用既有停止按钮语义的小按钮）
const StopButton = styled.button`
	flex: none;
	border: none;
	background: transparent;
	padding: 0 ${Spacing.XS};
	color: ${Color.Primary};
	font-size: ${FontSize.XSmall};
	font-weight: ${FontWeight.Medium};
	cursor: pointer;
	&:disabled {
		color: ${Color.TextDesc};
		cursor: not-allowed;
	}
`;

/** 循环运行状态行组件（无循环渲染 null） */
export function ComposerLoopStatusBar({ loop, onStop, stopping = false }: Props) {
	const { t } = useI18n();

	/** 停止循环（透传宿主回调） */
	const handleStop = useCallback(() => {
		if (!stopping) {
			onStop();
		}
	}, [onStop, stopping]);

	if (!loop) {
		return null;
	}

	return (
		<Bar data-role="loop-status-bar" role="status">
			<PulseDot aria-hidden />
			<span>{t('agent.loopStatus.running', { round: loop.round, max: loop.maxRounds })}</span>
			<StopButton
				type="button"
				data-role="loop-status-stop"
				title={t('agent.loopStatus.stopHint')}
				disabled={stopping}
				onClick={handleStop}
			>
				{t('agent.loopStatus.stop')}
			</StopButton>
		</Bar>
	);
}
