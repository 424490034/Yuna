/**
 * 扩展输出服务覆盖：IOutputService 真实实现（官方 createOutputChannel 的落点）。
 *
 * 官方调用面（37.3.3 api/browser/mainThreadOutputService.js）：
 * $register → Registry.as(Extensions.OutputChannels).registerChannel(...)；
 * $update → getChannel(id).update(mode, till)（Append / Replace / Clear）；
 * $reveal → showChannel(channel.id, preserveFocus)；$close 由 IViewsService.closeView 承担。
 *
 * 初始化顺序（强制）：必须在 initialize() 服务集合冻结前调用 createExtOutputServiceOverride()
 * 并把返回值展开进 overrides（官方标识 outputService），否则官方顾客注入到的仍是 missing-stub。
 * 官方通道注册表经动态导入绑定（避免模块顶层加载宿主 ESM 依赖），绑定后回填已注册通道。
 */

import { Emitter, Event } from '@codingame/monaco-vscode-api/vscode/vs/base/common/event';
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import type {
  ILogEntry,
  IOutputChannel,
  IOutputChannelDescriptor,
  IOutputChannelRegistry,
  IOutputContentSource,
  OutputChannelUpdateMode,
} from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/output/common/output';
import { getIdeViewHostHandlers, IDE_VIEW_ID_OUTPUT } from '../utils/ideViewHostBridge';
import { getIdeOutputLogStore, getOutputChannelBufferRegistry } from '../utils/outputChannelRegistry';

/** 官方输出服务标识串（createDecorator('outputService') 字面串，overrides 同名属性注入） */
const OUTPUT_SERVICE_OVERRIDE_KEY = 'outputService';

/** 官方更新模式取值（Append=1 / Replace=2；其余按 Clear 处理） */
const UPDATE_APPEND = 1;

/** 官方更新模式：整体替换 */
const UPDATE_REPLACE = 2;

/** 内置通道 id 集（装配时注入；内置通道常驻，不随扩展 dispose 移除） */
const builtinChannelIds = new Set<string>();

/** 登记内置通道 id（内置通道模块装配阶段调用，幂等） */
export function markBuiltinOutputChannels(ids: readonly string[]): void {
  for (const id of ids) {
    builtinChannelIds.add(id);
  }
}

/** 通道具柄（官方 IOutputChannel 面 + 面板同口径文本读取） */
export interface IdeOutputChannel extends IOutputChannel {
  /** 当前缓冲文本（面板 / 自检读取） */
  getValue(): string;
}

/** 取单源通道的内容源（多源 / 无源返回 undefined） */
function singleSource(descriptor: IOutputChannelDescriptor): IOutputContentSource | undefined {
  const source = descriptor.source;
  return source && !Array.isArray(source) ? (source as IOutputContentSource) : undefined;
}

/** 建通道：内容同步进本地注册表缓冲（与 OutputPanel 同口径；resourceKey 为空表示内置通道） */
function createOutputChannel(
  id: string,
  label: string,
  uri: URI,
  resourceKey: string | null,
  onDispose: (channelId: string) => void,
): IdeOutputChannel {
  const buffer = getOutputChannelBufferRegistry().getChannelBuffer(id);
  /** 已消费字节数（对应官方 till 语义） */
  let consumedBytes = 0;
  /** 拉取日志增量（$update 与激活拉取共用；日志先于通道写入时也能补齐） */
  const sync = (): void => {
    if (!resourceKey || !buffer) {
      return;
    }
    const text = getIdeOutputLogStore().readFrom(resourceKey, consumedBytes);
    consumedBytes = getIdeOutputLogStore().getByteLength(resourceKey);
    if (text) {
      buffer.append(text);
    }
  };
  // 建通道即补历史内容：扩展可能先写日志、后完成通道注册
  sync();
  return {
    id,
    label,
    uri,
    getLogEntries: () => [] as readonly ILogEntry[],
    append: (output: string) => buffer?.append(output),
    clear: () => buffer?.clear(),
    replace: (output: string) => buffer?.replace(output),
    update: (mode: OutputChannelUpdateMode, till?: number) => {
      if (!buffer) {
        return;
      }
      if (mode === UPDATE_APPEND) {
        sync();
        return;
      }
      buffer.clear();
      consumedBytes = mode === UPDATE_REPLACE ? (till ?? 0) : (till ?? consumedBytes);
      sync();
    },
    getValue: () => buffer?.getValue() ?? '',
    dispose: () => onDispose(id),
  };
}

