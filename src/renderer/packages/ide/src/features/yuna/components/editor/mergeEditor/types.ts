/** 渲染进程 shell 桥 */
export type Shell = NonNullable<Window['yunaShell']>;

/** 合并编辑器三方阶段内容与来源标签 */
export interface MergeStageInfo {
	/** 共同祖先内容 */
	base: string;
	/** 当前侧内容 */
	ours: string;
	/** 传入侧内容 */
	theirs: string;
	/** 共同祖先标签 */
	baseLabel: string;
	/** 当前侧标签 */
	oursLabel: string;
	/** 传入侧标签 */
	theirsLabel: string;
	/** 当前操作名称 */
	operation: string;
	/** 共同祖先阶段是否存在 */
	hasBase: boolean;
	/** 当前阶段是否存在 */
	hasOurs: boolean;
	/** 传入阶段是否存在 */
	hasTheirs: boolean;
}

/** 各编辑栏标题 */
export interface MergePaneLabels {
	/** 共同祖先栏标题 */
	base: string;
	/** 当前栏标题 */
	ours: string;
	/** 传入栏标题 */
	theirs: string;
	/** 结果栏标题 */
	result: string;
}
