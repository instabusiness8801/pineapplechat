'use strict';

const layout = window.CafeLayout;
const get = (id) => document.getElementById(id);
const canvas = get('room');
const ctx = canvas.getContext('2d');
const { tile, columns, rows, furniture, blocked, clearPath, avatarPrefixes, hairColors, defaultAvatar } = layout;
const width = columns * tile;
const height = rows * tile;
const assetPath = '/world/assets/';
const avatarKey = 'pineapplechat:cafe-avatar-v1';
const status = (text) => { get('status').textContent = text; };
const narrow = matchMedia('(max-width: 620px)');
const players = new Map();
const bubbles = new Map();
const keys = new Set();
const direction = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
  arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
const background = document.createElement('canvas');
background.width = width;
background.height = height;
const hairCache = new Map();
let atlas;
let sheets;
let socket;
let bridge;
let avatar;
let self;
let hidden;
let cameraX = 0;
let route = [];
let selected;
let joystick = [0, 0];
let lastMove = 0;
let lastFrame = 0;
let pendingMove = 0;

function sprite(target, id, x, y, w, h) {
  const source = atlas[id];
  target.drawImage(sheets[source.sheet], source.x, source.y, source.w, source.h, x, y, w, h);
}

function hairLayer(style, color) {
  const key = style + color;
  if (hairCache.has(key)) return hairCache.get(key);
  const layer = document.createElement('canvas');
  layer.width = 96;
  layer.height = 128;
  const paint = layer.getContext('2d');
  sprite(paint, style, 0, 0, 96, 128);
  paint.globalCompositeOperation = 'source-atop';
  paint.globalAlpha = 0.72;
  paint.fillStyle = hairColors[color];
  paint.fillRect(0, 0, 96, 128);
  hairCache.set(key, layer);
  return layer;
}

function drawAvatar(target, appearance, x, y, scale) {
  const draw = (id) => sprite(target, id, x, y, 96 * scale, 128 * scale);
  for (const id of [appearance.skin, appearance.bottom, appearance.shoes, appearance.top, 'face-smile']) draw(id);
  if (appearance.acc !== 'accessory-cap') {
    target.drawImage(hairLayer(appearance.hair, appearance.hairColor), x, y, 96 * scale, 128 * scale);
  }
  if (appearance.acc !== 'none') draw(appearance.acc);
}

function rounded(target, x, y, w, h, radius, color) {
  target.fillStyle = color;
  target.beginPath();
  target.roundRect(x, y, w, h, radius);
  target.fill();
}

function drawRoom() {
  const paint = background.getContext('2d');
  paint.fillStyle = '#c58b5a';
  paint.fillRect(0, 0, width, height);
  for (let y = tile; y < height - tile; y += 56) {
    for (let x = tile; x < width - tile; x += 80) sprite(paint, 'floor-wood', x, y, 80, 56);
  }
  paint.fillStyle = '#402834';
  paint.fillRect(0, 0, width, tile);
  paint.fillRect(0, height - tile, width, tile);
  paint.fillRect(0, 0, tile, height);
  paint.fillRect(width - tile, 0, tile, height);
  paint.fillStyle = '#8e4b6b';
  paint.fillRect(tile, 39, width - 2 * tile, 9);
  paint.fillRect(tile, height - tile, width - 2 * tile, 5);
  for (const x of [80, 704]) {
    for (const y of [119, 403]) {
      rounded(paint, x, y, 176, 156, 20, '#8e4b6b');
      rounded(paint, x + 5, y + 5, 166, 146, 16, '#c9718f');
      rounded(paint, x + 9, y + 9, 158, 138, 14, '#9a546f');
    }
  }
  const glow = paint.createRadialGradient(width / 2, 60, 15, width / 2, 60, 180);
  glow.addColorStop(0, '#ffc92855');
  glow.addColorStop(1, '#ffc92800');
  paint.fillStyle = glow;
  paint.fillRect(0, 0, width, 240);
  sprite(paint, 'sign-neon-pineapple', width / 2 - 78, -14, 156, 109);
  for (const x of [156, 315, 645, 804]) {
    rounded(paint, x - 23, 10, 46, 19, 5, '#291e29');
    rounded(paint, x - 17, 14, 34, 10, 4, '#ffce78');
  }
}

