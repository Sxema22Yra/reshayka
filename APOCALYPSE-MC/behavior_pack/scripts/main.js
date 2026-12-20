import { world, system } from "@minecraft/server";

const NEEDS = new Map();
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

function getNeeds(player) {
  let value = NEEDS.get(player.id);
  if (!value) {
    value = { thirst: 100, energy: 100, temperature: 20, ticks: 0 };
    NEEDS.set(player.id, value);
  }
  return value;
}

function statusText(n) {
  const thirst = n.thirst < 25 ? "§cКритическая жажда" : n.thirst < 50 ? "§eНужно пить" : "§bЖажда";
  const energy = n.energy < 25 ? "§cИстощение" : n.energy < 50 ? "§eУсталость" : "§aЭнергия";
  const temp = n.temperature < 5 ? "§bХолодно" : n.temperature > 35 ? "§cЖарко" : "§fКомфортно";
  return `§6APOCALYPSE §8| ${thirst}: §f${Math.round(n.thirst)}% §8| ${energy}: §f${Math.round(n.energy)}% §8| ${temp}: §f${Math.round(n.temperature)}°`;
}

system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    const n = getNeeds(player);
    n.ticks++;

    // Медленный игровой расход: примерно 1 пункт жажды за 2 минуты.
    if (n.ticks % 2400 === 0) n.thirst = clamp(n.thirst - 1, 0, 100);

    // Энергия постепенно восстанавливается, если игрок не спринтует.
    if (n.ticks % 100 === 0) {
      const sprinting = player.isSprinting;
      n.energy = clamp(n.energy + (sprinting ? -2 : 1), 0, 100);
    }

    // Базовая температура окружения. Реакции на биомы и погоду добавим
    // после проверки доступных API на целевой версии игры.
    if (n.ticks % 200 === 0) {
      n.temperature = clamp(n.temperature + (20 - n.temperature) * 0.05, -20, 50);
    }

    try {
      player.onScreenDisplay.setActionBar(statusText(n));
    } catch {}
  }
}, 1);

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (initialSpawn || !NEEDS.has(player.id)) {
    NEEDS.set(player.id, { thirst: 100, energy: 100, temperature: 20, ticks: 0 });
  }
});
