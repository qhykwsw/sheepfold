import Link from 'next/link';
import { PixelSheep } from '@sheepfold/ui/brand/pixel-sheep';
import { SearchPalette } from './search-palette';
import { SiteNav } from './site-nav';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 bg-background/92 backdrop-blur">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 md:flex-nowrap md:px-10 md:py-4">
        <Link href="/" className="flex shrink-0 items-center gap-3">
          <span className="grid size-10 place-items-center rounded-[12px] border-[2.5px] border-foreground bg-brand shadow-hard-sm md:size-11 md:rounded-[13px]">
            <PixelSheep className="w-7 md:w-8" />
          </span>
          <span className="text-xl font-black tracking-[0.02em] md:text-[23px]">电子羊圈</span>
        </Link>
        <SiteNav />
        <SearchPalette />
      </div>
    </header>
  );
}
