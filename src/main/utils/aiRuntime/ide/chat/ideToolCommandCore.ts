/**
 * 工具命令核心：会话工具挂载为 bash 命令后的帮助渲染与 argv 解析。
 *
 * `--help` 用法由工具 JSON Schema 派生；`<tool> args...` 按同一 schema
 * 解析位置参数、`--flag`、布尔、数组、`--json`、`@FILE` 与 `-`。
 * 本模块只做纯解析与渲染，执行与审批由宿主层承接。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { isJsonObject, createSchemaRefSession } from './ideXdevSchemaRefResolver';
import { isObjectSchemaNode, mergeObjectSchemas } from './ideXdevSchemaMerge';
import { XDEV_KEEP_TOP_LEVEL, type ToolLoadMode } from './ideToolLoadModeCore';

/** 可挂载为命令时保持顶层的内置工具（与设备面共用同一豁免名单，防双份漂移） */
export const TOOL_COMMAND_KEEP_TOP_LEVEL: Record<string, true> = XDEV_KEEP_TOP_LEVEL;

/** 承载命令传输自身的工具，永不可挂载为命令 */
export const TOOL_COMMAND_TRANSPORT_TOOLS: Record<string, true> = {
	bash: true,
	run_command: true,
};

/** 合法命令词（与 shell 标识符习惯一致，额外允许点与连字符） */
const COMMAND_WORD_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

/** shell 保留字与内建命令（挂载名不得遮蔽） */
const SHELL_RESERVED_COMMAND_NAMES: ReadonlySet<string> = new Set([
	'if',
	'then',
	'else',
	'elif',
	'fi',
	'for',
	'while',
	'until',
	'do',
	'done',
	'case',
	'esac',
	'function',
	'select',
	'in',
	'time',
	'coproc',
	'break',
	'continue',
	'return',
	'exit',
	'export',
	'unset',
	'local',
	'readonly',
	'declare',
	'typeset',
	'source',
	'alias',
	'unalias',
	'echo',
	'cd',
	'pwd',
	'exec',
	'eval',
	'trap',
	'umask',
	'ulimit',
	'wait',
	'read',
	'printf',
	'test',
	'true',
	'false',
	'set',
	'shift',
	'getopts',
	'hash',
	'type',
	'command',
	'builtin',
	'enable',
	'help',
	'history',
	'jobs',
	'bg',
	'fg',
	'kill',
	'disown',
	'suspend',
	'logout',
	'pushd',
	'popd',
	'dirs',
	'let',
	'mapfile',
	'readarray',
	'compgen',
	'complete',
	'compopt',
	'shopt',
	'times',
	'bind',
	'caller',
	'bash',
	'sh',
	'cmd',
	'powershell',
	'pwsh',
]);

/**
 * 判定工具名是否可作为 shell 命令词（语法合法且未被 shell 保留）。
 * @param name 工具名
 * @returns 可挂载为命令时 true
 */
export function isToolCommandName(name: string): boolean {
	if (!COMMAND_WORD_RE.test(name)) return false;
	return !SHELL_RESERVED_COMMAND_NAMES.has(name);
}

/**
 * 判定激活工具是否以命令形态呈现（discoverable 且未被顶层豁免/传输排除）。
 * 调用方需先确认命令传输已激活。
 * @param tool 工具名与声明档位
 * @returns 可挂载为命令时 true
 */
export function isMountableAsToolCommand(tool: { name: string; loadMode?: ToolLoadMode }): boolean {
	if (TOOL_COMMAND_TRANSPORT_TOOLS[tool.name] === true) return false;
	if (TOOL_COMMAND_KEEP_TOP_LEVEL[tool.name] === true) return false;
	return tool.loadMode === 'discoverable' && isToolCommandName(tool.name);
}

/** 命令输入源上限（stdin 与 @FILE 共用） */
export const TOOL_COMMAND_INPUT_LIMIT_BYTES = 16 * 1024 * 1024;

/** 命令参数用法错误（退出码 2） */
export class ToolCommandUsageError extends Error {
	/**
	 * @param message 错误说明
	 */
	constructor(message: string) {
		super(message);
		this.name = 'ToolCommandUsageError';
	}
}

/** 命令定义（帮助与解析共用） */
export interface ToolCommandDefinition {
	/** 命令名 */
	name: string;
	/** 工具描述 */
	description?: string;
	/** 线 wire JSON Schema */
	schema?: unknown;
}

