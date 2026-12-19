// info 七期能力设置目录：为 Eval/WebKit/专业工具/下载/预测/Tiny/Spotlight/OVNFS 声明叶子键

import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  PHASE7_DOWNLOADS_BOUNDS,
  PHASE7_EVAL_BOUNDS,
  PHASE7_TINY_BOUNDS,
  type Phase7SettingBound,
} from '../../../../../shared/ide/capabilityPhase7Settings';
import { clampPhase7Int } from '../../../../../shared/ide/capabilityPhase7Normalize';
import type { SettingDefinition } from './settingsRegistryCore';

/** 数值归一：按边界钳制，损坏值回落默认 */
function clampSetting(value: unknown, fallback: number, bound: Phase7SettingBound): number {
  return clampPhase7Int(value, fallback, bound.min, bound.max);
}

/** 七期能力设置叶子键定义 */
export function phase7SettingDefinitions(): readonly SettingDefinition[] {
  // 七期默认值（与共享契约同口径）
  const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS;
  return [
    // info Eval 沙箱（默认关闭；语言与资源限额保守）
    { id: 'phase7.eval.enabled', type: 'boolean', default: defaults.eval.enabled, description: 'Eval 沙箱开关' },
    {
      id: 'phase7.eval.language',
      type: 'enum',
      default: defaults.eval.language,
      enumValues: ['js', 'python'],
      description: 'Eval 会话语言',
    },
    {
      id: 'phase7.eval.perCellTimeoutMs',
      type: 'number',
      default: defaults.eval.perCellTimeoutMs,
      description: 'Eval 单单元格超时（毫秒）',
      normalize: (value) =>
        clampSetting(value, defaults.eval.perCellTimeoutMs, PHASE7_EVAL_BOUNDS.perCellTimeoutMs),
    },
    {
      id: 'phase7.eval.totalBudgetMs',
      type: 'number',
      default: defaults.eval.totalBudgetMs,
      description: 'Eval 会话总预算（毫秒）',
      normalize: (value) =>
        clampSetting(value, defaults.eval.totalBudgetMs, PHASE7_EVAL_BOUNDS.totalBudgetMs),
    },
    {
      id: 'phase7.eval.maxCells',
      type: 'number',
      default: defaults.eval.maxCells,
      description: 'Eval 最大单元格数量',
      normalize: (value) => clampSetting(value, defaults.eval.maxCells, PHASE7_EVAL_BOUNDS.maxCells),
    },
    {
      id: 'phase7.eval.maxToolCalls',
      type: 'number',
      default: defaults.eval.maxToolCalls,
      description: 'Eval 最大工具调用总数',
      normalize: (value) =>
        clampSetting(value, defaults.eval.maxToolCalls, PHASE7_EVAL_BOUNDS.maxToolCalls),
    },
    {
      id: 'phase7.eval.memoryLimitBytes',
      type: 'number',
      default: defaults.eval.memoryLimitBytes,
      description: 'Eval JS 内存上限（字节）',
      normalize: (value) =>
        clampSetting(value, defaults.eval.memoryLimitBytes, PHASE7_EVAL_BOUNDS.memoryLimitBytes),
    },
    // info WebKit 安装与更新（默认仅手动，不自动降级）
    {
      id: 'phase7.webkit.installPolicy',
      type: 'enum',
      default: defaults.webkit.installPolicy,
      enumValues: ['manual', 'on-demand'],
      description: 'WebKit 安装策略（手动 / 按需）',
    },
    {
      id: 'phase7.webkit.updatePolicy',
      type: 'enum',
      default: defaults.webkit.updatePolicy,
      enumValues: ['manual', 'notify', 'auto'],
      description: 'WebKit 更新策略（手动 / 提示 / 自动）',
    },
    {
      id: 'phase7.webkit.allowDowngrade',
      type: 'boolean',
      default: defaults.webkit.allowDowngrade,
      description: 'WebKit 允许降级安装',
    },
    // info 专业工具（默认关闭）
    {
      id: 'phase7.proTools.enabled',
      type: 'boolean',
      default: defaults.proTools.enabled,
      description: '专业工具总开关',
    },
    // info 下载限额（默认 1 GiB / 3 并发 / 5 分钟）
    {
      id: 'phase7.downloads.maxBytes',
      type: 'number',
      default: defaults.downloads.maxBytes,
      description: '下载单文件大小上限（字节）',
      normalize: (value) =>
        clampSetting(value, defaults.downloads.maxBytes, PHASE7_DOWNLOADS_BOUNDS.maxBytes),
    },
    {
      id: 'phase7.downloads.concurrency',
      type: 'number',
      default: defaults.downloads.concurrency,
      description: '下载并发数',
      normalize: (value) =>
        clampSetting(value, defaults.downloads.concurrency, PHASE7_DOWNLOADS_BOUNDS.concurrency),
    },
    {
      id: 'phase7.downloads.timeoutMs',
      type: 'number',
      default: defaults.downloads.timeoutMs,
      description: '下载超时（毫秒）',
      normalize: (value) =>
        clampSetting(value, defaults.downloads.timeoutMs, PHASE7_DOWNLOADS_BOUNDS.timeoutMs),
    },
    // info 本地预测（默认关闭；引擎 auto 按平台解析）
    {
      id: 'phase7.predict.enabled',
      type: 'boolean',
      default: defaults.predict.enabled,
      description: '本地预测开关',
    },
    {
      id: 'phase7.predict.engine',
      type: 'enum',
      default: defaults.predict.engine,
      enumValues: ['auto', 'ngram', 'smollm', 'apple'],
      description: '预测引擎（auto / ngram / smollm / apple）',
    },
    // info Tiny 模型缓存与网络（默认禁止下载）
    {
      id: 'phase7.tiny.cacheMaxBytes',
      type: 'number',
      default: defaults.tiny.cacheMaxBytes,
      description: 'Tiny 模型缓存上限（字节）',
      normalize: (value) =>
        clampSetting(value, defaults.tiny.cacheMaxBytes, PHASE7_TINY_BOUNDS.cacheMaxBytes),
    },
    {
      id: 'phase7.tiny.networkEnabled',
      type: 'boolean',
      default: defaults.tiny.networkEnabled,
      description: 'Tiny 模型允许网络下载',
    },
    // info Spotlight（默认关闭）
    {
      id: 'phase7.spotlight.enabled',
      type: 'boolean',
      default: defaults.spotlight.enabled,
      description: 'Spotlight 本地检索排序开关',
    },
    // info OVNFS（默认关闭并沿用 worktree 后端）
    {
      id: 'phase7.ovnfs.enabled',
      type: 'boolean',
      default: defaults.ovnfs.enabled,
      description: 'OVNFS 虚拟工作区开关',
    },
    {
      id: 'phase7.ovnfs.backend',
      type: 'enum',
      default: defaults.ovnfs.backend,
      enumValues: ['worktree', 'ovnfs'],
      description: '任务隔离后端（worktree / ovnfs）',
    },
  ];
}
