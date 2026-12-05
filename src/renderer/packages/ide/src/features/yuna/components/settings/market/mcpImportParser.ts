/**
 * 市场页 MCP JSON 多格式解析器（纯函数，供 McpJsonImportDialog 与单测使用）
 *
 * 解析优先级（宽松识别，逐层回退）：
 *   1) { mcpServers: { <name>: { command/url, ... } } }  ← Claude Desktop / Cursor
 *   2) { mcpServers: [ { name, ... }, ... ] }            ← 数组形式
 *   3) { <name>: { command/url, ... } }                  ← 顶层即 server 表（无 mcpServers 包裹）
 *   4) { name, transport, ... }                          ← 单 server 对象
 *
 * 归一规则：
 *   - command 存在 → transport 'stdio'；url 存在 → 'sse'（含 eventsource/SSE 提示）否则 'http'
 *   - 既无 command 也无 url 的条目 → 丢弃并计入 warnings
 *   - id 生成：slug(name)；enabled: true；autoStart 默认 true
 */

import { parseJsonWithRepair } from '../../../../../../../../../shared/ide/jsonParse';
import type { McpServerConfig } from '../../../types/mcpTypes';

/** 解析结果：servers 为归一化列表；warnings 记录被丢弃的条目 */
export interface McpImportParseResult {
	/** 归一化后的 server 配置列表 */
	servers: McpServerConfig[];
	/** 解析警告（非法条目丢弃原因，含条目名/序号） */
	warnings: string[];
}

/** 未知形状的 server 原始条目（宽松对象访问） */
type RawServerEntry = Record<string, unknown>;

/** 由名称生成稳定 slug id（非 [a-z0-9-_] 字符折叠为连字符，空名回退时间戳） */
export function slugifyServerId(name: string): string {
	const slug = name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9-_]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return slug.length > 0 ? slug : `mcp-${Date.now()}`;
}

