/**
 * security_scan 工具装配：动作白名单、参数级审批档与执行分发。
 *
 * 仅本地能力：preflight / start / status / cancel / validate；
 * 子代理派发、等待与停止由宿主注入，存储按工作区派生的项目隔离根落盘。
 */
import { tool as aiTool, type Tool } from 'ai';
import { z } from 'zod';

import { resolveSecurityScanRoot } from '../ideSecurityScanStoreCore';
import { declareToolTiers, type ToolTierDeclarations } from '../ideToolLoadModeCore';
import type { UrlToolTier } from '../ideUrlRouterTypes';
import {
	buildSecurityScanPreflight,
} from './preflightCore';
import {
	cancelSecurityScan,
	getSecurityScanStatus,
	validateSecurityScanFinding,
} from './inspectCore';
import { startSecurityScan } from './startCore';
import { createSecurityScanStoreAdapter } from './storeAdapter';
import {
	normalizeSecurityScanTarget,
} from './targetCore';
import {
	formatSecurityScanCancel,
	formatSecurityScanPreflight,
	formatSecurityScanStart,
	formatSecurityScanStatus,
	formatSecurityScanValidate,
} from './formatCore';
import type {
	SecurityScanDisposition,
	SecurityScanSubagentDispatcher,
	SecurityScanSubagentStopper,
	SecurityScanSubagentWaiter,
	SecurityScanTargetKind,
	SecurityScanToolDeps,
} from './types';

/** 工具输入 */
interface SecurityScanToolInput {
	/** 动作 */
	action: 'preflight' | 'start' | 'status' | 'cancel' | 'validate';
	/** 目标类型 */
	target_kind?: SecurityScanTargetKind;
	/** 包含路径 */
	include_paths?: string[];
	/** 排除路径 */
	exclude_paths?: string[];
	/** 基准修订 */
	base_revision?: string;
	/** 目标修订 */
	head_revision?: string;
	/** 扫描 id */
	scan_id?: string;
	/** 运行 id */
	operation_id?: string;
	/** 发现 id */
	finding_id?: string;
	/** 处置结论 */
	disposition?: SecurityScanDisposition;
	/** 扫描总超时（秒；缺省 10 分钟） */
	timeout_sec?: number;
}

/** 工具装配选项 */
export interface SecurityScanToolEntryOptions {
	/** 工作区根 */
	workspaceRoot: string;
	/** 扫描库根（缺省按工作区派生） */
	storeRoot?: string;
	/** 子代理派发 */
	dispatchSubagent: SecurityScanSubagentDispatcher;
	/** 子代理等待 */
	waitSubagent: SecurityScanSubagentWaiter;
	/** 子代理停止 */
	stopSubagent?: SecurityScanSubagentStopper;
	/** 扫描总超时（毫秒；缺省 10 分钟） */
	timeoutMs?: number;
}

/**
 * 参数级审批档：status 只读；validate 低风险写；start/cancel 为状态变更。
 * @param args 工具入参
 * @returns 审批档位
 */
export function resolveSecurityScanApprovalTier(args: Record<string, unknown>): UrlToolTier {
	const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';
	if (action === 'status') return 'read';
	if (action === 'validate') return 'write';
	if (action === 'start' || action === 'cancel') return 'exec';
	return 'read';
}

/** 工具输入 schema（参数命名贴近既有安全扫描动作语义） */
const securityScanInputSchema = z.object({
	action: z
		.enum(['preflight', 'start', 'status', 'cancel', 'validate'])
		.describe('Local action: preflight/start/status/cancel/validate'),
	target_kind: z
		.enum(['repository', 'scoped_path', 'ref_diff', 'working_tree'])
		.optional()
		.describe('Scan target kind (default repository)'),
	include_paths: z.array(z.string()).optional().describe('Repository-relative include paths'),
	exclude_paths: z.array(z.string()).optional().describe('Repository-relative exclude paths'),
	base_revision: z.string().optional().describe('Base revision for ref_diff scans'),
	head_revision: z.string().optional().describe('Head revision for ref_diff scans'),
	scan_id: z.string().optional().describe('Scan id for status/cancel/validate'),
	operation_id: z.string().optional().describe('Operation id for status/cancel'),
	finding_id: z.string().optional().describe('Finding id for validate'),
	disposition: z
		.enum(['validated', 'rejected', 'pending'])
		.optional()
		.describe('validated=true positive, rejected=false positive, pending=undetermined'),
	timeout_sec: z
		.number()
		.int()
		.positive()
		.optional()
		.describe('Total scan timeout in seconds (default 600)'),
});

