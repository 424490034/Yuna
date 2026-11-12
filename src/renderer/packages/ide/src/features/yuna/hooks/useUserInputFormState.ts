/**
 * 结构化提问表单状态：草稿、字段错误、提交与首个错误聚焦。
 */
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type MutableRefObject,
} from 'react';
import type {
	AgentUserInputRequest,
	AgentUserInputSubmission,
} from '../types/agentSessionTypes';
import {
	buildUserInputAnswers,
	buildUserInputOptionNotes,
	createUserInputAnswerDraft,
	createUserInputAnswerDraftFor,
	resolveUserInputQuestions,
	validateUserInputForm,
	type UserInputAnswerDraft,
	type UserInputFieldError,
} from '../utils/userInputForm';

/** 提交回调类型 */
export type UserInputSubmitHandler = (
	submission: AgentUserInputSubmission,
) => Promise<void> | void;

/** 表单状态与操作 */
export interface UserInputFormState {
	questions: ReturnType<typeof resolveUserInputQuestions>;
	drafts: Record<string, UserInputAnswerDraft>;
	errors: Record<string, UserInputFieldError>;
	submitting: boolean;
	fieldRefs: MutableRefObject<Record<string, HTMLDivElement | null>>;
	patchDraft: (questionId: string, patch: Partial<UserInputAnswerDraft>) => void;
	setNote: (questionId: string, option: string, text: string) => void;
	submit: () => Promise<void>;
}

/** 由请求构建初始草稿 */
function buildInitialDrafts(
	questions: ReturnType<typeof resolveUserInputQuestions>,
): Record<string, UserInputAnswerDraft> {
	const drafts: Record<string, UserInputAnswerDraft> = {};
	for (const question of questions) {
		drafts[question.id] = createUserInputAnswerDraftFor(question);
	}
	return drafts;
}

/** 结构化提问表单状态 hook */
export function useUserInputFormState(
	request: AgentUserInputRequest,
	onSubmit: UserInputSubmitHandler,
): UserInputFormState {
	const questions = useMemo(
		() => resolveUserInputQuestions(request.questions),
		[request.questions],
	);
	const [drafts, setDrafts] = useState<Record<string, UserInputAnswerDraft>>(
		() => buildInitialDrafts(questions),
	);
	const [errors, setErrors] = useState<Record<string, UserInputFieldError>>({});
	const [submitting, setSubmitting] = useState(false);
	const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
	// info 请求 id 变化时重置草稿与错误，避免上一轮的填写内容串题
	const requestIdRef = useRef(request.requestId);
	useEffect(() => {
		if (requestIdRef.current === request.requestId) {
			return;
		}
		requestIdRef.current = request.requestId;
		setDrafts(buildInitialDrafts(questions));
		setErrors({});
		fieldRefs.current = {};
	}, [request.requestId, questions]);

	/** 更新某题草稿并清除该题旧错误 */
	const patchDraft = useCallback(
		(questionId: string, patch: Partial<UserInputAnswerDraft>) => {
			setDrafts((prev) => {
				const current = prev[questionId] ?? createUserInputAnswerDraft();
				return { ...prev, [questionId]: { ...current, ...patch } };
			});
			setErrors((prev) => {
				if (!prev[questionId]) {
					return prev;
				}
				const next = { ...prev };
				delete next[questionId];
				return next;
			});
		},
		[],
	);

	/** 更新某选项备注 */
	const setNote = useCallback(
		(questionId: string, option: string, text: string) => {
			setDrafts((prev) => {
				const current = prev[questionId] ?? createUserInputAnswerDraft();
				return {
					...prev,
					[questionId]: {
						...current,
						notes: { ...current.notes, [option]: text },
					},
				};
			});
		},
		[],
	);

	/** 提交：先做字段级校验，未通过时聚焦首个错误项 */
	const submit = useCallback(async () => {
		if (submitting) {
			return;
		}
		const answers = buildUserInputAnswers(questions, drafts);
		const optionNotes = buildUserInputOptionNotes(questions, drafts);
		const formErrors = validateUserInputForm(questions, answers);
		if (formErrors.length > 0) {
			const nextErrors: Record<string, UserInputFieldError> = {};
			for (const item of formErrors) {
				nextErrors[item.questionId] = item.error;
			}
			setErrors(nextErrors);
			const firstId = formErrors[0]?.questionId;
			if (firstId) {
				// info 优先聚焦字段内首个可交互控件，退化到字段容器
				const field = fieldRefs.current[firstId];
				const focusable = field?.querySelector<HTMLElement>(
					'input, textarea, select, button',
				);
				(focusable ?? field)?.focus();
			}
			return;
		}
		setErrors({});
		setSubmitting(true);
		try {
			await onSubmit({
				answers,
				...(optionNotes.length > 0 ? { optionNotes } : {}),
			});
		} finally {
			setSubmitting(false);
		}
	}, [drafts, onSubmit, questions, submitting]);

	return {
		questions,
		drafts,
		errors,
		submitting,
		fieldRefs,
		patchDraft,
		setNote,
		submit,
	};
}
