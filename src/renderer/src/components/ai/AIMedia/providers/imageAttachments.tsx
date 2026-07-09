import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import type { GetProp } from 'antd';
import { Attachments } from '@ant-design/x';

type AttachmentItems = GetProp<typeof Attachments, 'items'>;

type SetAttachmentItems = (
  value: AttachmentItems | ((prev: AttachmentItems) => AttachmentItems),
) => void;

type FilePathMap = Record<string, string>;

type AIMediaImageAttachmentsContextValue = {
  attachmentsOpen: boolean;
  setAttachmentsOpen: (open: boolean) => void;
  attachedFiles: AttachmentItems;
  setAttachedFiles: SetAttachmentItems;
  filePathMap: FilePathMap;
  setFilePathMap: (next: FilePathMap) => void;
  imagePaths: string[];
  clearImageAttachments: () => void;
  removeImageAttachment: (uid: string) => void;
};

const AIMediaImageAttachmentsContext =
  createContext<AIMediaImageAttachmentsContextValue | null>(null);

export const AIMediaImageAttachmentsProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const [attachmentsOpen, setAttachmentsOpen] = useState<boolean>(false);
  const [attachedFiles, setAttachedFiles] = useState<AttachmentItems>([]);
  const [filePathMap, setFilePathMap] = useState<FilePathMap>({});

  const imagePaths = useMemo(
    () =>
      attachedFiles
        .map((file) => filePathMap[String(file.uid)])
        .filter((path): path is string => Boolean(path)),
    [attachedFiles, filePathMap],
  );

  const clearImageAttachments = useCallback(() => {
    setAttachmentsOpen(false);
    setAttachedFiles([]);
    setFilePathMap({});
  }, []);

  const removeImageAttachment = useCallback((uid: string) => {
    setAttachedFiles((prev) => prev.filter((f) => String(f.uid) !== uid));
    setFilePathMap((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  }, []);

  const value = useMemo<AIMediaImageAttachmentsContextValue>(
    () => ({
      attachmentsOpen,
      setAttachmentsOpen,
      attachedFiles,
      setAttachedFiles,
      filePathMap,
      setFilePathMap,
      imagePaths,
      clearImageAttachments,
      removeImageAttachment,
    }),
    [
      attachmentsOpen,
      attachedFiles,
      clearImageAttachments,
      filePathMap,
      imagePaths,
      removeImageAttachment,
    ],
  );

  return (
    <AIMediaImageAttachmentsContext.Provider value={value}>
      {children}
    </AIMediaImageAttachmentsContext.Provider>
  );
};

export const useAIMediaImageAttachmentsContext = () => {
  const ctx = useContext(AIMediaImageAttachmentsContext);
  if (!ctx) {
    throw new Error('useAIMediaImageAttachmentsContext 必须在 Provider 内使用');
  }
  return ctx;
};

