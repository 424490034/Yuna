// info ComposerSuggestionExtension — 基于 @tiptap/suggestion 的建议面板扩展
// info 支持 / 命令、@ 模型、# 知识库三种触发字符
// info 每个触发字符使用独立的 Suggestion 插件实例（对齐）
// info 采用 headless render 模式，不创建 DOM，通过 onActiveChange 桥接 React 状态
import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion } from '@tiptap/suggestion';
import type {
  SuggestionProps,
  SuggestionKeyDownProps,
} from '@tiptap/suggestion';
import type { QuickPanelItem } from './quickPanel/suggestionItem';

// info 建议面板激活变更回调参数
export interface SuggestionActiveChangeOptions {
  editor: Editor;
  range: Range;
  query: string;
  text: string;
  items: QuickPanelItem[];
  command: (item: QuickPanelItem) => void;
  // info P1: items 回调（用于实时过滤）
  itemsCallback?: (query: string) => Promise<QuickPanelItem[]>;
}

// info 建议项源接口
export interface ComposerSuggestionSource {
  pluginKey: string;
  char: string;
  allowSpaces?: boolean;
  allowedPrefixes?: string[] | null;
  startOfLine?: boolean;
  // info items 接收 query 与 editor（editor 用于读取编辑器内项目上下文，如 $ workspace token）
  items: (query: string, editor?: Editor) => Promise<QuickPanelItem[]>;
  command: (editor: Editor, range: Range, props: QuickPanelItem) => void;
  // info 面板激活变更回调（headless 模式桥接）
  onActiveChange?: (options: SuggestionActiveChangeOptions) => void;
  // info 面板关闭回调
  onExit?: (options: SuggestionActiveChangeOptions) => void;
  // info 键盘事件回调
  onKeyDown?: (props: SuggestionKeyDownProps) => boolean;
}

// info 创建 SuggestionActiveChangeOptions 对象
function createActiveChangeOptions(
  props: SuggestionProps<QuickPanelItem>,
  source?: ComposerSuggestionSource,
): SuggestionActiveChangeOptions {
  return {
    editor: props.editor,
    range: props.range,
    query: props.query,
    text: props.text,
    items: props.items,
    command: props.command,
    itemsCallback: source?.items,
  };
}

// info 检查触发字符前是否有合法边界（空格或行首）
function hasTriggerBoundary(editor: Editor, range: Range): boolean {
  const from = Math.max(0, Math.min(range.from, editor.state.doc.content.size));
  if (from <= 1) return true;
  const before = editor.state.doc.textBetween(
    Math.max(0, from - 1),
    from,
    '\n',
    '',
  );
  return before.length === 0 || /\s/.test(before);
}

// info 创建 headless render 函数
// info 不创建 DOM 元素，通过 onActiveChange 回调桥接到 React 状态
function createSuggestionRender(source: ComposerSuggestionSource) {
  const notifyActiveChange = (props: SuggestionProps<QuickPanelItem>) => {
    source.onActiveChange?.(createActiveChangeOptions(props, source));
  };

  return {
    onStart: notifyActiveChange,
    onUpdate: notifyActiveChange,
    onExit: (props: SuggestionProps<QuickPanelItem>) => {
      source.onExit?.(createActiveChangeOptions(props, source));
    },
    onKeyDown: (props: SuggestionKeyDownProps) =>
      source.onKeyDown?.(props) ?? false,
  };
}

// info 创建多源建议面板扩展（每个触发字符一个独立的 Suggestion 插件实例）
// info P1: 粘贴时抑制 suggestion
const COMPOSER_SUPPRESS_SUGGESTION_META = 'composerSuppressSuggestion';

export function createComposerSuggestionExtension(
  sources: readonly ComposerSuggestionSource[],
) {
  return Extension.create({
    name: 'composerSuggestion',

    addProseMirrorPlugins() {
      return sources.map((source) => {
        return Suggestion<QuickPanelItem>({
          editor: this.editor,
          pluginKey: new PluginKey(source.pluginKey),
          char: source.char,
          allowSpaces: source.allowSpaces ?? false,
          allowedPrefixes: source.allowedPrefixes ?? null,
          startOfLine: source.startOfLine ?? false,
          // info 检查触发字符前是否有合法边界
          allow: ({ editor, range }) => hasTriggerBoundary(editor, range),
          // info P1: 粘贴时抑制 suggestion
          shouldShow: ({ transaction }) =>
            !transaction.getMeta(COMPOSER_SUPPRESS_SUGGESTION_META),
          // info P1: items 异常处理（防止 API 失败导致面板崩溃）
          // info 传入 editor 供 items 读取编辑器中的项目上下文（如 $ workspace token）
          items: async ({
            query,
            editor,
          }: {
            query: string;
            editor: Editor;
          }) => {
            try {
              return await source.items(query, editor);
            } catch {
              return [
                {
                  id: `${source.pluginKey}-error`,
                  kind: 'command',
                  label: '加载失败',
                  disabled: true,
                  promptText: '',
                },
              ];
            }
          },
          command: ({ editor: cmdEditor, range, props }) => {
            source.command(cmdEditor, range, props);
          },
          // info headless render：不创建 DOM，通过 onActiveChange 桥接
          render: () => createSuggestionRender(source),
        });
      });
    },
  });
}

