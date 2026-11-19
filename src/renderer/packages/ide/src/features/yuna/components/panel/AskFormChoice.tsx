/**
 * ask 选择题渲染：单选/复选行、长列表下拉与“其他”自由输入。
 */
import type { ChangeEvent } from 'react';
import type { ChoiceField } from '../../../../../../../../shared/ide/askForm/types';
import { useI18n } from '../../i18n';
import { AskFormSpans } from './AskFormSpans';
import type { AskFieldDraft } from '../../hooks/useAskFormState';

type AskFormChoiceProps = {
	/** 选择字段 */
	field: ChoiceField;
	/** 当前草稿 */
	draft: AskFieldDraft;
	/** 是否禁用 */
	disabled: boolean;
	/** 选项切换 */
	onToggleChoice: (index: number) => void;
	/** “其他”切换 */
	onToggleOther: () => void;
	/** 草稿更新 */
	onPatch: (patch: Partial<AskFieldDraft>) => void;
	/** 写入备注 */
	onNote: (option: string, text: string) => void;
	/** 展开/收起备注 */
	onToggleNote: (option: string) => void;
};

/** select 中“其他”哨兵值 */
const OTHER_SELECT_VALUE = '__ask_other__';

/** 选项前缀字母 */
function letterOf(index: number): string {
	return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

/** 渲染选择题 */
export function AskFormChoice({
	field,
	draft,
	disabled,
	onToggleChoice,
	onToggleOther,
	onPatch,
	onNote,
	onToggleNote,
}: AskFormChoiceProps) {
	const { t } = useI18n();
	// info 长列表使用单行下拉，保持与 HTML select 一致
	if (field.select) {
		return (
			<div className="ref-ask-select-wrap">
				<select
					className="ref-ask-select"
					multiple={field.multi}
					value={
						field.multi
							? [
									...draft.checked.map((index) => field.options[index]?.value ?? ''),
									...(draft.otherActive ? [OTHER_SELECT_VALUE] : []),
								]
							: draft.otherActive
								? OTHER_SELECT_VALUE
								: field.options[draft.checked[0] ?? -1]?.value ?? ''
					}
					disabled={disabled}
					aria-label={field.name}
					onChange={(event: ChangeEvent<HTMLSelectElement>) => {
						const values = Array.from(event.currentTarget.selectedOptions).map(
							(option) => option.value,
						);
						if (field.multi) {
							const checked = field.options.flatMap((option, index) =>
								values.includes(option.value) ? [index] : [],
							);
							onPatch({ checked, otherActive: values.includes(OTHER_SELECT_VALUE) });
							return;
						}
						const picked = values[0];
						if (picked === OTHER_SELECT_VALUE) {
							onPatch({ checked: [], otherActive: true });
							return;
						}
						const index = field.options.findIndex((option) => option.value === picked);
						onPatch({ checked: index >= 0 ? [index] : [], otherActive: false });
					}}
				>
					{field.options.map((option, index) => (
						<option key={`${option.value}-${index}`} value={option.value} disabled={option.disabled}>
							{option.label.map((span) => span.text).join('')}
						</option>
					))}
					{field.other ? (
						<option value={OTHER_SELECT_VALUE}>{t('agent.userInput.other')}</option>
					) : null}
				</select>
				{field.other && draft.otherActive ? (
					<input
						className="ref-ask-other-input"
						value={draft.other}
						disabled={disabled}
						placeholder={t('agent.ask.otherPlaceholder')}
						onChange={(event) => onPatch({ other: event.target.value })}
					/>
				) : null}
				{field.options.length > 0 ? (
					<details className="ref-ask-select-notes">
						<summary>{t('agent.ask.optionNotes')}</summary>
						<div className="ref-ask-notes">
							{field.options.map((option, index) => (
								<div key={`${option.value}-note-${index}`} className="ref-ask-note-block">
									<button
										type="button"
										className="ref-ask-note-toggle"
										disabled={disabled}
										onClick={() => onToggleNote(option.value)}
									>
										{draft.noteOpen[option.value]
											? t('agent.ask.noteClose')
											: `${t('agent.ask.note')} · ${option.label.map((span) => span.text).join('')}`}
									</button>
									{draft.noteOpen[option.value] ? (
										<input
											className="ref-ask-note-input"
											value={draft.notes[option.value] ?? ''}
											disabled={disabled}
											placeholder={t('agent.ask.notePlaceholder')}
											onChange={(event) => onNote(option.value, event.target.value)}
										/>
									) : null}
								</div>
							))}
						</div>
					</details>
				) : null}
			</div>
		);
	}

	return (
		<div className="ref-ask-options" role={field.multi ? 'group' : 'radiogroup'}>
			{field.options.map((option, index) => {
				const selected = draft.checked.includes(index);
				return (
					<div
						key={`${option.value}-${index}`}
						className={`ref-ask-option${selected ? ' is-selected' : ''}${option.disabled ? ' is-disabled' : ''}`}
					>
						<label className="ref-ask-option-main">
							<input
								className="ref-ask-option-control"
								type={field.multi ? 'checkbox' : 'radio'}
								name={field.name}
								value={option.value}
								checked={selected}
								disabled={disabled || option.disabled}
								onChange={() => onToggleChoice(index)}
							/>
							<span className="ref-ask-option-marker">{letterOf(index)}</span>
							<span className="ref-ask-option-copy">
								<AskFormSpans spans={option.label} />
							</span>
						</label>
						<button
							type="button"
							className="ref-ask-note-toggle"
							disabled={disabled}
							onClick={() => onToggleNote(option.value)}
						>
							{draft.noteOpen[option.value]
								? t('agent.ask.noteClose')
								: t('agent.ask.note')}
						</button>
						{draft.noteOpen[option.value] ? (
							<input
								className="ref-ask-note-input"
								value={draft.notes[option.value] ?? ''}
								disabled={disabled}
								placeholder={t('agent.ask.notePlaceholder')}
								onChange={(event) => onNote(option.value, event.target.value)}
							/>
						) : null}
					</div>
				);
			})}
			{field.other ? (
				<div className={`ref-ask-option ref-ask-option--other${draft.otherActive ? ' is-selected' : ''}`}>
					<label className="ref-ask-option-main">
						<input
							className="ref-ask-option-control"
							type={field.multi ? 'checkbox' : 'radio'}
							name={field.name}
							checked={draft.otherActive}
							disabled={disabled}
							onChange={onToggleOther}
						/>
						<span className="ref-ask-option-marker">?</span>
						<span className="ref-ask-option-copy">{t('agent.userInput.other')}</span>
					</label>
					<input
						className="ref-ask-other-input"
						value={draft.other}
						disabled={disabled || !draft.otherActive}
						placeholder={t('agent.ask.otherPlaceholder')}
						onChange={(event) => onPatch({ other: event.target.value })}
					/>
				</div>
			) : null}
		</div>
	);
}
