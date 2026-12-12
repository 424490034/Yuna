/**
 * dshModuleRegistry — DSH 客户端 bundle 的模块壳（渲染层）。
 *
 * 保持一致官方 __DSH_BOOT__ 模块图语义（块2）：宿主先收全模块图，再统一求值——
 * `window.__ModuleLoader__.load({id, factory})` 仅注册 factory（不立即求值），
 * 调用方在 bundle 源码求值完毕后调用 `evaluateDshModuleGraph()` 统一求值。
 * 图内 require 解析顺序：宿主共享依赖 → 图内已求值模块 → 图内待求值模块
 * （按需递归求值，循环依赖按 CJS 语义返回未完成引用）。这使插件 bundle
 * 可以 require 其他模块（官方 client 模块、其他插件模块）而不受注册顺序约束。
 *
 * 口径：
 *   - 安装幂等：已有 __ModuleLoader__ 时不覆盖
 *   - require 未知名抛错（插件侧以 try/catch 降级，例如可选 primitives）
 *   - dsh.client.inject 声明的 dsh-client-* 模块当前版本 bundle 零消费，注册空模块占位
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { jsx, jsxs, Fragment } from 'react/jsx-runtime';

import { dshPrimitivesModule } from './dshPrimitives';
import * as dshClientStoreModule from './dshClientStoreBridge';

/** DSH bundle 的 load 参数形态 */
interface DshModuleLoadSpec {
  /** 模块 id（bundle 自报） */
  id: string;
  /** CJS 风格工厂：返回模块导出 */
  factory: (require: (moduleId: string) => unknown) => unknown;
}

/** DSH 模块壳形态（window.__ModuleLoader__） */
interface DshModuleLoader {
  /** 注册一个插件客户端模块（官方图语义：仅注册不立即求值） */
  load: (spec: DshModuleLoadSpec) => void;
}

/** declare window 扩展 */
declare global {
  interface Window {
    /** DSH 客户端模块壳（bundle 求值前必须存在） */
    __ModuleLoader__?: DshModuleLoader;
    /** 渲染层诊断全局（dsh bundle 注册状态实机排查用） */
    __yunaPluginClientDebug?: {
      /** dsh 模块注册表（id → 导出） */
      dshModules: Map<string, unknown>;
      /** dsh 激活记录（插件 id → 最近一次激活结果） */
      activations?: Map<string, { ok: boolean; error?: string; registeredSlots: string[] }>;
    };
  }
}

/** 已求值的插件客户端模块（id → 导出；求值期间预置部分导出 holder 作循环依赖引用） */
const dshModules = new Map<string, unknown>();

/** 待求值的模块图（id → factory，注册顺序保持） */
const pendingFactories = new Map<string, DshModuleLoadSpec['factory']>();

/** 宿主共享依赖 require 表（声明面固定 + 插件 inject 占位运行期扩充） */
const sharedModules: Record<string, unknown> = {
  react: React,
  'react/jsx-runtime': { jsx, jsxs, Fragment },
  'react-dom': ReactDOM,
  'react-dom/client': ReactDOMClient,
  // info 平台种子模块：dsh-pet 可选依赖（缺失仅丢图标），此处提供等价实现
  '@deepseek-ai/dsh-client-ui-primitives': dshPrimitivesModule,
  // info 官方快照 store 引擎的宿主等价实现（官方包不在渲染层依赖树；
  //      发现页等 client bundle 经模块图 require，契约面见 dshClientStoreBridge）
  '@deepseek-ai/dsh-client-store': dshClientStoreModule,
  // info 以下模块在当前版本 dsh bundle 中声明但零消费，占位防宿主校验报错
  '@deepseek-ai/dsh-client-ui-settings': {},
  '@deepseek-ai/dsh-client-ui-slots': {},
  '@deepseek-ai/dsh-client-ui-settings-plugins': {},
  '@deepseek-ai/dsh-client-locale': {},
  '@deepseek-ai/dsh-client-connection': {},
};

/** CJS 风格 require：共享依赖 → 图内模块（按需递归求值，循环依赖返回未完成引用） */
const dshRequire = (moduleId: string): unknown => {
  if (Object.prototype.hasOwnProperty.call(sharedModules, moduleId)) {
    return sharedModules[moduleId];
  }
  // info 官方 external 允许 <pkg>/client 子路径请求（U7）：共享表按裸名登记时子路径归一重查
  if (moduleId.endsWith('/client')) {
    const bare = moduleId.slice(0, -'/client'.length);
    if (Object.prototype.hasOwnProperty.call(sharedModules, bare)) {
      return sharedModules[bare];
    }
  }
  if (dshModules.has(moduleId)) {
    return dshModules.get(moduleId);
  }
  const factory = pendingFactories.get(moduleId);
  if (factory) {
    evaluateModule(moduleId, factory);
    return dshModules.get(moduleId);
  }
  throw new Error(`dsh-module-not-found: ${moduleId}`);
};

