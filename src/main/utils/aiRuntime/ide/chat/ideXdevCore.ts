/**
 * xd:// 虚拟工具设备核心。
 *
 * discoverable 内置工具与自定义工具从请求工具数组卸下，经模型已有的
 * read/write 工具以内部 URL 承载：
 *   read  xd://          → 挂载设备清单（发现）
 *   read  xd://<tool>    → 设备文档 + JSON 参数 schema
 *   write xd://<tool>    → 执行：content 为 JSON args 对象
 *
 * 直接调用与设备派发共享同一规范工具映射。挂载名集合仅控制呈现；
 * 派发接受「顶层激活 ∪ 挂载」的并集。清单与 prompt 文档仅列挂载集，
 * 因为顶层工具已自带 schema。
 *
 * args 走与原生工具调用相同的校验通道：schema 违规错误内嵌完整 docs，
 * 畸形调用无需额外轮次即可自修复。
 */
import { jsonSchemaToTypeScript } from './ideXdevSchemaRender';
import { XD_URL_PREFIX, stripXdUrlPrefix } from './ideToolLoadModeCore';
import { resolveMcpToolAlias } from '../../core/tools/mcp/mcpToolsCore';
import type { UrlToolTier } from './ideUrlRouterTypes';

/** AI SDK Schema 包装最小面（jsonSchema 字段持真实 wire JSON Schema） */
interface AiSdkSchemaWrapperLike {
	/** 真实 wire JSON Schema（可能为惰性求值） */
	readonly jsonSchema?: unknown;
}

/**
 * 解包 AI SDK Schema 包装为裸 JSON Schema（裸 schema 原样返回，解包幂等）。
 * aiTool 条目的 inputSchema 经 jsonSchema()/asSchema() 包装为 AI SDK Schema
 * （jsonSchema + validate 双持有）；设备 docs 渲染与 args 校验均以裸 schema
 * 为准，不解包则渲染退化、校验空转。
 * @param schema 待解包 schema
 * @returns 裸 JSON Schema
 */
function unwrapWireSchema(schema: unknown): unknown {
	if (
		typeof schema === 'object' &&
		schema !== null &&
		'jsonSchema' in schema &&
		('validate' in schema || '_type' in schema)
	) {
		const inner = (schema as AiSdkSchemaWrapperLike).jsonSchema;
		if (typeof inner === 'object' && inner !== null) return inner;
	}
	return schema;
}

/**
 * 设备工具实例（yuna 工具形状的最小面）。
 * 直接调用与设备派发共用同一实例。
 */
export interface XdevToolInstance {
	/** 规范工具名（派发寻址键） */
	name: string;
	/** 展示标签（docs 标题用；缺省用 name） */
	label?: string;
	/** 一行摘要（清单/目录用；缺省取 description 首行） */
	summary?: string;
	/** 工具描述 */
	description?: string;
	/** 线 wire JSON Schema（参数校验与 docs 渲染源） */
	jsonSchema?: unknown;
	/**
	 * 执行设备，校验后 args → 模型可见结果
	 * @param args 校验后参数
	 * @param opts 执行选项（中止信号 / 流式更新回调）
	 * @returns 文本结果、可选图片块与 isError 标记（失败）
	 */
	execute(
		args: Record<string, unknown>,
		opts?: { signal?: AbortSignal; onUpdate?: (partial: { content?: unknown; details?: unknown; isError?: boolean }) => void },
	): Promise<{ text: string; details?: unknown; isError?: boolean; images?: XdevImageBlock[] }>;
	/**
	 * 参数化审批档位（设备写门按此审批）。
	 * @param args 校验后参数
	 * @returns 审批档位
	 */
	approvalTier?: (args: Record<string, unknown>) => UrlToolTier;
	/**
	 * 具名文档主题映射（xd://<tool>/<topic> 读路径）。
	 */
	docTopics?: Record<string, string>;
}

/**
 * 设备执行结果图片块（xd:// 写结果透传给模型的图片内容）。
 */
export interface XdevImageBlock {
	/** 图片 MIME 类型 */
	mimeType: string;
	/** base64 编码的图片数据 */
	data: string;
}

/**
 * 设备派发元数据（write 工具 details 携带，供渲染层委托）。
 */
export interface XdevDispatch {
	/** 被派发设备名 */
	tool: string;
	/** 派发形态：help 返回文档 / execute 真实执行 */
	mode: 'help' | 'execute';
	/** 校验后的内层 args（渲染层结果重建时委托内层渲染器用） */
	args?: Record<string, unknown>;
	/**
	 * 被包裹工具针对 args 的审批档位（read = 无工作区变更）。
	 * help 派发与档位解析失败的调用缺省。
	 */
	tier?: UrlToolTier;
	/**
	 * 被包裹工具执行返回的 details（未执行时缺省）
	 */
	inner?: unknown;
	/**
	 * 被包裹工具的只读声明（工具元数据 readOnlyHint；缺省表示未声明）。
	 * 派发时刻采集：消费方据此把「本次真正跑过的工具」按只读归类，
	 * 不受后续工具刷新改写同名工具的影响。
	 */
	readOnlyHint?: boolean;
}

