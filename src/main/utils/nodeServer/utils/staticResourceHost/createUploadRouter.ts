import express from 'express';
import multer from 'multer';
import iconv from 'iconv-lite';
import fs from 'fs';
import path from 'path';
import { debugLogger } from '../../../logger';
import { sendNotification } from '../../../ElectronNotification';
import { resolveUploadDestination } from './resolveUploadDestination';

type UploadRouterOptions = {
  /** 上传目标目录绝对路径 */
  targetDirectory: string;
  /** 路由前缀（如'/download-upload'） */
  routePrefix: string;
  /** 是否显示系统通知 */
  showNotification?: boolean;
  /** 主机端口信息 */
  hostPort: number;
  /** 单文件大小上限（MB） */
  maxFileSizeMB?: number;
};

/**
 * 创建文件上传路由
 * @param options 配置选项
 * @returns 配置好的Express Router实例
 */
export function createUploadRouter(
  options: UploadRouterOptions,
): express.Router {
  const {
    targetDirectory,
    routePrefix,
    showNotification = true,
    hostPort,
    maxFileSizeMB = 3000,
  } = options;

  // 验证目标目录有效性
  if (!fs.existsSync(targetDirectory)) {
    debugLogger.error(`目标目录不存在: ${targetDirectory}`);
    throw new Error('INVALID_UPLOAD_DIRECTORY');
  }

  const router = express.Router();

  // 配置Multer存储策略
  const storage = multer.diskStorage({
    destination: (req, _file, cb) => {
      const rawBaseUrl =
        typeof req.query.baseUrl === 'string' ? req.query.baseUrl : '';
      try {
        const destination = resolveUploadDestination({
          rootDirectory: targetDirectory,
          uploadRoutePrefix: routePrefix,
          baseUrl: rawBaseUrl,
        });
        cb(null, destination);
      } catch (error) {
        cb(error instanceof Error ? error : new Error(String(error)), '');
      }
    },
    filename: (req, file, cb) => {
      const raw = Buffer.from(file.originalname, 'binary');
      const decodedName = iconv.decode(raw, 'utf8');
      const safeName = path.basename(decodedName);
      cb(null, safeName);
    },
  });

  // 创建Multer实例
  const upload = multer({
    storage,
    limits: {
      fileSize: 1024 * 1024 * maxFileSizeMB,
      files: 5, // 最大文件数量
    },
    fileFilter: (req, file, cb) => {
      if (file.originalname.startsWith('.')) {
        return cb(new Error('HIDDEN_FILES_FORBIDDEN'));
      }
      // 直接放行所有非隐藏文件
      cb(null, true);
    },
  });

  // 上传处理中间件
  router.post('/', upload.single('file'), (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        code: 'MISSING_FILE',
        message: '未选择上传文件',
      });
    }

    debugLogger.info(`文件上传成功: ${req.file.filename}`);
    res.status(201).json({
      code: 'UPLOAD_SUCCESS',
      data: {
        filename: req.file.filename,
        size: req.file.size,
        mimeType: req.file.mimetype,
        downloadUrl: `${routePrefix}/${req.file.filename}`,
      },
    });
  });

  // 错误处理中间件
  router.use(
    (
      err: Error & { code?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      debugLogger.error(`上传错误: ${err.stack}`);

      // 处理上传目录解析错误（Multer 可能改写错误实例，按稳定错误码识别）
      const uploadErrorCode = (err as { code?: string }).code;
      if (
        uploadErrorCode === 'INVALID_UPLOAD_BASE_URL' ||
        uploadErrorCode === 'UPLOAD_DIRECTORY_NOT_FOUND' ||
        uploadErrorCode === 'UPLOAD_OUTSIDE_SHARED_ROOT'
      ) {
        const status =
          uploadErrorCode === 'UPLOAD_OUTSIDE_SHARED_ROOT'
            ? 403
            : uploadErrorCode === 'UPLOAD_DIRECTORY_NOT_FOUND'
              ? 404
              : 400;
        return res.status(status).json({
          code: uploadErrorCode,
          message: err.message,
        });
      }

      // 处理Multer错误
      if (err instanceof multer.MulterError) {
        return res.status(413).json({
          code: 'FILE_TOO_LARGE',
          message: '文件大小超过限制',
        });
      }

      // 处理自定义错误
      const errorMapping: Record<
        string,
        { code: string; status: number; message: string }
      > = {
        HIDDEN_FILES_FORBIDDEN: {
          code: 'INVALID_FILENAME',
          status: 400,
          message: '禁止上传隐藏文件',
        },
        INVALID_FILE_TYPE: {
          code: 'UNSUPPORTED_TYPE',
          status: 415,
          message: '不支持的文件类型',
        },
      };

      const matchedError = errorMapping[err.message];
      if (matchedError) {
        return res.status(matchedError.status).json({
          code: matchedError.code,
          message: matchedError.message,
        });
      }

      // 未知错误
      res.status(500).json({
        code: 'SERVER_ERROR',
        message: '文件上传服务暂时不可用',
      });
    },
  );

  // 显示系统通知
  if (showNotification) {
    sendNotification({
      title: '文件上传服务已启用',
      body: `上传端点: http://localhost:${hostPort}${routePrefix}`,
    });
  }

  return router;
}
