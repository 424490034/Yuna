/**
 * usePluginClientSlots — 装配插件 UI 槽位（渲染层）。
 *
 * 链路：调用 plugins:getClientEntries 取已启用插件的客户端入口 →
 * U6 全套：多入口按 combo 端点单请求拉取（失败逐个回退单文件端点）→
 * 逐个激活槽位贡献 → 组件卸载时按插件回收。
 *
 * 口径：
 *   - 只有平台环境（有 yunaShell 且能取到 nodeServer 基址）才执行
 *   - 基址取 nodeServer API 前缀（getServePort + /api）：源码端点挂在 nodeServer
 *     的 /api 下，与页面自身 origin 无关（dev 下页面在 vite 源）
 *   - 单个插件激活失败只告警，不影响其他插件与宿主
 *   - isolation.style 域的插件包回传给调用方（样式 scoped 安装面）
 *   - 同一入口清单（插件集合与入口 rev 未变）的重新装配直接沿用上一代实例：
 *     revision 变化（变更广播 / 首轮轮询基线）不等于插件变化，重建会让插件丢掉
 *     已注册的运行时状态（主题活动、定时器、订阅），并产生「旧实例仍在回调、新实例尚未注册」的窗口
 */
import { useEffect, useMemo, useState } from 'react';
import { bytesToBase64 } from '@deepseek-ai/dsh-util-crypto';

import { getServePort } from '../../../config/setupAxios';
import { bindDshConfigFormsShell, registerDshConfigNamespaceAlias } from '../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge';
import {
  activatePluginClientSlots,
  adoptPluginClientSlots,
  deactivatePluginClientSlots,
  deactivatePluginClientSlotsExcept,
  openPluginActivationEpoch,
} from '../extensions/pluginSlotActivator';
import { applySyncedConfigs } from '../extensions/dshRuntime/syncedConfig';
import { PLUGIN_CLIENT_FETCH_TIMEOUT_MS, putPluginClientSource } from '../extensions/pluginClientLoader';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 客户端入口视图（与主进程 PluginClientEntryView 同形） */
export interface PluginClientEntryPayload {
  /** 插件 id（贡献键） */
  pluginId: string;
  /** 插件展示名 */
  pluginName: string;
  /** 包名（package.json name；同步配置按包名寻址） */
  packageName?: string;
  /** 宿主下发的顶层 volatile 同步配置值 */
  config?: Record<string, unknown>;
  /** 安装目录 */
  installDir: string;
  /** 客户端入口源码地址 */
  entryUrl: string;
  /** 声明槽位 */
  declaredSlots: string[];
  /** 官方 dsh.client.inject 包名依赖边 */
  inject?: string[];
  /** 官方 dsh.client.external 精确模块表请求 */
  external?: string[];
  /** 官方 dsh.client.immediately 一阶段预取 */
  immediately?: boolean;
  /** 官方 dsh.client.isolation（style 域 → 样式 scoped 安装） */
  isolation?: 'script' | 'style' | 'scriptandstyle';
}

/** hook 出参（isolation 消费面 + 装配完成信号） */
export interface UsePluginClientSlotsResult {
  /** 声明 style 隔离域的插件包 id 集合（dshDocumentStyles scoped 安装输入） */
  styleIsolatedOwners: ReadonlySet<string>;
  /** 装配成功代次（清单拉取/装配成功时自增：供轮询侧确认快照已真正落地，失败时可重试） */
  assembledVersion: number;
}

/** hook 入参 */
export interface UsePluginClientSlotsOptions {
  /** 平台 shell（null 表示非平台环境，不执行） */
  shell: ShellApi | null;
  /** 插件变更版本号（变化时重新装配） */
  revision: number;
}

/**
 * 当前最新装配代次（模块级）
 *
 * effect 重跑 / 卸载即开启新代；旧代在 await 返回后发现代次已过期，立即停手，
 * 由激活层代次围栏保证旧代次不会顶掉或回收新代次已注册的贡献。
 */
