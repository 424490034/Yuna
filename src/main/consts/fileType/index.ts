import { SystemFileKeys } from './type';

export type SystemFile = {
  type: SystemFileKeys;
  path: string;
  isHave: boolean;
  isConfigProject?: boolean; // info 项目是否已在系统中配置
};