/**
 * 官方 IOutputService 实现（按 mainThreadOutputService 实际调用面裁剪）。
 * 描述来源：官方通道注册表（$register 写入）+ 本地注册表（内置 / IDE 日志通道）。
 */
export class IdeOutputService {
  /** 官方活动通道事件（通道 id 载荷，官方顾客订阅） */
  readonly onActiveOutputChannel: Event<string>;
  /** 活动通道变化（面板订阅，载荷为通道实例） */
  readonly onDidChangeActiveOutputChannel: Event<IdeOutputChannel | undefined>;
  /** 通道选择事件（$reveal → showChannel 时触发） */
  readonly onDidSelectChannel: Event<IdeOutputChannel>;
  /** 通道注册事件（面板列表刷新） */
  readonly onDidRegisterChannel: Event<string>;
  /** 通道注销事件（面板列表刷新） */
  readonly onDidUnregisterChannel: Event<string>;
  /** 通道具柄表（id → 通道） */
  private readonly channels = new Map<string, IdeOutputChannel>();
  /** 服务登记的通道描述（保留 source，日志通道内容绑定依赖它） */
  private readonly descriptors = new Map<string, IOutputChannelDescriptor>();
  /** 建通道中的 id 集合（注册事件同步回调的重入保护） */
  private readonly creatingIds = new Set<string>();
  /** 本地注册表（描述与内容缓冲，面板同口径） */
  private readonly localRegistry = getOutputChannelBufferRegistry();
  /** 事件源集合（活动通道 / 选择 / 注册 / 注销） */
  private readonly events = {
    activeId: new Emitter<string>(),
    active: new Emitter<IdeOutputChannel | undefined>(),
    select: new Emitter<IdeOutputChannel>(),
    register: new Emitter<string>(),
    unregister: new Emitter<string>(),
  };
  /** 注册表订阅解除函数（dispose 时统一释放；本地注册表返回退订函数） */
  private readonly disposers: Array<() => void> = [];
  /** 官方通道注册表（$register 落点；动态绑定前为 null） */
  private officialRegistry: IOutputChannelRegistry | null = null;
  /** 活动通道 id */
  private activeChannelId: string | null = null;
  /** 最近一次 showChannel 的 preserveFocus 语义（宿主据此决定是否抢编辑器焦点） */
  private lastRevealPreserveFocus = false;

  constructor() {
    this.onActiveOutputChannel = this.events.activeId.event;
    this.onDidChangeActiveOutputChannel = this.events.active.event;
    this.onDidSelectChannel = this.events.select.event;
    this.onDidRegisterChannel = this.events.register.event;
    this.onDidUnregisterChannel = this.events.unregister.event;
    // 本地注册表事件驱动建通道：内置与扩展通道走同一条链路
    this.disposers.push(this.localRegistry.onDidRegisterChannel((id) => this.ensureChannel(id)));
    this.disposers.push(this.localRegistry.onDidRemoveChannel((id) => this.dropChannel(id)));
  }

  /** 绑定官方通道注册表：补订阅并回填已注册描述（$register 早于绑定的场景） */
  attachOfficialRegistry(registry: IOutputChannelRegistry): void {
    if (this.officialRegistry === registry) {
      return;
    }
    this.officialRegistry = registry;
    const offRegister = registry.onDidRegisterChannel((id) => this.ensureChannel(id));
    const offRemove = registry.onDidRemoveChannel((item) => this.dropChannel(item.id));
    this.disposers.push(() => offRegister.dispose(), () => offRemove.dispose());
    for (const descriptor of registry.getChannels()) {
      this.ensureChannel(descriptor.id);
    }
  }

  /** 通道是否已注册（本地注册表口径） */
  isChannelRegistered(id: string): boolean {
    return Boolean(this.localRegistry.getChannel(id));
  }

  /** 按 id 取通道（未注册返回 undefined，与官方返回面一致） */
  getChannel(id: string): IdeOutputChannel | undefined {
    return this.ensureChannel(id) ?? undefined;
  }

  /** 取通道 id（未注册返回 undefined） */
  getChannelId(id: string): string | undefined {
    return this.isChannelRegistered(id) ? id : undefined;
  }

  /** 按 id 取通道描述 */
  getChannelDescriptor(id: string): IOutputChannelDescriptor | undefined {
    return this.descriptors.get(id) ?? this.officialRegistry?.getChannel(id) ?? this.localRegistry.getChannel(id);
  }

