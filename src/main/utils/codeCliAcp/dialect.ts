// info CLI 方言容错层：SDK/jsonrpc 解析之前的按行预分类
// info Forward：标准行进入解析；Absorb：已知非标准变体在传输边界转为内部信号（不进协议栈，不吞真错误）
// info 规则按 CLI 注册，全部以实测抓包为据（未识别变体一律 forward）

// info absorb 内部信号枚举（当前预留：会话被 CLI 端终止 / 紧急压缩通知）
export type DialectSignal = 'session_end' | 'compact_maxtoken';

// info 单条 absorb 规则：行内子串匹配 → 信号
export interface DialectAbsorbRule {
  // info 行内匹配子串（首次命中生效）
  match: string;
  // info 转换后的内部信号
  signal: DialectSignal;
}

// info 分类结果：forward 透传 / absorb 转内部信号
export type DialectClassification =
  | { action: 'forward' }
  | { action: 'absorb'; signal: DialectSignal };

// info 各 CLI 的 absorb 规则表（键为 CLI id 字符串；T29-T32 实测回填，先留空——未识别一律 forward）
export type DialectAbsorbRuleTable = Record<string, DialectAbsorbRule[]>;

// info 创建方言分类器（rules 为可选规则表，默认全 forward）
export function createCliDialect(rules?: DialectAbsorbRuleTable): {
  classify: (cliId: string, line: string) => DialectClassification;
} {
  // info classify：先查 CLI 规则表，逐条子串匹配，首个命中返回 absorb
  const classify = (cliId: string, line: string): DialectClassification => {
    const cliRules = rules?.[cliId];
    if (cliRules) {
      for (const rule of cliRules) {
        if (line.includes(rule.match)) {
          return { action: 'absorb', signal: rule.signal };
        }
      }
    }
    return { action: 'forward' };
  };
  return { classify };
}
