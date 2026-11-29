/**
 * petChatRpc — 桌宠对话传输层使用的 RPC 调用器类型（与 useRequest 返回的 fetcher 同签名）。
 *
 * 独立类型模块避免 wait / transport / session 之间互相引用形成环。
 */
import type { AxiosRequestConfig } from 'axios';
import type {
  IdeChatRpcBody,
  PetChatMemoryBody,
  PetChatMemoryResponse,
  PetChatRpcResponse,
} from '../../../../../apis/ai/petDesktop';

/** 记忆 RPC 调用器（仅消费 data） */
export type PetChatMemoryFetcher = (
  config?: AxiosRequestConfig<PetChatMemoryBody>,
) => Promise<{ data?: PetChatMemoryResponse } | undefined>;

/** 对话 RPC 调用器（仅消费 data） */
export type PetChatFetcher = (
  config?: AxiosRequestConfig<IdeChatRpcBody>,
) => Promise<{ data?: PetChatRpcResponse } | undefined>;
