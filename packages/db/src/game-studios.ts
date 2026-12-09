import { MajorStudiosConfig } from '@sheepfold/domain';
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';

const MAJOR_STUDIOS_FILE = new URL('../../../config/major-studios.yaml', import.meta.url);

export async function loadMajorStudios(file: URL | string = MAJOR_STUDIOS_FILE) {
  return MajorStudiosConfig.parse(parse(await readFile(file, 'utf8')));
}
