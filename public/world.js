'use strict';

const { width, height, findRoute, clearPath, clamp } = window.CafeLayout;
const get = (id) => document.getElementById(id);
const canvas = get('room');
const ctx = canvas.getContext('2d', { alpha: false });
const assets = '/world/assets/v2/';
const avatarKey = 'pineapplechat:cafe-avatar-v2';
const legacyAvatarKey = 'pineapplechat:cafe-avatar-v1';
const status = (text) => { get('status').textContent = text; };
const narrow = matchMedia('(max-width: 620px), (orientation: portrait) and (max-width: 900px)');
const players = new Map();
const bubbles = new Map();
const keys = new Set();
const toasts = new Map();
const rows = new Map();
const direction = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
  arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
const offsets = [[0, 0]];
for (const [radius, slots] of [[33, 6], [48, 12], [64, 18]]) {
  for (let slot = 0; slot < slots; slot++) {
    const angle = slot * 2 * Math.PI / slots;
    offsets.push([Math.cos(angle) * radius, Math.sin(angle) * radius * 0.67]);
  }
}
const labelFont = '650 13px system-ui';
const bubbleFont = '600 14px system-ui';
let background;
let presets;
let socket;
let bridge;
let avatar;
let self;
let hidden;
let selected;
let traveling = false;
let route = [];
let joystick = [0, 0];
let lastMove = 0;
let lastFrame = 0;
let pendingMove = 0;
let cameraX = 0;
let cameraY = 0;
let viewport;
let crowdDirty = true;
let nextPeopleRefresh = 0;

