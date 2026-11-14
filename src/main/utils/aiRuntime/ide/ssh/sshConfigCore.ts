/**
 * OpenSSH 客户端配置解析核心。
 *
 * 口径：
 * - 只解析本仓库消费的指令子集（Host/ProxyJump/ProxyCommand/User/Port/IdentityFile/Control*）；
 * - 合并遵循 OpenSSH「首值生效」：靠前的匹配块优先，靠后的块只补缺；
 * - Host 模式支持 `*`/`?` 通配与 `!` 否定；Match 块不参与按主机解析。
 */

/** 配置块类型（global 为文件首个 Host 之前的全局段） */
export type SshConfigBlockKind = 'global' | 'host' | 'match';

/** 本仓库消费的 SSH 指令集合 */
export interface SshConfigDirectives {
  /** 真实主机名 */
  hostName?: string;
  /** 登录用户 */
  user?: string;
  /** 端口 */
  port?: number;
  /** 身份文件（可叠加多条） */
  identityFile: string[];
  /** 跳板机 */
  proxyJump?: string;
  /** 代理命令 */
  proxyCommand?: string;
  /** 连接复用模式 */
  controlMaster?: string;
  /** 复用套接字路径 */
  controlPath?: string;
  /** 复用连接保持时长 */
  controlPersist?: string;
}

/** 单个 Host/Match 区块 */
export interface SshConfigBlock {
  /** 块类型 */
  kind: SshConfigBlockKind;
  /** Host 模式列表（全局块为空数组） */
  patterns: string[];
  /** 块内指令 */
  directives: SshConfigDirectives;
  /** 来源文件 */
  source: string;
  /** 块起始行号（1 起） */
  line: number;
}

/** 解析后的完整配置 */
export interface SshConfig {
  /** 按文件顺序排列的配置块 */
  blocks: SshConfigBlock[];
  /** 解析告警（不可读的 Include 等） */
  warnings: string[];
}

/** 单个指令参数：双引号、单引号或不带空白的裸值 */
const ARGUMENT_RE = /"([^"]*)"|'([^']*)'|(\S+)/g;

/** 新建空指令集 */
export function createEmptySshConfigDirectives(): SshConfigDirectives {
  return { identityFile: [] };
}

/**
 * 去掉行尾注释（引号内的 `#` 保留）。
 * @param line 原始行
 * @returns 去注释后的行
 */
export function stripSshConfigComment(line: string): string {
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '#' && (index === 0 || /\s/.test(line[index - 1]))) {
      return line.slice(0, index);
    }
  }
  return line;
}

/**
 * 拆分指令参数（支持引号包裹的空格值）。
 * @param rest 指令关键字之后的文本
 * @returns 参数列表
 */
export function splitSshConfigArgs(rest: string): string[] {
  const args: string[] = [];
  for (const matched of rest.matchAll(ARGUMENT_RE)) {
    const value = matched[1] ?? matched[2] ?? matched[3] ?? '';
    if (!value) continue;
    if (!matched[1] && !matched[2] && value.startsWith('#')) break;
    args.push(value);
  }
  return args;
}

/** Host 模式转正则（区分大小写关闭，主机名按不区分大小写匹配） */
function hostPatternToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

/**
 * 单个 Host 模式匹配。
 * @param pattern 模式（不含 `!`）
 * @param host 目标主机
 * @returns 是否匹配
 */
export function matchHostPattern(pattern: string, host: string): boolean {
  return hostPatternToRegExp(pattern).test(host);
}

/**
 * Host 模式列表匹配：至少命中一个正向模式，且不命中任一否定模式。
 * @param patterns Host 行模式列表
 * @param host 目标主机
 * @returns 是否匹配
 */
export function matchHostPatterns(patterns: readonly string[], host: string): boolean {
  const positive: string[] = [];
  let excluded = false;
  for (const raw of patterns) {
    const pattern = raw.trim();
    if (!pattern) continue;
    if (pattern.startsWith('!')) {
      if (hostPatternToRegExp(pattern.slice(1)).test(host)) excluded = true;
      continue;
    }
    positive.push(pattern);
  }
  if (excluded) return false;
  return positive.some((pattern) => hostPatternToRegExp(pattern).test(host));
}

/** 首值生效合并：标量只补缺，身份文件按顺序叠加去重 */
function mergeDirectives(target: SshConfigDirectives, source: SshConfigDirectives): void {
  if (target.hostName === undefined) target.hostName = source.hostName;
  if (target.user === undefined) target.user = source.user;
  if (target.port === undefined) target.port = source.port;
  if (target.proxyJump === undefined) target.proxyJump = source.proxyJump;
  if (target.proxyCommand === undefined) target.proxyCommand = source.proxyCommand;
  if (target.controlMaster === undefined) target.controlMaster = source.controlMaster;
  if (target.controlPath === undefined) target.controlPath = source.controlPath;
  if (target.controlPersist === undefined) target.controlPersist = source.controlPersist;
  for (const file of source.identityFile) {
    if (!target.identityFile.includes(file)) target.identityFile.push(file);
  }
}

/** 写入标量指令（同一块内重复项首值生效） */
function setScalar(
  block: SshConfigBlock,
  key: 'hostName' | 'user' | 'proxyJump' | 'proxyCommand' | 'controlMaster' | 'controlPath' | 'controlPersist',
  value: string,
): void {
  if (!value || block.directives[key] !== undefined) return;
  block.directives[key] = value;
}

/**
 * 把一条指令写入配置块。
 * @param block 目标块
 * @param keyword 指令关键字（小写）
 * @param args 指令参数
 * @param warningSink 告警收集器
 */
export function applySshConfigDirective(
  block: SshConfigBlock,
  keyword: string,
  args: readonly string[],
  warningSink: string[],
): void {
  const first = args[0] ?? '';
  switch (keyword) {
    case 'hostname':
      setScalar(block, 'hostName', first);
      return;
    case 'user':
      setScalar(block, 'user', first);
      return;
    case 'proxyjump':
      setScalar(block, 'proxyJump', first);
      return;
    case 'proxycommand':
      setScalar(block, 'proxyCommand', args.join(' '));
      return;
    case 'controlmaster':
      setScalar(block, 'controlMaster', first);
      return;
    case 'controlpath':
      setScalar(block, 'controlPath', first);
      return;
    case 'controlpersist':
      setScalar(block, 'controlPersist', first);
      return;
    case 'identityfile':
      if (first && !block.directives.identityFile.includes(first)) {
        block.directives.identityFile.push(first);
      }
      return;
    case 'port': {
      const port = Number(first);
      if (Number.isInteger(port) && port > 0 && port <= 65535) {
        if (block.directives.port === undefined) block.directives.port = port;
      } else {
        warningSink.push(`${block.source}:${block.line} 端口无效：${first}`);
      }
      return;
    }
    default:
      return;
  }
}

/**
 * 按主机解析有效指令（首值生效）。
 * @param config 解析后的配置
 * @param host 目标主机或别名
 * @returns 生效指令
 */
export function resolveSshHostConfig(config: SshConfig, host: string): SshConfigDirectives {
  const resolved = createEmptySshConfigDirectives();
  for (const block of config.blocks) {
    if (block.kind === 'match') continue;
    const applies = block.kind === 'global' || matchHostPatterns(block.patterns, host);
    if (!applies) continue;
    mergeDirectives(resolved, block.directives);
  }
  return resolved;
}