/** 参数解析选项 */
export interface ToolCommandParseOptions {
	/** 命令工作目录（@FILE 相对路径基准） */
	cwd: string;
	/** stdin 文本（仅 argv 含裸 `-` 时消费） */
	stdin: string;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 测试注入口：读取 @FILE 内容 */
	readSource?: (absolutePath: string, signal?: AbortSignal) => Promise<string>;
}

/** 标量种类 */
type ScalarKind = 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'fallback';

/** schema 叶子参数 */
interface SchemaLeaf {
	/** 属性路径 */
	path: string[];
	/** 标量种类 */
	kind: ScalarKind;
	/** 枚举候选 */
	values?: unknown[];
	/** 描述 */
	description?: string;
	/** 是否必填 */
	required: boolean;
	/** 是否可重复（数组） */
	repeatable: boolean;
	/** 是否按位置参数绑定 */
	positional: boolean;
	/** 原始属性 schema */
	schema: Record<string, unknown>;
}

/**
 * 创建无原型 JSON 对象（防原型污染）。
 * @returns 空对象
 */
function createJsonObject(): Record<string, unknown> {
	return Object.create(null) as Record<string, unknown>;
}

/**
 * 深拷贝 JSON 值。
 * @param value 原始值
 * @returns 拷贝值
 */
function cloneJsonValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(cloneJsonValue);
	if (!isJsonObject(value)) return value;
	const clone = createJsonObject();
	for (const name in value) {
		if (Object.prototype.hasOwnProperty.call(value, name)) clone[name] = cloneJsonValue(value[name]);
	}
	return clone;
}

/**
 * 把无原型对象还原为普通对象（返回给工具执行前）。
 * @param value 输入值
 * @returns 普通对象
 */
function materializeJsonValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(materializeJsonValue);
	if (!isJsonObject(value)) return value;
	const materialized: Record<string, unknown> = {};
	for (const name in value) {
		if (!Object.prototype.hasOwnProperty.call(value, name)) continue;
		Object.defineProperty(materialized, name, {
			value: materializeJsonValue(value[name]),
			enumerable: true,
			writable: true,
			configurable: true,
		});
	}
	return materialized;
}

/**
 * 读取 schema 的 type 关键词（type 数组取首个非 null 项）。
 * @param schema schema 节点
 * @returns type 文本
 */
function schemaType(schema: Record<string, unknown>): string | undefined {
	if (typeof schema.type === 'string') return schema.type;
	if (Array.isArray(schema.type)) {
		return schema.type.find((type): type is string => typeof type === 'string' && type !== 'null');
	}
	return undefined;
}

/**
 * 由 schema 推导标量种类。
 * @param schema schema 节点
 * @returns 标量种类
 */
function scalarKind(schema: Record<string, unknown>): ScalarKind {
	switch (schemaType(schema)) {
		case 'string':
			return 'string';
		case 'integer':
			return 'integer';
		case 'number':
			return 'number';
		case 'boolean':
			return 'boolean';
		case 'object':
			return 'object';
		case 'array':
			return isJsonObject(schema.items) ? scalarKind(schema.items) : 'fallback';
		default:
			return 'fallback';
	}
}

/**
 * 判定 schema 是否为 null 容器。
 * @param schema schema 节点
 * @returns null schema 时 true
 */
function isNullSchema(schema: unknown): boolean {
	if (!isJsonObject(schema)) return false;
	if (schemaType(schema) === 'null') return true;
	return Array.isArray(schema.enum) && schema.enum.length > 0 && schema.enum.every((value) => value === null);
}

/**
 * 合并联合分支为单一对象形态（仅用于命令帮助与参数推导）。
 * 所有分支均为对象 schema 时合并属性并取 required 交集；否则取首个非 null 分支。
 * @param branches 已解析的联合分支
 * @returns 合并后的 schema
 */
function combineUnionBranches(branches: readonly Record<string, unknown>[]): Record<string, unknown> {
	if (branches.length === 0) return createJsonObject();
	if (branches.every((branch) => isObjectSchemaNode(branch))) {
		const merged = mergeObjectSchemas(branches) ?? createJsonObject();
		const requiredSets = branches.map(
			(branch) =>
				new Set(
					Array.isArray(branch.required)
						? branch.required.filter((name): name is string => typeof name === 'string')
						: [],
				),
		);
		const intersection = [...(requiredSets[0] ?? [])].filter((name) =>
			requiredSets.slice(1).every((set) => set.has(name)),
		);
		if (intersection.length > 0) merged.required = intersection;
		return merged;
	}
	return branches[0] ?? createJsonObject();
}

