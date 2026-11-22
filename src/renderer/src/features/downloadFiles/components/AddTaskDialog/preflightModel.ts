import type { DownloadInputLine } from '../../../../../../shared/lib/download-source-input';
import type { UrlPreflightResult } from '../../../../../../main/utils/aria2/task/urlPreflightTypes';
import { resolveMediaKindFromUrl } from './mediaUrl';
import type {
  LinkPreflightOverride,
  LocalConflictChoice,
} from './submission';

/** 单条直链预检展示状态 */
export interface UrlPreflightEntry {
  /** 行号 */
  line: number;
  /** 下载地址 */
  url: string;
  /** 是否正在预检 */
  loading: boolean;
  /** 预检结果 */
  result: UrlPreflightResult | null;
  /** 预检失败说明 */
  error: string;
  /** 当前最终文件名 */
  filename: string;
  /** 冲突处理选择 */
  action: LocalConflictChoice | null;
}

/** 内部预检状态 */
export interface PreflightState {
  /** 预检结果 */
  result: UrlPreflightResult | null;
  /** 失败说明 */
  error: string;
  /** 是否加载中 */
  loading: boolean;
}

/** 最多预检的地址数 */
export const MAX_PREFLIGHT_TARGETS = 8;

/** 预检防抖时间 */
export const PREFLIGHT_DEBOUNCE_MS = 400;

/**
 * 判断地址是否需要直链预检
 * @param value 下载地址
 * @returns 是否需要预检
 */
export const isPreflightTarget = (value: string): boolean => {
  try {
    const url = new URL(value);
    const http = url.protocol === 'http:' || url.protocol === 'https:';
    return http && resolveMediaKindFromUrl(value) === null;
  } catch {
    return false;
  }
};

/**
 * 构建逐条展示状态
 * @param targets 预检目标
 * @param states 预检状态
 * @param filenames 文件名覆盖
 * @param actions 冲突选择
 * @returns 展示状态
 */
export const buildPreflightEntries = (params: {
  targets: DownloadInputLine[];
  states: Record<string, PreflightState>;
  filenames: Record<string, string>;
  actions: Record<string, LocalConflictChoice>;
}): UrlPreflightEntry[] =>
  params.targets.map((target) => {
    const state = params.states[target.url];
    const result = state?.result ?? null;
    return {
      line: target.line,
      url: target.url,
      loading: state?.loading ?? true,
      result,
      error: state?.error ?? '',
      filename: params.filenames[target.url] ?? result?.finalFilename ?? '',
      action: params.actions[target.url] ?? null,
    };
  });

/**
 * 构建提交覆盖配置
 * @param targets 预检目标
 * @param states 预检状态
 * @param filenames 文件名覆盖
 * @param actions 冲突选择
 * @returns 覆盖配置
 */
export const buildPreflightOverrides = (params: {
  targets: DownloadInputLine[];
  states: Record<string, PreflightState>;
  filenames: Record<string, string>;
  actions: Record<string, LocalConflictChoice>;
}): ReadonlyMap<string, LinkPreflightOverride> => {
  const result = new Map<string, LinkPreflightOverride>();
  for (const target of params.targets) {
    const state = params.states[target.url]?.result;
    if (!state) {
      continue;
    }
    const manualFilename = (params.filenames[target.url] ?? '').trim();
    const action =
      params.actions[target.url] ?? (state.conflict ? 'rename' : null);
    if (action === 'skip') {
      result.set(target.url, { skip: true });
      continue;
    }
    if (state.status !== 'ok' && !manualFilename) {
      continue;
    }
    let filename = manualFilename || state.finalFilename;
    let forceFilename = Boolean(manualFilename);
    if (!manualFilename && state.conflict && action === 'rename') {
      filename = state.conflict.suggestedFilename;
      forceFilename = true;
    }
    if (!filename) {
      continue;
    }
    const override: LinkPreflightOverride = {
      filename,
      ...(forceFilename ? { forceFilename: true } : {}),
    };
    if (action === 'overwrite') {
      override.allowOverwrite = true;
    }
    result.set(target.url, override);
  }
  return result;
};
