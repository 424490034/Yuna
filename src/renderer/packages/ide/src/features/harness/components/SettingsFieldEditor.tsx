/**
 * 设置字段编辑器：按字段类型渲染输入控件（文本 / 数字 / 下拉 / 开关 / 只读结构预览）
 */
import React from 'react';
import type { SettingsFieldDto } from '../../../../../../../shared/ide/superagent/dto';

/** 单字段编辑器 Props */
export interface SettingsFieldEditorProps {
	/** 字段定义 */
	field: SettingsFieldDto;
	/** 当前草稿值 */
	value: unknown;
	/** 变更回调 */
	onChange: (key: string, next: unknown) => void;
}

/**
 * 单字段编辑器组件。
 */
export const SettingsFieldEditor: React.FC<SettingsFieldEditorProps> = ({ field, value, onChange }) => {
	/** 文本 / 数字输入 */
	if (field.type === 'text' || field.type === 'number') {
		return (
			<label className="harness-field">
				<span className="harness-field-label">
					{field.key}
					{field.panelOnly ? <span className="harness-chip">仅面板</span> : null}
				</span>
				<input
					className="harness-input"
					type={field.type === 'number' ? 'number' : 'text'}
					value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
					disabled={field.panelOnly}
					onChange={(event) => {
						const raw = event.target.value;
						onChange(field.key, field.type === 'number' ? Number(raw) : raw);
					}}
				/>
			</label>
		);
	}

	/** 下拉选择 */
	if (field.type === 'select') {
		const options = field.options ?? [];
		const current = typeof value === 'string' ? value : '';
		return (
			<label className="harness-field">
				<span className="harness-field-label">{field.key}</span>
				<select
					className="harness-input"
					value={current}
					disabled={field.panelOnly}
					onChange={(event) => onChange(field.key, event.target.value)}
				>
					{options.map((option) => (
						<option key={option} value={option}>
							{option}
						</option>
					))}
				</select>
			</label>
		);
	}

	/** 开关 */
	if (field.type === 'switch') {
		const checked = value === true;
		return (
			<label className="harness-field is-inline">
				<span className="harness-field-label">{field.key}</span>
				<button
					type="button"
					className={checked ? 'harness-pill is-active' : 'harness-pill'}
					aria-pressed={checked}
					disabled={field.panelOnly}
					onClick={() => onChange(field.key, !checked)}
				>
					{checked ? '已开启' : '已关闭'}
				</button>
			</label>
		);
	}

	/** 多行文本 / 规则集：以只读 JSON 预览呈现，编辑在后续阶段接入结构化编辑器 */
	return (
		<label className="harness-field">
			<span className="harness-field-label">
				{field.key}
				<span className="harness-chip is-muted">{field.type}</span>
			</span>
			<pre className="harness-json">{JSON.stringify(value, null, 2)}</pre>
		</label>
	);
};
