import fs from 'fs';
import path from 'path';
import { Response } from 'express';
import { LogicFuncProps } from '../../router';
import { CommonFileDownloadRequest } from './types';
import { assertWithinCommonRoot } from './utils';

// info 文件下载接口参数
export type CommonFileDownloadProps = LogicFuncProps<
  void,
  CommonFileDownloadRequest
>;

// info 文件下载（直接操作 res 进行流式响应）
export default async (props: CommonFileDownloadProps) => {
  const {
    requestBody: { query },
    responseBody: res,
  } = props;

  const filePath = (query as { path?: string } | undefined)?.path;
  if (!filePath) throw '文件路径未传入';

  // info 安全校验：路径必须位于常用目录根之下
  const safePath = assertWithinCommonRoot(filePath);

  if (!fs.existsSync(safePath)) throw '文件路径不存在';

  const stat = fs.statSync(safePath);

  // info 不允许下载目录（避免递归下载）
  if (stat.isDirectory()) throw '不支持下载文件夹';

  // info 限制单文件大小（不超过 2GB，防止资源耗尽）
  const MAX_DOWNLOAD_SIZE = 2 * 1024 * 1024 * 1024;
  if (stat.size > MAX_DOWNLOAD_SIZE) throw '文件超过 2GB 限制';

  const fileName = path.basename(safePath);

  // info 设置响应头，强制浏览器下载
  (res as Response).setHeader(
    'Content-Disposition',
    `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
  );
  (res as Response).setHeader('Content-Type', 'application/octet-stream');
  (res as Response).setHeader('Content-Length', stat.size.toString());

  // info 流式传输
  const stream = fs.createReadStream(safePath);
  stream.pipe(res as Response);

  return;
};
