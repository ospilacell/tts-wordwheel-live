import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { io } from 'socket.io-client';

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

async function startServer(port, stateFile) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      ADMIN_TOKEN: 'integration-test-secret',
      GAME_STATE_FILE: stateFile
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk.toString(); });
  child.stderr.on('data', chunk => { logs += chunk.toString(); });

  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error(`Server exited early: ${logs}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(500) });
      if (response.ok) return { child, logs: () => logs };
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
  await Promise.race([exited, wait(3000)]);
  if (server.child.exitCode === null) server.child.kill('SIGKILL');
}

function waitFor(socket, event, predicate = () => true, timeoutMs = 5000) {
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

function connectClient(url, adminToken) {
  const socket = io(url, {
    auth: adminToken ? { adminToken } : {},
    reconnection: Boolean(adminToken),
    reconnectionAttempts: 20,
    reconnectionDelay: 100,
    reconnectionDelayMax: 300,
    timeout: 3000
  });
  return { socket, connected: waitFor(socket, 'connect') };
}

test('two clients synchronize, admin controls are protected, and saved scores survive server restart', { timeout: 30000 }, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wordwheel-integration-'));
  const stateFile = path.join(directory, 'game-state.json');
  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}`;
  let server = await startServer(port, stateFile);
  const healthResponse = await fetch(`http://127.0.0.1:${port}/health`);
  const health = await healthResponse.json();
  assert.equal(health.ok, true);
  assert.equal(health.liveConnected, false);
  assert.deepEqual(health.tikTokDiagnostics, {
    chatEventsReceived: 0,
    recognizedCommands: 0,
    acceptedAnswers: 0,
    lastChatAt: null
  });
  let admin;
  let viewer;

  t.after(async () => {
    admin?.socket.disconnect();
    viewer?.socket.disconnect();
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });

  admin = connectClient(url, 'integration-test-secret');
  const adminInitialState = waitFor(admin.socket, 'game-state');
  const initialDemoState = waitFor(admin.socket, 'demo-state');
  const adminAuth = waitFor(admin.socket, 'admin-auth-status');
  await admin.connected;
  const initialAdminState = await adminInitialState;
  assert.equal((await initialDemoState).activity.length, 0);
  assert.equal((await adminAuth).authorized, true);

  viewer = connectClient(url, '');
  const viewerInitialState = waitFor(viewer.socket, 'game-state');
  const viewerAuth = waitFor(viewer.socket, 'admin-auth-status');
  await viewer.connected;
  const initialViewerState = await viewerInitialState;
  assert.deepEqual(initialViewerState, initialAdminState);
  assert.equal((await viewerAuth).authorized, false);

  const demoResult = waitFor(admin.socket, 'command-result', result => result.source === 'demo' && result.ok === true);
  const demoSnapshot = waitFor(admin.socket, 'demo-state', snapshot => snapshot.activity.some(item => item.player === 'Alice'));
  admin.socket.emit('demo-comment', { username: 'Alice', comment: '!tts BUMI' });
  const result = await demoResult;
  const demoAfterAnswer = await demoSnapshot;
  assert.equal(demoAfterAnswer.activity[0].player, 'Alice');
  assert.equal(demoAfterAnswer.leaderboard[0].points, 10);
  assert.equal(result.source, 'demo');
  await wait(150);
  assert.deepEqual(initialAdminState, initialViewerState);
  assert.equal(initialAdminState.leaderboard.some(player => player.player === 'Alice'), false);

  const denied = waitFor(viewer.socket, 'admin-error');
  viewer.socket.emit('demo-comment', { username: 'Mallory', comment: '!tts BUMI' });
  const denial = await denied;
  assert.match(denial.message, /tidak valid/i);
  assert.equal(initialAdminState.tts.find(question => question.id === 'id-general-002').solved, false);

  const disconnected = waitFor(admin.socket, 'disconnect');
  await stopServer(server);
  await disconnected;

  const reconnected = waitFor(admin.socket, 'connect');
  const restoredState = waitFor(admin.socket, 'game-state');
  server = await startServer(port, stateFile);
  await reconnected;
  const afterRestart = await restoredState;
  assert.equal(afterRestart.leaderboard.some(player => player.player === 'Alice'), false);
  assert.equal(afterRestart.tts.find(question => question.id === 'id-general-001').solved, false);
});