function drawBubble(player, text, y) {
  ctx.font = '600 16px system-ui';
  const lines = [''];
  for (const character of text.replace(/\s+/g, ' ')) {
    const index = lines.length - 1;
    if (ctx.measureText(lines[index] + character).width > 206) lines.push('');
    lines[lines.length - 1] += character;
  }
  const lineWidth = Math.max(...lines.map((line) => ctx.measureText(line).width));
  const w = lineWidth + 22;
  const h = lines.length * 20 + 12;
  const x = Math.max(cameraX + 4, Math.min(cameraX + canvas.width - w - 4, player.drawX - w / 2));
  const top = Math.max(4, y - h);
  rounded(ctx, x, top, w, h, 10, '#fff9f2');
  ctx.fillStyle = '#fff9f2';
  ctx.beginPath();
  ctx.moveTo(player.drawX - 6, top + h - 1);
  ctx.lineTo(player.drawX, top + h + 6);
  ctx.lineTo(player.drawX + 6, top + h - 1);
  ctx.fill();
  ctx.fillStyle = '#30212b';
  ctx.textAlign = 'left';
  lines.forEach((line, i) => ctx.fillText(line, x + 11, top + 21 + i * 20));
}

function drawPlayer(player) {
  const x = player.drawX;
  const y = player.drawY;
  if (player.id === self) {
    ctx.strokeStyle = '#ffc928';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y, 20, 8, 0, 0, 2 * Math.PI);
    ctx.stroke();
  }
  drawAvatar(ctx, player.avatar, x - 32, y - 79, 0.65);
}

function drawLabel(player, now) {
  const x = player.drawX;
  const y = player.drawY - 80;
  const label = player.id === self ? player.name + ' · You' : player.name;
  ctx.font = '600 16px system-ui';
  const w = ctx.measureText(label).width + 16;
  rounded(ctx, x - w / 2, y - 21, w, 22, 8, '#301e2be8');
  ctx.fillStyle = player.id === self ? '#ffc928' : '#fff3e8';
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y - 5);
  const bubble = bubbles.get(player.id);
  if (bubble?.expires > now) drawBubble(player, bubble.text, y - 28);
  else bubbles.delete(player.id);
}

function updatePlayer(player) {
  const existing = players.get(player.id);
  players.set(player.id, { ...player, drawX: existing?.drawX ?? player.x, drawY: existing?.drawY ?? player.y });
  if (player.id === self) pendingMove = 0;
  if (selected?.id === player.id) selectPlayer(players.get(player.id));
}

function setChatState() {
  get('message').disabled = get('send').disabled = !self || hidden;
  status(hidden ? 'Hidden mode is on. You can walk and read nearby chat.' : '');
}

function removePlayer(id) {
  players.delete(id);
  bubbles.delete(id);
  if (selected?.id === id) selectPlayer(null);
}

function clearRoom(message) {
  self = null;
  players.clear();
  bubbles.clear();
  route = [];
  pendingMove = 0;
  selectPlayer(null);
  setChatState();
  status(message);
}

function join() {
  if (!avatar || !socket?.connected) return;
  socket.timeout(5000).emit('world-join', { avatar }, (error, result) => {
    if (error || !result?.ok) status(result?.message || 'Could not join the café.');
    else canvas.focus({ preventScroll: true });
  });
}

function findRoute(from, x, y) {
  if (!layout.walkable(x, y)) return [];
  if (clearPath(from.x, from.y, x, y)) return [[x, y]];
  const start = Math.floor(from.y / tile) * columns + Math.floor(from.x / tile);
  const end = Math.floor(y / tile) * columns + Math.floor(x / tile);
  const queue = [start];
  const parents = new Map([[start, null]]);
  for (let i = 0; i < queue.length && !parents.has(end); i++) {
    const current = queue[i];
    const cx = current % columns;
    const cy = Math.floor(current / columns);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = (cy + dy) * columns + cx + dx;
      if (!blocked(cx + dx, cy + dy) && !parents.has(next)) {
        parents.set(next, current);
        queue.push(next);
      }
    }
  }
  if (!parents.has(end)) return [];
  const points = [[x, y]];
  for (let at = end; at !== null; at = parents.get(at)) {
    points.push([(at % columns + 0.5) * tile, (Math.floor(at / columns) + 0.5) * tile]);
  }
  return points.reverse();
}

