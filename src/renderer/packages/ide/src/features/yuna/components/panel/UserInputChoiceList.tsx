/**
 * 结构化提问的选项列表：单选/多选、自由填写项与每选项备注。
 */
import { useCallback, useMemo, useState } from 'react';
import { Checkbox, Input, Radio } from 'antd';
import { useI18n } from '../../i18n';
import {
	USER_INPUT_OTHER_VALUE,
	type ResolvedUserInputQuestion,
	type UserInputAnswerDraft,
} from '../../utils/userInputForm';

type UserInputChoiceListProps = {
	question: ResolvedUserInputQuestion;
	draft: UserInputAnswerDraft;
	disabled: boolean;
	onPatch: (patch: Partial<UserInputAnswerDraft>) => void;
	onNote: (option: string, text: string) => void;
};

/** 渲染参选选项与备注 */
export function UserInputChoiceList({
	question,
	draft,
	disabled,
	onPatch,
	onNote,
}: UserInputChoiceListProps) {
	const { t } = useI18n();
	// info 备注输入框展开状态
	const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});
	const isMultiple = question.kind === 'multiple';

	/** 多选值切换 */
	const toggleMulti = useCallback(
		(label: string, checked: boolean) => {
			const next = checked
				? [...draft.selectedValues, label]
				: draft.selectedValues.filter((value) => value !== label);
			onPatch({ selectedValues: next });
		},
		[draft.selectedValues, onPatch],
	);

	/** 选项是否选中 */
	const isSelected = useCallback(
		(label: string) =>
			isMultiple ? draft.selectedValues.includes(label) : draft.selected === label,
		[draft.selected, draft.selectedValues, isMultiple],
	);

	/** 选项前字母标识 */
	const letterOf = useMemo(
		() => (offset: number) => String.fromCharCode(65 + offset),
		[],
	);

	/** 切换备注展开状态 */
	const toggleNote = useCallback((option: string) => {
		setOpenNotes((prev) => ({ ...prev, [option]: !prev[option] }));
	}, []);

	/** 选项行渲染 */
	const renderChoice = useCallback(
		(label: string, description: string, offset: number) => {
			const selected = isSelected(label);
			return (
				<div key={label} className="ref-user-input-choice-block">
					<div
						className={`ref-plan-q-opt ref-user-input-choice-row ${selected ? 'is-selected' : ''}`}
					>
						<span className="ref-plan-q-opt-id">{letterOf(offset)}</span>
						{isMultiple ? (
							<Checkbox
								className="ref-user-input-choice-control"
								checked={selected}
								disabled={disabled}
								onChange={(event) => toggleMulti(label, event.target.checked)}
							>
								<span className="ref-user-input-option-copy">
									<span className="ref-plan-q-opt-label">{label}</span>
									{description ? (
										<span className="ref-user-input-option-description">
											{description}
										</span>
									) : null}
								</span>
							</Checkbox>
						) : (
							<Radio
								className="ref-user-input-choice-control"
								checked={selected}
								disabled={disabled}
								onChange={() => onPatch({ selected: label })}
							>
								<span className="ref-user-input-option-copy">
									<span className="ref-plan-q-opt-label">{label}</span>
									{description ? (
										<span className="ref-user-input-option-description">
											{description}
										</span>
									) : null}
								</span>
							</Radio>
						)}
						{question.allowNotes ? (
							<button
								type="button"
								className="ref-user-input-note-toggle"
								disabled={disabled}
								onClick={() => toggleNote(label)}
							>
								{openNotes[label]
									? t('agent.userInput.noteClose')
									: t('agent.userInput.noteLabel')}
							</button>
						) : null}
					</div>
					{question.allowNotes && openNotes[label] ? (
						<Input
							className="ref-user-input-note-input"
							value={draft.notes[label] ?? ''}
							disabled={disabled}
							placeholder={t('agent.userInput.notePlaceholder')}
							onChange={(event) => onNote(label, event.target.value)}
						/>
					) : null}
				</div>
			);
		},
		[
			disabled,
			draft.notes,
			isMultiple,
			isSelected,
			letterOf,
			onNote,
			onPatch,
			openNotes,
			question.allowNotes,
			t,
			toggleMulti,
			toggleNote,
		],
	);

	/** 自由填写项（其他）渲染 */
	const renderOther = useCallback(() => {
		const selected = isMultiple
			? draft.selectedValues.includes(USER_INPUT_OTHER_VALUE)
			: draft.selected === USER_INPUT_OTHER_VALUE;
		const control = isMultiple ? (
			<Checkbox
				className="ref-user-input-choice-control"
				checked={selected}
				disabled={disabled}
				onChange={(event) =>
					toggleMulti(USER_INPUT_OTHER_VALUE, event.target.checked)
				}
			>
				<span className="ref-plan-q-opt-label ref-plan-q-opt-label--other">
					<span className="ref-plan-q-opt-other-prefix">
						{t('agent.userInput.other')}
					</span>
				</span>
			</Checkbox>
		) : (
			<Radio
				className="ref-user-input-choice-control"
				checked={selected}
				disabled={disabled}
				onChange={() => onPatch({ selected: USER_INPUT_OTHER_VALUE })}
			>
				<span className="ref-plan-q-opt-label ref-plan-q-opt-label--other">
					<span className="ref-plan-q-opt-other-prefix">
						{t('agent.userInput.other')}
					</span>
				</span>
			</Radio>
		);
		return (
			<div className="ref-user-input-choice-block">
				<div
					className={`ref-plan-q-opt ref-user-input-choice-row ${selected ? 'is-selected' : ''}`}
				>
					<span className="ref-plan-q-opt-id">{letterOf(question.options.length)}</span>
					{control}
				</div>
				{selected ? (
					<Input
						className="ref-plan-q-custom-input ref-user-input-custom-input"
						value={draft.text}
						disabled={disabled}
						placeholder={t('agent.userInput.customPlaceholder')}
						onChange={(event) => onPatch({ text: event.target.value })}
					/>
				) : null}
			</div>
		);
	}, [
		disabled,
		draft.selected,
		draft.selectedValues,
		draft.text,
		isMultiple,
		letterOf,
		onPatch,
		question.options.length,
		t,
		toggleMulti,
	]);

	return (
		<div className="ref-plan-q-options">
			{question.options.map((option, optionIndex) =>
				renderChoice(option.label, option.description, optionIndex),
			)}
			{question.allowOther ? renderOther() : null}
		</div>
	);
}
