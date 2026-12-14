/**
 * dshShortcutContracts — DSH 快捷键服务的宿主契约类型。
 *
 * 覆盖快捷键服务的宿主契约面：平台 profile、物理键绑定、
 * 命令注册、目录快照与配置快照。
 */

/** 设备平台 */
export type DshShortcutPlatform = 'macos' | 'windows' | 'linux';

/** 应用壳层（桌面端 / Web 端） */
export type DshShortcutRuntime = 'desktop' | 'web';

/** 运行时与平台组合的默认绑定档位 */
export type DshShortcutProfile = `${DshShortcutRuntime}:${DshShortcutPlatform}`;

/** 声明态修饰键（primary 按平台展开为 meta / control） */
export type DshShortcutModifier = 'primary' | 'control' | 'alt' | 'shift' | 'meta';

/** 物理键绑定声明 */
export interface DshShortcutBinding {
  /** 主物理键 code */
  code: string;
  /** 双键组合的第二物理键 code */
  secondCode?: string;
  /** 修饰键集合 */
  modifiers: readonly DshShortcutModifier[];
}

/** 规范化后的绑定（修饰键已展开并按固定顺序排列） */
export interface DshNormalizedBinding {
  /** 排序后的首个物理键 code */
  code: string;
  /** 排序后的第二物理键 code */
  secondCode?: string;
  /** 展开后的修饰键 */
  modifiers: readonly ('control' | 'alt' | 'shift' | 'meta')[];
}

/** 输入区域分类 */
export type DshShortcutRegion = 'page' | 'editable' | 'terminal';

/** 命令解析时的输入上下文 */
export interface DshShortcutContext {
  /** 输入来源 */
  source?: 'keyboard' | 'menu' | 'iframe' | 'webview';
  /** 当前输入区域 */
  region: DshShortcutRegion;
  /** 当前模态层 id */
  modal: string | null;
  /** 事件原始目标 */
  target: Element | null;
}

/** 命令解析结果 */
export type DshShortcutResolution =
  | { status: 'handled'; run(): void }
  | { status: 'blocked'; reason: string }
  | { status: 'pass' };

/** 插件注册的快捷键命令 */
export interface DshShortcutCommand {
  /** 命令 id */
  id: string;
  /** 本地化标签读取函数 */
  label: () => string;
  /** 别名列表 */
  aliases?: readonly string[];
  /** 各 profile 的默认绑定 */
  defaults?: Readonly<Partial<Record<DshShortcutProfile, DshShortcutBinding>>>;
  /** 命令可用的输入区域 */
  regions?: readonly DshShortcutRegion[];
  /** 命令允许的模态层 id */
  modals?: readonly string[];
  /** 按输入上下文解析命令动作 */
  resolve(context: DshShortcutContext): DshShortcutResolution;
}

/** 目录快照行 */
export interface DshShortcutCatalogEntry {
  /** 命令 id */
  readonly id: string;
  /** 解析后的标签 */
  readonly label: string;
  /** 别名列表 */
  readonly aliases: readonly string[];
  /** 展示用键帽片段 */
  readonly keys: readonly string[];
  /** 无障碍快捷键文本 */
  readonly aria: string | undefined;
  /** 当前生效绑定 */
  readonly binding: DshNormalizedBinding | null;
  /** 是否被用户覆盖 */
  readonly modified: boolean;
  /** 冲突命令 id 列表 */
  readonly conflicts: readonly string[];
  /** 绑定问题分类 */
  readonly issue: string | null;
}

/** 固定不可改键命令 */
export interface DshShortcutFixedCommand {
  /** 命令 id */
  id: string;
  /** 本地化标签读取函数 */
  label: () => string;
  /** 展示用键帽片段 */
  keys: readonly string[];
  /** 占用的物理绑定 */
  bindings: readonly [DshShortcutBinding, ...DshShortcutBinding[]];
  /** 分组 */
  group: 'application' | 'input' | 'menus' | 'approval';
}

/** 固定命令目录行 */
export interface DshShortcutFixedCatalogEntry {
  /** 命令 id */
  readonly id: string;
  /** 解析后的标签 */
  readonly label: string;
  /** 展示用键帽片段 */
  readonly keys: readonly string[];
  /** 规范化后的绑定 */
  readonly bindings: readonly DshNormalizedBinding[];
  /** 分组 */
  readonly group: DshShortcutFixedCommand['group'];
}