/**
 * 归一工具 schema：解析本地 $ref、折叠 allOf/anyOf/oneOf 并递归解析属性。
 * @param schema 原始 schema
 * @returns 归一后的对象 schema
 */
export function normalizeToolCommandSchema(schema: unknown): Record<string, unknown> {
	if (!isJsonObject(schema)) return createJsonObject();
	const refs = createSchemaRefSession(schema);
	const resolving = new Set<string>();

	/**
	 * 递归解析单个节点。
	 * @param node 待解析节点
	 * @returns 解析后的对象节点
	 */
	const resolveNode = (node: unknown): Record<string, unknown> => {
		if (!isJsonObject(node)) return createJsonObject();
		const result = createJsonObject();
		// info 本地 $ref：解析后与当前节点其余关键词合并
		if (typeof node.$ref === 'string' && !resolving.has(node.$ref)) {
			const target = refs.resolve(node.$ref);
			if (target) {
				resolving.add(node.$ref);
				const resolved = resolveNode(target);
				resolving.delete(node.$ref);
				Object.assign(result, resolved);
			}
		}
		// info allOf：结构合并为单一对象
		if (Array.isArray(node.allOf)) {
			const members = node.allOf.flatMap((member) => {
				const resolved = resolveNode(member);
				return Object.keys(resolved).length > 0 ? [resolved] : [];
			});
			const merged = mergeObjectSchemas(members);
			if (merged) Object.assign(result, merged);
		}
		// info anyOf/oneOf：折叠为可解析对象形态
		for (const unionKey of ['anyOf', 'oneOf'] as const) {
			if (!Array.isArray(node[unionKey])) continue;
			const branches = node[unionKey]
				.flatMap((branch) => {
					const resolved = resolveNode(branch);
					return Object.keys(resolved).length > 0 ? [resolved] : [];
				})
				.filter((branch) => !isNullSchema(branch));
			const combined = combineUnionBranches(branches);
			Object.assign(result, combined);
		}
		for (const key in node) {
			if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
			if (key === '$ref' || key === 'allOf' || key === 'anyOf' || key === 'oneOf') continue;
			if (key === '$defs' || key === 'definitions') continue;
			const value = node[key];
			if (key === 'properties' && isJsonObject(value)) {
				const properties = createJsonObject();
				for (const name in value) {
					if (Object.prototype.hasOwnProperty.call(value, name)) {
						properties[name] = resolveNode(value[name]);
					}
				}
				const existing = isJsonObject(result.properties) ? result.properties : {};
				Object.assign(existing, properties);
				result.properties = existing;
				continue;
			}
			if (key === 'items') {
				result.items = resolveNode(value);
				continue;
			}
			result[key] = value;
		}
		return result;
	};

	return resolveNode(schema);
}

/**
 * 读取根级 required 名集合。
 * @param schema 归一后的 schema
 * @returns required 名列表
 */
function rootRequiredNames(schema: Record<string, unknown>): string[] {
	return Array.isArray(schema.required)
		? schema.required.filter((name): name is string => typeof name === 'string')
		: [];
}

/**
 * 收集 schema 叶子参数（跳过根级 help/json 保留字段）。
 * @param schema 归一后的 schema
 * @param parentRequired 父级是否必填
 * @param propertyPath 当前属性路径
 * @param leaves 输出叶子列表
 */
function collectLeaves(
	schema: Record<string, unknown>,
	parentRequired: boolean,
	propertyPath: string[],
	leaves: SchemaLeaf[],
): void {
	if (!isJsonObject(schema.properties)) return;
	const required = new Set(rootRequiredNames(schema));
	for (const name in schema.properties) {
		if (!Object.prototype.hasOwnProperty.call(schema.properties, name)) continue;
		if (propertyPath.length === 0 && (name === 'help' || name === 'json')) continue;
		const rawChild = schema.properties[name];
		if (!isJsonObject(rawChild)) continue;
		const requiredHere = parentRequired && required.has(name);
		propertyPath.push(name);
		if (isJsonObject(rawChild.properties)) {
			collectLeaves(rawChild, requiredHere, propertyPath, leaves);
		} else {
			const repeatable = schemaType(rawChild) === 'array';
			const itemSchema = repeatable && isJsonObject(rawChild.items) ? rawChild.items : rawChild;
			const values = Array.isArray(itemSchema.enum) ? itemSchema.enum : undefined;
			const kind = scalarKind(rawChild);
			leaves.push({
				path: [...propertyPath],
				kind,
				values,
				description: typeof rawChild.description === 'string' ? rawChild.description : undefined,
				required: requiredHere,
				repeatable,
				positional:
					propertyPath.length === 1 &&
					requiredHere &&
					!repeatable &&
					(values !== undefined || kind === 'string' || kind === 'integer' || kind === 'number'),
				schema: rawChild,
			});
		}
		propertyPath.pop();
	}
}

