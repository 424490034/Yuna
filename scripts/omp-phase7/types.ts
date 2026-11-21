/** 七期基线域标识。 */
export type Phase7DomainId = 'core' | 'ide' | 'browser' | 'cli' | 'special';

/** 七期基线单元类型。 */
export type Phase7UnitKind = 'remaining' | 'phase6-workflow' | 'phase7-workflow';

/** 七期基线单元状态。 */
export type Phase7UnitStatus = 'implemented' | 'adapted' | 'partial' | 'planned' | 'excluded';

/** 七期基线域定义。 */
export interface Phase7Domain {
  /** 域标识。 */
  id: Phase7DomainId;
  /** 域名称。 */
  title: string;
  /** 权重百分比。 */
  weight: number;
  /** 六期基线百分比。 */
  baselinePercent: number;
  /** 七期目标百分比。 */
  targetPercent: number;
}

/** 七期基线单元定义。 */
export interface Phase7Unit {
  /** 单元 ID。 */
  id: string;
  /** 单元类型。 */
  kind: Phase7UnitKind;
  /** 单元标题。 */
  title: string;
  /** 所属域。 */
  domain: Phase7DomainId;
  /** 外部源码相对路径。 */
  upstreamPath?: string;
  /** 本仓候选落点。 */
  localCandidates: string[];
  /** 证据文件路径。 */
  evidencePaths: string[];
  /** 残余登记 ID。 */
  residualId?: string;
  /** 基线状态。 */
  status: Phase7UnitStatus;
  /** 补充说明。 */
  note?: string;
}

/** 单元扫描结果。 */
export interface UnitScanResult {
  /** 单元 ID。 */
  unitId: string;
  /** 已找到的本仓候选。 */
  localFound: string[];
  /** 缺失的本仓候选。 */
  localMissing: string[];
  /** 非空证据。 */
  evidenceOk: string[];
  /** 缺失证据。 */
  evidenceMissing: string[];
  /** 空证据。 */
  evidenceEmpty: string[];
  /** 上游源码是否已验证。 */
  upstreamVerified: boolean;
  /** 上游文件数。 */
  upstreamFileCount: number;
  /** 上游字节数。 */
  upstreamBytes: number;
  /** 扫描警告。 */
  warnings: string[];
}

/** 单元评估结果。 */
export interface UnitAssessment {
  /** 单元 ID。 */
  unitId: string;
  /** 评估状态。 */
  status: Phase7UnitStatus;
  /** 是否计入交付。 */
  delivered: boolean;
  /** 判定原因。 */
  reasons: string[];
}

/** 状态计数。 */
export interface ScoreCounts {
  /** 总数。 */
  total: number;
  /** 剩余单元数。 */
  remaining: number;
  /** 已交付数。 */
  delivered: number;
  /** implemented 数。 */
  implemented: number;
  /** adapted 数。 */
  adapted: number;
  /** partial 数。 */
  partial: number;
  /** planned 数。 */
  planned: number;
  /** excluded 数。 */
  excluded: number;
}

/** 域计分结果。 */
export interface ScoreDomain {
  /** 域 ID。 */
  id: Phase7DomainId;
  /** 权重。 */
  weight: number;
  /** 当前百分比。 */
  currentPercent: number;
  /** 目标百分比。 */
  targetPercent: number;
  /** 当前加权分。 */
  currentScore: number;
  /** 目标加权分。 */
  targetScore: number;
}

/** 总分结果。 */
export interface ScoreSummary {
  /** 状态计数。 */
  counts: ScoreCounts;
  /** 处置率。 */
  dispositionRate: number;
  /** 剩余单元处置率。 */
  remainingDispositionRate: number;
  /** 交付率。 */
  deliveryRate: number;
  /** 加权分。 */
  weightedScore: number;
  /** 目标分。 */
  targetScore: number;
  /** 目标差。 */
  targetGap: number;
  /** 计分依据。 */
  scoreBasis: 'estimated-baseline' | 'measured';
  /** 域计分。 */
  domains: ScoreDomain[];
  /** 单元评估。 */
  assessments: UnitAssessment[];
}

/** 报告中的单元明细。 */
export interface ReportUnit {
  /** 单元 ID。 */
  id: string;
  /** 单元类型。 */
  kind: Phase7UnitKind;
  /** 单元标题。 */
  title: string;
  /** 所属域。 */
  domain: Phase7DomainId;
  /** 评估状态。 */
  status: Phase7UnitStatus;
  /** 是否交付。 */
  delivered: boolean;
  /** 外部源码相对路径。 */
  upstreamPath?: string;
  /** 已找到的本仓候选。 */
  localFound: string[];
  /** 缺失的本仓候选。 */
  localMissing: string[];
  /** 非空证据。 */
  evidenceOk: string[];
  /** 缺失证据。 */
  evidenceMissing: string[];
  /** 空证据。 */
  evidenceEmpty: string[];
  /** 上游是否已验证。 */
  upstreamVerified: boolean;
  /** 判定原因。 */
  reasons: string[];
}

/** 性能基线状态。 */
export interface PerformanceStatus {
  /** 状态。 */
  status: 'referenced-archive' | 'not-run';
  /** 是否需要复跑。 */
  rerunRequired: boolean;
  /** 覆盖场景。 */
  scenarios: string[];
  /** 补充说明。 */
  note: string;
}

/** 基线报告。 */
export interface ProbeReport {
  /** 报告版本。 */
  schemaVersion: 1;
  /** 生成时间。 */
  generatedAt: string;
  /** git 信息。 */
  git: { commit: string; branch: string };
  /** 外部源码信息。 */
  reference: { verified: boolean; commit: string; rootName: string };
  /** 计分摘要。 */
  summary: ScoreSummary;
  /** 单元明细。 */
  units: ReportUnit[];
  /** 残余登记。 */
  residuals: Phase7Residual[];
  /** 性能状态。 */
  performance: PerformanceStatus;
}

/** 七期残余登记项。 */
export interface Phase7Residual {
  /** 残余 ID。 */
  id: string;
  /** 残余类型。 */
  type: string;
  /** 负责工作流。 */
  owner: string;
  /** 关闭条件。 */
  closeCondition: string;
}
