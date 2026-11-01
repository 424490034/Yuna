/**
 * failureAttributionRules — 失败归因线索特征库（内部规则层）
 *
 * 只存放归因判定所需的特征表与匹配式：环境线索（路径 / 权限 / 磁盘 / 网络）、
 * 工具执行特征、限流特征、额度不足特征。判定流程与对外接口在
 * failureAttributionCore 中组织，两者分离可让归因主流程保持精简。
 */

/** 环境线索定义（命中即归环境维度） */
export interface EnvironmentClueRule {
  /** 归因标签 */
  label: string;
  /** 命中该线索时的说明 */
  message: string;
  /** 可执行建议 */
  suggestions: string[];
  /** 是否可重试（宿主问题需先修复，网络抖动可重试） */
  retryable: boolean;
  /** 线索匹配式 */
  pattern: RegExp;
}

/** 环境线索特征库：路径缺失、权限不足、磁盘写满、网络不可达（按顺序匹配） */
export const ENVIRONMENT_CLUE_RULES: readonly EnvironmentClueRule[] = [
  {
    label: 'env.path-missing',
    message: '目标路径不存在，运行环境无法定位到目标文件',
    suggestions: ['检查文件路径是否正确，确认目录已创建后再重试'],
    retryable: false,
    pattern: /(enoent|no such file or directory|path not found|file not found|文件不存在|路径不存在|找不到文件)/i,
  },
  {
    label: 'env.permission-denied',
    message: '目标路径或进程缺少访问权限',
    suggestions: ['检查目标路径的读写权限，或切换到有权限的工作目录后重试'],
    retryable: false,
    pattern: /(eacces|eperm|permission denied|access is denied|权限不足|拒绝访问|无权限)/i,
  },
  {
    label: 'env.disk-full',
    message: '宿主磁盘空间不足，写入类操作无法完成',
    suggestions: ['清理磁盘空间或改写输出目录后重试'],
    retryable: false,
    pattern: /(enospc|no space left|disk full|磁盘空间不足|磁盘已满)/i,
  },
  {
    label: 'env.network-unreachable',
    message: '网络或代理端点不可达，请求无法送达服务端',
    suggestions: ['确认网络连通性与代理配置，验证目标地址可达后再重试'],
    retryable: true,
    pattern: /(econnrefused|econnreset|enotfound|enetunreach|ehostunreach|network is unreachable|connection refused|connection reset|网络不可达|无法连接|连接失败)/i,
  },
];

/** 工具执行特征（错误文案命中即归工具维度） */
export const TOOL_EXECUTION_PATTERN =
  /(\btools?\b|工具|退出码|exit\s*code|\bexec\b|\bspawn\b|命令执行|command\s+failed)/i;

/** 限流特征（缺状态码时按限流处理） */
export const RATE_LIMIT_PATTERN =
  /(rate[\s_-]?limit|too\s+many\s+requests|\b429\b|限流|请求过于频繁)/i;

/** 额度不足特征（显式标志优先，其次扫描文案与错误码） */
export const QUOTA_PATTERN =
  /(insufficient[\s_-]?quota|quota[\s_-]?exceeded|exceeded your current quota|额度不足|配额不足|超出配额)/i;

/** 工具维度统一建议 */
export const TOOL_SUGGESTIONS: readonly string[] = [
  '检查工具入参与目标路径，修正后重试；若反复失败请改用等价工具',
  '缩小工具执行范围（单文件、单目录）后重试，避免一次调用过大',
];

/** 在文本中匹配环境线索（返回首个命中的线索定义） */
export function matchEnvironmentClue(text: string): EnvironmentClueRule | undefined {
  if (!text) {
    return undefined;
  }
  for (const rule of ENVIRONMENT_CLUE_RULES) {
    if (rule.pattern.test(text)) {
      return rule;
    }
  }
  return undefined;
}
