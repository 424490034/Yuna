/**
 * Gateway RPC辅助函数
 * 封装OpenClaw Gateway的RPC调用
 */
import { safeRpc } from '../../../server/openclaw/instance';

/**
 * 写入SOUL.md到Agent workspace
 * 经agents.files.set RPC调用完成写入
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
 * 经chat.inject RPC调用完成注入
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
