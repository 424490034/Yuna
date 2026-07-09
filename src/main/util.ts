import { URL } from 'url';
import path from 'path';
import { app } from 'electron';
import { WindowRoute } from './config/window';

// info 解析 HTML 页面路径
// vite 代码分割会将此模块放入 chunks/ 子目录，导致 __dirname 不再指向 dist-electron/main/
// 因此使用 app.getAppPath() 获取 asar 根目录（打包后）或项目根目录（开发模式）
export function resolveHtmlPath(
  htmlFileName: string,
  hashRouter?: WindowRoute,
) {
  if ((process as unknown as NodeJS.Process).env.NODE_ENV === 'development') {
    const port = (process as unknown as NodeJS.Process).env.PORT || 3000;
    const url = new URL(`http://127.0.0.1:${port}`);
    url.pathname = htmlFileName;
    url.search = hashRouter ? `?hashRouter=${hashRouter}` : '';
    return url.href;
  }

  // info 打包后 appPath 指向 app.asar 根目录，renderer 文件在 dist-electron/renderer/ 下
  const appPath = app.getAppPath();
  return `file://${path.resolve(appPath, 'dist-electron/renderer', htmlFileName)}${
    hashRouter ? `?hashRouter=${hashRouter}` : ''
  }`;
}
