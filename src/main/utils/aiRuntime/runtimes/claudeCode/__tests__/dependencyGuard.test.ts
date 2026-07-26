/**
 * @jest-environment node
 */
// info dependencyGuard 测试 - 验证全局安装检测规则
// info 覆盖 npm/pnpm/yarn/bun 的全局安装形式

import {
  detectGlobalInstall,
  dependencyGuardReason,
  DENY_REASON_GLOBAL_INSTALL,
} from '../dependencyGuard';

describe('dependencyGuard 全局安装检测', () => {
  describe('npm/pnpm/yarn/bun install -g/--global', () => {
    it('检测 npm install -g', () => {
      const result = detectGlobalInstall('npm install -g typescript');
      expect(result.isGlobalInstall).toBe(true);
      expect(result.reason).toBe('npm/pnpm/yarn/bun global install');
    });

    it('检测 pnpm install -g', () => {
      const result = detectGlobalInstall('pnpm install -g typescript');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('检测 yarn install -g', () => {
      const result = detectGlobalInstall('yarn install -g typescript');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('检测 yarn add -g', () => {
      const result = detectGlobalInstall('yarn add -g typescript');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('检测 yarn i -g', () => {
      const result = detectGlobalInstall('yarn i -g typescript');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('检测 bun install -g', () => {
      const result = detectGlobalInstall('bun install -g typescript');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('检测 bun add -g', () => {
      const result = detectGlobalInstall('bun add -g typescript');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('检测 npm install --global', () => {
      const result = detectGlobalInstall('npm install --global typescript');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('检测 bun install --global', () => {
      const result = detectGlobalInstall('bun install --global typescript');
      expect(result.isGlobalInstall).toBe(true);
    });
  });

  describe('yarn global add', () => {
    it('检测 yarn global add', () => {
      const result = detectGlobalInstall('yarn global add typescript');
      expect(result.isGlobalInstall).toBe(true);
      expect(result.reason).toBe('yarn global add');
    });
  });

  describe('bun install -g 单独规则', () => {
    it('检测 bun install -g 命中单独规则', () => {
      const result = detectGlobalInstall('bun install -g prettier');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('检测 bun install --global 命中单独规则', () => {
      const result = detectGlobalInstall('bun install --global prettier');
      expect(result.isGlobalInstall).toBe(true);
    });
  });

  describe('安全的本地安装', () => {
    it('npm install 不带 -g 是安全的', () => {
      const result = detectGlobalInstall('npm install typescript');
      expect(result.isGlobalInstall).toBe(false);
    });

    it('pnpm install 不带 -g 是安全的', () => {
      const result = detectGlobalInstall('pnpm install typescript');
      expect(result.isGlobalInstall).toBe(false);
    });

    it('yarn install 不带 -g 是安全的', () => {
      const result = detectGlobalInstall('yarn install typescript');
      expect(result.isGlobalInstall).toBe(false);
    });

    it('bun install 不带 -g 是安全的', () => {
      const result = detectGlobalInstall('bun install typescript');
      expect(result.isGlobalInstall).toBe(false);
    });

    it('bun add 不带 -g 是安全的', () => {
      const result = detectGlobalInstall('bun add typescript');
      expect(result.isGlobalInstall).toBe(false);
    });

    it('空命令是安全的', () => {
      const result = detectGlobalInstall('');
      expect(result.isGlobalInstall).toBe(false);
    });

    it('无关命令是安全的', () => {
      const result = detectGlobalInstall('ls -la');
      expect(result.isGlobalInstall).toBe(false);
    });
  });

  describe('链式命令', () => {
    it('链式命令中检测全局安装', () => {
      const result = detectGlobalInstall('ls && npm install -g typescript');
      expect(result.isGlobalInstall).toBe(true);
    });

    it('链式命令中本地安装是安全的', () => {
      const result = detectGlobalInstall('ls && npm install typescript');
      expect(result.isGlobalInstall).toBe(false);
    });

    it('管道命令中检测全局安装', () => {
      const result = detectGlobalInstall('echo hi | bun install -g typescript');
      expect(result.isGlobalInstall).toBe(true);
    });
  });

  describe('dependencyGuardReason 兼容契约', () => {
    it('安全命令返回 null', () => {
      expect(dependencyGuardReason('npm install typescript')).toBeNull();
    });

    it('全局安装返回原因字符串', () => {
      const reason = dependencyGuardReason('npm install -g typescript');
      expect(reason).not.toBeNull();
      expect(typeof reason).toBe('string');
    });

    it('bun 全局安装返回原因字符串', () => {
      const reason = dependencyGuardReason('bun install -g typescript');
      expect(reason).not.toBeNull();
    });
  });

  describe('DENY_REASON 常量', () => {
    it('导出了拒绝原因常量', () => {
      expect(DENY_REASON_GLOBAL_INSTALL).toBeDefined();
      expect(typeof DENY_REASON_GLOBAL_INSTALL).toBe('string');
    });
  });
});
