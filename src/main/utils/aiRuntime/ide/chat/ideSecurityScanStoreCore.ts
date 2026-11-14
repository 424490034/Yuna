/**
 * 安全扫描持久库：userData/security/<projectKey>/ 下的按项目隔离跨会话扫描元数据 + 发现明细。
 *
 * 布局：
 * - index.json — 扫描元数据 manifest（id → SecurityScanMeta；写入经 O_EXCL 独占锁串行）
 * - findings/<id>.json — 单次扫描的发现明细数组
 * - reports/<id>.md — 扫描器产出的报告（可选；缺失时 security:// 回落实时合成）
 * - sarif/<id>.json — 扫描结果 SARIF 导出（可选；security://sarif 数据源）
 * 写入点：提交预检 SARIF 落盘后程序化登记（gitRpc 产物导入）；
 * 读取方：security:// handler（磁盘旧 SARIF 产物仍兼容枚举，不覆盖）。
 * 隔离口径：projectKey 派生自 repositoryRoot 规范化哈希，不同项目互不可见。
 * 权限口径：目录 0700 / 文件 0600（Windows 无 POSIX 位 mode，创建时传入并跳过 chmod）。
 */
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { app } from 'electron';

/** 严重级（与提交预检 SARIF 产物字段一致） */
export type SecurityScanLevel = 'critical' | 'high' | 'medium' | 'low' | 'info';

/** 扫描生命周期状态（scan 与 finding 共用的状态枚举） */
export type SecurityScanStatus = 'planned' | 'running' | 'completed' | 'partial' | 'cancelled' | 'failed';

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
	/** 生命周期状态（旧数据缺省；读出时不补默认） */
	status?: SecurityScanStatus;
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
	/** 生命周期状态（旧数据缺省；读出时默认 completed） */
	status?: SecurityScanStatus;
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
	/** 生命周期状态（缺省 completed） */
	status?: SecurityScanStatus;
	/** 扫描目标仓库根（缺省显式 root 时派生项目隔离根） */
	repositoryRoot?: string;
	/** 覆盖率 */
	coverage?: SecurityScanCoverage;
	/** 溯源信息 */
	provenance?: Record<string, unknown>;
	/** 扫描器产出的报告（持久化后 security:// 优先读取；重登记缺省清除） */
	report?: string;
	/** SARIF 导出文档（持久化后 security://sarif 读取；重登记缺省清除） */
	sarif?: unknown;
	/** 发现明细 */
	findings: SecurityScanFinding[];
}

