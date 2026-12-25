import { Logger } from '@nestjs/common';
import { Pool } from 'pg';

const logger = new Logger('PostgreSQL');

function reportDisconnect(error: NodeJS.ErrnoException) {
  logger.warn(`Conexión interrumpida (${error.code ?? 'sin código'})`);
}

export function createPostgresPool(connectionString: string) {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 20_000,
    idleTimeoutMillis: 30_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });

  // pg-pool reenvía los errores de clientes libres. Durante el préstamo
  // retira su listener y pg marca la conexión dañada para descartarla al volver.
  pool.on('error', reportDisconnect);
  pool.on('acquire', (client) => client.on('error', reportDisconnect));
  pool.on('release', (_error, client) => client.off('error', reportDisconnect));
  return pool;
}
