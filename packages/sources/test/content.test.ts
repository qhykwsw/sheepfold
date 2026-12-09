import { describe, expect, it } from 'vitest';
import { extractArticle, htmlToMarkdown, type FetchContext } from '../src';

describe('htmlToMarkdown', () => {
  it('转成 Markdown，补全相对链接，丢弃脚本', () => {
    const { markdown, textLength } = htmlToMarkdown(
      '<h2>标题</h2><p>正文<a href="/a">链接</a></p><script>alert(1)</script><img data-src="https://mmbiz.qpic.cn/x.png">',
      'https://example.com/post/1',
    );
    expect(markdown).toContain('## 标题');
    expect(markdown).toContain('[链接](https://example.com/a)');
    expect(markdown).toContain('![](https://mmbiz.qpic.cn/x.png)');
    expect(markdown).not.toContain('alert');
    expect(textLength).toBe('标题正文链接'.length);
  });
});

describe('extractArticle', () => {
  const page = (paragraphs: number) =>
    `<html><head><title>T</title></head><body><nav>菜单 菜单 菜单</nav><article><h1>T</h1>${'<p>这是一段足够长的正文内容，用来模拟真实文章里的段落，Readability 会据此识别主体。</p>'.repeat(paragraphs)}</article><footer>版权所有</footer></body></html>`;
  const ctx = (html: string): FetchContext => ({
    rsshubBaseUrl: 'http://rsshub.test',
    fetch: async () =>
      new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
  });

  it('提取文章主体，去掉导航和页脚', async () => {
    const result = await extractArticle('https://example.com/post/1', ctx(page(12)));
    expect(result?.markdown).toContain('这是一段足够长的正文内容');
    expect(result?.markdown).not.toContain('菜单');
  });

  it('公众号文章的正文容器默认隐藏，照样提取', async () => {
    const html = page(12).replace(
      /<article>(.*)<\/article>/,
      '<div id="js_content" style="visibility: hidden; opacity: 0;">$1</div>',
    );
    const result = await extractArticle('https://mp.weixin.qq.com/s/x', ctx(html));
    expect(result?.markdown).toContain('这是一段足够长的正文内容');
  });

  it('正文太短时返回 null', async () => {
    await expect(extractArticle('https://example.com/post/1', ctx(page(1)))).resolves.toBeNull();
  });
});
