import {
  LOCAL_REF_SCHEME,
  LOCAL_SCRATCH_REL_DIR,
  isLocalRef,
  parseLocalRef,
  buildLocalRef,
  resolveLocalScratchRoot,
  resolveLocalRefToPath,
  formatLocalRefNotice,
} from '../localScratchCore';

describe('localScratchCore', () => {
  describe('isLocalRef', () => {
    it('仅识别 local:// 前缀', () => {
      expect(isLocalRef('local://a/b.txt')).toBe(true);
      expect(isLocalRef('file:///D:/a.txt')).toBe(false);
      expect(isLocalRef('attachment://x.png')).toBe(false);
      expect(isLocalRef('/abs/path.txt')).toBe(false);
    });
  });

  describe('parseLocalRef', () => {
    it('剥离前缀并返回 POSIX 相对路径', () => {
      expect(parseLocalRef('local://tool-results/t1/out.txt')).toEqual({
        ok: true,
        relPath: 'tool-results/t1/out.txt',
      });
    });

    it('反斜杠归一 + 前导斜杠剥离', () => {
      expect(parseLocalRef('local://\\tool-results\\t1\\out.txt').relPath).toBe(
        'tool-results/t1/out.txt',
      );
      expect(parseLocalRef('local:///tool-results/out.txt').relPath).toBe('tool-results/out.txt');
    });

    it('百分号编码解码', () => {
      expect(parseLocalRef('local://dir/out%20file.txt').relPath).toBe('dir/out file.txt');
    });

    it('查询串与片段被丢弃', () => {
      expect(parseLocalRef('local://a/b.txt?x=1#frag').relPath).toBe('a/b.txt');
    });

    it('越权/绝对/空/非法编码一律拒绝（防读取逃逸）', () => {
      expect(parseLocalRef('local://../secrets.txt')).toEqual({
        ok: false,
        error: 'local:// path escapes the scratch root',
      });
      expect(parseLocalRef('local://a/../../b').ok).toBe(false);
      expect(parseLocalRef('local://a//b').ok).toBe(false);
      expect(parseLocalRef('local://').ok).toBe(false);
      expect(parseLocalRef('local://%ZZ').ok).toBe(false);
      expect(parseLocalRef('local://a/%00').ok).toBe(false);
      expect(parseLocalRef('not-a-ref').ok).toBe(false);
    });
  });

  describe('buildLocalRef', () => {
    it('相对路径 → 引用（正斜杠）', () => {
      expect(buildLocalRef('tool-results\\t1\\out.txt')).toBe(
        `${LOCAL_REF_SCHEME}tool-results/t1/out.txt`,
      );
      expect(buildLocalRef('/tool-results/out.txt')).toBe(`${LOCAL_REF_SCHEME}tool-results/out.txt`);
    });
  });

  describe('resolveLocalScratchRoot', () => {
    it('工作区根下 .yuna/local，去掉尾分隔符', () => {
      expect(resolveLocalScratchRoot('D:/ws')).toBe(`D:/ws/${LOCAL_SCRATCH_REL_DIR}`);
      expect(resolveLocalScratchRoot('D:\\ws\\')).toBe(`D:/ws/${LOCAL_SCRATCH_REL_DIR}`);
    });
  });

  describe('resolveLocalRefToPath', () => {
    it('引用 → scratch 根下绝对路径', () => {
      const resolved = resolveLocalRefToPath('local://tool-results/t1/out.txt', 'D:/ws');
      expect(resolved).toEqual({ ok: true, absPath: `D:/ws/${LOCAL_SCRATCH_REL_DIR}/tool-results/t1/out.txt` });
    });

    it('非法引用不返回路径', () => {
      const resolved = resolveLocalRefToPath('local://../../etc/passwd', 'D:/ws');
      expect(resolved.ok).toBe(false);
      expect(resolved.absPath).toBeUndefined();
    });

    it('解析结果始终落在 scratch 根内（往返一致性）', () => {
      const ref = buildLocalRef('a/b.txt');
      const resolved = resolveLocalRefToPath(ref, 'D:/ws');
      expect(resolved.absPath?.startsWith(resolveLocalScratchRoot('D:/ws'))).toBe(true);
    });
  });

  describe('formatLocalRefNotice', () => {
    it('包含引用与省略规模，指引回读而非重跑', () => {
      const notice = formatLocalRefNotice('local://a.txt', 12345);
      expect(notice).toContain('local://a.txt');
      expect(notice).toContain('12345');
      expect(notice).toContain('instead of re-running');
    });
  });
});