/** 设备共享状态（xd:// 呈现层消费）。 */
export interface XdevState {
	/** 规范会话工具映射；直接与设备派发读同一实例 */
	readonly tools: Map<string, XdevToolInstance>;
	/** 当前以设备形态呈现的有序名集合 */
	readonly mountedNames: Set<string>;
	/** 内置工厂产出的名集合（仅 prompt 呈现用；其余视为第三方元数据） */
	readonly builtInNames: Set<string>;
	/** 名字是否在顶层激活 */
	readonly isActive: (name: string) => boolean;
	/** 规范渲染器解析（渲染层委派用；缺省时按工具映射直取） */
	readonly resolve?: (name: string) => XdevToolInstance | undefined;
	/** 执行装饰器（权限门等；本实现不接 ACP 权限门，保留接缝） */
	decorateExecution?(tool: XdevToolInstance): XdevToolInstance;
}

/** system 段挂载设备段的总字符预算 */
export const XDEV_DOCS_TOTAL_BUDGET = 48_000;
/** 单设备文档上限（防单个超长描述饿死后续设备） */
export const XDEV_DOCS_PER_DEVICE_CAP = 10_000;
/** 外部挂载工具描述上限（完整文档仍可按需读取） */
export const XDEV_EXTERNAL_DESCRIPTION_CAP = 200;

/** 控制哪些挂载设备文档内联进 system 段。 */
export type XdevDocsMode = 'inline' | 'builtins' | 'catalog';

/** 第三方来源探测器：命中即按第三方元数据对待（截断 + 不可信标记） */
let thirdPartyToolDetector: ((toolName: string) => boolean) | undefined;

/**
 * 注入第三方工具来源探测（注册表注入的非内置工厂来源）。
 * @param fn 探测函数；undefined 恢复「仅按内置名单判定」的默认行为
 */
export function setThirdPartyToolDetector(fn: ((toolName: string) => boolean) | undefined): void {
	thirdPartyToolDetector = fn;
}

/**
 * 设备是否按第三方元数据对待（内置名单未收录 或 注入探测命中）。
 * 一个布尔同时驱动描述截断与不可信标记，两处判定永不分歧。
 * @param state 设备状态
 * @param name 设备名
 * @returns 第三方元数据时 true
 */
function isThirdPartyXdevTool(state: XdevState, name: string): boolean {
	if (!state.builtInNames.has(name)) return true;
	return thirdPartyToolDetector?.(name) === true;
}

/** 宽松参数校验判定器：命中即跳过整份 schema 校验（逃生口） */
let lenientArgValidation: ((toolName: string) => boolean) | undefined;

/**
 * 注入宽松参数校验判定（工具自持参数契约、由内层自行拒答/自修复时逃生）。
 * 缺省 undefined = 严格：schema 违规一律拒绝并内嵌 docs。
 * 宽松仅豁免 schema 校验；畸形 JSON 与非对象 content 仍拒绝。
 * @param fn 判定函数；undefined 恢复严格校验
 */
export function setLenientArgValidation(fn: ((toolName: string) => boolean) | undefined): void {
	lenientArgValidation = fn;
}

/** 只读提示解析器：从工具元数据采集 readOnlyHint（缺省 = 未声明） */
let readOnlyHintResolver: ((toolName: string) => boolean | undefined) | undefined;

/**
 * 注入只读提示解析（工具元数据 readOnlyHint 的采集源）。
 * @param fn 解析函数；undefined 表示无元数据来源
 */
export function setReadOnlyHintResolver(fn: ((toolName: string) => boolean | undefined) | undefined): void {
	readOnlyHintResolver = fn;
}

/**
 * 按 UTF-8 字节截断字符串（切点落在码点边界）。
 * @param text 原文
 * @param maxBytes 最大字节数
 * @returns 截断结果
 */
function truncateHeadBytes(text: string, maxBytes: number): string {
	if (maxBytes <= 0) return '';
	const bytes = Buffer.from(text, 'utf-8');
	if (bytes.length <= maxBytes) return text;
	// info 逐码点回退：从尾部收缩直到字节数合法（不截断多字节序列）
	let slice = bytes.subarray(0, maxBytes);
	while (slice.length > 0) {
		try {
			const decoded = slice.toString('utf-8');
			// info 回读再编码字节数一致 → 切点完整
			if (Buffer.byteLength(decoded, 'utf-8') === slice.length) return decoded;
		} catch {
			// info 解码异常继续收缩
		}
		slice = slice.subarray(0, slice.length - 1);
	}
	return '';
}

/**
 * 校验设备 args 是否符合 JSON Schema（轻量递归校验器）。
 * 支持 type/required/properties/items/enum/additionalProperties/refinement
 * （minimum/maximum/minLength/maxLength/pattern）——覆盖设备派发参数校验
 * 所需的全部形态。
 * @param schema 线 wire JSON Schema
 * @param args 待校验参数
 * @param path 当前路径（递归用，根为「参数名」）
 * @returns 校验消息；null 表示通过
 */
