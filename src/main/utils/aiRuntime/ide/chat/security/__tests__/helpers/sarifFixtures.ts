/**
 * SARIF 导入与比较测试夹具：合法文档、最小发现、状态化扫描包。
 */
import type { SecurityScanBundle, SecurityScanFinding, SecurityScanStatus } from '../../../ideSecurityScanStoreCore';

/** 最小合法 SARIF 文档（含规则、结果、位置、级别、指纹） */
export function makeSarif(): Record<string, unknown> {
	return {
		version: '2.1.0',
		runs: [
			{
				tool: {
					driver: {
						name: 'fixture-scanner',
						version: '1.0.0',
						rules: [
							{
								id: 'js/sql-injection',
								name: 'SQL',
								shortDescription: { text: 'SQL 注入' },
								properties: { tags: ['CWE-89'], 'security-severity': '9.5' },
							},
						],
					},
				},
				results: [
					{
						ruleId: 'js/sql-injection',
						level: 'error',
						message: { text: '用户输入拼接 SQL' },
						locations: [
							{
								physicalLocation: {
									artifactLocation: { uri: 'src/app.ts' },
									region: { startLine: 10, endLine: 12 },
								},
							},
						],
						fingerprints: { vendor: 'vendor-fp-1' },
					},
					{
						ruleIndex: 0,
						level: 'warning',
						message: { text: '缺少参数化查询' },
						locations: [
							{
								physicalLocation: {
									artifactLocation: { uri: 'src/db.ts' },
									region: { startLine: 3 },
								},
							},
						],
					},
				],
			},
		],
	};
}

/** 构造比较用最小发现 */
export function makeFinding(fingerprint: string): SecurityScanFinding {
	return {
		id: `finding-${fingerprint}`,
		ruleId: 'rule.test',
		title: fingerprint,
		summary: fingerprint,
		severity: 'high',
		fingerprint,
		locations: [{ path: 'src/a.ts', startLine: 1 }],
	};
}

/** 构造状态化扫描包 */
export function makeBundle(status: SecurityScanStatus, findings: SecurityScanFinding[]): SecurityScanBundle {
	return {
		meta: {
			id: `scan-${status}`,
			producer: 'p',
			createdAt: '2026-01-01T00:00:00.000Z',
			status,
			findingCount: findings.length,
		},
		findings,
	};
}
