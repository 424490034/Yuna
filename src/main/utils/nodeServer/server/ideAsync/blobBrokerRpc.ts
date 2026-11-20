/**
 * 图像外链托管 RPC
 *
 * 口径：
 * - stats 返回缓存/节省统计与不含令牌的配置摘要；
 * - clear 只清空内容寻址缓存，累计统计保留；
 * - clear-unsupported 清除 provider「不支持远端引用」标记，恢复外链改写；
 * - 任何异常都返回 ok=false，不影响设置页继续使用。
 */

import type { LogicFuncProps } from '../../router';
import {
  getBlobBrokerService,
  type BlobBrokerStatusPayload,
} from '../../../aiRuntime/ide/chat/blobBroker/service';

/** 请求体 */
export interface BlobBrokerRpcReq {
  /** 动作：stats 查询 / clear 清空缓存 / clear-unsupported 清除不支持标记 */
  action?: 'stats' | 'clear' | 'clear-unsupported';
}

/** 响应体 */
export interface BlobBrokerRpcResp extends Partial<BlobBrokerStatusPayload> {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** clear 动作移除的条目数 */
  cleared?: number;
  /** clear-unsupported 动作移除的标记数 */
  clearedUnsupported?: number;
}

/** 路由 props 别名 */
type Props = LogicFuncProps<BlobBrokerRpcReq, BlobBrokerRpcResp>;

/**
 * 处理图像外链托管 RPC
 * @param body 请求体
 * @returns 响应体
 */
export async function handleBlobBrokerRpc(
  body: BlobBrokerRpcReq,
): Promise<BlobBrokerRpcResp> {
  const action =
    body.action === 'clear'
      ? 'clear'
      : body.action === 'clear-unsupported'
        ? 'clear-unsupported'
        : 'stats';
  try {
    const service = getBlobBrokerService();
    if (action === 'clear') {
      const cleared = await service.clearCache();
      const status = service.status();
      return { ok: true, cleared, ...status };
    }
    if (action === 'clear-unsupported') {
      const clearedUnsupported = service.clearRemoteReferenceUnsupported();
      const status = service.status();
      return { ok: true, clearedUnsupported, ...status };
    }
    return { ok: true, ...service.status() };
  } catch (error) {
    const message = error instanceof Error ? error.message : '图像外链托管操作失败';
    return { ok: false, error: message };
  }
}

/** /ide/blob-broker/rpc：统计查询与缓存清理 */
export default async function (props: Props): Promise<BlobBrokerRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as BlobBrokerRpcReq;
  return handleBlobBrokerRpc(body);
}
