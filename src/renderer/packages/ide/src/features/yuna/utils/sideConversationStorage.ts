// info 侧边对话 Tab 状态持久化：按主会话 parentThreadId 分组存取（主进程偏好存储）
import { readLocal, writeLocal } from './localStore';
import type { SideConversationTab, SideTabStateByParent } from '../types/threadTypes';

/** 侧边对话 Tab 状态存储键（版本化） */
export const SIDE_TABS_STORAGE_KEY = 'yuna:side-conversations-v1';

/** 关闭确认「不再提示」存储键 */
export const SIDE_SKIP_DELETE_CONFIRM_KEY = 'yuna:side-conversation:skip-delete-confirm';

/** 侧栏分栏宽度存储键（记住用户拖拽结果） */
export const SIDE_PANEL_WIDTH_STORAGE_KEY = 'yuna:side-conversation:panel-width';

/** 侧栏分栏默认宽度（无持久化记录时使用） */
export const DEFAULT_SIDE_PANEL_WIDTH = 420;

/** 单个主会话允许的最大侧边 Tab 数 */
export const MAX_SIDE_TABS_PER_PARENT = 5;

/** 空的侧边对话状态 */
export function emptySideTabState(): SideTabStateByParent {
	return { tabsByParent: {}, activeByParent: {} };
}

/** 判断值是否为合法侧边对话 Tab（threadId 必填） */
function isSideConversationTab(value: unknown): value is SideConversationTab {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return false;
	}
	const record = value as { threadId?: unknown };
	return typeof record.threadId === 'string' && record.threadId.length > 0;
}

/**
 * 读取按主会话分组的侧边对话状态（坏数据容错返回空结构）。
 * @returns 分组状态
 */
export function loadSideTabs(): SideTabStateByParent {
	const raw = readLocal<unknown>(SIDE_TABS_STORAGE_KEY);
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return emptySideTabState();
	}
	const record = raw as {
		tabsByParent?: unknown;
		activeByParent?: unknown;
	};
	if (!record.tabsByParent || typeof record.tabsByParent !== 'object') {
		return emptySideTabState();
	}
	const tabsByParent: Record<string, SideConversationTab[]> = {};
	for (const [parentId, tabs] of Object.entries(record.tabsByParent as Record<string, unknown>)) {
		if (!Array.isArray(tabs)) {
			continue;
		}
		const valid = tabs.filter(isSideConversationTab);
		if (valid.length > 0) {
			tabsByParent[parentId] = valid;
		}
	}
	const activeByParent: Record<string, string | null> = {};
	if (record.activeByParent && typeof record.activeByParent === 'object') {
		for (const [parentId, activeId] of Object.entries(record.activeByParent as Record<string, unknown>)) {
			if (typeof activeId === 'string') {
				activeByParent[parentId] = activeId;
			} else if (activeId === null) {
				activeByParent[parentId] = null;
			}
		}
	}
	return { tabsByParent, activeByParent };
}

/**
 * 保存按主会话分组的侧边对话状态。
 * @param state 分组状态
 */
export function saveSideTabs(state: SideTabStateByParent): void {
	writeLocal(SIDE_TABS_STORAGE_KEY, state);
}

/**
 * 读取「关闭确认不再提示」开关（坏值容错为 false）。
 * @returns true=跳过确认
 */
export function shouldSkipDeleteConfirm(): boolean {
	return readLocal<boolean>(SIDE_SKIP_DELETE_CONFIRM_KEY) === true;
}

/**
 * 写入「关闭确认不再提示」开关。
 * @param value true=跳过确认
 */
export function setSkipDeleteConfirm(value: boolean): void {
	writeLocal(SIDE_SKIP_DELETE_CONFIRM_KEY, value === true);
}

/**
 * 读取侧栏分栏宽度（坏值/缺失回落默认值）。
 * @returns 持久化宽度（可能小于最小宽度，调用方负责夹取）
 */
export function loadSidePanelWidth(): number {
	const raw = readLocal<unknown>(SIDE_PANEL_WIDTH_STORAGE_KEY);
	return typeof raw === 'number' && Number.isFinite(raw) ? raw : DEFAULT_SIDE_PANEL_WIDTH;
}

/**
 * 持久化侧栏分栏宽度。
 * @param width 当前宽度（px）
 */
export function saveSidePanelWidth(width: number): void {
	if (!Number.isFinite(width) || width <= 0) {
		return;
	}
	writeLocal(SIDE_PANEL_WIDTH_STORAGE_KEY, Math.round(width));
}
