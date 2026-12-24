/**
 * Writing 侧栏的上下文页：命中条目与提示词预览。
 */
import type { ReactElement } from 'react';
import { Card, CardTitle, Hint, PromptBox } from './writingSidePanelStyled';
import { reasonLabel } from './writingSidePanelHelpers';

// 上下文页属性
interface SideContextTabProps {
  triggered: { name: string; reason: string }[];
  promptPreview: string;
}

// 上下文页
export function SideContextTab(props: SideContextTabProps): ReactElement {
  return (
    <>
      {props.triggered.length > 0 ? (
        <>
          <Hint>本次命中的设定条目：</Hint>
          {props.triggered.map((item) => (
            <Card key={item.name}>
              <CardTitle>{item.name}</CardTitle>
              <Hint>{reasonLabel(item.reason)}</Hint>
            </Card>
          ))}
        </>
      ) : null}
      <Hint>
        发给模型的用户消息预览（不含系统提示与模式附加提示词）。包含章节 / 场景信息、设定集、状态事实与正文。
      </Hint>
      <PromptBox aria-label="提示词预览">{props.promptPreview || '选择一个场景后显示。'}</PromptBox>
    </>
  );
}