/**
 * 收集并按位置参数顺序排序叶子。
 * @param schema 归一后的 schema
 * @returns 叶子列表
 */
function schemaLeaves(schema: Record<string, unknown>): SchemaLeaf[] {
	const leaves: SchemaLeaf[] = [];
	collectLeaves(schema, true, [], leaves);
	const rootRequired = rootRequiredNames(schema);
	return leaves
		.map((leaf, index) => ({ leaf, index }))
		.sort((left, right) => {
			const leftIndex = left.leaf.positional ? rootRequired.indexOf(left.leaf.path[0]!) : Number.MAX_SAFE_INTEGER;
			const rightIndex = right.leaf.positional ? rootRequired.indexOf(right.leaf.path[0]!) : Number.MAX_SAFE_INTEGER;
			return leftIndex - rightIndex || left.index - right.index;
		})
		.map((entry) => entry.leaf);
}

/**
 * 过滤 flag 拼写冲突的叶子（歧义字段只可经 --json 传入）。
 * @param leaves 叶子列表
 * @returns 可用叶子与歧义字段名
 */
function unambiguousLeaves(leaves: SchemaLeaf[]): { leaves: SchemaLeaf[]; ambiguousFields: string[] } {
	const ownersBySpelling = new Map<string, Set<SchemaLeaf>>();
	/**
	 * 登记一个 flag 拼写的归属。
	 * @param spelling flag 拼写
	 * @param leaf 叶子
	 */
	const addOwner = (spelling: string, leaf: SchemaLeaf): void => {
		const owners = ownersBySpelling.get(spelling) ?? new Set<SchemaLeaf>();
		owners.add(leaf);
		ownersBySpelling.set(spelling, owners);
	};
	for (const leaf of leaves) {
		const flag = flagName(leaf.path);
		addOwner(flag, leaf);
		if (!leaf.repeatable && leaf.kind === 'boolean' && !leaf.values) addOwner(`no-${flag}`, leaf);
	}
	const ambiguousLeaves = new Set<SchemaLeaf>();
	for (const owners of ownersBySpelling.values()) {
		if (owners.size > 1) {
			for (const leaf of owners) ambiguousLeaves.add(leaf);
		}
	}
	const ambiguousFields: string[] = [];
	const filtered = leaves.filter((leaf) => {
		if (!ambiguousLeaves.has(leaf)) return true;
		ambiguousFields.push(leaf.path.map((field) => JSON.stringify(field)).join('.'));
		return false;
	});
	return { leaves: filtered, ambiguousFields };
}

/**
 * 把属性路径转为 flag 名（下划线转连字符）。
 * @param propertyPath 属性路径
 * @returns flag 名
 */
function flagName(propertyPath: string[]): string {
	return propertyPath.map((segment) => segment.replaceAll('_', '-')).join('.');
}

/**
 * 渲染枚举候选文本。
 * @param values 枚举值
 * @returns `{a|b}` 形态
 */
function formatEnum(values: unknown[]): string {
	return `{${values.map((value) => (typeof value === 'string' ? value : JSON.stringify(value))).join('|')}}`;
}

/**
 * 渲染叶子值用法。
 * @param leaf 叶子
 * @returns 用法文本
 */
function valueUsage(leaf: SchemaLeaf): string {
	if (leaf.values) return `${formatEnum(leaf.values)}${leaf.repeatable ? '...' : ''}`;
	const usage: Record<ScalarKind, string> = {
		string: '<STRING>',
		integer: '<INTEGER>',
		number: '<NUMBER>',
		boolean: '<BOOLEAN>',
		object: '<JSON_OBJECT>',
		fallback: '<JSON>',
	};
	return `${usage[leaf.kind]}${leaf.repeatable ? '...' : ''}`;
}

