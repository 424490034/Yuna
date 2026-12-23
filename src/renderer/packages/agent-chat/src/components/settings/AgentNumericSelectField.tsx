/**
 * 智能体行为设置的下拉选择型数值字段。
 *
 * 选择档位经校验后才向上提交，字段右侧提供恢复默认图标按钮；
 * 样式复用 yuna 共享设置类。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { VoidSelect, type VoidSelectOption } from '../common/VoidSelect';
import {
	resolveAgentNumericFieldValue,
	validateAgentNumericValue,
	type AgentNumericFieldSpec,
	type AgentNumericValidationError,
} from '../../utils/agentNumericFieldValidation';
import { AgentNumericResetButton } from './AgentNumericResetButton';
import { numericErrorMessage } from './agentNumericFieldMessages';

/** 下拉选择型数值字段入参 */
export interface AgentNumericSelectFieldProps {
	/** 字段标签 */
	label: string;
	/** 字段说明 */
	description?: string;
	/** 字段约束 */
	spec: AgentNumericFieldSpec;
	/** 当前配置值 */
	value: number | undefined;
	/** 可选档位 */
	options: VoidSelectOption[];
	/** 校验通过后的提交回调 */
	onCommit: (next: number | undefined) => void;
	/** 选择器 aria-label（默认取 label） */
	ariaLabel?: string;
	/** 外层 label 类名 */
	className?: string;
	/** 说明文案类名 */
	descClassName?: string;
	/** 恢复默认时是否清空为未设置态 */
	resetToUnset?: boolean;
	/** 配置值到选项 value 的映射（默认数字转字符串） */
	resolveOptionValue?: (value: number | undefined) => string;
	/** 选项 value 到数值的解析；返回 undefined 表示「未设置」档位 */
	parseOptionValue?: (raw: string) => number | undefined;
}

/** 下拉选择型数值字段 */
export function AgentNumericSelectField({
	label,
	description,
	spec,
	value,
	options,
	onCommit,
	ariaLabel,
	className,
	descClassName,
	resetToUnset = false,
	resolveOptionValue,
	parseOptionValue,
}: AgentNumericSelectFieldProps) {
	const { t } = useI18n();
	const resolved = useMemo(() => resolveAgentNumericFieldValue(value, spec), [value, spec]);
	const storedError = useMemo<AgentNumericValidationError | null>(() => {
		if (value === undefined || value === null) {
			return null;
		}
		const result = validateAgentNumericValue(value, spec);
		return result.ok ? null : result.error ?? 'not-number';
	}, [value, spec]);
	const [error, setError] = useState<AgentNumericValidationError | null>(storedError);
	const selectedValue = resolveOptionValue ? resolveOptionValue(value) : String(resolved.value);

	/** 外部配置变化时同步错误态 */
	useEffect(() => {
		setError(storedError);
	}, [storedError]);

	/** 提交已解析数值：通过校验才向上写入 */
	const commitNumeric = useCallback(
		(raw: unknown) => {
			const result = validateAgentNumericValue(raw, spec);
			if (result.ok && result.value !== undefined) {
				setError(null);
				onCommit(result.value);
				return;
			}
			setError(result.error ?? 'not-number');
		},
		[onCommit, spec],
	);

	/** 选择变更：未设置档位直接提交 undefined，其余走数值校验 */
	const handleSelect = useCallback(
		(raw: string) => {
			if (parseOptionValue) {
				const parsed = parseOptionValue(raw);
				if (parsed === undefined) {
					setError(null);
					onCommit(undefined);
					return;
				}
				commitNumeric(parsed);
				return;
			}
			commitNumeric(raw);
		},
		[commitNumeric, onCommit, parseOptionValue],
	);

	/** 恢复默认：清空错误并提交默认值 */
	const handleReset = useCallback(() => {
		setError(null);
		onCommit(resetToUnset ? undefined : spec.defaultValue);
	}, [onCommit, resetToUnset, spec.defaultValue]);

	const errorText = error ? numericErrorMessage(t, error, spec) : null;

	return (
		<label className={className ?? 'ref-settings-field ref-settings-field--compact'}>
			<span>{label}</span>
			{description ? (
				<p className={descClassName ?? 'ref-settings-agent-card-desc'}>{description}</p>
			) : null}
			<div className="ref-settings-a-numeric-control">
				<VoidSelect
					ariaLabel={ariaLabel ?? label}
					value={selectedValue}
					onChange={handleSelect}
					options={options}
				/>
				<AgentNumericResetButton fieldLabel={label} onClick={handleReset} />
			</div>
			{errorText ? (
				<p className="ref-settings-a-numeric-error" role="alert">
					{errorText}
				</p>
			) : null}
		</label>
	);
}
