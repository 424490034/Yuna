/**
 * security:// 协议 handler：只读安全扫描结果树。
 *
 * URL 路径树：security://（命名空间说明）→ scans（扫描列表）→ scans/<id>
 * （概要 + 子资源索引）→ manifest | findings | findings/<fid> | coverage |
 * provenance | report | sarif。
 * 数据源：持久扫描库（userData/security/<projectKey>/，按项目隔离，提交预检
 * 落盘处程序化登记）优先，磁盘旧 SARIF 产物（userData/security/ 兼容根）兼容枚举。
 * 安全口径：provenance 导出前强制剥除私有字段；所有输出统一净化控制字符并
 * 按行/字节上限截断（大 JSON 包装 truncated 信封 + notes 提示）。
 * 门禁：security 设置开启（agent.securityEnabled）才可 resolve/complete；
 * promptDoc 仅在 host.securityEnabled 为真时广告。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { app } from 'electron';

import { redactPrivateMetadata } from '../../core/provenanceCore';
import { resolvePromptText } from '../prompts/builtinPromptCatalog';
import { lookupSetting } from '../settings/settingsRegistryCore';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import {
	getSecurityScanBundle,
	listSecurityScans,
	resolveSecurityScanRoot,
	type SecurityScanCoverage,
	type SecurityScanFinding,
	type SecurityScanStatus,
} from './ideSecurityScanStoreCore';
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeHost,
	SchemeSpec,
	UrlCompletion,
} from './ideUrlRouterTypes';

/** security:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-security.md 一致） */
const FALLBACK_SECURITY_PROMPT_DOC = [
	'security://scans — 只读安全扫描结果：扫描列表（含 status 生命周期列：planned/running/completed/partial/cancelled/failed）；security://scans/<id> 单次扫描概要。',
	'security://scans/<id>/findings 发现列表，findings/<fid> 单条发现（ID/规则/严重级/位置/证据/修复建议；产物未记录证据或修复建议时标注「本扫描产物未记录…」）；manifest/coverage/provenance/report/sarif 为机器可读导出。',
	'report 优先返回扫描器产出的持久化报告，缺失时按发现清单实时合成；provenance 导出前强制剥除账号/组织/邮箱/token 等私有字段；超限资源截断并附 notes 提示。',
	'数据源为按项目隔离的持久扫描库（提交预检登记）与本地扫描产物；写操作请使用对应的安全工具。',
].join('\n');

/** 解析 security:// 文档面文案：内置提示词目录优先，缺条目回退内置文本 */
function resolveSecurityPromptDoc(): string {
	try {
		return resolvePromptText('url.security')?.text ?? FALLBACK_SECURITY_PROMPT_DOC;
	} catch {
		return FALLBACK_SECURITY_PROMPT_DOC;
	}
}

/** security:// 文档面（数据源=urlscheme/url-security.md） */
const SECURITY_PROMPT_DOC = resolveSecurityPromptDoc();

/** 单条安全发现（SARIF 结果与持久库共用的规范化视图） */
type SecurityFindingView = SecurityScanFinding;

/** 扫描新鲜度阈值（超过即提示 stale） */
const SCAN_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

/** 输出行数上限（超出截头保留） */
const RESOURCE_MAX_LINES = 3000;

/** 输出字节上限（超出截头保留） */
const RESOURCE_MAX_BYTES = 50 * 1024;

/** ESC 控制字符（转义序列起始；以 fromCharCode 构造避免源码字面控制字符） */
const ESC_CHAR = String.fromCharCode(27);

/** ANSI CSI/OSC 转义序列匹配 */
const ANSI_ESCAPE_RE = new RegExp(`${ESC_CHAR}\\[[0-9;?]*[ -/]*[@-~]|${ESC_CHAR}\\][^${ESC_CHAR}]*(?:${ESC_CHAR}|$)`, 'g');

