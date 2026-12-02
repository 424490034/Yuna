/**
 * 首页对话区：Main Session 的对话流与输入区（HarnessComposer 宿主）
 * 输入经 POST triggers/human 落一条人工 Trigger，评估驱动拉起评估与工单
 */
import React from 'react';
import { HarnessComposer } from './HarnessComposer';

/** 可用页签（首页对话即「对整体说一句」的入口） */
export const HarnessThreadPanel: React.FC<{
	/** 打开控制台执行页（透传给 composer 状态条） */
	onOpenExecution?: () => void;
}> = ({ onOpenExecution }) => {
	/** 最近一次受理回执（对话流首条） */
	const lastRef = React.useRef<HTMLDivElement | null>(null);

	/** 受理回执（由 HarnessComposer 上抛） */
	const [last, setLast] = React.useState<{ threadKey: string; triggerId: string; fanout: string[] } | null>(null);

	// info 新回执到达时把对话流滚动到最新
	React.useEffect(() => {
		lastRef.current?.scrollIntoView({ block: 'nearest' });
	}, [last]);

	return (
		<div className="harness-thread">
			<div className="harness-thread-head">
				<div className="who">
					<span className="avatar" aria-hidden="true">Y</span>
					<span>Super-agent</span>
				</div>
				<span className="status">主会话只路由，不替执行器做技术决定</span>
				<div className="spacer" />
			</div>
			<div className="harness-thread-body">
				{last ? (
					<div className="harness-decisionline" ref={lastRef}>
						<div className="harness-decisionline-main">
							<span className="harness-decisionkind is-accept">已受理</span>
							<span className="harness-decisionline-reason">
								{last.fanout.length
									? '已作为跟进输入投递给该会话的工单，执行器会被唤醒继续'
									: '正在评估并路由你的请求'}
							</span>
						</div>
						<div className="harness-decisionline-meta">
							<span className="harness-chip is-muted">{last.triggerId.slice(0, 12)}</span>
						</div>
					</div>
				) : (
					<div className="harness-placeholder">
						<span className="tag">对话流</span>
						<span>对整体说一句任务请求，会评估并按需开工单；执行进度在控制台执行页可见。</span>
					</div>
				)}
			</div>
			<HarnessComposer onSent={setLast} onOpenExecution={onOpenExecution} />
		</div>
	);
};
