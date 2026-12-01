// info 来源 DTO 投影：把渠道服务的渠道记录投影为面板「来源」页可用的字段与事实
// info 只做投影、不发请求：数据缺失时留空数组，不伪造事实

import type { SourceDto, SourceFactDto, SourceFieldDto } from '../../../../../../shared/ide/superagent/dto';

/** 来源页面消费的渠道最小形状（投影只读取这些字段） */
export interface SourceChannelShape {
  /** 渠道 id */
  id: string;
  /** 渠道类型（feishu / qq / onebot 等） */
  type: string;
  /** 展示名 */
  name?: string;
  /** 是否启用 */
  isActive?: boolean;
  /** 连接状态（渠道服务给出的原始值） */
  status?: string;
  /** 最近一次错误 */
  lastError?: string;
  /** 账号标识 */
  accountId?: string;
  /** 最近一次连接检查时刻（毫秒） */
  lastCheckedAt?: number;
}

/**
 * 依据渠道记录推导健康状态。
 * 启用的渠道默认按 ready；记录里有连接错误时按 error；未启用的按 starting。
 * @param channel 渠道记录
 * @returns 健康状态
 */
export function sourceHealthOf(channel: SourceChannelShape): SourceDto['health'] {
  const detail = typeof channel.lastError === 'string' ? channel.lastError.trim() : '';
  if (channel.isActive && detail) {
    return { state: 'error', detail };
  }
  return channel.isActive ? { state: 'ready' } : { state: 'starting' };
}

/**
 * 从渠道记录提取可验证事实（不含推测）。
 * @param channel 渠道记录
 * @returns 事实列表
 */
export function sourceFactsOf(channel: SourceChannelShape): SourceFactDto[] {
  const facts: SourceFactDto[] = [];
  if (channel.accountId) {
    facts.push({ label: '账号', value: channel.accountId });
  }
  if (channel.status) {
    facts.push({ label: '连接状态', value: channel.status });
  }
  if (typeof channel.lastCheckedAt === 'number' && Number.isFinite(channel.lastCheckedAt)) {
    facts.push({ label: '最近检查', value: new Date(channel.lastCheckedAt).toISOString() });
  }
  return facts;
}

/**
 * 从渠道记录提取可编辑字段。
 * @param channel 渠道记录
 * @returns 字段列表
 */
export function sourceFieldsOf(channel: SourceChannelShape): SourceFieldDto[] {
  const fields: SourceFieldDto[] = [{ key: 'enabled', type: 'switch', value: channel.isActive === true }];
  if (channel.name !== undefined) {
    fields.push({ key: 'name', type: 'text', value: channel.name });
  }
  return fields;
}

/**
 * 把渠道记录投影为来源 DTO。
 * @param channel 渠道记录
 * @returns 来源 DTO
 */
export function sourceDtoOf(channel: SourceChannelShape): SourceDto {
  return {
    id: channel.id,
    kind: channel.type,
    title: channel.name || channel.id,
    enabled: channel.isActive === true,
    health: sourceHealthOf(channel),
    facts: sourceFactsOf(channel),
    fields: sourceFieldsOf(channel),
  };
}
