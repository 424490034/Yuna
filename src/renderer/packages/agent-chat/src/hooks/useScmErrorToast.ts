/**
 * SCM 错误提示：Git 写操作失败后的通知中心。
 *
 * 与普通红色文案提示的差异：
 * - 按语义错误码定制文案（冲突/脏工作区/认证失败等各有引导动作）；
 * - 提供「打开 Git 日志」与「查看命令输出」两个动作，后者打开一次性只读虚拟文档；
 * - 冲突类只保留「打开源代码管理」引导，命令输出文档无额外信息价值时不提供。
 */
import { useMemo, useSyncExternalStore } from 'react';
import {
	buildGitErrorDocContent,
	registerGitErrorDoc,
} from './useGitErrorDocs';

/** Git 失败响应（主进程统一错误结构） */
export interface GitFailurePayload {
	/** 语义错误码（冲突固定为 conflict） */
	error?: string;
	/** 可读文案 */
	message?: string;
	/** 截断后的 stderr（兜底展示） */
	detail?: string;
	/** 完整命令回显 */
	command?: string;
	/** 标准输出 */
	stdout?: string;
	/** 标准错误全文 */
	stderr?: string;
	/** 退出码 */
	exitCode?: number | null;
	/** 失败仓库根键 */
	rootKey?: string;
}

/** 错误码 → i18n 文案键（未命中回退通用文案） */
const ERROR_TEXT_KEYS: Readonly<Record<string, string>> = {
	conflict: 'scm.errConflict',
	DirtyWorkTree: 'scm.errDirtyWorkTree',
	WorkingTreeNotClean: 'scm.errWorkingTreeNotClean',
	UnresolvedConflicts: 'scm.errUnresolvedConflicts',
	MergeConflict: 'scm.errConflict',
	CherryPickConflict: 'scm.errConflict',
	RebaseConflicts: 'scm.errConflict',
	StashConflict: 'scm.errStashConflict',
	RepositoryIsLocked: 'scm.errRepositoryIsLocked',
	CantLockRef: 'scm.errCantLockRef',
	AuthenticationFailed: 'scm.errAuthenticationFailed',
	PushRejected: 'scm.errPushRejected',
	ForcePushWithLeaseRejected: 'scm.errForcePushWithLeaseRejected',
	NoRemoteReference: 'scm.errNoRemoteReference',
	NoUpstream: 'scm.errNoUpstream',
	NoUserNameConfigured: 'scm.errNoUserNameConfigured',
	NoUserEmailConfigured: 'scm.errNoUserEmailConfigured',
	EmptyCommitMessage: 'scm.errEmptyCommitMessage',
	CommitNoChanges: 'scm.errCommitNoChanges',
	BranchAlreadyExists: 'scm.errBranchAlreadyExists',
	UnrelatedHistories: 'scm.errUnrelatedHistories',
};

/** 冲突类错误码（文案引导到源代码管理面板，命令输出无额外信息价值） */
const CONFLICT_CODES: ReadonlySet<string> = new Set<string>([
	'conflict',
	'Conflict',
	'MergeConflict',
	'CherryPickConflict',
	'RebaseConflicts',
	'UnresolvedConflicts',
]);

/** 提示级错误码（无需用户介入，仅告知） */
const NOTIFICATION_ONLY_CODES: ReadonlySet<string> = new Set<string>([
	'EmptyCommitMessage',
	'CommitNoChanges',
	'NoUpstream',
]);

/** toast 动作 */
export type ScmErrorToastAction = 'openGitLog' | 'openCommandOutput' | 'openScm';

/** 单条 SCM 错误提示 */
export interface ScmErrorToast {
	/** 自增 id（key） */
	id: number;
	/** 标题文案（已按错误码定制） */
	text: string;
	/** 失败载荷（供动作使用） */
	payload: GitFailurePayload;
	/** 可用动作（按错误码裁剪） */
	actions: ScmErrorToastAction[];
	/** 是否为提示级（不抢焦点样式） */
	level: 'error' | 'info';
}

/** 宿主注入的动作实现 */
export interface ScmErrorToastHandlers {
	/** 打开 Git 日志面板 */
	openGitLog: () => void;
	/** 打开只读虚拟文档承载本次命令输出 */
	openCommandOutput: (tabId: string, content: string, label: string) => void;
	/** 切换到源代码管理面板 */
	openScm: () => void;
}

/** 文案解析函数（由宿主注入 i18n t；此处只按 key 取文案，不传参） */
export type ScmErrorTranslate = (key: string) => string;

