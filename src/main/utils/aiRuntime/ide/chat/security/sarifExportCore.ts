/**
 * 扫描发现 → SARIF 2.1.0 导出（security://sarif 的持久化数据源）。
 */
import { exportFindingsToSarif } from '../../../core/sarifCore';
import type { SecurityScanFinding } from '../ideSecurityScanStoreCore';

/**
 * 构造 SARIF 文档。
 * @param input 仓库根、产出方与发现
 * @returns SARIF 文档
 */
export function buildSecurityScanSarif(input: {
	repositoryRoot: string;
	producer: string;
	producerVersion: string;
	findings: readonly SecurityScanFinding[];
}): Record<string, unknown> {
	return exportFindingsToSarif({
		scan: {
			producer: { name: input.producer, version: input.producerVersion },
			target: { repositoryRoot: input.repositoryRoot },
		},
		findings: input.findings.map((finding) => ({
			id: finding.id,
			ruleId: finding.ruleId,
			title: finding.title,
			summary: finding.summary,
			severity: { level: finding.severity },
			locations: finding.locations.map((location) => ({
				path: location.path,
				...(location.startLine !== undefined ? { startLine: location.startLine } : {}),
				...(location.endLine !== undefined ? { endLine: location.endLine } : {}),
			})),
			fingerprint: finding.fingerprint,
			...(finding.confidence ? { confidence: finding.confidence } : {}),
			...(finding.disposition ? { disposition: finding.disposition } : {}),
		})),
	});
}
