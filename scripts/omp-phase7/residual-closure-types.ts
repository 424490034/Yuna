import type { Phase7Residual, Phase7UnitStatus } from './types';

/** 残余收口状态。 */
export type ResidualClosureStatus = 'closed' | 'partial' | 'open' | 'deferred';

/** 残余关联单元的当前视图。 */
export interface ResidualClosureUnitView {
  /** 单元 ID。 */
  unitId: string;
  /** 单元标题。 */
  title: string;
  /** 单元状态。 */
  status: Phase7UnitStatus;
  /** 可用证据。 */
  evidenceOk: string[];
  /** 缺失证据。 */
  evidenceMissing: string[];
  /** 空证据。 */
  evidenceEmpty: string[];
  /** 已找到的本仓候选。 */
  localFound: string[];
  /** 缺失的本仓候选。 */
  localMissing: string[];
}

/** 单条残余的收口结论。 */
export interface ResidualClosureItem {
  /** 残余 ID。 */
  id: string;
  /** 残余类型。 */
  type: string;
  /** 原始负责工作流。 */
  owner: string;
  /** 关闭条件。 */
  closeCondition: string;
  /** 收口状态。 */
  status: ResidualClosureStatus;
  /** 是否属于范围暂缓。 */
  deferred: boolean;
  /** 解析后的负责工作流键。 */
  owners: string[];
  /** 关联单元视图。 */
  units: ResidualClosureUnitView[];
  /** 判定原因。 */
  reasons: string[];
}

/** 残余收口统计。 */
export interface ResidualClosureSummary {
  /** 总数。 */
  total: number;
  /** 已关闭数。 */
  closed: number;
  /** 部分完成数。 */
  partial: number;
  /** 未关闭数。 */
  open: number;
  /** 暂缓数。 */
  deferred: number;
}

/** 残余收口证据报告。 */
export interface ResidualClosureReport {
  /** 报告版本。 */
  schemaVersion: 1;
  /** 生成时间。 */
  generatedAt: string;
  /** git 信息。 */
  git: { commit: string; branch: string };
  /** 本仓目录名。 */
  rootName: string;
  /** 统计。 */
  summary: ResidualClosureSummary;
  /** 残余明细。 */
  items: ResidualClosureItem[];
  /** 单元引用的未登记残余 ID。 */
  unknownResidualIds: string[];
}

/** 构建报告所需输入。 */
export interface BuildResidualClosureInput {
  /** 本仓根目录。 */
  root: string;
  /** 残余登记。 */
  residuals: Phase7Residual[];
  /** 基线单元。 */
  units: Phase7UnitLike[];
  /** 生成时间。 */
  generatedAt: string;
  /** git 信息。 */
  git: { commit: string; branch: string };
  /** 本仓目录名。 */
  rootName: string;
}

/** 报告构建所需的最小单元字段。 */
export interface Phase7UnitLike {
  /** 单元 ID。 */
  id: string;
  /** 单元标题。 */
  title: string;
  /** 单元状态。 */
  status: Phase7UnitStatus;
  /** 本仓候选。 */
  localCandidates: string[];
  /** 证据路径。 */
  evidencePaths: string[];
  /** 残余 ID。 */
  residualId?: string;
}

/** 运行结果。 */
export interface ResidualClosureRunResult {
  /** 退出码。 */
  exitCode: number;
  /** 报告。 */
  report: ResidualClosureReport;
  /** JSON 路径。 */
  outFile: string;
  /** Markdown 路径。 */
  reportFile: string;
}
