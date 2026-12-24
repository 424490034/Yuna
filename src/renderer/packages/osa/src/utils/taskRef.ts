// 群聊消息里的任务引用：独立成词的 task-1 ~ task-9999 自动变成可点击徽标
// 前后不能紧跟字母数字、下划线或连字符，避免把 my-task-3 / subtask-3 这类普通词当成任务编号
export const TASK_REF_RE = /(?<![A-Za-z0-9_-])task-([1-9]\d{0,3})(?![A-Za-z0-9_-])/g

// 文本切分后的片段：普通文本或任务引用
export type TaskRefPart =
  | { kind: 'text'; text: string }
  | { kind: 'task'; taskId: string }

// 把一段文本按任务引用切成片段：纯文本原样保留，任务编号单独成段
export function splitTaskRefs(text: string): TaskRefPart[] {
  // 切出的片段
  const parts: TaskRefPart[] = []
  // 上一段纯文本的结束位置
  let from = 0
  // 全局正则带 lastIndex，每次切分前归零，避免上一次调用的残留位置影响结果
  TASK_REF_RE.lastIndex = 0
  for (let match = TASK_REF_RE.exec(text); match; match = TASK_REF_RE.exec(text)) {
    if (match.index > from) parts.push({ kind: 'text', text: text.slice(from, match.index) })
    parts.push({ kind: 'task', taskId: match[0] })
    from = match.index + match[0].length
  }
  if (from < text.length) parts.push({ kind: 'text', text: text.slice(from) })
  return parts
}

// 语法树节点里本插件用到的字段：类型、文本、链接地址与子节点
export interface TaskRefNode {
  type: string
  value?: string
  url?: string
  children?: TaskRefNode[]
}

// 把语法树纯文本里的任务编号转成内部链接（#task-N）：代码与已有链接里的编号保持原样，原地改写并返回
export function linkTaskRefs(node: TaskRefNode): TaskRefNode {
  if (!node.children) return node
  // 改写后的子节点：文本里的任务编号拆成「文本 + 内部链接」
  const next: TaskRefNode[] = []
  for (const child of node.children) {
    if (child.type === 'text' && child.value) {
      for (const part of splitTaskRefs(child.value)) {
        if (part.kind === 'text') next.push({ type: 'text', value: part.text })
        else next.push({ type: 'link', url: `#${part.taskId}`, children: [{ type: 'text', value: part.taskId }] })
      }
      continue
    }
    // 链接里不能再嵌链接；代码块与行内代码不处理，其余容器继续向下找
    if (child.type !== 'link' && child.type !== 'code' && child.type !== 'inlineCode') linkTaskRefs(child)
    next.push(child)
  }
  node.children = next
  return node
}
