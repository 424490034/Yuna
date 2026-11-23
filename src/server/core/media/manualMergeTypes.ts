/** 手动合并输入 */
export interface MediaManualMergeInput {
  /** 按用户确认顺序排列的分片路径 */
  segments: string[];
  /** 输出文件名 */
  filename?: string;
}

/** 手动合并分片 */
export interface MediaManualMergeSegment {
  /** 相对任务目录的文件名 */
  name: string;
  /** 文件字节数 */
  size: number;
}

/** 手动合并结果 */
export interface MediaManualMergeResult {
  /** 任务标识 */
  taskId: string;
  /** 输出完整路径 */
  outputPath: string;
  /** 输出文件名 */
  filename: string;
  /** 合并分片数 */
  segmentCount: number;
  /** 分片总字节 */
  inputBytes: number;
  /** 输出字节 */
  outputBytes: number;
}
