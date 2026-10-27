/**
 * 凭据轮换重置账号级状态（GAP-6）
 *
 * 口径：凭据/密钥轮换（换 key、换账号）后，账号级保留态必须失效——否则新账号沿用旧 key 的
 * 失效配置与冷却。账号级与端点级分层：
 * - 账号级（换 key 后重置）：AiRuntimeCore.runtimeConfig 单例缓存（含 apiKey + 模型目录 +
 *   capabilities）、鉴权轮换粘性与冷却（lastGoodKey/pools/keySignature）；
 * - 端点级（换 key 保留）：模型能力推断、思考回放端点闩锁等——同端点换 key 仍成立，重置会重复踩坑。
 *
 * 两个触发点复用本入口（幂等，可重复调用）：
 * - provider-service.updateAccount（账号库权威写入，runtimeConfig 实际读取源）
 * - settingsRpc action='set'（IDE 设置改 key 路径，经迁移同步到账号库）
 *
 * 各步独立失败不影响其余（单步异常被吞并记录，保证凭据保存主流程不中断）。
 */
import { getAiRuntimeCore } from './AiRuntimeCore';
import { clearAuthRotationState } from './authRotationFetch';
import { aiLogger } from '../../logger';

/**
 * 凭据变更后重置账号级状态：
 * 1. 清 AiRuntimeCore.runtimeConfig 缓存 → 下次 resolve 用新 key 重新解析模型目录/capabilities
 * 2. 清鉴权轮换状态 → 不再沿用旧 key 的粘性与冷却（lastGoodKey/pools/keySignature）
 *
 * @param reason 触发原因（日志观测用）
 */
export function resetAccountStateOnCredentialChange(reason: string): void {
  // info 清 runtimeConfig 缓存：换 key 后不再沿用旧失效配置（模型目录随下次 resolve 重解析）
  try {
    getAiRuntimeCore().clearConfigCache();
    aiLogger.info(`[credentialRotation] 已清 runtimeConfig 缓存（${reason}），下次请求重新解析模型目录`);
  } catch (error) {
    aiLogger.warn(`[credentialRotation] 清 runtimeConfig 缓存失败（${reason}）: ${String(error)}`);
  }

  // info 清鉴权轮换状态：清除旧 key 的账号粘性与冷却，新 key 不继承旧失效态
  try {
    clearAuthRotationState();
    aiLogger.info(`[credentialRotation] 已清鉴权轮换状态（${reason}）`);
  } catch (error) {
    aiLogger.warn(`[credentialRotation] 清鉴权轮换状态失败（${reason}）: ${String(error)}`);
  }
}
