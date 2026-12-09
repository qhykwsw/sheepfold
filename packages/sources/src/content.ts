// turndown-plugin-gfm 没有类型声明；用引用而非 import，使其他包编译到这里时也能带上这份声明
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./turndown-plugin-gfm.d.ts" />
import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { httpGetText, type FetchContext } from './http';

export interface ArticleBody {
  markdown: string;
  textLength: number;
}

const MIN_EXTRACTED_CHARS = 200;

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '*',
});
turndown.use(gfm);

const NOISE = 'script, style, noscript, iframe, form, button';

export function htmlToMarkdown(html: string, baseUrl: string): ArticleBody {
  const dom = new JSDOM(`<body>${html}</body>`, { url: baseUrl });
  const body = dom.window.document.body;
  for (const element of body.querySelectorAll(NOISE)) element.remove();
  absolutize(body, baseUrl);
  return toBody(body);
}

export async function extractArticle(url: string, ctx: FetchContext): Promise<ArticleBody | null> {
  const html = await httpGetText(url, ctx);
  const dom = new JSDOM(html, { url });
  // 公众号文章的正文容器默认隐藏，等页面脚本显示；Readability 会跳过隐藏的元素
  dom.window.document.querySelector('#js_content')?.removeAttribute('style');
  const article = new Readability(dom.window.document).parse();
  if (!article?.content) return null;
  const result = htmlToMarkdown(article.content, url);
  return result.textLength >= MIN_EXTRACTED_CHARS ? result : null;
}

const MIN_PAGE_CHARS = 200;

// 不用 Readability：活动页、报名页不是文章，它会把赛程表这类内容当边角料去掉
export async function extractPage(
  url: string,
  ctx: FetchContext,
): Promise<(ArticleBody & { title: string }) | null> {
  const html = await httpGetText(url, ctx);
  const { document } = new JSDOM(html, { url }).window;
  for (const element of document.body.querySelectorAll(`${NOISE}, svg`)) element.remove();
  absolutize(document.body, url);
  const result = toBody(document.body);
  return result.textLength >= MIN_PAGE_CHARS ? { title: document.title.trim(), ...result } : null;
}

function absolutize(root: HTMLElement, baseUrl: string): void {
  for (const [selector, attribute] of [
    ['a[href]', 'href'],
    ['img[src]', 'src'],
  ] as const) {
    for (const element of root.querySelectorAll(selector)) {
      const value = element.getAttribute(attribute);
      if (!value) continue;
      try {
        element.setAttribute(attribute, new URL(value, baseUrl).toString());
      } catch {
        element.removeAttribute(attribute);
      }
    }
  }
  // 公众号等站点把真实图片地址放在 data-src
  for (const image of root.querySelectorAll('img[data-src]')) {
    if (!image.getAttribute('src')) image.setAttribute('src', image.getAttribute('data-src')!);
  }
}

function toBody(element: HTMLElement): ArticleBody {
  const markdown = turndown
    .turndown(element.innerHTML)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const textLength = (element.textContent ?? '').replace(/\s+/g, '').length;
  return { markdown, textLength };
}
