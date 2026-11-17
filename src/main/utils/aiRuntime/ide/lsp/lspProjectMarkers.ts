/**
 * lspProjectMarkers — 语言服务器项目标记扫描。
 *
 * 用于判断重新加载是否需要重启服务器：rust-analyzer 只在 initialize 时发现 crate，
 * 新建或删除 Cargo.toml 后必须重启，原地 reloadWorkspace 不会补发现新 crate。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 扫描时跳过的目录（依赖、版本库与构建产物） */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([
	'node_modules',
	'.git',
	'target',
	'dist',
	'build',
	'.yuna',
	'.venv',
	'venv',
]);

/** 项目标记扫描选项 */
export interface ProjectMarkerScanOptions {
	/** 最大递归深度（缺省 12） */
	maxDepth?: number;
}

/** 递归扫描根目录下的 Cargo.toml（跳过依赖与构建目录） */
export async function listCargoManifests(
	root: string,
	options: ProjectMarkerScanOptions = {}
): Promise<string[]> {
	const maxDepth = options.maxDepth ?? 12;
	const found: string[] = [];
	const walk = async (dir: string, depth: number): Promise<void> => {
		if (depth > maxDepth) {
			return;
		}
		let entries: fs.Dirent[];
		try {
			entries = await fs.promises.readdir(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			const target = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (!SKIPPED_DIRS.has(entry.name)) {
					await walk(target, depth + 1);
				}
				continue;
			}
			if (entry.isFile() && entry.name === 'Cargo.toml') {
				found.push(target);
			}
		}
	};
	await walk(root, 0);
	return found.sort();
}

/** 比较两次扫描结果是否一致 */
export function sameManifestSet(left: readonly string[], right: readonly string[]): boolean {
	if (left.length !== right.length) {
		return false;
	}
	const sortedLeft = [...left].sort();
	const sortedRight = [...right].sort();
	return sortedLeft.every((value, index) => value === sortedRight[index]);
}
