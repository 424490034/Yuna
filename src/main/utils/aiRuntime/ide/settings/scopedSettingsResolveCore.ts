// info 分层解析：默认 < 用户 < 项目 < 路径作用域（就近覆盖），非法值回退并只告警一次
import type { SettingHandle } from './settingsRegistryCore';
import { selectMatchingPathScopes } from './settingsScopeMatchCore';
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

// info 按声明类型校验原始值（凭证不参与形态判断）
export function isValidSettingValue(handle: SettingHandle, value: unknown): boolean {
  if (value === undefined || value === null) {
    return false;
  }
  switch (handle.type) {
    case 'boolean':
      if (typeof value !== 'boolean') {
        return false;
      }
      break;
    case 'string':
      if (typeof value !== 'string') {
        return false;
      }
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return false;
      }
      break;
    case 'enum':
      if (typeof value !== 'string' || !handle.enumValues.includes(value)) {
        return false;
      }
      break;
    case 'array':
      if (!Array.isArray(value)) {
        return false;
      }
      break;
    case 'record':
      if (typeof value !== 'object' || Array.isArray(value)) {
        return false;
      }
      break;
    default:
      return false;
  }
  if (handle.definition.validate) {
    try {
      handle.definition.validate(value);
    } catch {
      return false;
    }
  }
  return true;
}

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

// info 数组类型跨层追加：低层条目在前，高层追加在后
function resolveArrayValue(
  handle: SettingHandle,
  entries: readonly LayerEntry[],
  sink: SettingsWarnSink,
): ResolvedScopedSetting {
  const appended: unknown[] = [];
  let provenance: SettingsValueSource = 'default';
  let matched = false;
  for (const entry of entries) {
    const raw = entry.values[handle.id];
    if (raw === undefined || raw === null) {
      continue;
    }
    if (!isValidSettingValue(handle, raw)) {
      warnInvalid(handle, entry.source, sink);
      continue;
    }
    matched = true;
    provenance = entry.source;
    appended.push(...(raw as unknown[]));
  }
  if (!matched) {
    return { matched: false, value: handle.default, provenance: 'default' };
  }
  return { matched: true, value: appended, provenance };
}

// info 解析单个设置项的有效值与来源层
export function resolveScopedSettingValue(input: ResolveScopedSettingInput): ResolvedScopedSetting {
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
  if (input.handle.type === 'array') {
    return resolveArrayValue(input.handle, entries, sink);
  }
  // info 单值从高到低扫描：路径作用域窄 → 宽，再项目层、用户层
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    const raw = entry.values[input.handle.id];
    if (raw === undefined || raw === null) {
      continue;
    }
    if (!isValidSettingValue(input.handle, raw)) {
      warnInvalid(input.handle, entry.source, sink);
      continue;
    }
    return { matched: true, value: raw, provenance: entry.source };
  }
  return { matched: false, value: input.handle.default, provenance: 'default' };
}
