import { Button } from 'antd';
import React, { useCallback, useMemo } from 'react';

type CanvasToolbarProps = {
  uiVisible: boolean;
  launchDate: string;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onImport: () => void;
  onClear: () => void;
  onFileChange: (files: FileList | null) => void;
};

export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  uiVisible,
  fileInputRef,
  onImport,
  onClear,
  onFileChange,
}) => {
  const toolbarClassName = useMemo(
    () => `canvas-toolbar${uiVisible ? '' : ' hidden'}`,
    [uiVisible],
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onFileChange(e.target.files);
    },
    [onFileChange],
  );

  return (
    <div className={toolbarClassName}>
      <div className="canvas-title">画板</div>
      <Button className="canvas-btn canvas-btn-primary" onClick={onImport}>
        导入图片
      </Button>
      <Button className="canvas-btn canvas-btn-danger" onClick={onClear}>
        清空画板
      </Button>
      <input
        ref={fileInputRef}
        className="canvas-hidden-input"
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileChange}
      />
    </div>
  );
};
