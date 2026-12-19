/**
 * ideReadDocTopics — read 工具的按需文档主题（help://read/sources、help://read/urls）。
 *
 * 长尾选择器与内部 URL 子路径语法不进入每请求的工具描述：
 * 工具描述只保留入口，模型需要时用 read 读取对应主题。
 */

import { resolvePromptText } from '../prompts/builtinPromptCatalog';
import { IdeUrlRouter } from './ideUrlRouterCore';

/** read 来源选择器文档 key（resources/builtin-prompts/tool/read-sources.md） */
const READ_SOURCES_KEY = 'tool.read.sources';

/** 目录缺失时的兜底正文（与 read-sources.md 保持一致） */
const FALLBACK_READ_SOURCES_DOC = [
	'`read` selectors (and `write` targets) for sources other than text files, directories and URLs.',
	'',
	'- SQLite: file.db tables; :table schema/rows; :table:key by primary key; ?limit=, ?where=, ?q=SELECT.',
	'- Archives: ZIP/JAR/APK/WHL, compressed TAR, RAR/7z/ISO/CAB/DEB/RPM/CPIO/AR/LZH/ARJ/ASAR, compressed streams; member via archive.ext:member/path.',
	'- JSON/JSONL/NDJSON: file.json?q=<jq filter>',
	'  - &raw=true unquoted strings, &compact=true one-line values, &offset=&limit= page array elements or result values.',
	'  - `&` inside the filter must be encoded as %26.',
	'  - Output is text, not one JSON document; follow its continuation hint for the next page.',
	'- Executables (ELF/PE/Mach-O, extensionless ok): overview + function list.',
	'  - :<func|0xaddr> pseudocode, :<func>:asm, :imports, :exports, :strings, :xrefs:<func|0xaddr>.',
	'  - Line ranges apply after the view (bin:main:10-40).',
	'  - Universal Mach-O: host-arch slice by default, bin:@<arch> picks another (bin:@x86_64:main).',
	'- Video requires ffmpeg/ffprobe: bare preview grid+metadata, :412 frame, :1h5m42s/:90s/:01:23 time.',
	'- SVG/SVGZ default text; :img rasterizes an SVG/SVGZ into an image, :raw original.',
	'  - Raster images (PNG, JPEG) need no selector; :img rejects them.',
	'- Merge conflicts: :conflicts lists one line per unresolved merge block.',
	'- `write` targets:',
	'  - archive.ext:member: ZIP/tar families and .asar writable, others read-only.',
	'  - db.sqlite:table: insert.',
	'  - db.sqlite:table:key: JSON update, empty content deletes.',
].join('\n');

/** 读取来源选择器文档（内置目录优先，缺条目回退内置文本） */
export function buildReadSourcesDoc(): string {
	try {
		return resolvePromptText(READ_SOURCES_KEY)?.text ?? FALLBACK_READ_SOURCES_DOC;
	} catch {
		return FALLBACK_READ_SOURCES_DOC;
	}
}

/**
 * 构建 read 设备的按需文档主题。
 * urls 只包含当前会话已注册 scheme 的长尾语法（可用性门禁与 promptDoc 同口径）。
 * @returns 主题名 → 文档正文
 */
export function buildReadDocTopics(): Record<string, string> {
	const urls = IdeUrlRouter.instance()
		.reference()
		.map((line) => `- ${line}`)
		.join('\n');
	return {
		sources: buildReadSourcesDoc(),
		urls,
	};
}

/**
 * 当 xd:// 按需文档不可达时，把长尾说明内联到工具描述。
 * @param topics 按需文档主题（缺省现算）
 * @returns 可直接追加到描述末尾的文本
 */
export function formatReadDocTopicsInline(topics: Record<string, string> = buildReadDocTopics()): string {
	const urls = topics.urls ? `\n\nInternal URL sub-paths:\n${topics.urls}` : '';
	return `\n\n${topics.sources}${urls}`;
}