function rounded(x, y, w, h, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

function drawBubble(player, bubble, above, viewLeft, viewRight) {
  ctx.font = bubbleFont;
  if (!bubble.lines) {
    bubble.lines = [''];
    for (const character of bubble.text.replace(/\s+/g, ' ')) {
      const index = bubble.lines.length - 1;
      if (ctx.measureText(bubble.lines[index] + character).width > 190) bubble.lines.push('');
      bubble.lines[bubble.lines.length - 1] += character;
    }
    bubble.width = Math.max(...bubble.lines.map((line) => ctx.measureText(line).width)) + 22;
  }
  const w = bubble.width;
  const h = bubble.lines.length * 17 + 12;
  const x = Math.max(viewLeft + 4, Math.min(viewRight - w - 4, player.paintX - w / 2));
  const y = Math.max(cameraY + 4, above - h - 8);
  rounded(x, y, w, h, 9, '#fff5e8');
  const tail = Math.max(x + 8, Math.min(x + w - 8, player.paintX));
  ctx.beginPath();
  ctx.moveTo(tail - 5, y + h - 1);
  ctx.lineTo(tail, y + h + 5);
  ctx.lineTo(tail + 5, y + h - 1);
  ctx.fill();
  ctx.fillStyle = '#30212b';
  ctx.textAlign = 'left';
  bubble.lines.forEach((line, i) => ctx.fillText(line, x + 11, y + 18 + i * 17));
}

function drawPlayer(player, now) {
  const x = player.paintX;
  const y = player.paintY;
  const image = presets.get(player.avatar.preset).image;
  // Sofa and chair baselines in the painting put the rear and front rows at 85% and 115%.
  const depth = Math.max(-1, Math.min(1, (y - 285) / 150));
  const tall = height * 0.33 * (1 + depth * 0.15);
  const wide = tall * image.naturalWidth / image.naturalHeight;
  const moving = Math.hypot(player.x - player.drawX, player.y - player.drawY) > 0.7;
  const bob = moving ? Math.sin(now / 63) * 1.2 : 0;
  player.bounds = { x, y, wide, tall };

  ctx.beginPath();
  ctx.ellipse(x, y, tall * 0.18, tall * 0.052, 0, 0, 2 * Math.PI);
  ctx.fillStyle = '#24131955';
  ctx.fill();
  if (player.id === self) {
    ctx.strokeStyle = '#ffc96abb';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(player.facing, 1);
  ctx.drawImage(image, -wide / 2, -tall, wide, tall);
  ctx.restore();
}

function drawLabels(sorted, me, now) {
  const drawn = sorted.map(({ bounds: { x, y, tall, wide } }) => ({
    left: x - wide * 0.26, right: x + wide * 0.26,
    top: y - tall, bottom: y - tall + 20
  }));
  const labels = [];
  const { viewWidth, viewHeight } = viewport;
  const upper = cameraY + 3;
  const lower = cameraY + viewHeight - 24;
  const priority = (player) => player.id === self || player.id === selected ? 2 :
    Number(bubbles.get(player.id)?.expires > now);
  for (const player of [...sorted].sort((a, b) => priority(b) - priority(a))) {
    const { x, y, tall } = player.bounds;
    if (x < cameraX - 12 || x > cameraX + viewWidth + 12 ||
        y < cameraY || y - tall > cameraY + viewHeight) continue;
    const bubble = bubbles.get(player.id);
    if (bubble && bubble.expires <= now) bubbles.delete(player.id);
    const speaking = bubble?.expires > now;
    if (narrow.matches && me && player !== me && player.id !== selected && !speaking &&
        Math.hypot(player.x - me.x, player.y - me.y) > 125) continue;
    ctx.font = labelFont;
    const label = player.id === self ? player.name + ' · You' : player.name;
    const w = Math.min(viewWidth - 6, 234, ctx.measureText(label).width + 14);
    const head = Math.max(upper, Math.min(lower, y - tall - 26));
    let position;
    for (const shift of [0, -38, 38, -76, 76, -114, 114]) {
      const left = Math.max(cameraX + 3, Math.min(cameraX + viewWidth - w - 3, x - w / 2 + shift));
      const overlaps = (top) => drawn.some((rect) => left < rect.right && left + w > rect.left &&
        top < rect.bottom && top + 21 > rect.top);
      let top = head;
      while (top >= upper && overlaps(top)) top -= 23;
      if (top < upper) {
        top = head + 23;
        while (top <= lower && overlaps(top)) top += 23;
      }
      if (top >= upper && top <= lower &&
          (!position || Math.abs(top - head) < Math.abs(position.top - head))) position = { left, top };
      if (top === head) break;
    }
    if (!position) continue;
    const { left, top } = position;
    drawn.push({ left, right: left + w, top, bottom: top + 21 });
    labels.push({ left, top, w, label, own: player.id === self });
    if (speaking) drawBubble(player, bubble, top, cameraX, cameraX + viewWidth);
  }
  ctx.font = labelFont;
  for (const { left, top, w, label, own } of labels) {
    rounded(left, top, w, 20, 7, '#281b25ea');
    ctx.fillStyle = own ? '#ffc96a' : '#fff4e8';
    ctx.textAlign = 'center';
    ctx.fillText(label, left + w / 2, top + 14, w - 8);
  }
}

function spreadCrowd() {
  const placed = [];
  for (const player of [...players.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    const crowd = placed.filter((peer) => Math.hypot(peer.x - player.x, peer.y - player.y) < 75);
    let best = -Infinity;
    let offset = offsets[0];
    for (const [dx, dy] of offsets) {
      if (!crowd.length) break;
      const [x, y] = clamp(player.x + dx, player.y + dy);
      let closest = 48 ** 2;
      for (const peer of crowd) {
        const xGap = x - peer.x - peer.offset[0];
        const yGap = y - peer.y - peer.offset[1];
        closest = Math.min(closest, xGap * xGap + yGap * yGap);
      }
      const score = Math.sqrt(closest) - Math.hypot(dx, dy) * 0.09;
      if (score > best) { best = score; offset = [x - player.x, y - player.y]; }
    }
    player.offset = offset;
    placed.push(player);
  }
  crowdDirty = false;
}

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const scale = narrow.matches ? Math.max(w / width, h / height) : Math.min(w / width, h / height);
  const viewWidth = Math.min(width, w / scale);
  const viewHeight = Math.min(height, h / scale);
  viewport = { scale: scale * dpr, viewWidth, viewHeight,
    left: (w - viewWidth * scale) / 2 * dpr, top: (h - viewHeight * scale) / 2 * dpr };
}

function render(now) {
  const me = players.get(self);
  move(me, now);
  if (crowdDirty) spreadCrowd();
  const blend = 1 - Math.exp(-Math.min(now - lastFrame, 100) / 56);
  lastFrame = now;
  for (const player of players.values()) {
    player.drawX += (player.x - player.drawX) * blend;
    player.drawY += (player.y - player.drawY) * blend;
    player.spreadX += (player.offset[0] - player.spreadX) * blend;
    player.spreadY += (player.offset[1] - player.spreadY) * blend;
    [player.paintX, player.paintY] = clamp(player.drawX + player.spreadX, player.drawY + player.spreadY);
  }
  if (viewport) {
    const { scale, viewWidth, viewHeight, left, top } = viewport;
    cameraX = Math.max(0, Math.min(width - viewWidth, (me?.drawX ?? width / 2) - viewWidth / 2));
    // Follow around the middle of the sprite so there is room above its feet for its label.
    const focusY = me ? me.drawY - height * 0.165 : height / 2;
    cameraY = Math.max(0, Math.min(height - viewHeight, focusY - viewHeight / 2));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#120e13';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, viewWidth * scale, viewHeight * scale);
    ctx.clip();
    ctx.setTransform(scale, 0, 0, scale, left - cameraX * scale, top - cameraY * scale);
    ctx.drawImage(background, 0, 0, width, height);
    const sorted = [...players.values()].sort((a, b) => a.paintY - b.paintY);
    sorted.forEach((player) => drawPlayer(player, now));
    drawLabels(sorted, me, now);
    ctx.restore();
  }
  if (now >= nextPeopleRefresh) {
    nextPeopleRefresh = now + 350;
    if (!get('people').hidden) syncPeople();
    const unread = bridge.unread?.() || 0;
    get('unread').hidden = !unread;
    get('unread').textContent = unread > 99 ? '99+' : unread;
  }
  requestAnimationFrame(render);
}

function updatePlayer(player) {
  const existing = players.get(player.id);
  if (existing) {
    if (Math.abs(player.x - existing.x) > 0.2) existing.facing = player.x < existing.x ? -1 : 1;
    if (player.x !== existing.x || player.y !== existing.y) crowdDirty = true;
    Object.assign(existing, player);
  } else {
    players.set(player.id, { ...player, drawX: player.x, drawY: player.y, facing: 1,
      spreadX: 0, spreadY: 0, offset: offsets[0] });
    crowdDirty = true;
    syncPresence();
  }
  if (player.id === self) pendingMove = 0;
  if (selected === player.id) selectPlayer(player.id);
}

function syncPresence() {
  const count = players.size - Number(hidden && players.has(self));
  get('presence').textContent = count + ' online in this room';
}

function setChatState() {
  get('message').disabled = get('send').disabled = !self || hidden;
  get('approach').disabled = !!hidden || traveling;
  syncPresence();
  status(hidden ? 'Hidden mode is on. You can walk and read nearby chat.' : '');
}

function removePlayer(id) {
  players.delete(id);
  bubbles.delete(id);
  rows.get(id)?.row.remove();
  rows.delete(id);
  if (selected === id) selectPlayer(null);
  crowdDirty = true;
  syncPresence();
}

function clearRoom(message) {
  for (const id of players.keys()) removePlayer(id);
  for (const id of toasts.keys()) dismissToast(id);
  self = null;
  route = [];
  traveling = false;
  pendingMove = 0;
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

function move(me, now) {
  if (!me || traveling || now - lastMove < 115 || now < pendingMove || get('picker').open) return;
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
  const step = route.length ? Math.min(16, distance) : 16;
  const x = me.x + dx * step / distance;
  const y = me.y + dy * step / distance;
  const next = [clamp(x, y), clamp(x, me.y), clamp(me.x, y)].find(([tx, ty]) =>
    Math.hypot(tx - me.x, ty - me.y) > 0.001 && clearPath(me.x, me.y, tx, ty));
  if (!next) { route = []; return; }
  lastMove = now;
  pendingMove = now + 300;
  socket.volatile.emit('world-move', { x: next[0], y: next[1] });
}

function selectPlayer(id) {
  const player = players.get(id);
  selected = player ? id : null;
  get('person').hidden = !player;
  if (!player) return;
  get('person-name').textContent = player.name;
  get('person-avatar').src = presets.get(player.avatar.preset).srcSmall;
}

function togglePeople(open) {
  get('people').hidden = !open;
  get('people-tab').setAttribute('aria-expanded', String(open));
  get('lobby-tab').toggleAttribute('aria-current', !open);
  if (!open) get('lobby-tab').setAttribute('aria-current', 'page');
  if (open) syncPeople();
}

function syncPeople() {
  const list = get('people-list');
  const me = players.get(self);
  for (const player of players.values()) {
    if (player === me) continue;
    if (!rows.has(player.id)) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'person-row';
      const picture = new Image();
      picture.className = 'portrait';
      picture.alt = '';
      const text = document.createElement('span');
      const name = document.createElement('strong');
      const hint = document.createElement('small');
      text.append(name, hint);
      row.append(picture, text);
      row.onclick = () => {
        selectPlayer(player.id);
        if (narrow.matches) {
          togglePeople(false);
          get('dismiss').focus();
        }
      };
      list.append(row);
      rows.set(player.id, { row, picture, name, hint });
    }
    const { picture, name, hint } = rows.get(player.id);
    const source = presets.get(player.avatar.preset).srcSmall;
    if (picture.getAttribute('src') !== source) picture.src = source;
    if (name.textContent !== player.name) name.textContent = player.name;
    const distance = me ? Math.hypot(player.x - me.x, player.y - me.y) : Infinity;
    const label = distance < 60 ? 'Close by' : distance <= 240 ? 'Nearby' : 'Across the room';
    if (hint.textContent !== label) hint.textContent = label;
  }
  const empty = list.querySelector('p');
  if (rows.size) empty?.remove();
  else if (!empty) {
    const message = document.createElement('p');
    message.textContent = 'No other people in this room yet.';
    list.append(message);
  }
}

function loadImage(source) {
  const image = new Image();
  image.src = source;
  return image.decode().then(() => image);
}

function setupPicker() {
  for (const preset of presets.values()) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'preset';
    radio.value = preset.id;
    radio.setAttribute('aria-label', preset.label);
    const picture = new Image();
    picture.src = preset.srcSmall;
    picture.alt = '';
    label.title = preset.label;
    label.append(radio, picture);
    get('presets').append(label);
  }
  get('picker').addEventListener('cancel', () => { if (!avatar) bridge.close(); });
  get('customize').addEventListener('submit', (event) => {
    event.preventDefault();
    avatar = { preset: new FormData(get('customize')).get('preset') };
    try { localStorage.setItem(avatarKey, JSON.stringify(avatar)); } catch {}
    get('picker').close();
    get('save').textContent = 'Save avatar';
    join();
  });
  get('avatar').disabled = false;
  get('avatar').onclick = () => {
    get('customize').elements.preset.value = avatar?.preset || presets.keys().next().value;
    get('picker').showModal();
  };
}

function dismissToast(id) {
  toasts.get(id)?.remove();
  toasts.delete(id);
}

function showRequest({ id, name }) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  const prompt = document.createElement('p');
  prompt.textContent = name + ' wants to come over to chat';
  const actions = document.createElement('div');
  actions.className = 'actions';
  for (const [label, accept] of [['Accept', true], ['Decline', false]]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (accept) button.className = 'primary';
    button.onclick = () => {
      socket.emit('world-approach-response', { id, accept });
      dismissToast(id);
    };
    actions.append(button);
  }
  toast.append(prompt, actions);
  toasts.set(id, toast);
  get('requests').append(toast);
}

