/**
 * SCM 文件历史（Timeline）共享类型：提交条目、数据源视图模型与 hook 契约。
 */

/** 文件历史提交（git:fileHistory 返回形状） */
export interface TimelineCommit {
	/** 提交完整 hash */
	hash: string;
	/** 作者 */
	author: string;
	/** 作者时间（ISO 8601） */
	date: string;
	/** 提交标题 */
	subject: string;
}

/** 最小 shell 调用接口（便于测试注入） */
export interface TimelineShell {
	invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** 数据 hook 入参 */
export interface UseScmTimelineDataOptions {
	/** shell 调用入口（空 = 不加载） */
	shell: TimelineShell | undefined;
	/** 目标仓库根（main / 参考根 rootKey） */
	rootKey: string;
	/** 目标文件（工作区相对路径） */
	rel: string;
	/** 视图可见（隐藏时不请求） */
	active?: boolean;
}

/** 数据 hook 返回 */
export interface ScmTimelineData {
	/** 已加载提交列表 */
	commits: TimelineCommit[];
	/** 首屏加载中 */
	loading: boolean;
	/** 追加加载中 */
	loadingMore: boolean;
	/** 是否还有更早提交 */
	hasMore: boolean;
	/** 加载错误（i18n key，null = 无错误） */
	error: string | null;
	/** 重置并重新加载 */
	refresh(): Promise<void>;
	/** 加载更早提交（滚动触底） */
	loadMore(): Promise<void>;
}
