'use strict';

const { randomUUID } = require('node:crypto');
const manifest = require('./public/world/assets/v2/avatars/manifest.json');
const { clamp, clearPath, findRoute, walkable } = require('./public/world/cafe-map');
const presets = new Set(manifest.map(({ id }) => id));
const spawns = [[385, 270], [440, 310], [470, 250], [345, 325]];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

module.exports = function createWorld({ enforceBan, getSession, safety, isBlocked, memberId, startApproachChat }) {
  const rooms = new Map();
  const visitors = new Map();
  const approaches = new Map();
  const cooldowns = new WeakMap();
  const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };

  function sessionOf(socket) {
    const session = getSession(socket);
    const profile = session?.profile;
    return socket.connected && session?.socketId === socket.id &&
      profile?.agreedToTerms && safety.isValidAge(profile.age) ? session : null;
  }

  function upsert(visitor) {
    for (const peer of visitor.room.visitors) {
      if (sessionOf(peer.socket) && (peer === visitor || !visitor.hidden)) {
        peer.socket.emit('world-update', { player: visitor.player });
      }
    }
  }

  function removeFromView(visitor) {
    for (const peer of visitor.room.visitors) {
      if (peer !== visitor) peer.socket.emit('world-update', { left: visitor.socket.id });
    }
  }

  function finish(request, message, accepted = false) {
    clearTimeout(request.timer);
    approaches.delete(request.id);
    if (request.active) {
      request.from.activeApproach = null;
      request.to.activeApproach = null;
    }
    request.to.socket.emit('world-approach-response', { id: request.id });
    request.from.socket.emit('world-approach-response', { id: request.id, message, ...(request.active ? { traveling: false } : {}) });
    if (accepted) startApproachChat(request.from.socket, request.to.socket);
  }

  function cancelFor(visitor) {
    for (const request of approaches.values()) {
      if (request.from === visitor || request.to === visitor) {
        finish(request, 'That café visit is no longer available.');
      }
    }
  }

  function leave(socket) {
    const visitor = visitors.get(socket.id);
    if (!visitor) return;
    visitors.delete(socket.id);
    visitor.room.visitors.delete(visitor);
    if (!visitor.room.visitors.size) rooms.delete(visitor.room.number);
    if (!visitor.hidden) removeFromView(visitor);
    cancelFor(visitor);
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
        if (hidden) {
          removeFromView(visitor);
          cancelFor(visitor);
        }
        socket.emit('world-update', { hidden });
      }
      if (visibilityChanged || nameChanged) upsert(visitor);
    }
  }

  function available(from, to) {
    return from && to && from !== to && from.room === to.room && [from, to].every((visitor) => {
      const session = sessionOf(visitor.socket);
      return visitors.get(visitor.socket.id) === visitor && session && !visitor.hidden &&
        !visitor.socket.stealth && !session.stealth && !enforceBan(visitor.socket);
    }) && !isBlocked(from.socket, to.socket);
  }

  function freeSpot(from, to) {
    for (let radius = 42; radius <= 98; radius += 8) {
      const angle = Math.atan2(from.player.y - to.player.y, from.player.x - to.player.x);
      for (let step = 0; step < 24; step++) {
        const rotation = angle + step * Math.PI / 12;
        const spot = { x: to.player.x + radius * Math.cos(rotation), y: to.player.y + radius * Math.sin(rotation) };
        if (walkable(spot.x, spot.y) && [...from.room.visitors].every((peer) =>
          peer === from || peer.hidden || distance(peer.player, spot) >= 38)) return spot;
      }
    }
    return null;
  }

  function approach(request) {
    const { from, to } = request;
    let anchor;
    let route;
    function plan() {
      anchor = { x: to.player.x, y: to.player.y };
      const destination = freeSpot(from, to);
      route = destination ? findRoute(from.player, destination.x, destination.y) : [];
      return route.length > 0;
    }
    if (!plan()) {
      finish(request, 'There is no open spot nearby right now.');
      return;
    }
    const deadline = Date.now() + 8000;
    request.active = true;
    from.activeApproach = to.activeApproach = request;
    to.socket.emit('world-approach-response', { id: request.id });
    from.socket.emit('world-approach-response', { id: request.id, message: 'Accepted. Heading over…', traveling: true });

    function advance() {
      if (!available(from, to)) {
        finish(request, 'That café visit is no longer available.');
        return;
      }
      const player = from.player;
      const occupied = !route.length && [...from.room.visitors].some((peer) =>
        peer !== from && !peer.hidden && distance(player, peer.player) < 38);
      if (distance(anchor, to.player) > 20 || occupied) {
        if (Date.now() >= deadline || !plan()) {
          finish(request, 'Could not find an open spot nearby. Try again when they settle.');
          return;
        }
      }
      if (!route.length) {
        finish(request, '', true);
        return;
      }
      const [x, y] = route[0];
      const remaining = Math.hypot(x - player.x, y - player.y);
      const scale = remaining > 22 ? 22 / remaining : 1;
      player.x += (x - player.x) * scale;
      player.y += (y - player.y) * scale;
      if (scale === 1) route.shift();
      upsert(from);
      request.timer = setTimeout(advance, route.length ? 100 : 240);
    }
    advance();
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
        let number = 1;
        while (rooms.get(number)?.visitors.size >= 30) number++;
        if (!rooms.has(number)) rooms.set(number, { number, visitors: new Set() });
        const room = rooms.get(number);
        const occupied = [...room.visitors].filter((peer) => !peer.hidden);
        const [x, y] = spawns.find(([x, y]) => occupied.every((peer) => distance(peer.player, { x, y }) >= 30))
          || spawns[occupied.length % spawns.length];
        visitor = {
          socket, room, hidden: !!(socket.stealth || session.stealth),
          player: { id: socket.id, name: session.profile.username, x, y }
        };
        visitors.set(socket.id, visitor);
        room.visitors.add(visitor);
      }
      visitor.player.avatar = { preset: presets.has(data?.avatar?.preset) ? data.avatar.preset : manifest[0].id };
      visitor.player.memberId = memberId(socket);
      socket.emit('world-snapshot', {
        self: socket.id, hidden: visitor.hidden,
        room: visitor.room.number === 1 ? 'cafe' : 'cafe-' + visitor.room.number,
        players: [...visitor.room.visitors].filter((peer) => peer === visitor || !peer.hidden)
          .map((peer) => peer.player)
      });
      upsert(visitor);
      reply(ack, { ok: true });
    });

    socket.on('world-move', (data) => {
      const visitor = visitors.get(socket.id);
      const now = Date.now();
      if (!visitor || visitor.activeApproach?.from === visitor || !sessionOf(socket) || now - lastMove < 100) return;
      lastMove = now;
      const { x, y } = data || {};
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const { player } = visitor;
      if (distance(player, { x, y }) > 28) return;
      const [tx, ty] = clamp(x, y);
      if (distance(player, { x: tx, y: ty }) <= 28 && clearPath(player.x, player.y, tx, ty)) {
        Object.assign(player, { x: tx, y: ty });
        upsert(visitor);
      }
    });

    socket.on('world-chat', (data, ack) => {
      const sender = visitors.get(socket.id);
      if (enforceBan(socket)) return;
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
      for (const peer of sender.room.visitors) {
        if (!sessionOf(peer.socket) || (peer !== sender && isBlocked(socket, peer.socket))) continue;
        if (distance(peer.player, sender.player) <= 240) {
          peer.socket.emit('world-update', { chat: { id: socket.id, text: result.text } });
        }
      }
      reply(ack, { ok: true });
    });

    socket.on('world-approach-request', (data, ack) => {
      const from = visitors.get(socket.id);
      const to = visitors.get(data?.targetId);
      const invalid = 'That person is unavailable for a café visit.';
      if (enforceBan(socket) || !available(from, to)) return reply(ack, { ok: false, message: invalid });
      const session = sessionOf(socket);
      const now = Date.now();
      if (now - (cooldowns.get(session) ?? -Infinity) < 20_000) {
        return reply(ack, { ok: false, message: 'Wait 20 seconds between café requests.' });
      }
      const pending = [...approaches.values()];
      if (pending.filter((request) => request.from === from).length >= 3 ||
          pending.filter((request) => request.to === to).length >= 3 ||
          pending.some((request) => (request.from === from && request.to === to) ||
            (request.from === to && request.to === from))) {
        return reply(ack, { ok: false, message: 'Please wait for an open request to finish.' });
      }
      cooldowns.set(session, now);
      const id = randomUUID();
      const request = { id, from, to };
      request.timer = setTimeout(() => finish(request, 'The café request expired.'), 30_000);
      approaches.set(id, request);
      to.socket.emit('world-approach-request', { id, name: from.player.name });
      reply(ack, { ok: true });
    });

    socket.on('world-approach-response', (data) => {
      const request = approaches.get(data?.id);
      if (request?.to.socket !== socket || request.accepted || typeof data.accept !== 'boolean') return;
      clearTimeout(request.timer);
      if (!data.accept) finish(request, 'They declined the café visit.');
      else if (!available(request.from, request.to) || request.from.activeApproach || request.to.activeApproach) {
        finish(request, 'That café visit is no longer available.');
      } else {
        request.accepted = true;
        approach(request);
      }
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
