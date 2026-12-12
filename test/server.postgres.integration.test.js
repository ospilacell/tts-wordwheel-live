import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { io } from 'socket.io-client';
import { PostgresStore } from '../src/postgres-store.js';

const connectionString = process.env.TEST_DATABASE_URL;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function findFreePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startServer(port, databaseUrl) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: databaseUrl,
      ADMIN_TOKEN: 'integration-test-secret'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk.toString(); });
  child.stderr.on('data', chunk => { logs += chunk.toString(); });
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) throw new Error(`Server exited early: ${logs}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(500) });
      if (response.ok) {
        const health = await response.json();
        assert.equal(health.persistence, 'postgres');
        return { child, logs: () => logs };
      }
    } catch {}
    await wait(100);
  }
  child.kill('SIGKILL');
  throw new Error(`Server did not become ready: ${logs}`);
}

async function stopServer(server) {
  if (!server || server.child.exitCode !== null) return;
  const exited = new Promise(resolve => server.child.once('exit', resolve));
  server.child.kill('SIGTERM');
  await Promise.race([exited, wait(4000)]);
  if (server.child.exitCode === null) server.child.kill('SIGKILL');
}

function waitFor(socket, event, predicate = () => true, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for Socket.IO event: ${event}`));
    }, timeoutMs);
    const handler = value => {
      if (!predicate(value)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(value);
    };
    socket.on(event, handler);
  });
}

function connectClient(url, token) {
  const socket = io(url, {
    auth: token ? { adminToken: token } : {},
    reconnection: Boolean(token),
    reconnectionAttempts: 30,
    reconnectionDelay: 100,
    reconnectionDelayMax: 300,
    timeout: 4000
  });
  return { socket, connected: waitFor(socket, 'connect') };
}

test('PostgreSQL-backed servers synchronize replicas, protect admin controls, and retain scores after restart', {
  skip: !connectionString,
  timeout: 45000
}, async t => {
  const schema = `wordwheel_${randomUUID().replaceAll('-', '')}`;
  const adminPool = new Pool({ connectionString });
  await adminPool.query(`CREATE SCHEMA ${schema}`);
  const scopedUrl = new URL(connectionString);
  scopedUrl.searchParams.set('options', `-c search_path=${schema}`);
  const databaseUrl = scopedUrl.toString();
  const portA = await findFreePort();
  const portB = await findFreePort();
  const urlA = `http://127.0.0.1:${portA}`;
  const urlB = `http://127.0.0.1:${portB}`;
  let serverA;
  let serverB;
  let admin;
  let viewer;

  t.after(async () => {
    admin?.socket.disconnect();
    viewer?.socket.disconnect();
    await stopServer(serverA);
    await stopServer(serverB);
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.end();
  });

  serverA = await startServer(portA, databaseUrl);
  serverB = await startServer(portB, databaseUrl);
  admin = connectClient(urlA, 'integration-test-secret');
  const adminStateReady = waitFor(admin.socket, 'game-state');
  const adminAuth = waitFor(admin.socket, 'admin-auth-status');
  await admin.connected;
  await adminStateReady;
  assert.equal((await adminAuth).authorized, true);

  viewer = connectClient(urlB, '');
  const viewerStateReady = waitFor(viewer.socket, 'game-state');
  const viewerAuth = waitFor(viewer.socket, 'admin-auth-status');
  await viewer.connected;
  const initialState = await viewerStateReady;
  assert.equal((await viewerAuth).authorized, false);

  const demoResult = waitFor(admin.socket, 'command-result', result => result.source === 'demo' && result.ok === true);
  admin.socket.emit('demo-comment', { username: 'Alice', comment: '!tts BUMI' });
  const result = await demoResult;
  assert.equal(result.source, 'demo');
  await wait(150);
  assert.equal(initialState.tts.find(question => question.id === 'id-general-001').solved, false);
  assert.equal(initialState.leaderboard.some(player => player.player === 'Alice'), false);

  const deniedDemo = waitFor(viewer.socket, 'admin-error');
  viewer.socket.emit('demo-comment', { username: 'Mallory', comment: '!tts BUMI' });
  assert.match((await deniedDemo).message, /tidak valid/i);

  // Every privileged Socket.IO command must reject an unauthenticated viewer.
  for (const [event, payload] of [
    ['select-game', 'wheel'],
    ['connect-tiktok', 'some_valid_username'],
    ['disconnect-tiktok', undefined]
  ]) {
    const denied = waitFor(viewer.socket, 'admin-error');
    viewer.socket.emit(event, payload);
    assert.match((await denied).message, /tidak valid/i);
  }

  const disconnected = waitFor(admin.socket, 'disconnect');
  await stopServer(serverA);
  await disconnected;
  const reconnected = waitFor(admin.socket, 'connect');
  const restoredState = waitFor(admin.socket, 'game-state');
  serverA = await startServer(portA, databaseUrl);
  await reconnected;
  const afterRestart = await restoredState;
  assert.equal(afterRestart.leaderboard.some(player => player.player === 'Alice'), false);
  assert.equal(afterRestart.tts.find(question => question.id === 'id-general-001').solved, false);
});


test('a committed PostgreSQL update is broadcast to a client on another server replica', {
  skip: !connectionString,
  timeout: 45000
}, async t => {
  const schema = `wordwheel_${randomUUID().replaceAll('-', '')}`;
  const adminPool = new Pool({ connectionString });
  await adminPool.query(`CREATE SCHEMA ${schema}`);
  const scopedUrl = new URL(connectionString);
  scopedUrl.searchParams.set('options', `-c search_path=${schema}`);
  const databaseUrl = scopedUrl.toString();
  const portA = await findFreePort();
  const portB = await findFreePort();
  const urlA = `http://127.0.0.1:${portA}`;
  const urlB = `http://127.0.0.1:${portB}`;
  let serverA;
  let serverB;
  let viewer;
  const writer = new PostgresStore({ connectionString: databaseUrl });

  t.after(async () => {
    viewer?.socket.disconnect();
    await stopServer(serverA);
    await stopServer(serverB);
    await writer.close();
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.end();
  });

  serverA = await startServer(portA, databaseUrl);
  serverB = await startServer(portB, databaseUrl);
  viewer = connectClient(urlB, '');
  const initialStateReady = waitFor(viewer.socket, 'game-state');
  await viewer.connected;
  const initialState = await initialStateReady;
  assert.equal(initialState.leaderboard.length, 0);

  await writer.initialize();
  const updatedState = waitFor(
    viewer.socket,
    'game-state',
    state => state.leaderboard.some(player => player.player === 'CrossReplica' && player.points === 30)
      && state.tts.find(question => question.id === 'id-general-001')?.solved === true
  );

  await writer.transact(async current => ({
    state: {
      ...current,
      ttsSolved: ['id-general-001'],
      scores: { ...current.scores, CrossReplica: 30 },
      activity: [{ player: 'CrossReplica', game: 'tts', answer: 'KUCING', points: 10, at: Date.now() }]
    },
    result: 'committed'
  }));

  const received = await updatedState;
  assert.equal(received.leaderboard.find(player => player.player === 'CrossReplica')?.points, 30);
  assert.equal(received.tts.find(question => question.id === 'id-general-001')?.solved, true);
});
