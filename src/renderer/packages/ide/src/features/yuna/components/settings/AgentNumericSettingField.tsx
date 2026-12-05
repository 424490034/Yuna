/**
 * 智能体行为设置的文本输入型数值字段。
 *
 * 非法输入内联提示且不向上提交，字段右侧提供恢复默认图标按钮；
 * 样式复用 yuna 共享设置类。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useI18n } from '../../i18n';
import {
	resolveAgentNumericFieldValue,
	validateAgentNumericInput,
	validateAgentNumericValue,
	type AgentNumericFieldSpec,
	type AgentNumericValidationError,
} from '../../utils/agentNumericFieldValidation';
import { AgentNumericResetButton } from './AgentNumericResetButton';
import { numericErrorMessage } from './agentNumericFieldMessages';

/** 文本输入型数值字段入参 */
export interface AgentNumericInputFieldProps {
	/** 字段标签 */
	label: string;
	/** 字段说明 */
	description?: string;
	/** 字段约束 */
	spec: AgentNumericFieldSpec;
	/** 当前配置值 */
	value: number | undefined;
	/** 校验通过后的提交回调；恢复默认且 resetToUnset 时传 undefined */
	onCommit: (next: number | undefined) => void;
	/** 输入框 aria-label（默认取 label） */
	ariaLabel?: string;
	/** 外层 label 类名 */
	className?: string;
	/** 输入框类名 */
	inputClassName?: string;
	/** 说明文案类名 */
	descClassName?: string;
	/** 说明文案位置 */
	descriptionPlacement?: 'before' | 'after';
	/** 恢复默认时是否清空为未设置态 */
	resetToUnset?: boolean;
}

/** 文本输入型数值字段 */
export function AgentNumericInputField({
	label,
	description,
	spec,
	value,
	onCommit,
	ariaLabel,
	className,
	inputClassName,
	descClassName,
	descriptionPlacement = 'before',
	resetToUnset = false,
}: AgentNumericInputFieldProps) {
	const { t } = useI18n();
	const resolved = useMemo(() => resolveAgentNumericFieldValue(value, spec), [value, spec]);
	const storedError = useMemo<AgentNumericValidationError | null>(() => {
		if (value === undefined || value === null) {
			return null;
		}
		const result = validateAgentNumericValue(value, spec);
		return result.ok ? null : result.error ?? 'not-number';
	}, [value, spec]);
	const [draft, setDraft] = useState<string>(() => String(resolved.value));
	const [error, setError] = useState<AgentNumericValidationError | null>(storedError);

	/** 外部配置变化时同步草稿与错误态 */
	useEffect(() => {
		setDraft(String(resolved.value));
		setError(storedError);
	}, [resolved.value, storedError]);

	/** 输入变更：合法即提交，非法只留草稿并提示 */
	const handleChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = event.target.value;
			setDraft(raw);
			const result = validateAgentNumericInput(raw, spec);
			if (result.ok && result.value !== undefined) {
				setError(null);
				onCommit(result.value);
				return;
			}
			setError(result.error ?? 'not-number');
		},
		[onCommit, spec],
	);

	/** 恢复默认：清空错误并提交默认值 */
	const handleReset = useCallback(() => {
		setDraft(String(spec.defaultValue));
		setError(null);
		onCommit(resetToUnset ? undefined : spec.defaultValue);
	}, [onCommit, resetToUnset, spec.defaultValue]);

	const errorText = error ? numericErrorMessage(t, error, spec) : null;
	const descriptionNode = description ? (
		<p className={descClassName ?? 'ref-settings-agent-card-desc'}>{description}</p>
	) : null;

	return (
		<label className={className ?? 'ref-settings-field ref-settings-field--compact'}>
			<span>{label}</span>
			{descriptionPlacement === 'before' ? descriptionNode : null}
			<div className="ref-settings-a-numeric-control">
				<input
					type="number"
					min={spec.min}
					max={spec.max}
					step={spec.integer ? 1 : 'any'}
					className={inputClassName}
					aria-label={ariaLabel ?? label}
					aria-invalid={error !== null}
					value={draft}
					onChange={handleChange}
				/>
				<AgentNumericResetButton fieldLabel={label} onClick={handleReset} />
			</div>
			{descriptionPlacement === 'after' ? descriptionNode : null}
			{errorText ? (
				<p className="ref-settings-a-numeric-error" role="alert">
					{errorText}
				</p>
			) : null}
		</label>
	);
}
