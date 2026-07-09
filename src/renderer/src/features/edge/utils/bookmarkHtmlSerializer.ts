import type { BookmarkFolderNode, BookmarkLinkNode, BookmarkNode, BookmarkStore } from '../types';

const escapeHtml = (value: string): string => {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
};

const toChromeTimestamp = (timestamp: number): number => {
  return Math.floor(timestamp / 1000);
};

const isFolderNode = (node: BookmarkNode | undefined): node is BookmarkFolderNode => {
  return node?.type === 'folder';
};

const isBookmarkNode = (node: BookmarkNode | undefined): node is BookmarkLinkNode => {
  return node?.type === 'bookmark';
};

const serializeNode = (store: BookmarkStore, nodeId: string, level: number): string[] => {
  const node = store.nodes[nodeId];
  const indent = '    '.repeat(level);

  if (isBookmarkNode(node)) {
    const iconAttr = node.icon ? ` ICON="${escapeHtml(node.icon)}"` : '';

    return [
      `${indent}<DT><A HREF="${escapeHtml(node.url)}" ADD_DATE="${toChromeTimestamp(
        node.createdAt,
      )}"${iconAttr}>${escapeHtml(node.title)}</A>`,
    ];
  }

  if (!isFolderNode(node)) {
    return [];
  }

  const toolbarAttr = node.id === store.bookmarkBarId ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
  const lines = [
    `${indent}<DT><H3 ADD_DATE="${toChromeTimestamp(node.createdAt)}" LAST_MODIFIED="${toChromeTimestamp(
      node.updatedAt,
    )}"${toolbarAttr}>${escapeHtml(node.title)}</H3>`,
    `${indent}<DL><p>`,
  ];

  node.childrenIds.forEach((childId) => {
    lines.push(...serializeNode(store, childId, level + 1));
  });

  lines.push(`${indent}</DL><p>`);

  return lines;
};

export const serializeBookmarkStoreToChromeHtml = (store: BookmarkStore): string => {
  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file.',
    '     It will be read and overwritten.',
    '     DO NOT EDIT! -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];

  lines.push(...serializeNode(store, store.bookmarkBarId, 1));
  lines.push(...serializeNode(store, store.otherBookmarksId, 1));
  lines.push('</DL><p>');

  return lines.join('\n');
};
