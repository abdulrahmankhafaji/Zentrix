import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { randomUUID } from 'crypto';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();
    const requestId = request.headers?.['x-request-id'] || randomUUID();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let code = 'INTERNAL_ERROR';
    let details: unknown = [];

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (typeof body === 'object' && body !== null) {
        const resObj = body as Record<string, unknown>;
        if (Array.isArray(resObj.message)) {
          message = 'Request validation failed';
          code = 'VALIDATION_ERROR';
          details = resObj.message;
        } else if (typeof resObj.message === 'string') {
          message = resObj.message;
        }
        if (typeof resObj.error === 'string' && code === 'INTERNAL_ERROR') {
          code = resObj.error.toUpperCase().replace(/\s+/g, '_');
        }
      }
    } else if (exception && typeof exception === 'object' && (exception as { type?: string }).type === 'entity.too.large') {
      statusCode = HttpStatus.PAYLOAD_TOO_LARGE;
      code = 'PAYLOAD_TOO_LARGE';
      message = 'Request body is larger than the configured limit';
    } else if (exception && typeof exception === 'object' && 'code' in exception) {
      const pCode = String((exception as { code?: string }).code);
      if (pCode === 'P2002') {
        statusCode = HttpStatus.CONFLICT;
        code = 'DUPLICATE_RECORD';
        message = 'A record with this unique value already exists';
      } else if (pCode === 'P2025') {
        statusCode = HttpStatus.NOT_FOUND;
        code = 'NOT_FOUND';
        message = 'Record not found';
      }
    }

    if (statusCode >= 500) {
      // Log server-side error safely without returning stack trace to clients
      console.error(`[${requestId}]`, exception);
    }

    response.setHeader('x-request-id', requestId);
    response.status(statusCode).json({
      statusCode,
      code,
      message,
      details,
      requestId,
    });
  }
}
