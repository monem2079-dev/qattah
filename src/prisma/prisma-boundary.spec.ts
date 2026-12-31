import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC_ROOT = join(process.cwd(), 'src');
const PRISMA_IMPORT =
  /from ['"](?:\.\.\/)*generated\/prisma(?:\/[^'"]*)?['"]|from ['"]@prisma\/client(?:\/[^'"]*)?['"]/;

function listTsFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...listTsFiles(fullPath));
      continue;
    }
    if (entry.endsWith('.ts')) {
      files.push(fullPath);
    }
  }

  return files;
}

describe('Prisma import boundary', () => {
  it('lets only src/prisma and src/repositories import Prisma Client', () => {
    const offenders = listTsFiles(SRC_ROOT)
      .filter((file) => !file.endsWith('.spec.ts'))
      .filter((file) => PRISMA_IMPORT.test(readFileSync(file, 'utf8')))
      .map((file) => relative(process.cwd(), file))
      .filter(
        (file) =>
          !file.startsWith('src/prisma/') && !file.startsWith('src/repositories/'),
      );

    expect(offenders).toEqual([]);
  });

  it('keeps Prisma Client imports out of controllers and services', () => {
    const controllerOrServiceImports = listTsFiles(SRC_ROOT)
      .filter(
        (file) =>
          file.endsWith('.controller.ts') ||
          (file.endsWith('.service.ts') && !file.includes('/prisma/')),
      )
      .filter((file) => PRISMA_IMPORT.test(readFileSync(file, 'utf8')))
      .map((file) => relative(process.cwd(), file));

    expect(controllerOrServiceImports).toEqual([]);
  });
});
