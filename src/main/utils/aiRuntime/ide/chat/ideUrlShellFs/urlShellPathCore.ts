/**
 * URL 路径词法核心：scheme:// 路径的切分、归一与段编解码。
 *
 * 负责把 `scheme://rest` 解析为根 + 路径段（authority 是否参与 `..` 解析
 * 由 SchemeSpec.pathAuthority 决定），并提供与协议 handler 一致的段编解码。
 */
import type { SchemeSpec } from '../ideUrlRouterTypes';
import { UrlFsError } from './types';

/** `scheme://` 形态识别正则（唯一进入 URL 文件系统的输入形态） */
const URL_PATH_RE = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/is;

/** URL 路径在挂载根处的切分结果 */
export interface UrlShellPath {
	/** 小写 scheme */
	scheme: string;
	/** 挂载根：authority 是路径段时为 `scheme://`，否则为 `scheme://<authority>` */
	root: string;
	/** 根以下的原始（可能百分号编码）路径段 */
	segments: string[];
}

/**
 * 判断输入是否拼写为 `scheme://…`：命令改写只把该形态交给 URL 处理。
 * @param input 待判断输入
 * @returns 层级 URL 形态时 true
 */
export function isUrlShellPath(input: string): boolean {
	return URL_PATH_RE.test(input);
}

/**
 * 从 URL 或原始串提取小写 scheme；非 URL 形态原样返回。
 * @param url 输入串
 * @returns 小写 scheme
 */
export function urlShellSchemeOf(url: string): string {
	return URL_PATH_RE.exec(url)?.[1].toLowerCase() ?? url;
}

/**
 * 把 `scheme://rest` 切分为根与路径段。
 *
 * pathAuthority scheme 的 authority 就是根下首段（local://a/b）；其余 scheme
 * 的 authority 参与 `..` 解析（skill://a/.. 是 skill://）。远端 scheme 不在
 * 本地折叠 `..`（可能跨 symlink 或账号边界），且绝不弹出 authority。
 * @param input 层级 URL 输入
 * @param spec 所属 scheme 的声明
 * @returns 切分结果；非 URL 形态抛 EINVAL
 */
export function parseUrlShellPath(input: string, spec: Pick<SchemeSpec, 'pathAuthority' | 'backing'>): UrlShellPath {
	const match = URL_PATH_RE.exec(input);
	if (!match) throw new UrlFsError('EINVAL', `Not a URL path: ${input}`);
	const scheme = match[1].toLowerCase();
	// info 远端且非路径 authority：authority 独立保留，段不参与本地折叠
	if (spec.backing === 'remote' && !spec.pathAuthority) {
		const [authority, ...segments] = match[2].split('/');
		return { scheme, root: `${scheme}://${authority}`, segments };
	}
	// info 词法折叠 `.` 与 `..`；空段丢弃
	const segments: string[] = [];
	for (const part of match[2].split('/')) {
		if (part === '' || part === '.') continue;
		if (part === '..') segments.pop();
		else segments.push(part);
	}
	// info pathAuthority：authority 就是首段路径，根为裸 scheme://，段保留全部
	if (spec.pathAuthority) return { scheme, root: `${scheme}://`, segments };
	return { scheme, root: `${scheme}://${segments[0] ?? ''}`, segments: segments.slice(1) };
}

/**
 * 在 URL 尾部追加段，避免裸 `scheme://` 后出现双斜杠。
 * @param url 基础 URL
 * @param segments 待追加的段
 * @returns 拼接后的 URL
 */
export function appendUrlShellSegments(url: string, segments: readonly string[]): string {
	if (segments.length === 0) return url;
	const trimmed = url.replace(/\/+$/, '');
	// info 裁尾后以 `:` 结尾说明基础串是裸 scheme://，段直接跟在 `//` 之后
	return trimmed.endsWith(':') ? `${trimmed}//${segments.join('/')}` : `${trimmed}/${segments.join('/')}`;
}

/**
 * 把切分结果还原为规范 URL 串。
 * @param target 切分结果
 * @returns 规范 URL
 */
export function formatUrlShellPath(target: UrlShellPath): string {
	return appendUrlShellSegments(target.root, target.segments);
}

/** 需百分号编码的高位/符号字符集（WHATWG URL 会剥除或切分的字符 + 反斜杠等） */
const SEGMENT_ENCODE_EXTRA = '"#%<>?[\\]^`{|}';

/**
 * 判定字符是否需要百分号编码：ASCII 控制字符（0x00-0x20）、0x7F 与高位符号字符。
 * @param char 单字符
 * @returns 需编码时 true
 */
function needsSegmentEncoding(char: string): boolean {
	const code = char.charCodeAt(0);
	return code <= 0x20 || code === 0x7f || SEGMENT_ENCODE_EXTRA.includes(char);
}

/**
 * 把原始条目名编码为 URL 段；decodeUrlShellSegment 可精确还原。
 * @param name 原始条目名
 * @returns 百分号编码后的段
 */
export function encodeUrlShellSegment(name: string): string {
	return name.replace(/[\s\S]/g, (char) =>
		needsSegmentEncoding(char)
			? `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
			: char,
	);
}

/**
 * 把 URL 段解码为条目名（与协议 handler 的解码口径一致）。
 * @param segment 原始段
 * @returns 条目名；畸形编码或段内含路径分隔符时抛 EINVAL
 */
export function decodeUrlShellSegment(segment: string): string {
	let name: string;
	try {
		name = decodeURIComponent(segment);
	} catch {
		throw new UrlFsError('EINVAL', `Malformed percent-encoding in path segment: ${segment}`);
	}
	if (name.includes('/') || name === '.' || name === '..') {
		throw new UrlFsError('EINVAL', `Path segment does not name a single entry: ${segment}`);
	}
	return name;
}

/**
 * 基础 URL + 根相对路径（原生遍历结果）拼接，段逐个百分号编码。
 * @param base 基础 URL
 * @param relative 以 `/` 分隔的相对路径
 * @returns 拼接后的 URL
 */
export function joinUrlShellPath(base: string, relative: string): string {
	return appendUrlShellSegments(
		base,
		relative
			.split('/')
			.filter((name) => name.length > 0)
			.map((name) => encodeUrlShellSegment(name)),
	);
}