/** 控制字符匹配（保留 \t \n，剥除 \r 与其余 C0/C1/DEL 控制字符） */
const CONTROL_CHAR_RE = new RegExp(
	`[${String.fromCharCode(0)}-${String.fromCharCode(8)}${String.fromCharCode(11)}-${String.fromCharCode(31)}${String.fromCharCode(127)}-${String.fromCharCode(159)}]`,
	'g',
);

/** 单次扫描视图（持久库条目或磁盘 SARIF 产物） */
interface ScanView {
	/** 扫描 id */
	id: string;
	/** 产出方 */
	producer: string;
	/** 创建时间（ISO） */
	createdAt: string;
	/** 发现列表 */
	findings: SecurityFindingView[];
	/** 原始 SARIF 文档（磁盘产物；持久库条目可缺） */
	sarif?: unknown;
	/** 扫描目标仓库根 */
	repositoryRoot?: string;
	/** 扫描状态（持久库条目读出默认 completed；磁盘产物视为 completed） */
	status: SecurityScanStatus;
	/** 覆盖率（持久库条目） */
	coverage?: SecurityScanCoverage;
	/** 溯源信息（持久库条目；导出前脱敏） */
	provenance?: Record<string, unknown>;
	/** 扫描器产出的持久化报告（缺失时回落实时合成） */
	report?: string;
}

/** 截断结果（头保留 + 原始总量） */
interface ResourceTruncation {
	/** 截断后内容 */
	content: string;
	/** 是否发生截断 */
	truncated: boolean;
	/** 原始字节数 */
	originalBytes: number;
	/** 原始行数 */
	originalLines: number;
}

/**
 * 净化文本：剥离 ANSI 转义与控制字符（\t \n 保留）。
 * @param text 原始文本
 * @returns 净化后文本
 */
function sanitizeText(text: string): string {
	return text.replace(ANSI_ESCAPE_RE, '').replace(CONTROL_CHAR_RE, '');
}

/**
 * 截头截断：行数与字节双上限，保留完整行。
 * @param content 文本
 * @returns 截断结果
 */
function truncateHead(content: string): ResourceTruncation {
	const originalBytes = Buffer.byteLength(content, 'utf-8');
	const originalLines = content.split('\n').length;
	if (originalLines <= RESOURCE_MAX_LINES && originalBytes <= RESOURCE_MAX_BYTES) {
		return { content, truncated: false, originalBytes, originalLines };
	}
	const kept: string[] = [];
	let usedBytes = 0;
	for (const line of content.split('\n')) {
		const lineBytes = Buffer.byteLength(line, 'utf-8') + (kept.length > 0 ? 1 : 0);
		if (kept.length >= RESOURCE_MAX_LINES || usedBytes + lineBytes > RESOURCE_MAX_BYTES) break;
		kept.push(line);
		usedBytes += lineBytes;
	}
	return { content: kept.join('\n'), truncated: true, originalBytes, originalLines };
}

/** SARIF level → 严重级（error 高位保守映射） */
function severityFromLevel(level: string, score?: number): SecurityScanFinding['severity'] {
	if (typeof score === 'number' && Number.isFinite(score)) {
		if (score >= 9) return 'critical';
		if (score >= 7) return 'high';
		if (score >= 4) return 'medium';
		return 'low';
	}
	if (level === 'error') return 'high';
	if (level === 'warning') return 'medium';
	if (level === 'note') return 'low';
	return 'info';
}

/** 证据段最大行数（超出截断，保证单条发现可读） */
const EVIDENCE_MAX_LINES = 8;

/** SARIF codeFlow 步骤（证据提取所需最小形状） */
interface SarifCodeFlowStep {
	/** 步骤说明 */
	location?: { message?: { text?: unknown } };
}

/** SARIF codeFlow（步骤序列） */
interface SarifCodeFlow {
	/** 步骤列表 */
	threadFlowLocations?: SarifCodeFlowStep[];
}

