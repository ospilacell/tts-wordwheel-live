import express from 'express';
import http from 'node:http';
import { Server } from 'socket.io';
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';
import { parseGameCommand, normalizePlayer, extractTikTokChat, createEventDeduplicator, isAdminTokenValid } from './src/comment-adapter.js';
import { GameEngine } from './src/game-engine.js';
import { PostgresStore } from './src/postgres-store.js';
import { attachTikTokReconnect } from './src/tiktok-reconnect.js';

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: false },
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000,
    skipMiddlewares: false
  }
});
const store = process.env.DATABASE_URL ? new PostgresStore() : null;
const game = new GameEngine({ loadFromFile: !store, persistToFile: !store });
// Demo commands use an isolated, in-memory engine and never mutate LIVE state.
const demoGame = new GameEngine({ loadFromFile: false, persistToFile: false });
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const PORT = process.env.PORT || 3000;
let live = null;
let liveUsername = '';
let liveReconnectController = null;
let liveIsConnected = false;
let connecting = false;
let lastCommandAt = new Map();
let persistenceQueue = Promise.resolve();
let unsubscribeStore = null;
let tikTokChatEventCount = 0;
let tikTokRecognizedCommandCount = 0;
let tikTokAcceptedAnswerCount = 0;
let lastTikTokChatAt = null;
const MAX_THROTTLE_KEYS = 5000;
const isNewTikTokEvent = createEventDeduplicator();

app.use(express.static('public'));
app.get('/health', async (_req, res) => {
  try {
    if (store) await store.ping();
    res.json({
      ok: true,
      app: 'tts-wordwheel-live',
      liveConnected: liveIsConnected,
      liveUsername: liveUsername || null,
      tikTokDiagnostics: {
        chatEventsReceived: tikTokChatEventCount,
        recognizedCommands: tikTokRecognizedCommandCount,
        acceptedAnswers: tikTokAcceptedAnswerCount,
        lastChatAt: lastTikTokChatAt
      },
      persistence: store ? 'postgres' : 'local-json'
    });
  } catch {
    res.status(503).json({ ok: false, app: 'tts-wordwheel-live', persistence: 'postgres', message: 'Database unavailable.' });
  }
});

function broadcastState() { io.emit('game-state', game.snapshot()); }
function isAdmin(socket) {
  return isAdminTokenValid(ADMIN_TOKEN, socket.handshake.auth?.adminToken);
}
function denyAdmin(socket) {
  socket.emit('admin-error', { message: ADMIN_TOKEN ? 'Token pengelola tidak valid.' : 'ADMIN_TOKEN belum disetel di environment hosting.' });
}
function enqueuePersistence(operation) {
  const task = persistenceQueue.then(operation);
  persistenceQueue = task.catch(() => {});
  return task;
}
function isSuccessfulResult(result) {
  return Boolean(result && result.ok);
}
async function processChat(username, comment, source = 'tiktok', eventId = null) {
  if (source === 'tiktok' && !isNewTikTokEvent(eventId)) return;
  const command = parseGameCommand(comment);
  if (!command) return;
  if (source === 'tiktok') {
    tikTokRecognizedCommandCount += 1;
    console.info('[TikTok] Game command recognized.', { game: command.game });
  }
  const player = normalizePlayer(username);
  const now = Date.now();
  const throttleKey = `${player}:${command.game}:${command.answer}`;
  if (now - (lastCommandAt.get(throttleKey) || 0) < 2500) return;
  lastCommandAt.set(throttleKey, now);
  if (lastCommandAt.size > MAX_THROTTLE_KEYS) {
    const oldestKey = lastCommandAt.keys().next().value;
    lastCommandAt.delete(oldestKey);
  }

  return enqueuePersistence(async () => {
    const before = game.exportState();
    let result;
    try {
      if (store) {
        const outcome = await store.transact(async latestState => {
          game.restoreState(latestState);
          const mutation = game.submit(player, command.game, command.answer);
          return { state: isSuccessfulResult(mutation) ? game.exportState() : latestState, result: mutation };
        });
        result = outcome.result;
      } else {
        result = game.submit(player, command.game, command.answer);
      }
    } catch (error) {
      game.restoreState(before);
      io.emit('command-result', {
        player,
        comment: String(comment).slice(0, 160),
        source,
        ok: false,
        reason: 'Penyimpanan database bermasalah. Skor belum dicatat.',
        at: now
      });
      console.error('Could not persist game result:', error.message);
      return;
    }
    io.emit('command-result', { player, comment: String(comment).slice(0, 160), source, ...result, at: now });
    if (source === 'tiktok' && result.ok) tikTokAcceptedAnswerCount += 1;
    if (result.ok) broadcastState();
  });
}

