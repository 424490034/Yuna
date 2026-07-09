import { Router, type Express } from 'express';
import path from 'path';
import fs from 'fs';
import {
  appPath,
  isDevelopment,
  ASSETS_FOLDER_PATH,
} from '../../../config/config';
import { PageNodeServerUrl, ManageApiUrl } from '../consts/pageRouter';
import { registerManageApiRouter } from '../utils/registerManageApiRouter';

// info LocalResource 允许代理读取的媒体扩展名白名单
// info 防止通过浏览器代理读取 SSH 私钥、密码库、配置文件等敏感信息
const localResourceAllowedExts = new Set([
  // info 图片
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.ico', '.avif',
  // info 视频
  '.mp4', '.mov', '.avi', '.mkv', '.wmv', '.flv', '.webm', '.m4v',
  // info 音频
  '.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.wma',
]);

/**
 * 注册综合管理对外访问页面路由（免鉴权）
 * 包含：manage 页面、安全 API 子集、本地文件代理、默认壁纸
 */
export const registerManageRoutes = (app: Express) => {
  const router = Router();

  // info 页面路由 GET /manage（仅生产环境，开发环境由 Vite 代理处理）
  if (!isDevelopment) {
    router.get(PageNodeServerUrl.Manage, (_, res) => {
      const managePath = path.join(
        appPath,
        'dist-electron',
        'renderer',
        'manage.html',
      );
      res.sendFile(managePath);
    });
  }

  // info 安全 API 子集 POST/GET /manage-api/*
  router.use(ManageApiUrl.Base, registerManageApiRouter(Router()));

  // info 本地文件代理 — 浏览器无法加载 file:// 协议，通过 HTTP 代理访问本地壁纸资源
  router.get(ManageApiUrl.LocalResource, (req, res) => {
    const filePath = req.query.path as string;
    if (!filePath) {
      res.status(400).send('Missing path parameter');
      return;
    }

    // info 将 file:// URL 转换为文件系统路径
    let fsPath = filePath;
    if (filePath.startsWith('file:///')) {
      fsPath = decodeURIComponent(filePath.slice(8));
    } else if (filePath.startsWith('file://')) {
      fsPath = decodeURIComponent(filePath.slice(7));
    } else if (filePath.startsWith('file:')) {
      fsPath = decodeURIComponent(filePath.slice(5));
    }

    // info 路径规范化，防止 ../ 路径遍历
    const normalizedPath = path.normalize(fsPath);

    // info 安全校验：仅允许媒体扩展名（防止读取密钥、密码库、系统配置等敏感文件）
    const ext = path.extname(normalizedPath).toLowerCase();
    if (!localResourceAllowedExts.has(ext)) {
      res.status(403).send('File type not allowed');
      return;
    }

    try {
      if (!fs.existsSync(normalizedPath)) {
        res.status(404).send('File not found');
        return;
      }
      res.sendFile(normalizedPath);
    } catch {
      res.status(500).send('Failed to read file');
    }
  });

  // info 默认壁纸图片 — 统一从打包资源目录 ASSETS_FOLDER_PATH 读取
  // info assets/ 通过 extraResources 打包，dev 指向项目根/assets，prod 指向 resources/assets
  router.get(ManageApiUrl.DefaultWallpaper, (_req, res) => {
    try {
      const wallpaperPath = path.join(ASSETS_FOLDER_PATH, 'default-wallpaper.jpg');
      if (fs.existsSync(wallpaperPath)) {
        res.sendFile(wallpaperPath);
        return;
      }

      res.status(404).send('Default wallpaper not found');
    } catch {
      res.status(500).send('Failed to read default wallpaper');
    }
  });

  app.use(router);
};
