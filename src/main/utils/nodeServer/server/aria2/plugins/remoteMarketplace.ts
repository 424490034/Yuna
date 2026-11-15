import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  RemoteMarketplaceOrchestrator,
} from '../../../../downloadPlugins/marketplaceRemote';
import type { RemoteMarketplaceInstallOutcome } from '../../../../downloadPlugins/marketplaceRemote/types';
import type { PluginGrantsMap } from '../../../../downloadPlugins/permissionTypes';
import {
  clearMarketplaceSource,
  readMarketplaceSource,
  writeMarketplaceSource,
} from '../../../../downloadPlugins/marketplaceRemote/sourceStore';
import type {
  MarketplaceChannel,
  MarketplaceSource,
  RemoteMarketplaceResult,
} from '../../../../downloadPlugins/marketplaceRemote/types';

/** 读写市场源请求 */
export interface MarketplaceSourceRequest {
  /** 索引地址，传入时写入，省略时读取 */
  url?: string;
  /** 订阅渠道 */
  channel?: MarketplaceChannel;
}

/** 读写市场源响应 */
export interface MarketplaceSourceResponse {
  /** 当前市场源 */
  source: MarketplaceSource | null;
}

/** 远程市场安装请求 */
export interface RemoteMarketplaceInstallRequest {
  /** 插件标识 */
  id: string;
  /** 用户是否已确认权限差异 */
  confirm?: boolean;
  /** 用户授予的可选权限 */
  grants?: PluginGrantsMap;
}

/** 远程市场安装响应 */
export type RemoteMarketplaceInstallResponse = RemoteMarketplaceInstallOutcome;

type SourceProps = LogicFuncProps<
  MarketplaceSourceRequest,
  MarketplaceSourceResponse
>;

type InstallProps = LogicFuncProps<
  RemoteMarketplaceInstallRequest,
  RemoteMarketplaceInstallResponse
>;

/**
 * 读取或写入远程市场源
 * @param props 请求参数
 * @returns 当前市场源
 */
export default async function updateOrReadMarketplaceSource({
  requestBody,
}: SourceProps): Promise<MarketplaceSourceResponse> {
  const body = requestBody.body ?? {};
  if (typeof body.url === 'string') {
    const url = body.url.trim();
    if (!url) {
      await clearMarketplaceSource();
      return { source: null };
    }
    return {
      source: await writeMarketplaceSource({
        url,
        channel: body.channel ?? 'stable',
      }),
    };
  }
  return { source: await readMarketplaceSource() };
}

/**
 * 查询远程市场
 * @returns 远程市场状态与条目
 */
export async function listRemoteMarketplace(): Promise<RemoteMarketplaceResult> {
  const registry = await getDownloadPluginRegistryAsync();
  const orchestrator = new RemoteMarketplaceOrchestrator({ registry });
  return orchestrator.list();
}

/**
 * 刷新远程市场
 * @returns 远程市场状态与条目
 */
export async function refreshRemoteMarketplace(): Promise<RemoteMarketplaceResult> {
  const registry = await getDownloadPluginRegistryAsync();
  const orchestrator = new RemoteMarketplaceOrchestrator({ registry });
  return orchestrator.refresh();
}

/**
 * 安装远程市场插件
 * @param props 请求参数
 * @returns 安装结果
 */
export async function installRemoteMarketplacePlugin({
  requestBody,
}: InstallProps): Promise<RemoteMarketplaceInstallResponse> {
  const { id, confirm, grants } = requestBody.body;
  if (!id || typeof id !== 'string') {
    throw new Error('插件标识不能为空');
  }
  const registry = await getDownloadPluginRegistryAsync();
  const orchestrator = new RemoteMarketplaceOrchestrator({ registry });
  return orchestrator.install(id, { confirm, grants });
}

/**
 * 更新远程市场插件
 * @param props 请求参数
 * @returns 更新结果
 */
export async function updateRemoteMarketplacePlugin({
  requestBody,
}: InstallProps): Promise<RemoteMarketplaceInstallResponse> {
  const { id, confirm, grants } = requestBody.body;
  if (!id || typeof id !== 'string') {
    throw new Error('插件标识不能为空');
  }
  const registry = await getDownloadPluginRegistryAsync();
  const orchestrator = new RemoteMarketplaceOrchestrator({ registry });
  return orchestrator.update(id, { confirm, grants });
}