let assemblyGeneration = 0;

/**
 * 已装配完成的代次持有面（供「入口清单未变」的重新装配沿用）
 */
interface AssembledPlugins {
  /** 入口清单指纹（工作区作用域 + 插件集合 + 入口 rev + 声明面） */
  fingerprint: string;
  /** 装配所属工作区根（null 无工作区） */
  workspaceRoot: string | null;
  /** 装配代次 */
  generation: number;
  /** 本代已激活的插件 id */
  pluginIds: string[];
  /** 各插件入口签名（pluginId → 签名；工作区切换时未变化插件沿用实例） */
  signatures: Map<string, string>;
}

/** 跨插件受限并发上限（单插件内部仍由激活层串行链保证互斥） */
export const PLUGIN_CLIENT_ACTIVATION_CONCURRENCY = 4;

/** combo 分片请求并发上限（避免占满同域连接池） */
const COMBO_FETCH_CONCURRENCY = 4;

/** 当前仍持有贡献的装配代次 */
let assembledPlugins: AssembledPlugins | null = null;

/** 装配启动序号（每次 effect 重跑或首次装配自增；用于区分「重跑」与「真卸载」） */
let assemblyRunSeq = 0;

function entrySignatureOf(entry: PluginClientEntryPayload): string {
  return [
    entry.entryUrl,
    (entry.declaredSlots ?? []).join(','),
    (entry.inject ?? []).join(','),
    (entry.external ?? []).join(','),
    entry.isolation ?? '',
    entry.immediately === true ? '1' : '0',
  ].join('\u0001');
}

/**
 * 计算入口清单指纹
 *
 * 只包含影响装配结果的字段：工作区作用域变化必须重建（先 teardown 旧贡献），
 * 入口 rev 变化（文件更新）与声明面变化同样重建；展示名等纯描述字段不参与。
 *
 * @param entries 入口清单
 * @param workspaceRoot 入口清单所属工作区根
 * @returns 指纹
 */
function fingerprintOfEntries(entries: PluginClientEntryPayload[], workspaceRoot: string | null): string {
  const entriesKey = entries
    .map((entry) => `${entry.pluginId}\u0001${entrySignatureOf(entry)}`)
    .sort()
    .join('\u0002');
  return `${workspaceRoot ?? ''}\u0003${entriesKey}`;
}

/**
 * 生成入口签名表（pluginId → 单插件入口签名）
 *
 * @param entries 入口清单
 * @returns 签名表
 */
function signaturesOfEntries(entries: PluginClientEntryPayload[]): Map<string, string> {
  return new Map(entries.map((entry) => [entry.pluginId, entrySignatureOf(entry)]));
}

/**
 * 装配插件客户端槽位
 *
 * @param options shell 与刷新版本
 * @returns isolation 消费面（style 隔离插件集合）
 */
