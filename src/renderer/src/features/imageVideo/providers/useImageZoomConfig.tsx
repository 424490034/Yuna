import React, { useContext, ReactNode, useState, useCallback } from 'react';

type ImageZoomConfigProviderProps = {
  children: ReactNode;
};

type ImageZoom = {
  zoomRatio: number;
  onUpdateZoomRatio: (data: number) => void;
};

const InitialImageZoomConfig: ImageZoom = {
  zoomRatio: 100,
  onUpdateZoomRatio: () => '',
};

const ImageZoomConfigContext = React.createContext(InitialImageZoomConfig);

export const ImageZoomConfigProvider = ({
  children,
}: ImageZoomConfigProviderProps) => {
  const [zoomRatio, setZoomRatio] = useState(100);

  const handleUpdateZoomRatio = useCallback((data: number) => {
    setZoomRatio(data);
  }, []);

  return (
    <ImageZoomConfigContext.Provider
      value={{
        zoomRatio,
        onUpdateZoomRatio: handleUpdateZoomRatio,
      }}
    >
      {children}
    </ImageZoomConfigContext.Provider>
  );
};

export const useImageZoomConfigContext = () =>
  useContext(ImageZoomConfigContext);
