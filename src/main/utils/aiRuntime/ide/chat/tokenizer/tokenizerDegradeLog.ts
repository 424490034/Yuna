/**
 * 计量降级可观测
 *
 * 降级事件接入现有 ai 日志通道（warn 级别）；
 * 同表同原因仅首次输出，防止会话热路径刷屏。
 */
import { aiLogger } from '../../../../logger';

/** 已告警的降级键（表 id + 原因） */
const warnedKeys = new Set<string>();

/**
 * 输出降级告警（同键仅首次）
 *
 * @param key 去重键（编码族 + 表 id + 原因）
 * @param message 告警内容（不含凭据与请求体）
 */
export function warnTokenizerDegradeOnce(key: string, message: string): void {
  if (warnedKeys.has(key)) {
    return;
  }
  warnedKeys.add(key);
  aiLogger.warn(`[tokenizer] ${message}`);
}

/**
 * 重置告警去重状态（测试与词表热更新场景使用）
 */
export function resetTokenizerDegradeWarnState(): void {
  warnedKeys.clear();
}