/**
 * 由工具 schema 渲染完整命令帮助（用法、参数、选项与保留字段）。
 * @param definition 命令定义
 * @returns 帮助文本
 */
export function renderToolCommandHelp(definition: ToolCommandDefinition): string {
	const normalized = normalizeToolCommandSchema(definition.schema);
	const cli = unambiguousLeaves(schemaLeaves(normalized));
	const leaves = cli.leaves;
	const flagNames = new Set(leaves.map((leaf) => flagName(leaf.path)));
	const reservedFields = ['help', 'json'].filter(
		(name) => isJsonObject(normalized.properties) && Object.prototype.hasOwnProperty.call(normalized.properties, name),
	);
	let rendered = `${definition.name} — ${definition.description ?? 'session tool'}\n\nUsage:\n  ${definition.name}`;
	for (const leaf of leaves.filter((candidate) => candidate.positional)) rendered += ` <${leaf.path[0]}>`;
	rendered += ' [OPTIONS] [@FILE] [-]\n';
	const positionals = leaves.filter((candidate) => candidate.positional);
	if (positionals.length > 0) {
		rendered += '\nArguments:\n';
		for (const leaf of positionals) {
			rendered += `  <${leaf.path[0]}> ${valueUsage(leaf)}`;
			if (leaf.description) rendered += `  ${leaf.description}`;
			rendered += '\n';
		}
	}
	if (leaves.length > 0) {
		rendered += '\nOptions:\n';
		for (const leaf of leaves) {
			const flag = flagName(leaf.path);
			rendered += `  --${flag}`;
			if (!leaf.repeatable && leaf.kind === 'boolean' && !leaf.values) {
				rendered += flagNames.has(`no-${flag}`) ? ` / --${flag}=<BOOLEAN>` : ` / --no-${flag}`;
			} else {
				rendered += ` ${valueUsage(leaf)}`;
			}
			if (leaf.description) rendered += `  ${leaf.description}`;
			if (leaf.required) rendered += '  (required)';
			if (leaf.repeatable) rendered += '  (repeatable)';
			rendered += '\n';
		}
	}
	if (reservedFields.length > 0) {
		rendered += `\nReserved schema fields:\n  ${reservedFields.join(', ')}  Set through -j/--json; their flag names belong to the command line.\n`;
	}
	if (cli.ambiguousFields.length > 0) {
		rendered += `\nAmbiguous schema fields:\n  ${cli.ambiguousFields.join(', ')}  Set through -j/--json; their derived flag names collide.\n`;
	}
	return `${rendered}  -j, --json <JSON>  Merge one raw JSON object.\n  @FILE             Merge a JSON object from FILE, or bind its text to the next argument.\n  -                 Same as @FILE, read from stdin.\n  -h, --help        Show this help.\n`;
}

/**
 * 读取对象路径上的值。
 * @param root 根对象
 * @param propertyPath 路径
 * @returns 值；不存在 undefined
 */
function valueAt(root: Record<string, unknown>, propertyPath: string[]): unknown {
	let value: unknown = root;
	for (const segment of propertyPath) {
		if (!isJsonObject(value) || !Object.prototype.hasOwnProperty.call(value, segment)) return undefined;
		value = value[segment];
	}
	return value;
}

/**
 * 向对象路径写入值（数组按 repeatable 追加）。
 * @param root 根对象
 * @param propertyPath 路径
 * @param value 值
 * @param repeatable 是否数组追加
 */
function insertValue(
	root: Record<string, unknown>,
	propertyPath: string[],
	value: unknown,
	repeatable: boolean,
): void {
	let target = root;
	for (const parent of propertyPath.slice(0, -1)) {
		const child = target[parent];
		if (Object.prototype.hasOwnProperty.call(target, parent) && isJsonObject(child)) {
			target = child;
		} else {
			const nested = createJsonObject();
			target[parent] = nested;
			target = nested;
		}
	}
	const last = propertyPath.at(-1);
	if (!last) return;
	const cloned = cloneJsonValue(value);
	if (repeatable) {
		const values = target[last];
		if (Object.prototype.hasOwnProperty.call(target, last) && Array.isArray(values)) values.push(cloned);
		else target[last] = [cloned];
	} else {
		target[last] = cloned;
	}
}

