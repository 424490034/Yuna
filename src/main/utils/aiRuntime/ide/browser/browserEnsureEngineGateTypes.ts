// info 开窗入口引擎门禁类型：失败结构、门禁接口与输入声明
// info 输入可携带 WebKit 本地安装钩子，缺省时保持原有探测门禁行为

import type {
  BrowserEngineKind,
  BrowserEngineProbeInputs,
} from './browserEngineCapabilityCore';
import type { WebkitEnsureInstallOptions } from './browserWebkitEnsureInstallCore';

/** 开窗入口失败结果（结构兼容开窗结果，避免反向依赖） */
export interface EnsureEngineFailure {
  /** 固定为失败 */
  ok: false;
  /** 未新建窗口 */
  opened: false;
  /** 无可用 webview */
  hasWebview: false;
  /** 错误码 */
  error: string;
  /** 选中的引擎 */
  engine?: BrowserEngineKind;
  /** 用户可见说明 */
  engineExplanation?: string;
}

/** 开窗入口引擎门禁 */
export interface BrowserEnsureEngineGate {
  /** 阻止开窗时的失败结果 */
  failure?: EnsureEngineFailure;
  /** 把引擎信息写入开窗结果 */
  decorate<T extends object>(
    result: T,
  ): T & { engine?: BrowserEngineKind; engineExplanation?: string };
}

/** 开窗入口引擎门禁输入 */
export interface BrowserEnsureEngineGateInput {
  /** 调用方请求的引擎 */
  engine?: BrowserEngineKind;
  /** 是否允许显式回退 */
  allowFallback?: boolean;
  /** 可选探测输入覆盖 */
  probeInputs?: BrowserEngineProbeInputs;
  /** 可选回退顺序覆盖 */
  fallbackOrder?: readonly BrowserEngineKind[];
  /** WebKit 显式本地安装钩子（缺省不安装、不下载） */
  webkitInstall?: WebkitEnsureInstallOptions;
}
