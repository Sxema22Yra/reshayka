import "./city.js";
import "./transport.js";
import "./construction.js";
import { world, system, EquipmentSlot, BlockPermutation, ItemStack } from "@minecraft/server";

const NEEDS = new Map();
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const FOOD = new Set([
  "minecraft:bread", "minecraft:cooked_beef", "minecraft:cooked_porkchop",
  "minecraft:cooked_chicken", "minecraft:cooked_mutton", "minecraft:cooked_fish",
  "minecraft:cooked_salmon", "minecraft:baked_potato", "minecraft:golden_carrot",
  "minecraft:apple", "minecraft:carrot", "minecraft:potato", "minecraft:beetroot",
  "minecraft:melon_slice", "minecraft:sweet_berries", "minecraft:glow_berries",
  "minecraft:cookie", "minecraft:pumpkin_pie", "minecraft:dried_kelp",
  "minecraft:beetroot_soup", "minecraft:mushroom_stew", "minecraft:rabbit_stew"
]);

function loadNeeds(player) {
  const read = (key, fallback) => {
    try {
      const value = player.getDynamicProperty("apoc_" + key);
      return typeof value === "number" && Number.isFinite(value) ? value : fallback;
    } catch { return fallback; }
  };
  return {
    thirst: clamp(read("thirst", 100), 0, 100),
    energy: clamp(read("energy", 100), 0, 100),
    temperature: clamp(read("temperature", 20), -20, 50),
    infection: clamp(read("infection", 0), 0, 100),
    ticks: 0
  };
}
function saveNeeds(player, value) {
  try {
    player.setDynamicProperty("apoc_thirst", value.thirst);
    player.setDynamicProperty("apoc_energy", value.energy);
    player.setDynamicProperty("apoc_temperature", value.temperature);
    player.setDynamicProperty("apoc_infection", value.infection);
  } catch {}
}
function getNeeds(player) {
  let value = NEEDS.get(player.id);
  if (!value) {
    value = loadNeeds(player);
    NEEDS.set(player.id, value);
  }
  return value;
}

function activateGenerator(player, block) {
  try {
    const inventory = player.getComponent("minecraft:inventory")?.container;
    if (!inventory) return false;
    let slot = -1;
    for (let i=0;i<inventory.size;i++) {
      const stack=inventory.getItem(i);
      if(stack && stack.typeId==="minecraft:coal" && stack.amount>0) { slot=i; break; }
    }
    if(slot<0) {
      player.sendMessage("§e[ГЕНЕРАТОР] §fНужен уголь для запуска.");
      return false;
    }
    const stack=inventory.getItem(slot);
    if(stack.amount===1) inventory.setItem(slot,undefined);
    else { stack.amount-=1; inventory.setItem(slot,stack); }
    const current=Number(world.getDynamicProperty("apoc_generator_fuel"))||0;
    world.setDynamicProperty("apoc_generator_fuel",Math.min(24000,current+6000));
    world.setDynamicProperty("apoc_generator_x",block.location.x);
    world.setDynamicProperty("apoc_generator_y",block.location.y);
    world.setDynamicProperty("apoc_generator_z",block.location.z);
    world.setDynamicProperty("apoc_generator_dimension",block.dimension.id.replace("minecraft:",""));
    player.sendMessage("§a[ГЕНЕРАТОР] §fУголь загружен. Генератор питает убежище поблизости.");
    return true;
  } catch { return false; }
}

function consumeOne(player,typeId) {
  try {
    const inventory=player.getComponent("minecraft:inventory")?.container;
    if(!inventory) return false;
    for(let i=0;i<inventory.size;i++) {
      const stack=inventory.getItem(i);
      if(!stack||stack.typeId!==typeId) continue;
      if(stack.amount===1) inventory.setItem(i,undefined);
      else { stack.amount-=1; inventory.setItem(i,stack); }
      return true;
    }
  } catch {}
  return false;
}

