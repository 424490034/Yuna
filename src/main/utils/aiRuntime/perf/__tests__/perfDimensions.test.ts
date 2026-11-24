/**
 * 维度归一化测试：路由组/IO 类别/流式判定、LSP server/操作桶、根规模分桶与有界维度键。
 */

import {
  ROOT_SCALE_FILE_MEDIUM_MAX,
  ROOT_SCALE_FILE_SMALL_MAX,
  ROOT_SCALE_ROOT_MEDIUM_MAX,
  ROOT_SCALE_ROOT_SMALL_MAX,
  buildIndexPerfDimensions,
  buildLspPerfDimensions,
  buildRpcPerfDimensions,
  bucketRootScaleByFileCount,
  bucketRootScaleByRootCount,
  formatDimensionKey,
  isOverviewExcluded,
  isRpcStreamPath,
  normalizeLspOperation,
  normalizeLspServer,
  normalizeRpcIoClass,
  normalizeRpcRouteGroup,
  type RpcRouteGroup,
} from '../perfDimensions';

describe('RPC 路由维度归一化', () => {
  it('路由首段命中白名单则保留，未知段折叠为 other', () => {
    expect(normalizeRpcRouteGroup('/common/files/download')).toBe('common');
    expect(normalizeRpcRouteGroup('/ide/git/rpc')).toBe('ide');
    expect(normalizeRpcRouteGroup('/zoo/unknown/path')).toBe('other');
    expect(normalizeRpcRouteGroup('')).toBe('other');
  });

  it('下载段与下载子路由判定为 download，bridge 路由不受影响', () => {
    expect(normalizeRpcIoClass('/common/files/download')).toBe('download');
    expect(normalizeRpcIoClass('/desktop/downloads')).toBe('download');
    expect(normalizeRpcIoClass('/download-bridge/pair/start')).toBe('normal');
  });

  it('git 段判定为 git，普通业务为 normal', () => {
    expect(normalizeRpcIoClass('/ide/git/rpc')).toBe('git');
    expect(normalizeRpcIoClass('/project/newBasicsInfo/git/commitsQuery')).toBe('git');
    expect(normalizeRpcIoClass('/ai/sessions/list')).toBe('normal');
  });

  it('stream / events / sse 路由判定为流式', () => {
    expect(isRpcStreamPath('/ai/discussion/events')).toBe(true);
    expect(isRpcStreamPath('/ide/voice/pcm-stream')).toBe(true);
    expect(isRpcStreamPath('/ai/sessions/list')).toBe(false);
  });

  it('构建 RPC 维度包含路由组、IO 类别与流式标记', () => {
    expect(buildRpcPerfDimensions('/recorder/full/download/video')).toEqual({
      routeGroup: 'recorder',
      ioClass: 'download',
      stream: false,
    });
  });
});

describe('LSP 维度归一化', () => {
  it('server 标识按语言家族归类，未知折叠为 other', () => {
    expect(normalizeLspServer('plugin:yuna-builtin:typescript')).toBe('typescript');
    expect(normalizeLspServer('plugin:yuna-builtin:rust-analyzer')).toBe('rust');
    expect(normalizeLspServer('plugin:yuna-builtin:clangd')).toBe('clang');
    expect(normalizeLspServer('eslint-linter')).toBe('linter');
    expect(normalizeLspServer('mystery-server')).toBe('other');
  });

  it('操作按 LSP 方法归类，未知折叠为 other', () => {
    expect(normalizeLspOperation('textDocument/hover')).toBe('hover');
    expect(normalizeLspOperation('textDocument/references')).toBe('references');
    expect(normalizeLspOperation('workspace/symbol')).toBe('workspace-symbol');
    expect(normalizeLspOperation('textDocument/unknown')).toBe('other');
  });

  it('构建 LSP 维度固定 server/操作/根规模三项', () => {
    expect(
      buildLspPerfDimensions({
        serverId: 'plugin:yuna-builtin:typescript',
        method: 'textDocument/hover',
        rootScale: 'small',
      }),
    ).toEqual({ server: 'typescript', operation: 'hover', rootScale: 'small' });
  });
});

describe('根规模分桶', () => {
  it('文件数分桶覆盖空/小/中/大边界', () => {
    expect(bucketRootScaleByFileCount(0)).toBe('empty');
    expect(bucketRootScaleByFileCount(ROOT_SCALE_FILE_SMALL_MAX)).toBe('small');
    expect(bucketRootScaleByFileCount(ROOT_SCALE_FILE_SMALL_MAX + 1)).toBe('medium');
    expect(bucketRootScaleByFileCount(ROOT_SCALE_FILE_MEDIUM_MAX)).toBe('medium');
    expect(bucketRootScaleByFileCount(ROOT_SCALE_FILE_MEDIUM_MAX + 1)).toBe('large');
  });

  it('根数量分桶覆盖空/小/中/大边界', () => {
    expect(bucketRootScaleByRootCount(0)).toBe('empty');
    expect(bucketRootScaleByRootCount(ROOT_SCALE_ROOT_SMALL_MAX)).toBe('small');
    expect(bucketRootScaleByRootCount(ROOT_SCALE_ROOT_SMALL_MAX + 1)).toBe('medium');
    expect(bucketRootScaleByRootCount(ROOT_SCALE_ROOT_MEDIUM_MAX)).toBe('medium');
    expect(bucketRootScaleByRootCount(ROOT_SCALE_ROOT_MEDIUM_MAX + 1)).toBe('large');
  });

  it('索引维度仅包含根规模', () => {
    expect(buildIndexPerfDimensions(10)).toEqual({ rootScale: 'small' });
  });
});

describe('有界维度键与总览排除', () => {
  it('RPC / 索引 / LSP 生成稳定维度键', () => {
    expect(
      formatDimensionKey('rpc', { routeGroup: 'common', ioClass: 'download', stream: false }),
    ).toBe('rpc|routeGroup=common|ioClass=download|stream=0');
    expect(formatDimensionKey('index', { rootScale: 'large' })).toBe('index|rootScale=large');
    expect(
      formatDimensionKey('lsp', {
        server: 'typescript',
        operation: 'hover',
        rootScale: 'small',
      }),
    ).toBe('lsp|server=typescript|operation=hover|rootScale=small');
  });

  it('不支持维度的指标返回 null', () => {
    expect(formatDimensionKey('heap', {})).toBeNull();
    expect(formatDimensionKey('startup', {})).toBeNull();
  });

  it('越界标签折叠为安全值，避免高基数', () => {
    const forged = { routeGroup: 'runtime-' + Date.now() } as unknown as RpcRouteGroup;
    expect(formatDimensionKey('rpc', { routeGroup: forged, ioClass: 'download' })).toBe(
      'rpc|routeGroup=other|ioClass=download|stream=0',
    );
  });

  it('下载与批量 Git 维度从总览排除，普通交互与 LSP 保留', () => {
    expect(isOverviewExcluded('rpc', { ioClass: 'download' })).toBe(true);
    expect(isOverviewExcluded('rpc', { ioClass: 'git' })).toBe(true);
    expect(isOverviewExcluded('rpc', { ioClass: 'normal' })).toBe(false);
    expect(isOverviewExcluded('lsp', { ioClass: 'download' })).toBe(false);
  });
});
