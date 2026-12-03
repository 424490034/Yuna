/**
 * 首页对话区：orchestrator 主会话对话流（时间线）+ 输入区（HarnessComposer 宿主）
 * 发送经 POST triggers/human 受理；决策/工单/结果以事件卡进入对话流
 */
import React from 'react';
import { HarnessComposer } from './HarnessComposer';
import { HarnessConversationView } from './conversation/HarnessConversationView';
import type { LocalSentEntry } from '../hooks/useHarnessConversationTimeline';

/** 可用页签（首页对话即「对整体说一句」的入口） */
export const HarnessThreadPanel: React.FC<{
	/** 打开控制台执行页（透传给 composer 状态条） */
	onOpenExecution?: () => void;
}> = ({ onOpenExecution }) => {
	/** 本地乐观发送记录（triggerId → 原文；事件到达后自动去重） */
	const [localSent, setLocalSent] = React.useState<LocalSentEntry[]>([]);
	/** 记录上限（避免长会话本地列表无限增长） */
	const LOCAL_SENT_LIMIT = 50;

	/** composer 受理回执 → 乐观用户消息入时间线 */
	const handleSentText = React.useCallback((triggerId: string, text: string) => {
		setLocalSent((prev) => {
			const next = [...prev, { triggerId, text }];
			return next.length > LOCAL_SENT_LIMIT ? next.slice(next.length - LOCAL_SENT_LIMIT) : next;
		});
	}, []);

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
				<HarnessConversationView localSent={localSent} onOpenExecution={onOpenExecution} />
			</div>
			<HarnessComposer onSent={() => undefined} onSentText={handleSentText} onOpenExecution={onOpenExecution} />
		</div>
	);
};
