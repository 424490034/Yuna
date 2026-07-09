import { ControlInitData } from '../..';
import { TerminalOpenKeys } from './terminalOpenTypes';

// info 项目全局配置
export type ProjectControl = {
  weChatInstallPath?: string; // info 微信开发者工具安装路径
  androidStudioPath?: string; // info androidStudio 安装路径
  ideaPath?: string; // info idea 安装路径
  terminalOpenType: TerminalOpenKeys; // info cmd命令行启动模式
} & ControlInitData;
