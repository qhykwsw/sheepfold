import { describe, expect, it } from 'vitest';
import { looksLikeSecEarnings, releaseText } from '../src/columns/earnings-filings/sec';

describe('SEC 的财报新闻稿', () => {
  it('表格一行一行地转成文字，数字和行名在同一行', () => {
    const html = `<html><head><title>EX-99.1</title><style>p{}</style></head><body>
      <p><b>NetEase Reports Third Quarter 2026 Unaudited Financial Results</b></p>
      <div>Net revenues were RMB28.4 billion.</div>
      <table><tr><th>&nbsp;</th><th>2025</th><th>2026</th></tr>
      <tr><td>Net revenues</td><td>RMB</td><td>26,209.9</td><td>28,358.6</td></tr></table>
    </body></html>`;
    expect(releaseText(html, 1_000)).toBe(
      [
        'NetEase Reports Third Quarter 2026 Unaudited Financial Results',
        'Net revenues were RMB28.4 billion.',
        '2025 | 2026',
        'Net revenues | RMB | 26,209.9 | 28,358.6',
      ].join('\n'),
    );
    expect(releaseText(html, 20)).toHaveLength(20);
  });

  it('8-K 看事项，6-K 看开头有没有提到某期间的业绩', () => {
    expect(looksLikeSecEarnings('8-K', ['2.02', '9.01'], '')).toBe(true);
    expect(looksLikeSecEarnings('8-K', ['5.02'], 'Third Quarter Financial Results')).toBe(false);
    expect(
      looksLikeSecEarnings(
        '6-K',
        [],
        'Bilibili Inc. Announces Third Quarter 2026 Financial Results',
      ),
    ).toBe(true);
    expect(
      looksLikeSecEarnings(
        '6-K',
        [],
        'Consolidated Financial Results for the Second Quarter Ended September 30, 2026',
      ),
    ).toBe(true);
    expect(looksLikeSecEarnings('6-K', [], 'NetEase Announces Share Repurchase Program')).toBe(
      false,
    );
  });
});
