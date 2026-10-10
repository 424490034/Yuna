/**
 * extManifestNls — 扩展清单/贡献点里的 `%key%` NLS 占位符解析。
 *
 * 扩展常把 title/description 写成 `%key%`（真实文案在扩展目录的 `package.nls.json`），
 * 直接展示会出现 `%settings.cosy…%` 这类乱码。本模块按扩展目录读取该 JSON 并替换；
 * 键缺失时保留原占位符（与 VS Code 行为一致），单个扩展的 NLS 文件损坏不影响其余数据。
 *
 * 解析结果按目录缓存（模块级 Map）：扩展安装目录在运行期只增不改（升级即换新版本目录），
 * 同一目录的 nls 表不会变化，缓存安全。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';

/** 模块级缓存：扩展目录绝对路径 → （nls 键表 或 null 表示不存在/不可读） */
const cache = new Map<string, Record<string, string> | null>();

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取扩展目录下的 nls 键表（缺失/损坏/结构非法返回 null 并缓存） */
async function readNlsTable(extensionDir: string): Promise<Record<string, string> | null> {
	const cached = cache.get(extensionDir);
	if (cached !== undefined) {
		return cached;
	}
	let table: Record<string, string> | null = null;
	try {
		const raw = await fsp.readFile(path.join(extensionDir, 'package.nls.json'), 'utf8');
		const parsed: unknown = JSON.parse(raw);
		if (isRecord(parsed)) {
			const entries: Array<[string, string]> = [];
			for (const [key, value] of Object.entries(parsed)) {
				if (typeof value === 'string') {
					entries.push([key, value]);
				}
			}
			table = Object.fromEntries(entries);
		}
	} catch {
		table = null;
	}
	cache.set(extensionDir, table);
	return table;
}

/** 判定字符串是否为 `%key%` 占位符形态 */
function looksLikePlaceholder(value: string): boolean {
	return value.length >= 2 && value.startsWith('%') && value.endsWith('%');
}

/** 读取扩展目录的 nls 键表（缺失/损坏返回 null；带缓存，供调用方判空） */
export async function readExtensionNlsTable(extensionDir: string): Promise<Record<string, string> | null> {
	return readNlsTable(extensionDir);
}

/**
 * 解析单个字符串中的 NLS 占位符。
 * 非 `%key%` 形态原样返回；键在 nls 表中缺失时保留原占位符。
 */
export async function resolveExtensionNlsString(extensionDir: string, value: string): Promise<string> {
	if (!looksLikePlaceholder(value)) {
		return value;
	}
	const key = value.slice(1, -1);
	const table = await readNlsTable(extensionDir);
	if (!table) {
		return value;
	}
	const resolved = table[key];
	return typeof resolved === 'string' ? resolved : value;
}

/**
 * 深度遍历任意 JSON 值，替换其中全部字符串项的 `%key%` 占位符。
 * 对象键名不参与替换（VS Code 的占位符只出现在字符串值里）；遍历深度封顶防循环引用与超深结构。
 */
export async function resolveExtensionNlsValue(extensionDir: string, value: unknown, depth = 0): Promise<unknown> {
	if (depth > 8) {
		return value;
	}
	if (typeof value === 'string') {
		return resolveExtensionNlsString(extensionDir, value);
	}
	if (Array.isArray(value)) {
		const result: unknown[] = [];
		for (const item of value) {
			result.push(await resolveExtensionNlsValue(extensionDir, item, depth + 1));
		}
		return result;
	}
	if (isRecord(value)) {
		const result: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value)) {
			result[key] = await resolveExtensionNlsValue(extensionDir, item, depth + 1);
		}
		return result;
	}
	return value;
}

/** 供测试复位缓存（生产不调用） */
export function resetExtensionNlsCacheForTest(): void {
	cache.clear();
}