/** SARIF 结果（证据/修复建议提取所需最小形状） */
interface SarifResultForExtraction {
	/** 规则 id */
	ruleId?: unknown;
	/** 属性包（evidence/remediation 等自定义字段） */
	properties?: unknown;
	/** 代码流（数据流/控制流步骤） */
	codeFlows?: SarifCodeFlow[];
}

/** SARIF 规则描述符（help/fullDescription 提取所需最小形状） */
interface SarifRuleDescriptor {
	/** 规则 id */
	id?: unknown;
	/** 修复指引（help.text / help.markdown） */
	help?: { text?: unknown; markdown?: unknown };
	/** 规则完整描述 */
	fullDescription?: { text?: unknown };
}

/**
 * 从 SARIF 结果提取扩展证据：优先 properties.evidence（串/数组），
 * 其次 codeFlows 各步骤说明；去重限量。
 * @param result SARIF 结果
 * @returns 证据行（无证据返回空数组）
 */
function extractEvidence(result: SarifResultForExtraction): string[] {
	const collected: string[] = [];
	const push = (value: unknown): void => {
		if (typeof value === 'string' && value.trim().length > 0) {
			const text = value.trim();
			if (!collected.includes(text)) collected.push(text);
		}
	};
	const properties = (result.properties ?? {}) as Record<string, unknown>;
	const fromProperties = properties.evidence;
	if (Array.isArray(fromProperties)) {
		fromProperties.forEach(push);
	} else {
		push(fromProperties);
	}
	for (const flow of result.codeFlows ?? []) {
		for (const step of flow.threadFlowLocations ?? []) {
			push(step.location?.message?.text);
		}
	}
	return collected.slice(0, EVIDENCE_MAX_LINES);
}

/**
 * 从 SARIF 结果与规则描述符提取修复建议：
 * 优先结果 properties 的 remediation/fix/recommendation，其次规则 help、fullDescription。
 * @param result SARIF 结果
 * @param rules 规则 id → 描述符
 * @returns 修复建议文本；产物未记录 undefined
 */
function extractRemediation(
	result: SarifResultForExtraction,
	rules: ReadonlyMap<string, SarifRuleDescriptor>,
): string | undefined {
	const properties = (result.properties ?? {}) as Record<string, unknown>;
	for (const key of ['remediation', 'fix', 'recommendation']) {
		const value = properties[key];
		if (typeof value === 'string' && value.trim().length > 0) return value.trim();
	}
	const ruleId = typeof result.ruleId === 'string' ? result.ruleId : undefined;
	const rule = ruleId !== undefined ? rules.get(ruleId) : undefined;
	if (!rule) return undefined;
	const helpText = rule.help?.text;
	if (typeof helpText === 'string' && helpText.trim().length > 0) return helpText.trim();
	const helpMarkdown = rule.help?.markdown;
	if (typeof helpMarkdown === 'string' && helpMarkdown.trim().length > 0) return helpMarkdown.trim();
	const full = rule.fullDescription?.text;
	if (typeof full === 'string' && full.trim().length > 0) return full.trim();
	return undefined;
}

