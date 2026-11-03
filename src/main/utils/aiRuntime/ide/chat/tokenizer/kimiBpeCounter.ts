/**
 * Kimi K2 字节域 BPE 计数后端
 *
 * 与 hfTokenizerCounter 同层的本地精确计数实现，kimi 族专用：
 * 词表为官方 tiktoken.model（163584 条字节 rank 表），经字节域 BPE 直接计数，
 * 无 HF tokenizer.json 依赖（官方不发布 kimi 的 tokenizer.json，转换路径存在
 * 结构性拆点歧义，故走与官方 tiktoken 引擎同语义的字节域合并）。
 *
 * 词表缺失 / SHA 不符时判定不可用，由计量门面统一降级（与 HF 后端同口径）。
 */
import { countKimiTokens, verifyKimiTable } from './kimiBpeCore';
import { resolveTokenizerFamily } from './tokenizerTableCore';
import { TokenDegradeReason, type TokenCountContext, type TokenCounterBackend } from './tokenizerTypes';

/** Kimi 字节域 BPE 计数后端 */
export const kimiBpeCounter: TokenCounterBackend = {
  /** 后端标识 */
  id: 'kimi-byte-bpe',
  /** 可服务的编码族 */
  families: ['kimi'],
  /** 计量层级（本地精确大类；实现为字节域 BPE 而非 HF tokenizer.json） */
  level: 'local-hf-exact',
  /** kimi 词表通过完整性校验才判定为可用 */
  isAvailable(context?: TokenCountContext): boolean {
    if (context?.modelId) {
      return resolveTokenizerFamily(context.modelId, context.vendorId) !== 'kimi' || verifyKimiTable().ok;
    }
    return verifyKimiTable().ok;
  },
  /** 不可用原因映射：未验证 / 摘要不符可观测 */
  describeUnavailable(context?: TokenCountContext): string | undefined {
    if (context?.modelId && resolveTokenizerFamily(context.modelId, context.vendorId) !== 'kimi') {
      return undefined;
    }
    const verdict = verifyKimiTable();
    if (verdict.ok) {
      return undefined;
    }
    if (verdict.reason === TokenDegradeReason.TableUnverified) {
      return TokenDegradeReason.TableUnverified;
    }
    if (verdict.reason === TokenDegradeReason.ShaMismatch) {
      return TokenDegradeReason.ShaMismatch;
    }
    return undefined;
  },
  /** 逐段计数求和（kimi 字节域 BPE） */
  count(texts: readonly string[], context: TokenCountContext): number {
    const family = resolveTokenizerFamily(context.modelId, context.vendorId);
    if (family !== 'kimi') {
      throw new Error(`kimi-byte-bpe 后端不服务该族：${family}`);
    }
    return countKimiTokens(texts);
  },
};
