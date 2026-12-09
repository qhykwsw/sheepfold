import { DomainConfig, expandConfig, GeneralSourcesConfig } from '@sheepfold/domain';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { createDb } from './client';
import { syncDomains } from './domains';
import { getWechatFeedIds, syncEntities, syncPlatformAccounts } from './entities';
import { requireEnv } from './env';
import { syncSeedSources } from './sources';

const PRIVATE_CONFIG_DIR = new URL('../../../private/config/', import.meta.url);
const CONFIG_DIR = existsSync(PRIVATE_CONFIG_DIR)
  ? PRIVATE_CONFIG_DIR
  : new URL('../../../config/', import.meta.url);
const DOMAINS_DIR = new URL('domains/', CONFIG_DIR);

async function readYaml(url: URL): Promise<unknown> {
  return parse(await readFile(url, 'utf8'));
}

const files = (await readdir(DOMAINS_DIR)).filter((name) => name.endsWith('.yaml')).sort();
const domainConfigs = await Promise.all(
  files.map(async (name) => ({
    slug: name.replace(/\.yaml$/, ''),
    config: DomainConfig.parse(await readYaml(new URL(name, DOMAINS_DIR))),
  })),
);
const orderOf = (d: (typeof domainConfigs)[number]) => d.config.order ?? Number.MAX_SAFE_INTEGER;
domainConfigs.sort((a, b) => orderOf(a) - orderOf(b));
const general = GeneralSourcesConfig.parse(await readYaml(new URL('sources.yaml', CONFIG_DIR)));

const handle = createDb(requireEnv('DATABASE_URL'), { max: 1 });
try {
  const { domains, sources, entities, platformAccounts } = expandConfig(
    domainConfigs,
    general,
    await getWechatFeedIds(handle.db),
  );
  await syncDomains(handle.db, domains);
  await syncEntities(handle.db, entities);
  await syncPlatformAccounts(handle.db, platformAccounts);
  const result = await syncSeedSources(handle.db, sources);
  console.log(
    `配置同步完成（${CONFIG_DIR === PRIVATE_CONFIG_DIR ? 'private/config' : 'config'}）：领域 ${domains.length} 个，关注对象 ${entities.length} 个，待接入账号 ${platformAccounts.length} 个；信源新建 ${result.created}，更新 ${result.updated}，新增配置版本 ${result.configVersionsAdded}`,
  );
} finally {
  await handle.close();
}