/** SARIF 文档 → 扫描视图（非 SARIF 结构返回 null） */
function parseSarifScan(id: string, createdAt: string, doc: unknown): ScanView | null {
	const root = doc as { runs?: unknown } | null;
	if (!Array.isArray(root?.runs) || root.runs.length === 0) return null;
	const run = root.runs[0] as {
		tool?: { driver?: { name?: unknown; version?: unknown; rules?: unknown } };
		results?: unknown;
		originalUriBaseIds?: Record<string, { uri?: unknown }>;
	};
	if (!Array.isArray(run?.results)) return null;
	const driver = run.tool?.driver;
	const producer = typeof driver?.name === 'string' ? driver.name : 'unknown';
	const baseUri = run.originalUriBaseIds?.['%SRCROOT%']?.uri;
	const repositoryRoot = typeof baseUri === 'string' ? baseUri.replace(/^file:\/*/, '').replace(/\/$/, '') : undefined;
	// info 规则描述符索引（修复建议提取数据源：help/fullDescription 按 ruleId 取）
	const rules = new Map<string, SarifRuleDescriptor>();
	if (Array.isArray(driver?.rules)) {
		for (const raw of driver.rules) {
			const descriptor = raw as SarifRuleDescriptor;
			if (typeof descriptor?.id === 'string') rules.set(descriptor.id, descriptor);
		}
	}
	const findings: SecurityFindingView[] = run.results.map((item, index) => {
		const result = item as SarifResultForExtraction & {
			level?: unknown;
			message?: { text?: unknown };
			fingerprints?: Record<string, unknown>;
			locations?: Array<{ physicalLocation?: { artifactLocation?: { uri?: unknown }; region?: { startLine?: unknown; endLine?: unknown } } }>;
		};
		const properties = (result.properties ?? {}) as Record<string, unknown>;
		const locations = (result.locations ?? []).map((location) => {
			const physical = location.physicalLocation;
			const startLine = physical?.region?.startLine;
			const endLine = physical?.region?.endLine;
			return {
				path: typeof physical?.artifactLocation?.uri === 'string' ? physical.artifactLocation.uri : '(unknown)',
				...(typeof startLine === 'number' ? { startLine } : {}),
				...(typeof endLine === 'number' ? { endLine } : {}),
			};
		});
		if (locations.length === 0) locations.push({ path: '(unknown)' });
		// info 扩展证据与修复建议：真实可携带时携带，提取不到则缺省（渲染层标注产物未记录）
		const evidence = extractEvidence(result);
		const remediation = extractRemediation(result, rules);
		return {
			id: typeof properties.findingId === 'string' ? properties.findingId : `${id}:${index}`,
			ruleId: typeof result.ruleId === 'string' ? result.ruleId : 'unknown',
			title: typeof result.message?.text === 'string' ? result.message.text.slice(0, 120) : 'Untitled finding',
			summary: typeof result.message?.text === 'string' ? result.message.text : '',
			severity: severityFromLevel(
				typeof result.level === 'string' ? result.level : '',
				typeof properties['security-severity'] === 'number' ? (properties['security-severity'] as number) : undefined,
			),
			...(typeof properties.confidence === 'string' ? { confidence: properties.confidence } : {}),
			...(typeof properties.disposition === 'string' ? { disposition: properties.disposition } : {}),
			fingerprint:
				typeof (result.fingerprints as Record<string, unknown> | undefined)?.['security/v1'] === 'string'
					? String((result.fingerprints as Record<string, unknown>)['security/v1'])
					: '',
			locations,
			...(evidence.length > 0 ? { evidence } : {}),
			...(remediation !== undefined ? { remediation } : {}),
		};
	});
	// info 磁盘 SARIF 产物视为已完成扫描
	return { id, producer, createdAt, findings, sarif: doc, status: 'completed', ...(repositoryRoot ? { repositoryRoot } : {}) };
}

/** 严重级排序权重（高在前） */
const SEVERITY_RANK: Readonly<Record<SecurityFindingView['severity'], number>> = {
	critical: 0,
	high: 1,
	medium: 2,
	low: 3,
	info: 4,
};

/**
 * 扫描新鲜度注记：超过阈值提示 stale。
 * @param createdAt 扫描创建时间（ISO）
 * @param now 当前时刻（测试注入）
 * @returns 注记；新鲜扫描返回 undefined
 */
export function formatScanFreshnessNote(createdAt: string, now: number = Date.now()): string | undefined {
	const created = Date.parse(createdAt);
	if (!Number.isFinite(created)) return undefined;
	const ageMs = now - created;
	if (ageMs <= SCAN_STALE_AFTER_MS) return undefined;
	const human = ageMs < 48 * 60 * 60 * 1000 ? `${Math.round(ageMs / 3_600_000)}h ago` : `${Math.round(ageMs / 86_400_000)}d ago`;
	return `Scan recorded ${human}; results may be stale.`;
}

/** 渲染发现详情（ID/规则/严重级/状态/置信度/摘要/位置/证据/修复建议各段） */
function formatFinding(finding: SecurityFindingView): string {
	const locationLines = finding.locations.map((location) => {
		const end = location.endLine !== undefined && location.endLine !== location.startLine ? `-${location.endLine}` : '';
		return `- \`${location.path}:${location.startLine ?? '?'}${end}\``;
	});
	return [
		`# ${finding.title}`,
		'',
		`- ID: \`${finding.id}\``,
		`- Rule: \`${finding.ruleId}\``,
		`- Severity: **${finding.severity}**`,
		finding.status ? `- Status: **${finding.status}**` : '',
		finding.confidence ? `- Confidence: **${finding.confidence}**` : '',
		finding.disposition ? `- Disposition: **${finding.disposition}**` : '',
		finding.fingerprint ? `- Fingerprint: \`${finding.fingerprint}\`` : '',
		'',
		'## Summary',
		'',
		finding.summary || 'No summary recorded.',
		'',
		'## Locations',
		'',
		...(locationLines.length > 0 ? locationLines : ['No source locations recorded.']),
		'',
		'## Evidence',
		'',
		...(finding.evidence && finding.evidence.length > 0
			? finding.evidence.map((line) => `- ${line}`)
			: ['本扫描产物未记录扩展证据：产出方未写入该发现的 codeFlows/properties 证据段，不代表该发现没有证据。']),
		'',
		'## Remediation',
		'',
		finding.remediation
			? finding.remediation
			: '本扫描产物未记录修复建议：产出方未写入该规则的 help/properties 修复段。',
		'',
	]
		.filter((line, index, rows) => line !== '' || (index > 0 && rows[index - 1] !== ''))
		.join('\n')
		.concat('\n');
}

/** 合成 report（无持久化报告时按发现清单实时汇总） */
function synthesizeReport(scan: ScanView): string {
	const rows = [...scan.findings]
		.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
		.map((finding) => `- **${finding.severity}** \`${finding.ruleId}\` — ${finding.title}`);
	return `# Security report: ${scan.id}\n\n- Producer: ${scan.producer}\n- Findings: ${scan.findings.length}\n\n${rows.length > 0 ? rows.join('\n') : 'No findings.'}\n`;
}

/** security:// 协议 handler */
export class IdeSecurityUrlHandler implements ProtocolHandler {
	readonly scheme = 'security';
	readonly spec: SchemeSpec = { backing: 'virtual', selectors: 'lines', immutable: true };

	/** 扫描根枚举解析器（测试可注入；默认 [项目隔离根, 全局兼容根]） */
	readonly #resolveScanDirs: (cwd?: string) => string[];

	/** 启用开关解析器（测试可注入；默认读 agent.securityEnabled 设置） */
	readonly #enabled: () => boolean;

	/**
	 * @param options 依赖注入选项（测试用）
	 */
	constructor(options?: { resolveScanDirs?: (cwd?: string) => string[]; enabled?: () => boolean }) {
		this.#resolveScanDirs = options?.resolveScanDirs ?? defaultScanDirs;
		this.#enabled = options?.enabled ?? readSecurityEnabledSetting;
	}

	/** 文档面：仅 security 设置开启的会话广告 */
	promptDoc(host: SchemeHost): string | undefined {
		return host.securityEnabled ? SECURITY_PROMPT_DOC : undefined;
	}

	/**
	 * 解析扫描结果树。
	 * @param url 已解析 URL
	 * @param context 调用上下文（cwd 派生项目隔离扫描根）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		if (!this.#enabled()) {
			throw new Error(
				'security:// is disabled. Enable it by setting `agent.securityEnabled = true` (Settings → Tools).',
			);
		}
		const segments = splitSegments(url);
		if (segments.length === 0) {
			return this.#resource(url, [
				'# Security',
				'',
				'Read-only software-security scan resources (local scan artifacts).',
				'',
				'- `security://scans` — list scans',
				'',
			].join('\n'), 'text/markdown', true);
		}
		if (segments[0] !== 'scans') {
			throw new Error(`Unknown security resource: security://${segments.join('/')}`);
		}
		const scans = await this.#loadScans(context?.cwd);
		if (segments.length === 1) {
			// info 列表渲染含 status 生命周期列（新扫描在前）
			const rows = scans.map(
				(scan) =>
					`- \`${scan.id}\` — ${scan.status}; ${scan.findings.length} finding(s); ${scan.producer}; ${scan.createdAt}`,
			);
			return this.#resource(
				url,
				`# Security scans\n\n${rows.length > 0 ? rows.join('\n') : 'No scans are stored for this project.'}\n`,
				'text/markdown',
				true,
			);
		}
		const scan = scans.find((item) => item.id === segments[1]);
		if (!scan) throw new Error(`Unknown security scan: ${segments[1]}`);
		if (segments.length === 2) {
			const children = ['manifest', 'findings', 'coverage', 'provenance', 'report', 'sarif'].map((child) => `\`${child}\``).join(', ');
			const freshness = formatScanFreshnessNote(scan.createdAt);
			return this.#resource(
				url,
				[
					`# Security scan ${scan.id}`,
					'',
					`- Status: **${scan.status}**`,
					`- Producer: **${scan.producer}**`,
					`- Findings: **${scan.findings.length}**`,
					scan.coverage ? `- Coverage: **${scan.coverage.completeness}**` : '',
					`- Created: ${scan.createdAt}`,
					scan.repositoryRoot ? `- Target: \`${scan.repositoryRoot}\`` : '',
					'',
					`Resources: ${children}.`,
					'',
				]
					.filter((line) => line !== '')
					.join('\n')
					.concat('\n'),
				'text/markdown',
				true,
				freshness ? [freshness] : undefined,
			);
		}
		const child = segments[2];
		if (child === 'manifest' && segments.length === 3) {
			const manifest = {
				id: scan.id,
				producer: scan.producer,
				createdAt: scan.createdAt,
				findingCount: scan.findings.length,
				status: scan.status,
				...(scan.coverage ? { coverage: scan.coverage } : {}),
				...(scan.repositoryRoot ? { repositoryRoot: scan.repositoryRoot } : {}),
			};
			return this.#resource(url, `${JSON.stringify(manifest, null, 2)}\n`, 'application/json');
		}
		if (child === 'findings') {
			if (segments.length === 3) {
				const rows = [...scan.findings]
					.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
					.map(
						(finding) =>
							`- \`${encodeURIComponent(finding.id)}\` **${finding.severity}** — ${finding.title} (\`${finding.ruleId}\`)`,
					);
				return this.#resource(
					url,
					`# Findings for ${scan.id}\n\n${rows.length > 0 ? rows.join('\n') : 'No findings.'}\n`,
					'text/markdown',
					true,
				);
			}
			if (segments.length !== 4) {
				throw new Error(`Unknown security resource: security://${segments.join('/')}`);
			}
			const finding = scan.findings.find((item) => item.id === segments[3]);
			if (!finding) throw new Error(`Unknown security finding: ${segments[3]}`);
			return this.#resource(url, formatFinding(finding), 'text/markdown');
		}
		if (child === 'report' && segments.length === 3) {
			// info 优先持久化报告（扫描器产出），缺失回落实时合成
			const content = scan.report ?? synthesizeReport(scan);
			const freshness = formatScanFreshnessNote(scan.createdAt);
			return this.#resource(url, content, 'text/markdown', false, freshness ? [freshness] : undefined);
		}
		if (child === 'coverage' && segments.length === 3) {
			if (!scan.coverage) {
				throw new Error(`Security scan ${scan.id} has no coverage data`);
			}
			return this.#resource(url, `${JSON.stringify(scan.coverage, null, 2)}\n`, 'application/json');
		}
		if (child === 'provenance' && segments.length === 3) {
			if (!scan.provenance) {
				throw new Error(`Security scan ${scan.id} has no provenance data`);
			}
			// info 读路径强制脱敏：账号/组织/邮箱/token 等私有字段导出前剥除
			return this.#resource(url, `${JSON.stringify(redactPrivateMetadata(scan.provenance), null, 2)}\n`, 'application/json');
		}
		if (child === 'sarif' && segments.length === 3) {
			if (scan.sarif === undefined) {
				throw new Error(`Security scan ${scan.id} has no SARIF export`);
			}
			return this.#resource(url, `${JSON.stringify(scan.sarif, null, 2)}\n`, 'application/json');
		}
		throw new Error(`Unknown security resource: security://${segments.join('/')}`);
	}

	/**
	 * 补全候选：scans + 各扫描子资源。
	 * @param query 已键入的部分
	 * @param context 调用上下文（cwd 派生项目隔离扫描根）
	 * @returns 候选列表；设置关闭时空调候
	 */
	async complete(query = '', context?: ResolveContext): Promise<UrlCompletion[]> {
		if (!this.#enabled()) return [];
		const scans = await this.#loadScans(context?.cwd);
		const candidates: UrlCompletion[] = [{ value: 'scans', label: 'Scans', description: 'Stored security scans' }];
		for (const scan of scans.slice(0, 50)) {
			const prefix = `scans/${scan.id}`;
			candidates.push({
				value: prefix,
				label: scan.id,
				description: `${scan.status}; ${scan.findings.length} findings`,
			});
			for (const child of ['manifest', 'findings', 'coverage', 'provenance', 'report', 'sarif']) {
				candidates.push({ value: `${prefix}/${child}`, label: `${scan.id}/${child}` });
			}
		}
		const normalized = query.trim().toLowerCase();
		if (!normalized) return candidates;
		return candidates.filter((candidate) =>
			[candidate.value, candidate.label ?? '', candidate.description ?? ''].some((value) =>
				value.toLowerCase().includes(normalized),
			),
		);
	}

	/**
	 * 构建资源（统一净化 + 截断；大 JSON 截断时包装 truncated 信封；可带注记）。
	 * @param url 已解析 URL
	 * @param content 原始内容
	 * @param contentType MIME 类型
	 * @param isDirectory 是否目录列表
	 * @param notes 附加注记
	 * @returns 资源
	 */
	#resource(
		url: InternalUrl,
		content: string,
		contentType: InternalResource['contentType'],
		isDirectory?: boolean,
		notes?: string[],
	): InternalResource {
		// info 所有 security:// 输出统一净化控制字符并按行/字节上限截头
		const truncation = truncateHead(sanitizeText(content));
		const bounded = truncation.truncated
			? contentType === 'application/json'
				? // info 大 JSON 截断后非合法 JSON：包装 truncated 信封保留头部预览
					`${JSON.stringify(
						{
							truncated: true,
							originalBytes: truncation.originalBytes,
							originalLines: truncation.originalLines,
							preview: truncation.content,
						},
						null,
						2,
					)}\n`
				: truncation.content
			: truncation.content;
		const truncationNotes = truncation.truncated
			? [`Security resource truncated to ${RESOURCE_MAX_LINES} lines / ${RESOURCE_MAX_BYTES} bytes.`]
			: [];
		const mergedNotes = [...(notes ?? []), ...truncationNotes];
		return {
			url: url.href,
			content: bounded,
			contentType,
			size: Buffer.byteLength(bounded, 'utf-8'),
			...(isDirectory ? { isDirectory: true } : {}),
			...(mergedNotes.length > 0 ? { notes: mergedNotes } : {}),
		};
	}

	/**
	 * 枚举扫描（多根统一：store 条目优先，磁盘旧 SARIF 产物兼容补充，id 去重）。
	 * @param cwd 会话工作区根（默认扫描根派生数据源）
	 * @returns 扫描视图列表
	 */
	async #loadScans(cwd?: string): Promise<ScanView[]> {
		const roots = this.#resolveScanDirs(cwd);
		const scans: ScanView[] = [];
		const known = new Set<string>();
		for (const root of roots) {
			// info 持久库条目（提交预检登记；含 coverage/provenance/report/status）
			try {
				for (const meta of await listSecurityScans(root)) {
					if (known.has(meta.id)) continue;
					const bundle = await getSecurityScanBundle(meta.id, root);
					known.add(meta.id);
					scans.push({
						id: meta.id,
						producer: meta.producer,
						createdAt: meta.createdAt,
						findings: bundle?.findings ?? [],
						status: meta.status ?? 'completed',
						...(meta.repositoryRoot ? { repositoryRoot: meta.repositoryRoot } : {}),
						...(meta.coverage ? { coverage: meta.coverage } : {}),
						...(meta.provenance ? { provenance: meta.provenance } : {}),
						...(bundle?.report !== undefined ? { report: bundle.report } : {}),
						...(bundle?.sarif !== undefined ? { sarif: bundle.sarif } : {}),
					});
				}
			} catch {
				// info 持久库不可读跳过该根（继续兼容根枚举）
			}
			// info 磁盘旧 SARIF 产物（未登记 id 才补充，避免重复）
			let entries: string[];
			try {
				entries = await fs.readdir(root);
			} catch {
				continue;
			}
			for (const entry of entries.filter((name) => name.toLowerCase().endsWith('.sarif')).sort().reverse()) {
				const id = entry.replace(/\.sarif$/i, '');
				if (known.has(id)) continue;
				try {
					const raw = await fs.readFile(path.join(root, entry), 'utf8');
					const stat = await fs.stat(path.join(root, entry));
					const createdAt = parseTimestampFromId(id) ?? stat.mtime.toISOString();
					const scan = parseSarifScan(id, createdAt, JSON.parse(raw));
					if (scan) {
						known.add(id);
						scans.push(scan);
					}
				} catch {
					// info 坏产物不阻断列表（跳过继续）
				}
			}
		}
		return scans;
	}
}

/** 默认扫描根枚举：项目隔离根（cwd 派生）+ 全局兼容根（旧 SARIF 产物） */
function defaultScanDirs(cwd?: string): string[] {
	const globalRoot = defaultSecurityScanRoot();
	if (!cwd) return [globalRoot];
	const projectRoot = resolveSecurityScanRoot(cwd);
	return projectRoot === globalRoot ? [globalRoot] : [projectRoot, globalRoot];
}

/** 默认全局扫描库基根：userData/security（项目子目录父级 + 旧 SARIF 产物兼容根） */
function defaultSecurityScanRoot(): string {
	return path.join(app.getPath('userData'), 'security');
}

/** 读取 security 设置（未注册/非布尔回退默认 false） */
function readSecurityEnabledSetting(): boolean {
	const raw = getIdeYunaSettingsStore().get('agent.securityEnabled');
	if (typeof raw === 'boolean') return raw;
	const fallback = lookupSetting('agent.securityEnabled')?.default;
	return fallback === true;
}

/** 从 preflight-<ts> 形态 id 解析时间戳；无法解析返回 undefined */
function parseTimestampFromId(id: string): string | undefined {
	const match = /^preflight-(\d+)$/.exec(id);
	if (!match) return undefined;
	const value = Number(match[1]);
	return Number.isFinite(value) ? new Date(value).toISOString() : undefined;
}

/** 拆分 URL 为解码后的路径段（host + pathname） */
function splitSegments(url: InternalUrl): string[] {
	const host = url.rawHost || url.hostname;
	const pathname = (url.rawPathname ?? url.pathname).replace(/^\/+/, '');
	return [host, ...pathname.split('/')]
		.filter(Boolean)
		.map((segment) => decodeURIComponent(segment));
}
