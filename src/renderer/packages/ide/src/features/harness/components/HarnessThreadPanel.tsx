/**
 * 首页对话区：Main Session 的对话流与输入区
 * 输入经 POST triggers/human 落一条人工 Trigger，评估驱动拉起评估与工单
 */
import React, { useCallback, useState } from 'react';
import { useSuperAgentAction } from '../hooks/useSuperAgentAction';

/** 可用页签（首页对话即「对整体说一句」的入口） */
export const HarnessThreadPanel: React.FC = () => {
	/** 输入草稿 */
	const [draft, setDraft] = useState('');
	/** 发送动作（busy + error） */
	const [sendState, send] = useSuperAgentAction('POST triggers/human');
	/** 最近一次受理回执（对话流首条） */
	const [last, setLast] = useState<{ threadKey: string; triggerId: string; fanout: string[] } | null>(null);

	/** 发送输入（成功清空草稿并记录回执） */
	const handleSend = useCallback(async () => {
		const text = draft.trim();
		if (!text) {
			return;
		}
		const result = await send({ body: { text } });
		if (result) {
			setDraft('');
			setLast({
				threadKey: result.threadKey,
				triggerId: result.triggerId,
				fanout: result.fanout ?? [],
			});
		}
	}, [draft, send]);

	/** 回车发送（Shift+回车换行） */
	const handleKeyDown = useCallback(
		(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
			if (event.key === 'Enter' && !event.shiftKey) {
				event.preventDefault();
				void handleSend();
			}
		},
		[handleSend],
	);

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
					<div className="harness-decisionline">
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
				{sendState.error ? (
					<div className="harness-note is-error">{sendState.error.message}</div>
				) : null}
			</div>
			<div className="harness-composer">
				<div className="harness-composer-box">
					<textarea
						rows={1}
						value={draft}
						placeholder="对整体说一句：「梳理这两个工作区的 README 差异」…"
						aria-label="对主会话发言"
						onChange={(event) => setDraft(event.target.value)}
						onKeyDown={handleKeyDown}
					/>
					<button
						type="button"
						className="harness-send"
						disabled={sendState.busy || !draft.trim()}
						onClick={() => {
							void handleSend();
						}}
					>
						{sendState.busy ? '发送中' : '发送'}
					</button>
				</div>
			</div>
		</div>
	);
};
