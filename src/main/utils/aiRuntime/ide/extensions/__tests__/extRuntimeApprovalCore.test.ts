/**
 * extRuntimeApprovalCore 单测：声明解析与审批门禁。
 */
import {
  EXT_RUNTIME_CAPABILITIES,
  extRuntimeCapabilityProposal,
  readExtensionRuntimeDeclaration,
  resolveExtensionRuntimeGrant,
  type ExtRuntimeDeclaration,
} from '../extRuntimeApprovalCore';
import { parseExtensionManifest } from '../extManifest';

const EXT_ID = 'demo.demo-ext';

/** 构造声明 */
function declaration(capabilities: ExtRuntimeDeclaration['capabilities']): ExtRuntimeDeclaration {
  return { capabilities };
}

describe('readExtensionRuntimeDeclaration', () => {
  it('仅保留白名单能力并去重', () => {
    const parsed = readExtensionRuntimeDeclaration({
      extensionRuntime: {
        capabilities: ['startAgent', 'startAgent', 'unknown', 42, 'contextBreakdown'],
      },
    });
    expect(parsed.capabilities).toEqual(['startAgent', 'contextBreakdown']);
  });

  it('缺失或格式错误返回空声明', () => {
    expect(readExtensionRuntimeDeclaration(null).capabilities).toEqual([]);
    expect(readExtensionRuntimeDeclaration({ extensionRuntime: { capabilities: 'x' } }).capabilities).toEqual([]);
    expect(readExtensionRuntimeDeclaration({}).capabilities).toEqual([]);
  });
});

describe('resolveExtensionRuntimeGrant', () => {
  const capability = 'startAgent';
  const proposal = extRuntimeCapabilityProposal(capability);

  it('策略为 all 且已声明且已授予时放行', () => {
    const grant = resolveExtensionRuntimeGrant({
      extensionId: EXT_ID,
      capability,
      declaration: declaration([capability]),
      grants: { [EXT_ID]: [proposal] },
      policy: 'all',
    });
    expect(grant).toEqual({ granted: true, proposal });
  });

  it('策略 off 拒绝', () => {
    const grant = resolveExtensionRuntimeGrant({
      extensionId: EXT_ID,
      capability,
      declaration: declaration([capability]),
      grants: { [EXT_ID]: [proposal] },
      policy: 'off',
    });
    expect(grant.granted).toBe(false);
    expect(grant.reason).toBe('policy-off');
  });

  it('未声明拒绝', () => {
    const grant = resolveExtensionRuntimeGrant({
      extensionId: EXT_ID,
      capability,
      declaration: declaration(['startAsyncJob']),
      grants: { [EXT_ID]: [proposal] },
      policy: 'all',
    });
    expect(grant.granted).toBe(false);
    expect(grant.reason).toBe('not-declared');
  });

  it('已声明但未授予拒绝', () => {
    const grant = resolveExtensionRuntimeGrant({
      extensionId: EXT_ID,
      capability,
      declaration: declaration([capability]),
      grants: {},
      policy: 'all',
    });
    expect(grant.granted).toBe(false);
    expect(grant.reason).toBe('not-granted');
  });

  it('清单解析输出运行时声明，未声明时缺省', () => {
    const declared = parseExtensionManifest(
      {
        publisher: 'demo',
        name: 'ext',
        version: '1.0.0',
        extensionRuntime: { capabilities: ['startAgent'] },
      },
      'C:/ext',
    );
    expect(declared.runtime).toEqual({ capabilities: ['startAgent'] });
    const plain = parseExtensionManifest(
      { publisher: 'demo', name: 'ext2', version: '1.0.0' },
      'C:/ext',
    );
    expect(plain.runtime).toBeUndefined();
  });

  it('三能力提案名稳定', () => {
    expect(EXT_RUNTIME_CAPABILITIES.map(extRuntimeCapabilityProposal)).toEqual([
      'yuna.extensionRuntime.startAsyncJob',
      'yuna.extensionRuntime.startAgent',
      'yuna.extensionRuntime.contextBreakdown',
    ]);
  });
});
