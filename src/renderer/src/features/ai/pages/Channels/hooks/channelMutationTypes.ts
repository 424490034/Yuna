// info 渠道变更类型：响应形状与依赖注入
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { ChannelAccountInfo } from '../../../apis/channel';
import type { BotIntegrationConfig, BotStatusOverride } from '../utils/botChannelSource';

// info 渠道配置响应
export interface ChannelConfigResponseData {
  success: boolean;
  error?: string;
  id?: string;
}

// info 变更依赖
export interface MutationDeps {
  integrationsRef: MutableRefObject<BotIntegrationConfig[]>;
  statusOverridesRef: MutableRefObject<BotStatusOverride>;
  mutatingRef: MutableRefObject<number>;
  setIntegrations: Dispatch<SetStateAction<BotIntegrationConfig[]>>;
  setStatusOverrides: Dispatch<SetStateAction<BotStatusOverride>>;
  setError: Dispatch<SetStateAction<string | null>>;
  beginBusy: (actionKey: string) => boolean;
  endBusy: (actionKey: string) => void;
  load: () => Promise<void>;
}

// info 变更操作入参
export interface MutationInput {
  actionKey: string;
  next: BotIntegrationConfig[];
  targetIds: string[];
  override?: { key: string; status: ChannelAccountInfo['status'] };
  failOnSkipped?: boolean;
}
