/**
 * Harness 澄清互动卡：工单 human_action 提问 → 对话流内回答 → POST tickets/:id/answer
 * 提交后翻转为「已回答」，工单由 answer 槽位续跑
 */
import { useState } from 'react';
import { callSuperAgent, SuperAgentError } from '../../apis/superAgentClient';

/** 澄清卡属性 */
export interface HarnessClarifyCardProps {
	/** 提问所属工单 id */
	ticketId: string;
	/** 问题正文 */
	question: string;
}

/** 澄清互动卡 */
export function HarnessClarifyCard({ ticketId, question }: HarnessClarifyCardProps) {
	/** 输入草稿 */
	const [draft, setDraft] = useState('');
	/** 提交中（loading 门控，防重复提交） */
	const [submitting, setSubmitting] = useState(false);
	/** 已回答（提交成功后翻转为终态） */
	const [answered, setAnswered] = useState(false);
	/** 提交失败文案 */
	const [error, setError] = useState('');

	/** 提交回答：成功翻转已回答，失败保留输入并展示原因 */
	const handleSubmit = async (): Promise<void> => {
		const text = draft.trim();
		if (!text || submitting || answered) {
			return;
		}
		setSubmitting(true);
		setError('');
		try {
			await callSuperAgent('POST tickets/:id/answer', {
				params: { id: ticketId },
				body: { text },
			});
			setAnswered(true);
		} catch (e) {
			setError(e instanceof SuperAgentError ? e.message : '回答提交失败，请重试');
		} finally {
			setSubmitting(false);
		}
	};

	// info 已回答终态：不再展示输入区
	if (answered) {
		return (
			<div className="harness-clarify is-answered">
				<span className="harness-clarify-tag">已回答 ✓</span>
				<span className="harness-clarify-q">{question}</span>
				<span className="harness-clarify-body">你的回答已送达工单，任务继续执行。</span>
			</div>
		);
	}
	return (
		<div className="harness-clarify">
			<span className="harness-clarify-tag">助理提问</span>
			<span className="harness-clarify-q">{question}</span>
			<div className="harness-clarify-form">
				<input
					className="harness-clarify-input"
					value={draft}
					disabled={submitting}
					placeholder="输入你的回答…"
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === 'Enter') {
							void handleSubmit();
						}
					}}
				/>
				<button
					type="button"
					className="harness-clarify-send"
					disabled={!draft.trim() || submitting}
					onClick={() => {
						void handleSubmit();
					}}
				>
					{submitting ? '发送中…' : '发送'}
				</button>
			</div>
			{error ? <span className="harness-clarify-error">{error}</span> : null}
		</div>
	);
}
