import React from 'react';

type LocalImageProps = {
  name: string;
  filePath?: string;
  fileType?: 'png' | 'jpg' | 'svg' | 'gif';
  className?: string;
  width?: number;
  height?: number;
  handleClick?: () => void;
};

export const LocalImage = ({
  name,
  filePath = 'project',
  fileType = 'png',
  className,
  width,
  height,
  handleClick,
}: LocalImageProps) => {
  const imgSrc = `img/${filePath}/${name}.${fileType}`;
  return (
    <img
      className={className}
      src={imgSrc}
      width={width}
      height={height}
      onClick={handleClick}
    />
  );
};
