// info 本地模型页面类型
import type { ReactNode } from 'react';

/** 模型种类 */
export type LocalModelKind = 'embedding' | 'ocr' | 'stt' | 'tts';

/** 进度详情 */
export interface LocalModelProgressDetail {
  /** 已下载字节 */
  loaded?: number;
  /** 总字节 */
  total?: number;
  /** 当前文件 */
  file?: string;
}

/** 基础模型卡片配置 */
export interface LocalModelCardConfig {
  /** 模型种类 */
  kind: LocalModelKind;
  /** 卡片标题 */
  name: string;
  /** 卡片描述 */
  description: string;
  /** 体积文案 */
  size: string;
  /** 标题图标 */
  icon: ReactNode;
}

/** 状态标签展示 */
export interface LocalModelStatusInfo {
  /** 标签颜色 */
  color: string;
  /** 标签文案 */
  text: string;
}
