// info 教学教程生成：把录制步骤描述为可读 Markdown 教程（不访问 DOM）

/** 录制步骤 */
export interface TeachStep {
  kind?: string;
  name?: string;
  text?: string;
  selector?: string;
  value?: string;
  key?: string;
  url?: string;
  narration?: string;
}

/** 教程生成选项 */
export interface TutorialOptions {
  title?: string;
  includeSelector?: boolean;
  includeUrl?: boolean;
}

/** 提取主机名 */
function hostOf(url: string | undefined): string {
  if (typeof url !== 'string' || url === '') {
    return '未知页面';
  }
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/** 描述一个录制步骤 */
export function describeStep(step: TeachStep): string {
  const target = step.name || step.text || step.selector || '页面';
  switch (step.kind) {
    case 'click':
      return `点击「${target}」`;
    case 'type':
      return step.value ? `在「${target}」输入「${step.value}」` : `在「${target}」输入内容`;
    case 'select':
      return `在「${target}」选择「${step.value || ''}」`;
    case 'key':
      return `按下 ${step.key || '按键'}`;
    case 'navigate':
      return `访问 ${hostOf(step.url)}`;
    default:
      return '执行操作';
  }
}

/** 生成 Markdown 教程 */
export function generateTutorial(steps: TeachStep[], options?: TutorialOptions): string {
  const settings = options ?? {};
  const includeSelector = settings.includeSelector !== false;
  const includeUrl = settings.includeUrl !== false;
  const title = typeof settings.title === 'string' && settings.title !== '' ? settings.title : '操作教程';
  const list = Array.isArray(steps) ? steps : [];
  const lines = [`# ${title}`, ''];
  if (list.length === 0) {
    lines.push('暂无录制步骤。');
    return lines.join('\n');
  }
  for (let index = 0; index < list.length; index += 1) {
    const step = list[index] ?? {};
    let line = `${index + 1}. ${describeStep(step)}`;
    if (includeUrl && typeof step.url === 'string' && step.url !== '') {
      line += `（${hostOf(step.url)}）`;
    }
    lines.push(line);
    if (includeSelector && typeof step.selector === 'string' && step.selector !== '') {
      lines.push(`   - 选择器：\`${step.selector}\``);
    }
    if (typeof step.narration === 'string' && step.narration !== '') {
      lines.push(`   - 说明：${step.narration}`);
    }
  }
  lines.push('');
  lines.push('完成以上步骤后确认页面状态并结束。');
  return lines.join('\n');
}
