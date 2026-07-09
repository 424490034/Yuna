import { NodeIPCServerUrl } from '../../consts/request';
import { request } from '../../utils/request';

export function lastWallpaperRequest() {
  return request({
    url: NodeIPCServerUrl.DesktopWallpaperLastVideo,
    method: 'post',
  });
}

export function nextWallpaperRequest() {
  return request({
    url: NodeIPCServerUrl.DesktopWallpaperNextVideo,
    method: 'post',
  });
}

export function wallpaperOpenOrCloseRequest() {
  return request({
    url: NodeIPCServerUrl.DesktopWallpaperOpenOrClose,
    method: 'post',
  });
}
