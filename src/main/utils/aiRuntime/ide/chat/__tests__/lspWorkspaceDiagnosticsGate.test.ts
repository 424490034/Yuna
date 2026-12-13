// info lsp 工作区诊断安全门测试：file="*" 仅在操作者开启时转发 worker

jest.mock('../../../../ai/tools/ide/IdeToolWorkerClient', () => ({
  getIdeToolWorkerClient: jest.fn(),
}));
jest.mock('../../settings/operatorWorkspaceDiagnosticsGate', () => ({
  isOperatorWorkspaceDiagnosticsEnabled: jest.fn(),
  WORKSPACE_DIAGNOSTICS_DISABLED_TEXT: 'workspace-disabled',
}));

import { getIdeToolWorkerClient } from '../../../../ai/tools/ide/IdeToolWorkerClient';
import { isOperatorWorkspaceDiagnosticsEnabled } from '../../settings/operatorWorkspaceDiagnosticsGate';
import { executeLspAction } from '../lspToolMapping';

/** worker client 桩 */
const clientMock = getIdeToolWorkerClient as jest.Mock;
/** 安全门桩 */
const gateMock = isOperatorWorkspaceDiagnosticsEnabled as jest.Mock;
/** worker call 桩 */
const callMock = jest.fn();

beforeEach(() => {
  callMock.mockReset();
  callMock.mockResolvedValue({ content: [] });
  clientMock.mockReturnValue({ call: callMock });
  gateMock.mockReset();
});

describe('executeLspAction 工作区诊断安全门', () => {
  it('关闭时 file="*" 不转发 worker，返回统一回执', async () => {
    gateMock.mockReturnValue(false);
    const text = await executeLspAction({
      sessionKey: 's',
      cwd: '/repo',
      input: { action: 'diagnostics', file: '*' },
    });
    expect(text).toBe('workspace-disabled');
    expect(callMock).not.toHaveBeenCalled();
  });

  it('关闭时指定文件仍转发 worker', async () => {
    gateMock.mockReturnValue(false);
    await executeLspAction({
      sessionKey: 's',
      cwd: '/repo',
      input: { action: 'diagnostics', file: 'src/a.ts' },
    });
    expect(callMock).toHaveBeenCalledTimes(1);
  });

  it('开启时 file="*" 正常转发 worker', async () => {
    gateMock.mockReturnValue(true);
    await executeLspAction({
      sessionKey: 's',
      cwd: '/repo',
      input: { action: 'diagnostics', file: '*' },
    });
    expect(callMock).toHaveBeenCalledTimes(1);
  });
});
