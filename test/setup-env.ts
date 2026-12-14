// The test database is a separate SQLite file. This file runs before the test
// files import the NestJS modules.
process.env.DATABASE_URL = 'file:./test.db';
process.env.PROVIDER_MODE = 'fake';
process.env.PROVIDER_WEBHOOK_SECRET = 'test-secret';
