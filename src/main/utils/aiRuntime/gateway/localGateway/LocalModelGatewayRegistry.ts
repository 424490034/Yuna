// info 本地模型网关注册表：多网关 CRUD、启停、端口分配、持久化与启动自动拉起

import {
  pickLocalModelGatewayPort,
  type LocalModelGatewayConfig,
  type LocalModelGatewayCreateInput,
  type LocalModelGatewayListPayload,
  type LocalModelGatewayRuntimeStatus,
  type LocalModelGatewayUpdateInput,
  type LocalModelGatewayView,
} from '../../../../../shared/ide/localModelGateway';
import {
  collectUsedPorts,
  createLocalModelGatewayId,
  generateLocalModelGatewayApiKey,
  loadLocalModelGatewayConfigs,
  saveLocalModelGatewayConfigs,
} from './localGatewayConfigStore';
import { listLocalIPv4Hosts } from './localGatewaySourceGuard';
import { startGatewayServerWithRetry } from './localGatewayRuntime';
import type { LocalGatewayServer } from './LocalGatewayServer';
import {
  normalizeGatewayHosts,
  resolveInitialVisibleHosts,
} from './localGatewayUtils';
import { buildGatewayView } from './localGatewayView';

// info 本地模型网关注册表
export class LocalModelGatewayRegistry {
  // info 运行中的服务实例
  private readonly servers = new Map<string, LocalGatewayServer>();
  // info 运行时状态
  private readonly statuses = new Map<string, LocalModelGatewayRuntimeStatus>();
  // info 单网关启停串行队列
  private readonly pending = new Map<string, Promise<void>>();

  // info 读取持久化配置
  private readConfigs(): LocalModelGatewayConfig[] {
    return loadLocalModelGatewayConfigs();
  }

  // info 写入持久化配置
  private writeConfigs(configs: LocalModelGatewayConfig[]): void {
    saveLocalModelGatewayConfigs(configs);
  }

  // info 构造列表视图（实时监听状态优先）
  private toView(
    config: LocalModelGatewayConfig,
    availableHosts: string[],
  ): LocalModelGatewayView {
    const running = this.servers.get(config.id)?.isRunning() ?? false;
    return buildGatewayView(
      config,
      running,
      this.statuses.get(config.id),
      availableHosts,
    );
  }

  // info 列出网关与当前可用网卡
  list(): LocalModelGatewayListPayload {
    const configs = this.readConfigs();
    const availableHosts = listLocalIPv4Hosts();
    return {
      gateways: configs.map((config) => this.toView(config, availableHosts)),
      availableHosts,
    };
  }

  // info 读取单条配置
  private findConfig(id: string): LocalModelGatewayConfig | undefined {
    return this.readConfigs().find((config) => config.id === id);
  }

  // info 创建网关（默认启用并立即启动）
  create(input: LocalModelGatewayCreateInput): LocalModelGatewayView {
    const configs = this.readConfigs();
    const used = collectUsedPorts(configs);
    const now = Date.now();
    // info 默认展示全部网卡（入参为空时回退全量）
    const visibleHosts = resolveInitialVisibleHosts(
      input.visibleHosts,
      listLocalIPv4Hosts(),
    );

    const config: LocalModelGatewayConfig = {
      id: createLocalModelGatewayId(),
      name: input.name.trim() || `${input.providerLabel}/${input.modelLabel}`,
      providerId: input.providerId,
      providerLabel: input.providerLabel,
      modelId: input.modelId,
      modelLabel: input.modelLabel,
      protocol: input.protocol,
      lanEnabled: input.lanEnabled,
      apiKey: generateLocalModelGatewayApiKey(),
      port: pickLocalModelGatewayPort(used),
      enabled: true,
      visibleHosts,
      createdAt: now,
      updatedAt: now,
    };

    this.writeConfigs([...configs, config]);
    // info 异步启动，接口立即返回配置
    void this.startById(config.id).catch(() => {});
    return this.toView(config, listLocalIPv4Hosts());
  }