function buildRailTrolley(player,rail) {
  const pos={x:rail.location.x+0.5,y:rail.location.y+0.1,z:rail.location.z+0.5};
  try {
    const nearby=player.dimension.getEntities({location:pos,maxDistance:2}).some(e=>e.typeId==="minecraft:minecart"&&e.hasTag("apoc_rail_trolley"));
    if(nearby) {
      player.sendMessage("§e[ТРАНСПОРТ] §fНа этих рельсах уже стоит вагонетка.");
      return;
    }
    if(!consumeOne(player,"minecraft:iron_ingot")) {
      player.sendMessage("§e[ТРАНСПОРТ] §fНужен 1 железный слиток для сборки вагонетки.");
      return;
    }
    const cart=player.dimension.spawnEntity("minecraft:minecart",pos);
    cart.addTag("apoc_rail_trolley");
    cart.nameTag="§6Грузовая вагонетка";
    cart.nameTagVisible=true;
    player.sendMessage("§a[ТРАНСПОРТ] §fВагонетка готова. Поставь рельсы и садись, чтобы ехать.");
  } catch {
    player.sendMessage("§c[ТРАНСПОРТ] §fНе удалось собрать вагонетку. Проверь рельсы и свободное место.");
  }
}

try {
  world.afterEvents.itemUseOn.subscribe(({source,itemStack,block}) => {
    if(!source || source.typeId!=="minecraft:player" || !itemStack || !block) return;
    // Coal loads the shared shelter generator.
    if(itemStack.typeId==="minecraft:coal" && block.typeId==="minecraft:blast_furnace") {
      if(activateGenerator(source,block) && campaignStage(source)===3) {
        setCampaignStage(source,4,"§a[СЮЖЕТ] §fГенератор запущен. Теперь настрой радио повторно и отправь финальный сигнал.");
      }
    }
    // An iron ingot on a rail assembles a vanilla rideable trolley.
    const rails=new Set(["minecraft:rail","minecraft:powered_rail","minecraft:detector_rail","minecraft:activator_rail"]);
    if(itemStack.typeId==="minecraft:iron_ingot" && rails.has(block.typeId)) buildRailTrolley(source,block);
    // Radio interaction advances the campaign only when the player completes the matching objective.
    if(itemStack.typeId==="minecraft:compass" && block.typeId==="minecraft:jukebox") {
      const stage=campaignStage(source);
      if(stage===0) {
        try { source.setDynamicProperty("apoc_radio_signal",true); } catch {}
        setCampaignStage(source,1,"§6[СЮЖЕТ] §fПойман сигнал выживших. Найди лабораторный архив в городе и восстанови его книгой на кафедре.");
      } else if(stage===4) {
        setCampaignStage(source,5,"§a[СЮЖЕТ] §fФинальный сигнал отправлен. Поселение «Надежда» связалось с другими выжившими. Кампания завершена!");
      } else if(stage>=5) {
        source.sendMessage("§a[РАДИО] §fКампания завершена. Сигнал выживших продолжает поступать.");
      } else {
        source.sendMessage("§e[РАДИО] §fТекущая цель: "+CAMPAIGN_OBJECTIVES[stage]);
      }
    }
    // A book on a lectern recovers the research archive after the radio signal.
    if(itemStack.typeId==="minecraft:book" && block.typeId==="minecraft:lectern") {
      const stage=campaignStage(source);
      if(stage===0) {
        source.sendMessage("§7[АРХИВ] §fСначала настрой радио в убежище компасом.");
      } else if(stage===1) {
        try { source.setDynamicProperty("apoc_lab_archive",true); } catch {}
        setCampaignStage(source,2,"§d[СЮЖЕТ] §fАрхив восстановлен. Вернись к учёному в поселение и передай ему сведения.");
      } else if(stage>=2) {
        source.sendMessage("§d[АРХИВ] §fАрхив уже восстановлен. Текущая цель: "+CAMPAIGN_OBJECTIVES[stage]);
      }
    }
  });
} catch {}

function clothingInsulation(player) {
  // Vanilla leather armor acts as practical cold-weather clothing.
  let insulation=0;
  try {
    const gear=player.getComponent("minecraft:equippable");
    if(!gear) return 0;
    const slots=[EquipmentSlot.Head,EquipmentSlot.Chest,EquipmentSlot.Legs,EquipmentSlot.Feet];
    for(const slot of slots) {
      const item=gear.getEquipment(slot);
      if(item && item.typeId.startsWith("minecraft:leather_")) insulation+=2;
    }
  } catch {}
  return insulation;
}

