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
      if(coal>0 && takeItem(player,"minecraft:coal")) {
        target.setDynamicProperty(FUEL_KEY,Math.min(24000,f+6000));
        try { target.triggerEvent("apoc:engine_refueled"); } catch {}
        player.sendMessage("§a[АВТОМОБИЛЬ] §fУголь загружен. Запас топлива: "+Math.ceil(Math.min(24000,f+6000)/1200)+" мин.");
        return;
      }
      const health=target.getComponent("minecraft:health");
      if(health && health.currentValue<health.effectiveMax && takeItem(player,"minecraft:iron_ingot",2)) {
        health.setCurrentValue(Math.min(health.effectiveMax,health.currentValue+20));
        player.sendMessage("§a[АВТОМОБИЛЬ] §fПроведён ремонт: +20 прочности.");
        return;
      }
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