export function usePluginClientSlots(options: UsePluginClientSlotsOptions): UsePluginClientSlotsResult {
  const { shell, revision } = options;
  // info 基址只在运行时读取一次：nodeServer API 前缀（源码分发端点所在源）
  const baseUrl = useMemo(
    () => (typeof window !== 'undefined' ? `http://127.0.0.1:${getServePort()}/api` : ''),
    [],
  );
  // info style 隔离插件集合（状态态持有：本轮装配产出，供 dshDocumentStyles 订阅）
  const [styleIsolated, setStyleIsolated] = useState<ReadonlySet<string>>(new Set());
  // info 装配成功代次（每次清单拉取并落地后自增，供轮询侧确认快照已装配）
  const [assembledVersion, setAssembledVersion] = useState(0);

  useEffect(() => {
    if (!shell || !baseUrl) {
      return;
    }
    // info configForms 服务数据面依赖 shell（plugins:getConfig/saveConfig RPC）：激活前绑定
    bindDshConfigFormsShell(shell);
    // info 装配代次由激活层统一发号（单调递增）：清单取回后才发号，拉清单失败不推进代次；
    //      旧代次在激活层会被代次围栏拦下，不会出现「旧代次回收掉新代次贡献」的窗口
    let cancelled = false;
    let generation = -1;
    const activated: string[] = [];
    /** 本轮装配启动序号（清理回调据此判断是否已被新一代接替） */
    let runSeq = 0;
    /** 本轮实际落地的入口指纹（清理时登记为可复用持有） */
    let installedFingerprint = '';

    /** 本代是否仍有效（卸载或新一代启动后旧代必须停手） */
    const isCurrent = (): boolean =>
      !cancelled && generation >= 0 && generation === assemblyGeneration;

    /** 回收本代已激活贡献（旧代让位与卸载共用；只回收仍归本代的插件） */
    const releaseActivated = (): void => {
      if (generation < 0) {
        activated.length = 0;
        return;
      }
      for (const pluginId of activated) {
        deactivatePluginClientSlots(pluginId, generation);
      }
      activated.length = 0;
    };

    const run = async () => {
      // info 启动序号自增必须同步发生：清理回调的「真卸载」判定依赖它
      assemblyRunSeq += 1;
      runSeq = assemblyRunSeq;
      let entries: PluginClientEntryPayload[] | null = null;
      let workspaceRoot: string | null = null;
      try {
        const result = (await shell.invoke('plugins:getClientEntries', { baseUrl })) as {
          ok?: boolean;
          entries?: PluginClientEntryPayload[];
          workspaceRoot?: string | null;
        };
        if (result?.ok && Array.isArray(result.entries)) {
          entries = result.entries;
          workspaceRoot = typeof result.workspaceRoot === 'string' ? result.workspaceRoot : null;
        }
      } catch {
        // info 拉取失败保持当前已装配状态，不回退旧工作区清单
      }
      if (cancelled) {
        return;
      }
      if (!entries) {
        // info 获取清单失败：仅在已有装配时继续持有当前代次（卸载仍可正常回收），
        //      不推进代次、不改变已装配插件，也不复用旧工作区清单
        if (assembledPlugins) {
          generation = assembledPlugins.generation;
          assemblyGeneration = generation;
          installedFingerprint = assembledPlugins.fingerprint;
          activated.push(...assembledPlugins.pluginIds);
        }
        return;
      }
      // info 入口清单未变的重新装配（revision 抖动 / 轮询基线）：沿用上一代实例与贡献，
      //      不销毁插件、不重跑 apply，避免主题/订阅/定时器类插件在替换窗口里读到半成品状态
      const fingerprint = fingerprintOfEntries(entries, workspaceRoot);
      const nextSignatures = signaturesOfEntries(entries);
      if (assembledPlugins && assembledPlugins.fingerprint === fingerprint) {
        // info 同指纹分支不重挂插件，但同步配置可能已变化：必须按最新值写入已有激活
        applySyncedConfigs(entries);
        generation = assembledPlugins.generation;
        assemblyGeneration = generation;
        installedFingerprint = fingerprint;
        activated.push(...assembledPlugins.pluginIds);
        setAssembledVersion((value) => value + 1);
        return;
      }
      // info 新一批清单到达：先写入同步配置值，激活前已有最新值可读
      applySyncedConfigs(entries);
      // info 工作区切换：旧工作区贡献必须先整体 teardown，再装配新工作区清单；
      //      同工作区内的清单变化则按入口签名局部沿用未变化插件，避免无谓重建
      const previousAssembled = assembledPlugins;
      const workspaceChanged =
        previousAssembled !== null && previousAssembled.workspaceRoot !== workspaceRoot;
      const reusableSignatures = new Map(
        workspaceChanged ? [] : previousAssembled?.signatures ?? [],
      );
      const reusableIds = new Set(
        previousAssembled && !workspaceChanged
          ? previousAssembled.pluginIds.filter(
              (pluginId) =>
                nextSignatures.has(pluginId) &&
                reusableSignatures.get(pluginId) === nextSignatures.get(pluginId),
            )
          : [],
      );
      assembledPlugins = null;
      if (workspaceChanged) {
        deactivatePluginClientSlotsExcept(new Set());
      }
      generation = openPluginActivationEpoch();
      assemblyGeneration = generation;
      installedFingerprint = fingerprint;
      if (!isCurrent()) {
        return;
      }
      // info 设置命名空间 = 插件包名（Loader 条目 id）：激活前登记「命名空间 → 安装目录」，
      //      让插件侧 configForms.get(namespace) 与宿主侧 configForms.get(贡献键) 命中同一 controller
      for (const entry of entries) {
        registerDshConfigNamespaceAlias(entry.pluginName, entry.installDir);
      }
      // info 清单收缩回收：上一代遗留但已不在当前清单内的插件贡献先清掉（保留清单内旧贡献
      //      直到各自被重新激活/局部沿用，避免逐插件替换时出现闪空）
      deactivatePluginClientSlotsExcept(new Set(entries.map(pluginIdOfEntry)));
      // info 局部沿用：入口签名未变的插件直接持有原贡献并认领到新代次，不重跑求值与 apply
      for (const pluginId of reusableIds) {
        if (adoptPluginClientSlots(pluginId, generation)) {
          activated.push(pluginId);
        }
      }
      const adoptedIds = new Set(activated);
      // info U-isolation：style 隔离插件集合（含 style 域的 isolation 值）
      setStyleIsolated(
        new Set(
          entries
            .filter((entry) => entry.isolation === 'style' || entry.isolation === 'scriptandstyle')
            .map((entry) => pluginIdOfEntry(entry)),
        ),
      );
      // info U6 全套 combo：多入口单请求拉取（bundle 源码缓存按 combo URL 键共享）；
      //      combo 失败（403/500/网络）时整体回退逐个单文件端点，保底不劣于旧链路
      await prefetchViaCombo(entries, baseUrl).catch(() => undefined);
      // info 官方 immediately 一阶段预取语义（U7）：声明了 immediately 的 bundle 先行激活
      //      （引导层先于常规序；官方语义是模块图预取，宿主以激活顺序 lite 等价）
      const ordered = [...entries].sort(
        (a, b) => Number(b.immediately === true) - Number(a.immediately === true),
      );
      const pending = ordered.filter(
        (entry) => !reusableIds.has(entry.pluginId) || !adoptedIds.has(entry.pluginId),
      );
      /** 单插件激活（失败隔离：异常按失败结果记录，不中断其他插件） */
      const activateOne = async (entry: PluginClientEntryPayload): Promise<void> => {
        // info 激活循环防崩：activatePluginClientSlots 内部异常（如插槽渲染期插件缺陷）
        //      不许中断后续插件装配——统一按失败结果记录并继续（诊断面保留完整逐插件结果）
        const activation = await activatePluginClientSlots({
          pluginId: entry.pluginId,
          entryUrl: entry.entryUrl,
          declaredSlots: entry.declaredSlots,
          // info 同步配置寻址信息透传（激活器按包名创建/更新 Config 对象）
          ...(entry.packageName ? { packageName: entry.packageName } : {}),
          ...(entry.config ? { config: entry.config } : {}),
          // info U-assets：nodeServer API 基址（require.asset 解析宿主资产 URL 用）
          baseUrl,
          // info 官方 dsh.client 字段透传（模块图占位注册/预取排序；U7）
          ...(entry.inject?.length ? { inject: entry.inject } : {}),
          ...(entry.external?.length ? { external: entry.external } : {}),
          ...(entry.immediately ? { immediately: true } : {}),
          // info isolation 透传（U-isolation；激活层记录诊断面）
          ...(entry.isolation ? { isolation: entry.isolation } : {}),
          // info 装配代次：旧代次的激活在激活层直接让位，不会顶掉新代次已注册的入口
          ownerEpoch: generation,
        }).catch((error: unknown): { ok: false; registeredSlots: never[]; error: string } => ({
          ok: false,
          registeredSlots: [],
          error: `activation-crashed: ${error instanceof Error ? error.message : String(error)}`,
        }));
        if (activation.ok) {
          activated.push(entry.pluginId);
        }
      };
      // info 官方 Remote 装配包（api-remotes）必须先完成异步 apply（挂载全部 remote.<ns>），
      //      否则 session-controller 等依赖 remote.session 的客户端会先打开控制流并终局失败；
      //      只排序这一核心装配行，其余入口维持受限并发激活（避免把 immediately 当作通用依赖屏障）
      const remoteAssemblyIndex = pending.findIndex(
        (entry) => entry.packageName === '@deepseek-ai/dsh-api-remotes',
      );
      if (remoteAssemblyIndex >= 0) {
        const [remoteAssemblyEntry] = pending.splice(remoteAssemblyIndex, 1);
        if (remoteAssemblyEntry) {
          await activateOne(remoteAssemblyEntry);
        }
      }
      // info 跨插件受限并发批量激活：同一 pluginId 的互斥
      //      仍由激活层串行链保证；代次过期后不再派发新任务，在途任务收敛后统一回收本代贡献
      /** 下一个待派发入口下标 */
      let nextIndex = 0;
      /** 本批并发工人数（不超过官方并发上限） */
      const workerCount = Math.min(PLUGIN_CLIENT_ACTIVATION_CONCURRENCY, pending.length);
      /** 逐个取入口激活的工人集合 */
      const workers = Array.from({ length: workerCount }, async () => {
        while (isCurrent()) {
          const index = nextIndex;
          nextIndex += 1;
          if (index >= pending.length) {
            return;
          }
          const entry = pending[index];
          if (!entry) {
            return;
          }
          await activateOne(entry);
        }
      });
      await Promise.all(workers);
      if (!isCurrent()) {
        // info 旧代让位：已激活贡献立即回收，避免与新代叠加
        releaseActivated();
        return;
      }
      // info 本轮装配完成：登记为可复用持有（下一轮同指纹装配直接沿用）
      if (isCurrent() && installedFingerprint) {
        assembledPlugins = {
          fingerprint: installedFingerprint,
          workspaceRoot,
          generation,
          pluginIds: [...activated],
          signatures: nextSignatures,
        };
        setAssembledVersion((value) => value + 1);
      }
    };

    void run();

    return () => {
      cancelled = true;
      // info 卸载/重跑不清销毁插件实例：重跑由新一代替换（同指纹直接沿用），
      //      真卸载才在微延迟后回收，避免「清单未变也重建」丢掉插件运行时状态
      if (generation < 0 || !installedFingerprint) {
        activated.length = 0;
        return;
      }
      const heldGeneration = generation;
      const heldPluginIds = [...activated];
      activated.length = 0;
      // info 真卸载判定：新一代装配会在同步阶段推进启动序号，届时本回调直接退出
      setTimeout(() => {
        if (assemblyRunSeq !== runSeq) {
          return;
        }
        if (assembledPlugins && assembledPlugins.generation === heldGeneration) {
          assembledPlugins = null;
        }
        for (const pluginId of heldPluginIds) {
          deactivatePluginClientSlots(pluginId, heldGeneration);
        }
      }, 0);
    };
  }, [shell, baseUrl, revision]);

  return { styleIsolatedOwners: styleIsolated, assembledVersion };
}

