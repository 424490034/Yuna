/**
 * write 工具结果展示的纯函数核心：图元围栏识别、行数统计、可执行与二进制判定。
 *
 * 数据全部来自真实工具 args（path/content）与 result 文本，不做任何补造。
 */

/** 图元文件扩展名到围栏语言的映射 */
const FIGURE_FENCE_BY_EXT: Readonly<Record<string, string>> = {
	svg: 'svg',
	mmd: 'mermaid',
	mermaid: 'mermaid',
	obj: 'obj',
	ply: 'ply',
	wrl: 'wrl',
	vrml: 'vrml',
	x3dv: 'x3dv',
	stl: 'stl',
	gltf: 'gltf',
	usda: 'usda',
	usd: 'usd',
};

/** 常见代码扩展名：命中后不做内容嗅探，避免把代码里出现的图元片段误判成图元文件 */
const CODE_EXTENSIONS: ReadonlySet<string> = new Set([
	'ts',
	'tsx',
	'js',
	'jsx',
	'mjs',
	'cjs',
	'py',
	'go',
	'rs',
	'java',
	'c',
	'cc',
	'cpp',
	'h',
	'hpp',
	'cs',
	'rb',
	'php',
	'swift',
	'kt',
	'scala',
	'sh',
	'bash',
	'zsh',
	'ps1',
	'json',
	'jsonc',
	'yaml',
	'yml',
	'toml',
	'ini',
	'cfg',
	'html',
	'htm',
	'css',
	'scss',
	'less',
]);

/** 图元折叠前默认展示的行数 */
export const FIGURE_PREVIEW_LINES = 26;

/** 读取路径小写扩展名（无扩展名返回空串） */
function extensionOf(path: string): string {
	const clean = path.split(/[?#]/, 1)[0] ?? path;
	const slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
	const dot = clean.lastIndexOf('.');
	if (dot <= slash || dot === clean.length - 1) {
		return '';
	}
	return clean.slice(dot + 1).toLowerCase();
}

/** 内容是否以 SVG 根节点开头（弱化正文中出现 <svg 的误判） */
function looksLikeSvg(content: string): boolean {
	return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(content);
}

/** 内容首个非空行是否为 Mermaid 图元声明 */
function looksLikeMermaid(content: string): boolean {
	const firstLine = content
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line.length > 0) ?? '';
	return /^(?:graph|flowchart|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|quadrantChart|requirementDiagram|gitGraph|C4Context|sankey-beta|xychart-beta|block-beta)\b/i.test(
		firstLine,
	);
}

/** 内容是否像常见 3D 图元文本格式，返回对应围栏语言 */
function detect3dContent(content: string): string | undefined {
	const head = content.slice(0, 8192);
	if (/^\s*ply\s*$/im.test(head)) {
		return 'ply';
	}
	if (/^\s*solid\s+\S+/im.test(head) && /facet\s+normal/i.test(head)) {
		return 'stl';
	}
	if (/^\s*#\s*VRML\s+V2\.0/im.test(head)) {
		return 'wrl';
	}
	if (/^\s*#usda\s+1\.0/im.test(head)) {
		return 'usda';
	}
	if (/^\s*mtllib\s+\S+/im.test(head)) {
		return 'obj';
	}
	return undefined;
}

/**
 * 识别 write 内容应渲染的图元围栏语言。
 * 扩展名优先；代码扩展名直接排除；扩展名未知时按内容嗅探 svg / mermaid / 3D。
 * @param path 写入文件路径
 * @param content 写入内容
 * @returns 围栏语言；非图元返回 undefined
 */
export function detectFigureFence(path: string, content: string): string | undefined {
	if (!content.trim()) {
		return undefined;
	}
	const ext = extensionOf(path);
	const byExt = FIGURE_FENCE_BY_EXT[ext];
	if (byExt) {
		return byExt;
	}
	if (ext && CODE_EXTENSIONS.has(ext)) {
		return undefined;
	}
	if (looksLikeSvg(content)) {
		return 'svg';
	}
	if (looksLikeMermaid(content)) {
		return 'mermaid';
	}
	return detect3dContent(content);
}

/**
 * 统计写入内容行数，空内容为 0。
 * @param content 写入内容
 * @returns 行数
 */
export function countWriteLines(content: string): number {
	return content ? content.split('\n').length : 0;
}

/**
 * 判断写入内容是否包含二进制 NUL 字节。
 * @param content 写入内容
 * @returns 是否二进制
 */
export function isBinaryWriteContent(content: string): boolean {
	return content.includes('\u0000');
}

/**
 * 从真实工具结果文本识别文件是否被置为可执行。
 * @param result 工具结果文本
 * @returns 是否可执行
 */
export function isExecutableWriteResult(result: string | undefined): boolean {
	if (!result) {
		return false;
	}
	return /made executable/i.test(result) || /chmod\s*\+x/i.test(result);
}
