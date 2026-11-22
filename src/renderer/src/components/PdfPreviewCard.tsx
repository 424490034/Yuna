import React, { useEffect, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import styled from 'styled-components';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

type PdfPreviewCardProps = {
  url: string;
  width?: number;
  onRendered?: () => void;
};

type PdfStateType = {
  pageNum: number;
  pdfCtx: null | pdfjs.PDFDocumentProxy;
};

export const PdfPreviewCard = ({
  url,
  width = 850,
  onRendered,
}: PdfPreviewCardProps) => {
  const [state, setState] = useState<PdfStateType>({
    pageNum: 1,
    pdfCtx: null,
  });

  const resolvePdf = (urlAddress: string) => {
    const loadingTask = pdfjs.getDocument(urlAddress);

    loadingTask.promise
      .then((pdf) => {
        setState({
          pdfCtx: pdf,
          pageNum: pdf.numPages,
        });
        setTimeout(() => {
          renderPdf();
        }, 1000);
        return null;
      })
      .catch(undefined);
  };

  const renderPdf = (num = 1) => {
    const { pdfCtx } = state;
    if (pdfCtx) {
      pdfCtx
        .getPage(num)
        .then((page) => {
          const canvas = document.getElementById(
            `pdf-canvas-${num}-fill`
          ) as HTMLCanvasElement;

          const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
          const viewport = page.getViewport({ scale: 1.5 });
          canvas.height = viewport.height;
          canvas.width = viewport.width;
          const clientWidth = width;
          canvas.style.width = `${clientWidth}px`;
          canvas.style.height = `${
            clientWidth * (viewport.height / viewport.width)
          }px`;

          page.render({
            canvasContext: ctx,
            viewport,
          });

          if (num < state.pageNum) {
            renderPdf(num + 1);
          } else {
            onRendered?.();
          }

          return null;
        })
        .catch(undefined);
    }
  };

  useEffect(() => {
    if (url) {
      resolvePdf(url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state && state.pdfCtx) {
      renderPdf();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <Wrapper>
      {Array(state.pageNum)
        .fill('fill')
        .map((item, index) => {
          const id = `pdf-canvas-${index + 1}-${item}`;
          return <StyledCanver key={id} id={id} className="pdf-page" />;
        })}
    </Wrapper>
  );
};

const StyledCanver = styled.canvas`
  border-bottom: 1px solid #e3e3e6;
`;

const Wrapper = styled.div`
  max-height: 800px;
  overflow: auto;
`;
