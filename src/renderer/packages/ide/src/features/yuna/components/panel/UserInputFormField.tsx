/**
 * 结构化提问的单个字段：单选 / 多选 / 多行文本 / 数字，以及字段级错误提示。
 */
import { Input } from 'antd';
import { useI18n } from '../../i18n';
import type {
	ResolvedUserInputQuestion,
	UserInputAnswerDraft,
} from '../../utils/userInputForm';
import { UserInputChoiceList } from './UserInputChoiceList';

type UserInputFormFieldProps = {
	question: ResolvedUserInputQuestion;
	index: number;
	draft: UserInputAnswerDraft;
	errorText?: string;
	disabled: boolean;
	onPatch: (patch: Partial<UserInputAnswerDraft>) => void;
	onNote: (option: string, text: string) => void;
	registerRef: (node: HTMLDivElement | null) => void;
};

/** 渲染单个字段 */
export function UserInputFormField({
	question,
	index,
	draft,
	errorText,
	disabled,
	onPatch,
	onNote,
	registerRef,
}: UserInputFormFieldProps) {
	const { t } = useI18n();
	const isText = question.kind === 'text';
	const isNumber = question.kind === 'number';

	return (
		<section
			className={`ref-user-input-question ${errorText ? 'has-error' : ''}`}
			ref={registerRef}
			tabIndex={-1}
			aria-invalid={Boolean(errorText)}
		>
			<div className="ref-user-input-question-head">
				<span className="ref-user-input-question-index">{index + 1}</span>
				<div className="ref-user-input-question-copy">
					{question.header ? (
						<div className="ref-user-input-question-header">{question.header}</div>
					) : null}
					<p className="ref-user-input-question-text">{question.question}</p>
				</div>
			</div>
			{isText ? (
				<Input.TextArea
					className="ref-user-input-textarea"
					value={draft.text}
					disabled={disabled}
					placeholder={question.placeholder || t('agent.userInput.textPlaceholder')}
					autoSize={{ minRows: 3, maxRows: 8 }}
					onChange={(event) => onPatch({ text: event.target.value })}
				/>
			) : isNumber ? (
				<Input
					className="ref-user-input-number"
					type="number"
					value={draft.text}
					min={question.validation.min}
					max={question.validation.max}
					disabled={disabled}
					placeholder={question.placeholder || t('agent.userInput.numberPlaceholder')}
					onChange={(event) => onPatch({ text: event.target.value })}
				/>
			) : (
				<UserInputChoiceList
					question={question}
					draft={draft}
					disabled={disabled}
					onPatch={onPatch}
					onNote={onNote}
				/>
			)}
			{errorText ? (
				<div className="ref-user-input-field-error" role="alert">
					{errorText}
				</div>
			) : null}
		</section>
	);
}