function move(me, now) {
  if (!me || now - lastMove < 115 || now < pendingMove || get('picker').open) return;
  let [dx, dy] = joystick;
  for (const key of keys) {
    dx += direction[key][0];
    dy += direction[key][1];
  }
  if (dx || dy) route = [];
  else {
    while (route.length && Math.hypot(route[0][0] - me.x, route[0][1] - me.y) < 0.01) route.shift();
    if (!route.length) return;
    dx = route[0][0] - me.x;
    dy = route[0][1] - me.y;
  }
  const distance = Math.hypot(dx, dy);
  const step = route.length ? Math.min(15, distance) : 15;
  const x = me.x + dx * step / distance;
  const y = me.y + dy * step / distance;
  const next = [[x, y], [x, me.y], [me.x, y]].find(([tx, ty]) =>
    (tx !== me.x || ty !== me.y) && clearPath(me.x, me.y, tx, ty));
  if (!next) { route = []; return; }
  lastMove = now;
  pendingMove = now + 300;
  socket.volatile.emit('world-move', { x: next[0], y: next[1] });
}

function render(now) {
  const me = players.get(self);
  move(me, now);
  const viewWidth = narrow.matches ? 510 : width;
  if (canvas.width !== viewWidth) canvas.width = viewWidth;
  cameraX = Math.max(0, Math.min(width - viewWidth, (me?.drawX ?? width / 2) - viewWidth / 2));
  ctx.setTransform(1, 0, 0, 1, -cameraX, 0);
  ctx.drawImage(background, 0, 0);
  const blend = 1 - Math.exp(-Math.min(now - lastFrame, 100) / 38);
  lastFrame = now;
  const sorted = furniture.map(([id, x, y, , h, dx, dy, w, sh]) => ({
    y: (y + h) * tile - 6, draw: () => sprite(ctx, id, x * tile + dx, y * tile + dy, w, sh)
  }));
  for (const player of players.values()) {
    player.drawX += (player.x - player.drawX) * blend;
    player.drawY += (player.y - player.drawY) * blend;
    sorted.push({ y: player.drawY, draw: () => drawPlayer(player) });
  }
  sorted.sort((a, b) => a.y - b.y).forEach(({ draw }) => draw());
  for (const player of [...players.values()].sort((a, b) => a.drawY - b.drawY)) drawLabel(player, now);
  requestAnimationFrame(render);
}

function selectPlayer(player) {
  selected = player;
  get('person').hidden = !player;
  if (player) get('person-name').textContent = player.name;
}

function loadImage(name) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = assetPath + name;
  });
}

function readPicker() {
  return { v: 1, ...Object.fromEntries(new FormData(get('customize'))) };
}

function previewAvatar() {
  const preview = get('preview').getContext('2d');
  preview.clearRect(0, 0, 96, 128);
  drawAvatar(preview, readPicker(), 0, 0, 1);
}

function setupPicker() {
  const labels = { skin: 'Skin', hair: 'Hair', hairColor: 'Hair colour', top: 'Top',
    bottom: 'Bottom', shoes: 'Shoes', acc: 'Accessory' };
  for (const [key, title] of Object.entries(labels)) {
    const label = document.createElement('label');
    label.textContent = title;
    const select = document.createElement('select');
    select.name = key;
    const prefix = avatarPrefixes[key];
    const ids = prefix ? Object.keys(atlas).filter((id) => id.startsWith(prefix)) : Object.keys(hairColors);
    if (key === 'acc') ids.unshift('none');
    for (const id of ids) {
      const name = (prefix && id.startsWith(prefix) ? id.slice(prefix.length) : id).replaceAll('-', ' ');
      select.add(new Option(name[0].toUpperCase() + name.slice(1), id));
    }
    select.value = (avatar || defaultAvatar)[key];
    label.append(select);
    get('parts').append(label);
  }
  get('picker').addEventListener('cancel', () => { if (!avatar) bridge.close(); });
  get('customize').addEventListener('change', previewAvatar);
  get('customize').addEventListener('submit', (event) => {
    event.preventDefault();
    avatar = readPicker();
    try { localStorage.setItem(avatarKey, JSON.stringify(avatar)); } catch {}
    get('picker').close();
    get('save').textContent = 'Save avatar';
    join();
  });
  get('avatar').disabled = false;
  get('avatar').onclick = () => {
    previewAvatar();
    get('picker').showModal();
  };
}

