/**
 * vast.ai 账户面板服务：密钥、余额、优惠搜索、实例开关 / 销毁、忽略 / 收藏机器。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SecretStore } from './remoteSecrets';
import { VastApi, type VastInstanceDetail } from './vastApi';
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
import type { SafeStorageLike } from './openRouterService';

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
}
