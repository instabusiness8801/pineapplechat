(function () {
  'use strict';

  const tile = 48;
  const columns = 20;
  const rows = 14;
  // Tile footprint, followed by the sprite's draw rectangle relative to it.
  const furniture = [
    ['sofa-three-seat', 2, 3, 3, 1, -3, -52, 150, 105],
    ['table-round', 3, 5, 1, 1, -37, -40, 122, 85],
    ['plant-broadleaf', 1, 3, 1, 1, -29, -47, 101, 71],
    ['lamp-floor', 5, 3, 1, 1, -36, -46, 120, 84],
    ['sofa-loveseat', 15, 3, 3, 1, -3, -52, 150, 105],
    ['table-square', 16, 5, 1, 1, -33, -37, 114, 80],
    ['plant-snake', 18, 3, 1, 1, -29, -47, 101, 71],
    ['plant-broadleaf', 2, 10, 1, 1, -29, -47, 101, 71],
    ['sofa-three-seat', 3, 11, 3, 1, -3, -52, 150, 105],
    ['table-round', 4, 9, 1, 1, -37, -40, 122, 85],
    ['bar-counter', 8, 10, 4, 2, -13, -35, 218, 153],
    ['lamp-floor', 14, 10, 1, 1, -36, -46, 120, 84],
    ['sofa-loveseat', 15, 11, 3, 1, -3, -52, 150, 105],
    ['table-square', 16, 9, 1, 1, -33, -37, 114, 80],
    ['plant-snake', 18, 11, 1, 1, -29, -47, 101, 71]
  ];
  const blocked = (x, y) => x < 1 || y < 1 || x >= columns - 1 || y >= rows - 1 ||
    furniture.some(([, left, top, width, height]) =>
      x >= left && y >= top && x < left + width && y < top + height);

  function walkable(x, y) {
    return !blocked(Math.floor(x / tile), Math.floor(y / tile));
  }

  function clearPath(x, y, toX, toY) {
    const steps = Math.max(1, Math.ceil(Math.hypot(toX - x, toY - y)));
    for (let i = 1; i <= steps; i++) {
      if (!walkable(x + (toX - x) * i / steps, y + (toY - y) * i / steps)) return false;
    }
    return true;
  }

  const avatarPrefixes = {
    skin: 'body-', hair: 'hair-', top: 'top-', bottom: 'pants-',
    shoes: 'shoes-', acc: 'accessory-'
  };
  const hairColors = {
    espresso: '#422b30', chestnut: '#824930', honey: '#c38a4e',
    midnight: '#242333', silver: '#9e8d98'
  };
  const defaultAvatar = {
    v: 1, skin: 'body-sand', hair: 'hair-side-part', hairColor: 'espresso',
    top: 'top-tee', bottom: 'pants-denim', shoes: 'shoes-sneakers', acc: 'none'
  };

  function validateAvatar(avatar, atlas) {
    if (!avatar || avatar.v !== 1 || typeof avatar.hairColor !== 'string' ||
        !Object.hasOwn(hairColors, avatar.hairColor)) return defaultAvatar;
    for (const [field, prefix] of Object.entries(avatarPrefixes)) {
      const id = avatar[field];
      if (field === 'acc' && id === 'none') continue;
      if (typeof id !== 'string' || !id.startsWith(prefix) ||
          !Object.hasOwn(atlas, id) || atlas[id].sheet !== 'avatar-parts.png') return defaultAvatar;
    }
    return Object.fromEntries(Object.keys(defaultAvatar).map((key) => [key, avatar[key]]));
  }

  const layout = { tile, columns, rows, furniture, blocked, walkable, clearPath,
    avatarPrefixes, hairColors, defaultAvatar, validateAvatar };
  if (typeof module !== 'undefined' && module.exports) module.exports = layout;
  else window.CafeLayout = layout;
}());
