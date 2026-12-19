// info 终端入口 feature 信封：为 yuna chat:send 注入 featureType/featureContext，驱动主进程 ACP 分流

// info 平台 yuna 壳类型（主窗口安装后才有值）
export type YunaShellApi = NonNullable<Window['yunaShell']>;

// info 终端工作模式（与终端模式选择器/主进程信封白名单同口径）
export type TerminalAiMode = 'resident' | 'claude' | 'opencode';

// info 终端上下文输入（终端抽屉按当前会话实时提供）
export interface TerminalFeatureContextInput {
  // info 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  mode: TerminalAiMode;
  // info 终端输出快照（取不到时省略）
  terminalSnapshot?: string;
  // info 终端当前工作目录（取不到时省略）
  cwd?: string;
  // info 终端会话标识（取不到时省略）
  sessionKey?: string;
  // info 终端标签标题（取不到时省略）
  terminalTitle?: string;
}

// info 与主进程 featureEnvelope 白名单一致的上下文字段
export interface TerminalFeatureContext {
  // info 运行模式
  mode: TerminalAiMode;
  // info 终端快照文本
  terminalSnapshot?: string;
  // info 终端工作目录
  cwd?: string;
  // info 终端会话标识
  sessionKey?: string;
  // info 终端标签标题
  terminalTitle?: string;
}

// info 终端特性信封
export interface TerminalFeatureEnvelope {
  // info 特性类型（终端域）
  featureType: 'terminal';
  // info 特性上下文
  featureContext: TerminalFeatureContext;
}

// info 主进程白名单：终端快照上限 200000 字符
const SNAPSHOT_MAX_CHARS = 200_000;
// info 主进程白名单：cwd 上限 2000 字符
const CWD_MAX_CHARS = 2_000;
// info 主进程白名单：sessionKey 上限 500 字符
const SESSION_KEY_MAX_CHARS = 500;
// info 主进程白名单：终端标题上限 500 字符
const TERMINAL_TITLE_MAX_CHARS = 500;

// info 需要携带信封的 chat 通道（chat:steer 参数为位置参数，不参与）
const ENVELOPE_CHANNELS: ReadonlySet<string> = new Set([
  'chat:send',
  'queue:enqueue',
  'chat:editResend',
  'chat:continue',
]);

// info 判断值是否为普通对象（仅对象字面量参与 envelope 合并）
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 归一化可选文本：空值省略，超长按白名单上限处理
function normalizeOptionalText(value: string | undefined, maxChars: number): string | null {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }
  // info 超长路径/会话标识无法安全截断，直接省略避免主进程整包拒绝
  if (value.length > maxChars) {
    return null;
  }
  return value;
}

// info 组装终端特性信封（仅携带主进程白名单字段，空值省略）
export function buildTerminalFeatureEnvelope(
  input: TerminalFeatureContextInput,
): TerminalFeatureEnvelope {
  // info 上下文基础字段：模式必填
  const context: TerminalFeatureContext = { mode: input.mode };
  // info 终端快照超长时取尾部（保持在白名单上限内）
  if (typeof input.terminalSnapshot === 'string' && input.terminalSnapshot.length > 0) {
    context.terminalSnapshot =
      input.terminalSnapshot.length > SNAPSHOT_MAX_CHARS
        ? input.terminalSnapshot.slice(-SNAPSHOT_MAX_CHARS)
        : input.terminalSnapshot;
  }
  // info 工作目录与会话标识按白名单长度裁剪
  const cwd = normalizeOptionalText(input.cwd, CWD_MAX_CHARS);
  if (cwd) {
    context.cwd = cwd;
  }
  const sessionKey = normalizeOptionalText(input.sessionKey, SESSION_KEY_MAX_CHARS);
  if (sessionKey) {
    context.sessionKey = sessionKey;
  }
  const terminalTitle = normalizeOptionalText(input.terminalTitle, TERMINAL_TITLE_MAX_CHARS);
  if (terminalTitle) {
    context.terminalTitle = terminalTitle;
  }
  return { featureType: 'terminal', featureContext: context };
}

// info 用信封壳包装平台壳：仅拦截 chat/queue 通道，其余通道原样透传
export function createTerminalEnvelopeShell(
  baseShell: YunaShellApi,
  readContext: () => TerminalFeatureContextInput,
): YunaShellApi {
  // info 信封壳：保留原壳全部能力，只替换 invoke
  const shell: YunaShellApi = {
    ...baseShell,
    invoke: (channel: string, ...args: unknown[]): Promise<unknown> => {
      // info 非信封通道原样透传（args 位置语义不变）
      if (!ENVELOPE_CHANNELS.has(channel) || !isPlainRecord(args[0])) {
        return baseShell.invoke(channel, ...args);
      }
      // info 合并信封字段，保证终端域与模式一定覆盖调用方载荷
      const envelope = buildTerminalFeatureEnvelope(readContext());
      return baseShell.invoke(
        channel,
        { ...args[0], featureType: envelope.featureType, featureContext: envelope.featureContext },
        ...args.slice(1),
      );
    },
  };
  return shell;
}
