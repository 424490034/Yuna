/** @jest-environment node */

import path from 'node:path';

import {
  ghidraHostSupported,
  locateBinjaInstall,
  locateIdaInstall,
  resolveActiveBackend,
  resolveDisasmAvailability,
  type DisasmInstallHost,
} from '../install';
import { normalizeDisassemblerSettings } from '../settings';
import { makeTempDir, removeTempDir, writeTempFile } from './helpers/temp';

describe('安装探测与后端选择', () => {
  const dirs: string[] = [];

  afterAll(() => {
    for (const dir of dirs) {
      removeTempDir(dir);
    }
  });

  function temp(prefix: string): string {
    const dir = makeTempDir(prefix);
    dirs.push(dir);
    return dir;
  }

  function host(overrides: Partial<DisasmInstallHost> = {}): DisasmInstallHost {
    return {
      platform: 'win32',
      arch: 'x64',
      env: {},
      home: temp('home'),
      defaultDirs: [],
      ...overrides,
    };
  }

  function writeGhidraInstall(dir: string): string {
    writeTempFile(dir, 'Ghidra/application.properties', 'application.version=12.2\n');
    writeTempFile(dir, 'Ghidra/Features/PyGhidra/lib/PyGhidra.jar', 'jar');
    return dir;
  }

  function writeJdk(dir: string): string {
    writeTempFile(dir, 'release', 'JAVA_VERSION="21.0.1"\n');
    writeTempFile(dir, 'bin/java.exe', '');
    return dir;
  }

  it('通过 IDADIR 定位含 idalib 的 IDA', () => {
    const ida = temp('ida');
    writeTempFile(ida, 'idalib.dll', 'x');
    const env = { IDADIR: ida };
    expect(locateIdaInstall(undefined, host({ env }))).toBe(ida);
  });

  it('显式安装目录缺少 idalib 时不再回退', () => {
    const empty = temp('ida-empty');
    const other = temp('ida-other');
    writeTempFile(other, 'idalib.dll', 'x');
    const env = { IDADIR: other };
    expect(locateIdaInstall(empty, host({ env }))).toBeUndefined();
  });

  it('定位 Binary Ninja 核心库', () => {
    const binja = temp('binja');
    writeTempFile(binja, 'binaryninjacore.dll', 'x');
    expect(locateBinjaInstall(undefined, host({ env: { BN_INSTALL_DIR: binja } }))).toBe(binja);
    expect(locateBinjaInstall(binja, host({ env: {} }))).toBe(binja);
    expect(locateBinjaInstall(temp('binja-empty'), host({ env: {} }))).toBeUndefined();
  });

  it('Ghidra 平台支持范围', () => {
    expect(ghidraHostSupported('win32', 'x64')).toBe(true);
    expect(ghidraHostSupported('win32', 'arm64')).toBe(false);
    expect(ghidraHostSupported('linux', 'x64')).toBe(true);
    expect(ghidraHostSupported('darwin', 'arm64')).toBe(true);
  });

  it('auto 优先 IDA，其次 Ghidra，从不选择 Binary Ninja', () => {
    expect(resolveActiveBackend('auto', { ida: 'ida', ghidra: true, binja: 'binja' })).toBe('ida');
    expect(resolveActiveBackend('auto', { ghidra: true, binja: 'binja' })).toBe('ghidra');
    expect(resolveActiveBackend('auto', { ghidra: false, binja: 'binja' })).toBeUndefined();
  });

  it('显式选择不回落，binja 仅在可用时生效', () => {
    expect(resolveActiveBackend('binja', { ghidra: true, binja: 'binja' })).toBe('binja');
    expect(resolveActiveBackend('binja', { ghidra: true })).toBeUndefined();
    expect(resolveActiveBackend('ida', { ghidra: true })).toBeUndefined();
    expect(resolveActiveBackend('ghidra', { ghidra: true })).toBe('ghidra');
  });

  it('none 始终关闭分析', () => {
    expect(resolveActiveBackend('none', { ida: 'ida', ghidra: true, binja: 'binja' })).toBeUndefined();
  });

  it('resolveDisasmAvailability 汇总三后端状态', () => {
    const ida = temp('ida-avail');
    writeTempFile(ida, 'idalib.dll', 'x');
    const binja = temp('binja-avail');
    writeTempFile(binja, 'binaryninjacore.dll', 'x');
    const ghidra = writeGhidraInstall(temp('ghidra-avail'));
    const jdk = writeJdk(temp('jdk-avail'));
    const availability = resolveDisasmAvailability({
      settings: normalizeDisassemblerSettings({
        'disassembler.idaInstallDir': ida,
        'disassembler.binjaInstallDir': binja,
        'disassembler.ghidraInstallDir': ghidra,
      }),
      host: host({ env: { JAVA_HOME: jdk } }),
    });
    expect(availability).toMatchObject({ ida, ghidra: true, binja });
    expect(availability.ghidraReadiness?.state).toBe('ready');
  });

  it('Ghidra 未安装时不可用并给出明确状态', () => {
    const availability = resolveDisasmAvailability({
      settings: normalizeDisassemblerSettings({}),
      host: host({ env: {} }),
      storeRoot: temp('ghidra-avail-missing'),
    });
    expect(availability.ghidra).toBe(false);
    expect(availability.ghidraReadiness?.state).toBe('missing');
  });

  it('解析目录时忽略末尾空格', () => {
    const ida = temp('ida-trim');
    writeTempFile(ida, 'idalib.dll', 'x');
    expect(locateIdaInstall(`  ${ida}  `, host({ env: {} }))).toBe(ida);
    expect(locateBinjaInstall(path.join(ida, 'missing'), host({ env: {} }))).toBeUndefined();
  });
});
