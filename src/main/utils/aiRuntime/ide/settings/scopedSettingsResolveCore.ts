// info 分层解析：默认 < 用户 < 项目 < 路径作用域（就近覆盖），非法值回退并只告警一次
import type { SettingHandle } from './settingsRegistryCore';
import { readSettingEnvValue, settingEnvYieldsToConfigured } from './settingsValueGuardCore';
import { selectMatchingPathScopes } from './settingsScopeMatchCore';
import { prepareScopedSettingValue, resolveScopedCommandValue, isScopedCommandValue } from './settingsScopedValueAdapter';
import type {
  ResolvedScopedSetting,
  ResolveScopedSettingInput,
  SettingsFileLayers,
  SettingsPathScope,
  SettingsValueSource,
  SettingsWarnSink,
} from './settingsScopeTypes';

// info 来源层中文标签（告警文案用）
const SOURCE_LABELS: Record<SettingsValueSource, string> = {
  default: '默认值',
  user: '用户层',
  project: '项目层',
  path: '路径作用域',
  env: '环境变量',
};

// info 构造告警接收器：按消息去重，logger 缺省写控制台
export function createSettingsWarnSink(logger?: (message: string) => void): SettingsWarnSink {
  const seen = new Set<string>();
  return {
    warn(message) {
      if (seen.has(message)) {
        return;
      }
      seen.add(message);
      (logger ?? ((text: string) => console.warn(`[settings] ${text}`)))(message);
    },
    warnings() {
      return [...seen];
    },
  };
}

// info 进程级缺省告警接收器（跨解析调用去重）
const defaultWarnSink = createSettingsWarnSink();

// info 层值读取入口
interface LayerEntry {
  // info 来源层
  readonly source: SettingsValueSource;
  // info 该层设置映射
  readonly values: Readonly<Record<string, unknown>>;
}

// info 输出非法值告警（同一接收器内按消息去重）
function warnInvalid(handle: SettingHandle, source: SettingsValueSource, sink: SettingsWarnSink): void {
  sink.warn(`设置值非法已忽略：${handle.id}（来源 ${SOURCE_LABELS[source]}，类型 ${handle.type}）`);
}

// info 由低到高构造层序列：用户 → 项目 → 路径作用域（宽 → 窄）
function buildLayerEntries(
  layers: SettingsFileLayers,
  scopes: readonly SettingsPathScope[],
): LayerEntry[] {
  return [
    { source: 'user', values: layers.user },
    { source: 'project', values: layers.project },
    ...scopes.map((scope) => ({ source: 'path' as const, values: scope.values })),
  ];
}

// info 归一化并校验单层原始值
function prepareLayerValue(
  handle: SettingHandle,
  raw: unknown,
  source: SettingsValueSource,
  sink: SettingsWarnSink,
): { ok: true; value: unknown } | { ok: false } {
  const prepared = prepareScopedSettingValue(handle, raw);
  if (!prepared.ok) {
    warnInvalid(handle, source, sink);
    return { ok: false };
  }
  return { ok: true, value: prepared.value };
}

// info 解析字符串命令值（失败回落默认值）
async function resolveCommandLayerValue(
  handle: SettingHandle,
  value: unknown,
  resolveCommand?: (value: string) => Promise<string | undefined>,
): Promise<unknown> {
  if (handle.isCredential || handle.type !== 'string' || !isScopedCommandValue(value)) {
    return value;
  }
  const resolver = resolveCommand ?? resolveScopedCommandValue;
  const resolved = await resolver(value);
  return resolved === undefined || resolved.length === 0 ? handle.default : resolved;
}

// info 数组类型跨层追加：低层条目在前，高层追加在后
async function resolveArrayValue(
  handle: SettingHandle,
  entries: readonly LayerEntry[],
  sink: SettingsWarnSink,
  resolveCommand?: (value: string) => Promise<string | undefined>,
): Promise<ResolvedScopedSetting> {
  const appended: unknown[] = [];
  // info replace 语义：高层命中整体替换低层；append 语义沿用逐层追加
  let replaced: unknown[] | null = null;
  let provenance: SettingsValueSource = 'default';
  let matched = false;
  for (const entry of entries) {
    const raw = entry.values[handle.id];
    if (raw === undefined || raw === null) {
      continue;
    }
    const prepared = prepareLayerValue(handle, raw, entry.source, sink);
    if (!prepared.ok) {
      continue;
    }
    matched = true;
    provenance = entry.source;
    const resolved = await resolveCommandLayerValue(handle, prepared.value, resolveCommand);
    const items = Array.isArray(resolved) ? resolved : [];
    if (handle.merge === 'replace') {
      replaced = items;
    } else {
      appended.push(...items);
    }
  }
  if (!matched) {
    return { matched: false, value: handle.default, provenance: 'default' };
  }
  return { matched: true, value: replaced ?? appended, provenance };
}

// info 解析单个设置项的有效值与来源层
export async function resolveScopedSettingValue(input: ResolveScopedSettingInput): Promise<ResolvedScopedSetting> {
  const sink = input.warn ?? defaultWarnSink;
  const matches = selectMatchingPathScopes({
    scopes: input.layers.scopes,
    cwd: input.cwd,
    platform: input.platform,
  });
  const entries = buildLayerEntries(
    input.layers,
    matches.map((match) => match.scope),
  );
  let layeredResult: ResolvedScopedSetting;
  if (input.handle.type === 'array') {
    layeredResult = await resolveArrayValue(input.handle, entries, sink, input.resolveCommand);
  } else {
    layeredResult = await resolveSingleValue(input.handle, entries, sink, input.resolveCommand);
  }
  // info 环境变量优先级最高；声明 fallback 时让位于已配置的持久层值
  const env = readSettingEnvValue(input.handle.definition, input.env ?? process.env);
  if (
    env.hit &&
    (!layeredResult.matched ||
      !settingEnvYieldsToConfigured(input.handle.definition, layeredResult.value))
  ) {
    return { matched: true, value: env.value, provenance: 'env' };
  }
  return layeredResult;
}

// info 单值从高到低扫描：路径作用域窄 → 宽，再项目层、用户层
async function resolveSingleValue(
  handle: SettingHandle,
  entries: readonly LayerEntry[],
  sink: SettingsWarnSink,
  resolveCommand?: (value: string) => Promise<string | undefined>,
): Promise<ResolvedScopedSetting> {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    const raw = entry.values[handle.id];
    if (raw === undefined || raw === null) {
      continue;
    }
    const prepared = prepareLayerValue(handle, raw, entry.source, sink);
    if (!prepared.ok) {
      continue;
    }
    const value = await resolveCommandLayerValue(handle, prepared.value, resolveCommand);
    return { matched: true, value, provenance: entry.source };
  }
  return { matched: false, value: handle.default, provenance: 'default' };
}
