// info ChatComposerAdapter — 适配器组件，接受 InputbarProps，内部使用 ComposerSurface 作为编辑器
// info 替换 Inputbar 的 useComposerEditor + EditorContent 方案
import { useState, useCallback, useMemo, type JSX } from 'react';
import styled from 'styled-components';
import ComposerSurface from './ComposerSurface';
import type {
  ComposerDraftToken,
  ComposerSerializedDraft,
  ComposerSerializedToken,
} from './types';
import type { InputbarProps, SendMessagePayload } from '../Inputbar';

// info 适配器容器
const AdapterContainer = styled.div`
  width: 100%;
`;

// info 默认占位文本
const DEFAULT_PLACEHOLDER = '输入消息…（/ 触发快捷指令）';

// info ChatComposerAdapter 组件
// info 接受 InputbarProps 接口，内部使用 ComposerSurface 作为编辑器
export function ChatComposerAdapter(props: InputbarProps): JSX.Element {
  const {
    onSubmit,
    onStop,
    isGenerating,
    disabled = false,
    placeholder = DEFAULT_PLACEHOLDER,
  } = props;

  // info 内部文本状态
  const [text, setText] = useState('');
  // info 内部序列化 Token 列表状态
  const [draftTokens, setDraftTokens] = useState<readonly ComposerSerializedToken[]>(
    [],
  );
  // info 内部文件列表状态
  const [files, setFiles] = useState<unknown[]>([]);

  // info 文件数量
  const filesCount = files.length;

  // info 文本变更回调
  const handleTextChange = useCallback((nextText: string) => {
    setText(nextText);
  }, []);

  // info Token 变更回调
  const handleTokensChange = useCallback(
    (nextTokens: readonly ComposerSerializedToken[]) => {
      setDraftTokens(nextTokens);
    },
    [],
  );

  // info 发送草稿回调 — 将 ComposerSerializedDraft 转换为 SendMessagePayload 并调用 onSubmit
  const handleSendDraft = useCallback(
    async (draft: ComposerSerializedDraft) => {
      const payload: SendMessagePayload = {
        text: draft.text,
        tokens: draft.tokens,
      };
      onSubmit(payload);
    },
    [onSubmit],
  );

  // info 暂停回调 — 调用 onStop
  const handlePause = useCallback(() => {
    onStop();
  }, [onStop]);

  // info 发送禁用状态
  const sendDisabled = disabled || isGenerating;
  // info 加载状态
  const isLoading = isGenerating;

  // info 支持的文件扩展名（默认仅图片）
  const supportedExts = useMemo(() => ['image/*'], []);

  // info 管理的 Token 种类（空数组表示不自动管理任何 Token 种类）
  const managedTokenKinds = useMemo<
    readonly ComposerDraftToken['kind'][]
  >(() => [], []);

  // info 空 Token 列表（无外部 Token 源）
  const tokens = useMemo<readonly ComposerDraftToken[]>(() => [], []);

  // info 展开状态
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <AdapterContainer>
      <ComposerSurface
        text={text}
        onTextChange={handleTextChange}
        tokens={tokens}
        draftTokens={draftTokens}
        managedTokenKinds={managedTokenKinds}
        onTokensChange={handleTokensChange}
        placeholder={placeholder}
        sendDisabled={sendDisabled}
        isLoading={isLoading}
        onSendDraft={handleSendDraft}
        onPause={handlePause}
        supportedExts={supportedExts}
        setFiles={setFiles}
        filesCount={filesCount}
        isExpanded={isExpanded}
        onExpandedChange={setIsExpanded}
        quickPanelEnabled={true}
        enableDragDrop={true}
        enableSpellCheck={true}
        fontSize={14}
        narrowMode={false}
      />
    </AdapterContainer>
  );
}