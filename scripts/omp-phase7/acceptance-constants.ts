import type { Phase7DomainId } from './types';

/** 残余登记文档相对路径。 */
export const RESIDUAL_DOC_PATH = 'docs/omp1期/42-七期残余登记.md';

/** 七期关键源码目录。 */
export const KEY_SOURCE_DIRECTORIES: Record<string, string[]> = {
  'phase7:WS-72': ['src/main/utils/aiRuntime/ide/eval'],
  'phase7:WS-73': ['src/main/utils/aiRuntime/ide/browser'],
  'phase7:WS-74': ['src/main/utils/aiRuntime/ide/proTools'],
  'phase7:WS-75': [
    'src/main/utils/aiRuntime/ide/downloads',
    'src/main/utils/aiRuntime/ide/launch',
    'src/main/utils/subprocess',
  ],
  'phase7:WS-77': [
    'src/main/utils/aiRuntime/ide/spotlight',
    'src/main/utils/aiRuntime/ide/research',
    'src/main/utils/aiRuntime/ide/tiny',
    'src/main/utils/aiRuntime/ide/predict',
  ],
  'phase7:WS-78': ['src/main/utils/aiRuntime/ide/ovnfs'],
};

/** 各域测试根目录。 */
export const DOMAIN_TEST_ROOTS: Record<Phase7DomainId, string[]> = {
  core: ['src/main/utils/aiRuntime/ide/eval', 'src/main/utils/aiRuntime/ide/ovnfs'],
  ide: ['src/main/utils/aiRuntime/ide'],
  browser: ['src/main/utils/aiRuntime/ide/browser'],
  cli: [
    'src/main/utils/aiRuntime/ide/downloads',
    'src/main/utils/aiRuntime/ide/launch',
    'src/main/utils/subprocess',
  ],
  special: [
    'src/main/utils/aiRuntime/ide/proTools',
    'src/main/utils/aiRuntime/ide/spotlight',
    'src/main/utils/aiRuntime/ide/research',
    'src/main/utils/aiRuntime/ide/tiny',
    'src/main/utils/aiRuntime/ide/predict',
  ],
};
