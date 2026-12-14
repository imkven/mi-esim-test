const { execSync } = require('node:child_process');
const { rmSync } = require('node:fs');
const { join } = require('node:path');

// Create a clean test database before the run.
module.exports = async () => {
  const dbPath = join(process.cwd(), 'prisma', 'test.db');
  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}-journal`, { force: true });

  execSync('npx prisma db push --skip-generate --force-reset', {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    stdio: 'inherit',
  });
};