/** 固定输入观察事件 */
export type DshShortcutFixedInput =
  | {
      readonly type: 'keydown';
      /** 键盘手势快照 */
      readonly gesture: {
        /** 物理键 code */
        readonly code: string;
        /** 修饰键状态 */
        readonly control: boolean;
        /** 修饰键状态 */
        readonly alt: boolean;
        /** 修饰键状态 */
        readonly shift: boolean;
        /** 修饰键状态 */
        readonly meta: boolean;
        /** 是否长按重复 */
        readonly repeat: boolean;
        /** 是否输入法组合中 */
        readonly composing: boolean;
        /** 事件是否已被消费 */
        readonly defaultPrevented: boolean;
      };
      /** 输入上下文 */
      readonly context: DshShortcutContext;
      /** 标记本次输入已消费 */
      consume(): void;
    }
  | { readonly type: 'reset' };

/** 快捷键配置快照 */
export interface DshShortcutConfigSnapshot {
  /** 当前版本号（字符串化不透明值） */
  readonly revision: string;
  /** 单调序号 */
  readonly sequence: number;
  /** 配置文档 */
  readonly document: {
    readonly schemaVersion: 1 | 2;
    readonly profiles: Readonly<Partial<Record<DshShortcutProfile, Readonly<Record<string, DshShortcutBinding | null>>>>>;
  };
  /** 读取状态 */
  readonly status: 'ready';
  /** 读取错误 */
  readonly error: null;
  /** 是否全部使用默认值 */
  readonly usingDefaults: boolean;
}

/** 配置编辑操作 */
export type DshShortcutEdit =
  | { type: 'set'; id: string; binding: DshShortcutBinding | null }
  | { type: 'reset'; id: string }
  | { type: 'reset-all' };

/** 配置保存结果 */
export interface DshShortcutSaveResult {
  /** 保存状态 */
  readonly status: 'saved' | 'stale' | 'conflict';
  /** 当前快照 */
  readonly snapshot: DshShortcutConfigSnapshot;
  /** 冲突命令 id 列表 */
  readonly conflicts?: readonly string[];
}

/** 可订阅快照面 */
export interface DshShortcutObservable<T> {
  /** 读取当前快照 */
  getSnapshot(): T;
  /** 订阅变更 */
  subscribe(listener: () => void): () => void;
}

/** 快捷键服务面 */
export interface DshShortcutsService {
  /** 应用壳层 */
  readonly runtime: DshShortcutRuntime;
  /** 设备平台 */
  readonly platform: DshShortcutPlatform;
  /** 命令目录快照面 */
  readonly catalog: DshShortcutObservable<readonly DshShortcutCatalogEntry[]>;
  /** 配置快照面 */
  readonly config: DshShortcutObservable<DshShortcutConfigSnapshot>;
  /** 固定命令目录快照面 */
  readonly fixedCatalog: DshShortcutObservable<readonly DshShortcutFixedCatalogEntry[]>;
  /** 连按两次 Escape 的最大间隔 */
  readonly stopSequenceMs: number;
  /** 注册快捷键命令 */
  register(command: DshShortcutCommand): () => void;
  /** 注册固定不可改键命令 */
  registerFixed(command: DshShortcutFixedCommand): () => void;
  /** 观察固定命令输入 */
  observeFixedInput(listener: (input: DshShortcutFixedInput) => void): () => void;
  /** 描述候选绑定（规范化键帽与冲突） */
  describeBinding(binding: DshShortcutBinding | null): {
    binding: DshNormalizedBinding | null;
    keys: readonly string[];
    issue: string | null;
    conflicts: readonly string[];
  };
  /** 编辑快捷键配置 */
  edit(edit: DshShortcutEdit, revision: string): Promise<DshShortcutSaveResult>;
  /** 切换录制态（宿主无原生菜单加速键，直接确认） */
  recording(active: boolean): Promise<void>;
  /** 请求关闭窗口 */
  closeWindow(): Promise<void>;
  /** 释放监听与状态（测试与销毁用） */
  dispose(): void;
}
