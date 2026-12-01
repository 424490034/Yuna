/**
 * petPackMarketRpc — 桌宠素材包市场 RPC（POST /ai/petDesktop/pack-market）
 *
 * 设置页素材包 tab 消费：
 * - list：市场清单 + 已安装状态合并视图（root 命中扫描登记即已装）；
 * - install：按分包下载安装（下载中心通道，进度经返回前的 onProgress 缓存由 status 轮询取）；
 * - uninstall：卸载分包并清理 userData/pet 相关文件；
 * - cancel：取消安装中的下载。
 */
import type { LogicFuncProps } from '../../../router';
import { collectPetPacks } from './petAssets';
import { pushPetSettingsSnapshot } from '../../../../petDesktop/petIdeEventBridge';
import {
  cancelInstall,
  installPack,
  isInstalling,
  listMarketCatalog,
  uninstallPack,
  type PetPackInstallProgress,
} from '../../../../petDesktop/petPackMarket';

/** 市场条目视图（清单 + 安装态合并） */
export interface PetPackMarketView {
  /** 分包标识 */
  id: string;
  /** 展示名 */
  label: string;
  /** 描述 */
  description: string;
  /** 包含宠物（id + 展示名 + 头像 assets 相对路径） */
  pets: Array<{ id: string; label: string; avatar: string }>;
  /** 是否已安装（任一宠物 root 已登记） */
  installed: boolean;
  /** 安装中 */
  installing: boolean;
}

/** 状态缓存（packId → 最近进度；install 为后台任务，设置页轮询 status 消费进度与终态） */
const latestProgress = new Map<string, PetPackInstallProgress>();

/** 请求体（action 分派） */
interface PetPackMarketBody {
  /** 动作 */
  action?: 'list' | 'install' | 'uninstall' | 'cancel' | 'status';
  /** 分包标识 */
  packId?: string;
}

/** 响应体 */
export interface PetPackMarketResponse {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 市场视图（list） */
  items?: PetPackMarketView[];
  /** 是否安装中（status） */
  installing?: boolean;
  /** 最近进度（status） */
  progress?: PetPackInstallProgress;
  /** 卸载移除的实例 id 列表（uninstall） */
  removedPets?: string[];
}

type Props = LogicFuncProps<PetPackMarketBody, PetPackMarketResponse>;

/** 收窄非空字符串 */
const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** 组装市场视图（清单 × 扫描登记合并） */
function buildMarketView(): PetPackMarketView[] {
  /** 已登记 root 集合 */
  const registeredRoots = new Set(collectPetPacks().map((pack) => pack.root));
  return listMarketCatalog().map((item) => ({
    id: item.id,
    label: item.label,
    description: item.description,
    pets: item.pets.map((petId) => ({
      id: petId,
      label: item.petLabels[petId] ?? petId,
      avatar: item.avatars[petId] ?? '',
    })),
    installed: item.pets.some((petId) => registeredRoots.has(petId)),
    installing: isInstalling(item.id),
  }));
}

/** /ai/petDesktop/pack-market 入口（按 action 分派） */
export default async (requestData: Props): Promise<PetPackMarketResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 动作名（缺省 list） */
  const action = asText(body.action) || 'list';
  /** 分包标识 */
  const packId = asText(body.packId);

  if (action === 'list') {
    return { ok: true, items: buildMarketView() };
  }

  if (action === 'install') {
    if (!packId) {
      return { ok: false, error: 'invalid-pack-id' };
    }
    // info 长任务立即受理：下载解压后台执行，进度与终态经 status 轮询消费（避免 HTTP 长挂超时）
    if (isInstalling(packId)) {
      return { ok: false, error: 'installing' };
    }
    latestProgress.set(packId, { stage: 'downloading', percent: 0 });
    void installPack(packId, (progress) => {
      latestProgress.set(packId, progress);
    }).then(
      (result) => {
        latestProgress.set(packId, { stage: 'done', installedPets: result.installedPets });
        // info 安装完成即推送快照（携带最新 packs），桌宠窗口与设置页热生效
        pushPetSettingsSnapshot();
      },
      (error: unknown) => {
        latestProgress.set(packId, {
          stage: 'done',
          error: error instanceof Error ? error.message : 'install-failed',
        });
      },
    );
    return { ok: true };
  }

  if (action === 'uninstall') {
    if (!packId) {
      return { ok: false, error: 'invalid-pack-id' };
    }
    if (isInstalling(packId)) {
      return { ok: false, error: 'installing' };
    }
    try {
      const result = await uninstallPack(packId);
      latestProgress.delete(packId);
      // info 卸载完成即推送快照（携带最新 packs），桌宠窗口热生效
      pushPetSettingsSnapshot();
      return { ok: true, removedPets: result.removedPets };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'uninstall-failed',
      };
    }
  }

  if (action === 'cancel') {
    if (!packId) {
      return { ok: false, error: 'invalid-pack-id' };
    }
    return { ok: cancelInstall(packId) };
  }

  if (action === 'status') {
    if (!packId) {
      return { ok: false, error: 'invalid-pack-id' };
    }
    const progress = latestProgress.get(packId);
    return {
      ok: true,
      installing: isInstalling(packId),
      ...(progress ? { progress } : {}),
    };
  }

  return { ok: false, error: 'invalid-action' };
};
