import { world, BlockPermutation } from "@minecraft/server";

const MARKER_TAG = "apoc_shelter_module";
const REGISTRY_KEY = "apoc_construction_registry_v1";

function readRegistry() {
  try {
    const raw = world.getDynamicProperty(REGISTRY_KEY);
    const parsed = typeof raw === "string" ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(v => v && typeof v.x === "number" && typeof v.z === "number") : [];
  } catch { return []; }
}
function saveRegistry(entries) {
  try { world.setDynamicProperty(REGISTRY_KEY, JSON.stringify(entries.slice(-500))); } catch {}
}
function registryHasNearby(dimensionId, center) {
  return readRegistry().some(entry => {
    if (entry.dimension !== dimensionId) return false;
    const dx = entry.x - center.x, dz = entry.z - center.z;
    return dx * dx + dz * dz < 64;
  });
}
function registerModule(dimensionId, center, type) {
  const entries = readRegistry();
  entries.push({ dimension: dimensionId, x: center.x, y: center.y, z: center.z, type });
  saveRegistry(entries);
}
const MODULES = {
  "minecraft:compass": {
    key: "shelter",
    name: "жилой блок",
    cost: [["minecraft:iron_block", 8], ["minecraft:spruce_planks", 32], ["minecraft:glass", 8]]
  },
  "minecraft:book": {
    key: "storage",
    name: "склад",
    cost: [["minecraft:chest", 4], ["minecraft:spruce_planks", 32]]
  },
  "minecraft:clock": {
    key: "workshop",
    name: "мастерская",
    cost: [["minecraft:crafting_table", 1], ["minecraft:furnace", 1], ["minecraft:iron_ingot", 16], ["minecraft:spruce_planks", 24]]
  },
  "minecraft:map": {
    key: "farm",
    name: "ферма",
    cost: [["minecraft:composter", 1], ["minecraft:wheat_seeds", 16], ["minecraft:dirt", 16]]
  }
};

