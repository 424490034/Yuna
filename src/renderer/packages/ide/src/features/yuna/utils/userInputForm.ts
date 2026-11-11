/**
 * 用户输入提问表单的渲染层辅助：复用共享纯逻辑，并把结构化错误翻译成当前语言。
 */
import type { TFunction } from '../i18n/types';
import type {
	UserInputFieldError,
	UserInputOptionNote,
} from '../../../../../../../shared/ide/userInputForm';

/** 重新导出共享纯逻辑，供组件与测试统一引用 */
export * from '../../../../../../../shared/ide/userInputForm';

/** 把字段级错误翻译成可展示文案 */
export function formatUserInputFieldError(
	error: UserInputFieldError,
	t: TFunction,
): string {
	switch (error.code) {
		case 'required':
			return t('agent.userInput.errorRequired');
		case 'notNumber':
			return t('agent.userInput.errorNotNumber');
		case 'min':
			return t('agent.userInput.errorMin', { min: error.min });
		case 'max':
			return t('agent.userInput.errorMax', { max: error.max });
		case 'minLength':
			return t('agent.userInput.errorMinLength', {
				minLength: error.minLength,
			});
		case 'maxLength':
			return t('agent.userInput.errorMaxLength', {
				maxLength: error.maxLength,
			});
		default:
			return '';
	}
}

/** 备注是否已有内容（用于渲染草稿标记） */
export function hasUserInputOptionNote(
	notes: UserInputOptionNote[],
	questionId: string,
	option: string,
): boolean {
	return notes.some(
		(note) => note.questionId === questionId && note.option === option,
	);
}
