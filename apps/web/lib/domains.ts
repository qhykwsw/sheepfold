import { getDomainNames, listDomains } from '@sheepfold/db';
import { cache } from 'react';
import { getDb } from './server';

export const domainNames = cache(() => getDomainNames(getDb()));

export const activeDomains = cache(() => listDomains(getDb()));
