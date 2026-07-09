import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { appPath } from '../../../config/config';
import { PageNodeServerUrl } from '../consts/pageRouter';

// info 获取 DLNA 手机遥控器页面路径
const getDLNARemotePagePath = () => {
  const rendererDir = path.join(appPath, 'dist-electron', 'renderer');
  const builtRemotePagePath = path.join(rendererDir, 'dlna-remote.html');

  if (fs.existsSync(builtRemotePagePath)) {
    return builtRemotePagePath;
  }

  return path.join(appPath, 'src', 'renderer', 'dlna-remote.html');
};

// info 注册页面路由
// info manage 路由不在此时注册，由 index.ts 中免鉴权路由单独处理
export const registerPageRouter = (router: Router) => {
  router.get(PageNodeServerUrl.DLNARemote, (_, res) => {
    res.sendFile(getDLNARemotePagePath());
  });

  return router;
};
