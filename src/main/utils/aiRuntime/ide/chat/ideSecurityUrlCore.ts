/**
 * security:// 协议 handler：只读安全扫描结果树。
 *
 * URL 路径树：security://（命名空间说明）→ scans（扫描列表）→ scans/<id>
 * （概要 + 子资源索引）→ manifest | findings | findings/<fid> | coverage |
 * provenance | report | sarif。
 * 数据源：持久扫描库（userData/security/index.json + findings/，由提交预检
 * 落盘处程序化登记）优先，磁盘旧 SARIF 产物（preflight-*.sarif）兼容枚举。
 * 门禁：security 设置开启（agent.securityEnabled）才可 resolve/complete；
 * promptDoc 仅在 host.securityEnabled 为真时广告。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { app } from 'electron';

import { resolvePromptText } from '../prompts/builtinPromptCatalog';
import { lookupSetting } from '../settings/settingsRegistryCore';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import {
	getSecurityScanBundle,
	listSecurityScans,
	type SecurityScanCoverage,
	type SecurityScanFinding,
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
	'security://scans — 只读安全扫描结果：扫描列表；security://scans/<id> 单次扫描概要。',
	'security://scans/<id>/findings 发现列表，findings/<fid> 单条发现（ID/规则/严重级/位置/证据/修复建议；产物未记录证据或修复建议时标注「本扫描产物未记录…」）；manifest/coverage/provenance/sarif 为机器可读导出。',
	'数据源为持久扫描库（提交预检登记）与本地扫描产物；写操作请使用对应的安全工具。',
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
	/** 扫描状态（持久库条目可缺；磁盘产物视为 completed） */
	status?: string;
	/** 覆盖率（持久库条目） */
	coverage?: SecurityScanCoverage;
	/** 溯源信息（持久库条目） */
	provenance?: Record<string, unknown>;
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
		// info 扩展证据与修复建议：真实可提取时携带，提取不到则缺省（渲染层标注产物未记录）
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
	return { id, producer, createdAt, findings, sarif: doc, ...(repositoryRoot ? { repositoryRoot } : {}) };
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

/** 渲染发现详情（ID/规则/严重级/置信度/摘要/位置/证据/修复建议各段） */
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

/** security:// 协议 handler */
export class IdeSecurityUrlHandler implements ProtocolHandler {
	readonly scheme = 'security';
	readonly spec: SchemeSpec = { backing: 'virtual', selectors: 'lines', immutable: true };

	/** 扫描目录解析器（测试可注入；默认 userData/security） */
	readonly #resolveScanDir: () => string;

	/** 启用开关解析器（测试可注入；默认读 agent.securityEnabled 设置） */
	readonly #enabled: () => boolean;

	/**
	 * @param options 依赖注入选项（测试用）
	 */
	constructor(options?: { resolveScanDir?: () => string; enabled?: () => boolean }) {
		this.#resolveScanDir = options?.resolveScanDir ?? defaultScanDir;
		this.#enabled = options?.enabled ?? readSecurityEnabledSetting;
	}

	/** 文档面：仅 security 设置开启的会话广告 */
	promptDoc(host: SchemeHost): string | undefined {
		return host.securityEnabled ? SECURITY_PROMPT_DOC : undefined;
	}

	/**
	 * 解析扫描结果树。
	 * @param url 已解析 URL
	 * @param _context 未用上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, _context?: ResolveContext): Promise<InternalResource> {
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
		const scans = await this.#loadScans();
		if (segments.length === 1) {
			const rows = scans.map(
				(scan) =>
					`- \`${scan.id}\` — ${scan.findings.length} finding(s); ${scan.producer}; ${scan.createdAt}`,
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
					scan.status ? `- Status: **${scan.status}**` : '',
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
				...(scan.status ? { status: scan.status } : {}),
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
			const rows = [...scan.findings]
				.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
				.map((finding) => `- **${finding.severity}** \`${finding.ruleId}\` — ${finding.title}`);
			const freshness = formatScanFreshnessNote(scan.createdAt);
			return this.#resource(
				url,
				`# Security report: ${scan.id}\n\n- Producer: ${scan.producer}\n- Findings: ${scan.findings.length}\n\n${rows.length > 0 ? rows.join('\n') : 'No findings.'}\n`,
				'text/markdown',
				false,
				freshness ? [freshness] : undefined,
			);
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
			return this.#resource(url, `${JSON.stringify(scan.provenance, null, 2)}\n`, 'application/json');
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
	 * @returns 候选列表；设置关闭时空调候
	 */
	async complete(query = ''): Promise<UrlCompletion[]> {
		if (!this.#enabled()) return [];
		const scans = await this.#loadScans();
		const candidates: UrlCompletion[] = [{ value: 'scans', label: 'Scans', description: 'Stored security scans' }];
		for (const scan of scans.slice(0, 50)) {
			const prefix = `scans/${scan.id}`;
			candidates.push({
				value: prefix,
				label: scan.id,
				description: `${scan.findings.length} findings`,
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

	/** 构建资源（补 size；可带注记） */
	#resource(
		url: InternalUrl,
		content: string,
		contentType: InternalResource['contentType'],
		isDirectory?: boolean,
		notes?: string[],
	): InternalResource {
		return {
			url: url.href,
			content,
			contentType,
			size: Buffer.byteLength(content, 'utf-8'),
			...(isDirectory ? { isDirectory: true } : {}),
			...(notes && notes.length > 0 ? { notes } : {}),
		};
	}

	/** 枚举扫描：持久库条目优先（store 数据源），磁盘旧 SARIF 产物兼容补充 */
	async #loadScans(): Promise<ScanView[]> {
		const root = this.#resolveScanDir();
		const scans: ScanView[] = [];
		const known = new Set<string>();
		// info 持久库条目（提交预检登记；含 coverage/provenance）
		try {
			for (const meta of await listSecurityScans(root)) {
				const bundle = await getSecurityScanBundle(meta.id, root);
				known.add(meta.id);
				scans.push({
					id: meta.id,
					producer: meta.producer,
					createdAt: meta.createdAt,
					findings: bundle?.findings ?? [],
					status: 'completed',
					...(meta.repositoryRoot ? { repositoryRoot: meta.repositoryRoot } : {}),
					...(meta.coverage ? { coverage: meta.coverage } : {}),
					...(meta.provenance ? { provenance: meta.provenance } : {}),
				});
			}
		} catch {
			// info 持久库不可读回退磁盘枚举
		}
		// info 磁盘旧 SARIF 产物（未登记 id 才补充，避免重复）
		let entries: string[];
		try {
			entries = await fs.readdir(root);
		} catch {
			return scans;
		}
		for (const entry of entries.filter((name) => name.toLowerCase().endsWith('.sarif')).sort().reverse()) {
			const id = entry.replace(/\.sarif$/i, '');
			if (known.has(id)) continue;
			try {
				const raw = await fs.readFile(path.join(root, entry), 'utf8');
				const stat = await fs.stat(path.join(root, entry));
				const createdAt = parseTimestampFromId(id) ?? stat.mtime.toISOString();
				const scan = parseSarifScan(id, createdAt, JSON.parse(raw));
				if (scan) scans.push({ ...scan, status: 'completed' });
			} catch {
				// info 坏产物不阻断列表（跳过继续）
			}
		}
		return scans;
	}
}

/** 默认扫描目录：userData/security（提交预检 SARIF 落盘根） */
function defaultScanDir(): string {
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
