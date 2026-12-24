/**
 * 自定义 llama.cpp 构建目录的持久化与可执行文件解析。
 */
import fs from 'node:fs';
import path from 'node:path';

// 自定义构建配置
export interface LocalLlmBuildConfig {
  // llama.cpp 构建目录
  directory: string;
}

// 模型到构建目录的固定映射
export type LocalLlmModelBuildConfig = Record<string, string>;

// 配置文件路径
export function buildConfigPath(configDir: string): string {
  return path.join(configDir, 'llama-build.json');
}

// 模型级构建配置文件路径
export function modelBuildConfigPath(configDir: string): string {
  return path.join(configDir, 'model-builds.json');
}

// 读取配置；缺失或非法返回 null
export async function readLlamaBuildConfig(configDir: string): Promise<LocalLlmBuildConfig | null> {
  try {
    const raw = await fs.promises.readFile(buildConfigPath(configDir), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as LocalLlmBuildConfig).directory === 'string'
    ) {
      return { directory: (parsed as LocalLlmBuildConfig).directory };
    }
    return null;
  } catch {
    return null;
  }
}

// 写入配置；null 表示删除自定义构建
export async function writeLlamaBuildConfig(
  configDir: string,
  config: LocalLlmBuildConfig | null,
): Promise<void> {
  const target = buildConfigPath(configDir);
  if (config === null) {
    await fs.promises.rm(target, { force: true });
    return;
  }
  await fs.promises.mkdir(configDir, { recursive: true });
  await fs.promises.writeFile(target, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
}

// 在构建目录中解析 llama-server 可执行文件
export function resolveLlamaServer(directory: string): string | null {
  const name = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  const direct = path.join(directory, name);
  if (fs.existsSync(direct)) {
    return direct;
  }
  const bin = path.join(directory, 'bin', name);
  return fs.existsSync(bin) ? bin : null;
}

// 读取模型级构建映射；非法结构返回空对象
export async function readModelBuildConfig(
  configDir: string,
): Promise<LocalLlmModelBuildConfig> {
  try {
    const raw = await fs.promises.readFile(modelBuildConfigPath(configDir), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const result: LocalLlmModelBuildConfig = {};
    for (const [modelId, directory] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof directory === 'string' && directory.length > 0) {
        result[modelId] = directory;
      }
    }
    return result;
  } catch {
    return {};
  }
}

// 写入模型级构建映射
export async function writeModelBuildConfig(
  configDir: string,
  config: LocalLlmModelBuildConfig,
): Promise<void> {
  await fs.promises.mkdir(configDir, { recursive: true });
  await fs.promises.writeFile(
    modelBuildConfigPath(configDir),
    `${JSON.stringify(config, null, 2)}\n`,
    'utf8',
  );
}
