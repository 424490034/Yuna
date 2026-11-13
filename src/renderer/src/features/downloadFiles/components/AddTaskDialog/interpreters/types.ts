/** 解释器提示类型 */
export type InterpretNoticeKind = 'info' | 'warn';

/** 解释器提示 */
export interface InterpretNotice {
  /** 提示级别 */
  kind: InterpretNoticeKind;
  /** 提示文案 */
  message: string;
}

/** 输入解释结果 */
export interface InterpretResult {
  /** 是否拒绝该输入 */
  rejected?: boolean;
  /** 解析出的下载地址 */
  urls?: string[];
  /** 解析出的请求头 */
  headers?: Record<string, string>;
  /** 代理地址 */
  proxy?: string;
  /** 输出文件名 */
  filename?: string;
  /** 需要切换的标签页 */
  switchToTab?: 'links' | 'torrent';
  /** 磁力链接 */
  magnetUri?: string;
  /** 用户提示 */
  userNotice?: InterpretNotice;
}

/** 输入解释器 */
export interface UrlInputInterpreter {
  /** 唯一标识 */
  id: string;
  /** 名称 */
  name: string;
  /** 优先级，数值越小越先执行 */
  priority: number;
  /**
   * 尝试解释输入
   * @param rawText 原始输入
   * @returns 解释结果，无法识别时返回 null
   */
  tryInterpret(rawText: string): InterpretResult | null;
}