/**
 * 深合并 JSON 对象。
 * @param target 目标对象
 * @param source 来源对象
 */
function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): void {
	for (const name in source) {
		if (!Object.prototype.hasOwnProperty.call(source, name)) continue;
		const value = source[name];
		const existing = target[name];
		if (Object.prototype.hasOwnProperty.call(target, name) && isJsonObject(existing) && isJsonObject(value)) {
			deepMerge(existing, value);
		} else {
			target[name] = cloneJsonValue(value);
		}
	}
}

/**
 * 去掉文本末尾一个换行。
 * @param text 原文
 * @returns 去换行文本
 */
function stripOneNewline(text: string): string {
	return text.endsWith('\r\n') ? text.slice(0, -2) : text.endsWith('\n') ? text.slice(0, -1) : text;
}

/**
 * 有界读取文件源（默认实现）。
 * @param absolutePath 绝对路径
 * @param signal 中止信号
 * @returns 文件文本
 */
async function readBoundedSource(absolutePath: string, signal?: AbortSignal): Promise<string> {
	signal?.throwIfAborted();
	const handle = await fs.open(absolutePath, 'r');
	try {
		const stat = await handle.stat();
		if (stat.size > TOOL_COMMAND_INPUT_LIMIT_BYTES) {
			throw new ToolCommandUsageError(`argument source exceeds ${TOOL_COMMAND_INPUT_LIMIT_BYTES}-byte limit`);
		}
		const buffer = Buffer.alloc(stat.size);
		let offset = 0;
		while (offset < stat.size) {
			signal?.throwIfAborted();
			const { bytesRead } = await handle.read(buffer, offset, stat.size - offset, offset);
			if (bytesRead <= 0) break;
			offset += bytesRead;
		}
		return buffer.subarray(0, offset).toString('utf8');
	} finally {
		await handle.close();
	}
}

/**
 * 读取 `-` 或 `@FILE` 参数源。
 * @param argument 参数文本
 * @param options 解析选项
 * @returns 来源文本与来源标识；普通参数 undefined
 */
async function readArgumentSource(
	argument: string,
	options: ToolCommandParseOptions,
): Promise<{ origin: string; text: string } | undefined> {
	if (argument === '-') {
		if (Buffer.byteLength(options.stdin) > TOOL_COMMAND_INPUT_LIMIT_BYTES) {
			throw new ToolCommandUsageError(`argument source exceeds ${TOOL_COMMAND_INPUT_LIMIT_BYTES}-byte limit`);
		}
		return { origin: '<stdin>', text: options.stdin };
	}
	if (!argument.startsWith('@') || argument.length === 1) return undefined;
	const rawPath = argument.slice(1);
	try {
		const readSource = options.readSource ?? readBoundedSource;
		return {
			origin: rawPath,
			text: await readSource(path.resolve(options.cwd, rawPath), options.signal),
		};
	} catch (error) {
		if (error instanceof ToolCommandUsageError) throw error;
		options.signal?.throwIfAborted();
		throw new ToolCommandUsageError(
			`failed to read argument source \`${rawPath}\`${error instanceof Error ? `: ${error.message}` : ''}`,
		);
	}
}

/**
 * 把原始文本强制转换为叶子类型。
 * @param leaf 叶子
 * @param raw 原始文本
 * @param source 来源标识（错误提示用）
 * @returns 转换后的值
 */
function coerce(leaf: SchemaLeaf, raw: string, source: string): unknown {
	if (leaf.values) {
		const match = leaf.values.find(
			(value) => (typeof value === 'string' ? value : JSON.stringify(value)) === raw,
		);
		if (match !== undefined) return match;
		throw new ToolCommandUsageError(`invalid value for \`${source}\`; expected an enum member`);
	}
	const kindSchema = leaf.repeatable && isJsonObject(leaf.schema.items) ? leaf.schema.items : leaf.schema;
	switch (scalarKind(kindSchema)) {
		case 'string':
			return raw;
		case 'integer': {
			const value = Number(raw);
			if (Number.isSafeInteger(value) && /^-?(?:0|[1-9]\d*)$/.test(raw)) return value;
			throw new ToolCommandUsageError(`invalid value for \`${source}\`; expected an integer`);
		}
		case 'number': {
			const value = Number(raw);
			if (Number.isFinite(value) && raw.trim() !== '') return value;
			throw new ToolCommandUsageError(`invalid value for \`${source}\`; expected a number`);
		}
		case 'boolean':
			if (raw === 'true') return true;
			if (raw === 'false') return false;
			throw new ToolCommandUsageError(`invalid value for \`${source}\`; expected true or false`);
		case 'object':
			try {
				const value: unknown = JSON.parse(raw);
				if (isJsonObject(value)) return cloneJsonValue(value);
			} catch {
				// info 统一错误提示
			}
			throw new ToolCommandUsageError(`invalid value for \`${source}\`; expected a JSON object`);
		case 'fallback':
			try {
				return cloneJsonValue(JSON.parse(raw));
			} catch {
				return raw;
			}
	}
}