function setupControls() {
  canvas.addEventListener('pointerdown', (event) => {
    const me = players.get(self);
    if (!me || !viewport) return;
    const bounds = canvas.getBoundingClientRect();
    const { left, top, scale, viewWidth, viewHeight } = viewport;
    const x = cameraX + ((event.clientX - bounds.left) * canvas.width / bounds.width - left) / scale;
    const y = cameraY + ((event.clientY - bounds.top) * canvas.height / bounds.height - top) / scale;
    if (x < cameraX || x > cameraX + viewWidth || y < cameraY || y > cameraY + viewHeight) return;
    const other = [...players.values()].filter((player) => {
      const box = player.bounds;
      return player !== me && box && Math.abs(box.x - x) < Math.max(12, box.wide * 0.35) &&
        y > box.y - box.tall && y < box.y + 5;
    }).sort((a, b) => b.paintY - a.paintY)[0];
    selectPlayer(other?.id);
    route = other || traveling ? [] : findRoute(me, x, y);
  });
  get('dismiss').onclick = () => selectPlayer(null);
  get('people-tab').onclick = () => togglePeople(get('people').hidden);
  get('people-close').onclick = () => { togglePeople(false); get('people-tab').focus(); };
  get('lobby-tab').onclick = () => { togglePeople(false); selectPlayer(null); canvas.focus(); };
  get('private').onclick = () => { if (selected) bridge.openChat(players.get(selected)); };
  get('approach').onclick = () => {
    if (!selected || hidden || traveling) return;
    socket.timeout(5000).emit('world-approach-request', { targetId: selected }, (error, result) => {
      status(result?.message || (error ? 'Could not send the café request.' : 'Request sent.'));
    });
  };
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (key === 'escape' && !get('picker').open) {
      if (selected) selectPlayer(null);
      else if (!get('people').hidden) togglePeople(false);
      else bridge.close();
    }
    if (!Object.hasOwn(direction, key) || event.target.matches?.('input, button, a') || get('picker').open) return;
    event.preventDefault();
    keys.add(key);
  });
  window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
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
  bridge = window.parent !== window ? window.parent.cafeLobby : null;
  socket = bridge?.socket;
  if (!socket) { status('Enter PineappleChat first, then open Social Café.'); return; }
  get('back').onclick = (event) => { event.preventDefault(); bridge.close(); };

  const [scene, manifest] = await Promise.all([
    loadImage(assets + 'cafe-bg.webp').catch(() => loadImage(assets + 'cafe-bg.jpg')),
    fetch(assets + 'avatars/manifest.json').then((response) => {
      if (!response.ok) throw new Error('Could not load café avatars');
      return response.json();
    })
  ]);
  background = scene;
  const images = await Promise.all(manifest.map(async (entry) => ({
    ...entry, image: await loadImage(entry.src).catch(() => loadImage(entry.srcSmall))
  })));
  presets = new Map(images.map((entry) => [entry.id, entry]));
  const handlers = {
    'world-snapshot': (data) => {
      self = data.self;
      hidden = data.hidden;
      get('room-name').textContent = data.room;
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
    'world-approach-request': showRequest,
    'world-approach-response': (data) => {
      dismissToast(data.id);
      if (typeof data.traveling === 'boolean') {
        traveling = data.traveling;
        route = [];
        get('approach').disabled = !!hidden || traveling;
      }
      if (data.message) status(data.message);
    },
    disconnect: () => clearRoom('Reconnecting to chat…'),
    'profile-accepted': join
  };
  for (const [event, handler] of Object.entries(handlers)) socket.on(event, handler);
  window.addEventListener('pagehide', () => {
    for (const [event, handler] of Object.entries(handlers)) socket.off(event, handler);
  }, { once: true });

  try {
    const saved = localStorage.getItem(avatarKey) || localStorage.getItem(legacyAvatarKey);
    if (saved) {
      const preset = JSON.parse(saved)?.preset;
      avatar = { preset: presets.has(preset) ? preset : presets.keys().next().value };
      localStorage.setItem(avatarKey, JSON.stringify(avatar));
    }
  } catch {}
  setupControls();
  setupPicker();
  new ResizeObserver(resize).observe(canvas);
  resize();
  requestAnimationFrame(render);
  if (avatar) { get('save').textContent = 'Save avatar'; join(); }
  else get('avatar').click();
}

start().catch(() => status('The café could not load. Return to chat and try again.'));
