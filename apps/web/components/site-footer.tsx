import { GRAVITY_RANK_URLS } from '@sheepfold/domain';
import Link from 'next/link';
import { PixelSheep } from '@sheepfold/ui/brand/pixel-sheep';

const NAV = [
  { href: '/', label: '简报' },
  { href: '/feed', label: '快讯' },
  { href: '/hot', label: '热点' },
  { href: '/trends', label: '趋势' },
  { href: '/columns', label: '专栏' },
  { href: '/about', label: '关于' },
] as const;

const link = 'underline underline-offset-4 decoration-background/30 hover:text-brand';

export function SiteFooter() {
  return (
    <footer className="mt-20">
      <div aria-hidden="true">
        <div className="dither-25-lg h-3" />
        <div className="dither-50-lg h-3" />
        <div className="dither-75-lg h-3" />
      </div>
      <div className="bg-foreground text-background">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 pt-11 pb-12 md:px-10">
          <div className="flex flex-wrap items-center gap-x-14 gap-y-6">
            <Link href="/" className="flex items-center gap-3">
              <PixelSheep className="w-12 text-brand" wool="var(--foreground)" />
              <span>
                <span className="block text-xl font-black">电子羊圈</span>
                <span className="mt-1 block text-sm text-background/60">
                  汇聚各领域一手信息和讨论度的个人资讯雷达
                </span>
              </span>
            </Link>
            <nav className="flex flex-wrap gap-2 text-sm font-bold">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-full border-2 border-background/25 px-3.5 py-1 transition-colors hover:border-brand hover:bg-brand hover:text-foreground"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <p className="max-w-4xl text-xs leading-relaxed text-background/55">
            模型排行数据来自{' '}
            <a className={link} href="https://lmarena.ai/" target="_blank" rel="noreferrer">
              LMArena
            </a>{' '}
            与{' '}
            <a
              className={link}
              href="https://artificialanalysis.ai/"
              target="_blank"
              rel="noreferrer"
            >
              Artificial Analysis
            </a>
            ；游戏数据来自 Steam 的公开接口，本站与 Valve 无关；部分游戏的封面图来自{' '}
            <a className={link} href="https://rawg.io/" target="_blank" rel="noreferrer">
              RAWG
            </a>
            ；微信、抖音小游戏榜单经{' '}
            <a className={link} href={GRAVITY_RANK_URLS.wechat} target="_blank" rel="noreferrer">
              引力引擎
            </a>{' '}
            整理；配件价格来自购物党。
          </p>
        </div>
      </div>
    </footer>
  );
}
