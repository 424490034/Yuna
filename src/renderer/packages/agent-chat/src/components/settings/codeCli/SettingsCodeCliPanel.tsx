// info 编码 CLI 设置面板外壳（只负责 Provider 组装与展开强刷信号）
// info 业务内容拆分到 SettingsCodeCliPanelContent，避免核心层状态更新带动整片外壳重渲染
import { useCallback, useMemo, useState } from 'react';
import { CodeCliCoreProvider } from '../../../hooks/codeCli/store/CodeCliCoreProvider';
import { readToolIdFromUrl } from './pinnedTools';
import { SettingsCodeCliPanelContent } from './SettingsCodeCliPanelContent';

/** 编码 CLI 设置面板外壳组件 */
export function SettingsCodeCliPanel() {
  // info 深链工具 id（初始化读取一次）
  const deepLinkToolId = useMemo(() => readToolIdFromUrl(), []);
  // info 展开信号（递增触发核心层全局强刷）
  const [expandSignal, setExpandSignal] = useState(() => (deepLinkToolId ? 1 : 0));
  // info 请求一次全局强刷
  const requestRefresh = useCallback(() => setExpandSignal((signal) => signal + 1), []);

  return (
    <CodeCliCoreProvider expandSignal={expandSignal}>
      <SettingsCodeCliPanelContent
        deepLinkToolId={deepLinkToolId}
        onRequestRefresh={requestRefresh}
      />
    </CodeCliCoreProvider>
  );
}
