// info 侧栏输入拼装：标签上下文标签、授权说明与提示词组装（与后台提示词格式一致）
import type { PanelModel } from './types';

/** 标签上下文条目 */
export interface TabChip {
  target: string;
  url?: string;
  title?: string;
  viewport?: { width: number; height: number } | null;
}

/** 用户主动添加标签时写入提示词的授权说明 */
export const TAB_AUTHORIZATION = '以上标签页由用户主动添加并授权操作，可以在其中执行浏览器动作。';

/** 转义属性值中的特殊字符 */
function escapeAttribute(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** 视口尺寸文案 */
function viewportText(viewport: TabChip['viewport']): string {
  if (!viewport || typeof viewport.width !== 'number' || typeof viewport.height !== 'number') {
    return '';
  }
  if (viewport.width <= 0 || viewport.height <= 0) {
    return '';
  }
  return `${Math.round(viewport.width)}x${Math.round(viewport.height)}`;
}

/** 把一个标签上下文转成提示词标签；缺失目标时返回空串 */
export function tabContextTag(tab: TabChip): string {
  if (!tab || typeof tab.target !== 'string' || tab.target === '') {
    return '';
  }
  const parts = ['<chrome-tab', `target="${escapeAttribute(tab.target)}"`];
  if (typeof tab.url === 'string' && tab.url !== '') {
    parts.push(`url="${escapeAttribute(tab.url)}"`);
  }
  if (typeof tab.title === 'string' && tab.title !== '') {
    parts.push(`title="${escapeAttribute(tab.title)}"`);
  }
  const viewport = viewportText(tab.viewport ?? null);
  if (viewport !== '') {
    parts.push(`viewport="${viewport}"`);
  }
  return `${parts.join(' ')}/>`;
}

/** 组装完整提示词：标签、授权说明与用户输入 */
export function composePrompt(tags: string[], text: string): string {
  const valid = tags.filter((tag) => typeof tag === 'string' && tag !== '');
  if (valid.length === 0) {
    return text;
  }
  return `${valid.join('\n')}\n${TAB_AUTHORIZATION}\n\n${text}`;
}

/** 按名称、标识与提供方过滤模型 */
export function filterModels(models: PanelModel[], query: string): PanelModel[] {
  const text = query.trim().toLowerCase();
  if (text === '') {
    return models.slice();
  }
  return models.filter(
    (model) =>
      model.name.toLowerCase().includes(text) ||
      model.id.toLowerCase().includes(text) ||
      model.provider.toLowerCase().includes(text),
  );
}

/** 按提供方分组（保持提供方首次出现顺序） */
export function groupModels(
  models: PanelModel[],
): Array<{ provider: string; models: PanelModel[] }> {
  const order: string[] = [];
  const buckets = new Map<string, PanelModel[]>();
  for (const model of models) {
    const bucket = buckets.get(model.provider);
    if (bucket) {
      bucket.push(model);
    } else {
      buckets.set(model.provider, [model]);
      order.push(model.provider);
    }
  }
  return order.map((provider) => ({ provider, models: buckets.get(provider) ?? [] }));
}
