/**
 * cordisLoggerAdapter — 把 cordis 内部日志接到宿主主日志。
 *
 * 背景：Loader 导入插件失败时经 ctx.logger.error 上报；宿主未提供 logger 服务时
 * 该调用链路静默丢失（表现为插件「莫名未激活」，排障无从下手）。本适配器把
 * cordis 全部内部日志统一转入 aiLogger，保持宿主单一日志面。
 */
import util from 'node:util';

import type { Context } from '@deepseek-ai/cordis';

import { aiLogger } from '../../../../logger';

/** cordis 单条日志方法集合 */
interface CordisLogLevelMethods {
  /** 调试日志 */
  debug: (...args: unknown[]) => void;
  /** 信息日志 */
  info: (...args: unknown[]) => void;
  /** 告警日志 */
  warn: (...args: unknown[]) => void;
  /** 错误日志 */
  error: (...args: unknown[]) => void;
}

/** cordis logger 服务形态：可按 scope 取子日志，自身也是根日志 */
export type CordisLoggerAdapter = ((scope: string) => CordisLogLevelMethods) & CordisLogLevelMethods;

/**
 * 把任意异常/值归一为可读文本
 *
 * @param value 原始日志参数
 * @returns 归一文本
 */
function toText(value: unknown): string {
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`;
  }
  return typeof value === 'string' ? value : util.format(value);
}

/**
 * 按级别构造日志方法（前缀标注 cordis 来源与 scope）
 *
 * @param level 宿主日志方法
 * @param scope 插件/组件名（缺省为 root）
 * @returns 单条日志方法
 */
function buildLevelMethods(
  level: 'debug' | 'info' | 'warn' | 'error',
  scope: string,
): (...args: unknown[]) => void {
  return (...args: unknown[]) => {
    const text = args.map(toText).join(' ');
    aiLogger[level](`[cordis${scope ? `:${scope}` : ''}] ${text}`);
  };
}

/**
 * 创建 cordis logger 适配器（函数 + 根级别方法）
 *
 * @returns logger 适配器
 */
export function createCordisLoggerAdapter(): CordisLoggerAdapter {
  const adapter = ((scope: string) => ({
    debug: buildLevelMethods('debug', scope),
    info: buildLevelMethods('info', scope),
    warn: buildLevelMethods('warn', scope),
    error: buildLevelMethods('error', scope),
  })) as CordisLoggerAdapter;
  adapter.debug = buildLevelMethods('debug', '');
  adapter.info = buildLevelMethods('info', '');
  adapter.warn = buildLevelMethods('warn', '');
  adapter.error = buildLevelMethods('error', '');
  return adapter;
}

/**
 * 把 logger 适配器挂到 cordis 根 Context
 *
 * @param ctx cordis 根 Context
 */
export function mountCordisLogger(ctx: Context): void {
  const provide = (ctx as unknown as { provide?: (key: string, service: unknown) => unknown }).provide;
  if (typeof provide !== 'function') {
    throw new Error('cordis context does not expose provide()');
  }
  provide.call(ctx, 'logger', createCordisLoggerAdapter());
}
