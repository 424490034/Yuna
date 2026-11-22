import type { DownloadInputLine } from '../../../../../../shared/lib/download-source-input';

/** 预检冲突处理选择 */
export type LocalConflictChoice = 'rename' | 'overwrite' | 'skip';

/** 预检结果覆盖配置 */
export interface LinkPreflightOverride {
  /** 最终文件名 */
  filename?: string;
  /** 是否强制覆盖表单已有文件名 */
  forceFilename?: boolean;
  /** 是否覆盖同名文件 */
  allowOverwrite?: boolean;
  /** 是否跳过提交 */
  skip?: boolean;
}

/** 单行提交请求体 */
export interface LinkSubmissionRequest {
  /** 行号 */
  line: number;
  /** 下载地址 */
  url: string;
  /** aria2 镜像地址，始终只含当前行 */
  uris: string[];
  /** 输出文件名 */
  outs?: string[];
  /** 请求选项 */
  options: Record<string, string | string[]>;
}

/** 链接提交计划 */
export interface LinkSubmissionPlan {
  /** 逐行请求 */
  requests: LinkSubmissionRequest[];
  /** 与队列重复而跳过的地址 */
  skippedDuplicates: string[];
}

/** 链接请求选项 */
export interface LinkRequestOptions {
  /** 保存目录 */
  dir?: string;
  /** 连接数 */
  split?: number;
  /** User-Agent */
  userAgent?: string;
  /** Referer */
  referer?: string;
  /** 代理 */
  allProxy?: string;
  /** Cookie */
  cookie?: string;
  /** 自定义请求头 */
  headers?: string[];
  /** Authorization */
  authorization?: string;
}

/** 构建链接提交计划的参数 */
export interface BuildLinkPlanParams {
  /** 逐行分析结果 */
  lines: DownloadInputLine[];
  /** 队列中已有的地址 */
  activeUris: Set<string>;
  /** 输出文件名 */
  filename?: string;
  /** 请求选项 */
  options: LinkRequestOptions;
}

/** 单行提交结果 */
export interface LinkSubmissionResult {
  /** 行号 */
  line: number;
  /** 下载地址 */
  url: string;
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error: string;
}

/** 提交结果汇总 */
export interface LinkSubmissionSummary {
  /** 成功数 */
  succeeded: number;
  /** 失败数 */
  failed: number;
  /** 首个失败原因 */
  firstError: string;
  /** 成功的行号 */
  succeededLines: number[];
  /** 失败的行号 */
  failedLines: number[];
}

/**
 * 构建逐行提交计划
 * 每行生成独立请求，不再合并为同一任务的镜像 URI
 * @param params 构建参数
 * @returns 提交计划
 */
export const buildLinkPlan = (
  params: BuildLinkPlanParams,
): LinkSubmissionPlan => {
  const { lines, activeUris, filename, options } = params;
  const skippedDuplicates: string[] = [];
  // 记录本次输入中已出现的地址，保证同一地址只生成一个任务
  const seen = new Set<string>();
  const candidates = lines.filter((line) => {
    if (!line.valid) {
      return false;
    }
    const raw = line.raw.trim();
    if (activeUris.has(line.url) || activeUris.has(raw)) {
      skippedDuplicates.push(line.url);
      return false;
    }
    const key = line.url || raw;
    if (seen.has(key)) {
      skippedDuplicates.push(line.url);
      return false;
    }
    seen.add(key);
    return true;
  });

  const baseOptions: Record<string, string | string[]> = {};
  if (options.dir) {
    baseOptions.dir = options.dir;
  }
  if (options.split) {
    baseOptions.split = String(options.split);
  }
  if (options.userAgent) {
    baseOptions['user-agent'] = options.userAgent;
  }
  if (options.referer) {
    baseOptions.referer = options.referer;
  }
  if (options.allProxy) {
    baseOptions['all-proxy'] = options.allProxy;
  }
  // Cookie 字段需转换到请求头，aria2 不识别 cookie 输入选项
  let headers = [...(options.headers ?? [])];
  if (options.cookie) {
    headers = headers.filter((line) => !/^cookie\s*:/i.test(line));
    headers.push(`Cookie: ${options.cookie}`);
  }
  if (options.authorization) {
    headers.push(`Authorization: ${options.authorization}`);
  }
  if (headers.length > 0) {
    baseOptions.header = headers;
  }

  const requests = candidates.map((line) => ({
    line: line.line,
    url: line.url,
    uris: [line.url],
    outs:
      candidates.length === 1 && filename ? [filename] : undefined,
    options: { ...baseOptions },
  }));
  return { requests, skippedDuplicates };
};

/**
 * 应用预检覆盖到提交请求
 * @param requests 原始请求
 * @param overrides 预检覆盖
 * @returns 覆盖后的请求
 */
export const applyPreflightOverrides = (
  requests: LinkSubmissionRequest[],
  overrides: ReadonlyMap<string, LinkPreflightOverride>,
): LinkSubmissionRequest[] =>
  requests.map((request) => {
    const override = overrides.get(request.url);
    if (!override) {
      return request;
    }
    const next: LinkSubmissionRequest = {
      ...request,
      options: { ...request.options },
    };
    if (override.filename && (override.forceFilename || !next.outs)) {
      next.outs = [override.filename];
    }
    if (override.allowOverwrite) {
      next.options['allow-overwrite'] = 'true';
      next.options['auto-file-renaming'] = 'false';
    }
    return next;
  });

/**
 * 汇总逐行提交结果
 * @param results 逐行结果
 * @returns 汇总结果
 */
export const summarizeLinkSubmission = (
  results: LinkSubmissionResult[],
): LinkSubmissionSummary => {
  const successResults = results.filter((result) => result.ok);
  const failureResults = results.filter((result) => !result.ok);
  return {
    succeeded: successResults.length,
    failed: failureResults.length,
    firstError: failureResults[0]?.error ?? '',
    succeededLines: successResults.map((result) => result.line),
    failedLines: failureResults.map((result) => result.line),
  };
};

/**
 * 从输入中移除已成功的行，保留失败行
 * @param text 原始输入
 * @param succeededLines 成功的行号
 * @returns 剩余输入
 */
export const removeSubmittedLinkLines = (
  text: string,
  succeededLines: number[],
): string => {
  const removed = new Set(succeededLines);
  return text
    .split('\n')
    .filter((_, index) => !removed.has(index))
    .join('\n');
};
