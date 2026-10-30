import { useState } from 'react';
import { YunaScopedPortal } from '../../utils/YunaScopedPortal';
import { useI18n } from '../../i18n/I18nContext';

export type MistakeLimitPayload = {
	recoveryId: string;
	consecutiveFailures: number;
	threshold: number;
	/** true=恢复态门（重启后无活 waiter，可两段式续跑） */
	interrupted?: boolean;
	/** 存在=降级灰态（快照损坏/上下文缺失，禁用操作按钮并提示原因） */
	interruptedReason?: string;
};

type Props = {
	open: boolean;
	payload: MistakeLimitPayload | null;
	onContinue: () => void;
	onStop: () => void;
	onSendHint: (hint: string) => void;
	title: string;
	body: string;
	continueLabel: string;
	stopLabel: string;
	hintFieldLabel: string;
	sendHintLabel: string;
	hintPlaceholder: string;
};

export function AgentMistakeLimitDialog({
	open,
	payload,
	onContinue,
	onStop,
	onSendHint,
	title,
	body,
	continueLabel,
	stopLabel,
	hintFieldLabel,
	sendHintLabel,
	hintPlaceholder,
}: Props) {
	const [hint, setHint] = useState('');
	const { t } = useI18n();
	// info 降级灰态（快照损坏/上下文缺失）：禁用全部操作按钮并展示原因提示
	const degraded = !!payload?.interruptedReason;

	if (!open || !payload) {
		return null;
	}

	return (
		<YunaScopedPortal>
			<div
				className="ref-tool-approval-overlay"
				role="dialog"
				aria-modal="true"
				aria-labelledby="ref-mistake-limit-title"
			>
				<div className="ref-tool-approval-backdrop" onClick={onStop} aria-hidden />
				<div className="ref-tool-approval-card ref-mistake-limit-card">
					<h2 id="ref-mistake-limit-title" className="ref-tool-approval-title">
						{title}
					</h2>
					<p className="ref-mistake-limit-body">{body}</p>
					{degraded ? (
						<p className="ref-mistake-limit-notice">
							{t('agent.gateInterrupted', { reason: payload.interruptedReason ?? '' })}
						</p>
					) : payload.interrupted ? (
						// info 恢复态来源标注（审查修复 R2）：重启前挂起的门可续跑，标注来源防误认为新门
						<p className="ref-mistake-limit-notice">{t('agent.gateRestored')}</p>
					) : null}
					<label className="ref-mistake-limit-hint-label" htmlFor="ref-mistake-limit-ta">
						{hintFieldLabel}
					</label>
					<textarea
						id="ref-mistake-limit-ta"
						className="ref-mistake-limit-textarea"
						rows={3}
						value={hint}
						placeholder={hintPlaceholder}
						disabled={degraded}
						onChange={(e) => setHint(e.target.value)}
					/>
					<div className="ref-tool-approval-actions ref-mistake-limit-actions">
						<button
							type="button"
							className="ref-tool-approval-btn ref-tool-approval-btn--deny"
							disabled={degraded}
							onClick={onStop}
						>
							{stopLabel}
						</button>
						<button
							type="button"
							className="ref-tool-approval-btn ref-tool-approval-btn--allow"
							disabled={degraded}
							onClick={onContinue}
						>
							{continueLabel}
						</button>
						<button
							type="button"
							className="ref-tool-approval-btn ref-mistake-limit-btn-hint"
							disabled={degraded || !hint.trim()}
							onClick={() => {
								const t = hint.trim();
								if (!t) return;
								setHint('');
								onSendHint(t);
							}}
						>
							{sendHintLabel}
						</button>
					</div>
				</div>
			</div>
		</YunaScopedPortal>
	);
}
