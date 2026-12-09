import type { FetchContext } from '../http';
import type { RawEntry } from '../normalize';
import { cninfoAnnouncements } from './cninfo';
import { hkexAnnouncements } from './hkex';
import { secFilings } from './sec';

export interface CodeAdapterResult {
  entries: RawEntry[];
  baseUrl: string;
}

export type CodeAdapter = (
  params: unknown,
  ctx: FetchContext,
  headers?: Record<string, string>,
) => Promise<CodeAdapterResult>;

export const CODE_ADAPTERS: Record<string, CodeAdapter> = {
  'hkex-announcements': hkexAnnouncements,
  'cninfo-announcements': cninfoAnnouncements,
  'sec-filings': secFilings,
};