function validateAgainstSchema(schema: unknown, args: unknown, path: string): string | null {
	if (schema === undefined || schema === true) return null;
	if (schema === false) return `${path} 不允许出现`;
	if (typeof schema !== 'object' || schema === null) return null;
	const node = schema as Record<string, unknown>;
	// info 联合形态：任一分支通过即通过
	for (const unionKey of ['anyOf', 'oneOf'] as const) {
		const variants = node[unionKey];
		if (Array.isArray(variants) && variants.length > 0) {
			const messages = variants.map((variant, index) => validateAgainstSchema(variant, args, `${path}(分支${index + 1})`));
			if (messages.some((message) => message === null)) return null;
			return messages[0];
		}
	}
	// info type 关键词校验
	const type = node.type;
	if (typeof type === 'string') {
		const actual = Array.isArray(args) ? 'array' : args === null ? 'null' : typeof args;
		const expected =
			type === 'integer'
				? 'number'
				: type;
		const actualMatches =
			type === 'integer' ? typeof args === 'number' && Number.isInteger(args) : actual === expected;
		if (!actualMatches) return `${path} 期望 ${type}，实际 ${actual}`;
	}
	// info enum 校验
	if (Array.isArray(node.enum) && node.enum.length > 0 && !node.enum.some((option) => option === args)) {
		return `${path} 必须是 ${node.enum.map((option) => JSON.stringify(option)).join(' | ')} 之一`;
	}
	// info 数值范围校验（minimum/maximum）
	if (typeof args === 'number') {
		if (typeof node.minimum === 'number' && args < node.minimum) return `${path} 不能小于 ${node.minimum}`;
		if (typeof node.maximum === 'number' && args > node.maximum) return `${path} 不能大于 ${node.maximum}`;
	}
	// info 字符串长度与模式校验（minLength/maxLength/pattern）
	if (typeof args === 'string') {
		if (typeof node.minLength === 'number' && args.length < node.minLength) {
			return `${path} 长度不能少于 ${node.minLength}`;
		}
		if (typeof node.maxLength === 'number' && args.length > node.maxLength) {
			return `${path} 长度不能超过 ${node.maxLength}`;
		}
		if (typeof node.pattern === 'string') {
			// info 模式畸形按 schema 缺陷处理：跳过该项，不因坏 schema 拒绝参数
			try {
				if (!new RegExp(node.pattern).test(args)) return `${path} 不符合模式 ${node.pattern}`;
			} catch {
				// info 编译失败放行
			}
		}
	}
	// info 对象：required + properties 递归
	if (type === 'object' && typeof args === 'object' && args !== null && !Array.isArray(args)) {
		const record = args as Record<string, unknown>;
		const required = Array.isArray(node.required) ? (node.required as string[]) : [];
		for (const key of required) {
			if (!(key in record)) return `${path} 缺少必填字段 ${key}`;
		}
		const properties = typeof node.properties === 'object' && node.properties !== null ? node.properties : {};
		for (const [key, value] of Object.entries(record)) {
			const propertySchema = (properties as Record<string, unknown>)[key];
			if (propertySchema !== undefined) {
				const violation = validateAgainstSchema(propertySchema, value, `${path}.${key}`);
				if (violation) return violation;
			}
		}
	}
	// info 数组：items 递归
	if (type === 'array' && Array.isArray(args) && node.items !== undefined) {
		for (let i = 0; i < args.length; i++) {
			const violation = validateAgainstSchema(node.items, args[i], `${path}[${i}]`);
			if (violation) return violation;
		}
	}
	return null;
}

/**
 * 设备 args 校验结果。
 */
export type DeviceArgsValidation =
	| { ok: true; args: Record<string, unknown> }
	| { ok: false; message: string };

/**
 * 按线 wire schema 校验设备 args（按线 schema 校验设备参数，拦畸形入参）。
 * @param schema 线 wire JSON Schema
 * @param args 待校验参数对象
 * @returns 校验结果
 */
export function validateDeviceArgs(schema: unknown, args: Record<string, unknown>): DeviceArgsValidation {
	const violation = validateAgainstSchema(unwrapWireSchema(schema), args, 'args');
	if (violation) return { ok: false, message: violation };
	return { ok: true, args };
}

/**
 * schema 是否把 `i` 声明为工具参数（而非 harness 意图字段）。
 * @param schema 线 wire JSON Schema
 * @returns 声明 `i` 属性时 true
 */
export function schemaDeclaresIntentField(schema: unknown): boolean {
	const node = unwrapWireSchema(schema);
	if (typeof node !== 'object' || node === null) return false;
	const record = node as Record<string, unknown>;
	// info 直接 properties 命中
	const properties = record.properties;
	if (typeof properties === 'object' && properties !== null && 'i' in properties) {
		return true;
	}
	// info 联合分支任一命中
	for (const unionKey of ['anyOf', 'oneOf'] as const) {
		const variants = record[unionKey];
		if (Array.isArray(variants) && variants.some((variant) => schemaDeclaresIntentField(variant))) return true;
	}
	return false;
}

/**
 * 渲染单设备文档：标题 + 描述（可截断）+ TS 形态 schema + 执行指引。
 * @param inst 设备实例
 * @param heading 标题层级（docs 段内联时传 ##）
 * @param descriptionCap 描述字节上限（超限截断并提示按需读取）
 * @returns 文档文本
 */
function renderDocs(inst: XdevToolInstance, heading = '#', descriptionCap?: number): string {
	const schema = jsonSchemaToTypeScript(unwrapWireSchema(inst.jsonSchema));
	let description = inst.description ?? '';
	if (descriptionCap !== undefined && description.length > descriptionCap) {
		description = `${description.slice(0, descriptionCap).trimEnd()}… (full docs: read ${XD_URL_PREFIX}${inst.name})`;
	}
	return [
		`${heading} ${inst.name}${inst.label ? ` — ${inst.label}` : ''}`,
		'',
		description,
		'',
		`${heading}# Schema`,
		'```ts',
		`type Args = ${schema};`,
		'```',
		`Execute by writing JSON to ${XD_URL_PREFIX}${inst.name}.`,
	].join('\n');
}