function ambientTemperature(player) {
  // Approximate ambient temperature from nearby terrain and time of day.
  // This deliberately uses ordinary block IDs for broad Bedrock compatibility.
  let target = 20;
  try {
    const p = player.location;
    const below = player.dimension.getBlock({ x: Math.floor(p.x), y: Math.floor(p.y) - 1, z: Math.floor(p.z) });
    const around = [
      player.dimension.getBlock({ x: Math.floor(p.x) + 1, y: Math.floor(p.y), z: Math.floor(p.z) }),
      player.dimension.getBlock({ x: Math.floor(p.x) - 1, y: Math.floor(p.y), z: Math.floor(p.z) }),
      player.dimension.getBlock({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) + 1 }),
      player.dimension.getBlock({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) - 1 })
    ].filter(Boolean);
    const ids = [below?.typeId, ...around.map(b => b.typeId)];
    if (ids.some(id => id && (id.includes("snow") || id.includes("ice")))) target = 2;
    else if (ids.some(id => id && (id.includes("sand") || id.includes("terracotta")))) target = 29;
    else if (ids.some(id => id === "minecraft:water")) target = 10;
    const time = world.getTimeOfDay();
    if (time >= 13000 && time <= 23000) target -= 5;
  } catch {}
  return target;
}

function statusText(n) {
  const thirst = n.thirst < 25 ? "§cСильная жажда" : n.thirst < 50 ? "§eНужно пить" : "§bЖажда";
  const energy = n.energy < 25 ? "§cИстощение" : n.energy < 50 ? "§eУсталость" : "§aЭнергия";
  const temp = n.temperature < 5 ? "§bХолодно" : n.temperature > 35 ? "§cЖарко" : "§fКомфортно";
  const infection = n.infection >= 70 ? "§cЗаражение" : n.infection >= 30 ? "§eРиск заражения" : "§aЗдоровье";
  return `§6APOCALYPSE §8| ${thirst}: §f${Math.round(n.thirst)}% §8| ${energy}: §f${Math.round(n.energy)}% §8| ${temp}: §f${Math.round(n.temperature)}° §8| ${infection}: §f${Math.round(n.infection)}%`;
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
  if (itemStack.typeId === "minecraft:rotten_flesh") {
    n.infection = clamp(n.infection + 18, 0, 100);
    source.sendMessage("§c[ЗДОРОВЬЕ] §fИспорченная пища повышает риск заражения.");
    return;
  }
  if (itemStack.typeId === "minecraft:honey_bottle") {
    n.infection = clamp(n.infection - 20, 0, 100);
    source.sendMessage("§a[ЗДОРОВЬЕ] §fСостояние немного улучшилось.");
    return;
  }
  if (itemStack.typeId === "minecraft:milk_bucket") {
    n.infection = clamp(n.infection - 35, 0, 100);
    source.sendMessage("§a[ЗДОРОВЬЕ] §fВы очистили организм от части негативных эффектов.");
    return;
  }
  if (itemStack.typeId === "minecraft:golden_apple") {
    n.infection = clamp(n.infection - 15, 0, 100);
    n.energy = clamp(n.energy + 25, 0, 100);
  }
  if (FOOD.has(itemStack.typeId)) {
    n.energy = clamp(n.energy + 18, 0, 100);
    source.onScreenDisplay.setActionBar("§aВы восстановили силы (+18%)");
  }
});

function updateGeneratorLights(fuel) {
  try {
    const gx=world.getDynamicProperty("apoc_generator_x");
    const gy=world.getDynamicProperty("apoc_generator_y");
    const gz=world.getDynamicProperty("apoc_generator_z");
    const dimensionId=world.getDynamicProperty("apoc_generator_dimension") || "overworld";
    if(typeof gx!=="number"||typeof gy!=="number"||typeof gz!=="number") return;
    const dim=world.getDimension(dimensionId);
    const powered=fuel>0;
    // The generator powers redstone lamps within a compact 6-block base radius.
    for(let dx=-6;dx<=6;dx++) for(let dz=-6;dz<=6;dz++) for(let dy=-2;dy<=3;dy++) {
      const block=dim.getBlock({x:Math.floor(gx)+dx,y:Math.floor(gy)+dy,z:Math.floor(gz)+dz});
      if(!block) continue;
      if(powered && block.typeId==="minecraft:redstone_lamp") block.setType("minecraft:lit_redstone_lamp");
      else if(!powered && block.typeId==="minecraft:lit_redstone_lamp") block.setType("minecraft:redstone_lamp");
    }
  } catch {}
}

