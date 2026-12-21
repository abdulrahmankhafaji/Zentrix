import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

/**
 * Serialises Prisma `Decimal` values as JSON numbers.
 *
 * The development schema (SQLite) declares money columns as `Float`, so a
 * response already contains plain numbers. The production schema (PostgreSQL)
 * declares them as `Decimal(14,2)`, and Prisma's Decimal serialises to a *string*
 * in JSON — which would silently change the API contract between the two
 * databases. This interceptor makes the contract identical on both: money is a
 * JSON number everywhere.
 *
 * Only values Prisma identifies as Decimal are touched; Dates, strings and
 * numbers pass through untouched.
 */
@Injectable()
export class DecimalSerializerInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((body) => this.normalize(body)));
  }

  private normalize(value: unknown, depth = 0): unknown {
    if (value === null || value === undefined) return value;
    if (depth > 12) return value;

    if (Prisma.Decimal.isDecimal(value)) {
      return (value as Prisma.Decimal).toNumber();
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.normalize(item, depth + 1));
    }
    if (value instanceof Date || Buffer.isBuffer(value)) {
      return value;
    }
    if (typeof value === 'object') {
      const source = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(source)) {
        out[key] = this.normalize(source[key], depth + 1);
      }
      return out;
    }
    return value;
  }
}
