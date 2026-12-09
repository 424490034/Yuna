/**
 * assetUrl — 桌宠静态素材相对路径改写（/pet-asset 动画、/pet-meme 贴纸）。
 *
 * 桌宠窗页面 origin 并非 nodeServer，直接使用相对路径必然 404；
 * 此处统一改写为 127.0.0.1:<port>/api 绝对地址，端口优先读 store 动态值。
 */
import { StoreStorageKey } from '../../../../../consts/storage';

/** 素材静态路由前缀（主进程 petApi 下发的相对路径约定） */
const PET_ASSET_PATH_PREFIX = '/pet-asset/';

/** 表情贴纸静态路由前缀（/pet-meme/<root>/<名称>.png） */
const PET_MEME_PATH_PREFIX = '/pet-meme/';

/** 宠物头像静态路由前缀（/pet-avatar/<root>） */
const PET_AVATAR_PATH_PREFIX = '/pet-avatar/';

/** 读取 nodeServer 端口（优先 store 动态值，缺省按环境回退 dev/prod 约定端口） */
const resolveServePort = (): number => {
  /** store 动态端口 */
  const portUnknown = window.electron?.store?.get(StoreStorageKey.LocalServePort);
  const portNum = typeof portUnknown === 'number' ? portUnknown : NaN;
  if (!Number.isNaN(portNum) && portNum > 0) {
    return portNum;
  }
  const env = (process.env.NODE_ENV ?? 'production').toLowerCase();
  return env === 'development' ? 13114 : 14520;
};

/** 把主进程下发的 /pet-asset/ 或 /pet-meme/ 相对路径改写为 nodeServer 绝对地址 */
export const resolvePetAssetUrl = (url: string): string => {
  if (
    !url.startsWith(PET_ASSET_PATH_PREFIX) &&
    !url.startsWith(PET_MEME_PATH_PREFIX) &&
    !url.startsWith(PET_AVATAR_PATH_PREFIX)
  ) {
    return url;
  }
  return `http://127.0.0.1:${resolveServePort()}/api${url}`;
};