/**
 * 把工具入参转为规范化目标。
 * @param input 工具入参
 * @returns 扫描目标
 */
function targetFromInput(input: SecurityScanToolInput) {
	return normalizeSecurityScanTarget({
		...(input.target_kind ? { kind: input.target_kind } : {}),
		...(input.include_paths ? { includePaths: input.include_paths } : {}),
		...(input.exclude_paths ? { excludePaths: input.exclude_paths } : {}),
		...(input.base_revision ? { baseRevision: input.base_revision } : {}),
		...(input.head_revision ? { headRevision: input.head_revision } : {}),
	});
}

/**
 * 创建 security_scan 工具条目。
 * @param options 宿主注入依赖
 * @returns 工具条目
 */
export function createSecurityScanToolEntry(
	options: SecurityScanToolEntryOptions,
): Tool<SecurityScanToolInput, string> & ToolTierDeclarations {
	const deps: SecurityScanToolDeps = {
		workspaceRoot: options.workspaceRoot,
		store: createSecurityScanStoreAdapter(
			options.storeRoot ?? resolveSecurityScanRoot(options.workspaceRoot),
		),
		dispatchSubagent: options.dispatchSubagent,
		waitSubagent: options.waitSubagent,
		...(options.stopSubagent ? { stopSubagent: options.stopSubagent } : {}),
		...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
	};
	return declareToolTiers(
		aiTool({
			description:
				'Run a local security scan with the read-only security-reviewer sub-agent. ' +
				'Actions: preflight (target scope, existing scans, rules), start (dispatch background scan), ' +
				'status (by scan_id/operation_id or latest), cancel (stop a running scan), ' +
				'validate (set a finding disposition: validated/rejected/pending).',
			inputSchema: securityScanInputSchema,
			execute: async (input: SecurityScanToolInput): Promise<string> => {
				if (input.action === 'preflight') {
					return formatSecurityScanPreflight(
						await buildSecurityScanPreflight(deps, targetFromInput(input)),
					);
				}
				if (input.action === 'start') {
					return formatSecurityScanStart(
						await startSecurityScan(deps, {
							target: targetFromInput(input),
							...(input.timeout_sec ? { timeoutMs: input.timeout_sec * 1000 } : {}),
						}),
					);
				}
				if (input.action === 'status') {
					return formatSecurityScanStatus(
						await getSecurityScanStatus(deps, {
							...(input.scan_id ? { scanId: input.scan_id } : {}),
							...(input.operation_id ? { operationId: input.operation_id } : {}),
						}),
					);
				}
				if (input.action === 'cancel') {
					return formatSecurityScanCancel(
						await cancelSecurityScan(deps, {
							...(input.scan_id ? { scanId: input.scan_id } : {}),
							...(input.operation_id ? { operationId: input.operation_id } : {}),
						}),
					);
				}
				if (!input.scan_id || !input.finding_id || !input.disposition) {
					return 'error: validate 需要 scan_id、finding_id 与 disposition';
				}
				return formatSecurityScanValidate(
					await validateSecurityScanFinding(deps, {
						scanId: input.scan_id,
						findingId: input.finding_id,
						disposition: input.disposition,
					}),
				);
			},
		}),
		{
			loadMode: 'discoverable',
			approvalTier: resolveSecurityScanApprovalTier,
		},
	);
}
