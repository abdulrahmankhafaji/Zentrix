import 'dotenv/config';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createApp } from './app.setup';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await createApp();
  const port = Number(process.env.API_PORT) || 4000;
  await app.listen(port, '0.0.0.0');
  logger.log(`ZENTRIX CRM API listening on http://0.0.0.0:${port}/api/v1`);
}

bootstrap().catch((err) => {
  // Fail fast and loudly: a misconfigured API must not start in a half-secure state.
  console.error('FATAL: API failed to start:', err?.message || err);
  process.exit(1);
});
