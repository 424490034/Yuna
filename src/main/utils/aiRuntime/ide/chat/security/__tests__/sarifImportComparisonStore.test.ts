/**
 * SARIF 导入 / 跨扫比较 / 私有存储测试。
 *
 * 覆盖：合法 SARIF 解析、缺字段容忍、多文件合并去重、损坏文件降级、
 * 指纹稳定比较、项目隔离、有界保留裁剪、损坏索引恢复。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	getSecurityScanBundle,
	listSecurityScans,
	resolveSecurityScanRoot,
} from '../../ideSecurityScanStoreCore';
import {
	compareSecurityScanBundles,
	compareSecurityScanFindings,
} from '../comparisonCore';
import { storeImportedSarif } from '../importedScanStoreCore';
import { pruneSecurityScans } from '../securityScanRetentionCore';
import {
	importSarifDocuments,
	importSarifFile,
	importSarifFiles,
	type SarifImportOutcome,
} from '../sarifImportCore';
import { makeBundle, makeFinding, makeSarif } from './helpers/sarifFixtures';

describe('SARIF 导入与比较', () => {
	/** 临时目录 */
	let tempRoot: string;

	beforeEach(async () => {
		tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'sarif-import-'));
	});

	afterEach(async () => {
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	it('解析合法 SARIF：规则、结果、位置、级别、指纹且重复导入指纹稳定', () => {
		const outcome = importSarifDocuments({ documents: [makeSarif()], repositoryRoot: 'D:\\repo' });
		expect(outcome.ok).toBe(true);
		expect(outcome.producer).toEqual({ name: 'fixture-scanner', version: '1.0.0' });
		expect(outcome.findings).toHaveLength(2);
		expect(outcome.findings[0]).toMatchObject({
			ruleId: 'js/sql-injection',
			title: 'SQL 注入',
			summary: '用户输入拼接 SQL',
			severity: 'critical',
			locations: [{ path: 'src/app.ts', startLine: 10, endLine: 12 }],
		});
		expect(outcome.findings[1]?.ruleId).toBe('js/sql-injection');
		expect(outcome.findings[0]?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
		const again = importSarifDocuments({ documents: [makeSarif()], repositoryRoot: 'D:\\repo' });
		expect(again.findings.map((item) => item.fingerprint)).toEqual(outcome.findings.map((item) => item.fingerprint));
	});

	it('多文档合并去重，缺字段结果容忍', () => {
		const merged = importSarifDocuments({ documents: [makeSarif(), makeSarif()], repositoryRoot: '/repo' });
		expect(merged.findings).toHaveLength(2);
		expect(merged.duplicateCount).toBe(2);
		expect(merged.documentCount).toBe(2);
		const sparse = {
			version: '2.1.0',
			runs: [{ tool: { driver: { name: 'sparse' } }, results: [{ level: 'bogus' }] }],
		};
		const tolerated = importSarifDocuments({ documents: [sparse], repositoryRoot: '/repo' });
		expect(tolerated.ok).toBe(true);
		expect(tolerated.findings[0]).toMatchObject({
			ruleId: 'sarif.unknown',
			summary: 'sarif.unknown',
			severity: 'info',
			locations: [],
		});
	});

	it('非法版本文档被跳过并返回错误', () => {
		const outcome = importSarifDocuments({ documents: [{ version: '2.0.0', runs: [] }], repositoryRoot: '/repo' });
		expect(outcome.ok).toBe(false);
		expect(outcome.findings).toEqual([]);
		expect(outcome.errors).toHaveLength(1);
	});

	it('损坏文件降级：单文件返回失败，多文件跳过坏文件保留好文件', async () => {
		const goodPath = path.join(tempRoot, 'good.sarif');
		const badPath = path.join(tempRoot, 'bad.sarif');
		await fs.writeFile(goodPath, JSON.stringify(makeSarif()), 'utf8');
		await fs.writeFile(badPath, '{ broken', 'utf8');
		const single = await importSarifFile({ filePath: badPath, repositoryRoot: '/repo' });
		expect(single.ok).toBe(false);
		expect(single.errors[0]).toContain('解析失败');
		const merged = await importSarifFiles({ filePaths: [goodPath, badPath], repositoryRoot: '/repo' });
		expect(merged.ok).toBe(true);
		expect(merged.findings).toHaveLength(2);
		expect(merged.errors).toHaveLength(1);
	});

	it('按指纹比较两扫：新增 / 已修复 / 持续', () => {
		const report = compareSecurityScanFindings({
			before: [makeFinding('fp-a'), makeFinding('fp-b')],
			after: [makeFinding('fp-b'), makeFinding('fp-c')],
		});
		expect(report.resolved.map((item) => item.fingerprint)).toEqual(['fp-a']);
		expect(report.introduced.map((item) => item.fingerprint)).toEqual(['fp-c']);
		expect(report.persistent.map((item) => item.after.fingerprint)).toEqual(['fp-b']);
	});

	it('未完成的 after 扫描禁止宣称已修复', () => {
		expect(() =>
			compareSecurityScanBundles({
				before: makeBundle('completed', []),
				after: makeBundle('failed', []),
			}),
		).toThrow(/completed/);
	});

	it('项目级私有存储隔离：不同工作区互不可见', async () => {
		const repoA = path.join(tempRoot, 'repo-a');
		const repoB = path.join(tempRoot, 'repo-b');
		await fs.mkdir(repoA);
		await fs.mkdir(repoB);
		const outcome = importSarifDocuments({ documents: [makeSarif()], repositoryRoot: repoA });
		const stored = await storeImportedSarif({
			repositoryRoot: repoA,
			outcome,
			baseRoot: tempRoot,
			scanId: 'scan-a',
			createdAt: '2026-01-01T00:00:00.000Z',
		});
		expect(stored.ok).toBe(true);
		const rootA = resolveSecurityScanRoot(repoA, tempRoot);
		expect((await listSecurityScans(rootA)).map((item) => item.id)).toEqual(['scan-a']);
		expect((await getSecurityScanBundle('scan-a', rootA))?.findings).toHaveLength(2);
		expect(await getSecurityScanBundle('scan-a', resolveSecurityScanRoot(repoB, tempRoot))).toBeNull();
	});

	it('有界保留：超出上限时裁剪最旧扫描并删除明细文件', async () => {
		const repo = path.join(tempRoot, 'repo-retention');
		await fs.mkdir(repo);
		const outcome = importSarifDocuments({ documents: [makeSarif()], repositoryRoot: repo });
		for (let index = 1; index <= 4; index += 1) {
			const stored = await storeImportedSarif({
				repositoryRoot: repo,
				outcome,
				baseRoot: tempRoot,
				scanId: `scan-${index}`,
				createdAt: `2026-01-0${index}T00:00:00.000Z`,
				maxScans: 2,
			});
			expect(stored.ok).toBe(true);
		}
		const root = resolveSecurityScanRoot(repo, tempRoot);
		expect((await listSecurityScans(root)).map((item) => item.id)).toEqual(['scan-4', 'scan-3']);
		expect(await getSecurityScanBundle('scan-1', root)).toBeNull();
		await expect(fs.stat(path.join(root, 'findings', 'scan-1.json'))).rejects.toThrow();
		const retained = await pruneSecurityScans({ root, maxScans: 2 });
		expect(retained).toEqual({ ok: true, removedIds: [], warnings: [] });
	});

	it('损坏索引可恢复：写入新扫描后列表仅含新条目', async () => {
		const repo = path.join(tempRoot, 'repo-corrupt');
		await fs.mkdir(repo);
		const root = resolveSecurityScanRoot(repo, tempRoot);
		await fs.mkdir(root, { recursive: true });
		await fs.writeFile(path.join(root, 'index.json'), 'not-json', 'utf8');
		const outcome = importSarifDocuments({ documents: [makeSarif()], repositoryRoot: repo });
		const stored = await storeImportedSarif({
			repositoryRoot: repo,
			outcome,
			baseRoot: tempRoot,
			scanId: 'recovered',
			createdAt: '2026-01-01T00:00:00.000Z',
		});
		expect(stored.ok).toBe(true);
		expect((await listSecurityScans(root)).map((item) => item.id)).toEqual(['recovered']);
	});

	it('存储失败降级：解析失败不写库并返回告警', async () => {
		const failedOutcome: SarifImportOutcome = {
			ok: false,
			findings: [],
			producer: { name: 'SARIF importer' },
			documentCount: 0,
			skippedDocumentCount: 1,
			duplicateCount: 0,
			errors: ['SARIF 文档损坏'],
		};
		const stored = await storeImportedSarif({
			repositoryRoot: path.join(tempRoot, 'repo-failed'),
			outcome: failedOutcome,
			baseRoot: tempRoot,
		});
		expect(stored.ok).toBe(false);
		expect(stored.warnings).toContain('SARIF 文档损坏');
	});

	it('私有存储权限：POSIX 目录 0700 / 文件 0600，Windows 降级为可观测读写', async () => {
		const repo = path.join(tempRoot, 'repo-permission');
		await fs.mkdir(repo);
		const outcome = importSarifDocuments({ documents: [makeSarif()], repositoryRoot: repo });
		const stored = await storeImportedSarif({
			repositoryRoot: repo,
			outcome,
			baseRoot: tempRoot,
			scanId: 'scan-permission',
			createdAt: '2026-01-01T00:00:00.000Z',
		});
		expect(stored.ok).toBe(true);
		const root = resolveSecurityScanRoot(repo, tempRoot);
		const findingsFile = path.join(root, 'findings', 'scan-permission.json');
		const indexFile = path.join(root, 'index.json');
		const fileStat = await fs.stat(findingsFile);
		const indexStat = await fs.stat(indexFile);
		expect(fileStat.isFile()).toBe(true);
		expect(indexStat.isFile()).toBe(true);
		// 平台不支持 POSIX 位语义时（win32）明确降级：只验证可读可解析
		if (process.platform !== 'win32') {
			expect((await fs.stat(root)).mode & 0o777).toBe(0o700);
			expect((await fs.stat(path.join(root, 'findings'))).mode & 0o777).toBe(0o700);
			expect(fileStat.mode & 0o777).toBe(0o600);
			expect(indexStat.mode & 0o777).toBe(0o600);
		} else {
			expect(JSON.parse(await fs.readFile(findingsFile, 'utf8'))).toHaveLength(2);
			expect(JSON.parse(await fs.readFile(indexFile, 'utf8'))).toMatchObject({
				version: 1,
				scans: { 'scan-permission': { id: 'scan-permission' } },
			});
		}
	});
});
