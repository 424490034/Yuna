/**
 * 富表单渲染测试：下拉/布尔/数字默认值提交与必填校验停留。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { UserInputRequestDialog } from '../UserInputRequestDialog';
import type { AgentUserInputRequest } from '../../../types/agentSessionTypes';

/** 构造请求基线 */
function makeRequest(
  questions: AgentUserInputRequest['questions'],
): AgentUserInputRequest {
  return {
    requestId: 'ui:rich:1',
    agentId: 'agent-x',
    agentTitle: 'IDE Agent',
    createdAt: 1,
    questions,
  };
}

/** 提交按钮（antd 会在两个中文字符间插入空格，用正则匹配） */
function submitButton(): HTMLElement {
  return screen.getByRole('button', { name: /继\s*续/ });
}

describe('UserInputRequestDialog 富表单', () => {
  it('默认值预填并按类型提交（下拉/布尔/数字）', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(
      <I18nProvider>
        <UserInputRequestDialog
          request={makeRequest([
            {
              id: 'level',
              header: '',
              question: '级别',
              kind: 'select',
              defaultValue: '高',
              options: [
                { label: '低', description: '' },
                { label: '高', description: '' },
              ],
            },
            {
              id: 'agree',
              header: '',
              question: '同意',
              kind: 'boolean',
              defaultValue: true,
            },
            {
              id: 'count',
              header: '',
              question: '数量',
              kind: 'number',
              defaultValue: 3,
            },
          ])}
          onSubmit={onSubmit}
        />
      </I18nProvider>,
    );
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('spinbutton')).toHaveProperty('value', '3');
    fireEvent.click(submitButton());
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        answers: { level: '高', agree: true, count: 3 },
      });
    });
  });

  it('布尔字段切换后按新值提交', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(
      <I18nProvider>
        <UserInputRequestDialog
          request={makeRequest([
            {
              id: 'agree',
              header: '',
              question: '同意',
              kind: 'boolean',
              defaultValue: true,
            },
          ])}
          onSubmit={onSubmit}
        />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(submitButton());
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ answers: { agree: false } });
    });
  });

  it('单行文本必填为空时停留并提示', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(
      <I18nProvider>
        <UserInputRequestDialog
          request={makeRequest([
            {
              id: 'title',
              header: '',
              question: '标题',
              kind: 'input',
              validation: { required: true },
            },
          ])}
          onSubmit={onSubmit}
        />
      </I18nProvider>,
    );
    fireEvent.click(submitButton());
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('此项为必填');
    });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '完成' },
    });
    fireEvent.click(submitButton());
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ answers: { title: '完成' } });
    });
  });
});
