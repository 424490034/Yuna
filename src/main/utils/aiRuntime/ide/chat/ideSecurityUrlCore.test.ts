import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import { parseInternalUrl } from './ideUrlParseCore';
import { formatScanFreshnessNote, IdeSecurityUrlHandler } from './ideSecurityUrlCore';
import { registerSecurityScan } from './ideSecurityScanStoreCore';
import type { SchemeHost } from './ideUrlRouterTypes';

/** host 快照（securityEnabled 门禁数据源） */
function hostWith(securityEnabled: boolean): SchemeHost {
	return { skillUriAccess: false, ruleCount: 0, securityEnabled, settingsApproval: false };
}

/** 临时扫描目录 + 最小 SARIF 产物 */
async function makeScanDir(findings: number): Promise<{ dir: string; scanId: string }> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'security-scans-'));
	const scanId = 'preflight-1700000000000';
	const doc = {
		$schema: 'https://json.schemastore.org/sarif-2.1.0.json',
		version: '2.1.0',
		runs: [
			{
				tool: { driver: { name: 'yuna-preflight', version: '1.0.0', rules: [] } },
				results: Array.from({ length: findings }, (_item, index) => ({
					ruleId: `credential/secret-${index}`,
					level: 'error',
					message: { text: `疑似凭据：secret-${index}` },
					fingerprints: { 'security/v1': `fp-${index}` },
					properties: { findingId: `credential/secret-${index}:a.env`, disposition: 'blocked', 'security-severity': 9.1 },
					locations: [
						{
							physicalLocation: {
								artifactLocation: { uri: 'a.env', uriBaseId: '%SRCROOT%' },
								region: { startLine: 3 },
							},
						},
					],
				})),
				originalUriBaseIds: { '%SRCROOT%': { uri: 'file:///tmp/repo/' } },
			},
		],
	};
	await fs.writeFile(path.join(dir, `${scanId}.sarif`), JSON.stringify(doc), 'utf8');
	return { dir, scanId };
}

