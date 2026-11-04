// info 电脑操作截图本地化：上游能力把截图写入系统临时目录，返回给模型前复制进工作区并改写路径
import fs from 'node:fs/promises';
import path from 'node:path';
import { sanitizePathPart } from './toolResultPersistenceCore';

/** 电脑操作截图在工作区内的相对目录 */
export const COMPUTER_CAPTURE_REL_DIR = '.yuna/computer-captures';

/** 截图明细最小形状 */
interface ComputerScreenshotRef {
  path?: string;
  width?: number;
  height?: number;
  target?: string;
}

/** 能力工具结果最小形状 */
interface CapabilityResultLike {
  content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string }>;
  details?: unknown;
  isError?: boolean;
}

/** 判断路径是否位于根目录内 */
function isInsideRoot(root: string, target: string): boolean {
	const norm = (value: string): string =>
		process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
	const rel = path.relative(norm(root), norm(target));
	return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 替换文本中的路径（同时兼容反斜杠与正斜杠写法） */
function replacePathInText(text: string, from: string, to: string): string {
	let next = text.split(from).join(to);
	const fromSlash = from.replace(/\\/g, '/');
	const toSlash = to.replace(/\\/g, '/');
	if (fromSlash !== from) {
		next = next.split(fromSlash).join(toSlash);
	}
	return next;
}

/**
 * 把电脑操作截图从系统临时目录复制到工作区，并改写结果文本与 details 中的路径。
 * 工作区缺失或截图已在工作区内时保持原结果。
 */
export async function relocateComputerCaptures(
	result: unknown,
	options: { workspaceRoot?: string; threadId: string }
): Promise<unknown> {
	const workspaceRoot = options.workspaceRoot?.trim();
	if (!workspaceRoot) {
		return result;
	}
	const source = (result ?? {}) as CapabilityResultLike;
	const details = source.details;
	if (!details || typeof details !== 'object') {
		return result;
	}
	const screenshots = (details as { screenshots?: ComputerScreenshotRef[] }).screenshots;
	if (!Array.isArray(screenshots) || screenshots.length === 0) {
		return result;
	}
	const detailsTextBefore = JSON.stringify(details, null, 2);
	const destDir = path.join(
		workspaceRoot,
		...COMPUTER_CAPTURE_REL_DIR.split('/'),
		sanitizePathPart(options.threadId)
	);
	const replacements = new Map<string, string>();
	for (const shot of screenshots) {
		const oldPath = typeof shot.path === 'string' ? shot.path : '';
		if (!oldPath || isInsideRoot(workspaceRoot, oldPath)) {
			continue;
		}
		const fileName = sanitizePathPart(path.basename(oldPath));
		const nextPath = path.join(destDir, fileName);
		try {
			await fs.mkdir(destDir, { recursive: true });
			await fs.copyFile(oldPath, nextPath);
			shot.path = nextPath;
			replacements.set(oldPath, nextPath);
		} catch {
			// info 复制失败保持临时路径，不阻断工具结果返回
		}
	}
	if (replacements.size === 0) {
		return result;
	}
	const detailsTextAfter = JSON.stringify(details, null, 2);
	source.content = source.content?.map((block) => {
		if (block.type !== 'text' || typeof block.text !== 'string') {
			return block;
		}
		if (block.text === detailsTextBefore) {
			return { ...block, text: detailsTextAfter };
		}
		let text = block.text;
		for (const [from, to] of replacements) {
			text = replacePathInText(text, from, to);
		}
		return { ...block, text };
	});
	return source;
}

/** 清理本轮在工作区内生成的电脑操作截图 */
export async function cleanupComputerCaptures(
	workspaceRoot: string | undefined,
	threadId: string
): Promise<void> {
	const root = workspaceRoot?.trim();
	if (!root) {
		return;
	}
	const dir = path.join(
		root,
		...COMPUTER_CAPTURE_REL_DIR.split('/'),
		sanitizePathPart(threadId)
	);
	await fs.rm(dir, { recursive: true, force: true });
}
