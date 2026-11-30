'use strict';

const atlas = require('./public/world/assets/atlas.json');
const { tile, validateAvatar, clearPath } = require('./public/world/layout');

const ROOM = 'world:lobby-v1';
const SPAWNS = [[9, 6], [10, 7], [10, 6], [9, 7]];

module.exports = function createWorld({ enforceBan, getSession, safety, isBlocked, memberId }) {
  const visitors = new Map();
  const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };

  function sessionOf(socket) {
    const session = getSession(socket);
    const profile = session?.profile;
    return socket.connected && session?.socketId === socket.id &&
      profile?.agreedToTerms && safety.isValidAge(profile.age) ? session : null;
  }

  function upsert(visitor) {
    for (const peer of visitors.values()) {
      if (sessionOf(peer.socket) && (peer === visitor || !visitor.hidden)) {
        peer.socket.emit('world-update', { player: visitor.player });
      }
    }
  }

  function removeFromView(id) {
    for (const peer of visitors.values()) peer.socket.emit('world-update', { left: id });
  }

  function leave(socket) {
    const visitor = visitors.get(socket.id);
    if (!visitor) return;
    visitors.delete(socket.id);
    socket.leave(ROOM);
    if (!visitor.hidden) removeFromView(socket.id);
  }

  function refresh() {
    for (const visitor of visitors.values()) {
      const { socket, player } = visitor;
      const session = sessionOf(socket);
      if (!session) {
        leave(socket);
        socket.emit('world-update', { closed: true });
        continue;
      }
      const hidden = !!(socket.stealth || session.stealth);
      const visibilityChanged = hidden !== visitor.hidden;
      const nameChanged = player.name !== session.profile.username;
      player.name = session.profile.username;
      visitor.hidden = hidden;
      if (visibilityChanged) {
        if (hidden) removeFromView(socket.id);
        socket.emit('world-update', { hidden });
      }
      if (visibilityChanged || nameChanged) upsert(visitor);
    }
  }

  return function attachWorld(socket) {
    let lastMove = -Infinity;
    const chatTimes = [];

    socket.on('world-join', (data, ack) => {
      if (enforceBan(socket)) return;
      refresh();
      const session = sessionOf(socket);
      if (!session) {
        reply(ack, { ok: false, message: 'Enter chat and complete the 18+ profile first.' });
        return;
      }
      let visitor = visitors.get(socket.id);
      if (!visitor) {
        const taken = new Set([...visitors.values()].filter((peer) => !peer.hidden)
          .map(({ player }) => `${Math.floor(player.x / tile)},${Math.floor(player.y / tile)}`));
        const [x, y] = SPAWNS.find((point) => !taken.has(point.join(','))) || SPAWNS[0];
        visitor = {
          socket, hidden: !!(socket.stealth || session.stealth),
          player: { id: socket.id, name: session.profile.username, x: (x + 0.5) * tile, y: (y + 0.5) * tile }
        };
        visitors.set(socket.id, visitor);
        socket.join(ROOM);
      }
      visitor.player.avatar = validateAvatar(data?.avatar, atlas);
      visitor.player.memberId = memberId(socket);
      socket.emit('world-snapshot', {
        self: socket.id, hidden: visitor.hidden,
        players: [...visitors.values()].filter((peer) => peer === visitor || !peer.hidden)
          .map((peer) => peer.player)
      });
      upsert(visitor);
      reply(ack, { ok: true });
    });

    socket.on('world-move', (data) => {
      const visitor = visitors.get(socket.id);
      const now = Date.now();
      if (!visitor || !sessionOf(socket) || now - lastMove < 100) return;
      lastMove = now;
      const { x, y } = data || {};
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const { player } = visitor;
      if (Math.hypot(x - player.x, y - player.y) > 28 || !clearPath(player.x, player.y, x, y)) return;
      Object.assign(player, { x, y });
      upsert(visitor);
    });

    socket.on('world-chat', (data, ack) => {
      const sender = visitors.get(socket.id);
      if (!sender || !sessionOf(socket) || sender.hidden) {
        reply(ack, { ok: false, message: 'Join the café visibly to chat nearby.' });
        return;
      }
      const now = Date.now();
      while (chatTimes.length && now - chatTimes[0] >= 60_000) chatTimes.shift();
      if (chatTimes.length >= 20) {
        reply(ack, { ok: false, message: 'You can send up to 20 café messages per minute.' });
        return;
      }
      chatTimes.push(now);
      const text = data?.text;
      const result = typeof text === 'string' && text.length <= 200
        ? safety.validateChatText(text) : { ok: false, message: 'Use up to 200 characters.' };
      if (!result.ok) {
        reply(ack, { ok: false, message: result.message });
        return;
      }
      for (const peer of visitors.values()) {
        if (!sessionOf(peer.socket) || (peer !== sender && isBlocked(socket, peer.socket))) continue;
        if (Math.hypot(peer.player.x - sender.player.x, peer.player.y - sender.player.y) <= 5 * tile) {
          peer.socket.emit('world-update', { chat: { id: socket.id, text: result.text } });
        }
      }
      reply(ack, { ok: true });
    });

    socket.on('world-leave', () => leave(socket));
    socket.on('disconnect', () => leave(socket));
    socket.on('set-hidden-mode', refresh);
    socket.on('set-profile', refresh);
    socket.on('logout', refresh);
    socket.on('account-logout', () => {
      if (!visitors.has(socket.id)) return;
      leave(socket);
      socket.emit('world-update', { closed: true });
    });
  };
};
