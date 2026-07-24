/**
 * @jest-environment node
 */
// info 依赖隔离检测模块单元测试
// info 验证 detectGlobalInstall 对各类全局安装命令的识别能力
// info 覆盖正向命中、负向放行、复合命令分段处理等场景

// info Mock 外部依赖（logger 在主进程中依赖 electron，需隔离）
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 引入被测模块
import { detectGlobalInstall, DENY_REASON_GLOBAL_INSTALL } from '../dependencyGuard';

// info 测试组：npm/pnpm 全局安装检测
describe('dependencyGuard - npm/pnpm 全局安装检测', () => {
  // info 测试用例：npm install -g 命中
  it('npm install -g express 命中全局安装规则', () => {
    // info 执行检测并断言返回 { isGlobalInstall: true }
    expect(detectGlobalInstall('npm install -g express')).toMatchObject({ isGlobalInstall: true });
  });

  // info 测试用例：npm 本地安装放行
  it('npm install express 本地安装放行', () => {
    // info 执行检测并断言返回 { isGlobalInstall: false }
    expect(detectGlobalInstall('npm install express')).toMatchObject({ isGlobalInstall: false });
  });

  // info 测试用例：pnpm add -g 命中
  it('pnpm add -g typescript 命中全局安装规则', () => {
    // info 执行检测并断言返回 { isGlobalInstall: true }
    expect(detectGlobalInstall('pnpm add -g typescript')).toMatchObject({ isGlobalInstall: true });
  });

  // info 测试用例：pnpm 本地安装放行
  it('pnpm add typescript 本地安装放行', () => {
    // info 执行检测并断言返回 { isGlobalInstall: false }
    expect(detectGlobalInstall('pnpm add typescript')).toMatchObject({ isGlobalInstall: false });
  });
});

// info 测试组：pip 全局安装检测
describe('dependencyGuard - pip 全局安装检测', () => {
  // info 测试用例：pip install --user 命中
  it('pip install --user flask 命中全局安装规则', () => {
    // info 执行检测并断言返回 { isGlobalInstall: true }
    expect(detectGlobalInstall('pip install --user flask')).toMatchObject({ isGlobalInstall: true });
  });

  // info 测试用例：pip 本地安装放行
  it('pip install flask 本地安装放行', () => {
    // info 执行检测并断言返回 { isGlobalInstall: false }
    expect(detectGlobalInstall('pip install flask')).toMatchObject({ isGlobalInstall: false });
  });
});

// info 测试组：其他包管理器全局安装检测
describe('dependencyGuard - 其他包管理器全局安装检测', () => {
  // info 测试用例：yarn global add 命中
  it('yarn global add typescript 命中全局安装规则', () => {
    // info 执行检测并断言返回 { isGlobalInstall: true }
    expect(detectGlobalInstall('yarn global add typescript')).toMatchObject({ isGlobalInstall: true });
  });

  // info 测试用例：uv tool install 命中
  it('uv tool install ruff 命中全局安装规则', () => {
    // info 执行检测并断言返回 { isGlobalInstall: true }
    expect(detectGlobalInstall('uv tool install ruff')).toMatchObject({ isGlobalInstall: true });
  });

  // info 测试用例：pipx install 命中
  it('pipx install black 命中全局安装规则', () => {
    // info 执行检测并断言返回 { isGlobalInstall: true }
    expect(detectGlobalInstall('pipx install black')).toMatchObject({ isGlobalInstall: true });
  });
});

// info 测试组：复合命令分段处理
describe('dependencyGuard - 复合命令分段处理', () => {
  // info 测试用例：引号内的全局标志不触发误判
  it('echo "npm -g" && npm install express 不误判（引号内不触发）', () => {
    // info 第一段为 echo，第二段为本地安装，均不命中
    expect(detectGlobalInstall('echo "npm -g" && npm install express')).toMatchObject({ isGlobalInstall: false });
  });

  // info 测试用例：分号分隔的第二条段触发
  it('ls -la; npm install -g express 第二条段触发命中', () => {
    // info 第二段包含 -g 全局安装标志，命中规则
    expect(detectGlobalInstall('ls -la; npm install -g express')).toMatchObject({ isGlobalInstall: true });
  });
});

// info 测试组：边界情况
describe('dependencyGuard - 边界情况', () => {
  // info 测试用例：空命令放行
  it('空字符串命令放行', () => {
    // info 执行检测并断言返回 { isGlobalInstall: false }
    expect(detectGlobalInstall('')).toMatchObject({ isGlobalInstall: false });
  });

  // info 测试用例：纯空白命令放行
  it('纯空白命令放行', () => {
    // info 执行检测并断言返回 { isGlobalInstall: false }
    expect(detectGlobalInstall('   ')).toMatchObject({ isGlobalInstall: false });
  });

  // info 测试用例：无匹配的普通命令放行
  it('无匹配的普通命令放行', () => {
    // info 执行检测并断言返回 { isGlobalInstall: false }
    expect(detectGlobalInstall('ls -la')).toMatchObject({ isGlobalInstall: false });
  });
});

// info 测试组：常量导出
describe('dependencyGuard - 常量导出', () => {
  // info 测试用例：拒绝原因常量已导出
  it('DENY_REASON_GLOBAL_INSTALL 常量已导出且为非空字符串', () => {
    // info 断言常量为字符串且非空
    expect(typeof DENY_REASON_GLOBAL_INSTALL).toBe('string');
    expect(DENY_REASON_GLOBAL_INSTALL.length).toBeGreaterThan(0);
  });
});
