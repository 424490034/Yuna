import React, { useCallback, useEffect } from 'react';
import { Diff2HtmlUI } from 'diff2html/lib/ui/js/diff2html-ui-slim.js';
import 'diff2html/bundles/css/diff2html.min.css';
import { ColorSchemeType, OutputFormatType } from 'diff2html/lib/types';
import styled from 'styled-components';
import { GitFileFolderType } from '../../../consts/gitFileFolderType';
import { copyText } from '../../../../../../../../../../../../../../../../utils/copy';
import { useMessage } from '../../../../../../../../../../../../../../../../hooks/useMessage';

type DiffCardProps = {
  outType: GitFileFolderType;
  html: string;
};

export const DiffCard = ({ outType, html }: DiffCardProps) => {
  const { success } = useMessage();

  const handleRegisterDomClick = useCallback(
    (isRegister: boolean) => {
      const titleElements = document.querySelectorAll('.d2h-file-name');

      titleElements.forEach((item) => {
        (item as HTMLElement).title = item?.textContent as string;
        (item as HTMLElement).onclick = isRegister
          ? (e: MouseEvent) => {
              const text =
                ((e.target as EventTarget & { outerText: string })
                  ?.outerText as string) || '';
              copyText(text);

              success('复制成功');
            }
          : null;
      });
    },
    [success]
  );

  const handleGetDiff = useCallback(
    async (html: string, outType: GitFileFolderType) => {
      const targetElement = document.getElementById('commit') as HTMLElement;
      const type = {
        [GitFileFolderType.Info]: 'line-by-line',
        [GitFileFolderType.Tile]: 'side-by-side',
      };

      const configuration = {
        drawFileList: true,
        // matching: 'lines' as LineMatchingType,
        highlight: true, // 启用高亮功能
        outputFormat: type[outType] as OutputFormatType,
        colorScheme: 'auto' as ColorSchemeType,
        fileContentToggle: true,
      };
      const diff2htmlUi = new Diff2HtmlUI(targetElement, html, configuration);
      diff2htmlUi.draw();
      diff2htmlUi.highlightCode();

      handleRegisterDomClick(true);
    },
    [handleRegisterDomClick]
  );

  useEffect(() => {
    handleGetDiff(html, outType);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, outType]);
  return <Wrapper id="commit"></Wrapper>;
};

const Wrapper = styled.div``;