io.on('connection', async socket => {
  if (store) {
    try {
      const latestState = await store.load();
      if (latestState) game.restoreState(latestState);
    } catch (error) {
      console.error('Could not load latest state for connected client:', error.message);
      socket.disconnect(true);
      return;
    }
  }
  socket.emit('game-state', game.snapshot());
  socket.emit('demo-state', demoGame.snapshot());
  socket.emit('admin-auth-status', { authorized: isAdmin(socket), message: isAdmin(socket) ? 'Kontrol pengelola aktif.' : (ADMIN_TOKEN ? 'Masukkan token pengelola yang valid.' : 'ADMIN_TOKEN belum disetel di hosting.') });
  socket.emit('connector-status', { connected: liveIsConnected, username: liveUsername, message: liveIsConnected ? `Terhubung ke @${liveUsername}` : (liveUsername ? `TikTok LIVE @${liveUsername} belum terhubung.` : 'Belum terhubung ke TikTok LIVE.') });

  socket.on('select-game', gameName => {
    if (!isAdmin(socket)) return denyAdmin(socket);
    enqueuePersistence(async () => {
      const before = game.exportState();
      try {
        if (store) {
          await store.transact(async latestState => {
            game.restoreState(latestState);
            const changed = game.setActiveGame(gameName);
            return { state: changed ? game.exportState() : latestState, result: changed };
          });
        } else if (!game.setActiveGame(gameName)) {
          return;
        }
        broadcastState();
      } catch (error) {
        game.restoreState(before);
        console.error('Could not persist active game:', error.message);
      }
    }).catch(error => console.error('Game selection failed:', error.message));
  });

  socket.on('demo-comment', async payload => {
    if (!isAdmin(socket)) return denyAdmin(socket);
    const player = normalizePlayer(payload?.username || 'Pemain Demo');
    const comment = String(payload?.comment || '').slice(0, 160);
    const command = parseGameCommand(comment);
    if (!command) {
      socket.emit('command-result', { player, comment, source: 'demo', ok: false, reason: 'Format komentar demo tidak dikenali.', at: Date.now() });
      return;
    }
    const result = demoGame.submit(player, command.game, command.answer);
    socket.emit('command-result', { player, comment, source: 'demo', ...result, at: Date.now() });
    io.emit('demo-state', demoGame.snapshot());
  });

  socket.on('reset-demo', () => {
    if (!isAdmin(socket)) return denyAdmin(socket);
    try {
      const snapshot = demoGame.reset();
      io.emit('demo-state', snapshot);
      socket.emit('demo-reset-complete', { ok: true, message: 'Data demo berhasil direset. Data LIVE tidak berubah.', snapshot });
    } catch (error) {
      console.error('Could not reset demo state:', error.message);
      socket.emit('demo-reset-complete', { ok: false, message: 'Reset demo gagal. Data LIVE tidak berubah.' });
    }
  });

  socket.on('connect-tiktok', async raw => {
    if (!isAdmin(socket)) return denyAdmin(socket);
    const username = String(raw || '').trim().replace(/^@/, '');
    if (!/^[a-zA-Z0-9._]{2,24}$/.test(username)) {
      socket.emit('connector-status', { connected: false, message: 'Username TikTok tidak valid.' });
      return;
    }
    if (connecting) {
      socket.emit('connector-status', { connected: false, message: 'Koneksi sedang diproses. Tunggu sebentar.' });
      return;
    }
    connecting = true;
    let connection = null;
    console.info('[TikTok] Connection requested.', { username });
    try {
      if (live) {
        const previous = live;
        live = null;
        liveUsername = '';
        liveIsConnected = false;
        io.emit('connector-status', { connected: false, username, message: 'Mengganti koneksi TikTok LIVE...' });
        liveReconnectController?.stop();
        liveReconnectController = null;
        try { await previous.disconnect(); } catch {}
      }
      connection = new TikTokLiveConnection(username, {
        processInitialData: false,
        // Avoid the room-info HTTP request during connect; TikTok may reject
        // that request independently of the LIVE WebSocket handshake.
        fetchRoomInfoOnConnect: false
      });
      live = connection;
      liveUsername = username;
      liveIsConnected = false;
      connection.on(WebcastEvent.CHAT, data => {
        if (live !== connection) return;
        tikTokChatEventCount += 1;
        lastTikTokChatAt = Date.now();
        if (tikTokChatEventCount === 1 || tikTokChatEventCount % 25 === 0) {
          console.info('[TikTok] CHAT diagnostic heartbeat.', { receivedEvents: tikTokChatEventCount });
        }
        const chat = extractTikTokChat(data);
        // Browser-based TTS is delivered only to authenticated admin dashboards.
        // Public visitor sockets never receive raw TikTok comment text.
        for (const client of io.sockets.sockets.values()) {
          if (isAdmin(client)) {
            client.emit('tiktok-chat', {
              username: String(chat.username || 'Penonton').slice(0, 48),
              comment: String(chat.comment || '').slice(0, 240),
              at: Date.now()
            });
          }
        }
        processChat(chat.username, chat.comment, 'tiktok', chat.eventId)
          .catch(error => console.error('Could not process TikTok chat:', error.message));
      });
      connection.on(WebcastEvent.ERROR, err => {
        const detail = String(err?.message || err).slice(0, 300);
        console.error('[TikTok] Connector error event.', {
          username,
          name: err?.name || null,
          code: err?.code || null,
          statusCode: err?.statusCode || err?.response?.status || null,
          message: detail
        });
        if (live !== connection) return;
        io.emit('connector-status', { connected: liveIsConnected, message: `Gangguan koneksi LIVE: ${detail.slice(0, 120)}` });
      });
      // Attach lifecycle listeners before the first connect(): the library rejects
      // initial failures without emitting "disconnected", so the controller must
      // also be able to start a bounded retry after that rejection.
      liveReconnectController = attachTikTokReconnect(connection, {
        isCurrent: () => live === connection,
        onStatus: status => {
          if (live !== connection) return;
          liveIsConnected = Boolean(status.connected);
          io.emit('connector-status', { ...status, username });
        }
      });
      console.info('[TikTok] Calling connector.connect().', { username });
      await connection.connect();
      console.info('[TikTok] Connector connected successfully.', { username });
      if (live !== connection) return;
      liveIsConnected = true;
      io.emit('connector-status', { connected: true, username, message: `Terhubung ke LIVE @${username}` });
    } catch (err) {
      console.error('[TikTok] Connection attempt failed.', {
        username,
        name: err?.name || null,
        code: err?.code || null,
        statusCode: err?.statusCode || err?.response?.status || null,
        message: String(err?.message || err).slice(0, 500),
        cause: err?.cause ? String(err.cause?.message || err.cause).slice(0, 300) : null
      });
      if (connection && live === connection) {
        liveIsConnected = false;
        // Initial connect() failures do not emit "disconnected". Start the same
        // single bounded controller explicitly instead of discarding the client.
        liveReconnectController?.start();
      } else {
        io.emit('connector-status', { connected: false, message: `Gagal terhubung: ${String(err?.message || err).slice(0, 160)}` });
      }
    } finally { connecting = false; }
  });

  socket.on('disconnect-tiktok', async () => {
    if (!isAdmin(socket)) return denyAdmin(socket);
    const connection = live;
    live = null;
    liveUsername = '';
    liveIsConnected = false;
    liveReconnectController?.stop();
    liveReconnectController = null;
    if (connection) { try { await connection.disconnect(); } catch {} }
    io.emit('connector-status', { connected: false, message: 'Koneksi LIVE diputus.' });
  });
});

