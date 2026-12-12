/**
 * osaImportRemoveRpc — SA（Super Agent）删除「从 IDE 导入」的模型服务（宿主侧治本）
 *
 * SA 设置里的模型服务有两类来源：
 * - ui 来源（OSA settings 覆盖层）：OSA 原生 DELETE 即可删净；
 * - config 来源（宿主桥接投影进 config.yaml）：OSA 侧删除只清掉 settings 覆盖层，
 *   本体来自 osaConfigBridge 每次启动重写 config.yaml——不删源头下次启动又回来。
 *
 * 本 RPC 删源头：
 * - gateway（网关模式投影）：清 settings 快照顶层的 superAgentGateway 标记（网关本身
 *   是 IDE 资产，只断开 SA 绑定，不删网关）；
 * - direct（直连投影）：把账户 id 追加进快照 osaExcludedProviders 排除表（IDE 自己的
 *   提供商不受影响，只是不再投影给 SA）。
 *
 * 然后立即重写 config.yaml 并重启 osa-server（config::ORIGINAL/providers::BASE 是
 * 进程级静态，必须重启才能重新读；动态端口 + 反代懒启动使重启对前端无感，失败的
 * 请求由前端重试）。返回重启后的端口供代理校验。
 */
import type { LogicFuncProps } from '../../router';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { syncOsaConfigFromIde } from '../../../osa/serverHost/osaConfigBridge';
import { osaDataDir, stopOsaServer } from '../../../osa/serverHost/osaServerHost';

/** 删除请求体 */
export interface OsaImportRemoveBody {
  /** OSA 侧 provider 名（config.yaml providers 段键名；用于日志与账户反查） */
  providerName?: string;
  /** 导入方式：gateway = 网关模式投影；direct = 直连投影 */
  kind?: 'gateway' | 'direct';
  /** direct 删除时对应的上游账户 id（加投影排除表用） */
  accountId?: string;
}

export type OsaImportRemoveResp = {
  ok: boolean;
  error?: string;
};

/** 快照最小形状（只关心本 RPC 读写的那几个顶层域） */
interface BridgeSnapshot {
  superAgentGateway?: unknown;
  osaExcludedProviders?: unknown;
  models?: { providers?: { id?: string }[] };
}

/** 从快照 providers 反查 providerName 对应的账户 id（direct 删除未带 accountId 时兜底） */
function accountIdByProviderName(snapshot: BridgeSnapshot | undefined, providerName: string): string {
  const hit = (snapshot?.models?.providers ?? []).find((p) => (p.id ?? '').replace(/\W/g, '-') === providerName);
  return hit?.id ?? '';
}

export default async function (
  props: LogicFuncProps<Record<string, unknown>, unknown>,
): Promise<OsaImportRemoveResp> {
  try {
    const body = (props?.requestBody?.body ?? {}) as OsaImportRemoveBody;
    const providerName = String(body.providerName ?? '').trim();
    const store = getIdeYunaSettingsStore();
    const snapshot = (store.get(StoreStorageKey.IdeYunaSettingsStore) as BridgeSnapshot | undefined) ?? {};
    const next: Record<string, unknown> = { ...snapshot };
    // 类别判定：网关模式标记里的 providerName 命中即网关投影（显式 kind 可覆盖）；
    // 其余按直连投影处理（账户 id 从快照 providers 按名字反查）
    const marker = (snapshot.superAgentGateway ?? null) as { providerName?: string } | null;
    const kind =
      body.kind === 'gateway' || body.kind === 'direct'
        ? body.kind
        : marker && providerName && marker.providerName === providerName
          ? 'gateway'
          : 'direct';
    if (kind === 'gateway') {
      // 网关模式：只清标记（下次桥接回落直连投影或模板默认，不再投影网关）
      delete next.superAgentGateway;
    } else {
      // 直连：账户 id 加排除表（请求未带时从快照 providers 按名字反查）。
      // 排除表按裸账户 id 存（osaConfigBridge.accountKeyOf 同口径剥 ocp-/oc- 前缀），
      // 桥接匹配时对快照 providerId 做同样的剥前缀比对
      const rawId = String(body.accountId ?? '').trim() || accountIdByProviderName(snapshot, providerName);
      const accountId = rawId.replace(/^oc[p]?-/, '');
      if (!accountId) {
        return { ok: false, error: 'account-not-found' };
      }
      const prev = Array.isArray(snapshot.osaExcludedProviders) ? snapshot.osaExcludedProviders : [];
      if (!prev.includes(accountId)) {
        next.osaExcludedProviders = [...prev, accountId];
      }
    }
    store.set(StoreStorageKey.IdeYunaSettingsStore, next);
    // 重写 config.yaml（排除表/标记已生效），再停掉 osa-server——下次代理请求懒启动
    // 时 ensureOsaServer 会用新 config + 新密钥环境变量拉起（config::ORIGINAL 是进程
    // 级静态，不重启读不到新投影）
    await syncOsaConfigFromIde(osaDataDir());
    await stopOsaServer();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