/** 插件包身份键（combo 寻址与隔离集合共用；官方按包名，宿主用贡献键） */
function pluginIdOfEntry(entry: PluginClientEntryPayload): string {
  return entry.pluginId;
}

/**
 * 拉取 combo 组合脚本并按节头预写各入口源码缓存（失败静默，该片回退单文件链路）
 *
 * @param entries 入口清单（按 pluginId 回查 entryUrl）
 * @param batches 分片清单
 * @param baseUrl nodeServer API 基址
 */
async function fetchComboBatches(
  entries: PluginClientEntryPayload[],
  batches: ComboItem[][],
  baseUrl: string,
): Promise<void> {
  /** 拉取单个 combo 分片并预写各入口源码缓存（失败静默，该片回退单文件链路） */
  const fetchBatch = async (batch: ComboItem[]): Promise<void> => {
    try {
      // info combo 内容寻址 rev：与官方 comboRevision 同口径（各入口 rev 按序哈希在端点侧重算）；
      //      条目带上入口 rev，端点校验不一致时拒绝服务新字节
      const comboUrl = `${baseUrl}/ide/plugin/combo?items=${encodeComboItems(batch)}`;
      // info combo 单请求同样带超时：挂起会阻塞整轮装配（预取在所有激活之前）
      const response = await fetch(comboUrl, {
        signal: AbortSignal.timeout(PLUGIN_CLIENT_FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`plugin-client-combo-failed: ${response.status}`);
      }
      const script = await response.text();
      // info combo 响应是各入口源码按序拼接（节头 //# sourceURL=<键>@<rev>）：必须按节切分后
      //      再按「各入口自己的 URL」预写缓存。若把整段组合脚本写进每个入口缓存，激活层按
      //      插件身份求值时会执行全部插件的模块代码，把他人贡献挂到当前插件名下（重复入口
      //      与身份串台）。切分失败则整片放弃预取，回退逐个单文件端点
      const sections = splitComboScript(script);
      for (const item of batch) {
        const entry = entries.find((candidate) => candidate.pluginId === item.key);
        const section = sections.get(item.key);
        if (entry && section) {
          putPluginClientSource(entry.entryUrl, section);
        }
      }
    } catch {
      // info 单片失败静默：该片各入口回退单文件链路（loadPluginClientModule 原路径）
    }
  };
  // info 分片并行拉取（解析/等待逐片完成，失败互不阻断）
  let nextBatch = 0;
  const workerCount = Math.min(COMBO_FETCH_CONCURRENCY, batches.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextBatch < batches.length) {
        const index = nextBatch;
        nextBatch += 1;
        const batch = batches[index];
        if (!batch) {
          return;
        }
        await fetchBatch(batch);
      }
    }),
  );
}

