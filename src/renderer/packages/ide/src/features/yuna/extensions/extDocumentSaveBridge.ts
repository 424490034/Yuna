/**
 * 扩展宿主文档保存桥：把 IDE 保存链路接入官方文档事件契约。
 *
 * 官方语义锚点（1.138.0）：
 * - mainThreadDocuments L154-162 订阅 ITextFileService.files.onDidSave / onDidChangeDirty，
 *   分别触发扩展侧 onDidSaveTextDocument / onDidChangeTextDocument(dirty)；
 * - $trySaveDocument（L233）调 ITextFileService.save 落盘。
 *
 * 37.3.3 集成层现状：ITextFileService 是 missing-services 的全 unsupported 桩，
 * 官方顾客构造期订阅 files.onDidSave 即抛错、实例化失败被宿主管理器吞掉
 * ——save/didSave/dirty 事件全部缺失的根因。
 * 修复口径：服务集合冻结前以 SyncDescriptor 替换该桩（ServiceCollection 后写胜出），
 * 提供官方 TextFileEditorModelTracker 语义的最小实现：files 集合 + save/dirty 事件源。
 */

import { Emitter, Event } from '@codingame/monaco-vscode-api/vscode/vs/base/common/event';
import type { IDisposable } from '@codingame/monaco-vscode-api/vscode/vs/base/common/lifecycle';
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';

/**
 * 文本文件服务标识串。
 *
 * 集成层服务标识由 createDecorator 的入参字面串决定（textFileService）；
 * 直接以字面串注入可避免在模块顶层加载集成层 ESM（jest 边界），
 * initialize overrides 以 `overrides[标识串]` 属性名注入，服务集合初始化
 * 内部按同规则 createDecorator(serviceId) 反查，两侧一致即生效。
 */
const TEXT_FILE_SERVICE_OVERRIDE_KEY = 'textFileService';

/** 文件模型脏/保存快照（与官方 ITextFileEditorModel 的最小必需面一致） */
export interface IdeTextFileModelSnapshot {
  /** 资源标识（file:// 串） */
  resource: string;
  /** 是否脏（缓冲与磁盘基线不一致） */
  isDirty: boolean;
}

/** files 集合保存事件载荷（与官方 ITextFileEditorModelDidSaveEvent 语义一致） */
interface TextFileModelDidSaveEvent {
  /** 保存的模型 */
  model: { resource: URI };
}

/** files 集合：官方 ITextFileEditorModelParent 的最小事件面（供官方顾客订阅） */
class TextFileModelCollection {
  /** 保存事件源 */
  private readonly onDidSaveEmitter = new Emitter<TextFileModelDidSaveEvent>();
  /** 脏状态变化事件源 */
  private readonly onDidChangeDirtyEmitter = new Emitter<{ resource: URI; isDirty: boolean }>();

  /** 官方顾客订阅的保存事件 */
  readonly onDidSave: Event<TextFileModelDidSaveEvent> = this.onDidSaveEmitter.event;
  /** 官方顾客订阅的脏状态事件 */
  readonly onDidChangeDirty: Event<{ resource: URI; isDirty: boolean }> = this.onDidChangeDirtyEmitter.event;

  /** 触发保存事件（IDE 保存链路成功回调调用） */
  fireDidSave(resource: URI): void {
    this.onDidSaveEmitter.fire({ model: { resource } });
  }

  /** 触发脏状态事件（IDE 脏点变化时调用） */
  fireDirtyChanged(resource: URI, isDirty: boolean): void {
    this.onDidChangeDirtyEmitter.fire({ resource, isDirty });
  }
}

/**
 * 替换官方 unsupported 桩的文本文件服务最小实现。
 * 仅补齐官方 mainThreadDocuments 消费的表面：files.onDidSave / files.onDidChangeDirty /
 * isDirty / save；其余方法保持不可达（standalone 集合无工作区写通道）。
 */
class IdeTextFileServiceBridge {
  /** 文件模型集合（事件源） */
  readonly files = new TextFileModelCollection();
  /** 资源 → 脏快照（供 isDirty 查询与 IDE 脏状态回放） */
  private readonly dirtyStates = new Map<string, boolean>();

  /** 查询资源是否脏（官方顾客 ModelTracker 推送 dirty 标记时消费） */
  isDirty(resource: URI): boolean {
    return this.dirtyStates.get(resource.toString()) ?? false;
  }

