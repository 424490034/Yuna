import { Button } from 'antd';
import type { AgentUserInputRequest } from '../../types/agentSessionTypes';
import { useI18n } from '../../i18n';
import {
	useUserInputFormState,
	type UserInputSubmitHandler,
} from '../../hooks/useUserInputFormState';
import {
	createUserInputAnswerDraft,
	formatUserInputFieldError,
} from '../../utils/userInputForm';
import { UserInputFormField } from './UserInputFormField';

type FormProps = {
	request: AgentUserInputRequest;
	onSubmit: UserInputSubmitHandler;
	compact?: boolean;
	submitLabel: string;
	title: string;
};

/** 结构化提问表单主体 */
function RequestUserInputForm({
	request,
	onSubmit,
	compact = false,
	submitLabel,
	title,
}: FormProps) {
	const { t } = useI18n();
	const form = useUserInputFormState(request, onSubmit);
	// info 降级灰态（快照损坏/上下文缺失）：禁用提交并展示原因提示
	const degraded = Boolean(request.interruptedReason);
	const disabled = degraded || form.submitting;

	return (
		<div
			className={`ref-user-input-shell ${compact ? 'ref-user-input-shell--compact' : ''}`}
		>
			<div className="ref-user-input-head">
				<div className="ref-user-input-head-main">
					<span className="ref-plan-q-title">{title}</span>
					<strong className="ref-user-input-agent">{request.agentTitle}</strong>
				</div>
			</div>
			<div className="ref-user-input-body">
				{request.interruptedReason ? (
					<p className="ref-plan-q-notice">
						{t('agent.gateInterrupted', { reason: request.interruptedReason })}
					</p>
				) : request.interrupted ? (
					// info 恢复态来源标注：重启前挂起的门可续跑，标注来源防误认为新门
					<p className="ref-plan-q-notice">{t('agent.gateRestored')}</p>
				) : null}
				{form.questions.map((question, index) => {
					const fieldError = form.errors[question.id];
					return (
						<UserInputFormField
							key={question.id}
							question={question}
							index={index}
							draft={form.drafts[question.id] ?? createUserInputAnswerDraft()}
							errorText={
								fieldError ? formatUserInputFieldError(fieldError, t) : undefined
							}
							disabled={disabled}
							onPatch={(patch) => form.patchDraft(question.id, patch)}
							onNote={(option, text) => form.setNote(question.id, option, text)}
							registerRef={(node) => {
								form.fieldRefs.current[question.id] = node;
							}}
						/>
					);
				})}
			</div>
			<div className="ref-plan-q-foot">
				<Button
					type="primary"
					className="ref-plan-q-btn ref-plan-q-btn--primary"
					disabled={disabled}
					loading={form.submitting}
					onClick={() => void form.submit()}
				>
					{submitLabel}
				</Button>
			</div>
		</div>
	);
}

type DialogProps = {
	request: AgentUserInputRequest;
	onSubmit: UserInputSubmitHandler;
};

/** 结构化提问弹窗 */
export function UserInputRequestDialog({ request, onSubmit }: DialogProps) {
	const { t } = useI18n();
	return (
		<div className="ref-plan-q" role="dialog" aria-label={t('agent.userInput.dialogAria')}>
			<RequestUserInputForm
				request={request}
				onSubmit={onSubmit}
				submitLabel={t('common.continue')}
				title={t('agent.userInput.dialogTitle')}
			/>
		</div>
	);
}

type InlineProps = {
	request: AgentUserInputRequest;
	onSubmit: UserInputSubmitHandler;
};

/** 结构化提问内联卡 */
export function UserInputRequestInlineCard({ request, onSubmit }: InlineProps) {
	const { t } = useI18n();
	return (
		<div className="ref-agent-session-user-input">
			<RequestUserInputForm
				request={request}
				onSubmit={onSubmit}
				compact={true}
				submitLabel={t('common.continue')}
				title={t('agent.userInput.inlineTitle')}
			/>
		</div>
	);
}
