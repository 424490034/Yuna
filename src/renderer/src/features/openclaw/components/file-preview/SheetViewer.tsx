/**
 * 表格查看器
 * 将 CSV/TSV 文本内容解析为 HTML 表格展示
 */
import { useMemo } from 'react';
import { FileOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/* 表格容器 */
const SheetContainer = styled.div`
  width: 100%;
  max-height: 480px;
  overflow: auto;
  border-radius: 8px;
  border: 1px solid ${Color.BorderPrimary};
`;

/* 表格元素 */
const SheetTable = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-size: ${FontSize.Small};
  line-height: 1.6;
`;

/* 表头单元格 */
const SheetTh = styled.th`
  padding: 8px 12px;
  background: ${Color.BackgroundSecondary};
  color: ${Color.TextColor};
  font-weight: ${FontWeight.Bold};
  text-align: left;
  border-bottom: 2px solid ${Color.BorderPrimary};
  white-space: nowrap;
  position: sticky;
  top: 0;
  z-index: 1;
`;

/* 数据单元格 */
const SheetTd = styled.td`
  padding: 6px 12px;
  color: ${Color.TextPrimary};
  border-bottom: 1px solid ${Color.BorderColorTwo};
  white-space: nowrap;
  max-width: 300px;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 不支持提示 */
const UnsupportedHint = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 200px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
  text-align: center;
`;

/* SheetViewer 属性 */
interface SheetViewerProps {
  /* CSV/TSV 文本内容 */
  content: string;
  /* 文件扩展名 */
  ext?: string;
}

/* 判断扩展名是否支持表格预览 */
function isSupportedSheetExt(ext: string): boolean {
  const lower = ext.toLowerCase();
  return ['.csv', '.tsv', '.tab'].includes(lower);
}

/* 根据扩展名选择分隔符 */
function getDelimiter(ext: string): string {
  const lower = ext.toLowerCase();
  if (lower === '.tsv' || lower === '.tab') return '\t';
  return ',';
}

/* 解析 CSV/TSV 行 */
function parseSheetData(content: string, delimiter: string): string[][] {
  if (!content.trim()) return [];
  const rows = content.trim().split('\n');
  return rows.map((row) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < row.length; i++) {
      const char = row[i];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

/* 表格查看器组件 */
export function SheetViewer({ content, ext = '' }: SheetViewerProps) {
  /* 判断是否支持 */
  const supported = useMemo(() => isSupportedSheetExt(ext), [ext]);

  /* 解析表格数据 */
  const { headers, rows } = useMemo(() => {
    if (!supported || !content) return { headers: [] as string[], rows: [] as string[][] };
    const delimiter = getDelimiter(ext);
    const data = parseSheetData(content, delimiter);
    if (data.length === 0) return { headers: [] as string[], rows: [] as string[][] };
    const headerRow = data[0];
    const dataRows = data.slice(1);
    return { headers: headerRow, rows: dataRows };
  }, [content, ext, supported]);

  /* 不支持的格式 */
  if (!supported) {
    return (
      <UnsupportedHint>
        <FileOutlined style={{ fontSize: 24 }} />
        <span>不支持预览此文件格式</span>
      </UnsupportedHint>
    );
  }

  /* 无数据 */
  if (headers.length === 0) {
    return (
      <UnsupportedHint>
        <span>表格内容为空</span>
      </UnsupportedHint>
    );
  }

  return (
    <SheetContainer>
      <SheetTable>
        <thead>
          <tr>
            {headers.map((header, idx) => (
              <SheetTh key={idx}>{header}</SheetTh>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIdx) => (
            <tr key={rowIdx}>
              {row.map((cell, cellIdx) => (
                <SheetTd key={cellIdx} title={cell}>{cell}</SheetTd>
              ))}
            </tr>
          ))}
        </tbody>
      </SheetTable>
    </SheetContainer>
  );
}
