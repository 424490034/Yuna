/** find 语义检索结果视图类型。 */

/** 段落默认折叠条数 */
export const FIND_PASSAGE_COLLAPSE_LIMIT = 3;

/** 单条段落视图 */
export interface FindPassageView {
	/** 起始行号 */
	start?: number;
	/** 结束行号（与起始相同或缺失时只展示单行） */
	end?: number;
	/** 段落相关度 */
	score?: number;
	/** 段落片段文本 */
	snippet: string;
}

/** 单个命中文件视图 */
export interface FindHitView {
	/** 工作区相对路径（缺失时为空串） */
	path: string;
	/** 文件相关度 */
	score?: number;
	/** 命中段落 */
	passages: FindPassageView[];
}

/** find 详情视图 */
export interface FindDetailsView {
	/** 查询原文 */
	query?: string;
	/** 命中阈值 τ */
	threshold?: number;
	/** 消耗 token 数 */
	tokens?: number;
	/** 费用（美元） */
	cost?: number;
	/** 耗时（毫秒） */
	elapsedMs?: number;
	/** 按分数降序排列的命中 */
	hits: FindHitView[];
}
