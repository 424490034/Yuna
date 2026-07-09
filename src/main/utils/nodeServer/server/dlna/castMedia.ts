import path from 'path';
import { LogicFuncProps } from '../../router';
import { castMediaToDLNA, CastOptions } from '../../../dlna';
import {
  dynamicCreateDownloadRouter,
  closeStaticResource,
} from '../../utils/staticResourceHost';
import { store } from '../../store/basicsModel';
import { StoreStorageKey } from '../../../../consts';
import { dlnaManager } from '../../../dlna';

export type DLNACastMediaRequest = CastOptions & { mediaPath?: string };
export type DLNACastMediaResponse = { success: boolean; message: string };

type DLNACastMediaProps = LogicFuncProps<
  DLNACastMediaRequest,
  DLNACastMediaResponse
>;

/**
 * 媒体投屏到指定 DLNA 设备
 */
export default async function ({
  requestBody: { body },
}: DLNACastMediaProps): Promise<DLNACastMediaResponse> {
  const { mediaUrl, mediaPath } = body as DLNACastMediaRequest;

  let finalUrl = mediaUrl;
  if (!finalUrl && mediaPath) {
    const serverIP = dlnaManager.getServerIP();
    const portUnknown = store.get(StoreStorageKey.LocalServePort) as unknown;
    const port =
      typeof portUnknown === 'number' && portUnknown > 0
        ? portUnknown
        : (process.env.NODE_ENV ?? 'production').toLowerCase() === 'development'
          ? 13114
          : 14520;

    const fileName = path.basename(mediaPath);
    const prefix = `dlna-media-path-${Math.abs(hashString(mediaPath))}`;
    try {
      closeStaticResource(prefix);
    } catch { /* noop */ }
    dynamicCreateDownloadRouter({
      absolutePath: mediaPath,
      routePrefix: prefix,
      isMessage: false,
      openFolder: false,
    });
    finalUrl = `http://${serverIP}:${port}/${prefix}/${encodeURIComponent(fileName)}`;
  }

  const result = await castMediaToDLNA({
    ...body,
    mediaUrl: finalUrl as string,
  });
  return result;
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return h;
}