let handlers: ScmErrorToastHandlers | null = null;
let translate: ScmErrorTranslate | null = null;

/** 注册宿主动作与文案函数（组件挂载时调用） */
export function registerScmErrorToastHost(
	nextHandlers: ScmErrorToastHandlers,
	nextTranslate: ScmErrorTranslate
): () => void {
	handlers = nextHandlers;
	translate = nextTranslate;
	return () => {
		if (handlers === nextHandlers) {
			handlers = null;
			translate = null;
		}
	};
}

/** toasts 列表（同时只保留一条，新提示覆盖旧提示） */
let toast: ScmErrorToast | null = null;
let nextId = 1;
let snapshotToast: ScmErrorToast | null = null;
const listeners = new Set<() => void>();

/** 通知订阅者（仅在提示内容真正变化时替换快照引用） */
function emit(): void {
	snapshotToast = toast;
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

const getSnapshot = (): ScmErrorToast | null => snapshotToast;

/** 语义错误码 → i18n 文案键（未命中返回 undefined，由调用方回退） */
export function errorTextKeyFor(code: string | undefined): string | undefined {
	return code ? ERROR_TEXT_KEYS[code] : undefined;
}

/** 按错误码解析标题文案 */
export function resolveErrorText(payload: GitFailurePayload): string {
	const code = payload.error ?? '';
	if (translate) {
		const key = ERROR_TEXT_KEYS[code];
		if (key) {
			return translate(key);
		}
	}
	return payload.message || payload.detail || code || 'Git command failed';
}

/** 按错误码裁剪可用动作：冲突类只留源代码管理入口，提示级不提供命令输出 */
export function resolveActions(payload: GitFailurePayload): ScmErrorToastAction[] {
	const code = payload.error ?? '';
	if (CONFLICT_CODES.has(code)) {
		return ['openScm'];
	}
	const actions: ScmErrorToastAction[] = ['openGitLog'];
	// info 无 stderr 时命令输出文档只剩命令回显，无查看价值
	if (!NOTIFICATION_ONLY_CODES.has(code) && !!payload.stderr) {
		actions.push('openCommandOutput');
	}
	return actions;
}

/** 触发一条 SCM 错误提示（未注册宿主时静默忽略，不阻断写操作链路） */
export function notifyScmError(payload: GitFailurePayload): void {
	if (!handlers || !translate) {
		return;
	}
	toast = {
		id: nextId,
		text: resolveErrorText(payload),
		payload,
		actions: resolveActions(payload),
		level: NOTIFICATION_ONLY_CODES.has(payload.error ?? '') ? 'info' : 'error',
	};
	nextId += 1;
	emit();
}

/** 关闭当前提示 */
export function dismissScmError(): void {
	if (!toast) {
		return;
	}
	toast = null;
	emit();
}

/** 执行提示动作：打开 Git 日志 / 源代码管理面板 */
export function runScmErrorAction(action: ScmErrorToastAction): void {
	if (!handlers) {
		return;
	}
	if (action === 'openGitLog') {
		handlers.openGitLog();
	} else if (action === 'openScm') {
		handlers.openScm();
	}
	dismissScmError();
}

/** 执行「查看命令输出」：登记一次性虚拟文档并打开 */
export function runScmErrorOpenCommandOutput(): void {
	if (!toast || !handlers) {
		return;
	}
	// info 防呆：宿主若误把本函数注册为 openCommandOutput，会自我递归爆栈，这里直接拦下
	if (handlers.openCommandOutput === runScmErrorOpenCommandOutput) {
		dismissScmError();
		return;
	}
	const { command, stderr, exitCode, rootKey } = toast.payload;
	const content = buildGitErrorDocContent(command ?? '', stderr ?? '');
	const tabId = registerGitErrorDoc({ command: command ?? '', content, exitCode, rootKey });
	const label = translate ? translate('scm.gitErrorDocTitle') : 'Git Error';
	handlers.openCommandOutput(tabId, content, label);
	dismissScmError();
}

/** SCM 错误提示 hook：返回当前提示与动作 */
export function useScmErrorToast(): {
	toast: ScmErrorToast | null;
	dismiss: () => void;
	runAction: (action: ScmErrorToastAction) => void;
	openCommandOutput: () => void;
} {
	const current = useSyncExternalStore(subscribe, getSnapshot);
	return useMemo(
		() => ({
			toast: current,
			dismiss: dismissScmError,
			runAction: runScmErrorAction,
			openCommandOutput: runScmErrorOpenCommandOutput,
		}),
		[current]
	);
}