// info 处理建议项选择：替换触发文本 + 查询为 ComposerTokenNode
function handleSuggestionCommand(
  editor: Editor,
  range: Range,
  props: QuickPanelItem,
): void {
  // info P0: disabled 项不可选中
  if (props.disabled) return;

  // info action 类型：直接执行回调，不插入 token（对应 QuickPanelItem.action 字段语义）
  if (props.kind === 'action' && props.action) {
    props.action({ editor, range });
    return;
  }

  const { kind, label, promptText, id, icon, payload } = props;
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent([
      {
        type: 'composerToken',
        attrs: {
          id: id || `${kind}-${Date.now()}`,
          kind,
          label,
          icon: icon || undefined,
          promptText: promptText || label,
          payload: payload || undefined,
        },
      },
      { type: 'text', text: ' ' },
    ])
    .run();
}

// info 从编辑器内容中提取 $ workspace token 的项目路径
// info 遍历 tiptap JSON 树,找到 kind='workspace' 的 composerToken,读取 payload.projectLocalPath
// info 供 "/" 面板按当前选中项目过滤项目级 skills
function extractWorkspacePathFromEditor(editor: Editor): string | undefined {
  const json = editor.getJSON();
  const stack: Array<Record<string, unknown> | Array<unknown>> = [json];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    if (Array.isArray(current)) {
      for (const item of current) {
        if (item && typeof item === 'object') {
          stack.push(item as Record<string, unknown>);
        }
      }
      continue;
    }
    if (current.type === 'composerToken') {
      const attrs = current.attrs as Record<string, unknown> | undefined;
      const kind = attrs?.kind;
      if (kind === 'workspace') {
        const payload = attrs?.payload as
          { projectLocalPath?: string } | undefined;
        const projectPath = payload?.projectLocalPath;
        if (projectPath) return projectPath;
      }
    }
    const content = current.content;
    if (Array.isArray(content)) {
      for (const item of content) {
        if (item && typeof item === 'object') {
          stack.push(item as Record<string, unknown>);
        }
      }
    }
  }
  return undefined;
}

// info 查找编辑器中已存在的 workspace token 位置(供单选替换)
// info 返回 token 节点在文档中的 position;未找到返回 undefined
function findWorkspaceTokenPositions(editor: Editor): number[] {
  const positions: number[] = [];
  const json = editor.getJSON();
  const walk = (node: Record<string, unknown>, base: number): void => {
    const content = node.content;
    if (!Array.isArray(content)) return;
    let offset = base;
    for (const child of content) {
      if (!child || typeof child !== 'object') continue;
      const childNode = child as Record<string, unknown>;
      if (childNode.type === 'composerToken') {
        const attrs = childNode.attrs as Record<string, unknown> | undefined;
        if (attrs?.kind === 'workspace') {
          positions.push(offset);
        }
        offset += 1;
      } else {
        walk(childNode, offset);
        offset += 1;
      }
    }
  };
  walk(json, 0);
  return positions;
}

// info 处理 $ workspace 选择(单选语义)
// info 设计意图:$ 规定本次对话的参考项目路径(cwd),只能选择一个
// info 已存在 workspace token 时先删除旧节点,再委托 handleSuggestionCommand 插入新 token
function handleWorkspaceCommand(
  editor: Editor,
  range: Range,
  props: QuickPanelItem,
): void {
  // info 禁用的空状态项不执行操作
  if (props.disabled) return;

  // info 查找并删除已有 workspace token(单选:先移除旧项目引用)
  const positions = findWorkspaceTokenPositions(editor);
  if (positions.length > 0) {
    // info 从后往前删,避免位置偏移
    for (const pos of positions.reverse()) {
      editor
        .chain()
        .focus()
        .deleteRange({ from: pos, to: pos + 1 })
        .run();
    }
  }

  // info 插入新 workspace token(复用通用命令,删除触发范围 + 插入 token)
  handleSuggestionCommand(editor, range, props);
}