/** 读取包（元数据 + 发现明细 + 可选报告/SARIF） */
export interface SecurityScanBundle {
	/** 元数据 */
	meta: SecurityScanMeta;
	/** 发现明细 */
	findings: SecurityScanFinding[];
	/** 持久化报告（扫描器产出时存在） */
	report?: string;
	/** 持久化 SARIF 导出（写入时存在） */
	sarif?: unknown;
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

/** 私有目录权限（POSIX 0700） */
const PRIVATE_DIRECTORY_MODE = 0o700;

/** 私有文件权限（POSIX 0600） */
const PRIVATE_FILE_MODE = 0o600;

/** 锁文件 stale 阈值（持有者崩溃遗留锁的强制回收） */
const LOCK_STALE_MS = 30_000;

/** 锁默认重试次数（含首次；有界等待，超时抛错不无限阻塞） */
const LOCK_DEFAULT_RETRIES = 50;

/** 锁默认重试间隔（毫秒） */
const LOCK_DEFAULT_RETRY_DELAY_MS = 50;

/** 文件锁选项 */
export interface SecurityScanLockOptions {
	/** 最大获取尝试次数（含首次） */
	retries?: number;
	/** 重试间隔（毫秒） */
	retryDelayMs?: number;
}

/**
 * 项目键派生：repositoryRoot 规范化（反斜杠归一 + 去尾斜杠 + resolve）后取短哈希。
 * @param repositoryRoot 扫描目标仓库根
 * @returns 项目键（可读前缀 + sha256 短哈希）
 */
export function encodeSecurityScanProjectKey(repositoryRoot: string): string {
	const normalized = path.resolve(repositoryRoot.replaceAll('\\', '/')).replaceAll('\\', '/').replace(/\/+$/, '');
	const digest = createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 12);
	const readable = normalized
		.replace(/^\//, '')
		.replace(/[^a-zA-Z0-9._-]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(-60);
	return `${readable || 'project'}-${digest}`;
}

/**
 * 按项目隔离的扫描库根。
 * @param repositoryRoot 扫描目标仓库根
 * @param baseRoot 基根（缺省 userData/security；测试注入）
 * @returns 项目子目录
 */
export function resolveSecurityScanRoot(repositoryRoot: string, baseRoot?: string): string {
	return path.join(baseRoot ?? defaultSecurityScanRoot(), encodeSecurityScanProjectKey(repositoryRoot));
}

/** 默认全局扫描库基根：userData/security（项目子目录的父级 + 旧 SARIF 产物兼容枚举根） */
export function defaultSecurityScanRoot(): string {
	return path.join(app.getPath('userData'), 'security');
}

/**
 * 确保私有目录存在（0700）。
 * 平台差异：Windows 无 POSIX 位 mode，mkdir 的 mode 参数被忽略；非 win32 显式 chmod 抵消 umask。
 * @param directory 目录路径
 */
async function ensurePrivateDirectory(directory: string): Promise<void> {
	await fs.mkdir(directory, { recursive: true, mode: PRIVATE_DIRECTORY_MODE });
	if (process.platform !== 'win32') {
		try {
			await fs.chmod(directory, PRIVATE_DIRECTORY_MODE);
		} catch {
			// info 文件系统不支持 chmod 时不阻断（尽力而为私有化）
		}
	}
}

/**
 * 原子写私有文件（独占临时文件 + rename，mode 0600）。
 * @param target 目标文件路径
 * @param content 文本内容
 */
async function writeSecurityFileAtomic(target: string, content: string): Promise<void> {
	await ensurePrivateDirectory(path.dirname(target));
	const temporaryPath = `${target}.${process.pid}.${randomUUID()}.tmp`;
	try {
		// info wx 独占创建：并发原子写者不共享临时文件
		await fs.writeFile(temporaryPath, content, { encoding: 'utf8', mode: PRIVATE_FILE_MODE, flag: 'wx' });
		if (process.platform !== 'win32') {
			try {
				await fs.chmod(temporaryPath, PRIVATE_FILE_MODE);
			} catch {
				// info chmod 不可用不阻断（创建 mode 已尽力）
			}
		}
		try {
			await fs.rename(temporaryPath, target);
		} catch (error) {
			// info Windows rename 覆盖偶发 EEXIST/EPERM：先删旧文件再改名（平台差异）
			const code = errnoCodeOf(error);
			if (process.platform !== 'win32' || (code !== 'EEXIST' && code !== 'EPERM')) throw error;
			await fs.rm(target, { force: true });
			await fs.rename(temporaryPath, target);
		}
	} finally {
		await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
	}
}

/**
 * 提取错误码（跨 realm 安全：jest/jsdom 环境下 fs 错误与全局 Error 不同 realm，instanceof 不可靠）。
 * @param error 捕获的错误
 * @returns 错误码；无错误码返回空串
 */
function errnoCodeOf(error: unknown): string {
	if (typeof error === 'object' && error !== null && 'code' in error) {
		return String((error as { code?: unknown }).code);
	}
	return '';
}

/**
 * 清理 stale 锁文件（持有者崩溃遗留超过阈值时强制回收）。
 * @param lockPath 锁文件路径
 */
async function clearStaleLock(lockPath: string): Promise<void> {
	try {
		const stat = await fs.stat(lockPath);
		if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
			await fs.rm(lockPath, { force: true });
		}
	} catch {
		// info 锁文件已消失（持有者刚释放）：无需处理
	}
}

/**
 * 独占文件锁（O_EXCL lock 文件 + 有界超时重试）。
 * @param lockTarget 锁目标路径（锁文件为 <lockTarget>.lock）
 * @param operation 持锁执行的操作
 * @param options 重试选项（测试注入）
 * @returns 操作结果；重试耗尽抛超时错
 */
export async function withSecurityScanFileLock<T>(
	lockTarget: string,
	operation: () => Promise<T>,
	options: SecurityScanLockOptions = {},
): Promise<T> {
	const retries = options.retries ?? LOCK_DEFAULT_RETRIES;
	const retryDelayMs = options.retryDelayMs ?? LOCK_DEFAULT_RETRY_DELAY_MS;
	const lockPath = `${lockTarget}.lock`;
	await ensurePrivateDirectory(path.dirname(lockTarget));
	let handle: fs.FileHandle | undefined;
	for (let attempt = 0; attempt < retries; attempt += 1) {
		try {
			handle = await fs.open(lockPath, 'wx', PRIVATE_FILE_MODE);
			break;
		} catch (error) {
			const code = errnoCodeOf(error);
			if (code !== 'EEXIST') throw error;
			// info 命中他人锁：先尝试回收 stale 锁再等待重试
			await clearStaleLock(lockPath);
			if (attempt + 1 >= retries) {
				throw new Error(`获取安全扫描库锁超时：${lockPath}（${retries} 次重试内未释放）`);
			}
			await delay(retryDelayMs);
		}
	}
	if (!handle) {
		throw new Error(`获取安全扫描库锁失败：${lockPath}`);
	}
	try {
		// info 写入持有者信息便于诊断遗留锁
		await handle.writeFile(`${JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() })}\n`, 'utf8');
		return await operation();
	} finally {
		await handle.close().catch(() => undefined);
		await fs.rm(lockPath, { force: true }).catch(() => undefined);
	}
}

/**
 * 读取 index（缺失/损坏返回空表；旧条目缺 status 时默认 completed）。
 * @param base 库根
 * @returns index 文档
 */
async function readIndex(base: string): Promise<ScanIndexDocument> {
	try {
		const raw = await fs.readFile(path.join(base, 'index.json'), 'utf8');
		const doc = JSON.parse(raw) as ScanIndexDocument;
		if (doc && doc.version === INDEX_VERSION && doc.scans && typeof doc.scans === 'object') {
			// info 旧数据生命周期兼容：无 status 条目读出默认 completed
			const scans: Record<string, SecurityScanMeta> = {};
			for (const [id, meta] of Object.entries(doc.scans)) {
				scans[id] = { ...meta, status: meta.status ?? 'completed' };
			}
			return { version: doc.version, scans };
		}
	} catch {
		// info 缺失/损坏均按空表处理（可再生数据）
	}
	return { version: INDEX_VERSION, scans: {} };
}

/**
 * 程序化登记一次扫描（幂等：同 id 覆盖元数据与发现明细；写入经独占锁串行）。
 * @param registration 登记输入
 * @param root 扫描库根（测试注入；缺省按 registration.repositoryRoot 派生项目隔离根）
 * @returns 写入的元数据
 */
export async function registerSecurityScan(
	registration: SecurityScanRegistration,
	root?: string,
): Promise<SecurityScanMeta> {
	const base =
		root ??
		(registration.repositoryRoot !== undefined
			? resolveSecurityScanRoot(registration.repositoryRoot)
			: defaultSecurityScanRoot());
	const id = registration.id ?? `preflight-${Date.now()}`;
	const meta: SecurityScanMeta = {
		id,
		producer: registration.producer,
		createdAt: registration.createdAt ?? new Date().toISOString(),
		status: registration.status ?? 'completed',
		findingCount: registration.findings.length,
		...(registration.producerVersion ? { producerVersion: registration.producerVersion } : {}),
		...(registration.repositoryRoot ? { repositoryRoot: registration.repositoryRoot } : {}),
		...(registration.coverage ? { coverage: registration.coverage } : {}),
		...(registration.provenance ? { provenance: registration.provenance } : {}),
	};
	await ensurePrivateDirectory(base);
	await writeSecurityFileAtomic(
		path.join(base, 'findings', `${encodeURIComponent(id)}.json`),
		`${JSON.stringify(registration.findings, null, 2)}\n`,
	);
	// info 报告持久化：带 report 写入；缺省清除旧报告（覆盖登记语义）
	const reportPath = path.join(base, 'reports', `${encodeURIComponent(id)}.md`);
	if (registration.report !== undefined) {
		await writeSecurityFileAtomic(reportPath, registration.report);
	} else {
		// info 目录不存在时 rm force 静默，无需预建
		await fs.rm(reportPath, { force: true }).catch(() => undefined);
	}
	// info SARIF 持久化：带 sarif 写入；缺省清除旧导出（覆盖登记语义）
	const sarifPath = path.join(base, 'sarif', `${encodeURIComponent(id)}.json`);
	if (registration.sarif !== undefined) {
		await writeSecurityFileAtomic(sarifPath, `${JSON.stringify(registration.sarif, null, 2)}\n`);
	} else {
		await fs.rm(sarifPath, { force: true }).catch(() => undefined);
	}
	// info index 读改写事务经 O_EXCL 独占锁串行（并发登记不丢条目）
	await withSecurityScanFileLock(path.join(base, 'index.json'), async () => {
		const index = await readIndex(base);
		index.scans[id] = meta;
		await writeSecurityFileAtomic(path.join(base, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
	});
	return meta;
}

/**
 * 列出全部已登记扫描（新扫描在前；旧数据缺 status 默认 completed）。
 * @param root 扫描库根（测试注入）
 * @returns 元数据列表
 */
export async function listSecurityScans(root?: string): Promise<SecurityScanMeta[]> {
	const index = await readIndex(root ?? defaultSecurityScanRoot());
	return Object.values(index.scans).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

/**
 * 删除指定扫描及其明细/报告/SARIF 产物（有界保留裁剪使用；索引更新经独占锁串行）。
 * @param ids 待删除扫描 id
 * @param root 扫描库根（测试注入）
 */
export async function deleteSecurityScans(ids: readonly string[], root?: string): Promise<void> {
	const base = root ?? defaultSecurityScanRoot();
	const unique = [...new Set(ids)];
	if (unique.length === 0) {
		return;
	}
	await withSecurityScanFileLock(path.join(base, 'index.json'), async () => {
		const index = await readIndex(base);
		let changed = false;
		for (const id of unique) {
			if (index.scans[id]) {
				delete index.scans[id];
				changed = true;
			}
		}
		if (changed) {
			await writeSecurityFileAtomic(path.join(base, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
		}
	});
	for (const id of unique) {
		const encoded = encodeURIComponent(id);
		await fs.rm(path.join(base, 'findings', `${encoded}.json`), { force: true }).catch(() => undefined);
		await fs.rm(path.join(base, 'reports', `${encoded}.md`), { force: true }).catch(() => undefined);
		await fs.rm(path.join(base, 'sarif', `${encoded}.json`), { force: true }).catch(() => undefined);
	}
}

/**
 * 读取扫描元数据 + 发现明细 + 可选报告。
 * @param id 扫描 id
 * @param root 扫描库根（测试注入）
 * @returns 包；未登记返回 null
 */
export async function getSecurityScanBundle(id: string, root?: string): Promise<SecurityScanBundle | null> {
	const base = root ?? defaultSecurityScanRoot();
	const index = await readIndex(base);
	const meta = index.scans[id];
	if (!meta) return null;
	let findings: SecurityScanFinding[] = [];
	try {
		const raw = await fs.readFile(path.join(base, 'findings', `${encodeURIComponent(id)}.json`), 'utf8');
		const parsed = JSON.parse(raw) as SecurityScanFinding[];
		findings = Array.isArray(parsed) ? parsed : [];
	} catch {
		// info 发现文件缺失按空明细处理（元数据仍可展示）
	}
	let report: string | undefined;
	try {
		report = await fs.readFile(path.join(base, 'reports', `${encodeURIComponent(id)}.md`), 'utf8');
	} catch {
		// info 报告缺失可选缺省（security:// 回落实时合成）
	}
	let sarif: unknown;
	try {
		sarif = JSON.parse(await fs.readFile(path.join(base, 'sarif', `${encodeURIComponent(id)}.json`), 'utf8')) as unknown;
	} catch {
		// info SARIF 缺失可选缺省（security://sarif 返回无导出提示）
	}
	return {
		meta,
		findings,
		...(report !== undefined ? { report } : {}),
		...(sarif !== undefined ? { sarif } : {}),
	};
}
