import { world, ItemStack } from "@minecraft/server";

function consume(player,typeId,amount) {
  const inv=player.getComponent("minecraft:inventory")?.container;
  if(!inv) return false;
  let left=amount;
  for(let i=0;i<inv.size&&left>0;i++) {
    const s=inv.getItem(i);
    if(!s||s.typeId!==typeId) continue;
    const n=Math.min(left,s.amount);
    if(n===s.amount) inv.setItem(i,undefined);
    else { s.amount-=n; inv.setItem(i,s); }
    left-=n;
  }
  return left===0;
}
function buildModule(player,base) {
  const dim=player.dimension, x=base.x, y=base.y+1, z=base.z;
  const place=(dx,dy,dz,id)=>{ const b=dim.getBlock({x:x+dx,y:y+dy,z:z+dz}); if(b) b.setType(id); };
  // Compact 7x7 shelter module with a doorway, windows, roof, bed and storage.
  for(let dx=0;dx<7;dx++) for(let dz=0;dz<7;dz++) {
    place(dx,0,dz,"minecraft:spruce_planks");
    place(dx,4,dz,"minecraft:dark_oak_planks");
    for(let dy=1;dy<4;dy++) {
      if(dx===0||dx===6||dz===0||dz===6) {
        const door=dx===3&&dz===0&&dy<=2;
        const window=(dy===2)&&((dx===0&&dz===3)||(dx===6&&dz===3));
        if(!door) place(dx,dy,dz,window?"minecraft:glass":"minecraft: spruce_planks".replace("minecraft: ","minecraft:"));
      }
    }
  }
  // Fix wall material explicitly and furnish the interior.
  for(let dx=0;dx<7;dx++) for(let dy=1;dy<4;dy++) {
    place(dx,dy,0,dx===3&&dy<=2?"minecraft:air":"minecraft:spruce_planks");
    place(dx,dy,6,"minecraft:spruce_planks");
  }
  for(let dz=1;dz<6;dz++) for(let dy=1;dy<4;dy++) {
    place(0,dy,dz,dz===3&&dy===2?"minecraft:glass":"minecraft:spruce_planks");
    place(6,dy,dz,dz===3&&dy===2?"minecraft:glass":"minecraft:spruce_planks");
  }
  place(1,1,1,"minecraft:red_bed");
  place(5,1,1,"minecraft:chest");
  place(1,1,5,"minecraft:crafting_table");
  place(5,1,5,"minecraft:lantern");
  player.sendMessage("§a[СТРОИТЕЛЬСТВО] §fМодуль убежища построен. Добавь следующие секции рядом вручную.");
}
world.afterEvents.itemUseOn.subscribe(({source,itemStack,block})=>{
  if(!source||source.typeId!=="minecraft:player"||!itemStack||!block) return;
  if(itemStack.typeId!=="minecraft:iron_block") return;
  try {
    const nearby=source.dimension.getEntities({location:block.location,maxDistance:5,tags:["apoc_shelter_module"]});
    if(nearby.length) return;
    if(!consume(source,"minecraft:iron_block",8)) {
      source.sendMessage("§e[СТРОИТЕЛЬСТВО] §fДля первого модуля нужно 8 железных блоков. Используй железный блок на земле.");
      return;
    }
    buildModule(source,block.location);
    try { source.dimension.spawnEntity("minecraft:armor_stand",{x:block.location.x+3.5,y:block.location.y+1,z:block.location.z+3.5}).addTag("apoc_shelter_module"); } catch {}
  } catch { source.sendMessage("§c[СТРОИТЕЛЬСТВО] §fНе удалось разместить модуль. Проверь свободное место."); }
});
