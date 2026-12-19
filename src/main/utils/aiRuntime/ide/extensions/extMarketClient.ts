/**
 * extMarketClient — Open VSX 市场客户端（搜索 / 扩展详情 / 下载地址解析）。
 *
 * 所有响应都经手写 schema 校验：结构非法直接抛错，避免脏数据流入安装链路。
 * 网络访问通过依赖注入（默认 axios），单测可替换为固定 fixture，不发真实网络。
 */
import axios from 'axios';
import { resolveDownloadProxy } from '../../core/downloadProxyStore';
import { resolveDownloadProxyFetch } from '../../core/downloadProxyFetch';

/** 默认市场源（Open VSX 官方） */
export const DEFAULT_MARKETPLACE_URL = 'https://open-vsx.org';

/** 市场请求超时（毫秒） */
const REQUEST_TIMEOUT_MS = 30_000;

/** 搜索默认返回条数 */
const DEFAULT_SEARCH_SIZE = 20;

/** 市场请求依赖（便于单测注入替身） */
export interface ExtMarketDeps {
	/** 发起 JSON GET，返回状态码与已解析响应体 */
	getJson: (url: string) => Promise<{ status: number; data: unknown }>;
}

/** 市场客户端调用选项 */
export interface ExtMarketOptions {
	/** 市场源地址（默认 Open VSX 官方；P1-2 起由设置覆盖） */
	marketplaceUrl?: string;
	/** 请求依赖（默认 axios） */
	deps?: ExtMarketDeps;
	/** 搜索返回条数（默认 20） */
	size?: number;
}

/** 搜索条目 */
export interface ExtSearchItem {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 扩展名 */
	name: string;
	/** 发布者 */
	publisher: string;
	/** 版本号 */
	version: string;
	/** 展示名 */
	displayName: string;
	/** 简介 */
	description: string;
	/** 下载量 */
	downloadCount: number;
	/** 图标地址（市场响应含 files.icon 时透传；缺失不出现） */
	iconUrl?: string;
	/** 平均评分 0~5（市场响应含 averageRating 时透传；缺失不出现） */
	rating?: number;
	/** 发布者认证蓝勾（市场响应含 verified 时透传；缺失不出现） */
	verified?: boolean;
	/** 发布时间戳（毫秒，由 timestamp 归一；缺失不出现） */
	publishedDate?: number;
}

/** 扩展详情 */
export interface ExtDetail {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 扩展名 */
	name: string;
	/** 发布者 */
	publisher: string;
	/** 版本号 */
	version: string;
	/** 展示名 */
	displayName: string;
	/** 简介 */
	description: string;
	/** 下载量 */
	downloadCount: number;
	/** 图标地址（市场响应含 files.icon 时透传；缺失不出现） */
	iconUrl?: string;
	/** 平均评分 0~5（市场响应含 averageRating 时透传；缺失不出现） */
	rating?: number;
	/** 发布者认证蓝勾（市场响应含 verified 时透传；缺失不出现） */
	verified?: boolean;
	/** 发布时间戳（毫秒，由 timestamp 归一；缺失不出现） */
	publishedDate?: number;
	/** 许可协议（缺失为空串） */
	license: string;
	/** README 地址（缺失为 null） */
	readmeUrl: string | null;
	/** 下载地址（必须 https 且主机与市场源一致） */
	downloadUrl: string;
}

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取字符串字段（缺失或类型不符返回 null） */
function readString(source: Record<string, unknown>, key: string): string | null {
	const value = source[key];
	return typeof value === 'string' && value.length > 0 ? value : null;
}

