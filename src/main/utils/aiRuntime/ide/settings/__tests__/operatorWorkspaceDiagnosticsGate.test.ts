// info 工作区诊断操作者安全门测试：默认开启、显式关闭、仅读全局操作者层

import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../../chat/ideYunaSettingsStore';
import {
  isOperatorWorkspaceDiagnosticsEnabled,
  WORKSPACE_DIAGNOSTICS_DEFAULT,
} from '../operatorWorkspaceDiagnosticsGate';

beforeEach(() => {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
});

describe('isOperatorWorkspaceDiagnosticsEnabled', () => {
  it('未配置时默认开启', () => {
    expect(WORKSPACE_DIAGNOSTICS_DEFAULT).toBe(true);
    expect(isOperatorWorkspaceDiagnosticsEnabled()).toBe(true);
  });

  it('注入读取器：仅接受布尔值，缺失或非布尔回落默认', () => {
    expect(isOperatorWorkspaceDiagnosticsEnabled(() => false)).toBe(false);
    expect(isOperatorWorkspaceDiagnosticsEnabled(() => true)).toBe(true);
    expect(isOperatorWorkspaceDiagnosticsEnabled(() => undefined)).toBe(true);
    expect(isOperatorWorkspaceDiagnosticsEnabled(() => 'false')).toBe(true);
  });

  it('从全局操作者层读取显式关闭', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      lsp: { workspaceDiagnostics: false },
    });
    expect(isOperatorWorkspaceDiagnosticsEnabled()).toBe(false);
  });

  it('从全局操作者层读取显式开启', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      lsp: { workspaceDiagnostics: true },
    });
    expect(isOperatorWorkspaceDiagnosticsEnabled()).toBe(true);
  });
});