/**
 * 解析并校验设备写的 JSON content（对被包裹工具线 wire schema）。
 * 剥离习惯性顶层 `i`（意图字段），schema 真声明 `i` 时保留。
 * 畸形 JSON/非对象 content 抛错；schema 违规错误内嵌完整 docs（自修复）；
 * 宽松判定命中的设备跳过 schema 校验（其余约束不变）。
 * 模型写入载荷不可信：剥离伪造的 `__parseError`/`__rawJson` 哨兵字段。
 * @param device 设备实例
 * @param content 写入内容
 * @param docs 惰性 docs 生成器（错误内嵌用）
 * @returns 校验后 args
 */
function parseDeviceArgs(
	device: XdevToolInstance,
	content: string,
	docs: () => string,
): Record<string, unknown> {
	// info JSON 解析失败：提示写 ? 获取文档
	let parsed: unknown;
	try {
		parsed = JSON.parse(content);
	} catch (error) {
		throw new Error(
			`${XD_URL_PREFIX}${device.name} expects a JSON args object as content (${error instanceof Error ? error.message : String(error)}). Write \`?\` for docs.`,
		);
	}
	// info 非对象/数组 content 拒绝
	if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error(
			`${XD_URL_PREFIX}${device.name} content must be a JSON object, got ${Array.isArray(parsed) ? 'array' : typeof parsed}.`,
		);
	}
	// info 剥习惯性顶层 i（意图字段），schema 真声明时保留
	const args: Record<string, unknown> = { ...(parsed as Record<string, unknown>) };
	if ('i' in args && !schemaDeclaresIntentField(device.jsonSchema)) delete args.i;
	// info 剥伪造哨兵字段（模型写入载荷不可信）
	delete args.__parseError;
	delete args.__rawJson;
	// info 宽松判定命中：跳过整份 schema 校验，原样放行（内层自行拒答/自修复）
	if (lenientArgValidation?.(device.name) === true) return args;
	// info schema 校验；违规错误内嵌完整 docs 供同轮自修复
	const validation = validateDeviceArgs(device.jsonSchema, args);
	if (!validation.ok) {
		throw new Error(`Invalid args for ${XD_URL_PREFIX}${device.name}: ${validation.message}\n\n${docs()}`);
	}
	return validation.args;
}

/**
 * 单行目录摘要：summary 优先，否则描述首行，再退标签/名字。
 * @param inst 设备实例
 * @returns 摘要文本
 */
function toolSummary(inst: XdevToolInstance): string {
	if (inst.summary) return inst.summary;
	const firstLine = (inst.description ?? '').split('\n').find((line) => line.trim().length > 0);
	return firstLine?.trim() ?? inst.label ?? inst.name;
}

/**
 * C0/C1 控制字符与 Unicode 行/段分隔符消毒（摘要必须保持单行）。
 * 以谓词过滤实现（正则字面量携带控制字符会触发 no-control-regex 门禁）。
 */
function stripControlChars(text: string): string {
	let out = '';
	for (const ch of text) {
		const code = ch.codePointAt(0) ?? 0;
		// info C0(0x00-0x1f)/C1(0x7f-0x9f) 控制字符与 U+2028/2029 行段分隔符替换为空格
		const isControl = (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) && code !== 0x09;
		const isLineSep = code === 0x2028 || code === 0x2029;
		out += isControl || isLineSep ? ' ' : ch;
	}
	return out;
}
/** 摘要截断省略号 */
const SUMMARY_ELLIPSIS = '…';
/** 省略号 UTF-8 字节数 */
const SUMMARY_ELLIPSIS_BYTES = Buffer.byteLength(SUMMARY_ELLIPSIS, 'utf-8');

/**
 * 目录摘要收敛（prompt 渲染用）。外部摘要是逐字内联的第三方元数据：
 * 先剥控制字符，再按 UTF-8 字节（非字符）收敛——多字节脚本下字符界不是字节界。
 * 切点落在码点边界，prompt 永不携带半个码点。
 * @param summary 原始摘要
 * @param maxBytes 最大字节数
 * @returns 消毒后的摘要
 */
function sanitizeCatalogSummary(summary: string, maxBytes?: number): string {
	const cleaned = stripControlChars(summary).trim().replace(/ {2,}/g, ' ');
	if (maxBytes === undefined || Buffer.byteLength(cleaned, 'utf-8') <= maxBytes) return cleaned;
	if (maxBytes <= 0) return '';
	if (maxBytes < SUMMARY_ELLIPSIS_BYTES) return truncateHeadBytes(cleaned, maxBytes);
	const body = truncateHeadBytes(cleaned, maxBytes - SUMMARY_ELLIPSIS_BYTES).trimEnd();
	return `${body}${SUMMARY_ELLIPSIS}`;
}

/**
 * 目录摘要组装（toolSummary → 消毒；空结果退设备名）。
 * @param inst 设备实例
 * @param maxBytes 最大字节数
 * @returns 目录摘要
 */
function promptCatalogSummary(inst: XdevToolInstance, maxBytes?: number): string {
	const summary =
		toolSummary(inst)
			.split('\n')
			.find((line) => line.trim().length > 0)
			?.trim() ?? inst.name;
	return sanitizeCatalogSummary(summary, maxBytes) || inst.name;
}

/**
 * 设备写 content 请求文档而非执行的三形态：空、`?`、`help`。
 */
