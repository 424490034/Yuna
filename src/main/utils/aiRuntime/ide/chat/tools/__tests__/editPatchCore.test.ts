/** 默认 edit 补丁识别与官方文件操作链测试。 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  applyEditPatchToFile,
  inspectEditPatchInput,
} from '../editPatchCore';

/** 单文件 unified diff 样例 */
const UNIFIED_PATCH = `diff --git a/sample.txt b/sample.txt
--- a/sample.txt
+++ b/sample.txt
@@ -1,3 +1,3 @@
 one
-two
+TWO
 three
`;

/** 单文件 Codex patch 样例 */
const CODEX_PATCH = `*** Begin Patch
*** Update File: sample.txt
@@
 one
-two
+TWO
 three
*** End Patch`;

describe('editPatchCore', () => {
  it('识别 unified diff、代码围栏与 Codex patch 的单文件目标', () => {
    const unified = inspectEditPatchInput(`\`\`\`diff\n${UNIFIED_PATCH}\n\`\`\``);
    expect(unified).toMatchObject({ kind: 'unified-diff', targetPath: 'sample.txt' });
    const codex = inspectEditPatchInput(CODEX_PATCH);
    expect(codex).toMatchObject({ kind: 'codex-patch', targetPath: 'sample.txt' });
  });

  it('拒绝多文件补丁，避免只写首文件造成半成品', () => {
    const result = inspectEditPatchInput(`diff --git a/a.txt b/a.txt
--- a/a.txt
+++ b/a.txt
@@ -1 +1 @@
-old
+new
diff --git a/b.txt b/b.txt
--- a/b.txt
+++ b/b.txt
@@ -1 +1 @@
-old
+new
`);
    expect(result?.error).toContain('一次仅支持一个文件');
  });

  it('通过官方文件操作链应用 unified diff、保留 CRLF 并返回真实差异', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-edit-patch-'));
    const file = path.join(workspace, 'sample.txt');
    try {
      await fs.writeFile(file, 'one\r\ntwo\r\nthree\r\n');
      const result = await applyEditPatchToFile({
        targetPath: file,
        displayPath: 'sample.txt',
        patchText: UNIFIED_PATCH,
        workspaceRoot: workspace,
      });
      expect(result.isError).toBeUndefined();
      expect(await fs.readFile(file, 'utf8')).toBe('one\r\nTWO\r\nthree\r\n');
      expect(result.content[0]?.text).toContain('Updated sample.txt (1 hunk, 3 -> 3 lines)');
      expect(result.details?.diff).toContain('+TWO');
    } finally {
      await fs.rm(workspace, { recursive: true, force: true });
    }
  });

  it('Codex patch 上下文不匹配时失败且不产生半成品', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-edit-patch-fail-'));
    const file = path.join(workspace, 'sample.txt');
    try {
      await fs.writeFile(file, 'unrelated\n');
      const result = await applyEditPatchToFile({
        targetPath: file,
        displayPath: 'sample.txt',
        patchText: CODEX_PATCH,
        workspaceRoot: workspace,
      });
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain('匹配失败');
      expect(await fs.readFile(file, 'utf8')).toBe('unrelated\n');
    } finally {
      await fs.rm(workspace, { recursive: true, force: true });
    }
  });
});