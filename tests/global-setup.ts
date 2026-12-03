import { execFileSync } from 'node:child_process';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://aurora:aurora@localhost:5432/aurora_test?schema=public';

export default function setup(): void {
  const env = { ...process.env, DATABASE_URL: TEST_DATABASE_URL };
  const options = { stdio: 'inherit' as const, env, shell: true };

  execFileSync('npx', ['prisma', 'migrate', 'deploy'], options);
  execFileSync('npx', ['tsx', 'prisma/seed.ts'], options);
}
