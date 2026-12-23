/**
 * 七期设置渲染端目录：下载、预测、Tiny、Spotlight 与 OVNFS 分区。
 */

import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  PHASE7_DOWNLOADS_BOUNDS,
  PHASE7_TINY_BOUNDS,
} from '../../../shared/ide/capabilityPhase7Settings';
import type { Phase7SettingsSection } from './phase7SettingsModel';
import {
  booleanField,
  enumField,
  numberField,
} from './phase7SettingsFieldBuilders';

/** 预测引擎选项 */
const PREDICT_ENGINE_OPTIONS = [
  { value: 'auto', label: '自动' },
  { value: 'ngram', label: 'N-gram' },
  { value: 'smollm', label: 'SmolLM' },
  { value: 'apple', label: 'Apple' },
] as const;

/** OVNFS 后端选项 */
const OVNFS_BACKEND_OPTIONS = [
  { value: 'worktree', label: 'Worktree' },
  { value: 'ovnfs', label: 'OVNFS' },
] as const;

/** 默认设置引用 */
const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS;

/** 下载分区 */
const DOWNLOADS_SECTION: Phase7SettingsSection = {
  key: 'downloads',
  label: '下载',
  description: '下载大小、并发与超时限制',
  fields: [
    numberField({
      section: 'downloads',
      name: 'maxBytes',
      label: '单文件大小上限',
      description: '单个下载文件允许的最大体积',
      defaultValue: defaults.downloads.maxBytes,
      bound: PHASE7_DOWNLOADS_BOUNDS.maxBytes,
      unit: 'bytes',
    }),
    numberField({
      section: 'downloads',
      name: 'concurrency',
      label: '并发数',
      description: '同时进行的下载任务数量',
      defaultValue: defaults.downloads.concurrency,
      bound: PHASE7_DOWNLOADS_BOUNDS.concurrency,
      unit: '个',
    }),
    numberField({
      section: 'downloads',
      name: 'timeoutMs',
      label: '下载超时',
      description: '单个下载任务允许的最长时间',
      defaultValue: defaults.downloads.timeoutMs,
      bound: PHASE7_DOWNLOADS_BOUNDS.timeoutMs,
      unit: 'ms',
    }),
  ],
};

/** 本地预测分区 */
const PREDICT_SECTION: Phase7SettingsSection = {
  key: 'predict',
  label: '本地预测',
  description: '编辑器内的本地补全预测',
  fields: [
    booleanField({
      section: 'predict',
      name: 'enabled',
      label: '启用本地预测',
      description: '开启本地补全预测',
      defaultValue: defaults.predict.enabled,
    }),
    enumField({
      section: 'predict',
      name: 'engine',
      label: '预测引擎',
      description: '本地预测使用的推理引擎',
      defaultValue: defaults.predict.engine,
      options: PREDICT_ENGINE_OPTIONS,
    }),
  ],
};

/** Tiny 模型分区 */
const TINY_SECTION: Phase7SettingsSection = {
  key: 'tiny',
  label: 'Tiny 模型',
  description: '小型模型缓存与网络访问',
  fields: [
    numberField({
      section: 'tiny',
      name: 'cacheMaxBytes',
      label: '缓存大小上限',
      description: 'Tiny 模型缓存允许占用的最大空间',
      defaultValue: defaults.tiny.cacheMaxBytes,
      bound: PHASE7_TINY_BOUNDS.cacheMaxBytes,
      unit: 'bytes',
    }),
    booleanField({
      section: 'tiny',
      name: 'networkEnabled',
      label: '允许网络下载',
      description: '是否允许从网络下载 Tiny 模型',
      defaultValue: defaults.tiny.networkEnabled,
    }),
  ],
};

/** Spotlight 分区 */
const SPOTLIGHT_SECTION: Phase7SettingsSection = {
  key: 'spotlight',
  label: 'Spotlight',
  description: '本地检索排序能力',
  fields: [
    booleanField({
      section: 'spotlight',
      name: 'enabled',
      label: '启用 Spotlight',
      description: '开启本地检索排序',
      defaultValue: defaults.spotlight.enabled,
    }),
  ],
};

/** OVNFS 分区 */
const OVNFS_SECTION: Phase7SettingsSection = {
  key: 'ovnfs',
  label: 'OVNFS',
  description: '任务隔离后端选择',
  fields: [
    booleanField({
      section: 'ovnfs',
      name: 'enabled',
      label: '启用 OVNFS',
      description: '开启 OVNFS 虚拟工作区',
      defaultValue: defaults.ovnfs.enabled,
    }),
    enumField({
      section: 'ovnfs',
      name: 'backend',
      label: '隔离后端',
      description: '任务隔离使用的后端实现',
      defaultValue: defaults.ovnfs.backend,
      options: OVNFS_BACKEND_OPTIONS,
    }),
  ],
};

/** 运行时类分区目录 */
export const PHASE7_RUNTIME_SECTIONS: readonly Phase7SettingsSection[] = [
  DOWNLOADS_SECTION,
  PREDICT_SECTION,
  TINY_SECTION,
  SPOTLIGHT_SECTION,
  OVNFS_SECTION,
];
