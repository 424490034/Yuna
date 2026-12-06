import path from 'node:path';
import { parseBuildFlags, parseProfileArg, resolveBuildPlan } from '../ide-rust/build';

describe('ide rust build plan', () => {
  it('uses bun napi build on windows', () => {
    const plan = resolveBuildPlan('win32', 'x64', 'D:/repo', 'local');
    expect(plan.backend).toBe('cargo-napi');
    expect(plan.command.endsWith('bun.exe')).toBe(true);
    expect(plan.args[0]).toBe(path.join('rust', 'ide', 'packages', 'natives', 'scripts', 'build-bindings.ts'));
    expect(plan.addonFileName).toBe('yuna_natives.win32-x64.node');
  });

  it('defaults to local when no env or flag is set', () => {
    const previous = process.env.YUNA_NATIVE_CARGO_PROFILE;
    delete process.env.YUNA_NATIVE_CARGO_PROFILE;
    try {
      expect(resolveBuildPlan('win32', 'x64', 'D:/repo').profile).toBe('local');
      expect(parseProfileArg([], resolveBuildPlan('win32', 'x64', 'D:/repo').profile)).toBe('local');
    } finally {
      if (previous !== undefined) process.env.YUNA_NATIVE_CARGO_PROFILE = previous;
    }
  });

  it('honors an explicit ci profile', () => {
    expect(resolveBuildPlan('win32', 'x64', 'D:/repo', 'ci').profile).toBe('ci');
    expect(parseProfileArg(['--profile', 'ci'], 'local')).toBe('ci');
    expect(parseProfileArg(['--profile=ci'], 'local')).toBe('ci');
  });

  it('honors an explicit release profile', () => {
    expect(resolveBuildPlan('win32', 'x64', 'D:/repo', 'release').profile).toBe('release');
    expect(parseProfileArg(['--profile', 'release'], 'local')).toBe('release');
    expect(parseProfileArg(['--profile=release'], 'local')).toBe('release');
    expect(parseProfileArg(['--profile', 'release'], resolveBuildPlan('win32', 'x64', 'D:/repo').profile)).toBe(
      'release',
    );
  });

  it('parses ensure and force flags', () => {
    expect(parseBuildFlags(['--ensure'])).toEqual({ ensure: true, force: false });
    expect(parseBuildFlags(['--force'])).toEqual({ ensure: false, force: true });
    expect(parseBuildFlags(['--ensure', '--force', '--profile', 'release'])).toEqual({ ensure: true, force: true });
    expect(parseBuildFlags([])).toEqual({ ensure: false, force: false });
  });
});
