// worker staging 纯逻辑测试：参数、帧、断点与证据渲染
import { EXPECTED_ENGINE_VERSION } from '../../src/main/utils/ai/tools/ide/engineVersion.generated';
import {
  classifyFirstBreakpoint,
  collectHandshake,
  expectedLeafAddonFileName,
  firstErrorLine,
  parseVerifyArgs,
  parseWorkerFrames,
  renderEvidence,
  validateLeafAddonMain,
  type VerificationReport,
} from '../lib/worker-staging-core';

describe('worker-staging-core', () => {
  describe('parseVerifyArgs', () => {
    it('使用派生默认版本矩阵', () => {
      const options = parseVerifyArgs([]);
      expect(options.targetVersion).toBe(EXPECTED_ENGINE_VERSION);
      expect(options.probeVersion).toBeNull();
      expect(options.fallbackVersion).toBe('18.20.2');
    });

    it('支持覆盖版本与路径类参数', () => {
      const options = parseVerifyArgs([
        '--version',
        '19.4.0',
        '--probe',
        '19.2.0',
        '--fallback',
        '18.20.2',
        '--staging',
        'D:/tmp/stage',
        '--bun',
        'D:/tmp/bun.exe',
        '--evidence',
        'evidence',
        '--keep-staging',
      ]);
      expect(options.stagingRoot).toBe('D:/tmp/stage');
      expect(options.bunPath).toBe('D:/tmp/bun.exe');
      expect(options.evidenceDir).toBe('evidence');
      expect(options.keepStaging).toBe(true);
    });

    it('支持关闭探测与回退', () => {
      const options = parseVerifyArgs(['--no-probe', '--no-fallback']);
      expect(options.probeVersion).toBeNull();
      expect(options.fallbackVersion).toBeNull();
    });

    it('非法版本与未知参数直接报错', () => {
      expect(() => parseVerifyArgs(['--version', '19'])).toThrow('版本号非法');
      expect(() => parseVerifyArgs(['--unknown'])).toThrow('未知参数');
      expect(() => parseVerifyArgs(['--version'])).toThrow('缺少值');
    });
  });

  describe('parseWorkerFrames / collectHandshake', () => {
    it('忽略非 JSON 行并提取 ready 与 ping', () => {
      const frames = parseWorkerFrames(
        [
          'noise',
          '{"type":"ready","ideToolVersion":"19.4.0","tools":["read","edit"]}',
          '{"type":"ok","id":1,"result":{"pong":true}}',
        ].join('\n'),
      );
      expect(frames).toHaveLength(2);
      const handshake = collectHandshake(frames);
      expect(handshake).toEqual({
        version: '19.4.0',
        tools: ['read', 'edit'],
        pingOk: true,
      });
    });

    it('ready 缺失或 ping 未返回时给出明确状态', () => {
      expect(collectHandshake(parseWorkerFrames('{"type":"ok","id":1}'))).toBeNull();
      const handshake = collectHandshake(
        parseWorkerFrames('{"type":"ready","ideToolVersion":"19.4.0","tools":[]}'),
      );
      expect(handshake?.pingOk).toBe(false);
    });
  });

  describe('validateLeafAddonMain', () => {
    it('生成约定的单一 addon 主文件名', () => {
      expect(expectedLeafAddonFileName('win32-x64')).toBe('yuna_natives.win32-x64.node');
    });

    it('只接受 yuna_natives.<tag>.node 主文件', () => {
      const single = validateLeafAddonMain({
        platform: 'win32-x64',
        main: './yuna_natives.win32-x64.node',
        version: '19.4.1',
      });
      expect(single).toMatchObject({ ok: true, actual: 'yuna_natives.win32-x64.node' });
      expect(
        validateLeafAddonMain({
          platform: 'win32-x64',
          main: 'yuna_natives.win32-x64.node',
          version: null,
        }).ok,
      ).toBe(true);
    });

    it('拒绝旧 pi_natives 与 -baseline/-modern 变体主文件', () => {
      expect(
        validateLeafAddonMain({
          platform: 'win32-x64',
          main: './pi_natives.win32-x64.node',
          version: '19.4.1',
        }).ok,
      ).toBe(false);
      const baseline = validateLeafAddonMain({
        platform: 'win32-x64',
        main: './yuna_natives.win32-x64-baseline.node',
        version: '19.4.1',
      });
      expect(baseline.ok).toBe(false);
      expect(baseline.message).toContain('yuna_natives.win32-x64.node');
      const modern = validateLeafAddonMain({
        platform: 'linux-x64',
        main: 'yuna_natives.linux-x64-modern.node',
        version: '19.4.0',
      });
      expect(modern.ok).toBe(false);
    });

    it('未知、缺失或平台不匹配的主文件名一律拒绝', () => {
      const missing = validateLeafAddonMain({ platform: 'win32-arm64', main: '', version: '19.4.0' });
      expect(missing.ok).toBe(false);
      const unknown = validateLeafAddonMain({
        platform: 'win32-x64',
        main: './yuna_natives.win32-x64-sse42.node',
        version: '19.4.0',
      });
      expect(unknown.ok).toBe(false);
      const wrongPlatform = validateLeafAddonMain({
        platform: 'win32-arm64',
        main: './yuna_natives.win32-x64.node',
        version: '19.4.1',
      });
      expect(wrongPlatform.ok).toBe(false);
    });
  });

  describe('classifyFirstBreakpoint / firstErrorLine', () => {
    it('识别 19.1.0 发布包缺失路径', () => {
      const message =
        "error: Cannot find module '../../../../../browser-relay/extension/messages'";
      expect(classifyFirstBreakpoint(message)).toBe(
        'browser-relay/extension/messages 发布包缺失',
      );
      expect(firstErrorLine(message)).toContain('browser-relay/extension/messages');
    });

    it('识别 native ABI 与依赖解析失败', () => {
      expect(classifyFirstBreakpoint('NODE_MODULE_VERSION 137 mismatch')).toBe(
        'ide-natives ABI 不匹配',
      );
      expect(classifyFirstBreakpoint('Cannot find module dotenv')).toBe(
        '依赖入口解析失败',
      );
      expect(classifyFirstBreakpoint('something else')).toBe('未归类失败');
    });
  });

  describe('renderEvidence', () => {
    it('输出阶段、握手、原生与探测信息且不含 staging 绝对路径', () => {
      const report: VerificationReport = {
        generatedAt: '2026-11-22T00:00:00.000Z',
        platform: 'win32-x64',
        bunVersion: '1.4.5',
        targetVersion: '19.4.0',
        stages: [{ name: 'build', status: 'pass', detail: 'ide-tool-worker.js' }],
        handshake: { version: '19.4.0', tools: ['read'], pingOk: true },
        native: { packages: ['@yuna-platform/ide-natives', '@oh-my-pi/pi-natives'], hash: 'ABCD', diffCount: 1 },
        fallback: { version: '18.20.2', handshakeVersion: '18.20.2', pingOk: true },
        probe: {
          version: '19.1.0',
          status: 'blocked',
          firstBreakpoint: 'browser-relay/extension/messages 发布包缺失',
          message: 'error: Cannot find module',
        },
      };
      const markdown = renderEvidence(report);
      expect(markdown).toContain('| build | pass |');
      expect(markdown).toContain('ping：通过');
      expect(markdown).toContain('@yuna-platform/ide-natives');
      expect(markdown).toContain('首个断点：browser-relay/extension/messages 发布包缺失');
      expect(markdown).not.toContain('C:\\');
    });
  });
});
