import styled from 'styled-components';
import { Skeleton } from 'antd';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { DYNAMIC_UI_FENCE_LANGUAGE } from './widgetBlockUtils';

type Props = { lang: string; body: string };

/** 避免超大流式正文一次性塞进 DOM 导致窗口卡死（完整内容仍在内存，仅显示截断） */
const STREAMING_FENCE_MAX_DISPLAY_CHARS = 512 * 1024;

// info dynamic-ui 围栏流式生成中骨架卡：外观与最终沙箱卡片容器一致，内部骨架条复用 antd Skeleton
const WidgetSkeletonCard = styled.div`
  border: 1px solid ${Color.BorderColor};
  border-radius: 10px;
  background: ${Color.CardBg};
  padding: 14px 16px;
`;

// info dynamic-ui 围栏流式生成中占位文案样式
const WidgetLoading = styled.div`
  padding: 20px;
  text-align: center;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

/**
 * 流式阶段：起始围栏已出现、闭合 ``` 尚未到达时，仍用与 Markdown 代码块一致的卡片壳展示，
 * 避免整段落在「非闭合围栏」下无法被 remark 识别为 code block。
 */
export function AgentStreamingFenceCard({ lang, body }: Props) {
  // dynamic-ui 围栏流式未闭合：骨架卡占位，避免半成品 HTML 在流式期间闪烁
  if (lang === DYNAMIC_UI_FENCE_LANGUAGE) {
    return (
      <div className="ref-agent-streaming-fence" role="status" aria-live="polite" aria-busy="true">
        <div className="ref-agent-streaming-fence-lang">{lang}</div>
        <WidgetSkeletonCard>
          <Skeleton active title={false} paragraph={{ rows: 4 }} />
        </WidgetSkeletonCard>
        <WidgetLoading>正在生成可视化组件…</WidgetLoading>
      </div>
    );
  }

  const displayBody =
    body.length > STREAMING_FENCE_MAX_DISPLAY_CHARS
      ? `${body.slice(0, STREAMING_FENCE_MAX_DISPLAY_CHARS)}\n\n…（流式预览仅显示前 ${STREAMING_FENCE_MAX_DISPLAY_CHARS.toLocaleString()} 字符，共 ${body.length.toLocaleString()} 字符）`
      : body;

  return (
    <div className="ref-agent-streaming-fence" role="status" aria-live="polite" aria-busy="true">
      {lang ? <div className="ref-agent-streaming-fence-lang">{lang}</div> : null}
      <pre className="ref-agent-streaming-fence-pre">
        <code>{displayBody}</code>
      </pre>
    </div>
  );
}
