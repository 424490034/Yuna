// 扩展面采集：敏感值扫描、重复文本、设置事件刷新与错误气泡折叠展开
import { evaluatePanelSnapshot, type EffectiveTheme } from '../lib/ui-smoke-core';
import { capturePanel, type CdpClient, type PanelSpec } from './panel-checks';

// 扩展面采集结果
export interface PanelExtrasResult {
  // 失败原因
  reasons: string[];
  // 本面在默认启动态不可用时给出的跳过原因
  skipReason?: string;
  // 命中疑似敏感值
  sensitiveLeaks?: string[];
  // 设置事件刷新实际写入的域与收到的广播数
  refreshed?: { domain: string; events: number };
  // 设置事件刷新子项不可用的跳过原因（不阻塞整面板判定）
  refreshSkipReason?: string;
  // 错误气泡展开前后正文长度
  errorExpand?: { before: number; after: number };
}

// 敏感值特征（只匹配明显密钥值，避免误伤普通文案）
const SENSITIVE_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'sk 密钥', pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/ },
  { label: 'GitHub 令牌', pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { label: 'AWS 访问密钥', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'Bearer 令牌', pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{16,}={0,2}/i },
  {
    label: '键值型密钥',
    pattern: /\b(?:api[_-]?key|access[_-]?token|secret|password|passwd|token)\b\s*[:=]\s*["']?[A-Za-z0-9._~+/-]{12,}/i,
  },
];

// 触发广播用的空设置域：editor 无主进程归一逻辑，空对象合并后不改变任何既有值
const SETTINGS_EVENT_PROBE_DOMAIN = 'editor';

// 扫描文本中的疑似敏感值，返回命中标签
export function findSensitiveLeaks(text: string): string[] {
  // 命中的特征标签集合
  const hits = new Set<string>();
  for (const { label, pattern } of SENSITIVE_PATTERNS) {
    if (pattern.test(text)) {
      hits.add(label);
    }
  }
  return [...hits];
}

// 规范化文本：折叠空白并转小写
function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

// 读取面板可见根节点的文本
async function readPanelText(cdp: CdpClient, selectors: string[]): Promise<string> {
  const value = await cdp.evalJs(`(() => {
    const selectors = ${JSON.stringify(selectors)};
    const roots = [...new Set(selectors.flatMap((selector) => [...document.querySelectorAll(selector)]))];
    const visibleRoots = roots.filter((node) => node.getClientRects().length > 0);
    const outerRoots = visibleRoots.filter(
      (root) => !visibleRoots.some((other) => other !== root && other.contains(root)),
    );
    return outerRoots.map((root) => root.textContent || '').join('\\n');
  })()`);
  return typeof value === 'string' ? value : '';
}

// 查找重复文本节点
async function findDuplicateTexts(cdp: CdpClient, selectors: string[]): Promise<string[]> {
  const value = await cdp.evalJs(`(() => {
    const selectors = ${JSON.stringify(selectors)};
    return selectors.flatMap((selector) =>
      [...document.querySelectorAll(selector)]
        .filter((node) => node.getClientRects().length > 0)
        .map((node) => (node.textContent || '').trim())
        .filter(Boolean),
    );
  })()`);
  if (!Array.isArray(value)) {
    return [];
  }
  // 规范化文本 -> 出现次数
  const counts = new Map<string, { text: string; count: number }>();
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const key = normalizeText(item);
    if (!key) {
      continue;
    }
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { text: item.trim(), count: 1 });
    }
  }
  return [...counts.values()].filter((entry) => entry.count > 1).map((entry) => entry.text);
}

// 点击错误气泡折叠提示并校验正文展开
async function expandErrorBubble(
  cdp: CdpClient,
): Promise<{ ok: boolean; skipped: boolean; reason?: string; before?: number; after?: number }> {
  const value = await cdp.evalJs(`(async () => {
    const more = [...document.querySelectorAll('.ref-error-more')]
      .find((node) => node.getClientRects().length > 0);
    if (!more) {
      return { ok: false, skipped: true, reason: '错误消息未触发折叠提示' };
    }
    const body = document.querySelector('.ref-md-root--chat-error .ref-error-body');
    const before = (body?.textContent || '').length;
    more.click();
    await new Promise((resolve) => setTimeout(resolve, 240));
    const after = (body?.textContent || '').length;
    const stillCollapsed = [...document.querySelectorAll('.ref-error-more')]
      .some((node) => node.getClientRects().length > 0);
    return {
      ok: after > before && !stillCollapsed,
      skipped: false,
      before,
      after,
      reason: after > before && !stillCollapsed ? undefined : '点击后正文未展开',
    };
  })()`, 5000);
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  return {
    ok: record?.ok === true,
    skipped: record?.skipped === true,
    reason: typeof record?.reason === 'string' ? record.reason : undefined,
    before: typeof record?.before === 'number' ? record.before : undefined,
    after: typeof record?.after === 'number' ? record.after : undefined,
  };
}

