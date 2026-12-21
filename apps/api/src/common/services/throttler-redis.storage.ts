/**
 * Rate-limit storage that uses Redis when REDIS_URL is set and the server
 * answers, and otherwise counts in this process. Any Redis failure falls back to
 * memory mid-request: a rate limiter must never turn a Redis outage into a 500.
 */
import { ThrottlerStorage } from '@nestjs/throttler';
import { ThrottlerStorageService } from '@nestjs/throttler/dist/throttler.service';
import { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { RedisService } from './redis.service';

export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly memory = new ThrottlerStorageService();
  private degraded = false;

  constructor(private readonly redis: RedisService) {}

  /** True once Redis has failed and this process is counting locally. */
  isDegraded(): boolean {
    return this.degraded;
  }

  private async viaRedis(key: string, ttl: number, limit: number, blockDuration: number, name: string): Promise<ThrottlerStorageRecord> {
    const client = this.redis.connection()!;
    const countKey = `throttle:${name}:${key}`;
    const blockKey = `throttle:block:${name}:${key}`;
    const totalHits = Number(await client.command('INCR', countKey));
    if (totalHits === 1) await client.command('PEXPIRE', countKey, ttl);
    let timeToExpire = Number(await client.command('PTTL', countKey));
    if (!Number.isFinite(timeToExpire) || timeToExpire < 0) timeToExpire = ttl;
    const blockedTtl = Number(await client.command('PTTL', blockKey));
    const isBlocked = blockedTtl > 0;
    if (totalHits > limit && !isBlocked && blockDuration > 0) {
      await client.command('SET', blockKey, 1, 'PX', blockDuration);
      return { totalHits, timeToExpire, isBlocked: true, timeToBlockExpire: blockDuration };
    }
    return {
      totalHits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire: isBlocked ? blockedTtl : 0,
    };
  }

  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerStorageRecord> {
    if (this.redis.configured && !this.degraded) {
      try {
        return await this.viaRedis(key, ttl, limit, blockDuration, throttlerName);
      } catch {
        this.degraded = true;
      }
    }
    return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
  }
}
