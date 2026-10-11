// info translateCommandForShell 单元测试
// info 覆盖：cd /d 改写、PS5.1 的 && / || 平铺翻译（含混合链）、引号内操作符保护、PS7 与非 PowerShell 透传

import {
  isLegacyWindowsPowerShell,
  translateCommandForShell,
  resolveTrustedWindowsSystemTool,
  resolveTrustedWindowsCmdExe,
} from '../executeCommandShell';

/** Windows PowerShell 5.1 典型路径 */
const PS51_PATH = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
/** PowerShell 7 典型路径 */
const PWSH7_PATH = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
/** bash 路径（非 PowerShell） */
const BASH_PATH = '/usr/bin/bash';

/** 强制 process.platform 为指定值（测试结束恢复） */
function withPlatform(platform: string, fn: () => void): void {
  const original = process.platform;
  Object.defineProperty(process, 'platform', { value: platform });
  try {
    fn();
  } finally {
    Object.defineProperty(process, 'platform', { value: original });
  }
}

describe('isLegacyWindowsPowerShell', () => {
  it('win32 下 powershell.exe 判定为 5.1', () => {
    withPlatform('win32', () => {
      expect(isLegacyWindowsPowerShell(PS51_PATH)).toBe(true);
    });
  });

  it('win32 下 pwsh.exe 判定为非 5.1', () => {
    withPlatform('win32', () => {
      expect(isLegacyWindowsPowerShell(PWSH7_PATH)).toBe(false);
    });
  });

  it('非 win32 一律判定为非 5.1', () => {
    withPlatform('darwin', () => {
      expect(isLegacyWindowsPowerShell(PS51_PATH)).toBe(false);
    });
  });
});

