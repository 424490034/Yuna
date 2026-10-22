/**
 * serviceVisibilityCore — 常驻服务面板的会话可见性判定。
 *
 * 面板是面向用户的会话视图：只列出来源线程为本会话、且未进入终态的条目。
 * 与模型侧控制面（工作区级列举，来源线程只如实记录、不约束可见性）口径不同，
 * 因此该判定独立成模块，避免面板口径外溢到模型侧。
 */

import { isTerminalState } from './daemonStateCore';
import type { DaemonSnapshot } from './protocolTypes';

/**
 * 判定服务条目对指定来源线程是否可见。
 *
 * 规则：来源线程一致，且状态非终态（未退出、未失败）。
 * 两侧来源线程都缺省时视为一致。
 * @param snapshot 服务运行快照
 * @param owner 来源线程标识（缺省表示无会话归属）
 * @returns 是否可见
 */
export function isServiceVisibleToOwner(
	snapshot: DaemonSnapshot,
	owner: string | undefined,
): boolean {
	if (snapshot.owner !== owner) {
		return false;
	}
	return !isTerminalState(snapshot.state);
}

/**
 * 过滤出对指定来源线程可见的服务条目。
 *
 * 过滤保持原始顺序，便于面板稳定渲染。
 * @param snapshots 服务运行快照集合
 * @param owner 来源线程标识（缺省表示无会话归属）
 * @returns 可见条目集合
 */
export function filterVisibleServices(
	snapshots: DaemonSnapshot[],
	owner: string | undefined,
): DaemonSnapshot[] {
	return snapshots.filter((snapshot) => isServiceVisibleToOwner(snapshot, owner));
}
