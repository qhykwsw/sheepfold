import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { SourceFetchError } from '../../errors';

// 港交所的 PDF 多数不内嵌汉字的编码表，不给 CMap 的话取出来只剩数字和英文
function pdfjsAsset(name: string): string {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  return join(root, name, '/');
}

const CJK = '\\u3000-\\u303f\\u4e00-\\u9fff\\uff00-\\uffef';
const CJK_CHAR = new RegExp(`[${CJK}]`, 'g');
const CJK_GAP = new RegExp(`(?<=[${CJK}]) (?=[${CJK}])`, 'g');

// 港股公告常把一行字拉开排满版心，字间都有空格；只有个别空格的是表格里相邻的两格，不动
function closeUp(line: string): string {
  const gaps = line.match(CJK_GAP)?.length ?? 0;
  const chars = line.match(CJK_CHAR)?.length ?? 0;
  return gaps > 0 && gaps * 2 >= chars ? line.replace(CJK_GAP, '') : line;
}

// bytes 会被 pdfjs 接管，调用之后不能再用
export async function pdfText(bytes: ArrayBuffer, maxChars: number): Promise<string> {
  // 用到时才加载：pdfjs 有几 MB，多数时候用不上
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: new Uint8Array(bytes),
    cMapUrl: pdfjsAsset('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: pdfjsAsset('standard_fonts'),
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    let text = '';
    for (let number = 1; number <= doc.numPages && text.length < maxChars; number += 1) {
      const page = await doc.getPage(number);
      const { items } = await page.getTextContent();
      let pageText = '';
      for (const item of items) {
        if ('str' in item) pageText += item.hasEOL ? `${item.str}\n` : item.str;
      }
      text += `${pageText.split('\n').map(closeUp).join('\n')}\n`;
      page.cleanup();
    }
    return text.trim().slice(0, maxChars);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new SourceFetchError('parse', `PDF 读不出来：${detail}`, { cause });
  } finally {
    await task.destroy();
  }
}
