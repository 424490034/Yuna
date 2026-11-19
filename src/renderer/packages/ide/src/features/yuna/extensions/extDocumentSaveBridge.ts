/**
 * 扩展宿主文档保存桥：把 IDE 保存链路接入官方文档事件契约。
 *
 * 官方锚点（37.3.3 编译产物）：
 * - mainThreadDocuments.js L137-146：构造期订阅 files.onDidSave / onDidChangeDirty / onDidChangeEncoding + untitled.onDidChangeEncoding；
 * - mainThreadDocuments.js L213-214：$trySaveDocument → textFileService.save；
 * - mainThreadDocuments.js L254-262：showTextDocument 编码分支 → files.resolve；
 * - mainThreadDocuments.js L282：$tryCreateDocument → untitled.create；
 * - mainThreadSaveParticipant.js L34：构造期 files.addSaveParticipant；textFileEditorModel.js L592：写盘前 runSaveParticipants。
 *
 * 事件源集合与未命名文档集合分别落在 extTextFileModelCollection / extTextFileServiceCompat。
 */

import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import {
  createReadonlyTextModel,
  createSaveModelLike,
  readTextValue,
  type IdeModelServiceLike,
  type SaveParticipantProgress,
  type SaveParticipantToken,
} from '../utils/saveParticipantChain';
import { TextFileModelCollection } from './extTextFileModelCollection';
import { IdeUntitledCollection } from './extTextFileServiceCompat';

/** 文本文件服务标识串（官方 createDecorator 字面串） */
const TEXT_FILE_SERVICE_OVERRIDE_KEY = 'textFileService';

/** IDE 写盘依赖（宿主装配注入） */
export interface IdeDocumentSaveWriterDeps { writeFile(absPath: string, content: string): Promise<boolean> }

/** 静默进度上报与常驻未取消令牌 */
const noopProgress: SaveParticipantProgress = { report: () => undefined };
const activeToken: SaveParticipantToken = { isCancellationRequested: false };

/** 装配的写盘依赖（模块级单例） */
let saveWriter: IdeDocumentSaveWriterDeps | null = null;

/** 装配 IDE 写盘依赖（宿主装配点调用；幂等覆盖） */
export function installIdeDocumentSaveWriter(deps: IdeDocumentSaveWriterDeps): void { saveWriter = deps; }

/** 写出桥是否已装配（运行态探针只读布尔） */
export function isIdeDocumentSaveWriterInstalled(): boolean { return saveWriter !== null; }

/** 解除写盘依赖（测试与工作区卸载） */
export function resetIdeDocumentSaveWriterForTest(): void { saveWriter = null; }

/** 模型服务惰性单例（服务集合就绪后才可定位） */
let modelServicePromise: Promise<IdeModelServiceLike | null> | null = null;

/** 解析官方模型服务（失败返回 null，降级为只读快照） */
async function resolveModelService(): Promise<IdeModelServiceLike | null> {
  modelServicePromise ??= (async () => {
    try {
      const { StandaloneServices } = await import('@codingame/monaco-vscode-api');
      const { IModelService } = await import('@codingame/monaco-vscode-api/vscode/vs/editor/common/services/model.service');
      return StandaloneServices.get(IModelService) as unknown as IdeModelServiceLike;
    } catch {
      return null;
    }
  })();
  return modelServicePromise;
}

/** 替换官方 unsupported 桩的文本文件服务实现（事件源 + 参与链 + save + 编码方法面） */
class IdeTextFileServiceBridge {
  /** 资源 → 脏快照（isDirty 查询与 IDE 脏状态回放） */
  private readonly dirtyStates = new Map<string, boolean>();

  /** 文件模型集合（事件源 + 参与链 + resolve；脏查询回放本桥快照） */
  readonly files = new TextFileModelCollection((resource) => this.isDirty(resource));

  /** 未命名文档集合（官方 $tryCreateDocument 落点） */
  readonly untitled = new IdeUntitledCollection();

  /** 查询资源是否脏（官方 ModelTracker 推送 dirty 标记时消费） */
  isDirty(resource: URI): boolean {
    return this.dirtyStates.get(resource.toString()) ?? false;
  }

  /** 更新脏快照并广播（差分语义） */
  setDirty(resource: URI, isDirty: boolean): void {
    const key = resource.toString();
    if (this.dirtyStates.get(key) === isDirty) {
      return;
    }
    this.dirtyStates.set(key, isDirty);
    this.files.fireDirtyChanged(resource, isDirty);
  }

  /** 保存成功登记：清脏并广播官方保存事件 */
  markSaved(resource: URI): void {
    this.dirtyStates.set(resource.toString(), false);
    this.files.fireDidSave(resource);
  }

  /** 官方 ITextFileService.save 落点：参与链（熔断）→ 写盘 → 清脏 + didSave */
  async save(resource: URI, options?: { reason?: number }): Promise<URI | undefined> {
    // 未装配写盘通道按官方「无模型」语义返回 undefined（快照依赖，避免等待期间被复位）
    const writer = saveWriter;
    if (!writer || (resource.scheme && resource.scheme !== 'file')) {
      return undefined;
    }
    const textModel = (await resolveModelService())?.getModel(resource) ?? null;
    const model = createSaveModelLike(resource, textModel ?? createReadonlyTextModel(), () => this.isDirty(resource));
    await this.files.runSaveParticipants(model, { reason: options?.reason ?? 1 }, noopProgress, activeToken);
    // 参与链可能已改写模型：写盘内容以参与后的缓冲为准
    const content = readTextValue(model.textEditorModel);
    const absPath = resource.fsPath;
    if (content === null || !absPath) {
      return undefined;
    }
    if (!(await writer.writeFile(absPath, content))) {
      return undefined;
    }
    this.markSaved(resource);
    return resource;
  }

