// info Skill 调用渲染器测试
import React from 'react';
import { render, screen } from '@testing-library/react';
import { SkillToolRenderer } from '../SkillToolRenderer';
import type { ToolCallPart, ToolResultPart } from '../../../../types/parts';

// info 构造 Skill 工具调用
function makeSkillCall(overrides: Partial<ToolCallPart> = {}): ToolCallPart {
  return {
    id: 'tc-id',
    type: 'tool-call',
    toolCallId: 'tc-1',
    toolName: 'skill',
    args: { skillName: 'brainstorming', topic: 'design' },
    timestamp: Date.now(),
    ...overrides,
  };
}

// info 构造工具结果
function makeToolResult(overrides: Partial<ToolResultPart> = {}): ToolResultPart {
  return {
    id: 'tr-id',
    type: 'tool-result',
    toolCallId: 'tc-1',
    toolName: 'skill',
    result: '{"output":"design ideas"}',
    timestamp: Date.now(),
    ...overrides,
  };
}

describe('SkillToolRenderer', () => {
  it('渲染 Skill 名称', () => {
    render(<SkillToolRenderer toolCall={makeSkillCall()} isStreaming={false} />);
    expect(screen.getByText(/Skill: brainstorming/)).toBeInTheDocument();
  });

  it('渲染参数（排除 skillName）', () => {
    render(<SkillToolRenderer toolCall={makeSkillCall()} isStreaming={false} />);
    expect(screen.getByText('topic')).toBeInTheDocument();
    expect(screen.getByText('design')).toBeInTheDocument();
    expect(screen.queryByText('skillName')).not.toBeInTheDocument();
  });

  it('流式输出时显示执行中提示', () => {
    render(<SkillToolRenderer toolCall={makeSkillCall()} isStreaming={true} />);
    expect(screen.getByText('执行中…')).toBeInTheDocument();
  });

  it('渲染成功结果', () => {
    render(
      <SkillToolRenderer
        toolCall={makeSkillCall()}
        toolResult={makeToolResult()}
        isStreaming={false}
      />,
    );
    expect(screen.getByText(/"output": "design ideas"/)).toBeInTheDocument();
  });

  it('渲染错误结果', () => {
    render(
      <SkillToolRenderer
        toolCall={makeSkillCall()}
        toolResult={makeToolResult({ isError: true, result: 'Skill failed' })}
        isStreaming={false}
      />,
    );
    expect(screen.getByText('Skill failed')).toBeInTheDocument();
  });
});