const HELP_CONTENT_RE = /^\s*(\?|help)?\s*$/i;

/**
 * 按需内联 glob 允许名单编译（每次渲染编译一次；非字符串条目丢弃，
 * 防畸形用户配置破坏 prompt 构建）。Bun.Glob 的等价实现：支持 * ** ? 与 {a,b}。
 * @param patterns glob 模式列表
 * @returns 正则列表
 */
function compileInlineGlobs(patterns: readonly string[]): RegExp[] {
	if (!Array.isArray(patterns)) return [];
	const regexes: RegExp[] = [];
	for (const pattern of patterns) {
		if (typeof pattern !== 'string' || pattern.length === 0) continue;
		// info glob → 正则：** 跨段、* 段内、? 单字符、{a,b} 枚举
		// info ** 先替换为私有区哨兵字符再展开 *，最后还原为 .*
		const source = pattern
			.replace(/[.+^$()|[\]\\]/g, '\\$&')
			.replace(/\*\*/g, '\ue000')
			.replace(/\*/g, '[^/]*')
			.replace(/\ue000/g, '.*')
			.replace(/\?/g, '[^/]')
			.replace(/\{([^}]+)\}/g, (_match, group: string) => `(?:${group.split(',').join('|')})`);
		regexes.push(new RegExp(`^${source}$`, 'i'));
	}
	return regexes;
}

/**
 * 通过规范会话映射解析任意激活工具（挂载 ∪ 顶层激活并集）。
 * 顶层工具同样可经 write xd://<name> 派发。
 * 精确未命中时走 MCP 工具名别名解析（模型常按双下划线拼名；
 * 唯一命中才采纳，歧义保持 undefined 维持可恢复的 not found）。
 * @param state 设备状态
 * @param name 规范设备名
 * @returns 设备实例；未激活时 undefined
 */
export function resolveXdevTool(state: XdevState, name: string): XdevToolInstance | undefined {
	if (state.mountedNames.has(name) || state.isActive(name)) {
		return state.tools.get(name);
	}
	// info MCP 工具名别名解析：单下划线注册名对双下划线拼写漂移的恢复（每 __ 试作边界重铸）
	return resolveMcpToolAlias(name, (candidate) =>
		(state.mountedNames.has(candidate) || state.isActive(candidate)) ? state.tools.get(candidate) : undefined,
	);
}

/**
 * 按名解析挂载工具（仅呈现用：xd:// 文档与渲染层查找传规范名）。
 * @param state 设备状态
 * @param name 设备名（可带 xd:// 前缀，自动归一）
 * @returns 设备实例；未挂载时 undefined
 */
export function resolveMountedXdevTool(state: XdevState, name: string): XdevToolInstance | undefined {
	const canonicalName = stripXdUrlPrefix(name);
	return state.mountedNames.has(canonicalName) ? state.tools.get(canonicalName) : undefined;
}

/**
 * 按名解析挂载工具的**可执行实例**（应用执行装饰器：权限门等）。
 * 仅挂载集（与 resolveMountedXdevTool 同域）；派发路径改用
 * `resolveXdevExecutableForDispatch`（挂载 ∪ 激活并集），本函数保留给
 * 只按呈现集取实例的调用方。
 * @param state 设备状态
 * @param name 设备名（可带 xd:// 前缀，自动归一）
 * @returns 装饰后的可执行实例；未挂载时 undefined
 */
export function resolveMountedXdevExecutable(state: XdevState, name: string): XdevToolInstance | undefined {
	const tool = resolveMountedXdevTool(state, name);
	if (!tool) return undefined;
	return state.decorateExecution ? state.decorateExecution(tool) : tool;
}

/**
 * 派发路径的**可执行实例**入口：挂载 ∪ 顶层激活并集解析 + 执行装饰器包装。
 * 生产 dispatch 经此取实例——权限门（decorateExecution）在派发面上必然生效，
 * 不再依赖仅覆盖挂载集的解析。
 * @param state 设备状态
 * @param name 设备名（可带 xd:// 前缀，自动归一）
 * @returns 装饰后的可执行实例；未激活时 undefined
 */
export function resolveXdevExecutableForDispatch(
	state: XdevState,
	name: string,
): XdevToolInstance | undefined {
	const canonical = resolveXdevTool(state, stripXdUrlPrefix(name));
	if (!canonical) return undefined;
	return state.decorateExecution ? state.decorateExecution(canonical) : canonical;
}

/** 挂载工具按呈现顺序解析（规范映射来源）。 */
export function listXdevTools(state: XdevState): XdevToolInstance[] {
	// info 按名称排序：设备清单进 system 缓存头，挂载顺序（Set 插入序）轮间漂移会令前缀缓存整段失效；
	// info 排序保证「同一挂载集合 → 同一字节清单」，缓存头跨轮稳定命中
	return [...state.mountedNames].sort().flatMap((name) => {
		const tool = state.tools.get(name);
		return tool ? [tool] : [];
	});
}

/**
 * `{name, summary, dynamic}` 三元组（prompt 模板与 /tools 展示用）。
 * 内置为第一方；其余携带第三方元数据——一个布尔同时驱动描述截断与
 * 调用方呈现的「不可信元数据」标记，两者对第三方摘要的判定永不分歧。
 * @param state 设备状态
 * @returns 条目列表
 */
