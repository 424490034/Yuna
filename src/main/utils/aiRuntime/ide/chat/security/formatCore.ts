/**
 * 安全扫描工具出参文案：把结构化结果转成模型可读文本。
 */
import { describeSecurityScanTarget } from './findingsCore';
import { formatSecurityScanElapsed } from './progressCore';
import type {
	SecurityScanCancelResult,
	SecurityScanPreflight,
	SecurityScanStartResult,
	SecurityScanStatusSnapshot,
	SecurityScanValidateResult,
} from './types';

/**
 * 格式化 preflight 结果。
 * @param preflight 前置条件快照
 * @returns 文案
 */
export function formatSecurityScanPreflight(preflight: SecurityScanPreflight): string {
	const lines = [
		preflight.ready ? '安全扫描前置检查通过。' : `安全扫描前置检查未通过：${preflight.blockers.join('；')}`,
		`工作区：${preflight.workspaceRoot}`,
		`目标：${describeSecurityScanTarget(preflight.target)}`,
		`扫描代理：${preflight.agent.name}（${preflight.agent.available ? '可用' : '不可用'}）`,
		`已有扫描：${preflight.existingScans.length} 条`,
	];
	for (const scan of preflight.existingScans.slice(0, 5)) {
		lines.push(`- ${scan.id} [${scan.status}] 发现 ${scan.findingCount} 项（${scan.createdAt}）`);
	}
	lines.push(`可用规则：${preflight.rules.map((rule) => rule.id).join(', ')}`);
	lines.push('使用 action=start 启动本地扫描。');
	return lines.join('\n');
}

/**
 * 格式化 start 结果。
 * @param result 启动结果
 * @returns 文案
 */
export function formatSecurityScanStart(result: SecurityScanStartResult): string {
	if (!result.ok) return `error: ${result.error ?? '安全扫描启动失败'}`;
	return [
		`安全扫描已启动：scan_id=${result.scanId}，operation_id=${result.operationId}。`,
		'扫描在后台执行，使用 action=status 查询状态。',
	].join('\n');
}

/**
 * 格式化 status 结果。
 * @param status 状态快照
 * @returns 文案
 */
export function formatSecurityScanStatus(status: SecurityScanStatusSnapshot | null): string {
	if (!status) return '未找到匹配的安全扫描记录。';
	const lines = [
		`安全扫描 ${status.scan.id}：${status.operation?.phase ?? status.scan.status}；发现 ${status.findings.total} 项。`,
	];
	if (status.operation) {
		lines.push(`运行：${status.operation.operationId}（${status.operation.phase}）`);
	}
	if (status.progress) {
		const percent =
			status.progress.completionPercent !== undefined
				? `，完成度 ${status.progress.completionPercent}%`
				: '';
		lines.push(`进度：已耗时 ${formatSecurityScanElapsed(status.progress.elapsedMs)}${percent}`);
		if (status.progress.lastOutput) lines.push(`最近产出：${status.progress.lastOutput}`);
	}
	const severityText = Object.entries(status.findings.bySeverity)
		.filter(([, count]) => count > 0)
		.map(([severity, count]) => `${severity}=${count}`)
		.join(', ');
	if (severityText) lines.push(`严重级分布：${severityText}`);
	for (const finding of status.findings.top) {
		const disposition = finding.disposition ? `，处置=${finding.disposition}` : '';
		lines.push(`- [${finding.severity}] ${finding.id} ${finding.title}${disposition}`);
	}
	return lines.join('\n');
}

/**
 * 格式化 cancel 结果。
 * @param result 取消结果
 * @returns 文案
 */
export function formatSecurityScanCancel(result: SecurityScanCancelResult): string {
	if (result.cancelled && result.operation) {
		return `已请求取消：operation_id=${result.operation.operationId}（scan_id=${result.operation.scanId}）。`;
	}
	if (result.error) return `未取消：${result.error}`;
	return '当前没有运行中的安全扫描。';
}

/**
 * 格式化 validate 结果。
 * @param result 校验结果
 * @returns 文案
 */
export function formatSecurityScanValidate(result: SecurityScanValidateResult): string {
	if (!result.ok || !result.finding) return `error: ${result.error ?? '发现校验失败'}`;
	return `发现 ${result.finding.id} 的处置已更新为 ${result.finding.disposition ?? 'pending'}。`;
}
