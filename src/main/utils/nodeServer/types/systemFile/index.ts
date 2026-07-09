import { SystemFile } from '../../../../consts/fileType';

export type SystemFileType = {
  id: string;
  createTime?: number; // info 初始化时间
  updateTime?: number; // info 配置修改时间
} & SystemFile;
