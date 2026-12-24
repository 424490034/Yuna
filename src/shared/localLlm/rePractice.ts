/**
 * RE 练习（training kit）的共享类型：任务、任务集与评分结果。
 */

// 任务检查方式
export type ReTaskCheck =
  | { type: 'run'; args: string[]; expect_stdout: string; expect_code: number }
  | { type: 'config'; expect_stdout: string; expect_code: number }
  | { type: 'exact'; value: string; normalize?: 'lower' }
  | { type: 'keyword'; accept: string; reject: string[] }
  | { type: 'env'; expect_stdout: string; expect_code: number }
  | { type: 'file'; expect_stdout: string; expect_code: number };

// 练习任务
export interface RePracticeTask {
  id: string;
  family: string;
  tier: string;
  binary: string;
  prompt: string;
  answer: string;
  check: ReTaskCheck;
  // 所属任务集
  set?: string;
  setDir?: string;
}

// 任务集
export interface RePracticeSet {
  id: string;
  label: string;
  count: number;
  families: string[];
}

// 练习信息
export interface RePracticeInfo {
  sets: RePracticeSet[];
  tasks: RePracticeTask[];
  error: string | null;
}

// 评分结果
export interface RePracticeGrade {
  taskId: string;
  passed: boolean;
  expected: string;
}

// RE 设置
export interface ReSettings {
  // training kit 目录
  kitDir: string;
  // 每轮对话最多调用工具的轮数
  maxToolRounds: number;
  // 新会话默认模型 ID；空 = 使用已加载的模型
  modelId: string;
  // 克隆会话每轮最多调用工具的轮数（缺省 400）
  cloneMaxToolRounds?: number;
  // 在 RE 会话中提供技能（load_skill 工具与系统提示技能段）
  skills: boolean;
  // 用户自己的技能目录；空 = 无
  skillsDir: string;
  // 批量运行的池模型（按车道轮流分配）；空 = 单模型默认
  poolModelIds?: string[];
}
