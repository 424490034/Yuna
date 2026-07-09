import path from 'path';
import { z } from 'zod';
import { LogicFuncProps } from '../../router';
import { DesktopWallpaper } from '../../store/desktopWallpaper';
import {
  dynamicCreateDownloadRouter,
  closeStaticResource,
} from '../../utils/staticResourceHost';
import { store } from '../../store/basicsModel';
import { StoreStorageKey } from '../../../../consts';
import { dlnaManager } from '../../../dlna';

export type DLNAResolveMediaUrlsRequest = {
  videoIds?: number[];
  paths?: string[];
};

export type DLNAResolveMediaUrlsResponse = {
  items: { mediaUrl: string; mediaTitle?: string }[];
};

type Props = LogicFuncProps<
  DLNAResolveMediaUrlsResponse,
  DLNAResolveMediaUrlsRequest
>;

const fieldSchema = z.object({
  videoIds: z.array(z.number()).optional(),
  paths: z.array(z.string()).optional(),
});

export default async function ({
  requestBody: { body },
}: Props): Promise<DLNAResolveMediaUrlsResponse> {
  const verify = fieldSchema.parse(body);
  const serverIP = dlnaManager.getServerIP();
  const portUnknown = store.get(StoreStorageKey.LocalServePort) as unknown;
  const port =
    typeof portUnknown === 'number' && portUnknown > 0
      ? portUnknown
      : (process.env.NODE_ENV ?? 'production').toLowerCase() === 'development'
        ? 13114
        : 14520;

  const items: { mediaUrl: string; mediaTitle?: string }[] = [];

  if (verify.videoIds && verify.videoIds.length > 0) {
    const videos = await DesktopWallpaper.batchQuery(verify.videoIds);
    for (const v of videos) {
      const vp = v.videoPath;
      if (!vp) continue;
      const fileName = path.basename(vp);
      const prefix = `dlna-media-${v.id}`;
      try {
        closeStaticResource(prefix);
      } catch { /* noop */ }
      dynamicCreateDownloadRouter({
        absolutePath: vp,
        routePrefix: prefix,
        isMessage: false,
        openFolder: false,
      });
      const mediaUrl = `http://${serverIP}:${port}/${prefix}/${encodeURIComponent(fileName)}`;
      items.push({ mediaUrl, mediaTitle: v.name });
    }
  }

  if (verify.paths && verify.paths.length > 0) {
    for (const p of verify.paths) {
      const fileName = path.basename(p);
      const prefix = `dlna-media-path-${Math.abs(hashString(p))}`;
      try {
        closeStaticResource(prefix);
      } catch { /* noop */ }
      dynamicCreateDownloadRouter({
        absolutePath: p,
        routePrefix: prefix,
        isMessage: false,
        openFolder: false,
      });
      const mediaUrl = `http://${serverIP}:${port}/${prefix}/${encodeURIComponent(fileName)}`;
      items.push({ mediaUrl, mediaTitle: fileName });
    }
  }

  return { items };
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return h;
}