let generatorCycle=0;
system.runInterval(() => {
  generatorCycle++;
  // One shared settlement generator supplies every nearby player, consuming fuel once per cycle.
  if(generatorCycle%100===0) {
    try {
      const currentFuel=Math.max(0,Number(world.getDynamicProperty("apoc_generator_fuel"))||0);
      updateGeneratorLights(currentFuel);
      let fuel=Number(world.getDynamicProperty("apoc_generator_fuel"))||0;
      if(fuel>0) {
        const gx=Number(world.getDynamicProperty("apoc_generator_x"));
        const gy=Number(world.getDynamicProperty("apoc_generator_y"));
        const gz=Number(world.getDynamicProperty("apoc_generator_z"));
        const powered=world.getAllPlayers().filter(p=>{
          const dx=p.location.x-gx,dy=p.location.y-gy,dz=p.location.z-gz;
          return dx*dx+dy*dy+dz*dz<=400;
        });
        if(powered.length>0) {
          fuel=Math.max(0,fuel-100);
          world.setDynamicProperty("apoc_generator_fuel",fuel);
          for(const p of powered) {
            const needs=getNeeds(p);
            needs.energy=clamp(needs.energy+3,0,100);
          }
        }
      }
    } catch {}
  }
  for (const player of world.getAllPlayers()) {
    const n = getNeeds(player);
    n.ticks++;
    if (n.ticks % 2400 === 0) n.thirst = clamp(n.thirst - 1, 0, 100);
    if (n.ticks % 100 === 0) {
      n.energy = clamp(n.energy + (player.isSprinting ? -2 : 1), 0, 100);
      const ambient = ambientTemperature(player);
      const insulated = ambient + clothingInsulation(player);
      const target = nearCampfire(player) ? 36 : insulated;
      n.temperature = clamp(n.temperature + (target - n.temperature) * 0.08, -20, 50);
      // Close contact with infected raises the contamination meter; it slowly eases when safe.
      if (n.ticks % 200 === 0) {
        try {
          const threats=player.dimension.getEntities({location:player.location,maxDistance:5})
            .filter(e=>e.typeId==="minecraft:zombie"||e.typeId==="minecraft:husk"||
              e.typeId==="minecraft:spider"||e.typeId==="minecraft:cave_spider"||
              e.typeId==="minecraft:ravager"||e.typeId==="minecraft:witch"||
              e.typeId==="apoc:runner"||e.typeId==="apoc:brute"||
              e.typeId==="apoc:crawler");
          if(threats.length>0) {
            n.infection=clamp(n.infection+1,0,100);
            if(n.infection===30||n.infection===70||n.infection===90) player.sendMessage("§c[ЗАРАЖЕНИЕ] §fРиск заражения повышается. Держись подальше от заражённых.");
          } else if(n.ticks%1200===0) {
            n.infection=clamp(n.infection-1,0,100);
          }
        } catch {}
      }
      // Status effects are applied in short refresh windows; they do not permanently alter the player.
      try {
        if (n.thirst <= 5) player.addEffect("weakness", 120, { amplifier: 0, showParticles: false });
        if (n.energy <= 5) player.addEffect("slowness", 120, { amplifier: 0, showParticles: false });
        if (n.temperature <= -5) player.addEffect("slowness", 120, { amplifier: 0, showParticles: false });
        if (n.temperature >= 43) player.addEffect("weakness", 120, { amplifier: 0, showParticles: false });
        if (n.infection >= 70) player.addEffect("weakness", 120, { amplifier: 0, showParticles: false });
        if (n.infection >= 90) player.addEffect("slowness", 120, { amplifier: 0, showParticles: false });
      } catch {}
    }
    try { player.onScreenDisplay.setActionBar(statusText(n)); } catch {}
    if (n.ticks % 200 === 0) saveNeeds(player, n);
  }
}, 1);

// Save survival values when a player leaves, in addition to periodic checkpoints.
try {
  world.afterEvents.playerLeave.subscribe(({ playerId }) => {
    const value = NEEDS.get(playerId);
    if (!value) return;
    // Player objects are unavailable in this event; the periodic checkpoint is authoritative.
    NEEDS.delete(playerId);
  });
} catch {}

world.afterEvents.playerSpawn.subscribe(({ player }) => {
  // Dynamic properties survive leaving and rejoining the world.
  NEEDS.set(player.id, loadNeeds(player));
});