function setupControls() {
  canvas.addEventListener('pointerdown', (event) => {
    const me = players.get(self);
    if (!me) return;
    const bounds = canvas.getBoundingClientRect();
    const x = cameraX + (event.clientX - bounds.left) * canvas.width / bounds.width;
    const y = (event.clientY - bounds.top) * canvas.height / bounds.height;
    const other = [...players.values()].filter((player) => player.id !== self &&
      Math.abs(player.drawX - x) < 22 && y > player.drawY - 77 && y < player.drawY + 5)
      .sort((a, b) => b.drawY - a.drawY)[0];
    selectPlayer(other);
    route = other ? [] : findRoute(me, x, y);
  });
  get('dismiss').onclick = () => selectPlayer(null);
  get('private').onclick = () => { if (selected) bridge.openChat(selected); };
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (!Object.hasOwn(direction, key) || event.target.matches?.('input, select') || get('picker').open) return;
    event.preventDefault();
    keys.add(key);
  });
  window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !get('picker').open) bridge.close();
  });
  window.addEventListener('blur', () => { keys.clear(); joystick = [0, 0]; get('knob').style.transform = ''; });
  const stick = get('stick');
  function steer(event) {
    const rect = stick.getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2;
    const y = event.clientY - rect.top - rect.height / 2;
    const distance = Math.hypot(x, y);
    const factor = distance ? Math.min(25 / distance, 1) : 0;
    joystick = distance > 6 ? [x * factor / 25, y * factor / 25] : [0, 0];
    get('knob').style.transform = `translate(${x * factor}px, ${y * factor}px)`;
  }
  stick.onpointerdown = (event) => { event.preventDefault(); stick.setPointerCapture(event.pointerId); steer(event); };
  stick.onpointermove = (event) => { if (stick.hasPointerCapture(event.pointerId)) steer(event); };
  stick.onlostpointercapture = () => { joystick = [0, 0]; get('knob').style.transform = ''; };
  get('chat').onsubmit = (event) => {
    event.preventDefault();
    const input = get('message');
    const text = input.value.trim();
    if (!text || !self || hidden) return;
    socket.timeout(5000).emit('world-chat', { text }, (error, reply) => {
      if (error || !reply?.ok) status(reply?.message || 'Message could not be sent.');
      else {
        if (input.value.trim() === text) input.value = '';
        setChatState();
      }
    });
  };
}

async function start() {
  const response = await fetch(assetPath + 'atlas.json');
  if (!response.ok) throw new Error('Could not load atlas');
  atlas = await response.json();
  const names = [...new Set(Object.values(atlas).map(({ sheet }) => sheet))];
  sheets = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await loadImage(name)])));
  drawRoom();
  requestAnimationFrame(render);
  bridge = window.parent !== window ? window.parent.cafeLobby : null;
  socket = bridge?.socket;
  if (!socket) { status('Enter PineappleChat first, then open Café Lobby.'); return; }

  const handlers = {
    'world-snapshot': (data) => {
      self = data.self;
      hidden = data.hidden;
      const present = new Set(data.players.map((player) => player.id));
      for (const id of players.keys()) if (!present.has(id)) removePlayer(id);
      data.players.forEach(updatePlayer);
      setChatState();
    },
    'world-update': (data) => {
      if (data.closed) clearRoom('Enter chat to rejoin the café.');
      if (typeof data.hidden === 'boolean') { hidden = data.hidden; setChatState(); }
      if (data.left && data.left !== self) removePlayer(data.left);
      if (data.player) updatePlayer(data.player);
      if (data.chat) bubbles.set(data.chat.id, { text: data.chat.text, expires: performance.now() + 6000 });
    },
    'disconnect': () => clearRoom('Reconnecting to chat…'),
    'profile-accepted': join
  };
  for (const [event, handler] of Object.entries(handlers)) socket.on(event, handler);
  window.addEventListener('pagehide', () => {
    for (const [event, handler] of Object.entries(handlers)) socket.off(event, handler);
  }, { once: true });
  get('back').onclick = (event) => { event.preventDefault(); bridge.close(); };

  try {
    const saved = localStorage.getItem(avatarKey);
    if (saved) avatar = layout.validateAvatar(JSON.parse(saved), atlas);
  } catch {}
  setupControls();
  setupPicker();
  if (avatar) { get('save').textContent = 'Save avatar'; join(); }
  else get('avatar').click();
}

start().catch(() => status('The café could not load. Return to chat and try again.'));
