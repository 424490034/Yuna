/**
 * dshScriptRealm — script 隔离域包的独立脚本执行环境（渲染层，U-isolation script 域）。
 *
 * 官方语义（dsh-client-script-realm-iframe 等价同步）：
 *   - hidden 同源 iframe（无 sandbox 属性 → 继承页面 origin，父可触达 contentWindow）
 *   - bundle 源码经 <script src=blobUrl> 在 iframe 文档内执行（官方 execute 同构）
 *   - 求值只做 factory 注册（官方 lazy CJS）；注册面经共享 __ModuleLoader__ 绑定
 *     回宿主注册表（官方 expose(bindings) 等价：只读、不可配置、不可写）
 *   - factory 闭包留在 iframe realm（全局污染/原型改造被隔离）；物化仍由宿主
 *     激活链统一执行（官方 ClientModuleSystem.materialize 同构：页面 realm 调
 *     iframe 产出的 factory）
 *
 * 宿主差异（已记录审计文档）：iframe 创建/执行失败回退主页面求值——官方
 * 「unavailable iframe provider never falls back to Main」不回退；宿主按功能
 * 正常性优先原则降级并告警。
 */

import { installDshModuleLoader } from './dshModuleRegistry';

/** DSH 模块壳形态（与 dshModuleRegistry 同形；此处避免循环依赖只取 load 面） */
interface DshModuleLoaderBinding {
  /** 注册一个插件客户端模块（官方图语义：仅注册不立即求值） */
  load: (spec: unknown) => void;
}

/** realm 执行结果 */
export interface DshScriptRealmHandle {
  /** 是否执行成功（注册面已就绪） */
  ok: boolean;
  /** 资源回收（iframe + blob URL；插件注销时调用） */
  dispose?: () => void;
  /** 失败原因 */
  error?: string;
}

/** 包 id → 存活 realm（iframe + blob URL；重复执行先回收旧域） */
const realmsByPackage = new Map<string, { frame: HTMLIFrameElement; blobUrl?: string }>();

/** 缺省执行器：iframe 文档内追加 <script src=url>，load/error 事件收敛 Promise（官方同构） */
const defaultScriptInjector = (frameWindow: Window, scriptUrl: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const doc = frameWindow.document;
    const element = doc.createElement('script');
    element.async = true;
    element.src = scriptUrl;
    element.addEventListener('load', () => resolve(), { once: true });
    element.addEventListener(
      'error',
      () => reject(new Error(`realm script load failed: ${scriptUrl}`)),
      { once: true },
    );
    doc.head.append(element);
  });

/**
 * 可注入执行器（测试缝；与 pluginClientLoader 的 fetcher/evaluator 注入缝同风格）
 *
 * jsdom 不执行 iframe 内外链脚本，测试注入受控执行器模拟 bundle 注册行为，
 * 生产实现不被测试妥协。
 */
export type DshRealmScriptInjector = (frameWindow: Window, scriptUrl: string) => Promise<void>;

/** 当前执行器（测试可替换） */
let scriptInjector: DshRealmScriptInjector | null = null;

/**
 * 替换 realm 脚本执行器（测试用）
 *
 * @param injector 执行器；null 恢复缺省
 */
export function configureDshRealmScriptInjector(injector: DshRealmScriptInjector | null): void {
  scriptInjector = injector;
}

/**
 * 在独立 script realm 内执行插件 bundle 源码
 *
 * @param packageId 插件包 id（realm 归属与回收键）
 * @param source bundle 源码文本（combo 预取或单文件端点拉取）
 * @returns 执行结果；成功时带 dispose
 */
export async function executeDshScriptRealm(packageId: string, source: string): Promise<DshScriptRealmHandle> {
  if (typeof document === 'undefined') {
    return { ok: false, error: 'realm-no-document' };
  }
  // info 重复执行先回收旧域（幂等，与激活层先回收旧贡献同口径）
  disposeDshScriptRealm(packageId);
  const frame = document.createElement('iframe');
  // info 官方 create：hidden + tabIndex -1 + aria-hidden + name/title/data-realm 标注
  frame.hidden = true;
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.name = `dsh-realm-${packageId}`;
  frame.title = frame.name;
  frame.dataset.realm = packageId;
  document.body.append(frame);
  const frameWindow = frame.contentWindow;
  const frameDocument = frame.contentDocument;
  if (!frameWindow || !frameDocument) {
    frame.remove();
    return { ok: false, error: 'realm-frame-unavailable' };
  }
  // info 共享注册面：宿主壳先就绪，再把同一 loader 对象绑进 iframe window
  //      （官方 expose 只读绑定等价）——bundle 的 window.__ModuleLoader__.load
  //      直接落到宿主 pendingFactories，物化与差集检测沿用宿主激活链
  installDshModuleLoader();
  const loader: DshModuleLoaderBinding | undefined = window.__ModuleLoader__;
  try {
    Object.defineProperty(frameWindow, '__ModuleLoader__', {
      value: loader,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  } catch {
    // info 个别实现 Window 属性不可 defineProperty：退化为可写 expando（仍可用）
    (frameWindow as unknown as Record<string, unknown>)['__ModuleLoader__'] = loader;
  }
  if (!loader) {
    // info 壳安装后 loader 仍缺位（异常环境）：清理 frame 后失败返回
    frame.remove();
    return { ok: false, error: 'realm-loader-unavailable' };
  }
  const blob = new Blob([source], { type: 'text/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  try {
    const injector = scriptInjector ?? defaultScriptInjector;
    await injector(frameWindow, blobUrl);
    realmsByPackage.set(packageId, { frame, blobUrl });
    return {
      ok: true,
      dispose: () => {
        disposeDshScriptRealm(packageId);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(blobUrl);
    frame.remove();
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 回收某包的 script realm（iframe + blob URL）
 *
 * @param packageId 插件包 id
 * @returns 是否确有 realm 被回收
 */
export function disposeDshScriptRealm(packageId: string): boolean {
  const realm = realmsByPackage.get(packageId);
  if (!realm) {
    return false;
  }
  realmsByPackage.delete(packageId);
  if (realm.blobUrl) {
    URL.revokeObjectURL(realm.blobUrl);
  }
  realm.frame.remove();
  return true;
}

/** 测试用：回收全部 realm */
export function disposeAllDshScriptRealmsForTest(): void {
  for (const packageId of [...realmsByPackage.keys()]) {
    disposeDshScriptRealm(packageId);
  }
}
