import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { logEnvWarnings, validateEnv } from './config/env.validation';

/**
 * Builds the fully configured Nest application without binding a port.
 *
 * `main.ts` calls this and listens; `serverless.ts` calls it and hands the
 * Express instance to the platform. One definition, so a serverless deployment
 * cannot drift from the server one.
 */
export async function createApp(): Promise<NestExpressApplication> {
  const logger = new Logger('Bootstrap');
  const { warnings } = validateEnv();
  logEnvWarnings(warnings);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log'],
    // Stripe signs the exact bytes it sent, so the raw body must survive parsing.
    rawBody: true,
  });

  app.setGlobalPrefix('api/v1');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cookieParser());
  // Body size limits belong to Nest's own parser so the raw body stays available
  // for webhook signature verification.
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: true });
  // Attachment uploads are raw bodies: the size limit is enforced by the parser
  // before any byte reaches the storage layer.
  app.useBodyParser('raw', {
    type: 'application/octet-stream',
    limit: Math.max(1024, Number(process.env.MAX_UPLOAD_BYTES) || 10 * 1024 * 1024),
  });
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  // Behind a reverse proxy the client IP is in X-Forwarded-For; without this the
  // rate limiter would see every request as coming from the proxy.
  if (process.env.TRUST_PROXY === 'true') {
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
  }

  const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: (origin, callback) => {
      // No Origin header means a same-origin or non-browser client (curl, server proxy).
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      // Unknown fields are rejected rather than silently dropped, so a client
      // cannot believe it set a field the API ignored.
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  app.enableShutdownHooks();

  // OpenAPI / Swagger docs
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('ZENTRIX CRM API')
      .setDescription('Multi-Tenant SaaS CRM REST API (Emerald Intelligence)')
      .setVersion('1.0.0')
      .addCookieAuth('zentrix_session')
      .build();
    const doc = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, doc);
  }

  return app;
}
