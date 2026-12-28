/**
 * ExtensionConfigObjectEditor — VS Code 口径的对象/数组配置结构化编辑器。
 *
 * 按 JSON Schema 子集（type + properties / items + enum）渲染：
 * - 对象：逐属性渲染对应控件（递归嵌套，深度封顶）；
 * - 数组：行编辑 + 增删行，item 类型按 schema.items 推导，item 声明 enum 时用下拉；
 * - 超出能力范围（深度超限/无 items 声明等）回落只读 JSON 文本域，不静默丢数据。
 */
import { useCallback } from 'react';
import type { ReactElement } from 'react';
import type { ExtConfigurationScalar } from '../../extensions/extensionsClient';
import {
	configurationFieldOf,
	fallbackConfigurationValue,
	readConfigurationDefault,
} from '../../extensions/extConfigurationFields';
import type { ExtConfigurationField } from '../../extensions/extConfigurationFields';

/** 递归深度上限（超出回落只读 JSON，防失控嵌套） */
const MAX_DEPTH = 4;

/** 编辑器 Props */
interface ExtensionConfigObjectEditorProps {
	/** 属性 schema（JSON Schema 子集） */
	schema: unknown;
	/** 当前值 */
	value: ExtConfigurationScalar;
	/** 值变更回调 */
	onChange: (value: ExtConfigurationScalar) => void;
	/** 只读 JSON 的展示文案 */
	readonlyJsonText: string;
	/** 超限/回落提示文案 */
	fallbackHint: string;
	/** 渲染标量控件的回调（标量控件由卡片统一提供，编辑器只负责结构） */
	renderScalarControl: (
		field: ExtConfigurationField,
		value: ExtConfigurationScalar,
		onChange: (value: ExtConfigurationScalar) => void
	) => ReactElement;
}

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判定值是否为合法 JSON 标量（与落盘口径一致） */
function isScalar(value: unknown): value is ExtConfigurationScalar {
	if (typeof value === 'boolean' || typeof value === 'string' || typeof value === 'number' || value === null) {
		return true;
	}
	if (Array.isArray(value)) {
		return value.every(isScalar);
	}
	if (isRecord(value)) {
		return Object.values(value).every(isScalar);
	}
	return false;
}

/** 从 schema 读取对象属性声明（properties） */
function readProperties(schema: unknown): Record<string, unknown> | null {
	if (!isRecord(schema)) {
		return null;
	}
	const field = configurationFieldOf(schema);
	if (
		field.kind !== 'unsupported' ||
		field.reason !== 'object' ||
		!isRecord(schema.properties)
	) {
		return null;
	}
	return schema.properties;
}

/** 从 schema 读取数组 item 声明（items） */
function readItems(schema: unknown): unknown {
	const field = configurationFieldOf(schema);
	if (isRecord(schema) && field.kind === 'unsupported' && field.reason === 'array') {
		return schema.items ?? null;
	}
	return null;
}

/** Props（行组件） */
interface ItemRowProps {
	/** 行值 */
	value: ExtConfigurationScalar;
	/** 行控件种类 */
	field: ExtConfigurationField;
	/** 值变更 */
	onChange: (value: ExtConfigurationScalar) => void;
	/** 删除本行 */
	onRemove: () => void;
	/** 删除按钮文案 */
	removeText: string;
	/** 标量控件渲染回调 */
	renderScalarControl: ExtensionConfigObjectEditorProps['renderScalarControl'];
	/** 数组项 schema（结构化项用于递归编辑） */
	itemSchema: unknown;
	/** 只读 JSON 回退文本 */
	readonlyJsonText: string;
	/** 复杂结构回退提示 */
	fallbackHint: string;
}

/** 数组单行（标量控件 + 删除按钮） */
function ItemRow({
	value,
	field,
	onChange,
	onRemove,
	removeText,
	renderScalarControl,
	itemSchema,
	readonlyJsonText,
	fallbackHint,
}: ItemRowProps) {
	/** 删除按钮点击（不冒泡触发行内控件） */
	const handleRemove = useCallback(() => onRemove(), [onRemove]);
	return (
		<div className="ref-extcfg-array-row">
			{field.kind === 'unsupported' && (field.reason === 'object' || field.reason === 'array') ? (
				<ExtensionConfigObjectEditor
					schema={itemSchema}
					value={value}
					onChange={onChange}
					readonlyJsonText={readonlyJsonText}
					fallbackHint={fallbackHint}
					renderScalarControl={renderScalarControl}
				/>
			) : (
				renderScalarControl(field, value, onChange)
			)}
			<button type="button" className="ref-extcfg-array-remove" onClick={handleRemove} aria-label={removeText}>
				×
			</button>
		</div>
	);
}

