/**
 * 筛选 Pills：一组互斥筛选项
 */
import React, { useCallback } from 'react';

/** 单个筛选项 */
export interface PillOption<T extends string> {
	/** 值 */
	value: T;
	/** 展示文案 */
	label: string;
	/** 计数（可选） */
	count?: number;
}

/** 筛选 Pills Props */
export interface FilterPillsProps<T extends string> {
	/** 可选项 */
	options: ReadonlyArray<PillOption<T>>;
	/** 当前选中值 */
	value: T;
	/** 切换回调 */
	onChange: (value: T) => void;
	/** 无障碍标签 */
	ariaLabel: string;
}

/**
 * 筛选 Pills 组件（单选）。
 */
export function FilterPills<T extends string>({
	options,
	value,
	onChange,
	ariaLabel,
}: FilterPillsProps<T>): React.ReactElement {
	/** 点击某一项 */
	const handleClick = useCallback(
		(next: T) => () => {
			onChange(next);
		},
		[onChange],
	);

	return (
		<div className="harness-pills" role="tablist" aria-label={ariaLabel}>
			{options.map((option) => {
				const active = option.value === value;
				return (
					<button
						key={option.value}
						type="button"
						role="tab"
						aria-selected={active}
						className={active ? 'harness-pill is-active' : 'harness-pill'}
						onClick={handleClick(option.value)}
					>
						{option.label}
						{typeof option.count === 'number' ? (
							<span className="harness-pill-count">{option.count}</span>
						) : null}
					</button>
				);
			})}
		</div>
	);
}

