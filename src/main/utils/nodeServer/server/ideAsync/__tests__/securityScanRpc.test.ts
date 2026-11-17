/**
 * 安全扫描 RPC 测试：SARIF 导入、跨扫比较、保留列举与路径/大小防护。
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

/** 测试扫描库基根（jest.mock 工厂可引用 mock 前缀变量） */
let mockBaseRoot = '';

jest.mock('../../../../aiRuntime/ide/chat/ideSecurityScanStoreCore', () => {
	const actual = jest.requireActual<typeof import('../../../../aiRuntime/ide/chat/ideSecurityScanStoreCore')>(
		'../../../../aiRuntime/ide/chat/ideSecurityScanStoreCore',
	);
	return {
		...actual,
		resolveSecurityScanRoot: (repositoryRoot: string, baseRoot?: string) =>
			actual.resolveSecurityScanRoot(repositoryRoot, baseRoot ?? mockBaseRoot),
	};
});

import type { LogicFuncProps } from '../../../router';
import { makeSarif } from '../../../../aiRuntime/ide/chat/security/__tests__/helpers/sarifFixtures';
import { readSarifFileGuarded } from '../securityScanPathGuard';
import {
	handleSecurityScanCompare,
	handleSecurityScanImport,
	handleSecurityScanList,
} from '../securityScanRpc';
import type {
	SecurityScanCompareReq,
	SecurityScanCompareResp,
	SecurityScanImportReq,
	SecurityScanImportResp,
	SecurityScanListReq,
	SecurityScanListResp,
} from '../securityScanTypes';
import { writeWorkspaceSnapshotV2 } from '../workspaceSnapshot';

/** 构造路由 props（仅填请求体） */
function makeProps<T, R>(body: T): LogicFuncProps<T, R> {
	return { requestBody: { body } } as unknown as LogicFuncProps<T, R>;
}

/** 调用导入 RPC */
function callImport(body: SecurityScanImportReq): Promise<SecurityScanImportResp> {
	return handleSecurityScanImport(makeProps<SecurityScanImportReq, SecurityScanImportResp>(body));
}

/** 调用比较 RPC */
function callCompare(body: SecurityScanCompareReq): Promise<SecurityScanCompareResp> {
	return handleSecurityScanCompare(makeProps<SecurityScanCompareReq, SecurityScanCompareResp>(body));
}

/** 调用列举 RPC */
function callList(body: SecurityScanListReq): Promise<SecurityScanListResp> {
	return handleSecurityScanList(makeProps<SecurityScanListReq, SecurityScanListResp>(body));
}

