/**
 * 提交图（画布）共享类型：与后端 git:logGraph 返回结构同构。
 */

/** 提交挂载的引用类型 */
export type GraphRefKind = 'branch' | 'remote' | 'tag';

/** 提交挂载的引用（分支 / 远端分支 / 标签） */
export interface GraphCommitRef {
	/** 引用显示名（分支名 / 远端名 origin/x / 标签名） */
	name: string;
	/** 引用类型 */
	kind: GraphRefKind;
}

/** 提交变更统计 */
export interface GraphCommitStatistics {
	/** 变更文件数 */
	files: number;
	/** 新增行数 */
	insertions: number;
	/** 删除行数 */
	deletions: number;
}

/** 提交图节点（git:logGraph 返回形状） */
export interface GraphCommit {
	/** 提交 hash */
	hash: string;
	/** 父提交 hash 列表（首父为主线） */
	parents: string[];
	/** 作者 */
	author: string;
	/** 作者时间（unix 秒） */
	date: number;
	/** 提交标题 */
	subject: string;
	/** 完整提交消息正文 */
	body: string;
	/** 挂载的引用 */
	refs: GraphCommitRef[];
	/** 是否当前 HEAD */
	isHead: boolean;
	/** 变更统计（合并提交无 diff 时缺省） */
	statistics?: GraphCommitStatistics;
}
