// info 壁纸入口 feature 信封：为 yuna chat:send 注入 featureType/featureContext（快捷动作），不改事件契约
import { WALLPAPER_QUICK_ACTIONS } from './consts';

// info 平台 yuna 壳类型（主窗口安装后才有值）
export type YunaShellApi = NonNullable<Window['yunaShell']>;

// info 壁纸特性上下文输入
export interface WallpaperFeatureContextInput {
  // info 快捷动作文案列表（取不到时省略）
  quickActions?: ReadonlyArray<string>;
}

// info 壁纸特性上下文（与主进程白名单字段一致）
export interface WallpaperFeatureContext {
  // info 快捷动作文案列表
  quickActions: string[];
}

// info 壁纸特性信封
export interface WallpaperFeatureEnvelope {
  // info 特性类型（壁纸域）
  featureType: 'wallpaper';
  // info 特性上下文（无可用快捷动作时省略）
  featureContext?: WallpaperFeatureContext;
}

// info 主进程白名单：快捷动作最多 20 项
const QUICK_ACTIONS_MAX_ITEMS = 20;
// info 主进程白名单：快捷动作单项最多 200 字符
const QUICK_ACTION_MAX_CHARS = 200;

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

// info 归一化快捷动作：去空白、丢弃空值与超长项，并按白名单上限截断数量
function normalizeQuickActions(input: ReadonlyArray<string> | undefined): string[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const actions: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') {
      continue;
    }
    // info 去空白后的单项文案
    const text = item.trim();
    // info 空文案或超出主进程上限的文案整包会被拒绝，直接丢弃
    if (text.length === 0 || text.length > QUICK_ACTION_MAX_CHARS) {
      continue;
    }
    actions.push(text);
    if (actions.length >= QUICK_ACTIONS_MAX_ITEMS) {
      break;
    }
  }
  return actions;
}

// info 壁纸静态快捷动作文案（欢迎区发送文本，信封与面板同口径）
export function readWallpaperQuickActions(): string[] {
  return WALLPAPER_QUICK_ACTIONS.children.map((item) => item.description);
}

// info 组装壁纸特性信封（快捷动作为空时省略上下文，不伪造）
export function buildWallpaperFeatureEnvelope(
  input: WallpaperFeatureContextInput,
): WallpaperFeatureEnvelope {
  // info 通过白名单校验的快捷动作文案
  const quickActions = normalizeQuickActions(input.quickActions);
  if (quickActions.length === 0) {
    return { featureType: 'wallpaper' };
  }
  return { featureType: 'wallpaper', featureContext: { quickActions } };
}

// info 用信封壳包装平台壳：仅拦截 chat/queue 通道，其余通道原样透传
export function createWallpaperEnvelopeShell(
  baseShell: YunaShellApi,
  readQuickActions: () => ReadonlyArray<string> | undefined = readWallpaperQuickActions,
): YunaShellApi {
  // info 信封壳：保留原壳全部能力，只替换 invoke
  const shell: YunaShellApi = {
    ...baseShell,
    invoke: (channel: string, ...args: unknown[]): Promise<unknown> => {
      // info 非信封通道原样透传（args 位置语义不变）
      if (!ENVELOPE_CHANNELS.has(channel) || !isPlainRecord(args[0])) {
        return baseShell.invoke(channel, ...args);
      }
      // info 信封字段覆盖调用方同名字段，保证壁纸域不被旧值污染
      const envelope = buildWallpaperFeatureEnvelope({ quickActions: readQuickActions() });
      const payload: Record<string, unknown> = {
        ...args[0],
        featureType: envelope.featureType,
      };
      if (envelope.featureContext) {
        payload.featureContext = envelope.featureContext;
      } else {
        delete payload.featureContext;
      }
      return baseShell.invoke(channel, payload, ...args.slice(1));
    },
  };
  return shell;
}
