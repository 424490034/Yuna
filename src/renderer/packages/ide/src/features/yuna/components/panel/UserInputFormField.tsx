/**
 * 结构化提问的单个字段：单行/多行文本、下拉、布尔、数字与选项组，以及字段级错误提示。
 */
import { Input, Select, Switch } from 'antd';
import { useMemo } from 'react';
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
	const isTextarea = question.kind === 'text' || question.kind === 'textarea';
	const isInput = question.kind === 'input';
	const isNumber = question.kind === 'number';
	const isSelect = question.kind === 'select';
	const isBoolean = question.kind === 'boolean';
	const label = question.label || question.question;

	/** 下拉选项（label 即提交值） */
	const selectOptions = useMemo(
		() =>
			question.options.map((option) => ({
				value: option.label,
				label: option.description
					? `${option.label} — ${option.description}`
					: option.label,
			})),
		[question.options],
	);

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
					<p className="ref-user-input-question-text">{label}</p>
					{question.help ? (
						<p className="ref-user-input-field-help">{question.help}</p>
					) : null}
				</div>
			</div>
			{isTextarea ? (
				<Input.TextArea
					className="ref-user-input-textarea"
					value={draft.text}
					disabled={disabled}
					placeholder={question.placeholder || t('agent.userInput.textPlaceholder')}
					autoSize={{ minRows: 3, maxRows: 8 }}
					onChange={(event) => onPatch({ text: event.target.value })}
				/>
			) : isInput ? (
				<Input
					className="ref-user-input-input"
					value={draft.text}
					disabled={disabled}
					placeholder={question.placeholder || t('agent.userInput.textPlaceholder')}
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
			) : isSelect ? (
				<Select
					className="ref-user-input-select"
					value={draft.selected || undefined}
					disabled={disabled}
					placeholder={question.placeholder || t('agent.userInput.selectPlaceholder')}
					options={selectOptions}
					showSearch={selectOptions.length > 6}
					onChange={(next: string) => onPatch({ selected: next })}
				/>
			) : isBoolean ? (
				<div className="ref-user-input-boolean">
					<Switch
						checked={draft.checked}
						disabled={disabled}
						checkedChildren={t('agent.userInput.booleanTrue')}
						unCheckedChildren={t('agent.userInput.booleanFalse')}
						onChange={(checked) => onPatch({ checked })}
					/>
				</div>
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