  // info 更新网关配置（连接参数变化时重启）
  update(input: LocalModelGatewayUpdateInput): LocalModelGatewayView {
    const configs = this.readConfigs();
    // info 目标配置索引
    const index = configs.findIndex((config) => config.id === input.id);
    if (index < 0) throw new Error('Gateway not found');

    // info 现有配置
    const current = configs[index];
    const next: LocalModelGatewayConfig = {
      ...current,
      name:
        input.name !== undefined
          ? input.name.trim() || current.name
          : current.name,
      providerId: input.providerId ?? current.providerId,
      providerLabel: input.providerLabel ?? current.providerLabel,
      modelId: input.modelId ?? current.modelId,
      modelLabel: input.modelLabel ?? current.modelLabel,
      protocol: input.protocol ?? current.protocol,
      lanEnabled: input.lanEnabled ?? current.lanEnabled,
      visibleHosts:
        normalizeGatewayHosts(input.visibleHosts) ?? current.visibleHosts,
      updatedAt: Date.now(),
    };

    // info 连接参数是否变化（决定是否需要重启）
    const needsRestart =
      next.providerId !== current.providerId ||
      next.modelId !== current.modelId ||
      next.protocol !== current.protocol ||
      next.lanEnabled !== current.lanEnabled;

    const updatedConfigs = [...configs];
    updatedConfigs[index] = next;
    this.writeConfigs(updatedConfigs);

    // info 启用且运行中/启动中且连接参数变化时重启（启动中变更排队到启动完成后执行）
    const isRunning = this.servers.get(next.id)?.isRunning() ?? false;
    const isStarting = this.statuses.get(next.id)?.starting === true;
    if (needsRestart && next.enabled && (isRunning || isStarting)) {
      void this.restartById(next.id).catch(() => {});
    }
    return this.toView(next, listLocalIPv4Hosts());
  }

  // info 删除网关（先停止再移除配置）
  async remove(id: string): Promise<void> {
    await this.stopById(id).catch(() => {});
    const configs = this.readConfigs().filter((config) => config.id !== id);
    this.writeConfigs(configs);
    this.statuses.delete(id);
  }

  // info 启动指定网关（记录启用态）
  start(id: string): Promise<void> {
    const configs = this.readConfigs();
    const index = configs.findIndex((config) => config.id === id);
    if (index < 0) return Promise.reject(new Error('Gateway not found'));
    if (!configs[index].enabled) {
      configs[index] = { ...configs[index], enabled: true, updatedAt: Date.now() };
      this.writeConfigs(configs);
    }
    return this.startById(id);
  }

  // info 停止指定网关（记录停用态）
  stop(id: string): Promise<void> {
    const configs = this.readConfigs();
    const index = configs.findIndex((config) => config.id === id);
    if (index < 0) return Promise.reject(new Error('Gateway not found'));
    if (configs[index].enabled) {
      configs[index] = { ...configs[index], enabled: false, updatedAt: Date.now() };
      this.writeConfigs(configs);
    }
    return this.stopById(id);
  }

  // info 应用启动时拉起所有启用网关
  async startAllEnabled(): Promise<void> {
    const enabled = this.readConfigs().filter((config) => config.enabled);
    await Promise.allSettled(enabled.map((config) => this.startById(config.id)));
  }

  // info 串行化单网关任务
  private enqueue(id: string, task: () => Promise<void>): Promise<void> {
    const previous = this.pending.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    this.pending.set(id, next);
    void next
      .catch(() => undefined)
      .finally(() => {
        if (this.pending.get(id) === next) this.pending.delete(id);
      });
    return next;
  }

  // info 启动网关内部实现
  private startById(id: string): Promise<void> {
    return this.enqueue(id, async () => {
      const config = this.findConfig(id);
      if (!config) throw new Error('Gateway not found');
      // info 已运行则忽略
      if (this.servers.get(id)?.isRunning()) return;

      this.statuses.set(id, { running: false, starting: true });
      try {
        const used = collectUsedPorts(this.readConfigs(), config.id);
        const started = await startGatewayServerWithRetry(config, used);
        this.servers.set(id, started.server);
        // info 端口变化时回写配置
        if (started.port !== config.port) {
          this.patchPort(id, started.port);
        }
        this.statuses.set(id, { running: true, starting: false });
      } catch (error) {
        this.statuses.set(id, {
          running: false,
          starting: false,
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    });
  }

  // info 停止网关内部实现
  private stopById(id: string): Promise<void> {
    return this.enqueue(id, async () => {
      const server = this.servers.get(id);
      this.statuses.set(id, { running: false, starting: true });
      try {
        await server?.stop();
      } finally {
        this.servers.delete(id);
        this.statuses.set(id, { running: false, starting: false });
      }
    });
  }

  // info 重启网关内部实现
  private restartById(id: string): Promise<void> {
    return this.enqueue(id, async () => {
      // info 直接释放旧实例后重新启动
      const server = this.servers.get(id);
      await server?.stop();
      this.servers.delete(id);
      this.statuses.delete(id);
    }).then(() => this.startById(id));
  }

  // info 回写端口
  private patchPort(id: string, port: number): void {
    const configs = this.readConfigs();
    const index = configs.findIndex((config) => config.id === id);
    if (index < 0) return;
    configs[index] = { ...configs[index], port, updatedAt: Date.now() };
    this.writeConfigs(configs);
  }
}

// info 注册表单例
export const localModelGatewayRegistry = new LocalModelGatewayRegistry();

// info 应用启动自动拉起入口
export async function startAllEnabledLocalModelGateways(): Promise<void> {
  await localModelGatewayRegistry.startAllEnabled();
}
