/**
 * SettingsPhase7HealthCard.test — 七期运行时健康卡契约测试。
 *
 * 覆盖：九个域全量探测、成功与失败行、汇总文案、重新探测与加载态。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

/** 健康探测服务替身 */
const mockPhase7RuntimeRequest = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/utils/phase7RuntimeService', () => ({
  phase7RuntimeRequest: (input: unknown) => mockPhase7RuntimeRequest(input),
}));

import { SettingsPhase7HealthCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7HealthCard';

/** 期望的固定探测顺序 */
const EXPECTED_DOMAINS = [
  'eval',
  'webkit',
  'proTools',
  'downloads',
  'launch',
  'ovnfs',
  'predict',
  'tiny',
  'spotlight',
];

/** 读取请求入参的域标识 */
function readDomain(input: unknown): string {
  return (input as { domain: string }).domain;
}

/** 读取请求入参的动作标识 */
function readAction(input: unknown): string {
  return (input as { action: string }).action;
}

/** 全部域返回可用 */
function resolveAllOk() {
  mockPhase7RuntimeRequest.mockResolvedValue({ ok: true, data: {} });
}

beforeEach(() => {
  mockPhase7RuntimeRequest.mockReset();
});

describe('SettingsPhase7HealthCard', () => {
  it('挂载时按固定顺序并行探测九个运行域并展示汇总', async () => {
    resolveAllOk();
    render(<SettingsPhase7HealthCard />);

    await waitFor(() => expect(mockPhase7RuntimeRequest).toHaveBeenCalledTimes(9));

    /** 实际探测的域顺序 */
    const domains = mockPhase7RuntimeRequest.mock.calls.map(([input]) => readDomain(input));
    expect(domains).toEqual(EXPECTED_DOMAINS);
    expect(
      mockPhase7RuntimeRequest.mock.calls.every(([input]) => readAction(input) === 'health'),
    ).toBe(true);
    expect(await screen.findByText('可用 9 / 9')).toBeInTheDocument();
    expect(screen.getByText('运行时健康')).toBeInTheDocument();
    expect(
      screen.getByText('并行探测九个扩展运行域，展示可用状态与失败原因。'),
    ).toBeInTheDocument();
  });

  it('成功与失败域分别展示状态、失败原因与汇总', async () => {
    /** 域到失败原因的映射 */
    const failureMessages: Record<string, string> = {
      webkit: 'WebKit 未安装',
      tiny: 'Tiny 未启用',
    };
    mockPhase7RuntimeRequest.mockImplementation(async (input: unknown) => {
      /** 当前探测域 */
      const domain = readDomain(input);
      /** 当前域的失败原因 */
      const message = failureMessages[domain];
      return message
        ? { ok: false, code: 'domain-error', error: message }
        : { ok: true, data: {} };
    });

    render(<SettingsPhase7HealthCard />);

    expect(await screen.findByText('可用 7 / 9')).toBeInTheDocument();
    expect(screen.getAllByText('可用')).toHaveLength(7);

    /** WebKit 失败行 */
    const webkitRow = screen.getByTestId('phase7-health-row-webkit');
    expect(webkitRow).toHaveTextContent('webkit');
    expect(webkitRow).toHaveTextContent('失败');
    expect(webkitRow).toHaveTextContent('WebKit 未安装');

    /** Tiny 失败行 */
    const tinyRow = screen.getByTestId('phase7-health-row-tiny');
    expect(tinyRow).toHaveTextContent('失败');
    expect(tinyRow).toHaveTextContent('Tiny 未启用');

    /** Eval 可用行 */
    expect(screen.getByTestId('phase7-health-row-eval')).toHaveTextContent('可用');
  });

  it('点击重新探测会再次探测全部九个域', async () => {
    resolveAllOk();
    render(<SettingsPhase7HealthCard />);
    await waitFor(() => expect(mockPhase7RuntimeRequest).toHaveBeenCalledTimes(9));

    fireEvent.click(screen.getByRole('button', { name: '重新探测' }));

    await waitFor(() => expect(mockPhase7RuntimeRequest).toHaveBeenCalledTimes(18));
    expect(screen.getByRole('button', { name: '重新探测' })).toBeEnabled();
  });

  it('探测进行中展示加载文案并禁用重新探测', async () => {
    mockPhase7RuntimeRequest.mockImplementation(() => new Promise(() => {}));
    render(<SettingsPhase7HealthCard />);

    /** 加载态按钮 */
    const button = await screen.findByRole('button', { name: '探测中...' });
    expect(button).toBeDisabled();
  });
});
