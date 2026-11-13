// info 压缩请求头合并：同名头大小写不敏感覆盖，凭据头互斥，避免默认 bearer 与自定义授权头并存

// info 授权头名（归一化后比较）
const AUTHORIZATION_HEADER = 'authorization';

// info API Key 头名（归一化后比较）
const API_KEY_HEADER = 'x-api-key';

// info 合并后的单条头（保留最后写入的名称大小写）
interface MergedHeaderEntry {
  // info 头名
  name: string;
  // info 头值
  value: string;
}

// info 头名归一化（去空白 + 小写）
function normalizeHeaderName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * 合并压缩请求头：默认头在前、自定义头在后，同名头按大小写不敏感覆盖。
 * authorization 与 x-api-key 互斥，后写入的凭据头会移除另一侧，防止双凭据并存。
 *
 * @param defaults 默认请求头
 * @param custom 自定义请求头（可选）
 * @returns 合并后的请求头
 */
export function mergeCompactionHeaders(
  defaults: Record<string, string>,
  custom?: Record<string, string>,
): Record<string, string> {
  // info 归一化名 → 条目（保持首次写入顺序）
  const merged = new Map<string, MergedHeaderEntry>();
  // info 写入单条头并处理凭据头互斥
  const write = (name: string, value: string): void => {
    const key = normalizeHeaderName(name);
    if (!key) {
      return;
    }
    if (key === AUTHORIZATION_HEADER) {
      merged.delete(API_KEY_HEADER);
    } else if (key === API_KEY_HEADER) {
      merged.delete(AUTHORIZATION_HEADER);
    }
    merged.set(key, { name, value });
  };
  for (const [name, value] of Object.entries(defaults)) {
    write(name, value);
  }
  for (const [name, value] of Object.entries(custom ?? {})) {
    write(name, value);
  }
  // info 输出按键值对还原（名称使用最后写入的大小写）
  const result: Record<string, string> = {};
  for (const entry of merged.values()) {
    result[entry.name] = entry.value;
  }
  return result;
}
