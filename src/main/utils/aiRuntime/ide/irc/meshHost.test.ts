import { ensureAgentMeshWired, isAgentMeshEnabled, resetAgentMeshForTests } from './meshHost';

describe('meshHost', () => {
  afterEach(() => resetAgentMeshForTests());

  it('isAgentMeshEnabled：缺省关闭，显式开启才启用', () => {
    expect(isAgentMeshEnabled(undefined)).toBe(false);
    expect(isAgentMeshEnabled({})).toBe(false);
    expect(isAgentMeshEnabled({ irc: { enabled: true } })).toBe(false);
    expect(isAgentMeshEnabled({ 'irc.mesh': true })).toBe(true);
    expect(isAgentMeshEnabled({ irc: { mesh: true } })).toBe(true);
  });

  it('isAgentMeshEnabled：IRC 关闭时 mesh 一并关闭', () => {
    expect(isAgentMeshEnabled({ 'irc.enabled': false, 'irc.mesh': true })).toBe(false);
    expect(isAgentMeshEnabled({ irc: false, 'irc.mesh': true })).toBe(false);
    expect(isAgentMeshEnabled({ irc: { enabled: false, mesh: true } })).toBe(false);
  });

  it('ensureAgentMeshWired：缺少绝对项目目录时不接入', () => {
    expect(() => ensureAgentMeshWired({ projectDir: null, settings: { 'irc.mesh': true } })).not.toThrow();
    expect(() => ensureAgentMeshWired({ projectDir: 'relative/path', settings: { 'irc.mesh': true } })).not.toThrow();
  });

  it('ensureAgentMeshWired：未开启 mesh 时不接入', () => {
    expect(() => ensureAgentMeshWired({ projectDir: '/proj', settings: {} })).not.toThrow();
  });
});