describe('安全扫描 RPC', () => {
	/** 临时目录 */
	let tempRoot: string;
	/** 工作区根 */
	let workspaceRoot: string;

	beforeEach(async () => {
		tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'security-scan-rpc-'));
		mockBaseRoot = path.join(tempRoot, 'security');
		workspaceRoot = path.join(tempRoot, 'repo');
		await fs.mkdir(workspaceRoot, { recursive: true });
		writeWorkspaceSnapshotV2({
			root: workspaceRoot,
			recents: [],
			refsByProject: {},
			untitledConfigPath: null,
			lastConfigPath: null,
			identity: null,
		});
	});

	afterEach(async () => {
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	it('导入合法 SARIF 并返回入库扫描与发现统计', async () => {
		const filePath = path.join(workspaceRoot, 'scan-a.sarif');
		await fs.writeFile(filePath, JSON.stringify(makeSarif()), 'utf8');
		const result = await callImport({
			filePaths: [filePath],
			scanId: 'scan-a',
			createdAt: '2026-01-01T00:00:00.000Z',
		});
		expect(result.ok).toBe(true);
		expect(result.scanId).toBe('scan-a');
		expect(result.findingCount).toBe(2);
		expect(result.documentCount).toBe(1);
		expect(result.warnings).toEqual([]);

		const listed = await callList({});
		expect(listed.ok).toBe(true);
		expect(listed.scans?.map((item) => item.id)).toEqual(['scan-a']);
		expect(listed.stats?.scanCount).toBe(1);
		expect(listed.stats?.totalFindingCount).toBe(2);
		const severityTotal = Object.values(listed.stats?.severityCounts ?? {}).reduce(
			(sum, value) => sum + value,
			0,
		);
		expect(severityTotal).toBe(2);
	});

	it('比较最近两次扫描：新增 / 已修复 / 持续', async () => {
		const firstPath = path.join(workspaceRoot, 'scan-1.sarif');
		await fs.writeFile(firstPath, JSON.stringify(makeSarif()), 'utf8');
		await callImport({ filePaths: [firstPath], scanId: 'scan-1', createdAt: '2026-01-01T00:00:00.000Z' });
		const secondDocument = {
			version: '2.1.0',
			runs: [
				{
					tool: { driver: { name: 'fixture-scanner', version: '1.0.0' } },
					results: [
						{
							ruleId: 'js/xss',
							level: 'warning',
							message: { text: '跨站脚本' },
							locations: [
								{
									physicalLocation: {
										artifactLocation: { uri: 'src/x.ts' },
										region: { startLine: 1 },
									},
								},
							],
							fingerprints: { vendor: 'vendor-fp-new' },
						},
					],
				},
			],
		};
		const secondPath = path.join(workspaceRoot, 'scan-2.sarif');
		await fs.writeFile(secondPath, JSON.stringify(secondDocument), 'utf8');
		await callImport({ filePaths: [secondPath], scanId: 'scan-2', createdAt: '2026-01-02T00:00:00.000Z' });

		const compared = await callCompare({});
		expect(compared.ok).toBe(true);
		expect(compared.before?.id).toBe('scan-1');
		expect(compared.after?.id).toBe('scan-2');
		expect(compared.comparison?.introduced).toHaveLength(1);
		expect(compared.comparison?.resolved).toHaveLength(2);
		expect(compared.comparison?.persistent).toHaveLength(0);
	});

	it('路径越界拒绝读取且不抛崩', async () => {
		const outsidePath = path.join(tempRoot, 'outside.sarif');
		await fs.writeFile(outsidePath, JSON.stringify(makeSarif()), 'utf8');
		const result = await callImport({ filePaths: [outsidePath] });
		expect(result.ok).toBe(false);
		expect(result.error).toContain('没有可导入');
		expect(result.warnings?.[0]).toContain('不在调用方工作区');
	});

	it('损坏 JSON 返回可读解析错误而非抛崩', async () => {
		const brokenPath = path.join(workspaceRoot, 'broken.sarif');
		await fs.writeFile(brokenPath, '{ broken', 'utf8');
		const result = await callImport({ filePaths: [brokenPath] });
		expect(result.ok).toBe(false);
		expect(result.warnings?.[0]).toContain('解析失败');
	});

	it('显式受控目录可读、工作区根不一致拒绝', async () => {
		const controlled = path.join(tempRoot, 'controlled');
		await fs.mkdir(controlled, { recursive: true });
		const controlledFile = path.join(controlled, 'scan.sarif');
		await fs.writeFile(controlledFile, JSON.stringify(makeSarif()), 'utf8');
		const allowed = await callImport({
			filePaths: [controlledFile],
			allowedRoots: [controlled],
			scanId: 'scan-controlled',
		});
		expect(allowed.ok).toBe(true);
		expect(allowed.findingCount).toBe(2);

		const mismatched = await callImport({
			filePaths: [controlledFile],
			workspaceRoot: path.join(tempRoot, 'other'),
		});
		expect(mismatched.ok).toBe(false);
		expect(mismatched.error).toContain('不一致');
	});

	it('单文件大小上限：超限返回可读错误', async () => {
		const oversizedPath = path.join(workspaceRoot, 'oversized.sarif');
		await fs.writeFile(oversizedPath, Buffer.alloc(64, 0x20));
		const read = await readSarifFileGuarded({
			filePath: oversizedPath,
			workspaceRoot,
			allowedRoots: [workspaceRoot],
			maxBytes: 32,
		});
		expect(read.ok).toBe(false);
		if (!read.ok) {
			expect(read.error).toContain('超过上限');
		}
	});
});
