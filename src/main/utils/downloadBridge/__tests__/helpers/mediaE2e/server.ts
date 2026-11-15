import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  HLS_KEY,
  HLS_INIT_BYTES,
  HLS_SEGMENT_COUNT,
  dashBundle,
  dashManifest,
  hlsCipherSegment,
  hlsMasterPlaylist,
  hlsMediaPlaylist,
} from './fixtures';

/** 单次请求记录 */
export interface FixtureRequestLog {
  /** 请求路径 */
  path: string;
  /** 请求方法 */
  method: string;
  /** Range 请求头 */
  range: string | null;
  /** 响应状态码 */
  status: number;
}

/** 限速配置 */
export interface FixtureThrottle {
  /** 每次写入字节数 */
  chunkBytes: number;
  /** 两次写入间隔（毫秒） */
  delayMs: number;
}

/** 服务启动参数 */
export interface FixtureServerOptions {
  /** 分片限速，缺省不限速 */
  throttle?: FixtureThrottle;
}

/** 本地媒体服务 */
export interface FixtureServer {
  /** 服务基础地址 */
  baseUrl: string;
  /** 请求记录 */
  requests: FixtureRequestLog[];
  /** 关闭服务 */
  close: () => Promise<void>;
}

/** 路由资源 */
interface RouteResource {
  /** 响应内容 */
  body: Buffer;
  /** 内容类型 */
  contentType: string;
  /** 是否允许限速 */
  throttle: boolean;
}

/** 延时等待 */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 解析单段 Range 请求头
 * @param value Range 文本
 * @param total 资源总字节
 * @returns 起止偏移，非法时返回 null
 */
const parseRange = (
  value: string,
  total: number,
): { start: number; end: number } | null => {
  const match = /^bytes=(\d+)-(\d*)$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : total - 1;
  if (!Number.isFinite(start) || start >= total || end < start) {
    return null;
  }
  return { start, end: Math.min(end, total - 1) };
};

/**
 * 构造全部测试路由
 * @returns 路径到资源的映射
 */
const buildRoutes = (): Map<string, RouteResource> => {
  const text = 'application/octet-stream';
  const routes = new Map<string, RouteResource>();
  routes.set('/hls/master.m3u8', {
    body: Buffer.from(hlsMasterPlaylist()),
    contentType: 'application/vnd.apple.mpegurl',
    throttle: false,
  });
  routes.set('/hls/media-720.m3u8', {
    body: Buffer.from(hlsMediaPlaylist()),
    contentType: 'application/vnd.apple.mpegurl',
    throttle: false,
  });
  routes.set('/hls/media-1080.m3u8', {
    body: Buffer.from(hlsMediaPlaylist()),
    contentType: 'application/vnd.apple.mpegurl',
    throttle: false,
  });
  routes.set('/hls/init.mp4', {
    body: HLS_INIT_BYTES,
    contentType: text,
    throttle: false,
  });
  routes.set('/hls/key.bin', {
    body: HLS_KEY,
    contentType: text,
    throttle: false,
  });
  for (let index = 0; index < HLS_SEGMENT_COUNT; index += 1) {
    routes.set(`/hls/seg-${index}.mp4`, {
      body: hlsCipherSegment(index),
      contentType: text,
      throttle: true,
    });
  }
  routes.set('/dash/manifest.mpd', {
    body: Buffer.from(dashManifest()),
    contentType: 'application/dash+xml',
    throttle: false,
  });
  routes.set('/dash/bundle.bin', {
    body: dashBundle().all,
    contentType: text,
    throttle: true,
  });
  return routes;
};

/**
 * 分批写入响应体
 * @param res 响应对象
 * @param body 字节内容
 * @param throttle 限速配置
 */
const writeBody = async (
  res: http.ServerResponse,
  body: Buffer,
  throttle: FixtureThrottle | undefined,
): Promise<void> => {
  if (!throttle) {
    res.end(body);
    return;
  }
  for (let offset = 0; offset < body.length; offset += throttle.chunkBytes) {
    if (res.destroyed || res.writableEnded) {
      return;
    }
    res.write(body.subarray(offset, offset + throttle.chunkBytes));
    if (offset + throttle.chunkBytes < body.length) {
      await delay(throttle.delayMs);
    }
  }
  if (!res.destroyed && !res.writableEnded) {
    res.end();
  }
};

/**
 * 启动本地媒体服务
 * @param options 启动参数
 * @returns 服务句柄
 */
export const startFixtureServer = async (
  options: FixtureServerOptions = {},
): Promise<FixtureServer> => {
  const routes = buildRoutes();
  const requests: FixtureRequestLog[] = [];
  const server = http.createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    const resource = routes.get(path);
    const log: FixtureRequestLog = {
      path,
      method: req.method ?? 'GET',
      range: req.headers.range ?? null,
      status: 0,
    };
    requests.push(log);
    if (!resource) {
      log.status = 404;
      res.writeHead(404, { 'content-length': '0' });
      res.end();
      return;
    }
    const total = resource.body.length;
    const rangeHeader = req.headers.range;
    const parsed = rangeHeader ? parseRange(rangeHeader, total) : null;
    if (rangeHeader && !parsed) {
      log.status = 416;
      res.writeHead(416, {
        'content-range': `bytes */${total}`,
        'content-length': '0',
      });
      res.end();
      return;
    }
    const body = parsed
      ? resource.body.subarray(parsed.start, parsed.end + 1)
      : resource.body;
    log.status = parsed ? 206 : 200;
    res.writeHead(log.status, {
      'content-type': resource.contentType,
      'content-length': String(body.length),
      'accept-ranges': 'bytes',
      ...(parsed
        ? { 'content-range': `bytes ${parsed.start}-${parsed.end}/${total}` }
        : {}),
    });
    void writeBody(
      res,
      body,
      resource.throttle ? options.throttle : undefined,
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
};
