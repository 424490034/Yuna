import { Request, Response } from 'express';
import { RegisterSocketProps } from '../utils/registerSocket';
import { RequestRequestEnum, SourceEnum } from '../consts/router';
import { Socket } from 'socket.io';
import { DefaultEventsMap } from 'socket.io';
import { PublicNodeIPCServerUrl } from '../consts/publicRouter';
// info 共享文件夹子路由
import ShareFolderRouter from './shareFolder/basics';
// info 电脑基础信息子路由
import ComputerRouter from './computer/basics';
// info agent 行为档位子路由
import AgentBehaviorRouter from './agentBehavior/basics';
// info 桌面壁纸子路由
import DesktopWallpaperRouter from './desktopWallpaper/basics';
// info DLNA 子路由
import DLNARouter from './dlna/basics';
// info DLNA 手机遥控器子路由
import DLNARemoteRouter from './dlnaRemote/basics';
// info 渠道 webhook 子路由
import ChannelsWebhookRouter from './channels/basics';

export type InfoResponse = {
  status?: string;
  message?: string;
};

export type LogicFuncProps<T, R> = {
  source: SourceEnum;
  requestBody: Request<T>;
  responseBody: {
    body: R;
  } & Response<R>;
} & RegisterSocketProps;

export type SocketFuncProps<T, R> = {
  socket: Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap>;
  source: SourceEnum;
  requestBody: T;
  responseBody: {
    body: R;
  } & Response<R>;
} & RegisterSocketProps;

export type PostType = RequestRequestEnum | RequestRequestEnum[];

type NeedCustomPostRequestUrlType = Partial<
  Record<PublicNodeIPCServerUrl, PostType>
>;

// info 需要注册指定的路由方式配置 默认post 暂时只支持get post
export const PublicNeedCustomPostRequestUrl: NeedCustomPostRequestUrlType = {
  [PublicNodeIPCServerUrl.ComputerBasicsInfo]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // info agent 行为档位支持GET和POST
  [PublicNodeIPCServerUrl.AgentBehavior]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // info 共享文件夹运行列表支持GET和POST
  [PublicNodeIPCServerUrl.ShareFolderRunningList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // info DLNA 手机遥控器媒体访问支持GET
  [PublicNodeIPCServerUrl.DLNARemoteMedia]: RequestRequestEnum.Get,
  // info DLNA 手机遥控器共享文件下载支持GET
  [PublicNodeIPCServerUrl.DLNARemoteSharedFileDownload]: RequestRequestEnum.Get,
};

// info 逻辑层处理函数 注册时会作为注册函数进行注册
export const PublicLogicStrategyPattern: Record<string, unknown> = {
  ...ShareFolderRouter,
  ...ComputerRouter,
  ...AgentBehaviorRouter,
  ...DesktopWallpaperRouter,
  ...DLNARouter,
  ...DLNARemoteRouter,
  ...ChannelsWebhookRouter,
};
