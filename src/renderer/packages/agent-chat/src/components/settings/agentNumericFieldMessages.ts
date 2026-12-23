/**
 * 数值字段校验错误文案映射。
 */

import type { TFunction } from '../../i18n';
import type {
	AgentNumericFieldSpec,
	AgentNumericValidationError,
} from '../../utils/agentNumericFieldValidation';

/** 把校验失败原因翻译为内联提示文案 */
export function numericErrorMessage(
	t: TFunction,
	error: AgentNumericValidationError,
	spec: AgentNumericFieldSpec,
): string {
	if (error === 'empty' || error === 'not-number') {
		return t('agentSettings.numericFieldInvalid');
	}
	if (error === 'not-integer') {
		return t('agentSettings.numericFieldInteger', { min: spec.min, max: spec.max });
	}
	return t('agentSettings.numericFieldRange', { min: spec.min, max: spec.max });
}
