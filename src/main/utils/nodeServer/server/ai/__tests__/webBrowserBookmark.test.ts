// info Web Browser 书签同步端点处理器单元测试
// info 测试书签 CRUD 操作和文件夹层级结构

import {
  webBrowserBookmarkSaveHandler,
  webBrowserBookmarkListHandler,
  webBrowserBookmarkDeleteHandler,
  clearWebBrowserBookmarks,
} from '../webBrowserBookmark';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('webBrowserBookmark', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearWebBrowserBookmarks();
  });

  describe('webBrowserBookmarkSaveHandler', () => {
    // info 创建新书签
    it('应该创建新书签', async () => {
      const result = await webBrowserBookmarkSaveHandler(
        makeRequest({
          title: 'Google',
          url: 'https://google.com',
        }),
      );

      expect(result.bookmark).toBeDefined();
      expect(result.bookmark.id).toBeDefined();
      expect(result.bookmark.title).toBe('Google');
      expect(result.bookmark.url).toBe('https://google.com');
      expect(result.bookmark.isFolder).toBe(false);
      expect(result.bookmark.parentId).toBe(null);
    });

    // info 创建文件夹
    it('应该创建书签文件夹', async () => {
      const result = await webBrowserBookmarkSaveHandler(
        makeRequest({
          title: '常用',
          url: '',
          isFolder: true,
        }),
      );

      expect(result.bookmark.isFolder).toBe(true);
      expect(result.bookmark.url).toBe('');
    });

    // info 创建子书签
    it('应该在文件夹下创建子书签', async () => {
      const folder = await webBrowserBookmarkSaveHandler(
        makeRequest({ title: '文件夹', isFolder: true }),
      );

      const child = await webBrowserBookmarkSaveHandler(
        makeRequest({
          title: '子书签',
          url: 'https://example.com',
          parentId: folder.bookmark.id,
        }),
      );

      expect(child.bookmark.parentId).toBe(folder.bookmark.id);
    });

    // info 更新已有书签
    it('应该更新已有书签', async () => {
      const created = await webBrowserBookmarkSaveHandler(
        makeRequest({ title: 'Old', url: 'https://old.com' }),
      );

      const updated = await webBrowserBookmarkSaveHandler(
        makeRequest({
          id: created.bookmark.id,
          title: 'New',
          url: 'https://new.com',
        }),
      );

      expect(updated.bookmark.title).toBe('New');
      expect(updated.bookmark.url).toBe('https://new.com');
    });

    // info 标题为空时校验失败
    it('应该在标题为空时校验失败', async () => {
      await expect(
        webBrowserBookmarkSaveHandler(makeRequest({ title: '' })),
      ).rejects.toThrow();
    });
  });

  describe('webBrowserBookmarkListHandler', () => {
    // info 列出根目录书签
    it('应该列出根目录书签', async () => {
      await webBrowserBookmarkSaveHandler(
        makeRequest({ title: 'A', url: 'https://a.com' }),
      );
      await webBrowserBookmarkSaveHandler(
        makeRequest({ title: 'B', url: 'https://b.com' }),
      );

      const result = await webBrowserBookmarkListHandler(
        makeRequest({ parentId: null }),
      );

      expect(result.bookmarks).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    // info 按位置排序
    it('应该按位置排序', async () => {
      await webBrowserBookmarkSaveHandler(
        makeRequest({ title: 'B', url: 'https://b.com', position: 1 }),
      );
      await webBrowserBookmarkSaveHandler(
        makeRequest({ title: 'A', url: 'https://a.com', position: 0 }),
      );

      const result = await webBrowserBookmarkListHandler(
        makeRequest({ parentId: null }),
      );

      expect(result.bookmarks[0].title).toBe('A');
      expect(result.bookmarks[1].title).toBe('B');
    });

    // info 按父文件夹过滤
    it('应该按父文件夹过滤', async () => {
      const folder = await webBrowserBookmarkSaveHandler(
        makeRequest({ title: 'Folder', isFolder: true }),
      );
      await webBrowserBookmarkSaveHandler(
        makeRequest({ title: 'Root', url: 'https://root.com' }),
      );
      await webBrowserBookmarkSaveHandler(
        makeRequest({
          title: 'Child',
          url: 'https://child.com',
          parentId: folder.bookmark.id,
        }),
      );

      const folderResult = await webBrowserBookmarkListHandler(
        makeRequest({ parentId: folder.bookmark.id }),
      );

      expect(folderResult.bookmarks).toHaveLength(1);
      expect(folderResult.bookmarks[0].title).toBe('Child');
    });
  });

  describe('webBrowserBookmarkDeleteHandler', () => {
    // info 删除书签
    it('应该删除书签', async () => {
      const created = await webBrowserBookmarkSaveHandler(
        makeRequest({ title: 'Test', url: 'https://test.com' }),
      );

      const result = await webBrowserBookmarkDeleteHandler(
        makeRequest({ id: created.bookmark.id }),
      );

      expect(result.deleted).toBe(true);
    });

    // info 删除不存在的书签报错
    it('应该在删除不存在的书签时抛错', async () => {
      await expect(
        webBrowserBookmarkDeleteHandler(makeRequest({ id: 'nonexistent' })),
      ).rejects.toThrow();
    });
  });
});