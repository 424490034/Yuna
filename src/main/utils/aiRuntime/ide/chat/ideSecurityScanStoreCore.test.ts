/**
 * ideSecurityScanStoreCore 测试：登记 / 列表 / 包读取（临时目录）。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	getSecurityScanBundle,
	listSecurityScans,
	registerSecurityScan,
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
});
