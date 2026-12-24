/**
 * Writing 编辑器的正文区：模型生成文本的编辑框。
 */
import type { ReactElement } from 'react';
import { Prose, ProseInput } from './writingEditorStyled';

// 正文区属性
interface WritingProseAreaProps {
  text: string;
  onChange: (value: string) => void;
}

// 正文编辑区
export function WritingProseArea(props: WritingProseAreaProps): ReactElement {
  return (
    <Prose>
      <ProseInput
        value={props.text}
        placeholder="在这里写正文，或用上方按钮让模型起草、续写与改写……"
        onChange={(event) => props.onChange(event.target.value)}
      />
    </Prose>
  );
}
