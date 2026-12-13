/**
 * MiniMax 本地精确计数后端
 *
 * MiniMax M1–M3.x 使用自有词表，与 OpenAI 编码差异显著，按 OpenAI 口径估算会系统性偏离。
 * 这里复用 IDE 原生 token 模块的 MiniMax 编码做本地精确计数（词表随原生产物分发，零网络），
 * 与 OpenAI 族走原生词表的口径一致。
 *
 * 原生模块或该编码缺失时后端判定为不可用，由计量门面按降级链落到近似 / 校准层，
 * 既不阻断会话，也不误报为精确值。
 */
import { countTokens, isEncodingAvailable } from '../../../native/nativeTokenCore';
import type { TokenCounterBackend } from './tokenizerTypes';

/** MiniMax 编码标识（与原生产物 Encoding 表一致） */
const MINIMAX_ENCODING = 'MiniMax';

/** MiniMax 本地精确计数后端 */
export const minimaxTokenizerCounter: TokenCounterBackend = {
  /** 后端标识 */
  id: 'native-minimax',
  /** 可服务的编码族 */
  families: ['minimax'],
  /** 计量层级（本地精确，与 OpenAI 族同为精确层） */
  level: 'local-exact',
  /** 原生模块加载出 MiniMax 编码时才可用 */
  isAvailable(): boolean {
    return isEncodingAvailable(MINIMAX_ENCODING);
  },
  /** 逐段按 MiniMax 词表计数求和 */
  count(texts: readonly string[]): number {
    return countTokens([...texts], MINIMAX_ENCODING);
  },
};
