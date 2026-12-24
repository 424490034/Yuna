/**
 * Office 文本抽取测试：用手工构造的 stored zip 验证 docx / xlsx 与 zip 解析。
 * @jest-environment node
 */
import { hasZipMagic, listZipEntries, readZipEntry } from '../zipLite';
import { officeKindOf, readOffice } from '../officeText';

// 构造一个全部原样存储的 zip
function buildZip(files: { name: string; text: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = enc.encode(file.name);
    const data = enc.encode(file.text);
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(data, 30 + name.length);
    locals.push(local);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const chunk of [...locals, ...centrals, eocd]) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

describe('officeText', () => {
  it('zipLite 能列出并解出原样存储的条目', () => {
    const zip = buildZip([{ name: 'a.txt', text: 'hello' }]);
    expect(hasZipMagic(zip)).toBe(true);
    const entries = listZipEntries(zip);
    expect(entries.get('a.txt')?.size).toBe(5);
    const bytes = readZipEntry(zip, entries, 'a.txt');
    expect(new TextDecoder().decode(bytes ?? new Uint8Array())).toBe('hello');
  });

  it('识别并读取 docx 段落与 xlsx 共享字符串', () => {
    const docx = buildZip([
      {
        name: 'word/document.xml',
        text:
          '<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:r><w:t>Hello doc</w:t></w:r></w:p><w:p><w:r><w:t>Second para</w:t></w:r></w:p></w:body></w:document>',
      },
    ]);
    expect(officeKindOf(docx)).toBe('docx');
    const read = readOffice(docx);
    expect(read.kind).toBe('docx');
    expect(read.text).toBe('Hello doc\nSecond para');
    const xlsx = buildZip([
      {
        name: 'xl/workbook.xml',
        text:
          '<workbook xmlns:r="r"><sheets><sheet name="Sheet1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        text:
          '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: 'xl/sharedStrings.xml',
        text: '<sst><si><t>greeting</t></si></sst>',
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        text:
          '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>',
      },
    ]);
    expect(officeKindOf(xlsx)).toBe('xlsx');
    const sheet = readOffice(xlsx);
    expect(sheet.count).toBe(1);
    expect(sheet.text).toContain('[sheet Sheet1]');
    expect(sheet.text).toContain('greeting | 42');
  });

  it('非 Office 的 zip 与损坏档案报错', () => {
    const other = buildZip([{ name: 'readme.txt', text: 'x' }]);
    expect(officeKindOf(other)).toBeNull();
    expect(() => readOffice(other)).toThrow(/not a Word/);
    expect(() => readOffice(new Uint8Array([1, 2, 3]))).toThrow(/not a Word/);
  });
});