export function xdevEntries(state: XdevState): Array<{ name: string; summary: string; dynamic: boolean }> {
	return listXdevTools(state).map((tool) => {
		const dynamic = isThirdPartyXdevTool(state, tool.name);
		return {
			name: tool.name,
			summary: promptCatalogSummary(tool, dynamic ? XDEV_EXTERNAL_DESCRIPTION_CAP : undefined),
			dynamic,
		};
	});
}

/**
 * `read xd://` 设备清单（每设备一行 + 使用说明）。
 * @param state 设备状态
 * @returns 清单文本
 */
export function xdevListing(state: XdevState): string {
	const rows = xdevEntries(state).map(({ name, summary }) => `${XD_URL_PREFIX}${name.padEnd(14)} ${summary}`);
	return [
		`${XD_URL_PREFIX} ${state.mountedNames.size} mounted tool devices.`,
		...rows,
		'',
		// info 清单页脚描述与派发范围一致：挂载设备 ∪ 本回合全部顶层激活工具
		`Read ${XD_URL_PREFIX}<tool> for docs + JSON schema; write the JSON args object to ${XD_URL_PREFIX}<tool> to execute. Mounted devices and every tool active at the top level this turn accept the same dispatch.`,
		// info 直调回归收口指引：挂载设备不在顶层工具数组，直调未列出名会失败——经本清单重新发现
		`If a familiar tool is absent from this turn's top-level tools, it is likely mounted here: read ${XD_URL_PREFIX} to rediscover it, then write ${XD_URL_PREFIX}<tool> to execute.`,
	].join('\n');
}

/** system 段设备摘要上限（第三方摘要可能很长，只保留识别所需前缀） */
const XDEV_PROMPT_SUMMARY_CAP = 80;

