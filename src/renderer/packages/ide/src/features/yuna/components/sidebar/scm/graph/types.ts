/**
 * SCM Graph 视图共享类型：提交行、引用、文件变更与数据源视图模型。
 */

import type { GraphCommit, GraphCommitRef } from '../../../../types/scmGraph';
import type { GraphRowModel } from '../../../../utils/scmGraphLayout';

/** 上游同步方向（incoming = 待拉取；outgoing = 待推送） */
export type GraphSyncDirection = 'incoming' | 'outgoing';

/** 提交挂载引用（分支 / 远端 / 标签） */
export interface GraphRef extends GraphCommitRef {
	/** 是否当前 HEAD 指向的引用 */
	head?: boolean;
}

/** 提交内变更文件（git:showCommit 返回形状） */
export interface GraphFileChange {
	/** --name-status 单字母状态（A/M/D/R/C…） */
	status: string;
	/** 工作区相对路径 */
	rel: string;
	/** 重命名来源路径（仅 R/C 状态） */
	renamedFrom?: string;
}

/** 引用过滤条件 */
export interface GraphFilter {
	/** 引用名（空串 = 当前 HEAD 历史） */
	ref: string;
	/** 是否并入待拉取提交 */
	showIncoming: boolean;
	/** 是否标记待推送提交 */
	showOutgoing: boolean;
}

/** 单行视图模型（提交 + 上游标记 + 泳道布局） */
export interface GraphItem {
	/** 提交节点 */
	commit: GraphCommit;
	/** 泳道布局行模型 */
	row: GraphRowModel;
	/** 是否待拉取（远端独有） */
	incoming: boolean;
	/** 是否待推送（本地领先） */
	outgoing: boolean;
}

/** 图数据视图模型 */
export interface GraphViewModel {
	/** 已加载提交行 */
	items: GraphItem[];
	/** 已加载历史中出现过的引用 */
	refs: GraphRef[];
	/** 首页加载中 */
	loading: boolean;
	/** 续页加载中 */
	loadingMore: boolean;
	/** 是否还有下一页 */
	hasMore: boolean;
	/** 加载错误（null = 无错误） */
	error: string | null;
}

/** 展开提交详情状态 */
export interface GraphExpandedState {
	/** 展开的提交 hash（null = 未展开） */
	hash: string | null;
	/** 展开提交的变更文件 */
	files: GraphFileChange[];
	/** 文件列表加载中 */
	loading: boolean;
}

/** 最小 shell 调用接口（便于测试注入） */
export interface GraphShell {
	invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** 数据 hook 入参 */
export interface UseScmGraphDataOptions {
	/** shell 调用入口（空 = 不加载） */
	shell: GraphShell | undefined;
	/** 目标根（main / 参考根 rootKey） */
	rootKey: string;
	/** 视图可见（隐藏时不请求） */
	active?: boolean;
	/** 引用过滤（空 = 当前 HEAD 历史） */
	refFilter?: string;
	/** 是否并入待拉取提交 */
	showIncoming?: boolean;
	/** 是否标记待推送提交 */
	showOutgoing?: boolean;
}

/** 数据 hook 返回 */
export interface ScmGraphData {
	/** 图数据视图模型 */
	viewModel: GraphViewModel;
	/** 展开提交详情状态 */
	expanded: GraphExpandedState;
	/** 重新加载首页 */
	refresh(): Promise<void>;
	/** 加载下一页 */
	loadMore(): Promise<void>;
	/** 展开 / 收起提交变更文件 */
	toggleCommit(hash: string): Promise<void>;
}