function inventoryOf(player) {
  return player.getComponent("minecraft:inventory")?.container;
}
function countItems(inv, typeId) {
  let total = 0;
  for (let i = 0; i < inv.size; i++) {
    const stack = inv.getItem(i);
    if (stack?.typeId === typeId) total += stack.amount;
  }
  return total;
}
function hasCost(inv, cost) {
  return cost.every(([id, amount]) => countItems(inv, id) >= amount);
}
function consumeCost(inv, cost) {
  if (!hasCost(inv, cost)) return false;
  for (const [id, amount] of cost) {
    let left = amount;
    for (let i = 0; i < inv.size && left > 0; i++) {
      const stack = inv.getItem(i);
      if (!stack || stack.typeId !== id) continue;
      const take = Math.min(left, stack.amount);
      if (take === stack.amount) inv.setItem(i, undefined);
      else {
        stack.amount -= take;
        inv.setItem(i, stack);
      }
      left -= take;
    }
  }
  return true;
}
function markerNearby(dim, center) {
  return dim.getEntities({ location: center, maxDistance: 8, tags: [MARKER_TAG] }).length > 0;
}
function snapshotArea(dim, base) {
  const snapshot = [];
  for (let dx = 0; dx < 7; dx++) {
    for (let dy = 1; dy <= 5; dy++) {
      for (let dz = 0; dz < 7; dz++) {
        const block = dim.getBlock({ x: base.x + dx, y: base.y + dy, z: base.z + dz });
        if (!block) throw new Error("Construction area is not loaded");
        snapshot.push({ x: base.x + dx, y: base.y + dy, z: base.z + dz, permutation: block.permutation });
      }
    }
  }
  return snapshot;
}
function restoreArea(dim, snapshot) {
  for (const entry of snapshot) {
    try {
      const block = dim.getBlock({ x: entry.x, y: entry.y, z: entry.z });
      if (block) block.setPermutation(entry.permutation);
    } catch {}
  }
}
function areaIsClear(dim, base) {
  for (let dx = -1; dx <= 7; dx++) {
    for (let dz = -1; dz <= 7; dz++) {
      for (let dy = 1; dy <= 5; dy++) {
        const block = dim.getBlock({ x: base.x + dx, y: base.y + dy, z: base.z + dz });
        if (!block) return false;
        if (!block.isAir && block.typeId !== "minecraft:short_grass" &&
            block.typeId !== "minecraft:tall_grass" && block.typeId !== "minecraft:snow") return false;
      }
    }
  }
  return true;
}
function buildShell(dim, base, wall = "minecraft:spruce_planks") {
  const put = (dx, dy, dz, type) => {
    const block = dim.getBlock({ x: base.x + dx, y: base.y + dy, z: base.z + dz });
    if (block) block.setType(type);
  };
  for (let dx = 0; dx < 7; dx++) for (let dz = 0; dz < 7; dz++) {
    put(dx, 1, dz, "minecraft:spruce_planks");
    put(dx, 5, dz, "minecraft:dark_oak_planks");
  }
  for (let dy = 2; dy <= 4; dy++) {
    for (let i = 0; i < 7; i++) {
      if (!(i === 3 && dy <= 3)) put(i, dy, 0, wall);
      put(i, dy, 6, wall);
      put(0, dy, i, wall);
      put(6, dy, i, wall);
    }
  }
  put(0, 3, 3, "minecraft:glass");
  put(6, 3, 3, "minecraft:glass");
  put(3, 2, 0, "minecraft:air");
  put(3, 3, 0, "minecraft:air");
  return put;
}
function placeBed(dim, x, y, z) {
  const foot=dim.getBlock({x,y,z});
  const head=dim.getBlock({x,y,z:z+1});
  if(!foot||!head) throw new Error("Bed location is unavailable");
  foot.setPermutation(BlockPermutation.resolve("minecraft:bed",{
    direction:0,head_piece_bit:false,occupied_bit:false
  }));
  head.setPermutation(BlockPermutation.resolve("minecraft:bed",{
    direction:0,head_piece_bit:true,occupied_bit:false
  }));
}
function buildModule(player, base, type) {
  const dim = player.dimension;
  const put = buildShell(dim, base);
  if (type === "shelter") {
    placeBed(dim, base.x + 1, base.y + 2, base.z + 1);
    put(5, 2, 1, "minecraft:chest");
    put(1, 2, 5, "minecraft:crafting_table");
    put(5, 2, 5, "minecraft:lantern");
  } else if (type === "storage") {
    put(1, 2, 1, "minecraft:barrel");
    put(3, 2, 1, "minecraft:chest");
    put(5, 2, 1, "minecraft:barrel");
    put(1, 2, 5, "minecraft:chest");
    put(3, 2, 5, "minecraft:chest");
    put(5, 2, 5, "minecraft:chest");
    put(3, 2, 3, "minecraft:lantern");
  } else if (type === "workshop") {
    put(1, 2, 1, "minecraft:crafting_table");
    put(3, 2, 1, "minecraft:furnace");
    put(5, 2, 1, "minecraft:anvil");
    put(1, 2, 5, "minecraft:smithing_table");
    put(5, 2, 5, "minecraft:grindstone");
    put(3, 2, 5, "minecraft:lantern");
  } else if (type === "farm") {
    put(1, 2, 1, "minecraft:composter");
    put(5, 2, 1, "minecraft:barrel");
    for (let dx = 1; dx <= 5; dx++) {
      for (let dz = 2; dz <= 4; dz++) {
        const soil = dim.getBlock({ x: base.x + dx, y: base.y + 1, z: base.z + dz });
        if (soil) soil.setType("minecraft:farmland");
        const crop = dim.getBlock({ x: base.x + dx, y: base.y + 2, z: base.z + dz });
        if (crop) crop.setType("minecraft:wheat");
      }
    }
    put(3, 1, 5, "minecraft:water");
  }
  player.sendMessage("§a[СТРОИТЕЛЬСТВО] §fПостроен модуль: " + MODULES[Object.keys(MODULES).find(k => MODULES[k].key === type)].name + ".");
}
world.afterEvents.itemUseOn.subscribe(({ source, itemStack, block }) => {
  if (!source || source.typeId !== "minecraft:player" || !itemStack || !block) return;
  const module = MODULES[itemStack.typeId];
  if (!module) return;
  // These interactions belong to the campaign radio/archive, not construction.
  if (block.typeId === "minecraft:jukebox" || block.typeId === "minecraft:lectern") return;
  try {
    const base = {
      x: Math.floor(block.location.x),
      y: Math.floor(block.location.y),
      z: Math.floor(block.location.z)
    };
    const center = { x: base.x + 3.5, y: base.y + 2, z: base.z + 3.5 };
    if (registryHasNearby(source.dimension.id, center) || markerNearby(source.dimension, center)) {
      source.sendMessage("§e[СТРОИТЕЛЬСТВО] §fЗдесь уже есть модуль. Отойди минимум на 8 блоков.");
      return;
    }
    if (!areaIsClear(source.dimension, base)) {
      source.sendMessage("§e[СТРОИТЕЛЬСТВО] §fНужно ровное свободное место 9×9 и высотой 5 блоков.");
      return;
    }
    const inv = inventoryOf(source);
    if (!inv || !hasCost(inv, module.cost)) {
      source.sendMessage("§e[СТРОИТЕЛЬСТВО] §fНе хватает материалов для модуля «" + module.name + "».");
      source.sendMessage("§7Ресурсы: " + module.cost.map(([id, n]) => n + " × " + id.replace("minecraft:", "")).join(", "));
      return;
    }
    // Snapshot the complete footprint so a failed placement can be rolled back cleanly.
    const snapshot = snapshotArea(source.dimension, base);
    try {
      buildModule(source, base, module.key);
      if (!consumeCost(inv, module.cost)) {
        restoreArea(source.dimension, snapshot);
        source.sendMessage("§c[СТРОИТЕЛЬСТВО] §fМатериалы не списаны; площадка восстановлена.");
        return;
      }
      registerModule(source.dimension.id, center, module.key);
    } catch {
      restoreArea(source.dimension, snapshot);
      source.sendMessage("§c[СТРОИТЕЛЬСТВО] §fПостройка отменена, площадка восстановлена. Проверь свободное место и высоту.");
    }
  } catch {
    source.sendMessage("§c[СТРОИТЕЛЬСТВО] §fНе удалось подготовить площадку. Материалы не списаны.");
  }
});
