import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { isPostgres } from '../common/utils/prisma.util';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
    // SQLite does not enforce foreign keys unless asked to; PostgreSQL always
    // does. Running the PRAGMA on PostgreSQL throws, which previously stopped the
    // API from booting against a production database.
    if (!isPostgres()) {
      await this.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
