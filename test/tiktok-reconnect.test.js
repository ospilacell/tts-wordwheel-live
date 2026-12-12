import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachTikTokReconnect } from '../src/tiktok-reconnect.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

class FakeConnection extends EventEmitter {
  constructor(outcomes) {
    super();
    this.outcomes = [...outcomes];
    this.calls = 0;
  }
  async connect() {
    this.calls += 1;
    const outcome = this.outcomes.shift();
    if (outcome instanceof Error) throw outcome;
    this.emit('connected');
  }
}

test('initial connect failure can be retried through the single reconnect controller', async () => {
  const connection = new FakeConnection([new Error('first handshake failed'), undefined]);
  const statuses = [];
  const controller = attachTikTokReconnect(connection, {
    baseDelayMs: 5,
    maxDelayMs: 5,
    maxAttempts: 2,
    onStatus: status => statuses.push(status)
  });
  try {
    await assert.rejects(connection.connect(), /first handshake failed/);
    controller.start();
    await wait(25);
    assert.equal(connection.calls, 2);
    assert.equal(statuses.some(status => status.connected === true), true);
  } finally {
    controller.stop();
  }
});

test('stopping the controller cancels a scheduled initial retry', async () => {
  const connection = new FakeConnection([new Error('initial failure'), undefined]);
  const controller = attachTikTokReconnect(connection, { baseDelayMs: 20, maxDelayMs: 20 });
  await assert.rejects(connection.connect(), /initial failure/);
  controller.start();
  controller.stop();
  await wait(35);
  assert.equal(connection.calls, 1);
});

test('retries are bounded after repeated initial and retry failures', async () => {
  const connection = new FakeConnection([
    new Error('initial'),
    new Error('retry-1'),
    new Error('retry-2'),
    undefined
  ]);
  const statuses = [];
  const controller = attachTikTokReconnect(connection, {
    baseDelayMs: 2,
    maxDelayMs: 2,
    maxAttempts: 2,
    onStatus: status => statuses.push(status)
  });
  try {
    await assert.rejects(connection.connect(), /initial/);
    controller.start();
    await wait(30);
    assert.equal(connection.calls, 3);
    assert.equal(statuses.some(status => /manual/i.test(status.message)), true);
  } finally {
    controller.stop();
  }
});

test('stream end cancels a pending retry and prevents reconnecting', async () => {
  const connection = new FakeConnection([new Error('initial failure'), undefined]);
  const statuses = [];
  const controller = attachTikTokReconnect(connection, {
    baseDelayMs: 20,
    maxDelayMs: 20,
    onStatus: status => statuses.push(status)
  });
  try {
    await assert.rejects(connection.connect(), /initial failure/);
    controller.start();
    connection.emit('streamEnd');
    await wait(35);
    assert.equal(connection.calls, 1);
    assert.equal(statuses.at(-1).connected, false);
    assert.match(statuses.at(-1).message, /berakhir/i);
  } finally {
    controller.stop();
  }
});