/**
 * combo 批量预取（U6 全套）：把全部入口编码成 items 按 URL 字节预算分片单请求拉取。
 *
 * 官方分区语义（partitionComboRecords）：生成 URL 不得超过 MAX_COMBO_URL_BYTES
 * （3KB）保守上限，超预算即切下一片。宿主等价：items 是 base64url JSON，按
 * 「URL 总字节 ≤ 预算」贪心分区逐片请求；单片失败不阻断其余片（各自回退单文件）。
 * 源码经 pluginClientLoader 的 URL 键缓存预写，激活层命中不再逐个往返。
 *
 * 两阶段（官方 WebBootBatchPhase）：immediately 行先成 bootstrap 批次拉取，完成后再
 * 拉取 application 批次，保证引导层先于常规序到达。
 *
 * @param entries 入口清单
 * @param baseUrl nodeServer API 基址
 */
async function prefetchViaCombo(entries: PluginClientEntryPayload[], baseUrl: string): Promise<void> {
  if (entries.length < 2) {
    // info 单入口无组合收益，直接走既有单文件链路
    return;
  }
  const items: ComboItem[] = entries.map((entry) => {
    const url = new URL(entry.entryUrl);
    const rev = url.searchParams.get('rev');
    return {
      key: entry.pluginId,
      installDir: entry.installDir,
      path: url.searchParams.get('path') ?? '',
      // info 入口修订号透传：端点按 rev 校验内容寻址（缺省不校验）
      ...(rev ? { rev } : {}),
    };
  });
  if (items.some((item) => !item.path)) {
    return;
  }
  // info 两阶段划分：immediately 入口归 bootstrap，其余归 application；无立即入口时全部走 application
  const bootstrapKeys = new Set(
    entries.filter((entry) => entry.immediately === true).map((entry) => entry.pluginId),
  );
  const bootstrapItems = items.filter((item) => bootstrapKeys.has(item.key));
  const applicationItems = items.filter((item) => !bootstrapKeys.has(item.key));
  if (bootstrapItems.length > 0) {
    await fetchComboBatches(entries, partitionComboItems(bootstrapItems), baseUrl);
  }
  if (applicationItems.length > 0) {
    await fetchComboBatches(entries, partitionComboItems(applicationItems), baseUrl);
  }
}

