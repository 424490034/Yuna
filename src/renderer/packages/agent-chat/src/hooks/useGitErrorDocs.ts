/**
 * Git 错误虚拟文档仓库：保存每次失败的完整命令与 stderr 文本，
 * 供编辑器以只读虚拟文档打开查看；文档关闭后立即从内存移除，不落盘。
 */
import { useMemo, useSyncExternalStore } from 'react';
import { gitErrorDocIdFor, GIT_ERROR_ROOT_KEY } from '../utils/workspaceFolders';

/** 一次 Git 失败的可查看载荷 */
export interface GitErrorDocPayload {
	/** 本次失败执行的完整命令回显（形如 `git add -- src/a.ts`） */
	command: string;
	/** 语义错误码（用于标题与提示） */
	errorCode?: string;
	/** 错误文档正文（命令 + stderr 全文） */
	content: string;
	/** 失败退出码 */
	exitCode?: number | null;
	/** 失败时所在仓库根键 */
	rootKey?: string;
}

/** 文档 id → 载荷（内存态，进程内有效） */
const docsById = new Map<string, GitErrorDocPayload>();
/** 订阅者集合 */
const listeners = new Set<() => void>();
/** 快照版本号（每次变更自增） */
let version = 0;
/** 快照缓存引用（版本不变时保持稳定，避免重复渲染） */
let snapshotVersion = 0;
const listenersSnapshot = (): number => snapshotVersion;

/** 通知订阅者 */
function emit(): void {
	snapshotVersion = version;
	for (const listener of listeners) {
		listener();
	}
}

/** 外部 store 订阅 */
function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 新建文档 id（时间戳 + 随机后缀防同毫秒冲突） */
function newDocId(): string {
	return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 组装文档正文：命令回显 + 空行 + stderr 全文（与命令输出视图相同排版） */
export function buildGitErrorDocContent(command: string, stderr: string): string {
	const head = `> ${command || 'git'}`;
	return stderr ? `${head}\n${stderr}` : head;
}

/**
 * 登记一个 Git 错误虚拟文档，返回其 tab id。
 * 文档仅存于内存，调用方负责在关闭 tab 后释放（见 releaseGitErrorDoc）。
 */
export function registerGitErrorDoc(payload: GitErrorDocPayload): string {
	const id = newDocId();
	docsById.set(id, payload);
	version += 1;
	emit();
	return gitErrorDocIdFor(id);
}

/** 读取文档载荷（不存在返回 null） */
export function getGitErrorDoc(id: string): GitErrorDocPayload | null {
	return docsById.get(id) ?? null;
}

/** 释放文档（tab 关闭时调用，避免内存残留） */
export function releaseGitErrorDoc(id: string): void {
	if (docsById.delete(id)) {
		version += 1;
		emit();
	}
}

/** 是否为 Git 错误虚拟文档的 tab id */
export function isGitErrorDocId(tabId: string): boolean {
	return tabId.startsWith(`tab:${GIT_ERROR_ROOT_KEY}:`);
}

/** 从 tab id 取文档 id */
export function gitErrorDocKeyOf(tabId: string): string {
	return tabId.slice(`tab:${GIT_ERROR_ROOT_KEY}:`.length);
}

/** Git 错误文档 hook：返回当前文档数量（变化时触发重渲以刷新引用） */
export function useGitErrorDocs(): { count: number } {
	const v = useSyncExternalStore(subscribe, listenersSnapshot);
	return useMemo(() => ({ count: v }), [v]);
}
