// info 扩展宿主（Node 进程）：进程外宿主类
// info 该宿主把扩展代码执行侧从渲染进程内搬到独立子进程（真正的 VS Code Node 扩展宿主）：
// info start() 返回一个经 preload MessagePort 桥接到宿主子进程的协议，workbench 侧（mainThread）仍留在渲染进程。
// info 协议建好后必须完成握手（Ready → initData → Initialized）：
// info 否则宿主子进程拿不到初始化数据、永不就绪，且其单字节就绪信号会被 workbench 的 RPC 层
// info 当成业务消息做 JSON 解析而报错（实测 `Unexpected end of JSON input`），进而卡住扩展注册。

import { getService } from '@codingame/monaco-vscode-api';
import { VSBuffer } from '@codingame/monaco-vscode-api/vscode/vs/base/common/buffer';
import { Emitter, Event } from '@codingame/monaco-vscode-api/vscode/vs/base/common/event';
import type { IMessagePassingProtocol } from '@codingame/monaco-vscode-api/vscode/vs/base/parts/ipc/common/ipc';
import { isWeb, Language, language } from '@codingame/monaco-vscode-api/vscode/vs/base/common/platform';
import { joinPath } from '@codingame/monaco-vscode-api/vscode/vs/base/common/resources';
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import type { IExtensionDescription } from '@codingame/monaco-vscode-api/vscode/vs/platform/extensions/common/extensions';
import { ILabelService } from '@codingame/monaco-vscode-api/vscode/vs/platform/label/common/label.service';
import {
  ILogService,
  ILoggerService,
} from '@codingame/monaco-vscode-api/vscode/vs/platform/log/common/log.service';
import { IProductService } from '@codingame/monaco-vscode-api/vscode/vs/platform/product/common/productService.service';
import { ITelemetryService } from '@codingame/monaco-vscode-api/vscode/vs/platform/telemetry/common/telemetry.service';
import { isLoggingOnly } from '@codingame/monaco-vscode-api/vscode/vs/platform/telemetry/common/telemetryUtils';
import { IUserDataProfilesService } from '@codingame/monaco-vscode-api/vscode/vs/platform/userDataProfile/common/userDataProfile.service';
import { WorkbenchState } from '@codingame/monaco-vscode-api/vscode/vs/platform/workspace/common/workspace';
import { IWorkspaceContextService } from '@codingame/monaco-vscode-api/vscode/vs/platform/workspace/common/workspace.service';
import { IBrowserWorkbenchEnvironmentService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/environment/browser/environmentService.service';
import { IDefaultLogLevelsService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/log/common/defaultLogLevels.service';
import {
  isMessageOfType,
  MessageType,
  UIKind,
} from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensionHostProtocol';
import { IExtensionService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensions.service';
import {
  ExtensionHostExtensions,
  ExtensionHostStartup,
} from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensions';
import { setLocalExtensionHost } from '@codingame/monaco-vscode-extensions-service-override';

/** info 宿主启动握手的最长等待：超时即判定宿主不可用，避免 workbench 引导被永久挂起 */
const HANDSHAKE_TIMEOUT_MS = 30000;

/** info workbench 扩展注册表的只读面（同步读取，不参与注册锁） */
interface WorkbenchExtensionRegistry {
  /** info 取当前全部扩展描述（同步只读） */
  getAllExtensionDescriptions(): readonly IExtensionDescription[];
}

/**
 * info 扩展服务实现上的注册表字段。
 *
 * info `_registry` 是官方实现的私有字段（未出现在公开的 IExtensionService 接口上），
 * info 此处显式扩展类型而非使用 any。
 */
interface WorkbenchRunningLocationTracker {
  /** info 过滤出运行位置匹配的扩展描述（官方实现，按本宿主运行位置对账） */
  filterByRunningLocation(
    extensions: readonly IExtensionDescription[],
    runningLocation: unknown
  ): readonly IExtensionDescription[];
}

/**
 * info 扩展服务实现上的注册表与运行位置追踪器字段。
 *
 * info `_registry` / `_runningLocations` 均为官方实现的私有字段（未出现在公开的 IExtensionService 接口上），
 * info 此处显式扩展类型而非使用 any。
 */
interface ExtensionServiceWithRegistry extends IExtensionService {
  /** info 注册表实例（随注册增量实时更新） */
  _registry?: WorkbenchExtensionRegistry;
  /** info 运行位置追踪器（宿主类型分派结果的权威持有方） */
  _runningLocations?: WorkbenchRunningLocationTracker;
}

/**
 * info 从注册表全量中挑出「分派给本宿主」的扩展子集。
 *
 * info 宿主类型选择器会把 web 类内置扩展（如 tsserver 语言特性）分派给浏览器（Worker）宿主；
 * info 若 init 数据灌入全量清单，本宿主也会响应它们的激活事件，其浏览器 bundle 在 Node 环境
 * info 无法运行（tsserver 启动即失败）。故必须按本宿主的运行位置过滤。
 * info 追踪器不可用时退回全量（保持宿主可用，但会回退到旧行为并告警）。
 */
export function filterExtensionsForHost(
  extensions: readonly IExtensionDescription[],
  runningLocation: unknown,
  tracker: WorkbenchRunningLocationTracker | null | undefined
): readonly IExtensionDescription[] {
  if (!tracker || typeof tracker.filterByRunningLocation !== 'function') {
    return extensions;
  }
  return tracker.filterByRunningLocation(extensions, runningLocation);
}

/**
 * info 进程外扩展宿主。
 *
 * info 实现官方 IExtensionHost 的最小面：workbench 只依赖 start()（返回协议）、extensions 集合与几个只读属性。
 * info 协议经 preload 暴露的 MessagePort 通道与宿主子进程互通。
 * info 构造参数为官方 createInstance 传入的静态参数（未加 DI 装饰器，故前 2 个入参有值）。
 */
class NodeProcessExtensionHost {
  /** info 运行位置（由官方传入，原样持有） */
  readonly runningLocation: unknown;

  /** info 启动方式（由官方传入，原样持有） */
  readonly startup: unknown;

  /** info 非远端宿主，固定为 null */
  readonly remoteAuthority = null;

  /**
   * info 扩展集合（workbench 据此判断激活事件归属，并据此向宿主增量同步扩展）。
   *
   * info 该字段自构造起即为非 null 实例，这一点是硬要求：
   * info - workbench 激活扩展时无条件读它（`containsActivationEvent`），读 null 会抛
   * info   `Cannot read properties of null (reading 'containsActivationEvent')`；
   * info - `ExtensionHostManager.start()` 会调用它的 `set(versionId, allExtensions, myExtensions)`
   * info   灌入真实扩展清单，此后扩展增删经 `delta()` 增量同步。
   * info 握手时会先用注册表快照替换它。
   */
  extensions: ExtensionHostExtensions;

  /** info 进程外宿主无页面内 pid */
  readonly pid = null;

  /** info 退出事件（宿主进程退出由主进程管理） */
  readonly onExit = Event.None;

  /** info 协议 Promise（start 幂等） */
  private protocolPromise: Promise<IMessagePassingProtocol> | null = null;

  constructor(runningLocation: unknown, startup: unknown) {
    this.runningLocation = runningLocation;
    this.startup = startup;
    // info 构造即建空集合：workbench 可能在宿主启动完成前就读取该字段（读 null 会崩），
    // info 真实扩展清单在握手时由注册表快照灌入
    this.extensions = new ExtensionHostExtensions(0, [], []);
  }

  /** info workbench 取协议入口（幂等） */
  async start(): Promise<IMessagePassingProtocol> {
    if (!this.protocolPromise) {
      this.protocolPromise = this.startHost();
    }
    return this.protocolPromise;
  }

  /** info 启动宿主：建立协议并完成握手（握手后 workbench 才会拿到协议去建 RPC） */
  private async startHost(): Promise<IMessagePassingProtocol> {
    const protocol = await this.createProtocol();
    return this.performHandshake(protocol);
  }

  /**
   * info 与宿主子进程握手。
   *
   * info 顺序与宿主子进程约定一致：等它发 Ready → 下发初始化数据 → 等它回 Initialized。
   * info 握手期间本协议尚未交给 workbench，故 Ready / Initialized 这类单字节控制消息不会被 RPC 层误读。
   */
  private async performHandshake(protocol: IMessagePassingProtocol): Promise<IMessagePassingProtocol> {
    await this.waitForControlMessage(protocol, MessageType.Ready, 'Ready');
    protocol.send(VSBuffer.fromString(JSON.stringify(await this.createExtHostInitData())));
    await this.waitForControlMessage(protocol, MessageType.Initialized, 'Initialized');
    // info 握手完成标记：`linked` 在握手前就置位，无法反映握手结果，验证须读本标记
    probeState().handshaked = true;
    return protocol;
  }

  /** info 等待某个控制消息（带超时，超时即抛错，避免引导被永久挂起） */
  private waitForControlMessage(
    protocol: IMessagePassingProtocol,
    type: MessageType,
    label: string
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`[ext-host-node] 等待宿主 ${label} 消息超时（${HANDSHAKE_TIMEOUT_MS}ms）`));
      }, HANDSHAKE_TIMEOUT_MS);
      const sub = protocol.onMessage((message) => {
        if (!isMessageOfType(message, type)) {
          return;
        }
        clearTimeout(timer);
        sub.dispose();
        resolve();
      });
    });
  }

  /** info 基于 preload MessagePort 通道构造协议 */
  private async createProtocol(): Promise<IMessagePassingProtocol> {
    const bridge = window.electron?.extHostNode;
    if (!bridge) {
      throw new Error('[ext-host-node] preload 未暴露 extHostNode 通道');
    }
    const onMessage = new Emitter<VSBuffer>();
    bridge.onMessage((data) => {
      onMessage.fire(VSBuffer.wrap(data));
    });
    // info 先订阅就绪、再请求建链，最后等端口就绪才放行协议：
    // info 否则 workbench 首帧（initData）会在端口到达前发出而被丢弃，导致 RPC 建不起来
    bridge.connect();
    // info 等端口就绪（onReady 为一次性通知，触发后由 preload 清理订阅）
    await new Promise<void>((resolve) => {
      bridge.onReady(() => resolve());
    });
    probeState().linked = true;
    return {
      onMessage: onMessage.event,
      send: (buffer: VSBuffer) => {
        bridge.post(buffer.buffer);
      },
    };
  }

  /**
   * info 取注册表当前全部扩展描述（只读快照）。
   *
   * info 不取宿主数据提供者的初始化数据：它在「非初始启动」分支会等「扩展注册完成」屏障，
   * info 而注册流程又在等宿主启动完成，二者闭环（实测注册表只剩内置扩展且注册锁被长时间持有）。
   * info 注册表读取是同步只读的、不参与该锁，故直接取快照。
   */
  private async readExtensionsSnapshot(): Promise<readonly IExtensionDescription[]> {
    try {
      const service = (await getService(IExtensionService)) as ExtensionServiceWithRegistry;
      return service._registry?.getAllExtensionDescriptions() ?? [];
    } catch {
      // info 注册表读取失败不阻断握手：退回空集合，workbench 随后会用 set() 灌入全量清单
      return [];
    }
  }

  /**
   * info 组装宿主初始化数据（字段与宿主子进程的消费口径一一对应）。
   *
   * info 扩展清单取注册表快照；其余环境 / 产品 / 遥测字段从 workbench 各服务取当前值。
   */
  private async createExtHostInitData(): Promise<Record<string, unknown>> {
    const [
      productService,
      environmentService,
      telemetryService,
      contextService,
      labelService,
      logService,
      loggerService,
      userDataProfilesService,
      defaultLogLevelsService,
    ] = await Promise.all([
      getService(IProductService),
      getService(IBrowserWorkbenchEnvironmentService),
      getService(ITelemetryService),
      getService(IWorkspaceContextService),
      getService(ILabelService),
      getService(ILogService),
      getService(ILoggerService),
      getService(IUserDataProfilesService),
      getService(IDefaultLogLevelsService),
    ]);
    // info 扩展清单：取注册表只读快照，并按本宿主的运行位置过滤——
    // info 宿主类型选择器分派给其它宿主（如 Worker 宿主的 web 扩展）不得进入本宿主，
    // info 否则本宿主会抢答其激活事件，浏览器 bundle 在 Node 环境激活即失败（tsserver 启动报错）
    const allExtensions = await this.readExtensionsSnapshot();
    let hostExtensions = allExtensions;
    try {
      const service = (await getService(IExtensionService)) as ExtensionServiceWithRegistry;
      hostExtensions = filterExtensionsForHost(
        allExtensions,
        this.runningLocation,
        service._runningLocations ?? null
      );
    } catch {
      // info 过滤失败保持全量（宿主仍可用，行为回退旧口径）
      hostExtensions = allExtensions;
    }
    this.extensions = new ExtensionHostExtensions(
      0,
      hostExtensions,
      hostExtensions.map((extension) => extension.identifier)
    );
    const workspace = contextService.getWorkspace();
    const nlsBaseUrl = productService.extensionsGallery?.nlsBaseUrl;
    let nlsUrlWithDetails: URI | undefined;
    if (nlsBaseUrl && productService.commit && !Language.isDefaultVariant()) {
      nlsUrlWithDetails = URI.joinPath(
        URI.parse(nlsBaseUrl),
        productService.commit,
        productService.version,
        Language.value()
      );
    }
    return {
      commit: productService.commit,
      version: productService.version,
      quality: productService.quality,
      date: productService.date,
      parentPid: 0,
      environment: {
        isExtensionDevelopmentDebug: environmentService.debugRenderer,
        appName: productService.nameLong,
        appHost: productService.embedderIdentifier ?? (isWeb ? 'web' : 'desktop'),
        appUriScheme: productService.urlProtocol,
        appLanguage: language,
        isExtensionTelemetryLoggingOnly: isLoggingOnly(productService, environmentService),
        isPortable: false,
        extensionDevelopmentLocationURI: environmentService.extensionDevelopmentLocationURI,
        extensionTestsLocationURI: environmentService.extensionTestsLocationURI,
        globalStorageHome: userDataProfilesService.defaultProfile.globalStorageHome,
        workspaceStorageHome: environmentService.workspaceStorageHome,
        extensionLogLevel: defaultLogLevelsService.defaultLogLevels.extensions,
        isSessionsWindow: environmentService.isSessionsWindow,
      },
      workspace:
        contextService.getWorkbenchState() === WorkbenchState.EMPTY
          ? undefined
          : {
              configuration: workspace.configuration ?? undefined,
              id: workspace.id,
              name: labelService.getWorkspaceLabel(workspace),
              transient: workspace.transient,
            },
      consoleForward: {
        includeStack: false,
        logNative: environmentService.debugRenderer,
      },
      extensions: this.extensions.toSnapshot(),
      nlsBaseUrl: nlsUrlWithDetails,
      telemetryInfo: {
        sessionId: telemetryService.sessionId,
        machineId: telemetryService.machineId,
        sqmId: telemetryService.sqmId,
        devDeviceId: telemetryService.devDeviceId ?? telemetryService.machineId,
        firstSessionDate: telemetryService.firstSessionDate,
        msftInternal: telemetryService.msftInternal,
      },
      remoteExtensionTips: productService.remoteExtensionTips,
      virtualWorkspaceExtensionTips: productService.virtualWorkspaceExtensionTips,
      logLevel: logService.getLevel(),
      loggers: [...loggerService.getRegisteredLoggers()],
      logsLocation: joinPath(environmentService.extHostLogsPath, 'nodeProcess'),
      autoStart:
        this.startup === ExtensionHostStartup.EagerAutoStart ||
        this.startup === ExtensionHostStartup.LazyAutoStart,
      remote: {
        authority: environmentService.remoteAuthority,
        connectionData: null,
        isRemote: false,
      },
      uiKind: isWeb ? UIKind.Web : UIKind.Desktop,
    };
  }

  /** info 进程外宿主暂不支持调试端口 */
  getInspectPort(): undefined {
    return undefined;
  }

  /** info 进程外宿主暂不支持调试端口 */
  async enableInspectPort(): Promise<boolean> {
    return false;
  }

  /** info 无页面内资源需释放 */
  dispose(): void {
    // info 无资源需释放
  }
}

/** info 观测标记（供运行态验证读取注入 / 建链 / 握手状态） */
interface ExtHostNodeProbeState {
  injected: boolean;
  linked: boolean;
  handshaked: boolean;
}

/** info 取（必要时初始化）观测标记 */
function probeState(): ExtHostNodeProbeState {
  const target = window as unknown as { __yunaExtHostNode?: ExtHostNodeProbeState };
  if (!target.__yunaExtHostNode) {
    target.__yunaExtHostNode = { injected: false, linked: false, handshaked: false };
  }
  return target.__yunaExtHostNode;
}

/** info 安装进程外宿主（须在 initialize 之前调用：服务创建时即定型宿主工厂） */
export function installNodeProcessExtHost(): void {
  probeState().injected = true;
  setLocalExtensionHost(
    NodeProcessExtensionHost as unknown as Parameters<typeof setLocalExtensionHost>[0]
  );
}