/**
 * combo 组合脚本节头（官方 prepareSource 生成：`//# sourceURL=<入口键>@<rev>`）
 *
 * 入口键后紧跟可选 `@` + 12 位 hex rev；按行首锚定，避免误切源码内的同名字样。
 */
const COMBO_SECTION_HEADER = /^\/\/# sourceURL=(.+?)(?:@[0-9a-f]{12})?\s*$/gm;

/**
 * 按节头切分组合脚本（组合响应的各入口源码段）
 *
 * 逐节得到「入口键 → 该入口源码」，供激活层按各入口自身 URL 缓存；
 * 无节头时返回空表（调用方放弃本片预取，改走单文件端点）。
 *
 * @param script 组合响应全文
 * @returns 入口键 → 该入口源码（去首尾空白；保持原序）
 */
export function splitComboScript(script: string): Map<string, string> {
  const sections = new Map<string, string>();
  const matches = [...script.matchAll(COMBO_SECTION_HEADER)];
  matches.forEach((match, index) => {
    const key = match[1]?.trim();
    if (!key) {
      return;
    }
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < matches.length ? (matches[index + 1]?.index ?? script.length) : script.length;
    sections.set(key, script.slice(start, end).trim());
  });
  return sections;
}

/**
 * combo 条目（渲染层寻址描述；rev 为入口内容修订号，缺省不校验）
 */
