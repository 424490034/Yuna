import express from 'express';
import path from 'path';
import fs from 'fs';
import { debugLogger } from '../../../logger';
import {
  generateDirectoryListing,
  isDirectoryRequest,
  getFileItemType,
} from './generateDirectoryListing';

type StaticFileHostAndFolderProps = {
  absolutePath: string;
  uploadRoutePath?: string;
  openClipboard?: boolean;
};

/**
 * 智能托管静态资源的工具函数
 * @param absolutePath 本地绝对路径（需确保路径存在）
 * @param uploadRoutePath 上传路由
 * @param openClipboard 是否启用剪贴板
 * @returns Express Router 实例
 */
export function staticFileHostAndFolder({
  absolutePath,
  uploadRoutePath,
  openClipboard,
}: StaticFileHostAndFolderProps): express.Router {
  const pathStats = fs.statSync(absolutePath);
  let targetDir: string;

  if (pathStats.isFile()) {
    targetDir = path.dirname(absolutePath);
  } else if (pathStats.isDirectory()) {
    targetDir = absolutePath;
  } else {
    debugLogger.error(`路径无效: ${absolutePath}`);
    throw new Error('路径无效');
  }

  const router = express.Router();
  const staticHandler = express.static(targetDir, {
    index: false,
    redirect: false,
    fallthrough: false,
    maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0,
    etag: true,
    lastModified: true,
  });

  /** 文件列表 JSON API — 供 React SPA 调用（匹配任意深度路径） */
  router.use((req, res, next) => {
    // 仅拦截 POST 请求且 path 以 /list 结尾的请求
    const isListApi =
      req.method === 'POST' &&
      (req.path === '/list' || req.path.endsWith('/list'));

    if (!isListApi) {
      return next();
    }

    try {
      const { baseUrl: rawBaseUrl } = req.body as { baseUrl?: string };
      if (!rawBaseUrl) {
        return res.status(400).json({ error: 'baseUrl 参数缺失' });
      }

      // 解码 baseUrl（前端可能传入 URL-encoded 的中文路径）
      let decodedBaseUrl: string;
      try {
        decodedBaseUrl = decodeURIComponent(rawBaseUrl);
      } catch {
        decodedBaseUrl = rawBaseUrl;
      }

      const relativePath = path.posix
        .normalize(
          decodedBaseUrl.replace(
            new RegExp(`^${path.posix.normalize(req.baseUrl)}`),
            '',
          ),
        )
        .replace(/^\//, '');

      const physicalPath = path.join(targetDir, relativePath);
      if (!physicalPath.startsWith(targetDir)) {
        return res.status(403).json({ error: '禁止访问' });
      }

      if (
        !fs.existsSync(physicalPath) ||
        !fs.statSync(physicalPath).isDirectory()
      ) {
        return res.status(404).json({ error: '目录不存在' });
      }

      const items = fs.readdirSync(physicalPath, { withFileTypes: true });

      // 构建面包屑
      const breadcrumbs: Array<{ name: string; href: string }> = [];
      const parts = decodedBaseUrl.split('/').filter(Boolean);
      let accumulated = '';

      breadcrumbs.push({ name: '根目录', href: `/${parts[0] || ''}` });
      for (let i = 1; i < parts.length; i++) {
        accumulated += `/${parts[i]}`;
        breadcrumbs.push({
          name: parts[i],
          href: `/${parts[0]}${accumulated}`,
        });
      }

      // 分类文件
      const directories: Array<Record<string, unknown>> = [];
      const mediaFiles: Array<Record<string, unknown>> = [];
      const regularFiles: Array<Record<string, unknown>> = [];

      for (const item of items) {
        const itemPhysicalPath = path.join(physicalPath, item.name);
        const stat = fs.statSync(itemPhysicalPath);
        const ext = path.extname(item.name).toLowerCase();
        const fileType = item.isDirectory()
          ? 'directory'
          : getFileItemType(item.name);
        const href = path.posix.join('/', decodedBaseUrl, item.name);

        const fileItem = {
          name: item.name,
          type: fileType,
          size: item.isDirectory() ? 0 : stat.size,
          extension: ext,
          modifiedAt: stat.mtime.toISOString(),
          href: item.isDirectory() ? `${href}/` : href,
          ...(fileType === 'image' ? { thumbnailUrl: href } : {}),
        };

        if (item.isDirectory()) {
          directories.push(fileItem);
        } else if (['image', 'video', 'audio'].includes(fileType)) {
          mediaFiles.push(fileItem);
        } else {
          regularFiles.push(fileItem);
        }
      }

      // 按中文排序
      const sorter = (a: Record<string, unknown>, b: Record<string, unknown>) =>
        String(a.name).localeCompare(String(b.name), 'zh-CN');

      directories.sort(sorter);
      mediaFiles.sort(sorter);
      regularFiles.sort(sorter);

      res.json({
        breadcrumbs,
        directories,
        mediaFiles,
        regularFiles,
        uploadEnabled: !!uploadRoutePath,
        clipboardEnabled: !!openClipboard,
        uploadRoutePath: uploadRoutePath || undefined,
      });
    } catch (error) {
      debugLogger.error('[API] 文件列表异常', error);
      if (!res.headersSent) {
        res.status(500).json({ error: '服务器内部错误' });
      }
    }
  });

  router.use((req, res, next) => {
    debugLogger.info(`接收到请求: ${req.originalUrl}`);

    const decodedUrl = decodeURIComponent(req.url);
    let normalizedUrl = path.posix.normalize(decodedUrl);
    normalizedUrl = normalizedUrl.replace(/^(\.\.\/)+/g, '');
    normalizedUrl = normalizedUrl.replace(/^\//, '');

    const physicalPath = path.join(targetDir, normalizedUrl);
    if (!physicalPath.startsWith(targetDir)) {
      debugLogger.error(`路径越界访问: ${physicalPath}`);
      return res.status(403).send('禁止访问');
    }

    // 目录索引重定向到 React SPA
    if (isDirectoryRequest(normalizedUrl, physicalPath)) {
      return res.type('html').send(
        generateDirectoryListing({
          baseUrl: path.posix.join(req.baseUrl, normalizedUrl),
        }),
      );
    }

    req.url = normalizedUrl;
    staticHandler(req, res, next);
  });

  debugLogger.info(`静态资源托管于目录: ${targetDir}`);
  return router;
}