describe('translateCommandForShell', () => {
  it('非 PowerShell shell 原样返回', () => {
    withPlatform('win32', () => {
      const command = 'cd /d D:\\work && dir && echo "a && b"';
      expect(translateCommandForShell(command, BASH_PATH)).toBe(command);
    });
  });

  it('PS5.1 无链操作符且无 cd /d 时原样返回', () => {
    withPlatform('win32', () => {
      const command = 'Get-ChildItem -Force';
      expect(translateCommandForShell(command, PS51_PATH)).toBe(command);
    });
  });

  it('PS5.1 下改写 cd /d（含大小写与 chdir 变体）', () => {
    withPlatform('win32', () => {
      expect(translateCommandForShell('cd /d D:\\work', PS51_PATH)).toBe(
        'cd D:\\work',
      );
      expect(translateCommandForShell('CD /D D:\\work', PS51_PATH)).toBe(
        'CD D:\\work',
      );
      expect(translateCommandForShell('chdir /d ..', PS51_PATH)).toBe(
        'chdir ..',
      );
    });
  });

  it('非片段首的 /d 参数不受影响（如 reg query）', () => {
    withPlatform('win32', () => {
      const command = 'reg query HKLM /v Name /d';
      expect(translateCommandForShell(command, PS51_PATH)).toBe(command);
    });
  });

  it('PS5.1 下 && 链翻译为 if ($?) 平铺形式', () => {
    withPlatform('win32', () => {
      const result = translateCommandForShell('mkdir build && cd build', PS51_PATH);
      expect(result).toBe(
        'mkdir build; $yunaChainOk = $?; if ($yunaChainOk) { cd build; $yunaChainOk = $? }',
      );
    });
  });

  it('PS5.1 下 || 链翻译为 if (-not $?) 平铺形式', () => {
    withPlatform('win32', () => {
      const result = translateCommandForShell('test A || echo fallback', PS51_PATH);
      expect(result).toBe(
        'test A; $yunaChainOk = $?; if (-not $yunaChainOk) { echo fallback; $yunaChainOk = $? }',
      );
    });
  });

  it('PS5.1 下混合链 A && B || C 保持 cmd 左结合语义', () => {
    withPlatform('win32', () => {
      const result = translateCommandForShell(
        'a && b || c && d',
        PS51_PATH,
      );
      expect(result).toBe(
        'a; $yunaChainOk = $?; ' +
          'if ($yunaChainOk) { b; $yunaChainOk = $? }; ' +
          'if (-not $yunaChainOk) { c; $yunaChainOk = $? }; ' +
          'if ($yunaChainOk) { d; $yunaChainOk = $? }',
      );
    });
  });

  it('引号内的 && 与 || 不参与切分', () => {
    withPlatform('win32', () => {
      const command = 'echo "a && b" && echo done';
      const result = translateCommandForShell(command, PS51_PATH);
      // info 双引号内 && 被保留在首片段中
      expect(result).toContain('echo "a && b"');
      expect(result).toContain("if ($yunaChainOk) { echo done");
      expect(result).not.toContain('echo "a; $yunaChainOk');
    });
  });

  it('链中各片段的 cd /d 一并被改写', () => {
    withPlatform('win32', () => {
      const result = translateCommandForShell(
        'cd /d D:\\a && cd /d E:\\b',
        PS51_PATH,
      );
      expect(result).toBe(
        'cd D:\\a; $yunaChainOk = $?; if ($yunaChainOk) { cd E:\\b; $yunaChainOk = $? }',
      );
    });
  });

  it('PS7 下 && / || 原生支持，仅改写 cd /d', () => {
    withPlatform('win32', () => {
      const command = 'cd /d D:\\work && pnpm test && echo ok';
      const result = translateCommandForShell(command, PWSH7_PATH);
      expect(result).toBe('cd D:\\work && pnpm test && echo ok');
    });
  });

  it('PS7 下无需翻译时原样返回', () => {
    withPlatform('win32', () => {
      const command = 'pnpm build && pnpm test';
      expect(translateCommandForShell(command, PWSH7_PATH)).toBe(command);
    });
  });

  it('单引号内的操作符不参与切分', () => {
    withPlatform('win32', () => {
      const command = "Write-Output 'x || y'";
      expect(translateCommandForShell(command, PS51_PATH)).toBe(command);
    });
  });

  it('POSIX 平台一律原样返回', () => {
    withPlatform('linux', () => {
      const command = 'cd /d X && echo hi';
      expect(translateCommandForShell(command, PS51_PATH)).toBe(command);
    });
  });

  it('PS5.1 下补全无空格重定向（word>file → word > file）', () => {
    withPlatform('win32', () => {
      expect(translateCommandForShell('echo hello-yuna>t.txt', PS51_PATH)).toBe(
        'echo hello-yuna >t.txt',
      );
      expect(translateCommandForShell('cmd /c a>>b.log', PS51_PATH)).toBe(
        'cmd /c a >>b.log',
      );
    });
  });

  it('流重定向 2> 与 2>&1 不受影响', () => {
    withPlatform('win32', () => {
      expect(translateCommandForShell('dir 2>&1', PS51_PATH)).toBe('dir 2>&1');
      expect(translateCommandForShell('node x.js 2>err.txt', PS51_PATH)).toBe(
        'node x.js 2>err.txt',
      );
    });
  });

  it('PS7 下也做重定向规范化', () => {
    withPlatform('win32', () => {
      expect(translateCommandForShell('echo hi>t.txt', PWSH7_PATH)).toBe(
        'echo hi >t.txt',
      );
    });
  });
});

describe('resolveTrustedWindowsSystemTool / resolveTrustedWindowsCmdExe', () => {
  const ORIGINAL_SYSTEM_ROOT = process.env.SystemRoot;

  afterEach(() => {
    if (ORIGINAL_SYSTEM_ROOT === undefined) {
      delete process.env.SystemRoot;
    } else {
      process.env.SystemRoot = ORIGINAL_SYSTEM_ROOT;
    }
  });

  it('win32 下拼接 SystemRoot\\System32 绝对路径（不依赖 PATH 搜索）', () => {
    withPlatform('win32', () => {
      process.env.SystemRoot = 'C:\\Windows';
      expect(resolveTrustedWindowsSystemTool('taskkill.exe')).toBe(
        'C:\\Windows\\System32\\taskkill.exe',
      );
      expect(resolveTrustedWindowsCmdExe()).toBe('C:\\Windows\\System32\\cmd.exe');
    });
  });

  it('SystemRoot/WINDIR 缺省时回落 C:\\Windows', () => {
    withPlatform('win32', () => {
      delete process.env.SystemRoot;
      delete process.env.WINDIR;
      expect(resolveTrustedWindowsCmdExe()).toBe('C:\\Windows\\System32\\cmd.exe');
    });
  });

  it('非 win32 原样返回裸名', () => {
    withPlatform('linux', () => {
      expect(resolveTrustedWindowsSystemTool('taskkill.exe')).toBe('taskkill.exe');
      expect(resolveTrustedWindowsCmdExe()).toBe('cmd.exe');
    });
  });
});
