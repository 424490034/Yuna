/**
 * ask 表单对话框：展示模型提交的 HTML 表单并回传数据。
 */
import { Button } from 'antd';
import { useI18n } from '../../i18n';
import { useAskFormState, type AskSubmitHandler } from '../../hooks/useAskFormState';
import { buildAskQuestionText, useAskQuestionSpeech } from '../../hooks/useAskQuestionSpeech';
import type { AgentUserInputRequest } from '../../types/agentSessionTypes';
import { AskFormBody } from './AskFormBody';

type AskFormDialogProps = {
	/** ask 请求 */
	request: AgentUserInputRequest;
	/** 提交回调 */
	onSubmit: AskSubmitHandler;
	/** 是否朗读问题（默认关闭） */
	askReadAloud?: boolean;
};

/** ask 表单对话框 */
export function AskFormDialog({ request, onSubmit, askReadAloud = false }: AskFormDialogProps) {
	const { t } = useI18n();
	// info 旧快照或损坏记录缺少解析后的表单：禁用输入并提示，不再渲染表单主体
	const hasForm = Array.isArray(request.form?.fields);
	const safeRequest = hasForm
		? request
		: { ...request, form: { sections: [], fields: [], hidden: [] } };
	const form = useAskFormState(safeRequest, onSubmit);
	useAskQuestionSpeech(request, askReadAloud);
	const degraded = Boolean(request.interruptedReason) || !hasForm;
	const disabled = degraded || form.submitting;

	return (
		<div
			className="ref-plan-q ref-ask-form"
			data-ask-read-aloud={askReadAloud ? '1' : '0'}
			data-ask-speech-len={buildAskQuestionText(request).length}
			role="dialog"
			aria-label={t('agent.ask.dialogAria')}
		>
			<div className="ref-plan-q-head">
				<div className="ref-user-input-head-main">
					<span className="ref-plan-q-title">{t('agent.ask.title')}</span>
					<strong className="ref-user-input-agent">{request.agentTitle}</strong>
				</div>
			</div>
			<div className="ref-plan-q-body ref-ask-form-body">
				{request.interruptedReason ? (
					<p className="ref-plan-q-notice">
						{t('agent.gateInterrupted', { reason: request.interruptedReason })}
					</p>
				) : request.interrupted ? (
					<p className="ref-plan-q-notice">{t('agent.gateRestored')}</p>
				) : null}
				{hasForm ? (
					<AskFormBody form={request.form} state={form} disabled={disabled} />
				) : (
					<p className="ref-plan-q-notice">{t('agent.ask.missingForm')}</p>
				)}
			</div>
			<div className="ref-plan-q-foot ref-ask-form-foot">
				<Button
					autoInsertSpace={false}
					className="ref-plan-q-btn ref-plan-q-btn--ghost"
					disabled={disabled}
					onClick={() => void form.cancel()}
				>
					{t('common.cancel')}
				</Button>
				<Button
					autoInsertSpace={false}
					type="primary"
					className="ref-plan-q-btn ref-plan-q-btn--primary"
					disabled={disabled}
					loading={form.submitting}
					onClick={() => void form.submit()}
				>
					{t('agent.ask.submit')}
				</Button>
			</div>
		</div>
	);
}
