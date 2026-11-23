// info mcp daemon unit 参数解析：把不可信 params 收敛为明确的 spec 与 era

import {
  isRecord,
  type McpEra,
  type McpServerSpec,
  type McpUnitParams,
} from './contract';

// info 读取字符串字段
function readString(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  return typeof value === 'string' ? value : undefined;
}

// info 读取数字字段
function readNumber(source: Record<string, unknown>, key: string): number | undefined {
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// info 把普通对象收敛为字符串字典
function stringRecord(value: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of Object.keys(value)) {
    const entry = value[key];
    if (typeof entry === 'string') result[key] = entry;
  }
  return result;
}

// info 校验 era
function readEra(value: unknown): McpEra {
  if (value !== 'modern' && value !== 'legacy') {
    throw new Error(`invalid mcp era: ${String(value)}`);
  }
  return value;
}

// info 校验 stdio spec
function readStdioSpec(value: Record<string, unknown>): McpServerSpec {
  const command = readString(value, 'command');
  const cwd = readString(value, 'cwd');
  if (command === undefined || cwd === undefined) {
    throw new Error('invalid mcp stdio spec: command and cwd are required');
  }
  const args = Array.isArray(value.args) ? value.args.filter((item): item is string => typeof item === 'string') : [];
  const env = isRecord(value.env) ? stringRecord(value.env) : {};
  const spawnEnv = isRecord(value.spawnEnv) ? stringRecord(value.spawnEnv) : {};
  return {
    transport: 'stdio',
    command,
    args,
    cwd,
    env,
    spawnEnv,
    timeoutMs: readNumber(value, 'timeoutMs') ?? 0,
    ...(value.requestIdFormat === 'number' || value.requestIdFormat === 'string'
      ? { requestIdFormat: value.requestIdFormat }
      : {}),
  };
}

// info 校验远程 spec
function readRemoteSpec(value: Record<string, unknown>): McpServerSpec {
  const transport = value.transport;
  const url = readString(value, 'url');
  if ((transport !== 'http' && transport !== 'sse') || url === undefined) {
    throw new Error('invalid mcp remote spec: transport and url are required');
  }
  return {
    transport,
    url,
    headers: isRecord(value.headers) ? stringRecord(value.headers) : {},
    timeoutMs: readNumber(value, 'timeoutMs') ?? 0,
    ...(value.headerPolicy === 'origin-locked' ? { headerPolicy: 'origin-locked' } : {}),
    ...(value.requestIdFormat === 'number' || value.requestIdFormat === 'string'
      ? { requestIdFormat: value.requestIdFormat }
      : {}),
  };
}

// info 校验 server spec
export function readSpec(value: unknown): McpServerSpec {
  if (!isRecord(value)) throw new Error('invalid mcp server spec');
  return value.transport === 'stdio' ? readStdioSpec(value) : readRemoteSpec(value);
}

// info 校验 unit 参数
export function readUnitParams(value: unknown): McpUnitParams {
  if (!isRecord(value)) throw new Error('invalid mcp unit params');
  const name = readString(value, 'name');
  const idleMs = readNumber(value, 'idleMs');
  if (name === undefined || idleMs === undefined) {
    throw new Error('invalid mcp unit params: name and idleMs are required');
  }
  return { spec: readSpec(value.spec), era: readEra(value.era), name, idleMs };
}
