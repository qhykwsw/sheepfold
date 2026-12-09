import { hotBuzzCeilings } from '@sheepfold/db';
import { cache } from 'react';
import { getDb } from './server';

export const buzzCeilings = cache(() => hotBuzzCeilings(getDb(), new Date()));
