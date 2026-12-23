/**
 * workspaceFoldersProjection — IDE 工作区 → workbench 工作区文件夹投影纯核心（P1-1a）。
 *
 * IDE 侧工作区状态（主根 + 参考项目根 + 别名）为唯一真源；本模块把它投影为 workbench
 * 需要的「工作区文件夹」结构（kind + folders），供工作区上下文服务覆盖消费。
 * 纯函数、无副作用，便于单测。
 */

/** 投影出的工作区文件夹 */
export interface ProjectedWorkspaceFolder {
	/** 根绝对路径（调用方保证为工作区根，本模块只做去空/去重与命名） */
	path: string;
	/** 展示名（缺省取路径末段） */
	name: string;
	/** 文件夹序号（与 workbench folder 的 index 一致） */
	index: number;
}

/** workbench 工作区状态口径（与官方 WorkbenchState 语义一致） */
export type ProjectedWorkbenchState = 'empty' | 'folder' | 'workspace';

/** 投影结果 */
export interface WorkspaceProjection {
	/** 工作区状态：无根 → empty；仅主根 → folder；主根 + 参考根 → workspace */
	state: ProjectedWorkbenchState;
	/** 投影后的文件夹列表（state 为 empty 时为空数组） */
	folders: ProjectedWorkspaceFolder[];
	/** 来源工作区文件绝对路径（`.yuna-workspace`；缺省 null）——多根交给原生工作区服务读取 */
	configPath: string | null;
}

/** 投影输入（IDE 侧工作区真源） */
export interface WorkspaceProjectionInput {
	/** 主工作区根（null 表示未打开工作区） */
	root: string | null;
	/** 参考项目根（可多根；与主根并列） */
	referenceRoots?: readonly string[] | null;
	/** 根路径 → 展示别名 */
	aliases?: Readonly<Record<string, string>> | null;
	/** 来源工作区文件绝对路径（缺省不投影多根） */
	configPath?: string | null;
}

/** 取路径末段作为展示名（同时兼容 `/` 与 `\` 分隔符；末尾分隔符忽略） */
export function basenameOfPath(p: string): string {
	const trimmed = p.replace(/[/\\]+$/, '');
	const slash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
	return slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
}

/** 归一化根路径（去首尾空白与末尾分隔符；空串返回 null） */
function normalizeRoot(p: string | null | undefined): string | null {
	if (typeof p !== 'string') {
		return null;
	}
	const trimmed = p.trim().replace(/[/\\]+$/, '');
	return trimmed.length > 0 ? trimmed : null;
}

/** 收集去重后的全部根（主根优先，其后参考根；保持首次出现顺序） */
function collectRoots(input: WorkspaceProjectionInput): string[] {
	const roots: string[] = [];
	const seen = new Set<string>();
	const push = (raw: string | null | undefined): void => {
		const root = normalizeRoot(raw);
		if (!root || seen.has(root)) {
			return;
		}
		seen.add(root);
		roots.push(root);
	};
	push(input.root);
	for (const ref of input.referenceRoots ?? []) {
		push(ref);
	}
	return roots;
}

/**
 * 投影工作区文件夹：
 * - 无任何根 → state `empty`、folders 空；
 * - 仅主根 → state `folder`；
 * - 主根 + 参考根 → state `workspace`。
 * 展示名优先取别名，其次路径末段。
 */
export function projectWorkspaceFolders(input: WorkspaceProjectionInput): WorkspaceProjection {
	const roots = collectRoots(input);
	if (roots.length === 0) {
		return { state: 'empty', folders: [], configPath: input.configPath ?? null };
	}
	const aliases = input.aliases ?? {};
	const folders = roots.map((path, index) => ({
		path,
		name: aliases[path] ?? basenameOfPath(path),
		index,
	}));
	return { state: roots.length === 1 ? 'folder' : 'workspace', folders, configPath: input.configPath ?? null };
}
