/**
 * 媒体预览文件端点（GET /ide/media/file）。
 * 仅接受本窗口签发的一次性 token；按 MIME + Range 流式返回，不暴露文件绝对路径。
 * 仅允许本机回环 Host（阻断 DNS rebinding 让恶意网页同源读取本地文件）。
 */

import { createReadStream } from 'node:fs';
import fsp from 'node:fs/promises';
import type { LogicFuncProps } from '../../router';
import { parseByteRange, resolveMediaToken } from './mediaAccessCore';

type Props = LogicFuncProps<unknown, unknown>;

/** 本机回环主机名白名单（nodeServer 仅限本机消费） */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** 校验请求 Host 是否为本机回环 */
function isLoopbackHost(host: unknown): boolean {
  if (typeof host !== 'string' || host.length === 0) {
    return false;
  }
  const hostname = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : (host.split(':')[0] ?? '');
  return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase());
}

/** 取查询参数中的非空字符串（缺失、空白或非字符串返回 null） */
function queryString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  return value.trim().length > 0 ? value : null;
}

/** GET /ide/media/file?token=<token>&yunaWinId=<窗口> */
export default async function (props: Props): Promise<void> {
  const req = props.requestBody;
  const res = props.responseBody;
  if (!isLoopbackHost(req.headers.host)) {
    res.status(403).json({ ok: false, error: 'forbidden-host' });
    return;
  }
  const token = queryString(req.query.token);
  const yunaWinId = queryString(req.query.yunaWinId) ?? '';
  if (!token) {
    res.status(400).json({ ok: false, error: 'invalid-token' });
    return;
  }
  const record = resolveMediaToken(token, { winId: yunaWinId });
  if (!record) {
    res.status(403).json({ ok: false, error: 'invalid-token' });
    return;
  }
  let size = record.size;
  try {
    const stat = await fsp.stat(record.absPath);
    if (!stat.isFile()) {
      res.status(404).json({ ok: false, error: 'not-a-file' });
      return;
    }
    size = stat.size;
  } catch {
    res.status(404).json({ ok: false, error: 'not-found' });
    return;
  }

  res.setHeader('Content-Type', record.mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
  // info token 即访问凭证；允许画布读取同一图片用于「复制图片」（无凭据模式）
  res.setHeader('Access-Control-Allow-Origin', '*');

  const range = parseByteRange(req.headers.range, size);
  if (req.headers.range && !range) {
    res.status(416);
    res.setHeader('Content-Range', `bytes */${size}`);
    res.end();
    return;
  }

  if (req.method === 'HEAD') {
    res.status(range ? 206 : 200);
    res.setHeader('Content-Length', String(range ? range.end - range.start + 1 : size));
    if (range) {
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    }
    res.end();
    return;
  }

  if (range) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    res.setHeader('Content-Length', String(range.end - range.start + 1));
    const stream = createReadStream(record.absPath, { start: range.start, end: range.end });
    // info 等流结束再返回：路由包装层以 headersSent 判定是否补写 JSON，提前返回会把流响应二次结束
    await new Promise<void>((resolve) => {
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(404).json({ ok: false, error: 'read-failed' });
        } else {
          res.destroy();
        }
        resolve();
      });
      res.on('finish', resolve);
      res.on('close', resolve);
      stream.pipe(res);
    });
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(size));
  const stream = createReadStream(record.absPath);
  await new Promise<void>((resolve) => {
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(404).json({ ok: false, error: 'read-failed' });
      } else {
        res.destroy();
      }
      resolve();
    });
    res.on('finish', resolve);
    res.on('close', resolve);
    stream.pipe(res);
  });
}