  /** 全部通道描述（按本地注册序：内置在扩展之前） */
  getChannelDescriptors(): IOutputChannelDescriptor[] {
    return this.localRegistry.getChannels();
  }

  /** 当前活动通道（官方 getActiveChannel 语义） */
  getActiveChannel(): IdeOutputChannel | undefined {
    return this.activeChannelId ? this.channels.get(this.activeChannelId) : undefined;
  }

  /** 当前活动通道（属性视图） */
  get activeChannel(): IdeOutputChannel | undefined {
    return this.getActiveChannel();
  }

  /** 已绑定的官方通道注册表（未绑定返回 null） */
  get officialChannelRegistry(): IOutputChannelRegistry | null {
    return this.officialRegistry;
  }

  /** 最近一次 reveal 的 preserveFocus 语义（true 表示不抢编辑器焦点） */
  getLastRevealPreserveFocus(): boolean {
    return this.lastRevealPreserveFocus;
  }

  /** 显示通道（官方 showChannel）：切活动通道并拉取增量，视图不可见时聚焦输出视图 */
  async showChannel(id: string, preserveFocus?: boolean): Promise<void> {
    const channel = this.getChannel(id);
    if (!channel) {
      return;
    }
    this.lastRevealPreserveFocus = preserveFocus === true;
    this.events.select.fire(channel);
    this.applyActiveChannel(id);
    this.revealOutputView();
  }

  /** 隐藏通道（官方 $close 等价：活动通道可见时收起输出视图） */
  hideChannel(id: string): void {
    const host = getIdeViewHostHandlers();
    if (this.activeChannelId !== id || !host) {
      return;
    }
    try {
      if (host.isViewVisible(IDE_VIEW_ID_OUTPUT)) {
        host.closeView(IDE_VIEW_ID_OUTPUT);
      }
    } catch {
      /* 宿主异常不影响通道状态 */
    }
  }

  /** 直接设置活动通道（面板下拉切换 / 激活拉取用） */
  setActiveChannel(id: string | null): void {
    this.applyActiveChannel(id);
  }

  /** 登记通道描述并建通道（扩展日志通道经日志捕获通路进入） */
  registerChannelDescriptor(descriptor: IOutputChannelDescriptor): IdeOutputChannel | null {
    this.descriptors.set(descriptor.id, descriptor);
    this.officialRegistry?.registerChannel(descriptor);
    this.localRegistry.registerChannel({ id: descriptor.id, label: descriptor.label, log: descriptor.log });
    return this.ensureChannel(descriptor.id);
  }

  /** 注销通道（$dispose / 扩展卸载：本地与官方注册表同删） */
  unregisterChannel(id: string): void {
    this.descriptors.delete(id);
    this.localRegistry.removeChannel(id);
    this.officialRegistry?.removeChannel(id);
    this.dropChannel(id);
  }

  /** 释放事件源与注册表订阅（测试 / 热重载） */
  dispose(): void {
    this.disposers.forEach((off) => off());
    this.disposers.length = 0;
    this.channels.clear();
    Object.values(this.events).forEach((emitter) => emitter.dispose());
  }

  /** 按 id 建通道（描述缺省返回 null；同 id 幂等） */
  private ensureChannel(id: string): IdeOutputChannel | null {
    const existing = this.channels.get(id);
    if (existing) {
      return existing;
    }
    // 重入保护：向本地注册表登记会同步回调本方法，避免重复建通道
    if (this.creatingIds.has(id)) {
      return null;
    }
    const descriptor = this.getChannelDescriptor(id);
    if (!descriptor) {
      return null;
    }
    this.creatingIds.add(id);
    // 内容缓冲先落本地注册表：面板与通道共用同一缓冲实例
    this.localRegistry.registerChannel({ id: descriptor.id, label: descriptor.label, log: descriptor.log });
    const source = singleSource(descriptor);
    const channel = createOutputChannel(
      descriptor.id,
      descriptor.label,
      source ? source.resource : URI.parse(`output:///channel/${encodeURIComponent(descriptor.id)}`),
      source ? source.resource.toString() : null,
      (channelId) => this.releaseExtensionChannel(channelId),
    );
    // 建通道即拉取已有日志（扩展日志可能早于面板显示写入）
    channel.update(UPDATE_APPEND);
    this.channels.set(id, channel);
    this.creatingIds.delete(id);
    this.events.register.fire(id);
    return channel;
  }

