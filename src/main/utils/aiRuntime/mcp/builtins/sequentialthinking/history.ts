// info Sequential Thinking 思维历史纯逻辑
// info 移植自 modelcontextprotocol/servers 官方 sequentialthinking,移除日志染色,保留核心循环

// info 单条思维数据
export interface ThoughtData {
  // info 当前思维步骤内容
  thought: string;
  // info 当前步骤序号
  thoughtNumber: number;
  // info 预估总步数(可被动态抬升)
  totalThoughts: number;
  // info 是否为修订
  isRevision?: boolean;
  // info 修订的目标步骤号
  revisesThought?: number;
  // info 分支起点步骤号
  branchFromThought?: number;
  // info 分支标识
  branchId?: string;
  // info 是否需要更多步骤
  needsMoreThoughts?: boolean;
  // info 是否还需要下一步
  nextThoughtNeeded: boolean;
}

// info 思维历史结果
export interface ThoughtResult {
  // info 思维内容
  thought: string;
  // info 当前步骤号
  thoughtNumber: number;
  // info 当前总步数
  totalThoughts: number;
  // info 是否需要下一步
  nextThoughtNeeded: boolean;
  // info 已产生的分支标识列表
  branches: string[];
  // info 累计思维条数
  thoughtHistoryLength: number;
}

// info 思维历史管理器(纯内存,无持久化)
export class ThinkingHistory {
  // info 主思维链
  private thoughtHistory: ThoughtData[] = [];
  // info 分支记录(按 branchId 分组)
  private branches: Record<string, ThoughtData[]> = {};

  // info 处理一条思维并返回结果
  processThought(data: ThoughtData): ThoughtResult {
    // info 若当前步骤号超过预估总步数,动态抬升总步数
    let totalThoughts = data.totalThoughts;
    if (data.thoughtNumber > totalThoughts) {
      totalThoughts = data.thoughtNumber;
    }

    const normalized: ThoughtData = { ...data, totalThoughts };
    this.thoughtHistory.push(normalized);

    // info 若为分支,记录到对应分支
    if (normalized.branchFromThought !== undefined && normalized.branchId) {
      if (!this.branches[normalized.branchId]) {
        this.branches[normalized.branchId] = [];
      }
      this.branches[normalized.branchId].push(normalized);
    }

    return {
      thought: normalized.thought,
      thoughtNumber: normalized.thoughtNumber,
      totalThoughts: normalized.totalThoughts,
      nextThoughtNeeded: normalized.nextThoughtNeeded,
      branches: Object.keys(this.branches),
      thoughtHistoryLength: this.thoughtHistory.length,
    };
  }
}