// 触发真实设置变更广播并统计到达本窗口的事件数
async function triggerSettingsEventRefresh(cdp: CdpClient): Promise<{
  ok: boolean;
  skipped: boolean;
  reason?: string;
  domain?: string;
  events?: number;
}> {
  const value = await cdp.evalJs(`(async () => {
    const shell = window.yunaShell;
    if (!shell || !shell.invoke || !shell.subscribeSettingsChanged) {
      return { ok: false, skipped: true, reason: '设置事件订阅不可用' };
    }
    const domain = ${JSON.stringify(SETTINGS_EVENT_PROBE_DOMAIN)};
    let events = 0;
    const unsubscribe = shell.subscribeSettingsChanged(() => {
      events += 1;
    });
    try {
      // 空对象写入仅触发一次非 ui 域广播，合并后不改变既有设置值
      const result = await shell.invoke('settings:set', { [domain]: {} });
      if (result && result.ok === false) {
        return { ok: false, skipped: false, reason: String(result.error || 'settings:set 失败') };
      }
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && events === 0) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    } finally {
      unsubscribe?.();
    }
    return {
      ok: events > 0,
      skipped: false,
      domain,
      events,
      reason: events > 0 ? undefined : '设置变更广播未到达本窗口',
    };
  })()`, 15000);
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  return {
    ok: record?.ok === true,
    skipped: record?.skipped === true,
    reason: typeof record?.reason === 'string' ? record.reason : undefined,
    domain: typeof record?.domain === 'string' ? record.domain : undefined,
    events: typeof record?.events === 'number' ? record.events : undefined,
  };
}

// 采集扩展面附加校验
export async function collectPanelExtras(
  cdp: CdpClient,
  spec: PanelSpec,
  theme: EffectiveTheme,
): Promise<PanelExtrasResult> {
  // 失败原因
  const reasons: string[] = [];
  // 结果
  const result: PanelExtrasResult = { reasons };
  if (spec.interaction === 'errorExpand') {
    const expanded = await expandErrorBubble(cdp);
    if (expanded.skipped) {
      result.skipReason = expanded.reason;
      return result;
    }
    if (!expanded.ok) {
      reasons.push(`错误气泡展开失败：${expanded.reason ?? '正文未增长'}`);
    } else if (typeof expanded.before === 'number' && typeof expanded.after === 'number') {
      result.errorExpand = { before: expanded.before, after: expanded.after };
    }
  }
  if (spec.sensitiveScan) {
    const leaks = findSensitiveLeaks(await readPanelText(cdp, spec.selectors));
    if (leaks.length > 0) {
      result.sensitiveLeaks = leaks;
      reasons.push(`疑似敏感值泄漏：${leaks.join('、')}`);
    }
  }
  if (spec.duplicateTextSelectors && spec.duplicateTextSelectors.length > 0) {
    const duplicates = await findDuplicateTexts(cdp, spec.duplicateTextSelectors);
    if (duplicates.length > 0) {
      reasons.push(`重复文本：${duplicates.join('、')}`);
    }
  }
  if (spec.refresh === 'settingsEvent') {
    const refreshed = await triggerSettingsEventRefresh(cdp);
    if (refreshed.skipped) {
      // 子项不可用（无可用回写域 / 通道缺失）不影响面板本身判定
      result.refreshSkipReason = refreshed.reason;
    } else if (!refreshed.ok) {
      reasons.push(`设置事件刷新失败：${refreshed.reason ?? '未知原因'}`);
    } else if (refreshed.domain) {
      result.refreshed = { domain: refreshed.domain, events: refreshed.events ?? 0 };
      // 刷新后重新采集：面板不得空白、重复或主题漂移
      const after = await capturePanel(cdp, spec, theme);
      const verdict = evaluatePanelSnapshot(after);
      if (verdict.reasons.length > 0) {
        reasons.push(...verdict.reasons.map((reason) => `刷新后${reason}`));
      }
    }
  }
  return result;
}
