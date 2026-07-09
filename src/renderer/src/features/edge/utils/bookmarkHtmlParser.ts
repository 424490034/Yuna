import type { ImportedBookmarkNode } from '../types';

const createImportedBookmarkId = (): string => {
  return `imported-bookmark-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
};

const parseChromeTimestamp = (value: string | null): number | undefined => {
  if (!value) {
    return undefined;
  }

  const timestamp = Number(value);

  if (!Number.isFinite(timestamp)) {
    return undefined;
  }

  return timestamp * 1000;
};

const findFolderChildrenDl = (element: Element): HTMLDListElement | null => {
  const directChildDl = element.querySelector(':scope > dl');

  if (directChildDl) {
    return directChildDl as HTMLDListElement;
  }

  const nextElement = element.nextElementSibling;

  return nextElement?.tagName.toLowerCase() === 'dl' ? (nextElement as HTMLDListElement) : null;
};

const CHROME_ROOT_FOLDER_TITLES = new Set(['书签栏', 'Bookmarks bar', '其他书签', 'Other bookmarks', '移动设备书签', 'Mobile bookmarks']);

const parseDlChildren = (dlElement: Element): ImportedBookmarkNode[] => {
  const nodes: ImportedBookmarkNode[] = [];

  Array.from(dlElement.children).forEach((child) => {
    const tagName = child.tagName.toLowerCase();

    if (tagName === 'dt') {
      const folderElement = child.querySelector(':scope > h3');
      const linkElement = child.querySelector(':scope > a');

      if (folderElement) {
        const childrenDl = findFolderChildrenDl(child);
        nodes.push({
          id: createImportedBookmarkId(),
          type: 'folder',
          title: folderElement.textContent?.trim() || '未命名文件夹',
          addDate: parseChromeTimestamp(folderElement.getAttribute('add_date')),
          lastModified: parseChromeTimestamp(folderElement.getAttribute('last_modified')),
          children: childrenDl ? parseDlChildren(childrenDl) : [],
        });
        return;
      }

      if (linkElement) {
        const href = linkElement.getAttribute('href')?.trim();

        if (!href) {
          return;
        }

        nodes.push({
          id: createImportedBookmarkId(),
          type: 'bookmark',
          title: linkElement.textContent?.trim() || href,
          url: href,
          icon: linkElement.getAttribute('icon') || undefined,
          addDate: parseChromeTimestamp(linkElement.getAttribute('add_date')),
          lastModified: parseChromeTimestamp(linkElement.getAttribute('last_modified')),
        });
      }
    }
  });

  return nodes;
};

export const parseChromeBookmarkHtml = (htmlText: string): ImportedBookmarkNode[] => {
  if (!htmlText.trim()) {
    throw new Error('文件内容为空');
  }

  const document = new DOMParser().parseFromString(htmlText, 'text/html');
  const rootDl = document.querySelector('dl');

  if (!rootDl) {
    throw new Error('未识别到 Chrome 书签结构');
  }

  const nodes = parseDlChildren(rootDl);
  const importNodes = nodes.flatMap((node) => {
    if (node.type === 'folder' && CHROME_ROOT_FOLDER_TITLES.has(node.title)) {
      return node.children;
    }

    return [node];
  });

  if (importNodes.length === 0) {
    throw new Error('未发现可导入的书签');
  }

  return importNodes;
};
