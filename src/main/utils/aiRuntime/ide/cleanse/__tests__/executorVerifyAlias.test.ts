/**
 * 验证执行器语言族别名单测（CL1/CL2 接线）
 * 覆盖：JVM/.NET 语言族按别名命中已发现检查器并真实执行验证命令
 */
import { createCommandVerifyRunner } from '../executorAdapter';

/** 构造可执行并通过断言的验证运行器 */
function makeRunner(options: {
  discovered: Parameters<typeof createCommandVerifyRunner>[0]['discovered'];
  onRun: (binary: string, args: readonly string[]) => void;
}): ReturnType<typeof createCommandVerifyRunner> {
  return createCommandVerifyRunner({
    projectCwd: 'D:/proj',
    discovered: options.discovered,
    runCommand: async (binary, args) => {
      options.onRun(binary, args);
      return { stdout: '', stderr: '', exitCode: 0 };
    },
  });
}

describe('createCommandVerifyRunner 语言族别名', () => {
  it('JVM 语言族按别名命中 Gradle 包装器并执行验证', async () => {
    const gradleDef = {
      id: 'jvm:gradle-check:.',
      label: 'Gradle check',
      language: 'JVM',
      root: '.',
      binary: 'D:/proj/gradlew.bat',
      binaries: ['gradle'],
      args: ['check'],
      verifyArgs: ['check'],
      parser: 'generic' as const,
      command: 'gradlew.bat check',
    };
    let executed = false;
    const runner = makeRunner({
      discovered: [gradleDef],
      onRun: (binary, args) => {
        executed = true;
        expect(binary).toContain('gradlew.bat');
        expect(args).toEqual(['check']);
      },
    });
    const diagnostics = await runner.run({ checker: 'gradle', language: 'java' });
    expect(executed).toBe(true);
    expect(diagnostics).toHaveLength(0);
  });

  it('.NET 语言族按别名命中 dotnet build 并执行验证', async () => {
    const dotnetDef = {
      id: 'dotnet:dotnet-build:.',
      label: 'dotnet build',
      language: '.NET',
      root: '.',
      binary: 'dotnet',
      binaries: ['dotnet'],
      args: ['build'],
      verifyArgs: ['build'],
      parser: 'generic' as const,
      command: 'dotnet build',
    };
    let executed = false;
    const runner = makeRunner({
      discovered: [dotnetDef],
      onRun: () => {
        executed = true;
      },
    });
    await runner.run({ checker: 'dotnet', language: 'csharp' });
    expect(executed).toBe(true);
  });
});