/**
 * 取下一个未绑定的位置参数叶子。
 * @param leaves 叶子列表
 * @param output 已绑定输出
 * @param overrides flag 覆盖输出
 * @returns 叶子；无剩余 undefined
 */
function nextPositional(
	leaves: SchemaLeaf[],
	output: Record<string, unknown>,
	overrides: Record<string, unknown>,
): SchemaLeaf | undefined {
	return leaves.find(
		(leaf) =>
			leaf.positional &&
			!Object.prototype.hasOwnProperty.call(output, leaf.path[0]!) &&
			!Object.prototype.hasOwnProperty.call(overrides, leaf.path[0]!),
	);
}

/**
 * 取唯一对象形态的必填位置参数目标（供 JSON 对象整体绑定）。
 * @param leaves 叶子列表
 * @returns 叶子；不唯一 undefined
 */
function soleObjectTarget(leaves: SchemaLeaf[]): SchemaLeaf | undefined {
	const required = leaves.filter((leaf) => leaf.required);
	return required.length === 1 && required[0]!.path.length === 1 && required[0]!.kind === 'object'
		? required[0]
		: undefined;
}

/**
 * 把文本绑定到下一个位置参数。
 * @param leaves 叶子列表
 * @param output 输出对象
 * @param overrides flag 覆盖对象
 * @param raw 原始文本
 * @param origin 来源标识
 */
function bindLiteral(
	leaves: SchemaLeaf[],
	output: Record<string, unknown>,
	overrides: Record<string, unknown>,
	raw: string,
	origin: string,
): void {
	const leaf = nextPositional(leaves, output, overrides);
	if (!leaf) throw new ToolCommandUsageError(`unexpected argument \`${origin}\`; every positional is already set`);
	insertValue(output, leaf.path, coerce(leaf, raw, origin), leaf.repeatable);
}

/**
 * 绑定参数源：JSON 对象整体合并，否则按文本绑定位置参数。
 * @param leaves 叶子列表
 * @param output 输出对象
 * @param overrides flag 覆盖对象
 * @param text 来源文本
 * @param origin 来源标识
 */
function bindSource(
	leaves: SchemaLeaf[],
	output: Record<string, unknown>,
	overrides: Record<string, unknown>,
	text: string,
	origin: string,
): void {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		parsed = undefined;
	}
	if (isJsonObject(parsed)) {
		const target = soleObjectTarget(leaves);
		if (
			target &&
			!Object.prototype.hasOwnProperty.call(output, target.path[0]!) &&
			!Object.prototype.hasOwnProperty.call(overrides, target.path[0]!) &&
			!Object.prototype.hasOwnProperty.call(parsed, target.path[0]!)
		) {
			insertValue(output, target.path, parsed, false);
		} else {
			deepMerge(output, parsed);
		}
		return;
	}
	if (!nextPositional(leaves, output, overrides)) {
		throw new ToolCommandUsageError(`\`${origin}\` is not a JSON object and no positional remains for its text`);
	}
	bindLiteral(leaves, output, overrides, stripOneNewline(text), origin);
}

/**
 * 递归校验 required 关键词。
 * @param schema 归一后的 schema
 * @param value 待校验值
 * @param propertyPath 当前路径
 */
function validateRequired(
	schema: Record<string, unknown>,
	value: unknown,
	propertyPath: string[] = [],
): void {
	if (!isJsonObject(value)) return;
	if (Array.isArray(schema.required)) {
		for (const name of schema.required) {
			if (typeof name === 'string' && !Object.prototype.hasOwnProperty.call(value, name)) {
				throw new ToolCommandUsageError(`missing required argument \`${[...propertyPath, name].join('.')}\``);
			}
		}
	}
	if (!isJsonObject(schema.properties)) return;
	for (const name in schema.properties) {
		if (!Object.prototype.hasOwnProperty.call(schema.properties, name)) continue;
		const childSchema = schema.properties[name];
		if (Object.prototype.hasOwnProperty.call(value, name) && isJsonObject(childSchema)) {
			validateRequired(childSchema, value[name], [...propertyPath, name]);
		}
	}
}

