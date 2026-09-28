/**
 * Yuna IDE 本地 Provider / Model 读取 API
 *
 * 复用 nodeServer /ide/settings/rpc（NodeIPCServerUrl.IdeSettingsRpc）的
 * 只读 action=get 通道：主渲染应用与 IDE 渲染层共享同一 nodeServer 端口，
 * 从设置快照中读取本地提供商与模型条目（含 codex/claude/antigravity 等 OAuth 提供商）。
 *
 * 脱敏：仅保留展示所需字段（id/displayName/paradigm），
 * 不携带 apiKey / codexAuth / oauthAuth 等密钥字段。
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/** Yuna IDE 本地提供商（脱敏视图：剔除 apiKey/codexAuth/oauthAuth 等密钥字段） */
export interface IdeLocalProvider {
  /** 提供商 id（UserLlmProvider.id，如 codex/claude/antigravity 或自定义 uuid） */
  id: string;
  /** 提供商显示名称 */
  displayName: string;
  /** 请求范式（openai-compatible / anthropic / gemini） */
  paradigm: string;
}

/** Yuna IDE 本地模型条目（UserModelEntry 宽松形状） */
export interface IdeLocalModelEntry {
  /** 条目 id（冻结契约：作为模型下拉菜单 key） */
  id: string;
  /** 归属提供商 id */
  providerId: string;
  /** 显示名称 */
  displayName: string;
  /** 请求模型名 */
  requestName: string;
  /** 是否支持视觉/多模态输入 */
  supportsVision?: boolean;
}

/** /ide/settings/rpc action=get 响应（宽松形状） */
export interface IdeSettingsRpcResponse {
  ok: boolean;
  settings?: {
    models?: {
      providers?: unknown[];
      entries?: unknown[];
    };
  } | null;
  error?: string;
}

/** 读取 Yuna IDE 设置快照（手动触发，action=get） */
export const useIdeSettingsRpcGet = () =>
  useRequest<IdeSettingsRpcResponse, { action: 'get' }>(
    { url: NodeIPCServerUrl.IdeSettingsRpc, method: 'post' },
    { manual: true },
  );
