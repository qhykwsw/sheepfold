import { z } from 'zod';

const Subsidiary = z.object({
  name: z.string().min(1),
  names: z.array(z.string().min(1)).default([]),
  stake: z.string().min(1),
  source: z.string().url(),
});

const MajorStudio = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  names: z.array(z.string().min(1)).min(1),
  fiscalYear: z.string().min(1),
  revenue: z.string().min(1),
  revenueUsd: z.number().min(1),
  source: z.string().url(),
  subsidiaries: z.array(Subsidiary).default([]),
});
export type MajorStudio = z.infer<typeof MajorStudio>;

export const MajorStudiosConfig = z
  .object({ studios: z.array(MajorStudio).min(1) })
  .superRefine((config, ctx) => {
    const slugs = new Set<string>();
    for (const studio of config.studios) {
      if (slugs.has(studio.slug)) {
        ctx.addIssue({ code: 'custom', message: `大厂 slug 重复：${studio.slug}` });
      }
      slugs.add(studio.slug);
    }
  });
export type MajorStudiosConfig = z.infer<typeof MajorStudiosConfig>;

const LATIN_SUFFIXES = new Set([
  'inc',
  'incorporated',
  'co',
  'ltd',
  'limited',
  'llc',
  'llp',
  'corp',
  'corporation',
  'company',
  'gmbh',
  'ag',
  'ab',
  'as',
  'asa',
  'oy',
  'sa',
  'sas',
  'sarl',
  'srl',
  'spa',
  'bv',
  'nv',
  'plc',
  'pty',
  'kk',
  'pte',
]);
const CJK_SUFFIX = /(股份有限公司|有限责任公司|有限公司|株式会社|股份公司|集团)$/u;
const hasCjk = (text: string) =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);

export function studioNameForm(name: string): string {
  let text = name
    .replace(/[™®©]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\([^()]*\)/g, ' ')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (;;) {
    const words = text.split(' ');
    const last = words.at(-1) ?? '';
    if (words.length > 1 && LATIN_SUFFIXES.has(last)) {
      text = words.slice(0, -1).join(' ');
      continue;
    }
    const stripped = text.replace(CJK_SUFFIX, '').trim();
    if (stripped && stripped !== text) {
      text = stripped;
      continue;
    }
    return text;
  }
}

function prefixable(form: string): boolean {
  if (hasCjk(form)) return [...form.replace(/\s/g, '')].length >= 2;
  return form.includes(' ') || form.length >= 6;
}

export interface MajorStudioHit {
  slug: string;
  studio: string;
  role: 'developer' | 'publisher';
  company: string;
}

export interface MajorStudioMatcher {
  find(developers: readonly string[], publishers: readonly string[]): MajorStudioHit | null;
  studioName(slug: string): string | undefined;
}

export function createMajorStudioMatcher(config: MajorStudiosConfig): MajorStudioMatcher {
  const entries: { form: string; compact: string; prefix: boolean; slug: string }[] = [];
  const names = new Map<string, string>();
  for (const studio of config.studios) {
    names.set(studio.slug, studio.name);
    const all = [
      studio.name,
      ...studio.names,
      ...studio.subsidiaries.flatMap((s) => [s.name, ...s.names]),
    ];
    for (const name of all) {
      const form = studioNameForm(name);
      if (!form) continue;
      entries.push({
        form,
        compact: form.replace(/\s/g, ''),
        prefix: prefixable(form),
        slug: studio.slug,
      });
    }
  }
  // 长的写法先比，免得短的前缀抢先
  entries.sort((a, b) => b.form.length - a.form.length);

  const lookup = (company: string) => {
    const form = studioNameForm(company);
    if (!form) return undefined;
    const compact = form.replace(/\s/g, '');
    return entries.find(
      (entry) =>
        entry.compact === compact ||
        (entry.prefix &&
          (hasCjk(entry.form)
            ? compact.startsWith(entry.compact)
            : form.startsWith(`${entry.form} `))),
    );
  };

  return {
    find(developers, publishers) {
      for (const [role, companies] of [
        ['developer', developers],
        ['publisher', publishers],
      ] as const) {
        for (const company of companies) {
          const hit = lookup(company);
          if (hit) return { slug: hit.slug, studio: names.get(hit.slug)!, role, company };
        }
      }
      return null;
    },
    studioName: (slug) => names.get(slug),
  };
}

export function majorStudioReason(hit: MajorStudioHit): string {
  const space = /^[\p{Script=Latin}\p{N}]/u.test(hit.studio) ? ' ' : '';
  return `${hit.role === 'developer' ? '开发商' : '发行商'}属于${space}${hit.studio}`;
}
