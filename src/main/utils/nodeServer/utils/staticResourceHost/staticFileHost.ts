import express from 'express';
import path from 'path';
import fs from 'fs';
import { debugLogger } from '../../../logger';

/**
 * 智能托管静态资源的工具函数
 * @param absolutePath 本地绝对路径（需确保路径存在）
 * @returns Express Router 实例
 */
export function staticResourceHost(absolutePath: string): express.Router {
  const pathStats = fs.statSync(absolutePath);
  let targetDir: string;
  let fileName: string | null = null;
  if (pathStats.isFile()) {
    targetDir = path.dirname(absolutePath);
    fileName = path.basename(absolutePath); // 存储文件名用于校验
  } else if (pathStats.isDirectory()) {
    targetDir = absolutePath;
  } else {
    debugLogger.error(`路径无效: ${absolutePath}`);
    throw new Error('路径无效');
  }

  const router = express.Router();
  const staticHandler = express.static(targetDir, {
    index: false,
    extensions: ['html', 'htm'],
    fallthrough: false,
  });

  router.use((req, res, next) => {
    try {
      // 1. 先进行URL解码
      const decodedUrl = decodeURIComponent(req.url);

      // 2. 使用POSIX风格规范化路径
      let normalizedUrl = path.posix.normalize(decodedUrl);

      // 3. 防御路径遍历攻击（处理解码后的../）
      normalizedUrl = normalizedUrl.replace(/^(\.\.\/)+/g, '');

      // 4. 移除路径开头的斜杠
      normalizedUrl = normalizedUrl.replace(/^\//, '');
      debugLogger.info(`接收到请求: ${normalizedUrl}`);

      // 当托管单个文件时，严格校验请求路径
      if (fileName !== null) {
        if (normalizedUrl !== fileName) {
          debugLogger.error(`非法文件访问: ${normalizedUrl}`);
          return res.status(404).send('文件未找到');
        }
      }

      // 5. 将处理后的路径赋给req.url
      req.url = normalizedUrl;

      staticHandler(req, res, next);
    } catch (e) {
      debugLogger.error(`URL处理失败: ${req.url}`, e);
      res.status(400).send('无效的URL编码');
    }
  });

  debugLogger.info(`静态资源托管于目录: ${targetDir}`);
  return router;
}
