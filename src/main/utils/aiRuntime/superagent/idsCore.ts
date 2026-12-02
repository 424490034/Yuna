// info 确定性 ID 与 Thread 键推导核心：同输入必得同 id，供幂等与跨重启找回
// info 零运行时依赖（仅 node:crypto），供主进程与单测共享

import { createHash } from 'node:crypto';

/**
 * 由若干字符串派生稳定 id（SHA-256 前 32 位十六进制）。
 * 用 JSON 序列化避免 'a'+'bc' 与 'ab'+'c' 拼接碰撞。
 * @param values 参与派生的字符串序列
 * @returns 32 位十六进制 id
 */
export function keyOf(...values: string[]): string {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 32);
}

/** Trigger id 派生入参 */
export interface TriggerIdInput {
  /** 来源类别 */
  source: string;
  /** 来源实例标识 */
  sourceId: string;
  /** 事件所属对象 id */
  objectId: string;
  /** 事件时刻（来源给出的稳定时间戳） */
  at: string;
}

/**
 * 派生 Trigger id：同来源同对象同时刻得同 id，支持接受两次只建一张工单的幂等。
 * @param input 派生入参
 * @returns Trigger id
 */
export function createTriggerId(input: TriggerIdInput): string {
  return keyOf('trigger', input.source, input.sourceId, input.objectId, input.at);
}

/** Thread 键推导入参（按来源判别） */
export type ThreadKeySource =
  | { kind: 'github-pr'; repo: string; number: number }
  | { kind: 'github-issue'; repo: string; number: number }
  | { kind: 'channel'; type: string; account: string; chat: string; topic?: string }
  | { kind: 'ide'; threadId: string }
  | { kind: 'cron'; taskId: string }
  | { kind: 'ci'; repo: string; runId: string; pr?: number };

/**
 * 推导稳定 threadKey：同一对象在不同进程重启后必须算出相同 key。
 * @param src 来源判别入参
 * @param nodeId 节点分区键（可选，多主机扩展预留；首期不传）
 * @returns threadKey（带 nodeId 前缀时形如 `<nodeId>/<key>`）
 */
export function deriveThreadKey(src: ThreadKeySource, nodeId?: string): string {
  const body = deriveThreadKeyBody(src);
  return nodeId ? `${nodeId}/${body}` : body;
}

/**
 * 推导 threadKey 主体（不含 nodeId 前缀）。
 * @param src 来源判别入参
 * @returns threadKey 主体
 */
function deriveThreadKeyBody(src: ThreadKeySource): string {
  switch (src.kind) {
    case 'github-pr':
      return `github:pr:${src.repo}:${src.number}`;
    case 'github-issue':
      return `github:issue:${src.repo}:${src.number}`;
    case 'channel':
      // info 有话题按话题，无话题退化为 chat 级
      return src.topic
        ? `channel:${src.type}:${src.account}:${src.chat}:${src.topic}`
        : `channel:${src.type}:${src.account}:${src.chat}`;
    case 'ide':
      return `ide:thread:${src.threadId}`;
    case 'cron':
      return `cron:${src.taskId}`;
    case 'ci':
      // info 有 PR 关联时并入该 PR 的 Thread
      return src.pr !== undefined
        ? `github:pr:${src.repo}:${src.pr}`
        : `ci:${src.repo}:${src.runId}`;
  }
}
