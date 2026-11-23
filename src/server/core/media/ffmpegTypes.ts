/** FFmpeg 状态 */
export interface MediaFfmpegStatus {
  /** 是否可用 */
  available: boolean;
  /** 二进制路径 */
  path: string;
  /** 来源 */
  source: string;
}

/** FFmpeg 执行结果 */
export interface MediaFfmpegResult {
  /** 退出码 */
  code: number | null;
  /** 标准错误尾部 */
  stderr: string;
}

/** FFmpeg 执行器 */
export interface MediaFfmpegRunner {
  /**
   * 执行合并命令
   * @param args 参数列表
   * @param options 执行选项
   * @returns 执行结果
   */
  run(
    args: string[],
    options: {
      binaryPath: string;
      timeoutMs: number;
      signal?: AbortSignal;
    },
  ): Promise<MediaFfmpegResult>;
}