describe('security:// handler', () => {
	it('spec：virtual backing + lines 选择器 + 不可变 + 无 write', () => {
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => os.tmpdir(), enabled: () => true });
		expect(handler.spec.backing).toBe('virtual');
		expect(handler.spec.selectors).toBe('lines');
		expect(handler.spec.immutable).toBe(true);
		expect(handler.spec.write).toBeUndefined();
	});

	it('门禁：设置关闭时 resolve/complete 拒绝或返回空', async () => {
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => os.tmpdir(), enabled: () => false });
		await expect(handler.resolve(parseInternalUrl('security://scans'))).rejects.toThrow(/disabled/);
		expect(await handler.complete('')).toEqual([]);
	});

	it('设置接线：agent.securityEnabled 经设置存储真实生效（缺省解析器）', async () => {
		const store = getIdeYunaSettingsStore();
		// info 默认解析器不注入 enabled：直接读 agent.securityEnabled
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => os.tmpdir() });
		try {
			store.set('agent.securityEnabled', true);
			expect(handler.promptDoc(hostWith(true))).toContain('security://scans');
			await expect(handler.resolve(parseInternalUrl('security://scans'))).resolves.toBeDefined();
			store.set('agent.securityEnabled', false);
			await expect(handler.resolve(parseInternalUrl('security://scans'))).rejects.toThrow(/disabled/);
			store.delete('agent.securityEnabled');
			// info 未设置时回退目录默认 false
			await expect(handler.resolve(parseInternalUrl('security://scans'))).rejects.toThrow(/disabled/);
		} finally {
			store.delete('agent.securityEnabled');
		}
	});

	it('promptDoc：host.securityEnabled 关闭不广告、开启广告', () => {
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => os.tmpdir(), enabled: () => true });
		expect(handler.promptDoc(hostWith(false))).toBeUndefined();
		expect(handler.promptDoc(hostWith(true))).toContain('security://scans');
	});

	it('命名空间 + 扫描列表（新扫描在前）', async () => {
		const { dir, scanId } = await makeScanDir(1);
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			const namespace = await handler.resolve(parseInternalUrl('security://'));
			expect(namespace.content).toContain('security://scans');
			expect(namespace.isDirectory).toBe(true);
			const list = await handler.resolve(parseInternalUrl('security://scans'));
			expect(list.content).toContain(scanId);
			expect(list.content).toContain('yuna-preflight');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('扫描概要 + findings 列表 + 单条发现渲染（各段齐全）', async () => {
		const { dir, scanId } = await makeScanDir(2);
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			const summary = await handler.resolve(parseInternalUrl(`security://scans/${scanId}`));
			expect(summary.content).toContain('Findings: **2**');
			expect(summary.content).toContain('manifest');
			const findings = await handler.resolve(parseInternalUrl(`security://scans/${scanId}/findings`));
			expect(findings.content).toContain(encodeURIComponent('credential/secret-0:a.env'));
			const detail = await handler.resolve(
				parseInternalUrl(`security://scans/${scanId}/findings/${encodeURIComponent('credential/secret-0:a.env')}`),
			);
			expect(detail.content).toContain('## Summary');
			expect(detail.content).toContain('## Locations');
			expect(detail.content).toContain('## Evidence');
			expect(detail.content).toContain('## Remediation');
			expect(detail.content).toContain('a.env:3');
			expect(detail.content).toContain('**critical**');
			// info 产物未记录时占位明确「本扫描产物未记录」，不误导为「无证据」
			expect(detail.content).toContain('本扫描产物未记录扩展证据');
			expect(detail.content).toContain('本扫描产物未记录修复建议');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('单条发现：SARIF codeFlows 与规则 help 可提取时渲染证据与修复建议', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'security-evidence-'));
		const scanId = 'preflight-1700000000001';
		const doc = {
			$schema: 'https://json.schemastore.org/sarif-2.1.0.json',
			version: '2.1.0',
			runs: [
				{
					tool: {
						driver: {
							name: 'yuna-preflight',
							rules: [{ id: 'credential/secret', help: { text: 'Rotate the credential and purge it from history.' } }],
						},
					},
					results: [
						{
							ruleId: 'credential/secret',
							level: 'error',
							message: { text: '疑似凭据' },
							properties: { findingId: 'credential/secret:b.env' },
							codeFlows: [
								{
									threadFlowLocations: [
										{ location: { message: { text: '步骤一：配置文件读取密钥' } } },
										{ location: { message: { text: '步骤二：请求携带该密钥' } } },
									],
								},
							],
						},
					],
				},
			],
		};
		await fs.writeFile(path.join(dir, `${scanId}.sarif`), JSON.stringify(doc), 'utf8');
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			const detail = await handler.resolve(
				parseInternalUrl(`security://scans/${scanId}/findings/${encodeURIComponent('credential/secret:b.env')}`),
			);
			// info 证据来自 codeFlows 步骤说明
			expect(detail.content).toContain('步骤一：配置文件读取密钥');
			expect(detail.content).toContain('步骤二：请求携带该密钥');
			// info 修复建议来自规则 help
			expect(detail.content).toContain('Rotate the credential');
			expect(detail.content).not.toContain('本扫描产物未记录扩展证据');
			expect(detail.content).not.toContain('本扫描产物未记录修复建议');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('manifest/sarif/report 机器可读导出', async () => {
		const { dir, scanId } = await makeScanDir(1);
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			const manifest = await handler.resolve(parseInternalUrl(`security://scans/${scanId}/manifest`));
			expect(manifest.contentType).toBe('application/json');
			expect(manifest.content).toContain('"findingCount": 1');
			const sarif = await handler.resolve(parseInternalUrl(`security://scans/${scanId}/sarif`));
			expect(sarif.content).toContain('sarif-2.1.0');
			const report = await handler.resolve(parseInternalUrl(`security://scans/${scanId}/report`));
			expect(report.content).toContain('# Security report');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('未知扫描/未知子资源报模型可读错误', async () => {
		const { dir } = await makeScanDir(0);
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			await expect(handler.resolve(parseInternalUrl('security://scans/nope'))).rejects.toThrow(/Unknown security scan/);
			await expect(handler.resolve(parseInternalUrl('security://nope'))).rejects.toThrow(/Unknown security resource/);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('complete：scans 与子资源候选 + query 过滤', async () => {
		const { dir, scanId } = await makeScanDir(1);
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			const all = await handler.complete('');
			expect(all.some((item) => item.value === 'scans')).toBe(true);
			expect(all.some((item) => item.value === `scans/${scanId}/findings`)).toBe(true);
			expect(all.some((item) => item.value === `scans/${scanId}/coverage`)).toBe(true);
			expect(all.some((item) => item.value === `scans/${scanId}/provenance`)).toBe(true);
			const filtered = await handler.complete(scanId);
			expect(filtered.every((item) => item.value.includes(scanId))).toBe(true);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('持久库扫描：store 登记后列表/概要/coverage/provenance 可读（无 SARIF 时显式报错）', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'security-store-handler-'));
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			await registerSecurityScan(
				{
					id: 'scan-store-1',
					producer: 'yuna-preflight',
					createdAt: new Date().toISOString(),
					repositoryRoot: '/tmp/repo',
					coverage: { completeness: 'staged-files', scannedFileCount: 3 },
					provenance: { workflowFingerprint: 'wf-1' },
					findings: [
						{
							id: 'credential/x:a.env',
							ruleId: 'credential/x',
							title: '疑似凭据：x',
							summary: '摘要',
							severity: 'high',
							fingerprint: 'fp-x',
							locations: [{ path: 'a.env', startLine: 2 }],
						},
					],
				},
				dir,
			);
			const list = await handler.resolve(parseInternalUrl('security://scans'));
			expect(list.content).toContain('scan-store-1');
			expect(list.content).toContain('1 finding(s)');
			const summary = await handler.resolve(parseInternalUrl('security://scans/scan-store-1'));
			expect(summary.content).toContain('Status: **completed**');
			expect(summary.content).toContain('Coverage: **staged-files**');
			expect(summary.content).toContain('coverage');
			expect(summary.content).toContain('provenance');
			const coverage = await handler.resolve(parseInternalUrl('security://scans/scan-store-1/coverage'));
			expect(coverage.contentType).toBe('application/json');
			expect(coverage.content).toContain('"completeness": "staged-files"');
			const provenance = await handler.resolve(parseInternalUrl('security://scans/scan-store-1/provenance'));
			expect(provenance.content).toContain('wf-1');
			// info store-only 扫描无磁盘 SARIF：显式报错而非静默
			await expect(handler.resolve(parseInternalUrl('security://scans/scan-store-1/sarif'))).rejects.toThrow(/no SARIF export/);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('磁盘旧产物无 coverage/provenance：子资源显式报错', async () => {
		const { dir, scanId } = await makeScanDir(1);
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			await expect(handler.resolve(parseInternalUrl(`security://scans/${scanId}/coverage`))).rejects.toThrow(/no coverage data/);
			await expect(handler.resolve(parseInternalUrl(`security://scans/${scanId}/provenance`))).rejects.toThrow(/no provenance data/);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('新鲜度注记：24h 内无注记，超期概要带 stale notes', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'security-stale-'));
		const oldId = 'preflight-1700000000000';
		await registerSecurityScan(
			{ id: oldId, producer: 'yuna-preflight', createdAt: new Date(1_700_000_000_000).toISOString(), findings: [] },
			dir,
		);
		const handler = new IdeSecurityUrlHandler({ resolveScanDir: () => dir, enabled: () => true });
		try {
			const summary = await handler.resolve(parseInternalUrl(`security://scans/${oldId}`));
			expect(summary.notes?.[0]).toMatch(/may be stale/);
			expect(formatScanFreshnessNote(new Date().toISOString())).toBeUndefined();
			expect(formatScanFreshnessNote(new Date(1_700_000_000_000).toISOString())).toMatch(/may be stale/);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
