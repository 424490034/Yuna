/**
 * SCM 提交动作偏好（提交 / 提交并推送 / 提交并同步）：
 * 模块级外部 store（编辑左栏与 agent 右栏多实例共享），经 localStore 持久化，
 * 提交按钮按「上次使用」的动作执行。
 */
import { useMemo, useSyncExternalStore } from 'react';
import { readLocal, writeLocal } from '../utils/localStore';

/** 提交动作：仅提交 / 提交后推送 / 提交后同步（拉取并推送） */
export type ScmCommitAction = 'commit' | 'commitPush' | 'commitSync';

/** localStore 持久化键 */
const STORAGE_KEY = 'yuna.scm.commitAction';

/** 合法动作集合 */
const ACTIONS: ScmCommitAction[] = ['commit', 'commitPush', 'commitSync'];

/** 默认动作：仅提交 */
const DEFAULT_ACTION: ScmCommitAction = 'commit';

/** 读取持久化动作（非法值回落默认） */
function loadAction(): ScmCommitAction {
	const saved = readLocal<{ action?: string }>(STORAGE_KEY);
	const action = saved?.action;
	return action && ACTIONS.includes(action as ScmCommitAction) ? (action as ScmCommitAction) : DEFAULT_ACTION;
}

// 模块级共享状态（多实例订阅同一引用）
let state: ScmCommitAction = loadAction();
const listeners = new Set<() => void>();

/** 更新动作并持久化 */
function setActionInternal(action: ScmCommitAction): void {
	if (state === action) {
		return;
	}
	state = action;
	writeLocal(STORAGE_KEY, { action });
	for (const listener of listeners) {
		listener();
	}
}

/** 外部 store 订阅（useSyncExternalStore 协议） */
function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 提交动作偏好 hook：返回当前动作与设置器 */
export function useScmCommitAction(): { action: ScmCommitAction; setAction: (action: ScmCommitAction) => void } {
	const action = useSyncExternalStore(subscribe, () => state);
	return useMemo(() => ({ action, setAction: setActionInternal }), [action]);
}
