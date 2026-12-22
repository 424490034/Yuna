/**
 * vast.ai key 与 Hugging Face token：应用内输入的值加密保存（Electron safeStorage），并支持环境变量 / CLI 文件回退。
 */

// 密钥种类
type SecretKind = 'vast' | 'hf';

// 密钥存储依赖
export interface SecretStoreDeps {
  // 是否可加密
  available: () => boolean;
  encrypt: (plain: string) => Buffer;
  decrypt: (data: Buffer) => string;
  // 读文件文本（不存在 / 读不了返回 null）
  readFile: (filePath: string) => Promise<string | null>;
  // 原子写 JSON
  writeFile: (filePath: string, data: unknown) => Promise<void>;
  env: Record<string, string | undefined>;
  homedir: string;
  join: (...parts: string[]) => string;
  // remote-secrets.json
  filePath: string;
}

// 密钥接口
export interface RemoteSecrets {
  vastKey(): Promise<{ value: string; source: string } | null>;
  hfToken(): Promise<{ value: string; source: string } | null>;
  setVastKey(value: string): Promise<void>;
  setHfToken(value: string): Promise<void>;
  scrub(text: string): string;
}

// 抹除时的最短密钥长度
const MIN_SCRUB_LENGTH = 8;

// 密钥存储
export class SecretStore implements RemoteSecrets {
  // 见过的所有密钥值，用于 scrub 日志
  private readonly known = new Set<string>();

  constructor(private readonly deps: SecretStoreDeps) {}

  // 读取已保存的加密密钥
  private async readSaved(): Promise<Partial<Record<SecretKind, string>>> {
    const text = await this.deps.readFile(this.deps.filePath);
    if (!text) return {};
    try {
      const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as Record<string, unknown>;
      const out: Partial<Record<SecretKind, string>> = {};
      for (const k of ['vast', 'hf'] as const) {
        const b64 = raw?.[k];
        if (typeof b64 !== 'string' || !b64) continue;
        try {
          const plain = this.deps.decrypt(Buffer.from(b64, 'base64')).trim();
          if (plain) out[k] = plain;
        } catch {
          // 换了登录账户或机器，解密失败视为未保存
        }
      }
      return out;
    } catch {
      return {};
    }
  }

  // 读取文本并去掉空白
  private async readTrimmed(filePath: string): Promise<string | null> {
    const t = (await this.deps.readFile(filePath))?.trim();
    return t ? t : null;
  }

  // 记住密钥值
  private remember(value: string | undefined | null): void {
    if (value && value.length >= MIN_SCRUB_LENGTH) this.known.add(value);
  }

  // 按优先级查找：应用内保存 → 环境变量 → CLI 文件
  private async lookup(kind: SecretKind): Promise<{ value: string; source: string } | null> {
    const { env, homedir, join } = this.deps;
    const found: { value: string; source: string }[] = [];
    const add = (value: string | null | undefined, source: string): void => {
      const v = value?.trim();
      if (!v) return;
      this.remember(v);
      found.push({ value: v, source });
    };
    add((await this.readSaved())[kind], 'saved in this app');
    if (kind === 'vast') {
      add(env.VAST_API_KEY, 'VAST_API_KEY environment variable');
      const files: string[] = [];
      if (env.XDG_CONFIG_HOME) files.push(join(env.XDG_CONFIG_HOME, 'vastai', 'vast_api_key'));
      files.push(join(homedir, '.config', 'vastai', 'vast_api_key'), join(homedir, '.vast_api_key'));
      for (const f of files) add(await this.readTrimmed(f), `vastai CLI (${f})`);
    } else {
      add(env.HF_TOKEN, 'HF_TOKEN environment variable');
      const files: string[] = [];
      if (env.HF_HOME) files.push(join(env.HF_HOME, 'token'));
      files.push(join(homedir, '.cache', 'huggingface', 'token'));
      for (const f of files) add(await this.readTrimmed(f), `Hugging Face CLI (${f})`);
    }
    return found[0] ?? null;
  }

  // vast.ai key
  vastKey(): Promise<{ value: string; source: string } | null> {
    return this.lookup('vast');
  }

  // HF token
  hfToken(): Promise<{ value: string; source: string } | null> {
    return this.lookup('hf');
  }

  // 保存（空串 = 删除）
  private async save(kind: SecretKind, value: string): Promise<void> {
    const v = value.trim();
    const file: Record<string, string> = {};
    // 保留另一条密钥的密文
    const text = await this.deps.readFile(this.deps.filePath);
    if (text) {
      try {
        const raw = JSON.parse(text) as Record<string, unknown>;
        for (const k of ['vast', 'hf']) {
          if (typeof raw[k] === 'string' && raw[k]) file[k] = raw[k] as string;
        }
      } catch {
        // 读不了就覆盖
      }
    }
    if (v) {
      if (!this.deps.available()) {
        throw new Error(
          'This PC cannot encrypt the key for saving. Set it as an environment variable instead (VAST_API_KEY or HF_TOKEN).',
        );
      }
      this.remember(v);
      file[kind] = this.deps.encrypt(v).toString('base64');
    } else {
      delete file[kind];
    }
    await this.deps.writeFile(this.deps.filePath, file);
  }

  // 保存 vast.ai key
  setVastKey(value: string): Promise<void> {
    return this.save('vast', value);
  }

  // 保存 HF token
  setHfToken(value: string): Promise<void> {
    return this.save('hf', value);
  }

  // 从文本中抹去已知密钥（长的先替换）
  scrub(text: string): string {
    let out = text;
    for (const s of [...this.known].sort((a, b) => b.length - a.length)) {
      out = out.split(s).join('***');
    }
    return out;
  }
}
