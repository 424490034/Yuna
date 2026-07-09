import { StoreInitData } from '..';
import { FormatVideoSelectType } from '../../../../../renderer/src/consts/video';
import { VideoTaskStatus } from './taskStatus';

export type VideoTask = StoreInitData & {
  exportPath: string; // info 导出文件夹
  filePath: string; // info 源文件路径
  rename: string; // info 重命名
  formatType: FormatVideoSelectType; // info 导出格式
  name: string; // info 文件名称
  id: string; // info 唯一值id
  status: VideoTaskStatus; // info 转码状态
  statusDict: string; // info 转码转义
};

export type VideoTaskConfig = {
  autoFormat: boolean; // info 是否开启自动格式化
  formating: boolean; // info 是否正在进行视频转码
  createTime?: number; // info 初始化时间
  updateTime?: number; // info 配置修改时间
};

export type VideoTaskFormat = {
  // info 视频转码进度相关
  [id: string]: VideoTask & {
    progress: number;
  };
} & {
  createTime?: number; // info 初始化时间
  updateTime?: number; // info 配置修改时间
};

export type VideoFormatProgress = {
  // info 视频转码进度相关
  [id: string]: VideoTask & {
    progress: number;
  };
} & {
  createTime?: number; // info 初始化时间
  updateTime?: number; // info 配置修改时间
};