  /** 更新脏快照并广播（IDE 脏状态通知转发） */
  setDirty(resource: URI, isDirty: boolean): void {
    const key = resource.toString();
    if (this.dirtyStates.get(key) === isDirty) {
      return;
    }
    this.dirtyStates.set(key, isDirty);
    this.files.fireDirtyChanged(resource, isDirty);
  }

  /** 保存成功登记：清脏并广播官方保存事件（IDE 写盘成功回调调用） */
  markSaved(resource: URI): void {
    this.dirtyStates.set(resource.toString(), false);
    this.files.fireDidSave(resource);
  }

  /** 清除资源快照（tab 关闭场景，防跨会话残留） */
  forget(resource: URI): void {
    this.dirtyStates.delete(resource.toString());
  }
}

/** 桥单例（initialize 前装配，服务集合冻结后经官方定位取用） */
let bridgeInstance: IdeTextFileServiceBridge | null = null;

/**
 * 生成保存桥的 initialize 服务覆盖：
 * 直接注册桥单例实例（官方 StandaloneServices.get 对非 SyncDescriptor 值直接返回，
 * 同一对象既是官方集合中的服务实例，也是 IDE 通知链的事件源，保证两侧同源）。
 */
export function createExtDocumentSaveServiceOverride(): Record<string, unknown> {
  // 单例只建一次：事件源必须在服务实例化前后保持同一对象，否则 IDE 侧通知丢失
  if (!bridgeInstance) {
    bridgeInstance = new IdeTextFileServiceBridge();
  }
  return {
    [TEXT_FILE_SERVICE_OVERRIDE_KEY]: bridgeInstance,
  };
}

/** 取桥实例（服务就绪后经官方定位取用；未装配返回 null） */
async function getBridge(): Promise<IdeTextFileServiceBridge | null> {
  if (bridgeInstance) {
    return bridgeInstance;
  }
  try {
    const { getService } = await import('@codingame/monaco-vscode-api');
    const service = (await getService(TEXT_FILE_SERVICE_OVERRIDE_KEY as never)) as unknown as IdeTextFileServiceBridge;
    // 桥实例可识别性：仅当服务实例携带我们的集合实现时才复用（防止拿到 unsupported 桩）
    if (candidateIsBridge(service)) {
      bridgeInstance = service;
      return bridgeInstance;
    }
    return null;
  } catch {
    return null;
  }
}

/** 判定服务实例是否为本桥实现（files 集合可识别） */
function candidateIsBridge(service: unknown): service is IdeTextFileServiceBridge {
  return (
    !!service &&
    typeof (service as IdeTextFileServiceBridge).markSaved === 'function' &&
    (service as IdeTextFileServiceBridge).files instanceof TextFileModelCollection
  );
}

/** IDE 保存链路成功回调：广播官方 didSave 事件（未装配时静默跳过） */
export async function notifyIdeDocumentSaved(path: string): Promise<void> {
  const bridge = await getBridge();
  if (!bridge) {
    return;
  }
  const resource = normalizeResource(path);
  bridge.markSaved(resource);
}

/** IDE 脏状态变化通知：广播官方 dirty 事件（未装配时静默跳过） */
export async function notifyIdeDocumentDirtyChanged(path: string, isDirty: boolean): Promise<void> {
  const bridge = await getBridge();
  if (!bridge) {
    return;
  }
  bridge.setDirty(normalizeResource(path), isDirty);
}

/** tab 关闭时清除资源快照（防跨会话脏状态残留） */
export function forgetIdeDocumentState(path: string): void {
  if (!bridgeInstance) {
    return;
  }
  bridgeInstance.forget(normalizeResource(path));
}

/** 资源串归一：含 scheme（如 file://）按 URI.parse，纯文件系统路径按 URI.file */
function normalizeResource(pathOrUri: string): URI {
  return pathOrUri.includes('://') ? URI.parse(pathOrUri) : URI.file(pathOrUri);
}

/** 是否为官方保存参与者链可达性探测（onWillSave 降级判定用） */
export async function isExtSaveParticipantReachable(): Promise<boolean> {
  try {
    const mod = (await import(
      '@codingame/monaco-vscode-api/vscode/vs/workbench/api/common/extHostDocumentSaveParticipant'
    )) as { ExtHostDocumentSaveParticipant?: unknown };
    return typeof mod.ExtHostDocumentSaveParticipant === 'function';
  } catch {
    return false;
  }
}

/** 供测试复位桥状态（生产不调用） */
export function resetExtDocumentSaveBridgeForTest(): void {
  bridgeInstance = null;
}

/** 类型面再导出（Disposable 形状约束，供服务实例声明使用） */
export type { IDisposable };
