import {
  HLS_DRM_TAGS,
  HLS_SUPPORTED_KEY_METHODS,
} from './constants';
import {
  containsDrmKeyword,
  createInspection,
  readAttribute,
} from './manifestShared';
import type {
  MediaManifestInspection,
  MediaManifestVariant,
} from './manifestTypes';

/**
 * 解析 HLS 清单
 * @param text 清单文本
 * @returns 检查结果
 */
export const inspectHlsManifest = (
  text: string,
): MediaManifestInspection => {
  const inspection = createInspection('hls');
  if (!text.includes('#EXTM3U')) {
    return inspection;
  }
  inspection.playlistType = 'media';
  let pendingVariant: MediaManifestVariant | null = null;
  let hasEndList = false;
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      inspection.playlistType = 'master';
      inspection.variantCount += 1;
      pendingVariant = {
        url: '',
        bandwidth: Number(readAttribute(line, 'BANDWIDTH')) || 0,
        resolution: readAttribute(line, 'RESOLUTION'),
      };
      continue;
    }
    if (line.startsWith('#EXTINF:')) {
      inspection.segmentCount += 1;
      const seconds = Number.parseFloat(line.slice('#EXTINF:'.length).split(',')[0]);
      if (Number.isFinite(seconds) && seconds > 0) {
        inspection.durationMs += Math.round(seconds * 1000);
      }
      continue;
    }
    if (line.startsWith('#EXT-X-ENDLIST')) {
      hasEndList = true;
      continue;
    }
    if (
      line.startsWith('#EXT-X-KEY:') ||
      line.startsWith('#EXT-X-SESSION-KEY:')
    ) {
      const method = readAttribute(line, 'METHOD').toUpperCase();
      const uri = readAttribute(line, 'URI');
      if (uri) {
        inspection.urls.push(uri);
      }
      if (method && method !== 'NONE') {
        inspection.encrypted = true;
        if (!HLS_SUPPORTED_KEY_METHODS.includes(method as 'AES-128')) {
          inspection.drm = true;
        }
        if (containsDrmKeyword(line)) {
          inspection.drm = true;
        }
      }
      continue;
    }
    if (line.startsWith('#EXT-X-MAP:')) {
      const uri = readAttribute(line, 'URI');
      if (uri) {
        inspection.urls.push(uri);
      }
      continue;
    }
    if (line.startsWith('#')) {
      continue;
    }
    if (pendingVariant) {
      inspection.variants.push({ ...pendingVariant, url: line });
      pendingVariant = null;
      continue;
    }
    inspection.urls.push(line);
  }

  if (containsDrmKeyword(text)) {
    inspection.drm = true;
  }
  const upperText = text.toUpperCase();
  if (HLS_DRM_TAGS.some((tag) => upperText.includes(tag.toUpperCase()))) {
    inspection.drm = true;
  }
  inspection.live =
    inspection.playlistType === 'media' &&
    inspection.segmentCount > 0 &&
    !hasEndList;
  return inspection;
};