// Поселение выживших: четыре дружелюбных жителя появляются рядом
// с первой точкой появления игрока. Это NPC на базе жителей Minecraft;
// Их сервисы доступны через обычное взаимодействие с жителями.
const SETTLERS = [
  { tag: "apoc_guard", name: "§6Сторож поселения", dx: 3, dz: 2 },
  { tag: "apoc_trader", name: "§eТорговец", dx: -3, dz: 2 },
  { tag: "apoc_medic", name: "§aМедик", dx: 3, dz: -3 },
  { tag: "apoc_mechanic", name: "§bМеханик", dx: -3, dz: -3 }
];

function settlementAnchor(player) {
  const fallback = {
    x: Math.floor(player.location.x),
    y: Math.floor(player.location.y),
    z: Math.floor(player.location.z)
  };
  try {
    const x = world.getDynamicProperty("apoc_city_origin_x");
    const y = world.getDynamicProperty("apoc_city_origin_y");
    const z = world.getDynamicProperty("apoc_city_origin_z");
    if (typeof x === "number" && typeof y === "number" && typeof z === "number") {
      return { x, y, z };
    }
  } catch {}
  return fallback;
}
function ensureSettlers(player) {
  const dimension = player.dimension;
  const anchor = settlementAnchor(player);
  const origin = { x: anchor.x + 150, y: anchor.y, z: anchor.z + 12 };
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

// The four starter settlers have simple, reliable interaction-based services.
// These are intentionally lightweight and do not depend on experimental UI forms.
const settlerTradeCooldown = new Map();
world.afterEvents.playerInteractWithEntity.subscribe(({ player, target }) => {
  try {
    if (!target || !target.hasTag("apocalypse_settler")) return;
    const last = settlerTradeCooldown.get(player.id) || 0;
    if (system.currentTick - last < 20) return;
    settlerTradeCooldown.set(player.id, system.currentTick);
    const inventory = player.getComponent("minecraft:inventory")?.container;
    if (!inventory) return;
    const hasEmerald = Array.from({ length: inventory.size }, (_, i) => inventory.getItem(i))
      .some(stack => stack?.typeId === "minecraft:emerald" && stack.amount > 0);
    if (target.hasTag("apoc_guard")) {
      const threats = player.dimension.getEntities({ location: target.location, maxDistance: 18 })
        .filter(e => e.typeId === "minecraft:zombie" || e.typeId === "minecraft:husk" ||
          e.typeId === "apoc:runner" || e.typeId === "apoc:brute" || e.typeId === "apoc:crawler");
      const existing = player.dimension.getEntities({
        tags: ["apoc_settlement_guard"], location: target.location, maxDistance: 24
      });
      if (threats.length === 0) {
        player.sendMessage("§6[СТОРОЖ] §fПока всё спокойно. Если заражённые подойдут к поселению, я подниму тревогу.");
      } else if (existing.length === 0) {
        const guard = player.dimension.spawnEntity("minecraft:iron_golem", {
          x: target.location.x + 2, y: target.location.y, z: target.location.z + 2
        });
        guard.addTag("apoc_settlement_guard");
        guard.nameTag = "§6Защитник поселения";
        guard.nameTagVisible = true;
        player.sendMessage("§6[СТОРОЖ] §fТревога! Защитник отправлен к поселению.");
      } else {
        player.sendMessage("§6[СТОРОЖ] §fЗащитник уже охраняет поселение.");
      }
      return;
    }
    const service = target.hasTag("apoc_trader")
      ? { title: "Торговец", item: "minecraft:bread", amount: 4, label: "4 хлеба" }
      : target.hasTag("apoc_medic")
        ? { title: "Медик", item: "minecraft:honey_bottle", amount: 1, label: "медовый тоник" }
        : target.hasTag("apoc_mechanic")
          ? { title: "Механик", item: "minecraft:iron_ingot", amount: 2, label: "2 железных слитка" }
          : null;
    if (!service) return;
    if (!hasEmerald) {
      player.sendMessage("§e[" + service.title.toUpperCase() + "] §f" + service.label +
        " — 1 изумруд. Возвращайся, когда будет оплата.");
      return;
    }
    if (!consumeOne(player, "minecraft:emerald")) {
      player.sendMessage("§c[ОБМЕН] §fНе удалось принять изумруд. Попробуй ещё раз.");
      return;
    }
    const leftover = inventory.addItem(new ItemStack(service.item, service.amount));
    if (leftover) {
      try { player.dimension.spawnItem(leftover, player.location); } catch {}
    }
    player.sendMessage("§a[" + service.title.toUpperCase() + "] §fОбмен завершён: " +
      service.label + ". Оплата: 1 изумруд.");
  } catch {
    try { player.sendMessage("§c[ПОСЕЛЕНИЕ] §fНе удалось выполнить действие. Попробуй ещё раз."); } catch {}
  }
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  settlerTradeCooldown.delete(playerId);
});

// === СЮЖЕТ, СОБЫТИЯ И ПЕРВЫЕ ПОСТРОЙКИ APOCALYPSE ===
// Постройки создаются блоками в мире рядом с первой точкой появления.
// Это стартовый набор модульных строений, а не полноценная карта мегаполиса.
const BUILT = new Set();
const CAMPAIGN_OBJECTIVES = [
  "Настрой радио компасом на музыкальном автомате в убежище.",
  "Найди лабораторную кафедру и восстанови архив книгой.",
  "Вернись к учёному и передай ему восстановленный архив.",
  "Запусти генератор, загрузив уголь в доменную печь.",
  "Вернись к радио и отправь финальный сигнал компасом.",
  "Кампания завершена. Поселение связалось с другими выжившими."
];
const RANDOM_EVENTS = [
  "§eСобытие: §fВ поселение поступил слабый радиосигнал.",
  "§eСобытие: §fТорговец обнаружил свежие следы у старой дороги.",
  "§eСобытие: §fНад городом сгущается туман. Будьте внимательны.",
  "§eСобытие: §fМедик просит найти припасы для поселения.",
  "§eСобытие: §fМеханик услышал странный шум со стороны гаражей."
];

function campaignStage(player) {
  try {
    const value=player.getDynamicProperty("apoc_campaign_stage");
    return clamp(typeof value==="number"?Math.floor(value):0,0,CAMPAIGN_OBJECTIVES.length-1);
  } catch { return 0; }
}
function setCampaignStage(player,stage,message) {
  const next=clamp(Math.floor(stage),0,CAMPAIGN_OBJECTIVES.length-1);
  try { player.setDynamicProperty("apoc_campaign_stage",next); } catch {}
  try {
    player.sendMessage(message);
    player.sendMessage("§eТекущая цель: §f"+CAMPAIGN_OBJECTIVES[next]);
    player.onScreenDisplay.setTitle(next===5?"§aКАМПАНИЯ ЗАВЕРШЕНА":"§6НОВАЯ ЦЕЛЬ",{
      subtitle:CAMPAIGN_OBJECTIVES[next]
    });
  } catch {}
}

function putBlock(dim, x, y, z, type) {
  try { const b = dim.getBlock({ x, y, z }); if (b) b.setType(type); } catch {}
}
function placeBed(dim, x, y, z) {
  const foot = dim.getBlock({ x, y, z });
  const head = dim.getBlock({ x, y, z: z + 1 });
  if (!foot || !head) throw new Error("Starter bed location unavailable");
  foot.setPermutation(BlockPermutation.resolve("minecraft:bed", {
    direction: 0, head_piece_bit: false, occupied_bit: false
  }));
  head.setPermutation(BlockPermutation.resolve("minecraft:bed", {
    direction: 0, head_piece_bit: true, occupied_bit: false
  }));
}
function buildBox(dim, x, y, z, w, h, d, wall, floor) {
  for (let ix = 0; ix < w; ix++) for (let iz = 0; iz < d; iz++) {
    putBlock(dim, x+ix, y, z+iz, floor);
    for (let iy = 1; iy <= h; iy++) {
      const edge = ix===0 || iz===0 || ix===w-1 || iz===d-1;
      if (edge) putBlock(dim,x+ix,y+iy,z+iz,wall);
    }
  }
  for (let ix=0;ix<w;ix++) for(let iz=0;iz<d;iz++) putBlock(dim,x+ix,y+h+1,z+iz,"minecraft:spruce_planks");
  // Оставляем вход и несколько оконных проёмов.
  for(let iy=1;iy<=2;iy++) putBlock(dim,x+Math.floor(w/2),y+iy,z, "minecraft:air");
  for(let iy=2;iy<=3;iy++) {
    putBlock(dim,x+1,y+iy,z+Math.floor(d/2),"minecraft:glass_pane");
    putBlock(dim,x+w-2,y+iy,z+Math.floor(d/2),"minecraft:glass_pane");
  }
}
function buildStarterSettlement(player) {
  const key = player.id;
  if (BUILT.has(key)) return;
  try { if (player.getDynamicProperty("apoc_base_built") === true) { BUILT.add(key); return; } } catch {}
  BUILT.add(key);
  const dim = player.dimension;
  const anchor = settlementAnchor(player);
  const x = anchor.x + 150, y = anchor.y, z = anchor.z + 12;
  // Медпункт, мастерская, склад и жилой дом — с простыми внутренними предметами.
  buildBox(dim,x,y,z,7,4,7,"minecraft:stone_bricks","minecraft:oak_planks");
  buildBox(dim,x+10,y,z,7,4,7,"minecraft:deepslate_bricks","minecraft:stone");
  buildBox(dim,x,y,z+10,7,4,7,"minecraft:oak_planks","minecraft:spruce_planks");
  buildBox(dim,x+10,y,z+10,7,4,7,"minecraft:mossy_stone_bricks","minecraft:oak_planks");
  // Дополнительный квартал: пункт охраны, рынок, теплица и радиорубка.
  buildBox(dim,x+20,y,z,9,4,7,"minecraft:stone_bricks","minecraft:polished_andesite");
  buildBox(dim,x+20,y,z+10,9,4,7,"minecraft:oak_planks","minecraft:spruce_planks");
  buildBox(dim,x,y,z+20,9,3,7,"minecraft:glass","minecraft:grass_block");
  buildBox(dim,x+20,y,z+20,7,5,7,"minecraft:deepslate_bricks","minecraft:stone");
  putBlock(dim,x+23,y+1,z+3,"minecraft:lectern");
  putBlock(dim,x+24,y+1,z+3,"minecraft:chest");
  putBlock(dim,x+23,y+1,z+13,"minecraft:composter");
  putBlock(dim,x+24,y+1,z+13,"minecraft:barrel");
  putBlock(dim,x+3,y+1,z+23,"minecraft:farmland");
  putBlock(dim,x+4,y+1,z+23,"minecraft:water");
  putBlock(dim,x+23,y+1,z+23,"minecraft:cartography_table");
  putBlock(dim,x+24,y+1,z+23,"minecraft:bookshelf");
  try { placeBed(dim,x+3,y+1,z+3); } catch {}
  putBlock(dim,x+12,y+1,z+3,"minecraft:crafting_table");
  putBlock(dim,x+13,y+1,z+3,"minecraft:anvil");
  putBlock(dim,x+3,y+1,z+13,"minecraft:barrel");
  putBlock(dim,x+13,y+1,z+13,"minecraft:campfire");
  putBlock(dim,x+3,y+1,z+5,"minecraft:lantern");
  putBlock(dim,x+13,y+1,z+5,"minecraft:lantern");
  // Persist completion only after all starter structures have been placed.
  try { player.setDynamicProperty("apoc_base_built", true); } catch {}
  try { player.onScreenDisplay.setTitle("§2ПОСЕЛЕНИЕ «НАДЕЖДА»", { subtitle: "§fПервые укрытия построены" }); } catch {}
}

function advanceStory(player) {
  let ticks=0, eventAt=0;
  try {
    ticks=Number(player.getDynamicProperty("apoc_story_ticks"))||0;
    eventAt=Number(player.getDynamicProperty("apoc_story_event_at"))||0;
  } catch {}
  ticks++;
  // Remind the player of the real objective; story no longer advances just because time passed.
  if(ticks%1200===0) {
    const stage=campaignStage(player);
    try { player.sendMessage("§6[ЖУРНАЛ] §f"+CAMPAIGN_OBJECTIVES[stage]); } catch {}
  }
  if(ticks-eventAt>=9000) {
    eventAt=ticks;
    if(Math.random()<0.65) {
      const msg=RANDOM_EVENTS[Math.floor(Math.random()*RANDOM_EVENTS.length)];
      try { player.sendMessage(msg); } catch {}
    }
  }
  if(ticks%20===0) {
    try {
      player.setDynamicProperty("apoc_story_ticks",ticks);
      player.setDynamicProperty("apoc_story_event_at",eventAt);
    } catch {}
  }
}
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  system.runTimeout(() => {
    buildStarterSettlement(player);
    try {
      const stage=campaignStage(player);
      player.sendMessage("§6[ЖУРНАЛ] §f"+CAMPAIGN_OBJECTIVES[stage]);
    } catch {}
  }, 60);
});
system.runInterval(() => {
  for (const player of world.getAllPlayers()) advanceStory(player);
}, 20);

