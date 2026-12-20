import { world, system } from "@minecraft/server";

const NEEDS = new Map();
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const FOOD = new Set([
  "minecraft:bread", "minecraft:cooked_beef", "minecraft:cooked_porkchop",
  "minecraft:cooked_chicken", "minecraft:cooked_mutton", "minecraft:cooked_fish",
  "minecraft:cooked_salmon", "minecraft:baked_potato", "minecraft:golden_carrot"
]);

function getNeeds(player) {
  let value = NEEDS.get(player.id);
  if (!value) {
    value = { thirst: 100, energy: 100, temperature: 20, ticks: 0 };
    NEEDS.set(player.id, value);
  }
  return value;
}

function statusText(n) {
  const thirst = n.thirst < 25 ? "§cСильная жажда" : n.thirst < 50 ? "§eНужно пить" : "§bЖажда";
  const energy = n.energy < 25 ? "§cИстощение" : n.energy < 50 ? "§eУсталость" : "§aЭнергия";
  const temp = n.temperature < 5 ? "§bХолодно" : n.temperature > 35 ? "§cЖарко" : "§fКомфортно";
  return `§6APOCALYPSE §8| ${thirst}: §f${Math.round(n.thirst)}% §8| ${energy}: §f${Math.round(n.energy)}% §8| ${temp}: §f${Math.round(n.temperature)}°`;
}

function nearCampfire(player) {
  const p = player.location;
  const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
  try {
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          const b = player.dimension.getBlock({ x: x + dx, y: y + dy, z: z + dz });
          if (b && (b.typeId === "minecraft:campfire" || b.typeId === "minecraft:soul_campfire")) return true;
        }
      }
    }
  } catch {}
  return false;
}

// Зелье утоляет жажду, приготовленная еда восстанавливает силы.
world.afterEvents.itemUse.subscribe(({ source, itemStack }) => {
  if (!source || source.typeId !== "minecraft:player" || !itemStack) return;
  const n = getNeeds(source);
  if (itemStack.typeId === "minecraft:potion") {
    n.thirst = clamp(n.thirst + 35, 0, 100);
    source.onScreenDisplay.setActionBar("§bВы утолили жажду (+35%)");
    return;
  }
  if (FOOD.has(itemStack.typeId)) {
    n.energy = clamp(n.energy + 18, 0, 100);
    source.onScreenDisplay.setActionBar("§aВы восстановили силы (+18%)");
  }
});

system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    const n = getNeeds(player);
    n.ticks++;
    if (n.ticks % 2400 === 0) n.thirst = clamp(n.thirst - 1, 0, 100);
    if (n.ticks % 100 === 0) {
      n.energy = clamp(n.energy + (player.isSprinting ? -2 : 1), 0, 100);
      const target = nearCampfire(player) ? 36 : 20;
      n.temperature = clamp(n.temperature + (target - n.temperature) * 0.08, -20, 50);
    }
    try { player.onScreenDisplay.setActionBar(statusText(n)); } catch {}
  }
}, 1);

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (initialSpawn || !NEEDS.has(player.id)) {
    NEEDS.set(player.id, { thirst: 100, energy: 100, temperature: 20, ticks: 0 });
  }
});

// Поселение выживших: четыре дружелюбных жителя появляются рядом
// с первой точкой появления игрока. Это NPC на базе жителей Minecraft;
// индивидуальные диалоги и торговые меню пока не реализованы.
const SETTLERS = [
  { tag: "apoc_guard", name: "§6Сторож поселения", dx: 3, dz: 2 },
  { tag: "apoc_trader", name: "§eТорговец", dx: -3, dz: 2 },
  { tag: "apoc_medic", name: "§aМедик", dx: 3, dz: -3 },
  { tag: "apoc_mechanic", name: "§bМеханик", dx: -3, dz: -3 }
];

function ensureSettlers(player) {
  const dimension = player.dimension;
  const origin = player.location;
  for (const settler of SETTLERS) {
    let exists = false;
    try {
      exists = dimension.getEntities({ tags: [settler.tag], maxDistance: 48, location: origin }).length > 0;
    } catch {}
    if (exists) continue;
    try {
      const npc = dimension.spawnEntity("minecraft:villager_v2", {
        x: Math.floor(origin.x) + settler.dx + 0.5,
        y: Math.floor(origin.y),
        z: Math.floor(origin.z) + settler.dz + 0.5
      });
      npc.nameTag = settler.name;
      npc.nameTagVisible = true;
      npc.addTag(settler.tag);
      npc.addTag("apocalypse_settler");
    } catch (error) {
      try { player.onScreenDisplay.setActionBar("§cНе удалось создать NPC поселения: проверьте поддержку сущностей."); } catch {}
    }
  }
}

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  system.runTimeout(() => ensureSettlers(player), 40);
});

