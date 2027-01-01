import { PrismaClient } from '@prisma/client';
import { prismaConnectionOptions } from '../../../../packages/database.cjs';

const prismaClientSingleton = () => {
  return new PrismaClient(prismaConnectionOptions());
};

declare global {
  var prismaGlobal: undefined | ReturnType<typeof prismaClientSingleton>;
}

function getPrismaClient(): PrismaClient {
  if (!globalThis.prismaGlobal) {
    globalThis.prismaGlobal = prismaClientSingleton();
  }
  return globalThis.prismaGlobal;
}

// Defer PrismaClient construction until first use so build-time module evaluation
// does not fail when TLS CA files are mounted only at runtime.
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getPrismaClient();
    const value = Reflect.get(client, property, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
  has(_target, property) {
    return Reflect.has(getPrismaClient(), property);
  },
});
