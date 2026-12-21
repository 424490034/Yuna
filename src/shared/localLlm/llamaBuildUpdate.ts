/**
 * llama.cpp 构建自动更新的共享类型。
 */

// 构建更新检查结果
export interface LocalLlmBuildUpdateCheck {
  // 当前构建编号
  installedBuild: number | null;
  // 当前构建 commit
  installedCommit: string | null;
  // 当前 llama-server 可执行文件
  exePath: string | null;
  // 源码目录
  checkout: string | null;
  // 最新发布
  newest: { tag: string; build: number } | null;
  // 是否有可用更新
  updateAvailable: boolean;
  // 不能更新的原因
  problem: string | null;
}

// 构建记录状态
export type LocalLlmBuildRecordState = 'building' | 'ready' | 'failed' | 'cancelled';

// 构建记录
export interface LocalLlmBuildRecord {
  // 新构建目录
  dir: string;
  // 可执行文件所在目录
  exeDir: string;
  // 构建编号
  build: number;
  // 发布 tag
  tag: string;
  // 源码 commit
  commit: string;
  // 状态
  state: LocalLlmBuildRecordState;
  // 说明
  note: string;
  // 创建时间
  createdAt: number;
}

// 更新结果
export interface LocalLlmBuildUpdateOutcome {
  // 是否成功
  ok: boolean;
  // 结果说明
  message: string;
  // 警告
  warnings: string[];
  // 生成的构建记录
  build: LocalLlmBuildRecord | null;
}

// 更新状态
export interface LocalLlmBuildUpdateStatus {
  // 是否正在更新
  running: boolean;
  // 当前步骤
  step: string;
  // 最近一次结果
  outcome: LocalLlmBuildUpdateOutcome | null;
  // 最近日志
  log: string[];
  // 构建记录
  records: LocalLlmBuildRecord[];
}

// 可清理的旧构建
export interface LocalLlmBuildCleanupItem {
  // 构建目录
  dir: string;
  // 构建编号
  build: number;
  // 状态
  state: LocalLlmBuildRecordState;
  // 目录字节数
  sizeBytes: number;
}

// 清理结果
export interface LocalLlmBuildCleanupResult {
  // 已删除目录
  removed: string[];
  // 删除失败
  failed: { dir: string; error: string }[];
}
