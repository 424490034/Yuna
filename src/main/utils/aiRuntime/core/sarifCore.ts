/**
 * 安全扫描结果导出为 SARIF 2.1.0
 *
 * 口径：
 * - 严重级映射：critical/high → error，medium → warning，low → note，其余 none；
 * - 规则按 ruleId 去重，规则描述取首个发现的标题与摘要；
 * - 位置信息带 `%SRCROOT%` 基址与绝对仓库根，便于平台还原文件；
 * - 指纹与置信度 / 验证状态 / 处置状态进结果属性，支持去重与分诊。
 */
import { pathToFileURL } from 'node:url';

/** 严重级 */
export type SeverityLevel = 'critical' | 'high' | 'medium' | 'low' | 'info';

/** 发现位置 */
export interface FindingLocation {
  /** 文件路径（仓库相对） */
  path: string;
  /** 起始行 */
  startLine?: number;
  /** 结束行 */
  endLine?: number;
  /** 起始列 */
  startColumn?: number;
  /** 结束列 */
  endColumn?: number;
}

/** 安全发现 */
export interface SecurityFinding {
  /** 发现 id */
  id: string;
  /** 规则 id */
  ruleId: string;
  /** 标题 */
  title: string;
  /** 摘要 */
  summary: string;
  /** 严重级 */
  severity: { level: SeverityLevel; score?: number };
  /** 位置 */
  locations: readonly FindingLocation[];
  /** 指纹（用于去重） */
  fingerprint: string;
  /** 分类（可选） */
  category?: string;
  /** 置信度（可选） */
  confidence?: string;
  /** 验证状态（可选） */
  validation?: string;
  /** 处置状态（可选） */
  disposition?: string;
  /** 标签（可选） */
  tags?: readonly string[];
}

/** 扫描包 */
export interface SecurityScanBundle {
  /** 扫描元信息 */
  scan: {
    /** 产出方 */
    producer: { name: string; version: string };
    /** 仓库根 */
    target: { repositoryRoot: string };
  };
  /** 发现列表 */
  findings: readonly SecurityFinding[];
}

/**
 * 严重级 → SARIF level
 *
 * @param level 严重级
 * @returns SARIF level
 */
export function toSarifLevel(level: SeverityLevel): 'error' | 'warning' | 'note' | 'none' {
  if (level === 'critical' || level === 'high') {
    return 'error';
  }
  if (level === 'medium') {
    return 'warning';
  }
  if (level === 'low') {
    return 'note';
  }
  return 'none';
}

/**
 * 导出扫描包为 SARIF 文档
 *
 * @param bundle 扫描包
 * @returns SARIF 2.1.0 文档
 */
export function exportFindingsToSarif(bundle: SecurityScanBundle): Record<string, unknown> {
  const rules = new Map<string, SecurityFinding>();
  for (const finding of bundle.findings) {
    if (!rules.has(finding.ruleId)) {
      rules.set(finding.ruleId, finding);
    }
  }
  const repositoryRoot = bundle.scan.target.repositoryRoot;
  // info 基址统一为文件 URL，去掉尾部斜杠后补一个，保证相对路径可还原
  const baseUri = pathToFileURL(repositoryRoot).href.replace(/\/?$/, '/');

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: bundle.scan.producer.name,
            version: bundle.scan.producer.version,
            rules: [...rules.values()].map((finding) => ({
              id: finding.ruleId,
              name: finding.ruleId,
              shortDescription: { text: finding.title },
              fullDescription: { text: finding.summary },
              properties: {
                tags: [...(finding.tags ?? [])],
                'security-severity': finding.severity.score,
              },
            })),
          },
        },
        results: bundle.findings.map((finding) => ({
          ruleId: finding.ruleId,
          level: toSarifLevel(finding.severity.level),
          message: { text: finding.summary },
          locations: finding.locations.map((location) => ({
            physicalLocation: {
              artifactLocation: { uri: location.path, uriBaseId: '%SRCROOT%' },
              ...(location.startLine === undefined
                ? {}
                : {
                    region: {
                      startLine: location.startLine,
                      ...(location.endLine === undefined ? {} : { endLine: location.endLine }),
                      ...(location.startColumn === undefined ? {} : { startColumn: location.startColumn }),
                      ...(location.endColumn === undefined ? {} : { endColumn: location.endColumn }),
                    },
                  }),
            },
          })),
          fingerprints: { 'security/v1': finding.fingerprint },
          properties: {
            findingId: finding.id,
            ...(finding.confidence ? { confidence: finding.confidence } : {}),
            ...(finding.validation ? { validation: finding.validation } : {}),
            ...(finding.disposition ? { disposition: finding.disposition } : {}),
            ...(finding.category ? { category: finding.category } : {}),
            'security-severity': finding.severity.score,
          },
        })),
        originalUriBaseIds: {
          '%SRCROOT%': { uri: baseUri },
        },
      },
    ],
  };
}

/**
 * 校验 SARIF 文档的最小合法性
 *
 * @param doc SARIF 文档
 * @returns 是否合法（版本 / runs / 结果结构）
 */
export function isSarifDocumentValid(doc: unknown): boolean {
  if (!doc || typeof doc !== 'object') {
    return false;
  }
  const record = doc as { version?: unknown; runs?: unknown };
  if (record.version !== '2.1.0' || !Array.isArray(record.runs) || record.runs.length === 0) {
    return false;
  }
  const run = record.runs[0] as { tool?: unknown; results?: unknown };
  if (!run?.tool || !Array.isArray(run.results)) {
    return false;
  }
  return run.results.every((result) => {
    const item = result as { ruleId?: unknown; level?: unknown; message?: unknown };
    return typeof item.ruleId === 'string' && typeof item.level === 'string' && typeof item.message === 'object';
  });
}