  /** 扩展通道释放：内置通道常驻，其余通道从面板移除 */
  private releaseExtensionChannel(id: string): void {
    if (!builtinChannelIds.has(id)) {
      this.unregisterChannel(id);
    }
  }

  /** 本地注册表移除 → 丢弃通道并广播注销事件 */
  private dropChannel(id: string): void {
    if (!this.channels.delete(id)) {
      return;
    }
    if (this.activeChannelId === id) {
      this.applyActiveChannel(null);
    }
    this.events.unregister.fire(id);
  }

  /** 应用活动通道：激活即拉取增量并广播官方事件 */
  private applyActiveChannel(id: string | null): void {
    const next = id ? this.channels.get(id) : undefined;
    const nextId = next ? next.id : null;
    if (this.activeChannelId === nextId) {
      return;
    }
    this.activeChannelId = nextId;
    // 官方 $update 仅在扩展通道可见时到达，激活时补齐
    next?.update(UPDATE_APPEND);
    this.events.active.fire(next);
    this.events.activeId.fire(nextId ?? '');
  }

  /** 聚焦输出视图（不可见时才动视图，preserveFocus 由宿主按上报值处理） */
  private revealOutputView(): void {
    try {
      const host = getIdeViewHostHandlers();
      if (host && !host.isViewVisible(IDE_VIEW_ID_OUTPUT)) {
        host.focusView(IDE_VIEW_ID_OUTPUT);
      }
    } catch {
      /* 宿主异常不影响通道激活 */
    }
  }
}

/** 服务单例（initialize 前装配，服务集合冻结后经官方定位取用） */
let serviceInstance: IdeOutputService | null = null;

/** 取输出服务单例（未装配返回 null） */
export function getIdeOutputService(): IdeOutputService | null {
  return serviceInstance;
}

/** 已绑定的官方通道注册表（模块级缓存；服务晚于绑定时由安装路径补挂） */
let boundRegistry: IOutputChannelRegistry | null = null;

/** 绑定官方通道注册表实例（动态导入后调用；测试可直接注入 mock） */
export function bindIdeOutputRegistry(registry: IOutputChannelRegistry): void {
  boundRegistry = registry;
  serviceInstance?.attachOfficialRegistry(registry);
}

/** 官方注册表绑定 promise（幂等） */
let registryBinding: Promise<void> | null = null;

/** 绑定官方通道注册表（动态导入宿主模块；失败时保持本地注册表语义） */
export function bindOfficialOutputChannelRegistry(): Promise<void> {
  if (!registryBinding) {
    registryBinding = (async () => {
      try {
        const [{ Registry }, outputModule] = await Promise.all([
          import('@codingame/monaco-vscode-api/vscode/vs/platform/registry/common/platform'),
          import('@codingame/monaco-vscode-api/vscode/vs/workbench/services/output/common/output'),
        ]);
        const registry = Registry.as<IOutputChannelRegistry>(outputModule.Extensions.OutputChannels);
        bindIdeOutputRegistry(registry);
      } catch {
        // 测试或极简宿主无官方注册表：仅按本地注册表工作
      }
    })();
  }
  return registryBinding;
}

/** 取已绑定的官方通道注册表（未绑定返回 null；自检与集成调试用） */
export function getOfficialOutputChannelRegistry(): IOutputChannelRegistry | null {
  return boundRegistry;
}

/** 生成输出服务的 initialize 覆盖：以官方标识注入同一实例（须在服务集合冻结前调用） */
export function createExtOutputServiceOverride(): Record<string, unknown> {
  return { [OUTPUT_SERVICE_OVERRIDE_KEY]: installIdeOutputService() };
}

/** 安装输出服务（幂等；单例保证事件源与注册表订阅跨消费者一致） */
export function installIdeOutputService(): IdeOutputService {
  if (!serviceInstance) {
    serviceInstance = new IdeOutputService();
    // 注册表先于服务绑定（如面板先装配）时补挂
    if (boundRegistry) {
      serviceInstance.attachOfficialRegistry(boundRegistry);
    }
  }
  void bindOfficialOutputChannelRegistry();
  return serviceInstance;
}

/** 测试与重载场景复位（生产不调用） */
export function resetExtOutputServiceForTest(): void {
  serviceInstance?.dispose();
  serviceInstance = null;
  boundRegistry = null;
  registryBinding = null;
  builtinChannelIds.clear();
}
