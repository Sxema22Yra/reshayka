import { world, system, ItemStack } from "@minecraft/server";

// Vehicle service: coal adds operating time; iron repairs the vehicle.
const VEHICLE = "apoc:utility_truck";
const FUEL_KEY = "apoc_vehicle_fuel";

function takeItem(player, typeId, amount=1) {
  const inv=player.getComponent("minecraft:inventory")?.container;
  if(!inv) return false;
  for(let i=0;i<inv.size;i++) {
    const stack=inv.getItem(i);
    if(!stack || stack.typeId!==typeId || stack.amount<amount) continue;
    if(stack.amount===amount) inv.setItem(i,undefined);
    else { stack.amount-=amount; inv.setItem(i,stack); }
    return true;
  }
  return false;
}
const fallDamageCooldown = new Map();
function fuel(vehicle) {
  try { return Math.max(0,Number(vehicle.getDynamicProperty(FUEL_KEY))||0); }
  catch { return 0; }
}
world.afterEvents.playerInteractWithEntity.subscribe(({player,target})=>{
  if(!target || target.typeId!==VEHICLE) return;
  try {
    const f=fuel(target);
    const inv=player.getComponent("minecraft:inventory")?.container;
    if(inv) {
      let coal=0;
      for(let i=0;i<inv.size;i++) {
        const s=inv.getItem(i);
        if(s?.typeId==="minecraft:coal") coal+=s.amount;
      }
      const health=target.getComponent("minecraft:health");
      const repair=()=> {
        if(!health || health.currentValue>=health.effectiveMax || !takeItem(player,"minecraft:iron_ingot",2)) return false;
        health.setCurrentValue(Math.min(health.effectiveMax,health.currentValue+20));
        if(health.currentValue>10 && fuel(target)>0) {
          try { target.triggerEvent("apoc:engine_refueled"); } catch {}
        }
        player.sendMessage("§a[АВТОМОБИЛЬ] §fПроведён ремонт: +20 прочности.");
        return true;
      };
      if(player.isSneaking && repair()) return;
      if(coal>0 && takeItem(player,"minecraft:coal")) {
        const next=Math.min(24000,f+6000);
        target.setDynamicProperty(FUEL_KEY,next);
        try { if(health && health.currentValue>10) target.triggerEvent("apoc:engine_refueled"); } catch {}
        player.sendMessage("§a[АВТОМОБИЛЬ] §fУголь загружен. Запас топлива: "+Math.ceil(next/1200)+" мин.");
        return;
      }
      if(repair()) return;
    }
    player.sendMessage("§6[АВТОМОБИЛЬ] §fТопливо: "+Math.ceil(f/1200)+" мин. Для заправки используй уголь, для ремонта — 2 железных слитка.");
  } catch {}
});
let tick=0;
system.runInterval(()=>{
  tick++;
  if(tick%20!==0) return;
  const processed=new Set();
  for(const player of world.getAllPlayers()) {
    try {
      const vehicles=player.dimension.getEntities({type:VEHICLE,location:player.location,maxDistance:64});
      for(const v of vehicles) {
        if(processed.has(v.id)) continue;
        processed.add(v.id);
        const riders=v.getComponent("minecraft:rideable")?.getRiders?.()||[];
        if(!riders.length) continue;
        const velocity=v.getVelocity();
        const health=v.getComponent("minecraft:health");
        const lastFall=fallDamageCooldown.get(v.id)||0;
        if(health && velocity.y < -0.7 && tick-lastFall>=40) {
          health.setCurrentValue(Math.max(5,health.currentValue-4));
          fallDamageCooldown.set(v.id,tick);
          if(health.currentValue<=10) {
            try { v.triggerEvent("apoc:engine_empty"); } catch {}
            for(const rider of riders) rider.sendMessage("§c[АВТОМОБИЛЬ] §fСильное повреждение. Остановись и отремонтируй машину железными слитками.");
          } else {
            for(const rider of riders) rider.sendMessage("§e[АВТОМОБИЛЬ] §fПодвеска получила повреждение при жёстком приземлении.");
          }
        }
        if(Math.hypot(velocity.x,velocity.z)<0.015) continue;
        const left=Math.max(0,fuel(v)-1);
        v.setDynamicProperty(FUEL_KEY,left);
        if(left===0) { try { v.triggerEvent("apoc:engine_empty"); } catch {} }
        if(left===0 && tick%100===0) {
          for(const rider of riders) rider.sendMessage("§c[АВТОМОБИЛЬ] §fТопливо закончилось. Остановись и заправь транспорт углём.");
        }
      }
    } catch {}
  }
},1);