export interface ComboItem {
  /** 寻址键（唯一；诊断与节头标注用） */
  key: string;
  /** 插件安装目录 */
  installDir: string;
  /** 插件内入口相对路径 */
  path: string;
  /** 入口内容修订号（端点按 rev 校验内容寻址；缺省不校验） */
  rev?: string;
}

/**
 * combo items 编码（base64url；渲染层无 Buffer，用 btoa + UTF-8 桥）
 *
 * @param items 编码条目
 * @returns base64url 文本
 */
function encodeComboItems(items: ComboItem[]): string {
  const json = JSON.stringify(items);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** combo URL 字节预算（官方 MAX_COMBO_URL_BYTES：3KB 保守上限的宿主条目化等价） */
export const MAX_COMBO_URL_BYTES = 3 * 1024;

/**
 * 按生成 URL 总字节贪心分区（官方 partitionComboRecords 同构）
 *
 * @param items 全部 combo 条目
 * @returns 分片清单（保持原序；单片 items 编码后 URL 不超预算）
 */
export function partitionComboItems(items: ComboItem[]): ComboItem[][] {
  const batches: ComboItem[][] = [];
  let current: ComboItem[] = [];
  const projectedBytes = (batch: ComboItem[]): number =>
    `/ide/plugin/combo?items=${encodeComboItems(batch)}`.length;
  for (const item of items) {
    const candidate = [...current, item];
    if (projectedBytes(candidate) <= MAX_COMBO_URL_BYTES) {
      current = candidate;
      continue;
    }
    if (current.length > 0) {
      batches.push(current);
      current = [item];
    } else {
      // info 单条目即超预算：仍独立成片（端点侧接受任意长度 items；预算只约束分片粒度）
      batches.push([item]);
      current = [];
    }
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}
