import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachTikTokReconnect } from '../src/tiktok-reconnect.js';

const waitFor = async predicate => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Timed out waiting for reconnect condition');
};

test('reconnect controller retries a dropped TikTok connection and reports recovery', async () => {
  const connection = new EventEmitter();
  const statuses = [];
  let calls = 0;
  connection.connect = async () => {
    calls += 1;
    if (calls === 1) throw new Error('temporary network failure');
    connection.emit('connected');
  };
  const controller = attachTikTokReconnect(connection, {
    onStatus: status => statuses.push(status),
    baseDelayMs: 1,
    maxDelayMs: 2,
    maxAttempts: 3
  });

  try {
    connection.emit('disconnected');
    await waitFor(() => statuses.some(status => status.connected === true));
    assert.equal(calls, 2);
    assert.equal(statuses.some(status => /terputus/i.test(status.message)), true);
  } finally {
    controller.stop();
  }
});

test('reconnect controller stops retrying when the LIVE stream ends', async () => {
  const connection = new EventEmitter();
  const statuses = [];
  let calls = 0;
  connection.connect = async () => { calls += 1; };
  const controller = attachTikTokReconnect(connection, {
    onStatus: status => statuses.push(status),
    baseDelayMs: 5,
    maxDelayMs: 5,
    maxAttempts: 3
  });

  try {
    connection.emit('disconnected');
    connection.emit('streamEnd');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(calls, 0);
    assert.match(statuses.at(-1).message, /berakhir/i);
  } finally {
    controller.stop();
  }
});
