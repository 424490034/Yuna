import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import {
  downloadToDownloadsDir,
  ensureUrlAllowed,
  getSessionOrThrow,
} from './shared';

/** browserDownloadCaptured 工具参数类型 */
type BrowserDownloadCapturedParams = {
  browserId: string;
  includeResourceTypes?: string[];
  includeContentTypePrefixes?: string[];
  urlIncludes?: string[];
  maxItems: number;
  timeoutMs: number;
  maxBytes: number;
  overwrite: boolean;
  allowPrivateNetwork?: boolean;
};

/** 参数定义 */
const parameters = z.object({
  browserId: z.string().describe('browserOpen 返回的 browserId'),
  includeResourceTypes: z.array(z.string()).describe('仅下载指定 resourceType（如 ["media","image"]）').optional(),
  includeContentTypePrefixes: z.array(z.string()).describe('仅下载 content-type 前缀（如 ["video/","audio/"]）').optional(),
  urlIncludes: z.array(z.string()).describe('URL 必须包含的关键字（任一命中）').optional(),
  maxItems: z.number().default(20).describe('最多下载多少项'),
  timeoutMs: z.number().default(30000).describe('单文件超时时间'),
  maxBytes: z.number().default(200 * 1024 * 1024).describe('单文件大小上限'),
  overwrite: z.boolean().default(false).describe('同名是否覆盖'),
  allowPrivateNetwork: z.boolean().describe('下载 URL 是否允许内网（不传则沿用 browserOpen）').optional(),
});

/** 批量下载抓包资源工具 */
export const browserDownloadCaptured: AnyAgentTool<BrowserDownloadCapturedParams> = {
  name: 'browserDownloadCaptured',
  description:
    '根据抓包结果筛选并批量下载资源到系统默认下载目录（常用于下载媒体/附件）。',
  parameters,
  execute: async (params: BrowserDownloadCapturedParams) => {
    const {
      browserId,
      includeResourceTypes,
      includeContentTypePrefixes,
      urlIncludes,
      maxItems,
      timeoutMs,
      maxBytes,
      overwrite,
      allowPrivateNetwork,
    } = params;

    try {
      const s = getSessionOrThrow(browserId);
      const allow =
        typeof allowPrivateNetwork === 'boolean'
          ? allowPrivateNetwork
          : s.allowPrivateNetwork;

      const items = Array.from(s.requests.values());
      const filtered = items.filter((it) => {
        if (it.error) return false;
        if (!it.url) return false;
        if (includeResourceTypes && includeResourceTypes.length > 0) {
          if (!includeResourceTypes.includes(it.resourceType)) return false;
        }
        if (
          includeContentTypePrefixes &&
          includeContentTypePrefixes.length > 0
        ) {
          const ct = (it.contentType || '').toLowerCase();
          const ok = includeContentTypePrefixes.some((p) =>
            ct.startsWith(p.toLowerCase()),
          );
          if (!ok) return false;
        }
        if (urlIncludes && urlIncludes.length > 0) {
          const u = it.url.toLowerCase();
          const ok = urlIncludes.some((k) => u.includes(k.toLowerCase()));
          if (!ok) return false;
        }
        return true;
      });

      const picked = filtered.slice(0, Math.max(0, maxItems));
      const results: Array<
        | {
            url: string;
            ok: true;
            filePath: string;
            fileName: string;
            downloadedBytes: number;
          }
        | { url: string; ok: false; error: string }
      > = [];

      for (const it of picked) {
        try {
          await ensureUrlAllowed(it.url, allow);
          const res = await downloadToDownloadsDir({
            url: it.url,
            timeoutMs,
            maxBytes,
            overwrite,
          });
          results.push({
            url: it.url,
            ok: true,
            filePath: res.filePath,
            fileName: res.fileName,
            downloadedBytes: res.downloadedBytes,
          });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          results.push({ url: it.url, ok: false, error: msg });
        }
      }

      return {
        status: 'success',
        browserId,
        requested: picked.length,
        downloaded: results.filter((r) => r.ok).length,
        results,
      };
    } catch (error) {
      if (error instanceof Error) return `批量下载失败: ${error.message}`;
      return `批量下载失败: ${String(error)}`;
    }
  },
};