/** 读取数字字段（缺失或类型不符返回 0） */
function readNumber(source: Record<string, unknown>, key: string): number {
	const value = source[key];
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** 读取嵌套对象字段（缺失或类型不符返回 null） */
function readRecord(source: Record<string, unknown>, key: string): Record<string, unknown> | null {
	const value = source[key];
	return isRecord(value) ? value : null;
}

/** 读取可选字符串字段（缺失或类型不符返回 undefined，不参与条目校验） */
function readOptionalString(source: Record<string, unknown>, key: string): string | undefined {
	const value = source[key];
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** 读取可选数字字段（缺失或非有限数返回 undefined） */
function readOptionalNumber(source: Record<string, unknown>, key: string): number | undefined {
	const value = source[key];
	return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 读取可选布尔字段（缺失或类型不符返回 undefined） */
function readOptionalBoolean(source: Record<string, unknown>, key: string): boolean | undefined {
	const value = source[key];
	return typeof value === 'boolean' ? value : undefined;
}

/** 读取发布时间戳（数字直接取毫秒，ISO 字符串按 Date.parse 归一；非法返回 undefined） */
function readTimestamp(source: Record<string, unknown>, key: string): number | undefined {
	const value = source[key];
	if (typeof value === 'number' && Number.isFinite(value)) {
		return value;
	}
	if (typeof value === 'string' && value.length > 0) {
		const parsed = Date.parse(value);
		return Number.isFinite(parsed) ? parsed : undefined;
	}
	return undefined;
}

/** 从响应中提取可选市场展示字段（iconUrl/rating/verified/publishedDate，缺失不出现） */
function readMarketEnrichment(
	raw: Record<string, unknown>,
	iconFiles: Record<string, unknown> | null
): Pick<ExtSearchItem, 'iconUrl' | 'rating' | 'verified' | 'publishedDate'> {
	const iconUrl = iconFiles ? readOptionalString(iconFiles, 'icon') : undefined;
	const rating = readOptionalNumber(raw, 'averageRating');
	const verified = readOptionalBoolean(raw, 'verified');
	const publishedDate = readTimestamp(raw, 'timestamp');
	return {
		...(iconUrl ? { iconUrl } : {}),
		...(rating !== undefined ? { rating } : {}),
		...(verified !== undefined ? { verified } : {}),
		...(publishedDate !== undefined ? { publishedDate } : {}),
	};
}

/** 归一化市场源地址：去尾部斜杠，非 https 时回落默认源 */
export function normalizeMarketplaceUrl(raw?: string): string {
	if (!raw) {
		return DEFAULT_MARKETPLACE_URL;
	}
	const trimmed = raw.trim().replace(/\/+$/, '');
	if (!/^https:\/\//i.test(trimmed)) {
		return DEFAULT_MARKETPLACE_URL;
	}
	return trimmed;
}

/** 默认依赖实现（axios） */
function createDefaultDeps(): ExtMarketDeps {
	return {
		/** 发起 JSON GET，非 2xx 也返回状态码由调用方判定 */
		getJson: async (url: string) => {
			// info 本地下载代理启用时走代理 fetch，未启用时保留 axios 原链路
			const proxy = resolveDownloadProxy();
			if (proxy.enabled && proxy.url) {
				const controller = new AbortController();
				const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
				try {
					const fetchImpl = await resolveDownloadProxyFetch(globalThis.fetch);
					const response = await fetchImpl(url, { signal: controller.signal });
					const text = await response.text();
					let data: unknown = text;
					try {
						data = text ? JSON.parse(text) : null;
					} catch {
						data = text;
					}
					return { status: response.status, data };
				} finally {
					clearTimeout(timer);
				}
			}
			const response = await axios.get(url, {
				timeout: REQUEST_TIMEOUT_MS,
				validateStatus: () => true,
			});
			return { status: response.status, data: response.data };
		},
	};
}

/** 拆分扩展 id（publisher.name）；非法时抛错 */
export function splitExtensionId(id: string): { namespace: string; name: string } {
	const dotIndex = id.indexOf('.');
	if (dotIndex <= 0 || dotIndex === id.length - 1) {
		throw new Error(`扩展 id 非法：${id}（应形如 publisher.name）`);
	}
	return { namespace: id.slice(0, dotIndex), name: id.slice(dotIndex + 1) };
}

/** 校验下载地址：必须 https，且主机与市场源一致 */
export function assertTrustedDownloadUrl(url: string, marketplaceUrl: string): string {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new Error(`下载地址非法：${url}`);
	}
	if (parsed.protocol !== 'https:') {
		throw new Error(`下载地址必须是 https：${url}`);
	}
	const expected = new URL(normalizeMarketplaceUrl(marketplaceUrl));
	if (parsed.host !== expected.host) {
		throw new Error(`下载地址主机与市场源不一致：${parsed.host} ≠ ${expected.host}`);
	}
	return url;
}

/** 把单个搜索结果归一化为条目；缺关键字段时抛错 */
function toSearchItem(raw: unknown, index: number): ExtSearchItem {
	if (!isRecord(raw)) {
		throw new Error(`市场搜索响应格式非法：第 ${index + 1} 项不是对象`);
	}
	const name = readString(raw, 'name');
	const namespace = readString(raw, 'namespace');
	const version = readString(raw, 'version');
	if (!name || !namespace || !version) {
		throw new Error(`市场搜索响应格式非法：第 ${index + 1} 项缺少 name/namespace/version`);
	}
	return {
		id: `${namespace}.${name}`,
		name,
		publisher: namespace,
		version,
		displayName: readString(raw, 'displayName') ?? name,
		description: readString(raw, 'description') ?? '',
		downloadCount: readNumber(raw, 'downloadCount'),
		// info 市场展示字段尽力透传：缺失时保持 undefined（渲染层按缺失降级隐藏）
		...readMarketEnrichment(raw, readRecord(raw, 'files')),
	};
}

/** 搜索扩展；响应非法时抛错（不发真实网络时可注入 deps） */
export async function searchExtensions(query: string, options: ExtMarketOptions = {}): Promise<ExtSearchItem[]> {
	const base = normalizeMarketplaceUrl(options.marketplaceUrl);
	const deps = options.deps ?? createDefaultDeps();
	const size = options.size ?? DEFAULT_SEARCH_SIZE;
	const url = `${base}/api/-/search?query=${encodeURIComponent(query)}&size=${size}`;
	const { status, data } = await deps.getJson(url);
	if (status < 200 || status >= 300) {
		throw new Error(`市场搜索失败（HTTP ${status}）`);
	}
	const extensions = isRecord(data) ? data.extensions : undefined;
	if (!Array.isArray(extensions)) {
		throw new Error('市场搜索响应格式非法：缺少 extensions 数组');
	}
	return extensions.map((item, index) => toSearchItem(item, index));
}

/** 取扩展详情（可指定版本，不传取 latest）；响应非法时抛错 */
export async function getExtensionDetail(
	id: string,
	options: ExtMarketOptions & { version?: string } = {}
): Promise<ExtDetail> {
	const { namespace, name } = splitExtensionId(id);
	const base = normalizeMarketplaceUrl(options.marketplaceUrl);
	const deps = options.deps ?? createDefaultDeps();
	const versionSegment = options.version ? `/${encodeURIComponent(options.version)}` : '';
	const url = `${base}/api/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}${versionSegment}`;
	const { status, data } = await deps.getJson(url);
	if (status < 200 || status >= 300) {
		throw new Error(`获取扩展详情失败（HTTP ${status}）：${id}`);
	}
	if (!isRecord(data)) {
		throw new Error('扩展详情响应格式非法：响应体不是对象');
	}
	const version = readString(data, 'version');
	if (!version) {
		throw new Error('扩展详情响应格式非法：缺少 version');
	}
	const files = readRecord(data, 'files');
	const downloadUrl = files ? readString(files, 'download') : null;
	if (!downloadUrl) {
		throw new Error('扩展详情响应格式非法：缺少 files.download');
	}
	return {
		id,
		name: readString(data, 'name') ?? name,
		publisher: readString(data, 'namespace') ?? namespace,
		version,
		displayName: readString(data, 'displayName') ?? name,
		description: readString(data, 'description') ?? '',
		downloadCount: readNumber(data, 'downloadCount'),
		license: readString(data, 'license') ?? '',
		readmeUrl: files ? readString(files, 'readme') : null,
		downloadUrl: assertTrustedDownloadUrl(downloadUrl, base),
		// info 详情头部同口径展示字段：与搜索条目一致按缺失不出现
		...readMarketEnrichment(data, files),
	};
}

/** 市场可达性探测结果 */
export interface MarketplaceProbeResult {
	/** 是否可达 */
	ok: boolean;
	/** 生效的市场源地址（归一后） */
	url: string;
	/** 失败原因（可达时不返回） */
	error?: string;
}

/** 转错误消息（Error 优先取 message） */
function toErrorMessage(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

/** 探测市场源可达性（返回结论而非抛错，供面板如实提示失败原因） */
export async function probeMarketplace(options: ExtMarketOptions = {}): Promise<MarketplaceProbeResult> {
	const base = normalizeMarketplaceUrl(options.marketplaceUrl);
	const deps = options.deps ?? createDefaultDeps();
	try {
		const { status } = await deps.getJson(`${base}/api/-/search?query=&size=1`);
		if (status >= 200 && status < 300) {
			return { ok: true, url: base };
		}
		return { ok: false, url: base, error: `HTTP ${status}` };
	} catch (error) {
		return { ok: false, url: base, error: toErrorMessage(error) };
	}
}

/** 拼接扩展下载地址（纯计算，不发网络）；主机与协议校验不通过时抛错 */
export function resolveDownloadUrl(id: string, version: string, options: ExtMarketOptions = {}): string {
	const { namespace, name } = splitExtensionId(id);
	const base = normalizeMarketplaceUrl(options.marketplaceUrl);
	const fileName = `${namespace}.${name}-${version}.vsix`;
	const url = `${base}/api/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/${encodeURIComponent(
		version
	)}/file/${encodeURIComponent(fileName)}`;
	return assertTrustedDownloadUrl(url, base);
}