/** 判断值是否为普通对象（排除数组与 null） */
function isPlainObject(value: unknown): value is RawServerEntry {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 提取字符串字段（非字符串返回 undefined） */
function asString(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** 提取字符串数组（过滤非字符串项；无有效项返回 undefined） */
function asStringArray(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}
	const items = value.filter((item): item is string => typeof item === 'string');
	return items.length > 0 ? items : undefined;
}

/** 提取字符串键值表（过滤非字符串值；无有效项返回 undefined） */
function asStringRecord(value: unknown): Record<string, string> | undefined {
	if (!isPlainObject(value)) {
		return undefined;
	}
	const entries = Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
	return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** 按 url 内容归一 transport（含 eventsource/SSE 提示 → sse，否则 http） */
function normalizeTransport(entry: RawServerEntry): 'stdio' | 'sse' | 'http' {
	if (asString(entry.command)) {
		return 'stdio';
	}
	const url = asString(entry.url) ?? '';
	const explicit = asString(entry.transport);
	if (explicit === 'sse' || explicit === 'http') {
		return explicit;
	}
	return /eventsource|\/sse(\?|#|$)/i.test(url) ? 'sse' : 'http';
}

/** 将单个原始条目归一为 McpServerConfig；既无 command 也无 url 时返回 null（非法条目） */
function normalizeServerEntry(name: string, entry: RawServerEntry): McpServerConfig | null {
	const command = asString(entry.command);
	const url = asString(entry.url);
	if (!command && !url) {
		return null;
	}
	const transport = normalizeTransport(entry);
	const server: McpServerConfig = {
		// info IDE 级导入统一挂 ide. 前缀（宿主端以此识别 IDE 专属注册）
		id: `ide.${slugifyServerId(name)}`,
		name,
		enabled: entry.enabled === false ? false : true,
		transport,
		autoStart: entry.autoStart === false ? false : true,
		timeout: typeof entry.timeout === 'number' && entry.timeout > 0 ? entry.timeout : 30000,
	};
	if (transport === 'stdio') {
		server.command = command;
		const args = asStringArray(entry.args);
		if (args) {
			server.args = args;
		}
		const env = asStringRecord(entry.env);
		if (env) {
			server.env = env;
		}
	} else {
		server.url = url;
		const headers = asStringRecord(entry.headers);
		if (headers) {
			server.headers = headers;
		}
	}
	return server;
}

/** 判断条目是否为合法 server 对象形状（含 command/url/args 任一安装字段） */
function looksLikeServerEntry(entry: unknown): entry is RawServerEntry {
	return isPlainObject(entry) && (asString(entry.command) !== undefined || asString(entry.url) !== undefined);
}

/** 归一 mcpServers 对象表（Claude Desktop / Cursor 形式），逐条收集丢弃警告 */
function parseServerRecord(
	table: Record<string, unknown>,
	origin: string,
	warnings: string[]
): McpServerConfig[] {
	const servers: McpServerConfig[] = [];
	for (const [name, entry] of Object.entries(table)) {
		if (!looksLikeServerEntry(entry)) {
			warnings.push(`${origin}: "${name}" 已丢弃（既无 command 也无 url）`);
			continue;
		}
		const server = normalizeServerEntry(name, entry);
		if (server) {
			servers.push(server);
		} else {
			warnings.push(`${origin}: "${name}" 已丢弃（既无 command 也无 url）`);
		}
	}
	return servers;
}

/** 归一 mcpServers 数组（条目自带 name 字段），逐条收集丢弃警告 */
function parseServerArray(items: unknown[], warnings: string[]): McpServerConfig[] {
	const servers: McpServerConfig[] = [];
	items.forEach((item, index) => {
		if (!looksLikeServerEntry(item)) {
			warnings.push(`第 ${index + 1} 项已丢弃（既无 command 也无 url）`);
			return;
		}
		const name = asString(item.name) ?? `server-${index + 1}`;
		const server = normalizeServerEntry(name, item);
		if (server) {
			servers.push(server);
		} else {
			warnings.push(`第 ${index + 1} 项已丢弃（既无 command 也无 url）`);
		}
	});
	return servers;
}

/**
 * 解析 MCP JSON 文本为归一化 server 列表。
 * 畸形 JSON 抛错（调用方呈现错误态）；非法条目不中断解析，计入 warnings。
 */
export function parseMcpImportJson(text: string): McpImportParseResult {
	let parsed: unknown;
	try {
		parsed = parseJsonWithRepair<unknown>(text);
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(`invalid-json: ${detail}`);
	}
	const warnings: string[] = [];
	const root = parsed;

	// info 优先级 1/2：mcpServers 包裹（对象表或数组）
	if (isPlainObject(root) && 'mcpServers' in root) {
		const inner = root.mcpServers;
		if (isPlainObject(inner)) {
			const servers = parseServerRecord(inner, 'mcpServers', warnings);
			return { servers, warnings };
		}
		if (Array.isArray(inner)) {
			const servers = parseServerArray(inner, warnings);
			return { servers, warnings };
		}
		throw new Error('invalid-json');
	}

	// info 优先级 3：顶层即 server 表（全部值均为 server 形状对象）
	if (isPlainObject(root)) {
		const values = Object.values(root);
		if (values.length > 0 && values.every((entry) => looksLikeServerEntry(entry))) {
			const servers = parseServerRecord(root, 'servers', warnings);
			return { servers, warnings };
		}
		// info 优先级 4：单 server 对象（name + command/url 直挂顶层）
		if (looksLikeServerEntry(root)) {
			const name = asString(root.name) ?? 'unnamed-server';
			const server = normalizeServerEntry(name, root);
			if (server) {
				return { servers: [server], warnings };
			}
		}
		throw new Error('invalid-json');
	}

	throw new Error('invalid-json');
}

/**
 * 计算导入冲突：与现有 server 同名（不区分大小写）即视为覆盖冲突。
 * 返回冲突的 server name 集合（小写），供弹窗标红提示。
 */
export function findImportConflicts(
	incoming: McpServerConfig[],
	existing: McpServerConfig[]
): Set<string> {
	const existingNames = new Set(existing.map((server) => server.name.trim().toLowerCase()));
	const conflicts = new Set<string>();
	for (const server of incoming) {
		if (existingNames.has(server.name.trim().toLowerCase())) {
			conflicts.add(server.name.trim().toLowerCase());
		}
	}
	return conflicts;
}