  /** 仅跑参与链（IDE 自有保存动作写盘前调用；无模型时跳过） */
  async runWillSaveParticipants(resource: URI): Promise<void> {
    const textModel = (await resolveModelService())?.getModel(resource) ?? null;
    if (!textModel) {
      return;
    }
    const model = createSaveModelLike(resource, textModel, () => this.isDirty(resource));
    await this.files.runSaveParticipants(model, { reason: 1 }, noopProgress, activeToken);
  }

  /** 当前编码（官方 getEncoding；本仓统一 utf8） */
  getEncoding(_resource?: URI): string {
    return 'utf8';
  }

  /** 编码解析（官方 resolveEncoding；utf8 归一结果） */
  async resolveEncoding(_resource?: URI): Promise<{ encoding: string }> {
    return { encoding: 'utf8' };
  }

  /** 解码解析（官方 resolveDecoding；无 BOM） */
  async resolveDecoding(_resource?: URI): Promise<{ encoding: string; hasBOM: boolean }> {
    return { encoding: 'utf8', hasBOM: false };
  }

  /** 检测编码校验（官方 validateDetectedEncoding；原样接受） */
  async validateDetectedEncoding(_resource: URI | undefined, encoding: string): Promise<string> {
    return encoding || 'utf8';
  }
}

/** 桥单例（initialize 前装配，服务集合冻结后经官方定位取用） */
let bridgeInstance: IdeTextFileServiceBridge | null = null;

/** 生成保存桥的 initialize 服务覆盖（注册值即事件源单例） */
export function createExtDocumentSaveServiceOverride(): Record<string, unknown> {
  // 单例只建一次：事件源必须在服务实例化前后保持同一对象
  if (!bridgeInstance) {
    bridgeInstance = new IdeTextFileServiceBridge();
  }
  return { [TEXT_FILE_SERVICE_OVERRIDE_KEY]: bridgeInstance };
}

/** 取桥实例（未装配返回 null） */
async function getBridge(): Promise<IdeTextFileServiceBridge | null> {
  if (bridgeInstance) {
    return bridgeInstance;
  }
  try {
    const { getService } = await import('@codingame/monaco-vscode-api');
    const service = (await getService(TEXT_FILE_SERVICE_OVERRIDE_KEY as never)) as unknown;
    // 仅当服务实例携带我们的集合实现时才复用（防止拿到 unsupported 桩）
    if (!candidateIsBridge(service)) {
      return null;
    }
    bridgeInstance = service;
    return bridgeInstance;
  } catch {
    return null;
  }
}

/** 判定服务实例是否为本桥实现（files 集合可识别） */
function candidateIsBridge(service: unknown): service is IdeTextFileServiceBridge {
  const bridge = service as IdeTextFileServiceBridge | null;
  return !!bridge && typeof bridge.markSaved === 'function' && bridge.files instanceof TextFileModelCollection;
}

/** 订阅官方保存广播（调试钩子采集 didSave；桥未装配时返回空解除函数） */
export async function subscribeIdeDocumentSaved(listener: (path: string) => void): Promise<() => void> {
  const bridge = await getBridge();
  if (!bridge) {
    return () => undefined;
  }
  const subscription = bridge.files.onDidSave((event) => listener(event.model.resource.fsPath));
  return () => subscription.dispose();
}

/** IDE 保存成功回调：广播官方 didSave 事件（未装配静默跳过） */
export async function notifyIdeDocumentSaved(path: string): Promise<void> {
  (await getBridge())?.markSaved(normalizeResource(path));
}

/** IDE 脏状态变化通知：广播官方 dirty 事件（未装配静默跳过） */
export async function notifyIdeDocumentDirtyChanged(path: string, isDirty: boolean): Promise<void> {
  (await getBridge())?.setDirty(normalizeResource(path), isDirty);
}

/** IDE 保存前触发 onWillSave 参与链（失败/超时/无模型均不阻断写盘） */
export async function runIdeWillSaveParticipants(path: string): Promise<void> {
  try {
    const bridge = await getBridge();
    await bridge?.runWillSaveParticipants(normalizeResource(path));
  } catch (error) {
    // 参与链异常不阻断 IDE 保存（官方仅在参与者主动取消时中止保存）
    console.warn('[ext-save] onWillSave 参与链降级继续保存:', error);
  }
}

/** 资源串归一：含 scheme 按 URI.parse，纯路径按 URI.file */
const normalizeResource = (pathOrUri: string): URI =>
  pathOrUri.includes('://') ? URI.parse(pathOrUri) : URI.file(pathOrUri);

/** 供测试复位桥状态（生产不调用） */
export function resetExtDocumentSaveBridgeForTest(): void { bridgeInstance = null; modelServicePromise = null; saveWriter = null; }
