/**
 * ideSecurityScanStoreCore 测试：登记 / 列表 / 包读取 / 项目隔离 / 文件锁 / 状态生命周期 / 报告持久化（临时目录）。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	defaultSecurityScanRoot,
	encodeSecurityScanProjectKey,
	getSecurityScanBundle,
	listSecurityScans,
	registerSecurityScan,
	resolveSecurityScanRoot,
	withSecurityScanFileLock,
	type SecurityScanFinding,
} from './ideSecurityScanStoreCore';

/** 最小发现条目 */
function makeFinding(index: number): SecurityScanFinding {
	return {
		id: `credential/secret-${index}:a.env`,
		ruleId: `credential/secret-${index}`,
		title: `疑似凭据：secret-${index}`,
		summary: '摘要',
		severity: 'high',
		fingerprint: `fp-${index}`,
		locations: [{ path: 'a.env', startLine: 3 }],
	};
}

describe('ideSecurityScanStoreCore', () => {
	/** 临时库根 */
	let root: string;

	beforeEach(async () => {
		root = await fs.mkdtemp(path.join(os.tmpdir(), 'security-store-'));
	});

	afterEach(async () => {
		await fs.rm(root, { recursive: true, force: true });
	});

	it('登记后列表可见（新扫描在前）+ 包读取含明细', async () => {
		await registerSecurityScan(
			{
				id: 'scan-old',
				producer: 'yuna-preflight',
				createdAt: '2026-01-01T00:00:00.000Z',
				findings: [makeFinding(1)],
			},
			root,
		);
		const newer = await registerSecurityScan(
			{
				id: 'scan-new',
				producer: 'yuna-preflight',
				producerVersion: '1.0.0',
				createdAt: '2026-02-01T00:00:00.000Z',
				repositoryRoot: '/tmp/repo',
				coverage: { completeness: 'staged-files', scannedFileCount: 4 },
				provenance: { workflowFingerprint: 'wf' },
				findings: [makeFinding(1), makeFinding(2)],
			},
			root,
		);
		expect(newer.findingCount).toBe(2);
		const list = await listSecurityScans(root);
		expect(list.map((item) => item.id)).toEqual(['scan-new', 'scan-old']);
		const bundle = await getSecurityScanBundle('scan-new', root);
		expect(bundle?.meta.coverage?.completeness).toBe('staged-files');
		expect(bundle?.meta.provenance?.workflowFingerprint).toBe('wf');
		expect(bundle?.findings).toHaveLength(2);
		expect(bundle?.findings[0]?.locations[0]?.path).toBe('a.env');
	});

	it('同 id 重复登记幂等覆盖', async () => {
		await registerSecurityScan({ id: 'dup', producer: 'p', createdAt: '2026-01-01T00:00:00.000Z', findings: [makeFinding(1)] }, root);
		await registerSecurityScan({ id: 'dup', producer: 'p', createdAt: '2026-01-02T00:00:00.000Z', findings: [] }, root);
		const list = await listSecurityScans(root);
		expect(list).toHaveLength(1);
		expect(list[0]?.findingCount).toBe(0);
		const bundle = await getSecurityScanBundle('dup', root);
		expect(bundle?.findings).toEqual([]);
	});

	it('缺 id 自动生成 preflight-<时间戳>；未登记包返回 null；坏 index 按空表', async () => {
		const meta = await registerSecurityScan({ producer: 'p', findings: [] }, root);
		expect(meta.id).toMatch(/^preflight-\d+$/);
		expect(await getSecurityScanBundle('nope', root)).toBeNull();
		await fs.writeFile(path.join(root, 'index.json'), 'not-json', 'utf8');
		expect(await listSecurityScans(root)).toEqual([]);
	});

	it('扫描库按项目隔离：不同 repositoryRoot 派生不同根且互不可见', async () => {
		const base = await fs.mkdtemp(path.join(os.tmpdir(), 'security-base-'));
		try {
			const rootA = resolveSecurityScanRoot('/tmp/project-alpha', base);
			const rootB = resolveSecurityScanRoot('/tmp/project-beta', base);
			// info 同一 repositoryRoot 规范化后派生同一根（反斜杠/尾斜杠等价）
			expect(rootA).toBe(resolveSecurityScanRoot('\\tmp\\project-alpha\\', base));
			expect(rootA).not.toBe(rootB);
			expect(path.basename(rootA)).toContain(encodeSecurityScanProjectKey('/tmp/project-alpha'));
			await registerSecurityScan({ id: 'a-1', producer: 'p', repositoryRoot: '/tmp/project-alpha', findings: [] }, rootA);
			await registerSecurityScan({ id: 'b-1', producer: 'p', repositoryRoot: '/tmp/project-beta', findings: [] }, rootB);
			// info 项目 A 视角看不到项目 B 的扫描，反之亦然
			expect((await listSecurityScans(rootA)).map((item) => item.id)).toEqual(['a-1']);
			expect((await listSecurityScans(rootB)).map((item) => item.id)).toEqual(['b-1']);
			expect(await getSecurityScanBundle('b-1', rootA)).toBeNull();
			expect(await getSecurityScanBundle('a-1', rootB)).toBeNull();
		} finally {
			await fs.rm(base, { recursive: true, force: true });
		}
	});

	it('项目键派生：规范化哈希稳定且缺省根为 userData/security/<key>', () => {
		expect(encodeSecurityScanProjectKey('/tmp/repo')).toBe(encodeSecurityScanProjectKey('\\tmp\\repo\\'));
		expect(encodeSecurityScanProjectKey('/tmp/repo')).not.toBe(encodeSecurityScanProjectKey('/tmp/other'));
		const derived = resolveSecurityScanRoot('/tmp/repo');
		expect(derived).toBe(path.join(defaultSecurityScanRoot(), encodeSecurityScanProjectKey('/tmp/repo')));
	});

	it('缺省根登记：无显式 root 时按 registration.repositoryRoot 派生', async () => {
		const derived = resolveSecurityScanRoot('/tmp/site-default');
		try {
			await registerSecurityScan({ id: 'default-root-1', producer: 'p', repositoryRoot: '/tmp/site-default', findings: [] });
			expect((await listSecurityScans(derived)).map((item) => item.id)).toContain('default-root-1');
		} finally {
			await fs.rm(derived, { recursive: true, force: true });
		}
	});

	it('并发登记经文件锁串行：index 不丢条目', async () => {
		await Promise.all([
			registerSecurityScan({ id: 'race-a', producer: 'p', createdAt: '2026-01-01T00:00:00.000Z', findings: [] }, root),
			registerSecurityScan({ id: 'race-b', producer: 'p', createdAt: '2026-01-02T00:00:00.000Z', findings: [] }, root),
			registerSecurityScan({ id: 'race-c', producer: 'p', createdAt: '2026-01-03T00:00:00.000Z', findings: [] }, root),
		]);
		const ids = (await listSecurityScans(root)).map((item) => item.id);
		expect(ids).toEqual(expect.arrayContaining(['race-a', 'race-b', 'race-c']));
	});

	it('文件锁：被占锁时重试耗尽抛错，释放后可重新获取', async () => {
		const lockTarget = path.join(root, 'index.json');
		const lockPath = `${lockTarget}.lock`;
		await withSecurityScanFileLock(lockTarget, async () => {
			// info 持锁期间并发获取必须有界失败（O_EXCL 独占 + 超时重试）
			await expect(
				withSecurityScanFileLock(lockTarget, async () => 'inner', { retries: 2, retryDelayMs: 10 }),
			).rejects.toThrow(/超时/);
		});
		// info 持有者释放后锁文件已清理
		await expect(fs.stat(lockPath)).rejects.toThrow();
		const value = await withSecurityScanFileLock(lockTarget, async () => 'ok');
		expect(value).toBe('ok');
	});

	it('状态生命周期：登记带 status 原样返回；旧数据（无 status）加载默认 completed', async () => {
		const running = await registerSecurityScan(
			{ id: 'running-1', producer: 'p', status: 'running', createdAt: '2026-03-01T00:00:00.000Z', findings: [] },
			root,
		);
		expect(running.status).toBe('running');
		// info 旧数据兼容：手写无 status 的 index 条目，读出默认 completed
		await registerSecurityScan({ id: 'legacy-1', producer: 'p', createdAt: '2026-01-01T00:00:00.000Z', findings: [] }, root);
		const indexPath = path.join(root, 'index.json');
		const doc = JSON.parse(await fs.readFile(indexPath, 'utf8')) as {
			scans: Record<string, Record<string, unknown>>;
		};
		delete doc.scans['legacy-1']?.status;
		await fs.writeFile(indexPath, JSON.stringify(doc), 'utf8');
		const list = await listSecurityScans(root);
		expect(list.find((item) => item.id === 'legacy-1')?.status).toBe('completed');
		expect(list.find((item) => item.id === 'running-1')?.status).toBe('running');
		const bundle = await getSecurityScanBundle('legacy-1', root);
		expect(bundle?.meta.status).toBe('completed');
	});

	it('finding 可携带 status；缺省不带', async () => {
		await registerSecurityScan(
			{
				id: 'finding-status-1',
				producer: 'p',
				findings: [{ ...makeFinding(1), status: 'planned' }],
			},
			root,
		);
		const bundle = await getSecurityScanBundle('finding-status-1', root);
		expect(bundle?.findings[0]?.status).toBe('planned');
	});

	it('报告持久化：带 report 登记可读；不带时缺失；重登记清除旧报告', async () => {
		await registerSecurityScan(
			{ id: 'report-1', producer: 'p', report: '# 扫描报告\n\n共 1 项。', findings: [makeFinding(1)] },
			root,
		);
		expect((await getSecurityScanBundle('report-1', root))?.report).toBe('# 扫描报告\n\n共 1 项。');
		expect((await getSecurityScanBundle('nope', root))).toBeNull();
		await registerSecurityScan({ id: 'report-2', producer: 'p', findings: [] }, root);
		expect((await getSecurityScanBundle('report-2', root))?.report).toBeUndefined();
		// info 覆盖登记不带 report：清除上一次持久化的报告
		await registerSecurityScan({ id: 'report-1', producer: 'p', findings: [] }, root);
		expect((await getSecurityScanBundle('report-1', root))?.report).toBeUndefined();
	});

	it('私有权限：目录 0700 / 文件 0600（Windows 平台跳过断言）', async () => {
		await registerSecurityScan({ id: 'perm-1', producer: 'p', findings: [makeFinding(1)], report: 'r' }, root);
		if (process.platform !== 'win32') {
			const dirStat = await fs.stat(root);
			expect(dirStat.mode & 0o777).toBe(0o700);
			const fileStat = await fs.stat(path.join(root, 'index.json'));
			expect(fileStat.mode & 0o777).toBe(0o600);
		}
	});
});
