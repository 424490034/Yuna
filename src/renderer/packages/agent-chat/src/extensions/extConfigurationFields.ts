/**
 * extConfigurationFields — 扩展 `contributes.configuration` 的 JSON Schema 子集解读（P6-2）。
 *
 * 纯逻辑：把属性声明映射为「可编辑控件种类 + 默认值」，供设置面板渲染；
 * 未支持的形态（对象/数组/多类型）显式标为 unsupported，面板据此只读展示，
 * 不做静默降级为文本框（避免把复杂结构写成字符串后丢失语义）。
 */

import type { ExtConfigurationScalar } from './extensionsClient';

/** 配置值类型（与主进程可落盘的完整 JSON 范围一致） */
export type ExtConfigurationValue = ExtConfigurationScalar;

/** 枚举原始值类型（保留下拉选项声明的类型） */
export type ExtConfigurationEnumValue = string | number | boolean;

/** 可编辑控件种类 */
export type ExtConfigurationField =
	| { kind: 'boolean' }
	| { kind: 'number' }
	| { kind: 'string' }
	| { kind: 'enum'; options: Array<{ value: ExtConfigurationEnumValue; label: string }> }
	| { kind: 'unsupported'; reason: 'object' | 'array' | 'mixed' };

/** 判定是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 读取 schema 声明的单一类型。
 * `type: ['string','null']` 这类「标量 + null」是 vscode 配置的常见写法，按该标量处理；
 * 其余多类型（多种标量、含 object/array）返回 null，交由调用方判为不可承载。
 */
function readSingleType(schema: Record<string, unknown>): string | null {
	const type = schema.type;
	if (typeof type === 'string') {
		return type;
	}
	if (Array.isArray(type)) {
		const scalars = type.filter((item): item is string => typeof item === 'string' && item !== 'null');
		return scalars.length === 1 ? scalars[0] : null;
	}
	return null;
}

/** 解析枚举项（支持 enum 与 enumDescriptions 配对） */
function readEnumOptions(
	schema: Record<string, unknown>
): Array<{ value: ExtConfigurationEnumValue; label: string }> | null {
	const values = schema.enum;
	if (!Array.isArray(values) || values.length === 0) {
		return null;
	}
	const descriptions = Array.isArray(schema.enumDescriptions) ? schema.enumDescriptions : [];
	const options: Array<{ value: ExtConfigurationEnumValue; label: string }> = [];
	for (let index = 0; index < values.length; index += 1) {
		const value = values[index];
		if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
			return null;
		}
		const description = descriptions[index];
		options.push({
			value,
			label: typeof description === 'string' && description ? description : String(value),
		});
	}
	return options;
}

/** 解析单个配置属性的控件种类（无法承载时返回 unsupported） */
export function configurationFieldOf(schema: unknown): ExtConfigurationField {
	if (!isRecord(schema)) {
		return { kind: 'unsupported', reason: 'mixed' };
	}
	const singleType = readSingleType(schema);
	if (singleType === null) {
		const type = schema.type;
		if (Array.isArray(type) && type.some((item) => item === 'object' || item === 'array')) {
			return { kind: 'unsupported', reason: 'mixed' };
		}
		if (type === undefined && isRecord(schema.properties)) {
			return { kind: 'unsupported', reason: 'object' };
		}
		return { kind: 'unsupported', reason: 'mixed' };
	}
	if (singleType === 'object') {
		return { kind: 'unsupported', reason: 'object' };
	}
	if (singleType === 'array') {
		return { kind: 'unsupported', reason: 'array' };
	}
	// info 声明了 enum 却解析不出可用项（含非标量项）时不可用下拉承载，显式标为 unsupported
	const enumDeclared = Array.isArray(schema.enum) && schema.enum.length > 0;
	const enumOptions = enumDeclared ? readEnumOptions(schema) : null;
	if (enumDeclared && !enumOptions) {
		return { kind: 'unsupported', reason: 'mixed' };
	}
	if (enumOptions) {
		return { kind: 'enum', options: enumOptions };
	}
	if (singleType === 'boolean') {
		return { kind: 'boolean' };
	}
	if (singleType === 'number' || singleType === 'integer') {
		return { kind: 'number' };
	}
	return { kind: 'string' };
}

/** 判定值是否为可落盘的完整 JSON 值 */
function isJsonValue(value: unknown): value is ExtConfigurationScalar {
	if (
		typeof value === 'boolean' ||
		typeof value === 'string' ||
		typeof value === 'number' ||
		value === null
	) {
		return true;
	}
	if (Array.isArray(value)) {
		return value.every(isJsonValue);
	}
	return isRecord(value) && Object.values(value).every(isJsonValue);
}

/** 读取 schema 声明的完整 JSON 默认值（缺失或非法返回 undefined） */
export function readConfigurationDefault(schema: unknown): ExtConfigurationValue | undefined {
	if (!isRecord(schema)) {
		return undefined;
	}
	const value = schema.default;
	if (isJsonValue(value)) {
		return value;
	}
	return undefined;
}

/** 读取某 schema 未设置时的界面占位值（不用于落盘，仅在用户编辑后进入草稿） */
export function fallbackConfigurationValue(schema: unknown): ExtConfigurationScalar {
	const declaredDefault = readConfigurationDefault(schema);
	if (declaredDefault !== undefined) {
		return declaredDefault;
	}
	const field = configurationFieldOf(schema);
	if (field.kind === 'enum') {
		return field.options[0]?.value ?? '';
	}
	if (field.kind === 'boolean') {
		return false;
	}
	if (field.kind === 'number') {
		return 0;
	}
	if (field.kind === 'unsupported') {
		if (field.reason === 'object') {
			return {};
		}
		if (field.reason === 'array') {
			return [];
		}
	}
	return '';
}

/** 读取属性标题（缺省回落配置键） */
export function readConfigurationTitle(schema: unknown, key: string): string {
	if (isRecord(schema)) {
		const title = schema.title ?? schema.description;
		if (typeof title === 'string' && title) {
			return title;
		}
	}
	return key;
}