/**
 * 按工具 schema 解析 argv（位置参数、flag、布尔、数组、--json、@FILE、-）。
 * @param schema 线 wire JSON Schema
 * @param argv 命令参数
 * @param options 解析选项
 * @returns 校验后参数对象
 */
export async function parseToolCommandArgs(
	schema: unknown,
	argv: string[],
	options: ToolCommandParseOptions,
): Promise<Record<string, unknown>> {
	const normalized = normalizeToolCommandSchema(schema);
	const leaves = unambiguousLeaves(schemaLeaves(normalized)).leaves;
	const output = createJsonObject();
	const overrides = createJsonObject();
	let optionsEnded = false;
	for (let index = 0; index < argv.length; index += 1) {
		const argument = argv[index]!;
		if (optionsEnded) {
			bindLiteral(leaves, output, overrides, argument, argument);
			continue;
		}
		if (argument === '--') {
			optionsEnded = true;
			continue;
		}
		if (argument === '-' || (argument.startsWith('@') && argument.length > 1)) {
			const source = await readArgumentSource(argument, options);
			if (source) bindSource(leaves, output, overrides, source.text, source.origin);
			continue;
		}
		if (argument === '-j' || argument === '--json' || argument.startsWith('--json=')) {
			const raw = argument.startsWith('--json=') ? argument.slice('--json='.length) : argv[++index];
			if (raw === undefined) throw new ToolCommandUsageError(`flag \`${argument}\` requires a value`);
			const source = await readArgumentSource(raw, options);
			let parsed: unknown;
			try {
				parsed = JSON.parse(source?.text ?? raw);
			} catch (error) {
				throw new ToolCommandUsageError(
					`invalid JSON for \`--json\`${error instanceof Error ? `: ${error.message}` : ''}`,
				);
			}
			if (!isJsonObject(parsed)) throw new ToolCommandUsageError('`--json` must be a JSON object');
			deepMerge(output, parsed);
			continue;
		}
		if (!argument.startsWith('--')) {
			if (argument.startsWith('-')) throw new ToolCommandUsageError(`unknown flag \`${argument}\``);
			bindLiteral(leaves, output, overrides, argument, argument);
			continue;
		}
		const equals = argument.indexOf('=');
		let rawFlag = argument.slice(2, equals < 0 ? undefined : equals);
		const inline = equals < 0 ? undefined : argument.slice(equals + 1);
		let leaf = leaves.find((candidate) => flagName(candidate.path) === rawFlag);
		let negative = false;
		if (!leaf && rawFlag.startsWith('no-')) {
			negative = true;
			rawFlag = rawFlag.slice(3);
			leaf = leaves.find((candidate) => flagName(candidate.path) === rawFlag);
		}
		if (!leaf) throw new ToolCommandUsageError(`unknown flag \`${argument}\``);
		if (!leaf.repeatable && leaf.kind === 'boolean' && !leaf.values) {
			if (negative && inline !== undefined) {
				throw new ToolCommandUsageError(`invalid value for \`${argument}\`; expected a flag without a value`);
			}
			const value = inline === undefined ? !negative : coerce(leaf, inline, argument);
			insertValue(overrides, leaf.path, value, false);
			continue;
		}
		if (negative) throw new ToolCommandUsageError(`unknown flag \`${argument}\``);
		const raw = inline ?? argv[++index];
		if (raw === undefined) throw new ToolCommandUsageError(`flag \`${argument}\` requires a value`);
		const source = await readArgumentSource(raw, options);
		insertValue(
			overrides,
			leaf.path,
			coerce(leaf, source ? stripOneNewline(source.text) : raw, argument),
			leaf.repeatable,
		);
	}
	for (const leaf of leaves) {
		const value = valueAt(overrides, leaf.path);
		if (value !== undefined) insertValue(output, leaf.path, value, false);
	}
	validateRequired(normalized, output);
	const materialized = materializeJsonValue(output);
	if (!isJsonObject(materialized)) throw new ToolCommandUsageError('arguments must be a JSON object');
	return materialized;
}
