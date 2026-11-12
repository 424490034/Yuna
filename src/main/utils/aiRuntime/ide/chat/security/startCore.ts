/**
 * 安全扫描启动核心：派发 security-reviewer 后立即返回，由后台等待终态并落库。
 *
 * 取消优先：后台迟到产出不会把已取消的运行翻回完成。
 */
import { randomUUID } from 'node:crypto';

import { runSecurityScanInBackground } from './backgroundCore';
import { finalizeSecurityScanFailed } from './finalizeCore';
import {
	SECURITY_SCAN_RULES,
	buildSecurityScanPrompt,
} from './findingsCore';
import { putSecurityScanOperation, updateSecurityScanOperation } from './operationsCore';
import {
	buildSecurityScanOperationSnapshot,
	registerSecurityScanEntry,
	securityScanNowIso,
} from './scanWriteCore';
import { securityScanTargetBlockers } from './targetCore';
import type {
	SecurityScanStartResult,
	SecurityScanSubagentDispatchResult,
	SecurityScanTarget,
	SecurityScanToolDeps,
} from './types';

/** 登记启动失败 */
async function failStart(input: {
	deps: SecurityScanToolDeps;
	scanId: string;
	operationId: string;
	target: SecurityScanTarget;
	message: string;
}): Promise<SecurityScanStartResult> {
	await finalizeSecurityScanFailed({
		deps: input.deps,
		operationId: input.operationId,
		scanId: input.scanId,
		target: input.target,
		message: input.message,
	});
	return {
		ok: false,
		scanId: input.scanId,
		operationId: input.operationId,
		error: input.message,
	};
}

/**
 * start：派发 security-reviewer 扫描并返回 scanId。
 * @param deps 工具依赖
 * @param request 目标、可选扫描 id 与超时
 * @returns 启动结果
 */
export async function startSecurityScan(
	deps: SecurityScanToolDeps,
	request: { target: SecurityScanTarget; scanId?: string; timeoutMs?: number },
): Promise<SecurityScanStartResult> {
	const blockers = securityScanTargetBlockers(request.target);
	if (!deps.workspaceRoot.trim()) blockers.push('缺少工作区根目录');
	if (blockers.length > 0) return { ok: false, error: blockers.join('；') };
	const at = securityScanNowIso(deps);
	const scanId = request.scanId?.trim() || `scan-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
	const operationId = `scanop-${randomUUID().slice(0, 8)}`;
	await registerSecurityScanEntry({ deps, scanId, status: 'running', target: request.target, findings: [] });
	putSecurityScanOperation(
		buildSecurityScanOperationSnapshot({ operationId, scanId, phase: 'running', at }),
	);
	let dispatched: SecurityScanSubagentDispatchResult;
	try {
		dispatched = await deps.dispatchSubagent({
			prompt: buildSecurityScanPrompt({
				workspaceRoot: deps.workspaceRoot,
				target: request.target,
				rules: SECURITY_SCAN_RULES,
			}),
			workspaceRoot: deps.workspaceRoot,
			subagentType: 'security-reviewer',
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return failStart({ deps, scanId, operationId, target: request.target, message });
	}
	if (!dispatched.ok || !dispatched.taskId) {
		return failStart({
			deps,
			scanId,
			operationId,
			target: request.target,
			message: dispatched.error ?? '子代理派发失败',
		});
	}
	const taskId = dispatched.taskId;
	updateSecurityScanOperation(operationId, 'running', { taskId });
	// info 后台等待：不阻塞工具返回，终态、进度与超时由后台核心处理
	runSecurityScanInBackground({
		deps,
		operationId,
		scanId,
		target: request.target,
		taskId,
		...(request.timeoutMs ? { timeoutMs: request.timeoutMs } : {}),
	});
	return { ok: true, scanId, operationId };
}