async function start() {
  if (store) {
    await store.initialize();
    if (!await store.load()) {
      // PostgreSQL is the source of truth in V3. Never import legacy JSON here:
      // old local files may contain demo activity that must not contaminate LIVE.
      // Initialize a clean singleton state instead; ON CONFLICT protects races.
      const initialGame = new GameEngine({ loadFromFile: false, persistToFile: false });
      await store.seedIfEmpty(initialGame.exportState());
    }
    const saved = await store.load();
    if (!saved) throw new Error('GAME_STATE_MISSING: PostgreSQL singleton state was not initialized.');
    game.restoreState(saved);
    unsubscribeStore = await store.subscribe(latestState => {
      game.restoreState(latestState);
      broadcastState();
    });
    console.log('PostgreSQL game-state persistence enabled.');
  } else {
    console.warn('DATABASE_URL is not set; using local JSON persistence only.');
  }
  httpServer.listen(PORT, () => console.log(`TTS & Word Wheel LIVE listening on ${PORT}`));
}

async function shutdown() {
  // Stop accepting new TikTok events before draining the durable write queue.
  const activeConnection = live;
  live = null;
  liveUsername = '';
  liveIsConnected = false;
  liveReconnectController?.stop();
  liveReconnectController = null;
  if (activeConnection) {
    try { await activeConnection.disconnect(); } catch {}
  }

  // Socket.IO closes connected clients and the underlying HTTP server.
  await new Promise(resolve => io.close(resolve));
  await persistenceQueue;
  if (unsubscribeStore) await unsubscribeStore();
  if (store) await store.close();
}
process.once('SIGTERM', () => shutdown().finally(() => process.exit(0)));
process.once('SIGINT', () => shutdown().finally(() => process.exit(0)));
start().catch(error => {
  console.error('Startup failed; refusing to serve without durable state:', error);
  process.exit(1);
});
