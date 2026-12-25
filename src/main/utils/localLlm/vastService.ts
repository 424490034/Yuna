/**
 * vast.ai 账户面板服务：密钥、余额、优惠搜索、实例开关 / 销毁、忽略 / 收藏机器。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SecretStore } from './remoteSecrets';
import { VastApi, type VastInstanceDetail } from './vastApi';
import type { RentalDirectory, RentalInfo } from '../../../shared/localLlm/remoteSshTypes';
import type {
  MachineLists,
  MarkMachineRequest,
  OfferFilter,
  OfferSearch,
  VastStatus,
} from '../../../shared/localLlm/remote';
import {
  addFavorite,
  addIgnored,
  ignoreFilePath,
  readMachines,
  removeFavorite,
  removeIgnored,
} from './vastMachines';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 加密存储端口
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

// 本机记录的租用名单
export interface RentalsFile {
  // 由本应用租下的实例 id
  app: number[];
  // 附着使用的他人实例 id
  attached: number[];
}

// 服务依赖
export interface VastServiceDeps {
  dir: string;
  safeStorage?: SafeStorageLike;
  fetchImpl?: typeof fetch;
}

// vast.ai 服务
export class VastService {
  private readonly secrets: SecretStore;
  private readonly api: VastApi;
  private lastError: string | null = null;

  constructor(private readonly deps: VastServiceDeps) {
    this.secrets = new SecretStore({
      available: () => deps.safeStorage?.isEncryptionAvailable() ?? false,
      encrypt: (text) => deps.safeStorage?.encryptString(text) ?? Buffer.alloc(0),
      decrypt: (data) => deps.safeStorage?.decryptString(data) ?? '',
      readFile: async (file) => {
        try {
          return await fs.readFile(file, 'utf8');
        } catch {
          return null;
        }
      },
      writeFile: async (file, data) => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, JSON.stringify(data, null, 2), 'utf8');
      },
      env: process.env,
      homedir: os.homedir(),
      join: (...parts: string[]) => path.join(...parts),
      filePath: path.join(deps.dir, 'remote-secrets.json'),
    });
    this.api = new VastApi({
      key: () => this.resolveKey(),
      fetch: deps.fetchImpl,
    });
  }

  // 找到要用的密钥与来源
  private async resolveKey(): Promise<string | null> {
    const found = await this.secrets.vastKey();
    return found?.value ?? null;
  }

  // 当前状态
  async status(): Promise<VastStatus> {
    const found = await this.secrets.vastKey();
    let credit: number | null = null;
    if (found) {
      try {
        credit = (await this.api.currentUser()).credit;
        this.lastError = null;
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error);
      }
    }
    return {
      keySaved: !!found,
      keySource: found?.source ?? null,
      credit,
      error: this.lastError,
    };
  }

  // 保存（加密）或删除密钥
  async setKey(key: string): Promise<void> {
    await this.secrets.setVastKey(key);
    this.lastError = null;
  }

  // 搜索优惠
  async searchOffers(filter: OfferFilter): Promise<OfferSearch> {
    return this.api.searchOffers(filter);
  }

  // 账户下全部实例
  async instances(): Promise<VastInstanceDetail[]> {
    return this.api.listInstances();
  }

  // 实例操作
  async instanceAction(id: number, action: 'start' | 'stop' | 'destroy'): Promise<void> {
    if (action === 'start') await this.api.startInstance(id);
    else if (action === 'stop') await this.api.stopInstance(id);
    else await this.api.destroyInstance(id);
  }

  // 机器列表文件
  private machinesFile(): string {
    return ignoreFilePath();
  }

  // 读取忽略 / 收藏
  async machines(): Promise<MachineLists> {
    return readMachines(this.machinesFile());
  }

  // 标记机器：ignore / favorite 增删
  async markMachine(
    kind: 'ignore' | 'favorite',
    req: MarkMachineRequest,
  ): Promise<MachineLists> {
    const file = this.machinesFile();
    const request = {
      machineId: req.machineId,
      note: req.note,
      gpu: req.gpu,
      hostId: req.hostId,
      dph: req.dph ?? null,
    };
    if (kind === 'ignore') return addIgnored(request, file);
    return addFavorite(request, file);
  }

  // 取消标记
  async unmarkMachine(kind: 'ignore' | 'favorite', machineId: number): Promise<MachineLists> {
    const file = this.machinesFile();
    if (kind === 'ignore') return removeIgnored(machineId, file);
    return removeFavorite(machineId, file);
  }

  // 租用名单文件
  private rentalsFile(): string {
    return path.join(this.deps.dir, 'rentals.json');
  }

  // 读取租用名单
  async rentals(): Promise<RentalsFile> {
    const raw = await readJson<unknown>(this.rentalsFile(), null);
    const r = (raw ?? {}) as Record<string, unknown>;
    const nums = (v: unknown): number[] =>
      Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [];
    return { app: nums(r.app), attached: nums(r.attached) };
  }

  // 实例 ssh 信息的同步缓存（运行前刷新）
  private rentalCache = new Map<number, RentalInfo>();
  // 最近一次 ssh 失败备注
  private rentalNotes = new Map<number, string>();

  // 拉取实例的 ssh 路线并缓存
  async refreshRental(id: number): Promise<RentalInfo | null> {
    const detail = await this.api.showInstance(id);
    if (!detail) {
      this.rentalCache.delete(id);
      return null;
    }
    const info: RentalInfo = {
      rentalId: id,
      label: detail.label || `instance ${id}`,
      running: detail.status === 'running',
      routes: detail.routes,
    };
    this.rentalCache.set(id, info);
    return info;
  }

  // ssh 运行器用的实例目录
  rentalDirectory(): RentalDirectory {
    return {
      info: (rentalId) => this.rentalCache.get(rentalId) ?? null,
      note: (rentalId, message) => {
        this.rentalNotes.set(rentalId, message);
      },
    };
  }

  // 最近一次运行器记录的失败备注
  rentalNote(rentalId: number): string | null {
    return this.rentalNotes.get(rentalId) ?? null;
  }

  // 保存租用名单
  private async saveRentals(next: RentalsFile): Promise<void> {
    await writeJsonAtomic(this.rentalsFile(), next);
  }

  // 租下一台实例：记录唯一标签防重复租
  async rent(offerId: number, opts: { diskGb: number; label: string }): Promise<{ contractId: number }> {
    const image = 'vastai/base-image';
    const { contractId } = await this.api.rent({
      offerId,
      image,
      diskGb: Math.max(10, Math.floor(opts.diskGb) || 30),
      label: opts.label,
      // 只租实例：不在启动脚本里安装引擎
      onstart: '',
    });
    const rentals = await this.rentals();
    if (!rentals.app.includes(contractId)) {
      await this.saveRentals({ ...rentals, app: [...rentals.app, contractId] });
    }
    return { contractId };
  }

  // 附着使用账户里已有的实例
  async attach(instanceId: number): Promise<RentalsFile> {
    const rentals = await this.rentals();
    const next: RentalsFile = {
      app: rentals.app,
      attached: rentals.attached.includes(instanceId)
        ? rentals.attached
        : [...rentals.attached, instanceId],
    };
    await this.saveRentals(next);
    return next;
  }

  // 停止使用一个实例（不销毁）
  async detach(instanceId: number): Promise<RentalsFile> {
    const rentals = await this.rentals();
    const next: RentalsFile = {
      app: rentals.app.filter((id) => id !== instanceId),
      attached: rentals.attached.filter((id) => id !== instanceId),
    };
    await this.saveRentals(next);
    return next;
  }
}
