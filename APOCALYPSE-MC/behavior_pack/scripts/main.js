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

// Бутылочка с зельем восстанавливает жажду; приготовленная еда — силы.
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
    if (n.ticks % 100 === 0) n.energy = clamp(n.energy + (player.isSprinting ? -2 : 1), 0, 100);
    if (n.ticks % 100 === 0) {\n      const target = nearCampfire(player) ? 36 : 20;\n      n.temperature = clamp(n.temperature + (target - n.temperature) * 0.08, -20, 50);\n    }
    try { player.onScreenDisplay.setActionBar(statusText(n)); } catch {}
  }
}, 1);

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (initialSpawn || !NEEDS.has(player.id)) NEEDS.set(player.id, { thirst: 100, energy: 100, temperature: 20, ticks: 0 });
});
