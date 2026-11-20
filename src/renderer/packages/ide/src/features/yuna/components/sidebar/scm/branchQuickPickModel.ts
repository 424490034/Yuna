/**
 * SCM 分支快速选择的分组模型：本地/远程分组标题与可键盘导航的选项分离。
 *
 * 过滤只影响分组内容；标题按「本地在前、远程在后」输出，键盘导航只遍历可选分支。
 */

/** 分支弹框列表行 */
export type ScmBranchPickRow =
	| {
			/** 分组标题 */
			kind: 'header';
			/** 稳定键 */
			id: string;
			/** 标题 i18n key */
			labelKey: string;
	  }
	| {
			/** 分支行 */
			kind: 'branch';
			/** 稳定键（区分本地/远程同名） */
			id: string;
			/** 可选分支索引（键盘高亮使用） */
			index: number;
			/** 分支名（远程为 origin/xxx） */
			name: string;
			/** 是否远程分支 */
			remote: boolean;
	  };

/** 可键盘导航的分支选项 */
export interface ScmBranchPickOption {
	/** 分支名 */
	name: string;
	/** 是否远程分支 */
	remote: boolean;
}

/** 分组模型输入 */
export interface ScmBranchPickModelInput {
	/** 本地分支 */
	local: readonly string[];
	/** 远程分支 */
	remote: readonly string[];
	/** 搜索关键词 */
	query: string;
	/** 本地分组标题 i18n key */
	localTitleKey: string;
	/** 远程分组标题 i18n key */
	remoteTitleKey: string;
}

/** 分组模型输出 */
export interface ScmBranchPickModel {
	/** 渲染行（标题 + 分支） */
	rows: ScmBranchPickRow[];
	/** 键盘导航选项 */
	options: ScmBranchPickOption[];
}

/** 关键词过滤（不区分大小写） */
function filterByName(names: readonly string[], keyword: string): string[] {
	if (!keyword) {
		return [...names];
	}
	return names.filter((name) => name.toLowerCase().includes(keyword));
}

/**
 * 构建分支弹框分组模型
 * @param input 本地/远程分支、搜索词与标题 key
 * @returns 渲染行与可选分支
 */
export function buildScmBranchPickModel(input: ScmBranchPickModelInput): ScmBranchPickModel {
	const keyword = input.query.trim().toLowerCase();
	const locals = filterByName(input.local, keyword);
	const remotes = filterByName(input.remote, keyword);
	const rows: ScmBranchPickRow[] = [];
	const options: ScmBranchPickOption[] = [];

	// 两组都有内容时才展示本地标题，避免只有单组时出现多余分组；远程标题始终用于区分来源
	if (locals.length > 0) {
		if (remotes.length > 0) {
			rows.push({ kind: 'header', id: 'header:local', labelKey: input.localTitleKey });
		}
		for (const name of locals) {
			rows.push({ kind: 'branch', id: `local:${name}`, index: options.length, name, remote: false });
			options.push({ name, remote: false });
		}
	}
	if (remotes.length > 0) {
		rows.push({ kind: 'header', id: 'header:remote', labelKey: input.remoteTitleKey });
		for (const name of remotes) {
			rows.push({ kind: 'branch', id: `remote:${name}`, index: options.length, name, remote: true });
			options.push({ name, remote: true });
		}
	}
	return { rows, options };
}