// info 处理实体引用（@）选择：删除触发范围，插入引用 token 并异步加载 transcript
function handleEntityReferenceCommand(
  editor: Editor,
  range: Range,
  props: QuickPanelItem,
  featureType: string,
): void {
  // info 禁用的空状态项不执行操作
  if (props.disabled) return;

  const payload = props.payload as
    { conversationId?: string; title?: string } | undefined;
  const sessionId = payload?.conversationId;
  const title = payload?.title || props.label;

  if (!sessionId || typeof sessionId !== 'string') return;

  // info 先删除触发字符范围（@ 及查询文本），再插入引用 token
  editor.chain().focus().deleteRange(range).run();

  // info 动态导入避免循环依赖
  void import('./quickPanel/entityReferenceSource').then(
    ({ insertEntityReference }) => {
      insertEntityReference(
        editor,
        sessionId,
        typeof title === 'string' ? title : '',
        featureType,
      );
    },
  );
}

// info 创建默认的三个建议源（返回工厂函数，接受 onActiveChange 回调注入）
export function createDefaultSuggestionSources(
  onActiveChange?: (
    source: ComposerSuggestionSource,
  ) => (options: SuggestionActiveChangeOptions) => void,
  onExit?: (
    source: ComposerSuggestionSource,
  ) => (options: SuggestionActiveChangeOptions) => void,
  onKeyDown?: (
    source: ComposerSuggestionSource,
  ) => (props: SuggestionKeyDownProps) => boolean,
  featureType?: string,
): ComposerSuggestionSource[] {
  const sources: ComposerSuggestionSource[] = [
    {
      pluginKey: 'composer-slash-suggestion',
      char: '/',
      allowedPrefixes: [' ', '\n', '\t'],
      items: async (query: string, editor?: Editor) => {
        // info 合并命令模板与本地技能(按来源分组展示)
        // info 若编辑器存在 $ workspace token,提取项目路径用于过滤项目级 skills
        const [{ getCommandItems }, { fetchLocalSkillPanelItems }] =
          await Promise.all([
            import('./quickPanel/commandItems'),
            import('./quickPanel/skillItems'),
          ]);
        const commandItems = getCommandItems(query);
        const workspacePath = editor
          ? extractWorkspacePathFromEditor(editor)
          : undefined;
        const skillItems = await fetchLocalSkillPanelItems(
          query,
          workspacePath,
        );
        return [...commandItems, ...skillItems];
      },
      command: handleSuggestionCommand,
    },
    {
      pluginKey: 'composer-at-suggestion',
      char: '@',
      allowedPrefixes: [' ', '\n'],
      items: async (query: string) => {
        // info @ 面板：实体引用（对话引用）
        const { getEntityReferenceItems } =
          await import('./quickPanel/entityReferenceSource');
        return getEntityReferenceItems(query, featureType ?? 'edge');
      },
      command: (editor: Editor, range: Range, props: QuickPanelItem) => {
        handleEntityReferenceCommand(
          editor,
          range,
          props,
          featureType ?? 'edge',
        );
      },
    },
    {
      pluginKey: 'composer-hash-suggestion',
      char: '#',
      allowedPrefixes: [' ', '\n'],
      items: async (query: string) => {
        // info # 面板：知识库选择
        const { getKnowledgeItems } =
          await import('./quickPanel/knowledgeBaseSource');
        return getKnowledgeItems(query);
      },
      command: handleSuggestionCommand,
    },
    {
      pluginKey: 'composer-dollar-suggestion',
      char: '$',
      allowedPrefixes: [' ', '\n'],
      items: async (query: string) => {
        // info $ 面板：项目工作区选择
        const { getProjectListItems } =
          await import('./quickPanel/projectListSource');
        return getProjectListItems(query);
      },
      // info $ 单选:选择项目前先移除已有 workspace token,再插入新 token
      // info 设计意图:$ 规定本次对话的参考项目路径(cwd),只能选择一个
      command: handleWorkspaceCommand,
    },
  ];

  if (onActiveChange) {
    for (const source of sources) {
      source.onActiveChange = onActiveChange(source);
    }
  }
  if (onExit) {
    for (const source of sources) {
      source.onExit = onExit(source);
    }
  }
  if (onKeyDown) {
    for (const source of sources) {
      source.onKeyDown = onKeyDown(source);
    }
  }

  return sources;
}
