/**
 * ask HTML 表单的本地草稿、校验与提交。
 */
import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type MutableRefObject,
} from 'react';
import {
	buildOptionNotes,
	choiceValue,
	fieldError,
	textValue,
} from '../../../../../../../shared/ide/askForm/data';
import type {
	ChoiceField,
	FormField,
	HtmlForm,
	HtmlFormData,
	HtmlFormValue,
	TextField,
} from '../../../../../../../shared/ide/askForm/types';
import type {
	AgentUserInputRequest,
	AgentUserInputSubmission,
} from '../types/agentSessionTypes';

/** 单个字段的草稿 */
export interface AskFieldDraft {
	/** 已选选项下标 */
	checked: number[];
	/** 其他自由输入文本 */
	other: string;
	/** 是否选择了其他 */
	otherActive: boolean;
	/** 文本字段内容 */
	text: string;
	/** 选项备注（键为选项 value） */
	notes: Record<string, string>;
	/** 备注输入是否展开（键为选项 value） */
	noteOpen: Record<string, boolean>;
}

/** 提交回调 */
export type AskSubmitHandler = (
	submission: AgentUserInputSubmission,
) => Promise<void> | void;

/** 表单状态 */
export interface AskFormState {
	/** 字段草稿（键为字段下标） */
	drafts: Record<string, AskFieldDraft>;
	/** 字段错误（键为字段下标） */
	errors: Record<string, string>;
	/** 是否提交中 */
	submitting: boolean;
	/** 字段容器引用 */
	fieldRefs: MutableRefObject<Record<string, HTMLDivElement | null>>;
	/** 更新字段草稿 */
	patchField: (key: string, patch: Partial<AskFieldDraft>) => void;
	/** 切换选项 */
	toggleChoice: (key: string, field: ChoiceField, index: number) => void;
	/** 切换“其他” */
	toggleOther: (key: string, field: ChoiceField) => void;
	/** 写入选项备注 */
	setNote: (key: string, option: string, text: string) => void;
	/** 展开/收起选项备注 */
	toggleNoteOpen: (key: string, option: string) => void;
	/** 提交表单 */
	submit: () => Promise<void>;
	/** 取消表单 */
	cancel: () => Promise<void>;
}

/** 空草稿 */
function emptyDraft(): AskFieldDraft {
	return { checked: [], other: '', otherActive: false, text: '', notes: {}, noteOpen: {} };
}

/** 按字段初始化草稿 */
function draftOf(field: FormField): AskFieldDraft {
	if (field.kind === 'text') {
		return { ...emptyDraft(), text: (field as TextField).value };
	}
	const choice = field as ChoiceField;
	return {
		...emptyDraft(),
		checked: choice.options.flatMap((option, index) => (option.checked ? [index] : [])),
	};
}

/** 构建全部字段草稿 */
function buildDrafts(form: HtmlForm): Record<string, AskFieldDraft> {
	const drafts: Record<string, AskFieldDraft> = {};
	form.fields.forEach((field, index) => {
		drafts[String(index)] = draftOf(field);
	});
	return drafts;
}

/** 计算字段提交值 */
export function fieldValue(
	field: FormField,
	draft: AskFieldDraft,
): HtmlFormValue | undefined {
	if (field.kind === 'text') {
		return textValue(field, draft.text);
	}
	return choiceValue(
		field,
		new Set(draft.checked),
		draft.otherActive ? draft.other : undefined,
	);
}