/** 单行折叠文本（摘要可能含换行/制表符） */
function singleLine(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

/** system 段设备清单选项 */
export interface XdevPromptListingOptions {
	/** 是否广告 MCP 路由分组（false 时 MCP 不进清单，护 system 前缀字节稳定） */
	includeMcpRoster?: boolean;
}

/**
 * system 段紧凑设备清单（omp catalog 同款：只广告发现入口，完整清单走 read xd://）。
 * 非 MCP 设备逐条保留短摘要；MCP 设备按 server 分组只给数量，避免固定前缀被逐工具摘要撑大。
 * @param state 设备状态
 * @param options 清单选项（缺省广告 MCP 分组）
 * @returns 紧凑清单文本；无可见设备时为空串
 */
export function xdevPromptListing(
	state: XdevState,
	options?: XdevPromptListingOptions,
): string {
	const includeMcpRoster = options?.includeMcpRoster !== false;
	const entries = xdevEntries(state).filter(
		(entry) => includeMcpRoster || !entry.name.startsWith('mcp__'),
	);
	const plainRows: string[] = [];
	const mcpGroups = new Map<string, number>();
	for (const entry of entries) {
		if (entry.name.startsWith('mcp__')) {
			const server = entry.name.split('__')[1] || 'mcp';
			const key = `mcp__${server}`;
			mcpGroups.set(key, (mcpGroups.get(key) ?? 0) + 1);
			continue;
		}
		const summary = singleLine(entry.summary).slice(0, XDEV_PROMPT_SUMMARY_CAP);
		plainRows.push(`- ${XD_URL_PREFIX}${entry.name}${summary ? ` — ${summary}` : ''}`);
	}
	const mcpRows = [...mcpGroups.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([server, count]) => `- ${server}__* — ${count} tools`);
	// info 可见设备为零时不产清单段（避免空头行污染 system 前缀）
	const visibleCount = plainRows.length + [...mcpGroups.values()].reduce((sum, n) => sum + n, 0);
	if (visibleCount === 0) return '';
	return [
		`${XD_URL_PREFIX} ${visibleCount} mounted tool devices. Read ${XD_URL_PREFIX} for the full catalog with per-device summaries.`,
		...plainRows,
		...mcpRows,
		'',
		`Read ${XD_URL_PREFIX}<tool> for docs + JSON schema; write the JSON args object to ${XD_URL_PREFIX}<tool> to execute.`,
		`If a familiar tool is absent from this turn's top-level tools, it is likely mounted here: read ${XD_URL_PREFIX} to rediscover it.`,
	].join('\n');
}

/**
 * 任意激活工具的文档 + schema。设备未激活时抛错（附挂载清单）。
 * @param state 设备状态
 * @param name 设备名
 * @returns 文档文本
 */
export function xdevDocs(state: XdevState, name: string): string {
	return renderDocs(resolveRequiredXdevTool(state, name));
}

/**
 * 协议读路径的文档入口：设备文档或具名文档主题。
 * 主题机制供设备暴露多页文档（如 eval 的 xd://eval/judge）；
 * 实例可声明 docTopics 映射，未声明主题的设备读取即报错引导。
 * @param state 设备状态
 * @param name 设备名
 * @param topic 具名主题（缺省返回整机文档）
 * @returns 文档文本
 */
export function renderXdevStateDocsTopic(state: XdevState, name: string, topic?: string): string {
	const inst = resolveRequiredXdevTool(state, name);
	if (topic === undefined) return renderDocs(inst);
	// info 具名主题：实例未声明时给可自修复的错误
	const topics = inst.docTopics;
	const content = topics?.[topic];
	if (typeof content !== 'string') {
		const available = topics ? Object.keys(topics).join(', ') : '（无）';
		throw new Error(`No doc topic "${topic}" on ${XD_URL_PREFIX}${name}. Available topics: ${available}.`);
	}
	return `# ${name}/${topic}\n\n${content}`;
}

/** system 段挂载设备位次：先内联文档段，后单行目录条目。 */
export interface XdevPromptDocs {
	/** 内联文档段（预算内） */
	readonly sections: readonly string[];
	/** 单行目录条目（呈现顺序） */
	readonly catalog: ReadonlyMap<string, string>;
}

/** 文档计划选项 */
export interface XdevPromptDocsOptions {
	/** 是否包含 MCP 设备（false 时 MCP 仅经工具段/发现入口广告，护 system 前缀） */
	includeMcpRoster?: boolean;
}

/**
 * 按配置的文档策略与预算放置挂载设备。
 * 策略不内联的设备或文档超上限的设备落入目录条目。
 * @param state 设备状态
 * @param mode 文档模式（inline/builtins/catalog）
 * @param inlinePatterns builtins 模式下按 glob 匹配内联的动态设备名单
 * @param options 文档计划选项（缺省包含 MCP）
 * @returns 文档计划
 */
export function planXdevPromptDocs(
	state: XdevState,
	mode: XdevDocsMode = 'inline',
	inlinePatterns: readonly string[] = [],
	options?: XdevPromptDocsOptions,
): XdevPromptDocs {
	const sections: string[] = [];
	const catalog = new Map<string, string>();
	const inlineGlobs = compileInlineGlobs(inlinePatterns);
	const includeMcpRoster = options?.includeMcpRoster !== false;
	let used = 0;
	for (const tool of listXdevTools(state)) {
		// info MCP 设备按需排除：roster 变化不得改写 system 前缀（工具段与 xd:// 发现入口仍可见）
		if (!includeMcpRoster && tool.name.startsWith('mcp__')) {
			continue;
		}
		// info 第三方设备描述按字节截断（完整文档仍可按需读取）
		const descriptionCap = isThirdPartyXdevTool(state, tool.name) ? XDEV_EXTERNAL_DESCRIPTION_CAP : undefined;
		if (shouldInlineXdevTool(state, tool, mode, inlineGlobs)) {
			const docs = renderDocs(tool, '##', descriptionCap);
			// info 预算双闸：单设备上限 + 总量上限；超限落目录
			if (docs.length <= XDEV_DOCS_PER_DEVICE_CAP && used + docs.length <= XDEV_DOCS_TOTAL_BUDGET) {
				used += docs.length;
				sections.push(docs);
				continue;
			}
		}
		catalog.set(tool.name, promptCatalogSummary(tool, descriptionCap));
	}
	return { sections, catalog };
}

/**
 * 渲染文档计划。`routedCatalogNames`（已在别处成段列出，如 MCP 路由清单）
 * 与 `listedElsewhere`（调用方自行列出）中的设备均不出目录行，防同一设备
 * 在 system 段重复出现。
 * @param docs 文档计划
 * @param routedCatalogNames 已由路由清单段列出的设备名集合（第 2 参）
 * @param listedElsewhere 调用方已自行列出的设备名集合（第 3 参）
 * @returns system 段文本
 */
export function renderXdevPromptDocs(
	docs: XdevPromptDocs,
	routedCatalogNames?: ReadonlySet<string>,
	listedElsewhere?: ReadonlySet<string>,
): string {
	const lines: string[] = [];
	for (const [name, summary] of docs.catalog) {
		if (routedCatalogNames?.has(name) || listedElsewhere?.has(name)) continue;
		lines.push(`- ${XD_URL_PREFIX}${name} — ${summary}`);
	}
	if (lines.length === 0) return docs.sections.join('\n\n');
	const catalogSection = [
		'## Additional devices (docs on demand)',
		...lines,
		'',
		`Read ${XD_URL_PREFIX}<tool> for full docs + JSON schema before first use.`,
	].join('\n');
	return [...docs.sections, catalogSection].join('\n\n');
}

/**
 * 全量文档：计划 + 渲染一步完成（挂载 notice 携带 docs 用）。
 * @param state 设备状态
 * @param mode 文档模式
 * @param inlinePatterns glob 名单
 * @returns system 段文本
 */
export function xdevDocsAll(
	state: XdevState,
	mode: XdevDocsMode = 'inline',
	inlinePatterns: readonly string[] = [],
): string {
	return renderXdevPromptDocs(planXdevPromptDocs(state, mode, inlinePatterns));
}

/**
 * 指定挂载设备的文档（挂载 notice 用），同一预算与模式逻辑。
 * @param state 设备状态
 * @param names 设备名列表
 * @param mode 文档模式
 * @param inlinePatterns glob 名单
 * @returns 文档文本
 */
export function xdevDocsFor(
	state: XdevState,
	names: Iterable<string>,
	mode: XdevDocsMode,
	inlinePatterns: readonly string[] = [],
): string {
	const sections: string[] = [];
	const inlineGlobs = compileInlineGlobs(inlinePatterns);
	let used = 0;
	for (const name of names) {
		const tool = resolveMountedXdevTool(state, name);
		if (!tool || !shouldInlineXdevTool(state, tool, mode, inlineGlobs)) continue;
		const descriptionCap = isThirdPartyXdevTool(state, tool.name) ? XDEV_EXTERNAL_DESCRIPTION_CAP : undefined;
		const docs = renderDocs(tool, '##', descriptionCap);
		if (docs.length > XDEV_DOCS_PER_DEVICE_CAP || used + docs.length > XDEV_DOCS_TOTAL_BUDGET) continue;
		used += docs.length;
		sections.push(docs);
	}
	return sections.join('\n\n');
}

/**
 * 设备是否具备内联资格：mode 非 catalog 且（mode=inline 或 第一方 或 命中 glob）。
 * @param state 设备状态
 * @param tool 设备实例
 * @param mode 文档模式
 * @param inlineGlobs 编译后的 glob 正则
 * @returns 可内联时 true
 */
function shouldInlineXdevTool(
	state: XdevState,
	tool: XdevToolInstance,
	mode: XdevDocsMode,
	inlineGlobs: readonly RegExp[],
): boolean {
	return (
		mode !== 'catalog' &&
		(mode === 'inline' || !isThirdPartyXdevTool(state, tool.name) || inlineGlobs.some((regex) => regex.test(tool.name)))
	);
}

/**
 * 解析必需设备：未激活抛错并列出全部挂载设备名（模型可自修复）。
 * @param state 设备状态
 * @param name 设备名
 * @returns 设备实例
 */
function resolveRequiredXdevTool(state: XdevState, name: string): XdevToolInstance {
	const inst = resolveXdevTool(state, name);
	if (!inst) {
		throw new Error(
			`No such tool: ${XD_URL_PREFIX}${name}. Mounted devices: ${[...state.mountedNames].join(', ')}. Active top-level tools are also dispatchable via ${XD_URL_PREFIX}<tool>.`,
		);
	}
	return inst;
}

/**
 * 经 write xd://<tool> 执行激活的规范工具。
 * help 分流（空/?/help）返回文档；schema 校验失败错误内嵌 docs；
 * 档位 best-effort 解析（抛错则缺省，写门侧 fail-closed 到 exec）；
 * Abort 类错误原样上抛，其余错误转为 isError 文本结果（模型可恢复）。
 * @param state 设备状态
 * @param name 设备名
 * @param content 写入内容（JSON args）
 * @param opts 执行选项（signal/onUpdate/工具上下文）
 * @returns 执行结果与派发元数据
 */
export async function dispatchXdevTool(
	state: XdevState,
	name: string,
	content: string,
	opts?: {
		signal?: AbortSignal;
		onUpdate?: (partial: { content?: unknown; details?: unknown; isError?: boolean }) => void;
		context?: Record<string, unknown>;
	},
): Promise<{ result: { text: string; details?: unknown; isError?: boolean; images?: XdevImageBlock[] }; xdev: XdevDispatch }> {
	// info xdev 累积构建：错误返回时携带已解析的元数据供渲染层使用
	let xdev: XdevDispatch = { tool: name, mode: 'execute' };
	try {
		const canonical = resolveRequiredXdevTool(state, name);
		// info 执行装饰器（权限门等）：经派发解析入口取装饰后实例；schema/描述仍取自原实例
		const executable = resolveXdevExecutableForDispatch(state, canonical.name) ?? canonical;

		// info help 分流：空/?/help 返回完整文档
		if (HELP_CONTENT_RE.test(content)) {
			return {
				result: { text: renderDocs(canonical) },
				xdev: { tool: name, mode: 'help' },
			};
		}

		// info args 解析与校验（违规错误内嵌 docs）
		const validated = parseDeviceArgs(executable, content, () => renderDocs(canonical));
		// info 记录被包裹工具的审批档位（best-effort：抛错则缺省）
		let tier: UrlToolTier | undefined;
		try {
			tier = executable.approvalTier?.(validated);
		} catch {
			tier = undefined;
		}
		xdev = { ...xdev, args: validated, tier };
		// info 只读提示采集（工具元数据；派发时刻固化，不受后续工具刷新影响）
		const readOnlyHint = readOnlyHintResolver?.(canonical.name);
		if (readOnlyHint !== undefined) xdev = { ...xdev, readOnlyHint };
		// info 内层部分流式更新包装为 xdev 派发元数据转发
		const innerOnUpdate = opts?.onUpdate
			? (partial: { content?: unknown; details?: unknown; isError?: boolean }) =>
					opts.onUpdate?.({
						content: partial.content,
						details: { xdev: { ...xdev, inner: partial.details } },
						isError: partial.isError,
					})
			: undefined;
		// info 执行（档位重解析回调回写 xdev.tier）；
		// info 上下文经 options 形态透传（实例 execute 消费 xdevApproved/onXdevTierResolved）
		const executionOptions = opts?.context
			? {
					signal: opts.signal,
					onUpdate: innerOnUpdate,
					context: {
						...opts.context,
						onXdevTierResolved: (effectiveTier: UrlToolTier) => {
							xdev = { ...xdev, tier: effectiveTier };
						},
					},
				}
			: { signal: opts?.signal, onUpdate: innerOnUpdate };
		const result = await executable.execute(validated, executionOptions);
		return { result, xdev: { ...xdev, inner: result.details } };
	} catch (error) {
		// info Abort 类错误原样上抛（中止语义不可吞）
		if (
			opts?.signal?.aborted ||
			(error instanceof Error && (error.name === 'AbortError' || error.name === 'ToolAbortError'))
		) {
			throw error;
		}
		// info 其余错误转为 isError 文本结果（模型可恢复重试）
		return {
			result: {
				text: error instanceof Error ? error.message : String(error),
				isError: true,
			},
			xdev,
		};
	}
}
