/**
 * Codex 安全包兼容导入测试：清单/发现/覆盖三文档合并、指纹稳定、非法路径与损坏降级。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	importCodexBundleDocuments,
	importCodexBundleFromDirectory,
} from '../codexBundleImportCore';

/** 构造最小合法清单文档 */
function makeManifest(): Record<string, unknown> {
	return {
		documentType: 'codex-security.scan-manifest',
		schemaVersion: '1.0',
		scan: {
			id: 'scan-1',
			producer: { name: 'codex-security', version: '2.0.0' },
			status: 'completed',
			startedAt: '2026-02-01T00:00:00.000Z',
			target: { kind: 'repository' },
		},
	};
}

/** 构造最小合法发现文档 */
function makeFindings(): Record<string, unknown> {
	return {
		documentType: 'codex-security.findings',
		schemaVersion: '1.0',
		scanId: 'scan-1',
		findings: [
			{
				findingId: 'finding-a',
				ruleId: 'security/sql-injection',
				title: 'SQL 注入',
				summary: '用户输入拼接 SQL',
				severity: { level: 'critical', score: 9.5 },
				confidence: { level: 'high' },
				taxonomy: { category: 'injection', cwe: ['CWE-89'] },
				fingerprints: { algorithm: 'codex-security/v1', primary: 'codex-fp-a' },
				locations: [{ path: 'src/app.ts', startLine: 10, endLine: 12 }],
				validation: { status: 'validated' },
			},
			{
				findingId: 'finding-b',
				ruleId: 'security/weak-crypto',
				title: '弱加密',
				summary: '使用 MD5',
				severity: { level: 'medium' },
				locations: [{ path: 'src\\crypto.ts', startLine: 4 }],
			},
		],
	};
}

/** 构造最小合法覆盖文档 */
function makeCoverage(): Record<string, unknown> {
	return {
		documentType: 'codex-security.coverage',
		schemaVersion: '1.0',
		scanId: 'scan-1',
		mode: 'repository',
		completeness: 'complete',
	};
}

/** 在临时目录写出完整安全包 */
async function writeBundle(root: string): Promise<void> {
	await fs.mkdir(root, { recursive: true });
	await fs.writeFile(path.join(root, 'scan-manifest.json'), JSON.stringify(makeManifest()), 'utf8');
	await fs.writeFile(path.join(root, 'findings.json'), JSON.stringify(makeFindings()), 'utf8');
	await fs.writeFile(path.join(root, 'coverage.json'), JSON.stringify(makeCoverage()), 'utf8');
	await fs.mkdir(path.join(root, 'exports'), { recursive: true });
	await fs.writeFile(path.join(root, 'report.md'), '# 报告', 'utf8');
	await fs.writeFile(path.join(root, 'exports', 'results.sarif'), JSON.stringify({ version: '2.1.0', runs: [] }), 'utf8');
}

describe('Codex 安全包兼容导入', () => {
	/** 临时根目录 */
	let tempRoot: string;

	beforeEach(async () => {
		tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-bundle-'));
	});

	afterEach(async () => {
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	it('三文档合并映射为统一发现，指纹取供应商主指纹且稳定', () => {
		const outcome = importCodexBundleDocuments({
			manifest: makeManifest(),
			findings: makeFindings(),
			coverage: makeCoverage(),
			repositoryRoot: 'D:\\repo',
		});
		expect(outcome.ok).toBe(true);
		expect(outcome.producer).toEqual({ name: 'codex-security', version: '2.0.0' });
		expect(outcome.documentCount).toBe(1);
		expect(outcome.findings).toHaveLength(2);
		expect(outcome.findings[0]).toMatchObject({
			ruleId: 'security/sql-injection',
			title: 'SQL 注入',
			summary: '用户输入拼接 SQL',
			severity: 'critical',
			confidence: 'high',
			disposition: 'validated',
			locations: [{ path: 'src/app.ts', startLine: 10, endLine: 12 }],
		});
		expect(outcome.findings[0]?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
		expect(outcome.findings[1]?.locations).toEqual([{ path: 'src/crypto.ts', startLine: 4 }]);
		const again = importCodexBundleDocuments({
			manifest: makeManifest(),
			findings: makeFindings(),
			coverage: makeCoverage(),
			repositoryRoot: 'D:\\repo',
		});
		expect(again.findings.map((item) => item.fingerprint)).toEqual(
			outcome.findings.map((item) => item.fingerprint),
		);
	});

	it('扫描 id 不一致时拒绝整包', () => {
		const coverage = { ...makeCoverage(), scanId: 'scan-other' };
		const outcome = importCodexBundleDocuments({
			manifest: makeManifest(),
			findings: makeFindings(),
			coverage,
			repositoryRoot: '/repo',
		});
		expect(outcome.ok).toBe(false);
		expect(outcome.errors[0]).toContain('scan');
	});

	it('绝对路径与越界路径不落入发现位置，回退到未知位置', () => {
		const findings = makeFindings();
		(findings.findings as Array<Record<string, unknown>>)[1]!.locations = [
			{ path: '../escape.ts', startLine: 2 },
		];
		const outcome = importCodexBundleDocuments({
			manifest: makeManifest(),
			findings,
			coverage: makeCoverage(),
			repositoryRoot: '/repo',
		});
		expect(outcome.findings[1]?.locations).toEqual([{ path: 'unknown', startLine: 1 }]);
		expect(outcome.errors.length).toBeGreaterThan(0);
	});

	it('同指纹发现去重并统计重复数', () => {
		const findings = makeFindings();
		const list = findings.findings as Array<Record<string, unknown>>;
		list.push({ ...list[0] });
		const outcome = importCodexBundleDocuments({
			manifest: makeManifest(),
			findings,
			coverage: makeCoverage(),
			repositoryRoot: '/repo',
		});
		expect(outcome.findings).toHaveLength(2);
		expect(outcome.duplicateCount).toBe(1);
	});

	it('目录导入读取报告与 SARIF 附件', async () => {
		const bundleDir = path.join(tempRoot, 'bundle');
		await writeBundle(bundleDir);
		const outcome = await importCodexBundleFromDirectory({
			bundleDirectory: bundleDir,
			repositoryRoot: '/repo',
		});
		expect(outcome.ok).toBe(true);
		expect(outcome.findings).toHaveLength(2);
		expect(outcome.report).toBe('# 报告');
		expect(outcome.sarif).toEqual({ version: '2.1.0', runs: [] });
	});

	it('清单损坏或缺失返回失败而不抛出', async () => {
		const bundleDir = path.join(tempRoot, 'broken');
		await fs.mkdir(bundleDir, { recursive: true });
		await fs.writeFile(path.join(bundleDir, 'scan-manifest.json'), '{ broken', 'utf8');
		const outcome = await importCodexBundleFromDirectory({
			bundleDirectory: bundleDir,
			repositoryRoot: '/repo',
		});
		expect(outcome.ok).toBe(false);
		expect(outcome.findings).toEqual([]);
		expect(outcome.errors[0]).toContain('读取');
	});

	it('非法版本拒绝导入', () => {
		const manifest = { ...makeManifest(), schemaVersion: '2.0' };
		const outcome = importCodexBundleDocuments({
			manifest,
			findings: makeFindings(),
			coverage: makeCoverage(),
			repositoryRoot: '/repo',
		});
		expect(outcome.ok).toBe(false);
	});
});
