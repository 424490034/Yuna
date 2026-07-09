// info Edge 元素上下文格式化器 — 将用户选中的元素转为模型可理解的结构化文本
// info 注入到首步用户消息中，使模型能够识别用户关注的特定元素

import type { EdgeElementContext } from './types';

// info 截断工具函数
function truncateText(text: string, maxLength: number): string {
  if (!text) return '';
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

// info 格式化语义上下文为可读行
function formatSemanticLines(ctx: EdgeElementContext): string[] {
  const lines: string[] = [];
  const semantic = ctx.semantic;
  if (!semantic) return lines;

  if (semantic.role) lines.push(`角色：${semantic.role}`);
  if (semantic.accessibleName) lines.push(`名称：${semantic.accessibleName}`);

  // info 属性摘要
  const attrs = semantic.attributes;
  if (attrs) {
    if (attrs.labelText) lines.push(`标签文本：${attrs.labelText}`);
    if (attrs.placeholder) lines.push(`占位符：${attrs.placeholder}`);
    if (attrs.type) lines.push(`类型：${attrs.type}`);
  }

  // info 状态摘要
  const states = semantic.states;
  if (states) {
    const stateTexts: string[] = [];
    if (states.disabled) stateTexts.push('禁用');
    if (states.checked) stateTexts.push('已选中');
    if (states.required) stateTexts.push('必填');
    if (states.invalid) stateTexts.push('无效');
    if (states.visible === false) stateTexts.push('不可见');
    if (stateTexts.length > 0) lines.push(`状态：${stateTexts.join(' / ')}`);
  }

  // info DOM 摘要
  if (semantic.domSummary) {
    lines.push(`DOM 摘要：\n${truncateText(semantic.domSummary, 800)}`);
  }

  return lines;
}

// info 格式化元素意图
function formatIntentLine(ctx: EdgeElementContext): string {
  const intent = ctx.elementIntent;
  if (!intent) return '';
  const confidence = Math.round(intent.confidence * 100);
  return `意图：${intent.label}（${confidence}%）— ${intent.reason}`;
}

// info 格式化建议动作
function formatActionsLine(ctx: EdgeElementContext): string {
  const actions = ctx.possibleActions;
  if (!actions || actions.length === 0) return '';
  const labels = actions.slice(0, 5).map((a) => a.label);
  return `建议动作：${labels.join(' | ')}`;
}

// info 格式化页面上下文
function formatPageContextLines(ctx: EdgeElementContext): string[] {
  const lines: string[] = [];
  const pageCtx = ctx.pageContext;
  if (!pageCtx) return lines;

  if (pageCtx.sectionHeading) lines.push(`所在区域：${pageCtx.sectionHeading}`);
  if (pageCtx.nearbyText) lines.push(`附近文本：${truncateText(pageCtx.nearbyText, 300)}`);

  return lines;
}

// info 将 EdgeElementContext 格式化为 <selected_element> 文本块
export function formatElementContext(ctx: EdgeElementContext): string {
  const parts: string[] = [];

  // info 基础信息
  parts.push(`标签：${ctx.tagName}`);
  parts.push(`选择器：${ctx.selector}`);
  if (ctx.innerText) parts.push(`文本内容：${truncateText(ctx.innerText, 500)}`);
  if (ctx.classList.length > 0) parts.push(`样式类：${ctx.classList.slice(0, 5).join(' ')}`);

  // info 语义信息
  parts.push(...formatSemanticLines(ctx));

  // info 意图信息
  const intentLine = formatIntentLine(ctx);
  if (intentLine) parts.push(intentLine);

  // info 建议动作
  const actionsLine = formatActionsLine(ctx);
  if (actionsLine) parts.push(actionsLine);

  // info 页面上下文
  parts.push(...formatPageContextLines(ctx));

  // info HTML 预览（截断）
  if (ctx.outerHTML) {
    parts.push(`HTML：\n${truncateText(ctx.outerHTML, 2000)}`);
  }

  return `<selected_element>\n${parts.join('\n')}\n</selected_element>`;
}
