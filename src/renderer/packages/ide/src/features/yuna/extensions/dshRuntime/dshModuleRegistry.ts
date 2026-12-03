/**
 * dshModuleRegistry — DSH 客户端 bundle 的模块壳（渲染层）。
 *
 * DSH 生态插件 client bundle 以 `window.__ModuleLoader__.load({id, factory})` 自注册，
 * factory(require) 以 CJS 风格按模块 id 取宿主共享依赖。本模块在 bundle 求值前
 * 安装模块壳与 require 表，使插件 bundle 与宿主共享同一份 React / react-dom /
 * primitives 实现（无重复打包、无多实例 React）。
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

/** DSH bundle 的 load 参数形态 */
interface DshModuleLoadSpec {
  /** 模块 id（bundle 自报） */
  id: string;
  /** CJS 风格工厂：返回模块导出 */
  factory: (require: (moduleId: string) => unknown) => unknown;
}

/** DSH 模块壳形态（window.__ModuleLoader__） */
interface DshModuleLoader {
  /** 注册并立即求值一个插件客户端模块 */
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

/** 已注册的插件客户端模块（id → 导出） */
const dshModules = new Map<string, unknown>();

/** 宿主共享依赖 require 表 */
const sharedModules: Readonly<Record<string, unknown>> = {
  react: React,
  'react/jsx-runtime': { jsx, jsxs, Fragment },
  'react-dom': ReactDOM,
  'react-dom/client': ReactDOMClient,
  // info 平台种子模块：dsh-pet 可选依赖（缺失仅丢图标），此处提供等价实现
  '@deepseek-ai/dsh-client-ui-primitives': dshPrimitivesModule,
  // info 以下模块在当前版本 dsh bundle 中声明但零消费，占位防宿主校验报错
  '@deepseek-ai/dsh-client-ui-settings': {},
  '@deepseek-ai/dsh-client-ui-slots': {},
  '@deepseek-ai/dsh-client-ui-settings-plugins': {},
  '@deepseek-ai/dsh-client-locale': {},
  '@deepseek-ai/dsh-client-connection': {},
};

/** CJS 风格 require：按模块 id 取宿主共享依赖 */
const dshRequire = (moduleId: string): unknown => {
  if (Object.prototype.hasOwnProperty.call(sharedModules, moduleId)) {
    return sharedModules[moduleId];
  }
  throw new Error(`dsh-module-not-found: ${moduleId}`);
};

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
      const exports = spec.factory(dshRequire);
      dshModules.set(id, exports);
    },
  };
}

/**
 * 读取已注册的 dsh 插件模块导出
 *
 * @param id bundle 自报的模块 id
 * @returns 模块导出；未注册为 undefined
 */
export function getDshPluginModule(id: string): unknown {
  return dshModules.get(id.trim());
}

/**
 * 列出全部已注册的 dsh 插件模块 id（激活差集判定用）
 *
 * @returns 模块 id 列表（注册顺序）
 */
export function listDshPluginModuleIds(): string[] {
  return [...dshModules.keys()];
}

/** 测试用：清空已注册模块（window 壳保留，重装幂等） */
export function resetDshModulesForTest(): void {
  dshModules.clear();
}