/** 求值单个模块（CJS 循环依赖语义：求值前预置部分导出 holder，进行中的 require 返回同一引用） */
function evaluateModule(id: string, factory: DshModuleLoadSpec['factory']): void {
  if (dshModules.has(id)) {
    return;
  }
  // info 预置部分导出 holder：循环依赖时对端 require 拿到同一引用（求值完成后填充）
  const holder: Record<string, unknown> = {};
  dshModules.set(id, holder);
  try {
    const exports = factory(dshRequire);
    if (exports !== null && typeof exports === 'object') {
      Object.assign(holder, exports);
    } else if (exports !== undefined) {
      holder.default = exports;
    }
  } catch (error) {
    // info 求值失败：撤回 holder（激活层差集自然跳过该模块），错误上抛给图求值统计
    dshModules.delete(id);
    throw error;
  }
}

/** 图变化监听（pluginEvents 流等宿主观察者） */
type DshModuleGraphListener = () => void;

/** 图变化监听表 */
const graphListeners = new Set<DshModuleGraphListener>();

/**
 * 订阅模块图变化（注册新 factory、统一求值结束、测试重置时触发）
 *
 * @param listener 监听回调
 * @returns 退订函数
 */
export function onDshModuleGraphChanged(listener: DshModuleGraphListener): () => void {
  graphListeners.add(listener);
  return () => {
    graphListeners.delete(listener);
  };
}

/** 通知一次图变化（同步扇出；观察者抛错不阻断其余监听） */
function notifyGraphChanged(): void {
  for (const listener of [...graphListeners]) {
    try {
      listener();
    } catch (error) {
      console.warn('[dsh-modules] 图变化监听抛错', error);
    }
  }
}

/**
 * 安装 DSH 模块壳（幂等；bundle 求值前调用）
 */
export function installDshModuleLoader(): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (window.__ModuleLoader__) {
    return;
  }
  // info 诊断全局：实机 CDP 排查 dsh bundle 注册状态用（不影响业务逻辑）
  window.__yunaPluginClientDebug = { dshModules };
  window.__ModuleLoader__ = {
    load: (spec) => {
      const id = typeof spec?.id === 'string' ? spec.id.trim() : '';
      if (!id || typeof spec.factory !== 'function') {
        // info 非法 load 调用直接抛错：插件缺陷应显式暴露而非静默吞掉
        throw new Error('dsh-module-load-invalid');
      }
      pendingFactories.set(id, spec.factory);
      notifyGraphChanged();
    },
  };
}

/**
 * 按插件声明注册官方 client 模块占位（U7：dsh.client.inject/external 消费）
 *
 * 官方契约：dsh.client.inject 是包名依赖边（informational package-name dependencies），
 * external 是精确模块表请求（可含 <pkg>/client 子路径）。宿主按声明把官方模块排入
 * 共享依赖表：已有宿主等价实现的直取（primitives/store），其余注册空占位——bundle
 * 的 require 不再因「声明的官方模块」抛 dsh-module-not-found（未声明的仍抛，保持诊断面）。
 *
 * @param packageNames 包名清单（裸名或 <pkg>/client 子路径）
 */
export function registerDshPlaceholderModules(packageNames: readonly string[]): void {
  for (const raw of packageNames) {
    if (typeof raw !== 'string') {
      continue;
    }
    // info 裸名与 <pkg>/client 子路径两种形态都归一到裸名键
    const name = raw.trim().replace(/\/client$/, '');
    if (!name || sharedModules[name] !== undefined) {
      continue;
    }
    sharedModules[name] = {};
  }
}

/**
 * 统一求值当前模块图（官方 __DSH_BOOT__ 语义：图收齐后按注册序求值）
 *
 * 幂等：已求值模块不重跑；求值失败的模块不登记导出（激活层差集判定自然跳过）。
 *
 * @returns 求值失败的模块（id + 原因），失败不阻断其余模块
 */
export function evaluateDshModuleGraph(): Array<{ id: string; reason: string }> {
  const failures: Array<{ id: string; reason: string }> = [];
  for (const [id, factory] of [...pendingFactories.entries()]) {
    pendingFactories.delete(id);
    try {
      evaluateModule(id, factory);
    } catch (error) {
      // info 单模块失败不阻断其余模块（缺依赖等插件缺陷，激活层按差集跳过）
      failures.push({ id, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  notifyGraphChanged();
  return failures;
}

/**
 * 读取已求值的 dsh 插件模块导出
 *
 * @param id bundle 自报的模块 id
 * @returns 模块导出；未求值为 undefined
 */
export function getDshPluginModule(id: string): unknown {
  return dshModules.get(id.trim());
}

/**
 * 列出全部已求值的 dsh 插件模块 id（激活差集判定用）
 *
 * @returns 模块 id 列表（求值顺序）
 */
export function listDshPluginModuleIds(): string[] {
  return [...dshModules.keys()];
}

/**
 * 列出待求值的模块 id（注册顺序；诊断用）
 *
 * @returns 模块 id 列表
 */
export function listPendingDshModuleIds(): string[] {
  return [...pendingFactories.keys()];
}

/** 测试用：清空全部模块状态（window 壳保留，重装幂等） */
export function resetDshModulesForTest(): void {
  dshModules.clear();
  pendingFactories.clear();
  notifyGraphChanged();
}
