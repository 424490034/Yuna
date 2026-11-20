/**
 * 七期设置渲染端目录：沙箱、WebKit 与专业工具分区，并合并其余分区。
 */

import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  PHASE7_EVAL_BOUNDS,
} from '../../../shared/ide/capabilityPhase7Settings';
import type { Phase7SettingsSection } from './phase7SettingsModel';
import {
  booleanField,
  enumField,
  numberField,
} from './phase7SettingsFieldBuilders';
import { PHASE7_RUNTIME_SECTIONS } from './phase7SettingsCatalogRuntime';

/** Eval 语言选项 */
const EVAL_LANGUAGE_OPTIONS = [
  { value: 'js', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
] as const;

/** WebKit 安装策略选项 */
const WEBKIT_INSTALL_OPTIONS = [
  { value: 'manual', label: '手动' },
  { value: 'on-demand', label: '按需' },
] as const;

/** WebKit 更新策略选项 */
const WEBKIT_UPDATE_OPTIONS = [
  { value: 'manual', label: '手动' },
  { value: 'notify', label: '提示' },
  { value: 'auto', label: '自动' },
] as const;

/** 默认设置引用 */
const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS;

/** Eval 分区 */
const EVAL_SECTION: Phase7SettingsSection = {
  key: 'eval',
  label: 'Eval 沙箱',
  description: '在受控沙箱中执行 JavaScript / Python 代码',
  fields: [
    booleanField({
      section: 'eval',
      name: 'enabled',
      label: '启用 Eval',
      description: '开启 Eval 沙箱能力',
      defaultValue: defaults.eval.enabled,
    }),
    enumField({
      section: 'eval',
      name: 'language',
      label: '会话语言',
      description: 'Eval 会话使用的脚本语言',
      defaultValue: defaults.eval.language,
      options: EVAL_LANGUAGE_OPTIONS,
    }),
    numberField({
      section: 'eval',
      name: 'perCellTimeoutMs',
      label: '单单元格超时',
      description: '单个单元格允许执行的最长时间',
      defaultValue: defaults.eval.perCellTimeoutMs,
      bound: PHASE7_EVAL_BOUNDS.perCellTimeoutMs,
      unit: 'ms',
    }),
    numberField({
      section: 'eval',
      name: 'totalBudgetMs',
      label: '会话总预算',
      description: '单次 Eval 会话的总执行预算',
      defaultValue: defaults.eval.totalBudgetMs,
      bound: PHASE7_EVAL_BOUNDS.totalBudgetMs,
      unit: 'ms',
    }),
    numberField({
      section: 'eval',
      name: 'maxCells',
      label: '最大单元格数量',
      description: '单次会话允许的单元格上限',
      defaultValue: defaults.eval.maxCells,
      bound: PHASE7_EVAL_BOUNDS.maxCells,
      unit: '个',
    }),
    numberField({
      section: 'eval',
      name: 'maxToolCalls',
      label: '最大工具调用总数',
      description: 'Eval 会话允许的工具调用上限',
      defaultValue: defaults.eval.maxToolCalls,
      bound: PHASE7_EVAL_BOUNDS.maxToolCalls,
      unit: '次',
    }),
    numberField({
      section: 'eval',
      name: 'memoryLimitBytes',
      label: 'JS 内存上限',
      description: 'Eval 沙箱允许占用的最大内存',
      defaultValue: defaults.eval.memoryLimitBytes,
      bound: PHASE7_EVAL_BOUNDS.memoryLimitBytes,
      unit: 'bytes',
    }),
  ],
};

/** WebKit 分区 */
const WEBKIT_SECTION: Phase7SettingsSection = {
  key: 'webkit',
  label: 'WebKit',
  description: 'WebKit 运行时的安装与更新策略',
  fields: [
    enumField({
      section: 'webkit',
      name: 'installPolicy',
      label: '安装策略',
      description: 'WebKit 运行时的安装触发方式',
      defaultValue: defaults.webkit.installPolicy,
      options: WEBKIT_INSTALL_OPTIONS,
    }),
    enumField({
      section: 'webkit',
      name: 'updatePolicy',
      label: '更新策略',
      description: 'WebKit 运行时的更新触发方式',
      defaultValue: defaults.webkit.updatePolicy,
      options: WEBKIT_UPDATE_OPTIONS,
    }),
    booleanField({
      section: 'webkit',
      name: 'allowDowngrade',
      label: '允许降级',
      description: '是否允许安装更低版本的 WebKit',
      defaultValue: defaults.webkit.allowDowngrade,
    }),
  ],
};

/** 专业工具分区 */
const PRO_TOOLS_SECTION: Phase7SettingsSection = {
  key: 'proTools',
  label: '专业工具',
  description: '专业工具能力的总开关',
  fields: [
    booleanField({
      section: 'proTools',
      name: 'enabled',
      label: '启用专业工具',
      description: '开启专业工具能力',
      defaultValue: defaults.proTools.enabled,
    }),
  ],
};

/** 渲染端七期设置分区目录 */
export const PHASE7_RENDERER_SECTIONS: readonly Phase7SettingsSection[] = [
  EVAL_SECTION,
  WEBKIT_SECTION,
  PRO_TOOLS_SECTION,
  ...PHASE7_RUNTIME_SECTIONS,
];
