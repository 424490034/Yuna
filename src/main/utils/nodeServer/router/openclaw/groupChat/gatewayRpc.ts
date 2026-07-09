/**
 * Gateway RPC辅助函数
 * 封装OpenClaw Gateway的RPC调用
 * 参照agents-uni/chat的SOUL.md写入方式
 */
import { safeRpc } from '../../../server/openclaw/instance';

/**
 * 写入SOUL.md到Agent workspace
 * 参照agents-uni/chat的agents.files.set RPC调用
 * @param agentId Agent ID
 * @param content SOUL.md文件内容
 */
export async function writeSoulMdToAgent(
  agentId: string,
  content: string,
): Promise<void> {
  await safeRpc('agents.files.set', {
    agentId,
    name: 'SOUL.md',
    content,
  });
}

/**
 * 向Agent注入运行时消息
 * 参照agents-uni/chat的chat.inject RPC调用
 * @param agentId Agent ID
 * @param message 注入的消息内容
 * @param label 消息标签
 */
export async function injectToAgent(
  agentId: string,
  message: string,
  label: string,
): Promise<void> {
  await safeRpc('chat.inject', {
    agentId,
    message,
    label,
  });
}