/** 结构化编辑器组件 */
export function ExtensionConfigObjectEditor({
	schema,
	value,
	onChange,
	readonlyJsonText,
	fallbackHint,
	renderScalarControl,
}: ExtensionConfigObjectEditorProps) {
	// info 回落判定：当前值不是合法 JSON 值，或超深度上限时，只读展示
	if (depthOf(value) > MAX_DEPTH || !isScalar(value)) {
		return (
			<div className="ref-extcfg-fallback">
				<span className="ref-extcfg-fallback-hint">{fallbackHint}</span>
				<pre className="ref-extcfg-readonly-json">{readonlyJsonText}</pre>
			</div>
		);
	}

	// info 标量叶子直接交给统一标量控件，避免把子属性值渲染成只读 JSON
	const field = configurationFieldOf(schema);
	if (field.kind !== 'unsupported') {
		return <>{renderScalarControl(field, value, onChange)}</>;
	}

	// info 对象形态：逐属性递归渲染
	const properties = readProperties(schema);
	if (properties) {
		const record = (isRecord(value) ? value : {}) as Record<string, ExtConfigurationScalar>;
		return (
			<div className="ref-extcfg-object">
				{Object.entries(properties).map(([key, childSchema]) => {
					/** 子属性值变更（保持其余属性不动） */
					const handleChild = (childValue: ExtConfigurationScalar) =>
						onChange({ ...record, [key]: childValue });
					return (
						<div key={key} className="ref-extcfg-object-row">
							<span className="ref-extcfg-object-key">{key}</span>
							<ExtensionConfigObjectEditor
								schema={childSchema}
								value={record[key] !== undefined ? record[key] : fallbackConfigurationValue(childSchema)}
								onChange={handleChild}
								readonlyJsonText={readonlyJsonText}
								fallbackHint={fallbackHint}
								renderScalarControl={renderScalarControl}
							/>
						</div>
					);
				})}
			</div>
		);
	}

	// info 数组形态：行编辑 + 增删行
	const items = readItems(schema);
	if (items) {
		const list = Array.isArray(value) ? value : [];
		const itemField = configurationFieldOf(items);
		/** 追加一行（按 item 控件种类给空值） */
		const handleAppend = () => {
			const declaredDefault = readConfigurationDefault(items);
			const blank =
				declaredDefault !== undefined
					? declaredDefault
					: itemField.kind === 'boolean'
						? false
						: itemField.kind === 'number'
							? 0
							: itemField.kind === 'unsupported' && itemField.reason === 'object'
								? {}
								: itemField.kind === 'unsupported' && itemField.reason === 'array'
									? []
									: '';
			onChange([...list, blank]);
		};
		/** 删除指定行 */
		const handleRemoveAt = (index: number) => onChange(list.filter((_, i) => i !== index));
		/** 替换指定行 */
		const handleChangeAt = (index: number, next: ExtConfigurationScalar) =>
			onChange(list.map((item, i) => (i === index ? next : item)));
		return (
			<div className="ref-extcfg-array">
				{list.map((item, index) => (
					<ItemRow
						key={`${index}:${String(item)}`}
						value={item}
						field={itemField}
						onChange={(next) => handleChangeAt(index, next)}
						onRemove={() => handleRemoveAt(index)}
						removeText={fallbackHint}
						renderScalarControl={renderScalarControl}
						itemSchema={items}
						readonlyJsonText={readonlyJsonText}
						fallbackHint={fallbackHint}
					/>
				))}
				<button type="button" className="ref-extcfg-array-add" onClick={handleAppend}>
					+
				</button>
			</div>
		);
	}

	// info 既非对象也非数组声明（如 unsupported 标记）：只读 JSON 展示
	return (
		<div className="ref-extcfg-fallback">
			<span className="ref-extcfg-fallback-hint">{fallbackHint}</span>
			<pre className="ref-extcfg-readonly-json">{readonlyJsonText}</pre>
		</div>
	);
}

/** 计算值的嵌套深度（对象/数组递归；标量为 0） */
function depthOf(value: ExtConfigurationScalar): number {
	if (Array.isArray(value)) {
		return 1 + Math.max(0, ...value.map(depthOf));
	}
	if (isRecord(value)) {
		return 1 + Math.max(0, ...Object.values(value).map((item) => depthOf(item as ExtConfigurationScalar)));
	}
	return 0;
}
