/**
 * ask 表单单个字段：选择控件或文本控件，含必填提示与错误展示。
 */
import type { ChoiceField, FormField, TextField } from '../../../../../../../../shared/ide/askForm/types';
import { useI18n } from '../../i18n';
import type { AskFieldDraft } from '../../hooks/useAskFormState';
import { AskFormChoice } from './AskFormChoice';
import { AskFormSpans } from './AskFormSpans';

type AskFormFieldProps = {
	/** 字段 */
	field: FormField;
	/** 草稿 */
	draft: AskFieldDraft;
	/** 错误文案 */
	error?: string;
	/** 是否禁用 */
	disabled: boolean;
	/** 草稿更新 */
	onPatch: (patch: Partial<AskFieldDraft>) => void;
	/** 选项切换 */
	onToggleChoice: (field: ChoiceField, index: number) => void;
	/** “其他”切换 */
	onToggleOther: (field: ChoiceField) => void;
	/** 写入备注 */
	onNote: (option: string, text: string) => void;
	/** 展开/收起备注 */
	onToggleNote: (option: string) => void;
	/** 注册字段容器 */
	registerRef: (node: HTMLDivElement | null) => void;
};

/** 渲染文本输入 */
function TextControl({
	field,
	value,
	disabled,
	onChange,
}: {
	field: TextField;
	value: string;
	disabled: boolean;
	onChange: (value: string) => void;
}) {
	const { t } = useI18n();
	if (field.multiline) {
		return (
			<textarea
				className="ref-ask-textarea"
				value={value}
				rows={field.rows}
				disabled={disabled}
				placeholder={field.placeholder || t('agent.userInput.textPlaceholder')}
				minLength={field.minLength}
				maxLength={field.maxLength}
				onChange={(event) => onChange(event.target.value)}
			/>
		);
	}
	return (
		<input
			className="ref-ask-input"
			type={field.type || 'text'}
			value={value}
			disabled={disabled}
			placeholder={field.placeholder}
			min={field.min}
			max={field.max}
			pattern={field.pattern}
			minLength={field.minLength}
			maxLength={field.maxLength}
			onChange={(event) => onChange(event.target.value)}
		/>
	);
}

/** 渲染单个字段 */
export function AskFormField({
	field,
	draft,
	error,
	disabled,
	onPatch,
	onToggleChoice,
	onToggleOther,
	onNote,
	onToggleNote,
	registerRef,
}: AskFormFieldProps) {
	const { t } = useI18n();
	const label = field.label.length > 0 ? <AskFormSpans spans={field.label} /> : null;
	return (
		<div
			className={`ref-ask-field${error ? ' has-error' : ''}`}
			ref={registerRef}
			aria-invalid={Boolean(error)}
		>
			{label ? (
				<div className="ref-ask-field-label">
					{label}
					{field.required ? <span className="ref-ask-required">{t('agent.ask.required')}</span> : null}
				</div>
			) : field.required ? (
				<div className="ref-ask-field-label">
					<span className="ref-ask-required">{t('agent.ask.required')}</span>
				</div>
			) : null}
			{field.kind === 'choice' ? (
				<AskFormChoice
					field={field}
					draft={draft}
					disabled={disabled}
					onToggleChoice={(index) => onToggleChoice(field, index)}
					onToggleOther={() => onToggleOther(field)}
					onPatch={onPatch}
					onNote={onNote}
					onToggleNote={onToggleNote}
				/>
			) : (
				<TextControl
					field={field}
					value={draft.text}
					disabled={disabled}
					onChange={(text) => onPatch({ text })}
				/>
			)}
			{error ? (
				<div className="ref-ask-error" role="alert">
					{error}
				</div>
			) : null}
		</div>
	);
}
