/** Bounded reconnect controller for initial connection failures and established LIVE connections. */
export function attachTikTokReconnect(connection, {
  isCurrent = () => true,
  onStatus = () => {},
  baseDelayMs = 2000,
  maxDelayMs = 30000,
  maxAttempts = 8
} = {}) {
  let timer = null;
  let attempts = 0;
  let reconnecting = false;
  let pending = false;
  let stopped = false;

  function scheduleReconnect() {
    if (stopped || !isCurrent()) return;
    if (reconnecting) {
      pending = true;
      return;
    }
    if (timer) return;
    if (attempts >= maxAttempts) {
      onStatus({
        connected: false,
        message: 'Koneksi TikTok belum pulih setelah beberapa percobaan. Silakan sambungkan ulang secara manual.'
      });
      return;
    }

    const delayMs = Math.min(maxDelayMs, baseDelayMs * (2 ** attempts));
    attempts += 1;
    onStatus({
      connected: false,
      message: `Koneksi TikTok terputus. Mencoba sambung ulang (${attempts}/${maxAttempts}) dalam ${Math.ceil(delayMs / 1000)} detik.`
    });

    timer = setTimeout(async () => {
      timer = null;
      if (stopped || !isCurrent()) return;
      reconnecting = true;
      let failed = false;
      try {
        await connection.connect();
      } catch (error) {
        failed = true;
        onStatus({
          connected: false,
          message: `Sambung ulang TikTok gagal: ${String(error?.message || error).slice(0, 120)}`
        });
      } finally {
        reconnecting = false;
        if (stopped || !isCurrent()) return;
        if (pending) {
          pending = false;
          scheduleReconnect();
        } else if (failed) {
          scheduleReconnect();
        }
      }
    }, delayMs);
  }

  const onDisconnected = () => scheduleReconnect();
  const onConnected = () => {
    attempts = 0;
    pending = false;
    onStatus({ connected: true, message: 'Koneksi TikTok LIVE aktif kembali.' });
  };
  const onStreamEnd = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = null;
    pending = false;
    onStatus({ connected: false, message: 'Siaran TikTok LIVE telah berakhir.' });
  };

  connection.on('disconnected', onDisconnected);
  connection.on('connected', onConnected);
  connection.on('streamEnd', onStreamEnd);

  return {
    // Called when the first connect() promise rejects. The connector does not
    // emit "disconnected" for a connection that never became established.
    start() {
      scheduleReconnect();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      pending = false;
      connection.off?.('disconnected', onDisconnected);
      connection.off?.('connected', onConnected);
      connection.off?.('streamEnd', onStreamEnd);
    }
  };
}