/** ask 表单状态 hook */
export function useAskFormState(
	request: AgentUserInputRequest,
	onSubmit: AskSubmitHandler,
): AskFormState {
	const [drafts, setDrafts] = useState<Record<string, AskFieldDraft>>(
		() => buildDrafts(request.form),
	);
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [submitting, setSubmitting] = useState(false);
	const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
	const requestIdRef = useRef(request.requestId);
	// info 新一轮 ask 到达时重置草稿与错误，避免上一轮内容串场
	useEffect(() => {
		if (requestIdRef.current === request.requestId) {
			return;
		}
		requestIdRef.current = request.requestId;
		setDrafts(buildDrafts(request.form));
		setErrors({});
		fieldRefs.current = {};
	}, [request.requestId, request.form]);

	/** 更新字段草稿并清除该字段错误 */
	const patchField = useCallback((key: string, patch: Partial<AskFieldDraft>) => {
		setDrafts((prev) => ({
			...prev,
			[key]: { ...(prev[key] ?? emptyDraft()), ...patch },
		}));
		setErrors((prev) => {
			if (!prev[key]) {
				return prev;
			}
			const next = { ...prev };
			delete next[key];
			return next;
		});
	}, []);

	/** 切换选项（单选替换、多选增删） */
	const toggleChoice = useCallback(
		(key: string, field: ChoiceField, index: number) => {
			setDrafts((prev) => {
				const current = prev[key] ?? emptyDraft();
				const checked = field.multi
					? current.checked.includes(index)
						? current.checked.filter((item) => item !== index)
						: [...current.checked, index]
					: [index];
				return {
					...prev,
					[key]: {
						...current,
						checked,
						otherActive: field.multi ? current.otherActive : false,
					},
				};
			});
			setErrors((prev) => removeError(prev, key));
		},
		[],
	);

	/** 切换“其他”输入（单选清空选项、多选保留） */
	const toggleOther = useCallback((key: string, field: ChoiceField) => {
		setDrafts((prev) => {
			const current = prev[key] ?? emptyDraft();
			return {
				...prev,
				[key]: {
					...current,
					otherActive: !current.otherActive,
					checked: field.multi ? current.checked : [],
				},
			};
		});
		setErrors((prev) => removeError(prev, key));
	}, []);

	/** 写入选项备注 */
	const setNote = useCallback((key: string, option: string, text: string) => {
		setDrafts((prev) => {
			const current = prev[key] ?? emptyDraft();
			return {
				...prev,
				[key]: { ...current, notes: { ...current.notes, [option]: text } },
			};
		});
	}, []);

	/** 展开/收起选项备注输入 */
	const toggleNoteOpen = useCallback((key: string, option: string) => {
		setDrafts((prev) => {
			const current = prev[key] ?? emptyDraft();
			return {
				...prev,
				[key]: {
					...current,
					noteOpen: { ...current.noteOpen, [option]: !current.noteOpen[option] },
				},
			};
		});
	}, []);

	/** 聚焦首个错误字段 */
	const focusFirstError = useCallback((next: Record<string, string>) => {
		const firstKey = Object.keys(next)[0];
		const container = firstKey ? fieldRefs.current[firstKey] : null;
		const focusable = container?.querySelector<HTMLElement>(
			'input, textarea, select, button',
		);
		(focusable ?? container)?.focus();
	}, []);

	/** 提交表单：校验通过后回传数据与备注 */
	const submit = useCallback(async () => {
		if (submitting) {
			return;
		}
		const data: HtmlFormData = {};
		for (const [name, value] of request.form.hidden) {
			data[name] = value;
		}
		const notes = new Map<string, string>();
		const nextErrors: Record<string, string> = {};
		request.form.fields.forEach((field, index) => {
			if (!field.name) {
				return;
			}
			const key = String(index);
			const draft = drafts[key] ?? emptyDraft();
			const value = fieldValue(field, draft);
			const error = fieldError(field, value);
			if (error) {
				nextErrors[key] = error;
			}
			if (value !== undefined) {
				data[field.name] = value;
			}
			if (field.kind === 'choice') {
				for (const [option, text] of Object.entries(draft.notes)) {
					if (text.trim()) {
						notes.set(`${field.name}\0${option}`, text);
					}
				}
			}
		});
		if (Object.keys(nextErrors).length > 0) {
			setErrors(nextErrors);
			focusFirstError(nextErrors);
			return;
		}
		setErrors({});
		setSubmitting(true);
		try {
			const optionNotes = buildOptionNotes(request.form, notes);
			await onSubmit({
				data,
				...(optionNotes.length > 0 ? { optionNotes } : {}),
			});
		} finally {
			setSubmitting(false);
		}
	}, [drafts, focusFirstError, onSubmit, request.form, submitting]);

	/** 取消表单：回传取消标记 */
	const cancel = useCallback(async () => {
		if (submitting) {
			return;
		}
		setSubmitting(true);
		try {
			await onSubmit({ data: {}, aborted: true });
		} finally {
			setSubmitting(false);
		}
	}, [onSubmit, submitting]);

	return {
		drafts,
		errors,
		submitting,
		fieldRefs,
		patchField,
		toggleChoice,
		toggleOther,
		setNote,
		toggleNoteOpen,
		submit,
		cancel,
	};
}

/** 移除指定字段错误 */
function removeError(
	errors: Record<string, string>,
	key: string,
): Record<string, string> {
	if (!errors[key]) {
		return errors;
	}
	const next = { ...errors };
	delete next[key];
	return next;
}
