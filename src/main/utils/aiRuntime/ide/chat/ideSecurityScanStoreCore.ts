/**
 * 安全扫描持久库：userData/security/ 下的跨会话扫描元数据 + 发现明细。
 *
 * 布局：
 * - index.json — 扫描元数据 manifest（id → SecurityScanMeta）
 * - findings/<id>.json — 单次扫描的发现明细数组
 * 写入点：提交预检 SARIF 落盘后程序化登记（gitRpc 产物导入）；
 * 读取方：security:// handler（磁盘旧 SARIF 产物仍兼容枚举，不覆盖）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { app } from 'electron';

/** 严重级（与提交预检 SARIF 产物字段一致） */
export type SecurityScanLevel = 'critical' | 'high' | 'medium' | 'low' | 'info';

/** 单条安全发现（跨会话持久化的规范化视图） */
export interface SecurityScanFinding {
	/** 发现 id */
	id: string;
	/** 规则 id */
	ruleId: string;
	/** 标题 */
	title: string;
	/** 摘要 */
	summary: string;
	/** 严重级 */
	severity: SecurityScanLevel;
	/** 置信度 */
	confidence?: string;
	/** 处置状态 */
	disposition?: string;
	/** 指纹 */
	fingerprint: string;
	/** 位置（仓库相对路径 + 行区间） */
	locations: Array<{ path: string; startLine?: number; endLine?: number }>;
	/** 扩展证据行（SARIF codeFlows/properties 提取；产物未记录时缺省） */
	evidence?: string[];
	/** 修复建议（SARIF 规则 help/properties 提取；产物未记录时缺省） */
	remediation?: string;
}

/** 扫描覆盖率（登记方可扩展字段；completeness 必填） */
export interface SecurityScanCoverage {
	/** 覆盖完备性（如 staged-files / full-repo / partial） */
	completeness: string;
	/** 扩展覆盖指标 */
	[key: string]: unknown;
}

/** 扫描元数据（index.json 条目） */
export interface SecurityScanMeta {
	/** 扫描 id */
	id: string;
	/** 产出方名称 */
	producer: string;
	/** 产出方版本 */
	producerVersion?: string;
	/** 创建时间（ISO） */
	createdAt: string;
	/** 扫描目标仓库根 */
	repositoryRoot?: string;
	/** 发现条数 */
	findingCount: number;
	/** 覆盖率 */
	coverage?: SecurityScanCoverage;
	/** 溯源信息（脱敏后对象原样持久化） */
	provenance?: Record<string, unknown>;
}

/** 登记输入（写入点提供） */
export interface SecurityScanRegistration {
	/** 扫描 id（缺省 preflight-<时间戳>） */
	id?: string;
	/** 产出方名称 */
	producer: string;
	/** 产出方版本 */
	producerVersion?: string;
	/** 创建时间（ISO；缺省当前时刻） */
	createdAt?: string;
	/** 扫描目标仓库根 */
	repositoryRoot?: string;
	/** 覆盖率 */
	coverage?: SecurityScanCoverage;
	/** 溯源信息 */
	provenance?: Record<string, unknown>;
	/** 发现明细 */
	findings: SecurityScanFinding[];
}

/** index.json 文档形状 */
interface ScanIndexDocument {
	/** schema 版本 */
	version: number;
	/** id → 元数据 */
	scans: Record<string, SecurityScanMeta>;
}

/** index schema 版本 */
const INDEX_VERSION = 1;

/** 默认扫描库根：userData/security */
export function defaultSecurityScanRoot(): string {
	return path.join(app.getPath('userData'), 'security');
}

/** 读取 index（缺失/损坏返回空表） */
async function readIndex(root: string): Promise<ScanIndexDocument> {
	try {
		const raw = await fs.readFile(path.join(root, 'index.json'), 'utf8');
		const doc = JSON.parse(raw) as ScanIndexDocument;
		if (doc && doc.version === INDEX_VERSION && doc.scans && typeof doc.scans === 'object') return doc;
	} catch {
		// info 缺失/损坏均按空表处理（可再生数据）
	}
	return { version: INDEX_VERSION, scans: {} };
}

/** 原子写（临时文件 + rename，避免半写 index） */
async function writeJsonAtomic(target: string, doc: unknown): Promise<void> {
	await fs.mkdir(path.dirname(target), { recursive: true });
	const tmp = `${target}.tmp`;
	await fs.writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
	await fs.rename(tmp, target);
}

/**
 * 程序化登记一次扫描（幂等：同 id 覆盖元数据与发现明细）。
 * @param registration 登记输入
 * @param root 扫描库根（测试注入）
 * @returns 写入的元数据
 */
export async function registerSecurityScan(registration: SecurityScanRegistration, root?: string): Promise<SecurityScanMeta> {
	const base = root ?? defaultSecurityScanRoot();
	const id = registration.id ?? `preflight-${Date.now()}`;
	const meta: SecurityScanMeta = {
		id,
		producer: registration.producer,
		createdAt: registration.createdAt ?? new Date().toISOString(),
		findingCount: registration.findings.length,
		...(registration.producerVersion ? { producerVersion: registration.producerVersion } : {}),
		...(registration.repositoryRoot ? { repositoryRoot: registration.repositoryRoot } : {}),
		...(registration.coverage ? { coverage: registration.coverage } : {}),
		...(registration.provenance ? { provenance: registration.provenance } : {}),
	};
	await writeJsonAtomic(path.join(base, 'findings', `${encodeURIComponent(id)}.json`), registration.findings);
	const index = await readIndex(base);
	index.scans[id] = meta;
	await writeJsonAtomic(path.join(base, 'index.json'), index);
	return meta;
}

/**
 * 列出全部已登记扫描（新扫描在前）。
 * @param root 扫描库根（测试注入）
 * @returns 元数据列表
 */
export async function listSecurityScans(root?: string): Promise<SecurityScanMeta[]> {
	const index = await readIndex(root ?? defaultSecurityScanRoot());
	return Object.values(index.scans).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

/**
 * 读取扫描元数据 + 发现明细。
 * @param id 扫描 id
 * @param root 扫描库根（测试注入）
 * @returns 包；未登记返回 null
 */
export async function getSecurityScanBundle(
	id: string,
	root?: string,
): Promise<{ meta: SecurityScanMeta; findings: SecurityScanFinding[] } | null> {
	const base = root ?? defaultSecurityScanRoot();
	const index = await readIndex(base);
	const meta = index.scans[id];
	if (!meta) return null;
	try {
		const raw = await fs.readFile(path.join(base, 'findings', `${encodeURIComponent(id)}.json`), 'utf8');
		const findings = JSON.parse(raw) as SecurityScanFinding[];
		return { meta, findings: Array.isArray(findings) ? findings : [] };
	} catch {
		// info 发现文件缺失按空明细处理（元数据仍可展示）
		return { meta, findings: [] };
	}
}
