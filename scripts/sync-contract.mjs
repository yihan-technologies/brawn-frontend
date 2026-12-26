#!/usr/bin/env node
// Copy the shared Brawn contract fixtures from the backend package repository.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const sourceDir = resolve(root, '..', 'comunitis-package-brawn', 'testdata');
const targetDir = resolve(root, 'packages', 'core', 'fixtures');

if (!existsSync(sourceDir)) {
  console.error(`Backend package testdata not found at ${sourceDir}.`);
  console.error('Run this from a checkout that has comunitis-package-brawn next to brawn-frontend.');
  process.exit(1);
}

mkdirSync(targetDir, { recursive: true });
for (const name of ['contract.json', 'body_cases.json']) {
  copyFileSync(resolve(sourceDir, name), resolve(targetDir, name));
  console.log(`synced ${name}`);
}
