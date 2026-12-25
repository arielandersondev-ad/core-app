import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { test } from 'node:test';

for (const app of ['core', 'dentistry']) {
  test(app + ': recupera el pool tras cortes en uso y en reposo', { timeout: 10000 }, async (t) => {
    const { createPostgresPool } = await import(
      '../../../' + app + '/backend/dist/prisma/postgres-pool.js'
    );
    // Solo el arranque de PostgreSQL (AuthenticationOk y ReadyForQuery).
    // El cliente pg, sus sockets y el manejo de errores son los reales.
    const sockets = new Set();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
      socket.once('data', () => {
        socket.write(Buffer.from('5200000008000000005a0000000549', 'hex'));
        socket.on('data', (chunk) => {
          if (chunk[0] === 88) socket.end();
        });
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const pool = createPostgresPool(
      'postgresql://test:test@127.0.0.1:' + server.address().port + '/test?sslmode=disable'
    );
    t.after(() => {
      for (const socket of sockets) socket.destroy();
      server.close();
    });
    const disconnect = (client) => client.connection.stream.destroy(
      Object.assign(new Error('read ENETUNREACH'), { code: 'ENETUNREACH' })
    );
    const active = await pool.connect();
    const count = active.listenerCount('error');
    for (let i = 0; i < 12; i++) {
      active.release();
      assert.equal(await pool.connect(), active);
      assert.equal(active.listenerCount('error'), count);
    }
    // No añadir un listener de error en la prueba: ocultaría la caída original.
    const failed = assert.rejects(active.query('SELECT 1'), { code: 'ENETUNREACH' });
    disconnect(active);
    await failed;
    active.release();
    const idle = await pool.connect();
    assert.notEqual(idle, active);
    idle.release();
    const removed = new Promise((resolve) => pool.once('remove', resolve));
    disconnect(idle);
    assert.equal(await removed, idle);
    const recovered = await pool.connect();
    assert.notEqual(recovered, idle);
    recovered.release();
    await pool.end();
  });
}
