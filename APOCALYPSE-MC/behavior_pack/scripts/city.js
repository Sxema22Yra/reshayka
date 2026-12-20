import { world, system, ItemStack, BlockPermutation } from "@minecraft/server";

// APOCALYPSE CITY SIMULATION
// A modular ruined city with districts, interiors, infected and survivor routines.
// Generation is throttled to avoid placing thousands of blocks in one tick.

const CITY_MARK = "apoc_city_generated_v1";
const INFECTED_MARK = "apoc_city_infected";
const SURVIVOR_MARK = "apoc_city_survivor";
const jobs = [];
const residents = new Map();
let generationStarted = false;
let generated = false;
let citySaved = false;
let cachesFilled = false;
let spawnAnchor = null;
let cityDimension = null;
let cityClock = 0;

const B = {
  road: "minecraft:gray_concrete",
  roadLine: "minecraft:yellow_concrete",
  sidewalk: "minecraft:stone_bricks",
  wall: "minecraft:bricks",
  wall2: "minecraft:stone_bricks",
  floor: "minecraft:polished_andesite",
  glass: "minecraft:glass_pane",
  roof: "minecraft:deepslate_tiles",
  rubble: "minecraft:cobblestone",
  wood: "minecraft:spruce_planks",
  light: "minecraft:lantern",
  air: "minecraft:air"
};

function put(dim,x,y,z,type) { jobs.push({dim,x:Math.floor(x),y:Math.floor(y),z:Math.floor(z),type}); }
function putBed(dim,x,y,z) {
  const px=Math.floor(x), py=Math.floor(y), pz=Math.floor(z);
  jobs.push({dim,x:px,y:py,z:pz,permutation:{type:"minecraft:bed",states:{direction:0,head_piece_bit:false,occupied_bit:false}}});
  jobs.push({dim,x:px,y:py,z:pz+1,permutation:{type:"minecraft:bed",states:{direction:0,head_piece_bit:true,occupied_bit:false}}});
}
function shell(dim,x,y,z,w,d,h,wall,floor,roof) {
  for(let ix=0;ix<w;ix++) for(let iz=0;iz<d;iz++) {
    put(dim,x+ix,y,z+iz,floor);
    put(dim,x+ix,y+h+1,z+iz,roof);
    for(let iy=1;iy<=h;iy++) {
      const edge=ix===0||iz===0||ix===w-1||iz===d-1;
      if(edge) put(dim,x+ix,y+iy,z+iz,wall);
    }
  }
  // Doorway and windows
  for(let iy=1;iy<=2;iy++) put(dim,x+Math.floor(w/2),y+iy,z,B.air);
  for(let iy=2;iy<=3;iy++) {
    put(dim,x+1,y+iy,z+Math.floor(d/2),B.glass);
    put(dim,x+w-2,y+iy,z+Math.floor(d/2),B.glass);
  }
}
function interior(dim,x,y,z,kind) {
  const p=(dx,dy,dz,t)=>put(dim,x+dx,y+dy,z+dz,t);
  const row=(dx1,dx2,dz,dy,t)=>{ for(let dx=dx1;dx<=dx2;dx++) if(dx!==3) p(dx,dy,dz,t); };
  // Основная мебель и функциональные зоны каждого типа здания.
  if(kind==="apartment") {
    putBed(dim,x+2,y+1,z+2); p(4,1,2,"minecraft:chest");
    p(2,1,4,"minecraft:furnace"); p(4,1,4,"minecraft:bookshelf");
    p(1,1,5,"minecraft:flower_pot");
    p(5,1,2,"minecraft:barrel"); p(5,1,4,"minecraft:lantern");
    row(1,5,3,1,"minecraft:spruce_fence");
  } else if(kind==="hospital") {
    putBed(dim,x+2,y+1,z+2); putBed(dim,x+4,y+1,z+2);
    p(2,1,4,"minecraft:brewing_stand"); p(4,1,4,"minecraft:cauldron");
    p(3,1,5,"minecraft:lectern"); p(5,1,5,"minecraft:chest");
    row(1,5,3,1,"minecraft:iron_bars");
    p(1,1,5,"minecraft:lantern");
  } else if(kind==="shop") {
    p(2,1,2,"minecraft:barrel"); p(4,1,2,"minecraft:barrel");
    p(2,1,4,"minecraft:bookshelf"); p(4,1,4,"minecraft:chest");
    p(3,1,5,"minecraft:smoker"); p(5,1,5,"minecraft:composter");
    row(1,5,3,1,"minecraft:oak_planks");
  } else if(kind==="school") {
    p(2,1,2,"minecraft:lectern"); p(4,1,2,"minecraft:bookshelf");
    p(2,1,4,"minecraft:oak_stairs"); p(4,1,4,"minecraft:oak_stairs");
    p(3,1,5,"minecraft:bookshelf");
    p(1,1,2,"minecraft:barrel"); p(5,1,2,"minecraft:chest");
    row(1,5,3,1,"minecraft:oak_fence");
  } else if(kind==="station") {
    p(2,1,2,"minecraft:blast_furnace"); p(4,1,2,"minecraft:barrel");
    p(2,1,4,"minecraft:anvil"); p(4,1,4,"minecraft:crafting_table");
    p(5,1,5,"minecraft:grindstone"); p(1,1,5,"minecraft:lantern");
    row(1,5,3,1,"minecraft:iron_bars");
  } else if(kind==="office") {
    p(2,1,2,"minecraft:bookshelf"); p(4,1,2,"minecraft:lectern");
    p(2,1,4,"minecraft:chest"); p(4,1,4,"minecraft:cartography_table");
    p(1,1,5,"minecraft:barrel"); p(5,1,5,"minecraft:lantern");
    row(1,5,3,1,"minecraft:oak_planks");
  } else if(kind==="garage") {
    p(2,1,2,"minecraft:cauldron"); p(4,1,2,"minecraft:barrel");
    p(3,1,4,"minecraft:anvil"); p(5,1,5,"minecraft:crafting_table");
    p(1,1,5,"minecraft:lantern");
    row(1,5,3,1,"minecraft:iron_bars");
  } else {
    p(2,1,2,"minecraft:barrel"); p(4,1,2,"minecraft:chest");
    p(3,1,4,"minecraft:lantern"); p(5,1,5,"minecraft:bookshelf");
    row(1,5,3,1,"minecraft:oak_fence");
  }
  // Обжитые мелочи и свет делают комнаты менее пустыми.
  p(1,1,1,"minecraft:lantern");
  p(5,1,1,"minecraft:flower_pot");
  p(1,1,6,"minecraft:barrel");
  p(5,1,6,"minecraft:bookshelf");
  // У каждого здания есть отдельный уголок отдыха/ожидания.
  if(kind==="hospital"||kind==="apartment") putBed(dim,x+3,y+1,z+6);
  else if(kind==="school"||kind==="office") p(3,1,6,"minecraft:lectern");
  else p(3,1,6,"minecraft:composter");
}
function upperFloor(dim,x,y,z,kind,w,d) {
  // Tall buildings receive a second accessible storey with a distinct room layout.
  for (let ix=1;ix<w-1;ix++) for (let iz=1;iz<d-1;iz++) put(dim,x+ix,y+3,z+iz,"minecraft:oak_planks");
  for (let ix=2;ix<w-2;ix++) put(dim,x+ix,y+4,z+Math.floor(d/2),"minecraft:dark_oak_planks");
  // Stair run and landing.
  put(dim,x+1,y+1,z+d-2,"minecraft:oak_stairs");
  put(dim,x+1,y+2,z+d-3,"minecraft:oak_stairs");
  put(dim,x+1,y+3,z+d-4,"minecraft:oak_stairs");
  put(dim,x+2,y+4,z+d-4,"minecraft:lantern");
  if(kind==="hospital") {
    putBed(dim,x+2,y+4,z+2);
    putBed(dim,x+4,y+4,z+2);
    put(dim,x+2,y+4,z+4,"minecraft:cauldron");
    put(dim,x+4,y+4,z+4,"minecraft:brewing_stand");
  } else if(kind==="apartment") {
    putBed(dim,x+2,y+4,z+2);
    put(dim,x+4,y+4,z+2,"minecraft:bookshelf");
    put(dim,x+2,y+4,z+4,"minecraft:crafting_table");
    put(dim,x+4,y+4,z+4,"minecraft:barrel");
  } else if(kind==="office"||kind==="school") {
    put(dim,x+2,y+4,z+2,"minecraft:lectern");
    put(dim,x+4,y+4,z+2,"minecraft:bookshelf");
    put(dim,x+2,y+4,z+4,"minecraft:chest");
    put(dim,x+4,y+4,z+4,"minecraft:cartography_table");
  } else {
    put(dim,x+2,y+4,z+2,"minecraft:barrel");
    put(dim,x+4,y+4,z+2,"minecraft:chest");
    put(dim,x+3,y+4,z+4,"minecraft:lantern");
  }
  // Damaged rooms make exploration less uniform.
  if((Math.floor(x)+Math.floor(z))%2===0) {
    put(dim,x+w-2,y+4,z+2,"minecraft:cobweb");
    put(dim,x+w-2,y+4,z+3,"minecraft:gravel");
  }
}

function basement(dim,x,y,z,kind) {
  // A compact underground service room with a climbable access shaft.
  for (let ix=0;ix<5;ix++) for (let iz=0;iz<5;iz++) {
    put(dim,x+ix,y-5,z+iz,"minecraft:stone_bricks");
    for (let iy=1;iy<=4;iy++) {
      const edge=ix===0||iz===0||ix===4||iz===4;
      put(dim,x+ix,y-5+iy,z+iz,edge?"minecraft:deepslate_bricks":"minecraft:air");
    }
  }
  // Vertical access shaft; remove one floor tile so the basement is actually reachable.
  put(dim,x+2,y,z+2,"minecraft:air");
  for (let iy=1;iy<=4;iy++) put(dim,x+2,y-iy,z+2,"minecraft:scaffolding");
  put(dim,x+1,y-4,z+1,"minecraft:lantern");
  if(kind==="hospital"||kind==="laboratory") {
    put(dim,x+1,y-4,z+3,"minecraft:brewing_stand");
    put(dim,x+3,y-4,z+3,"minecraft:cauldron");
    put(dim,x+3,y-4,z+1,"minecraft:chest");
  } else if(kind==="station") {
    put(dim,x+1,y-4,z+3,"minecraft:blast_furnace");
    put(dim,x+3,y-4,z+3,"minecraft:anvil");
    put(dim,x+3,y-4,z+1,"minecraft:barrel");
  } else {
    put(dim,x+1,y-4,z+3,"minecraft:barrel");
    put(dim,x+3,y-4,z+3,"minecraft:chest");
    put(dim,x+3,y-4,z+1,"minecraft:lantern");
  }
}

const TYPES = [
  ["Жилой дом","apartment",7,7,5,B.wall],
  ["Больница","hospital",11,9,5,"minecraft:white_concrete"],
  ["Супермаркет","shop",11,9,4,"minecraft:light_gray_concrete"],
  ["Школа","school",11,9,5,"minecraft:bricks"],
  ["Полицейский участок","office",9,9,4,"minecraft:gray_concrete"],
  ["Гараж","garage",9,7,4,"minecraft:iron_block"],
  ["Офисный центр","office",11,9,7,"minecraft:gray_concrete"],
  ["Склад","warehouse",11,9,4,"minecraft:oak_planks"],
  ["Метро: вход","station",7,7,4,"minecraft:deepslate_bricks"],
  ["Аптека","shop",7,7,4,"minecraft:white_concrete"],
  ["Мастерская","station",9,7,4,"minecraft:copper_block"],
  ["Кафе","shop",7,7,4,"minecraft:terracotta"],
  ["Многоквартирный дом","apartment",11,9,7,"minecraft:stone_bricks"],
  ["Лаборатория","office",11,9,5,"minecraft:quartz_block"],
  ["Пожарная часть","garage",9,9,4,"minecraft:red_concrete"],
  ["Библиотека","school",9,9,5,"minecraft:oak_planks"],
  ["Гостиница","apartment",11,9,6,"minecraft:dark_oak_planks"],
  ["Кинотеатр","office",11,9,5,"minecraft:black_concrete"],
  ["Вокзал","station",11,9,5,"minecraft:polished_deepslate"],
  ["Ресторан","shop",9,9,4,"minecraft:terracotta"],
  ["Очистная станция","warehouse",11,9,5,"minecraft:light_blue_concrete"],
  ["Жилой комплекс","apartment",11,9,7,"minecraft:stone_bricks"],
  ["Пожарный склад","garage",9,9,4,"minecraft:red_nether_bricks"],
  ["Научный корпус","office",11,9,6,"minecraft:quartz_block"],
  ["Автостанция","station",9,9,4,"minecraft:gray_concrete"]
];

function makeCity(dim,origin) {
  const ox=Math.floor(origin.x)-48, oy=Math.floor(origin.y), oz=Math.floor(origin.z)-48;
  // 5 x 5 urban blocks: 25 distinct building shells with streets and sidewalks.
  for(let bx=0;bx<5;bx++) for(let bz=0;bz<5;bz++) {
    const x=ox+bx*28, z=oz+bz*28;
    const spec=TYPES[bx*5+bz];
    const [name,kind,w,d,h,wall]=spec;
    shell(dim,x+5,oy,z+5,w,d,h,wall,B.floor,B.roof);
    interior(dim,x+5,oy,z+5,kind);
    if(h>=5) upperFloor(dim,x+5,oy,z+5,kind,w,d);
    if(kind==="hospital"||kind==="office"&&name==="Лаборатория"||kind==="station"||kind==="warehouse") {
      basement(dim,x+6,oy,z+6,kind);
    }
    // Searchable supply cache in each building; contents are filled after block placement.
    put(dim,x+8,oy+1,z+8,"minecraft:chest");
    // Damaged facade, alley debris and street furniture.
    put(dim,x+5,oy+1,z+3,"minecraft:cracked_stone_bricks");
    put(dim,x+1,oy+1,z+14,"minecraft:dead_bush");
    put(dim,x+2,oy+1,z+14,"minecraft:gravel");
    put(dim,x+19,oy+1,z+4,"minecraft:lantern");
    put(dim,x+20,oy+1,z+4,"minecraft:barrel");
    // Ruined upper-floor opening on selected buildings.
    if((bx+bz)%2===0) {
      put(dim,x+8,oy+3,z+5,B.air);
      put(dim,x+8,oy+4,z+5,B.air);
    }
  }
  // Streets and sidewalks between blocks.
  for(let i=0;i<141;i++) for(let j=0;j<141;j++) {
    const roadX=(i%28)<5, roadZ=(j%28)<5;
    if(roadX||roadZ) {
      const edge=(i%28===0||j%28===0);
      put(dim,ox+i,oy-1,oz+j,edge?B.sidewalk:B.road);
      if((i%28===2)&&(j%28===2)) put(dim,ox+i,oy,oz+j,B.roadLine);
    }
  }
  // Three connected satellite districts extend the playable city beyond the original 5x5 core.
  // Each district has its own streets, service buildings and small green square.
  for(let dx=0;dx<3;dx++) for(let dz=0;dz<3;dz++) {
    const bx=ox+190+dx*22, bz=oz+190+dz*22;
    const spec=TYPES[(dx*3+dz+7)%TYPES.length];
    const [districtName,kind]=spec;
    const wall=kind==="hospital"?"minecraft:white_concrete":kind==="garage"?"minecraft:iron_block":kind==="shop"?"minecraft:light_gray_concrete":"minecraft:stone_bricks";
    shell(dim,bx+4,oy,bz+4,9,7,4,wall,B.floor,B.roof);
    interior(dim,bx+4,oy,bz+4,kind);
    put(dim,bx+7,oy+1,bz+7,"minecraft:chest");
    put(dim,bx+4,oy+1,bz+2,"minecraft:cracked_stone_bricks");
    put(dim,bx+12,oy+1,bz+5,"minecraft:lantern");
  }
  for(let i=0;i<70;i++) for(let j=0;j<70;j++) {
    if(i%22<4||j%22<4) put(dim,ox+190+i,oy-1,oz+190+j,(i%22===0||j%22===0)?B.sidewalk:B.road);
  }
  // A continuous two-leg avenue links the original 5x5 core to the satellite quarter.
  for(let x=140;x<=212;x++) for(let w=-2;w<=2;w++) {
    const z=112+w;
    put(dim,ox+x,oy-1,oz+z,Math.abs(w)===2?B.sidewalk:B.road);
    if(w===0 && x%8===0) put(dim,ox+x,oy-1,oz+z,B.roadLine);
  }
  for(let z=112;z<=190;z++) for(let w=-2;w<=2;w++) {
    const x=212+w;
    put(dim,ox+x,oy-1,oz+z,Math.abs(w)===2?B.sidewalk:B.road);
    if(w===0 && z%8===0) put(dim,ox+x,oy-1,oz+z,B.roadLine);
  }
  for(const [x,z] of [[156,112],[180,112],[204,112],[212,132],[212,156],[212,180]]) {
    put(dim,ox+x,oy,oz+z,"minecraft:iron_bars");
    put(dim,ox+x,oy+1,oz+z,"minecraft:iron_bars");
    put(dim,ox+x,oy+3,oz+z,"minecraft:lantern");
  }

  // A small market square connects the new residential, service and industrial blocks.
  for(let dx=0;dx<9;dx++) for(let dz=0;dz<9;dz++) put(dim,ox+221+dx,oy-1,oz+221+dz,"minecraft:polished_andesite");
  put(dim,ox+225,oy,oz+225,"minecraft:bell");
  put(dim,ox+227,oy,oz+225,"minecraft:lantern");

  // Two green spaces break up the dense city grid.
  for(let x=0;x<12;x++) for(let z=0;z<12;z++) put(dim,ox+100+x,oy-1,oz+42+z,"minecraft:grass_block");
  for(let x=0;x<10;x++) for(let z=0;z<10;z++) put(dim,ox+128+x,oy-1,oz+126+z,"minecraft:grass_block");
  put(dim,ox+132,oy,oz+130,"minecraft:oak_log");
  put(dim,ox+134,oy,oz+132,"minecraft:oak_leaves");
  put(dim,ox+102,oy,oz+44,"minecraft:oak_log");
  put(dim,ox+108,oy,oz+49,"minecraft:oak_log");
  shell(dim,ox+100,oy,oz+58,9,8,4,"minecraft:mossy_stone_bricks","minecraft:spruce_planks","minecraft:dark_oak_planks");
  interior(dim,ox+100,oy,oz+58,"apartment");
  // Furnished communal shelter: separate sleeping places and role-specific workstations.
  const sx=ox+100, sz=oz+58;
  for(const [dx,dz] of [[1,1],[3,1],[5,1],[1,5],[5,5],[3,5],[7,1],[7,5]]) putBed(dim,sx+dx,oy+1,sz+dz);
  put(dim,sx+2,oy+1,sz+3,"minecraft:brewing_stand"); // medic
  put(dim,sx+6,oy+1,sz+2,"minecraft:barrel");         // quartermaster
  put(dim,sx+6,oy+1,sz+5,"minecraft:smithing_table"); // mechanic
  put(dim,sx+2,oy+1,sz+5,"minecraft:lectern");        // scientist
  put(dim,sx+4,oy+1,sz+3,"minecraft:jukebox");         // radio console
  put(dim,sx+4,oy+1,sz+4,"minecraft:bell");            // guard alarm
  put(dim,sx+3,oy+1,sz+4,"minecraft:lantern");
  // A compact communal farm gives the farmer a real harvest-and-replant work loop.
  for(let dx=0;dx<7;dx++) for(let dz=0;dz<5;dz++) {
    const px=sx+11+dx, pz=sz+1+dz;
    put(dim,px,oy-1,pz,(dx===3&&dz===2)?"minecraft:water":"minecraft:farmland");
    if(!(dx===3&&dz===2)) put(dim,px,oy,pz,"minecraft:wheat");
  }
  for(let dz=0;dz<5;dz++) {
    put(dim,sx+10,oy,sz+1+dz,"minecraft:oak_fence");
    put(dim,sx+18,oy,sz+1+dz,"minecraft:oak_fence");
  }
  put(dim,sx+14,oy+1,sz+5,"minecraft:composter");
  // Road barricades, lamp posts and abandoned vehicles represented by blocks.
  for(let k=0;k<10;k++) {
    const x=ox+10+k*9, z=oz+2;
    put(dim,x,oy, z,"minecraft:iron_bars");
    put(dim,x,oy+1,z,"minecraft:iron_bars");
    put(dim,x+2,oy,z+1,"minecraft:yellow_concrete");
  }
  generated=true;
  try {
    world.setDynamicProperty("apoc_city_origin_x",Math.floor(origin.x));
    world.setDynamicProperty("apoc_city_origin_y",Math.floor(origin.y));
    world.setDynamicProperty("apoc_city_origin_z",Math.floor(origin.z));
  } catch {}
  for(const p of world.getAllPlayers()) {
    try { p.sendMessage("§2[APOCALYPSE] §fГород сгенерирован: 34 здания, дополнительные кварталы, улицы и убежище."); } catch {}
  }
}

const LOOT_TABLES = [
  [["minecraft:bread",2,4],["minecraft:iron_ingot",1,3],["minecraft:torch",4,8],["minecraft:apple",2,4],["minecraft:glass_bottle",1,2]],
  [["minecraft:paper",2,6],["minecraft:book",1,2],["minecraft:glass_bottle",1,3],["minecraft:compass",1,1],["minecraft:map",1,1]],
  [["minecraft:cooked_beef",1,3],["minecraft:carrot",2,5],["minecraft:water_bucket",1,1],["minecraft:potato",2,5],["minecraft:bread",1,2]],
  [["minecraft:leather",1,4],["minecraft:string",2,5],["minecraft:coal",2,6],["minecraft:iron_nugget",3,8],["minecraft:stick",4,8]],
  [["minecraft:torch",3,7],["minecraft:bread",1,2],["minecraft:iron_nugget",2,6],["minecraft:cookie",2,5],["minecraft:golden_carrot",1,2]],
  [["minecraft:golden_apple",1,1],["minecraft:paper",2,4],["minecraft:book",1,2],["minecraft:emerald",1,2],["minecraft:torch",4,8]],
  [["minecraft:leather",2,5],["minecraft:iron_ingot",1,2],["minecraft:chain",1,3],["minecraft:coal",2,4],["minecraft:bread",1,2]]
];

function fillCityCaches(dim, origin) {
  const ox=Math.floor(origin.x)-48, oy=Math.floor(origin.y), oz=Math.floor(origin.z)-48;
  for(let bx=0;bx<5;bx++) for(let bz=0;bz<5;bz++) {
    const pos={x:ox+bx*28+8,y:oy+1,z:oz+bz*28+8};
    try {
      const block=dim.getBlock(pos);
      if(!block || block.typeId!=="minecraft:chest") continue;
      const inventory=block.getComponent("minecraft:inventory")?.container;
      if(!inventory) continue;
      const table=LOOT_TABLES[(bx*5+bz)%LOOT_TABLES.length];
      for(let i=0;i<table.length;i++) {
        const [type,min,max]=table[i];
        const amount=min+Math.floor(Math.random()*(max-min+1));
        inventory.setItem(i,new ItemStack(type,amount));
      }
      // Rare supply caches receive one extra item in the sixth slot.
      if((bx+bz)%4===0) inventory.setItem(5,new ItemStack((bx+bz)%8===0?"minecraft:golden_apple":"minecraft:emerald",1));
    } catch {}
  }
}

function spawnIfMissing(dim,id,pos,tag,name) {
  try {
    if(dim.getEntities({tags:[tag],location:pos,maxDistance:160}).length) return;
    const e=dim.spawnEntity(id,pos);
    e.addTag(tag);
    if (tag.startsWith(SURVIVOR_MARK + "_")) e.addTag(SURVIVOR_MARK);
    if (id==="apoc:runner") {
      if(name) name="§cБегущий заражённый";
    } else if (id==="apoc:brute") {
      try { e.addEffect("resistance", 999999, {amplifier:0,showParticles:false}); } catch {}
      if(name) name="§4Тяжеловес";
    } else if (id==="apoc:crawler") {
      try { e.addEffect("speed", 999999, {amplifier:0,showParticles:false}); } catch {}
      if(name) name="§2Ползучий заражённый";
    } else if (id==="minecraft:husk") {
      try { e.addEffect("speed", 999999, {amplifier:1,showParticles:false}); } catch {}
      if(name) name="§cБыстрый заражённый";
    } else if (id==="minecraft:zombie" && tag.startsWith(INFECTED_MARK)) {
      try { e.addEffect("strength", 999999, {amplifier:0,showParticles:false}); } catch {}
    } else if (id==="minecraft:spider" || id==="minecraft:cave_spider") {
      try { e.addEffect("speed", 999999, {amplifier:1,showParticles:false}); } catch {}
      if(name) name=id==="minecraft:cave_spider"?"§5Теневой ползун":"§2Ползун";
    } else if (id==="minecraft:ravager") {
      try { e.addEffect("resistance", 999999, {amplifier:0,showParticles:false}); } catch {}
      if(name) name="§4Тяжёлый мутант";
    } else if (id==="minecraft:witch") {
      if(name) name="§5Токсичный заражённый";
    }
    if(name) { e.nameTag=name; e.nameTagVisible=true; }
  } catch {}
}
function populateCity(dim,origin) {
  const x=Math.floor(origin.x)-48, y=Math.floor(origin.y), z=Math.floor(origin.z)-48;
  // Hostile infected populate streets and building entrances.
  const infectedSpots=[
    [9,0,12],[18,0,38],[42,0,10],[66,0,36],[91,0,20],[15,0,70],
    [44,0,82],[75,0,75],[98,0,94],[54,0,52],[30,0,98],[86,0,48],
    [118,0,16],[132,0,42],[116,0,72],[128,0,98],[18,0,122],[48,0,126],
    [78,0,118],[108,0,132],[136,0,18],[24,0,102],[60,0,136],[96,0,16]
  ];
  const infectedTypes=[
    "apoc:runner","minecraft:zombie","minecraft:spider","minecraft:ravager",
    "minecraft:cave_spider","apoc:brute","minecraft:witch","apoc:runner",
    "minecraft:spider","apoc:crawler","minecraft:cave_spider","minecraft:zombie",
    "apoc:crawler","minecraft:zombie","apoc:brute","minecraft:spider",
    "minecraft:husk","apoc:runner","minecraft:witch","apoc:crawler",
    "minecraft:ravager","minecraft:cave_spider","apoc:brute","minecraft:zombie"
  ];
  for(let i=0;i<infectedSpots.length;i++) {
    const [dx,dy,dz]=infectedSpots[i];
    spawnIfMissing(dim,infectedTypes[i],
      {x:x+dx+0.5,y:y+dy,z:z+dz+0.5},INFECTED_MARK+"_"+i,"§2Заражённый");
  }
  // Survivors are kept at the safehouse and use vanilla villager AI for wandering.
  const survivors=[
    ["§aМедик","apoc_med"],["§eСнабженец","apoc_supply"],
    ["§bМеханик","apoc_mech"],["§6Сторож","apoc_watch"],
    ["§dУчёный","apoc_scientist"],["§aФермер","apoc_farmer"],
    ["§6Повар","apoc_cook"],["§eРазведчик","apoc_scout"]
  ];
  for(let i=0;i<survivors.length;i++) {
    const [name,tag]=survivors[i];
    spawnIfMissing(dim,"minecraft:villager_v2",
      {x:x+101+(i%4)*2+0.5,y:y,z:z+60+Math.floor(i/4)*3+0.5},
      SURVIVOR_MARK+"_"+tag,name);
  }
  // A few infected groups at the hospital, metro and laboratory.
  const hotspots=[[34,0,12],[62,0,40],[90,0,90]];
  for(let i=0;i<hotspots.length;i++) {
    for(let n=0;n<3;n++) {
      const [dx,dy,dz]=hotspots[i];
      spawnIfMissing(dim,"minecraft:zombie",
        {x:x+dx+n*1.5+0.5,y:y+dy,z:z+dz+0.5},
        "apoc_horde_"+i+"_"+n,"§2Заражённый");
    }
  }
}
const dialogueCooldown = new Map();
const questState = new Map();
const workerProductionCycle = new Map();
const survivorMotion = new Map();

function depositWorkerProduction(npc, item, amount) {
  // Distribute supplies across every nearby storage container instead of stopping at the first full chest.
  const origin = npc.location;
  let remaining = amount;
  let foundStorage = false;
  for (let radius = 1; radius <= 7 && remaining > 0; radius++) {
    for (let dx = -radius; dx <= radius && remaining > 0; dx++) {
      for (let dz = -radius; dz <= radius && remaining > 0; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        for (let dy = -1; dy <= 2 && remaining > 0; dy++) {
          try {
            const block = npc.dimension.getBlock({
              x: Math.floor(origin.x) + dx,
              y: Math.floor(origin.y) + dy,
              z: Math.floor(origin.z) + dz
            });
            if (!block || (block.typeId !== "minecraft:chest" && block.typeId !== "minecraft:barrel")) continue;
            const container = block.getComponent("minecraft:inventory")?.container;
            if (!container) continue;
            foundStorage = true;
            const leftover = container.addItem(new ItemStack(item, remaining));
            remaining = leftover ? leftover.amount : 0;
          } catch {}
        }
      }
    }
  }
  if (remaining > 0) {
    // Never delete production when storage is full; leave only the un-stored remainder by the worker.
    npc.dimension.spawnItem(new ItemStack(item, remaining), {
      x: origin.x + 0.5, y: origin.y + 0.2, z: origin.z + 0.5
    });
  }
  return foundStorage ? (remaining > 0 ? "склад частично заполнен" : "общий склад") : "рядом с NPC";
}
const ROLE_LINES = {
  apoc_med: {
    hello: "§aМедик: §fРад, что ты добрался. В больнице ещё могут быть полезные припасы.",
    task: "§aЗадание медика: §fНайди в разрушенной больнице аптечные запасы и вернись ко мне.",
    done: "§aМедик: §fОтличная работа. Теперь у убежища есть шанс продержаться."
  },
  apoc_supply: {
    hello: "§eСнабженец: §fЯ веду учёт всего, что осталось в городе.",
    task: "§eЗадание снабженца: §fОсмотри супермаркет и склад. Ищи нетронутые ящики.",
    done: "§eСнабженец: §fЗапасы — это жизнь. Хорошая работа."
  },
  apoc_mech: {
    hello: "§bМеханик: §fГенератор убежища можно восстановить, если найти детали.",
    task: "§bЗадание механика: §fПроверь гараж и мастерскую, найди детали для ремонта.",
    done: "§bМеханик: §fТеперь у нас будет стабильное питание."
  },
  apoc_watch: {
    hello: "§6Сторож: §fПосле заката улицы становятся опаснее. Не задерживайся снаружи.",
    task: "§6Задание сторожа: §fОсмотри перекрёсток у метро и сообщи, если увидишь заражённых.",
    done: "§6Сторож: §fПринято. Я усилю наблюдение за этим сектором."
  },
  apoc_scientist: {
    hello: "§dУчёный: §fВ лаборатории остались записи о первых днях заражения.",
    task: "§dЗадание учёного: §fНайди лабораторный архив. Там может быть ответ о происхождении вспышки.",
    done: "§dУчёный: §fЭти записи меняют всё. Нужно изучить их."
  },
  apoc_farmer: {
    hello: "§aФермер: §fЯ пытаюсь наладить постоянный запас еды для поселения.",
    task: "§aЗадание фермера: §fПринеси пшеницу для нового посева.",
    done: "§aФермер: §fОтлично. Теперь сможем пополнить продовольствие."
  },
  apoc_cook: {
    hello: "§6Повар: §fЯ готовлю еду для всех, кто возвращается из города.",
    task: "§6Задание повара: §fПринеси приготовленную курицу для общего запаса.",
    done: "§6Повар: §fЗапасы готовы. Никто не останется голодным."
  },
  apoc_scout: {
    hello: "§eРазведчик: §fЯ проверяю дороги и отмечаю безопасные маршруты.",
    task: "§eЗадание разведчика: §fПринеси бумагу для карты ближайших кварталов.",
    done: "§eРазведчик: §fМаршрут отмечен. Теперь ориентироваться в городе проще."
  }
};

function roleFor(npc) {
  for (const tag of Object.keys(ROLE_LINES)) {
    try {
      // NPC spawn tags include the survivor namespace prefix.
      if (npc.hasTag(SURVIVOR_MARK + "_" + tag) || npc.hasTag(tag)) return tag;
    } catch {}
  }
  return null;
}

const QUEST_REQUIREMENTS = {
  apoc_med: { item: "minecraft:paper", amount: 3, label: "бумага для медицинских записей", reward: "minecraft:emerald", rewardAmount: 2 },
  apoc_supply: { item: "minecraft:bread", amount: 4, label: "хлеб для запасов убежища", reward: "minecraft:cooked_beef", rewardAmount: 4 },
  apoc_mech: { item: "minecraft:iron_ingot", amount: 3, label: "железные слитки для ремонта", reward: "minecraft:emerald", rewardAmount: 3 },
  apoc_watch: { item: "minecraft:rotten_flesh", amount: 2, label: "образцы заражённых", reward: "minecraft:bread", rewardAmount: 3 },
  apoc_scientist: { item: "minecraft:book", amount: 1, label: "книга для лабораторного архива", reward: "minecraft:emerald", rewardAmount: 4 },
  apoc_farmer: { item: "minecraft:wheat", amount: 4, label: "пшеница для посева", reward: "minecraft:bread", rewardAmount: 4 },
  apoc_cook: { item: "minecraft:cooked_chicken", amount: 3, label: "приготовленная курица", reward: "minecraft:baked_potato", rewardAmount: 4 },
  apoc_scout: { item: "minecraft:paper", amount: 3, label: "бумага для карты", reward: "minecraft:compass", rewardAmount: 1 }
};

function countItem(container, typeId) {
  let total = 0;
  for (let i = 0; i < container.size; i++) {
    const stack = container.getItem(i);
    if (stack && stack.typeId === typeId) total += stack.amount;
  }
  return total;
}

function removeItems(container, typeId, amount) {
  let remaining = amount;
  for (let i = 0; i < container.size && remaining > 0; i++) {
    const stack = container.getItem(i);
    if (!stack || stack.typeId !== typeId) continue;
    const take = Math.min(stack.amount, remaining);
    if (stack.amount === take) container.setItem(i, undefined);
    else {
      stack.amount -= take;
      container.setItem(i, stack);
    }
    remaining -= take;
  }
  return remaining === 0;
}

function giveReward(player, requirement) {
  const inventory = player.getComponent("minecraft:inventory")?.container;
  if (!inventory) return false;
  const reward = new ItemStack(requirement.reward, requirement.rewardAmount);
  const leftover = inventory.addItem(reward);
  if (leftover) {
    try { player.dimension.spawnItem(leftover, player.location); } catch {}
  }
  return true;
}
world.afterEvents.playerInteractWithEntity.subscribe(({ player, target }) => {
  try {
    if (!target || !target.hasTag(SURVIVOR_MARK)) return;
    const role = roleFor(target);
    if (!role) return;
    const key = player.id + ":" + role;
    const last = dialogueCooldown.get(key) || 0;
    const now = system.currentTick;
    if (now-last<40) return;
    dialogueCooldown.set(key,now);
    let state = questState.get(key);
    if (state === undefined) {
      try {
        const saved = player.getDynamicProperty("apoc_quest_" + role);
        state = typeof saved === "number" ? saved : 0;
      } catch { state = 0; }
      questState.set(key, state);
    }
    const lines = ROLE_LINES[role];
    const requirement = QUEST_REQUIREMENTS[role];
    if(role==="apoc_scientist" && player.getDynamicProperty("apoc_lab_archive")===true &&
      player.getDynamicProperty("apoc_lab_reported")!==true) {
      const inventory=player.getComponent("minecraft:inventory")?.container;
      if(!inventory) {
        player.sendMessage("§c[УЧЁНЫЙ] §fНе удалось проверить инвентарь. Поговори со мной снова.");
        return;
      }
      const leftover=inventory.addItem(new ItemStack("minecraft:emerald",6));
      if(leftover) { try { player.dimension.spawnItem(leftover,player.location); } catch {} }
      player.setDynamicProperty("apoc_lab_reported",true);
      try {
        if(player.getDynamicProperty("apoc_campaign_stage")===2) {
          player.setDynamicProperty("apoc_campaign_stage",3);
          player.sendMessage("§eНовая цель: §fЗапусти генератор, загрузив уголь в доменную печь убежища.");
        }
      } catch {}
      player.sendMessage("§dУчёный: §fЭти записи подтверждают, что вспышка началась в исследовательском комплексе. Теперь у нас есть шанс связаться с другими выжившими.");
      player.sendMessage("§aНаграда: §f6 изумрудов за восстановленный архив.");
      return;
    }
    if (state === 0) {
      player.sendMessage(lines.hello);
      player.sendMessage(lines.task);
      player.sendMessage("§7Нужно принести: §f" + requirement.amount + " × " + requirement.label + "§7.");
      questState.set(key, 1);
      try { player.setDynamicProperty("apoc_quest_" + role, 1); } catch {}
      return;
    }
    if (state === 1) {
      const inventory = player.getComponent("minecraft:inventory")?.container;
      if (!inventory) {
        player.sendMessage("§cНе удалось проверить инвентарь. Попробуй ещё раз.");
        return;
      }
      const found = countItem(inventory, requirement.item);
      if (found < requirement.amount) {
        player.sendMessage("§eПока недостаточно: §f" + found + "/" + requirement.amount + "§e. Нужно принести " + requirement.label + ".");
        return;
      }
      if (!removeItems(inventory, requirement.item, requirement.amount)) {
        player.sendMessage("§cНе удалось забрать предметы. Попробуй ещё раз.");
        return;
      }
      if (!giveReward(player, requirement)) {
        player.sendMessage("§cЗадание выполнено, но награду выдать не удалось.");
        return;
      }
      questState.set(key, 2);
      try { player.setDynamicProperty("apoc_quest_" + role, 2); } catch {}
      player.sendMessage(lines.done);
      player.sendMessage("§aЗадание выполнено! §fНаграда получена.");
      return;
    }
    const offers = {
      apoc_med: { item:"minecraft:honey_bottle", amount:1, label:"медовый тоник" },
      apoc_supply: { item:"minecraft:bread", amount:4, label:"4 буханки хлеба" },
      apoc_mech: { item:"minecraft:coal", amount:5, label:"5 угля" },
      apoc_watch: { item:"minecraft:torch", amount:8, label:"8 факелов" },
      apoc_scientist: { item:"minecraft:paper", amount:6, label:"6 листов бумаги" },
      apoc_farmer: { item:"minecraft:wheat_seeds", amount:8, label:"8 семян пшеницы" },
      apoc_cook: { item:"minecraft:baked_potato", amount:4, label:"4 печёных картофелины" },
      apoc_scout: { item:"minecraft:torch", amount:8, label:"8 факелов" }
    };
    const offer=offers[role];
    if(offer) {
      const inventory=player.getComponent("minecraft:inventory")?.container;
      if(inventory && countItem(inventory,"minecraft:emerald")>=1) {
        if(removeItems(inventory,"minecraft:emerald",1)) {
          const leftover=inventory.addItem(new ItemStack(offer.item,offer.amount));
          if(leftover) { try { player.dimension.spawnItem(leftover,player.location); } catch {} }
          player.sendMessage("§6[ОБМЕН] §fПолучено: "+offer.label+". Оплата: 1 изумруд.");
          return;
        }
      }
      player.sendMessage("§aТы уже помог этому выжившему. §fТеперь можно обменять 1 изумруд на припасы.");
      player.sendMessage("§7Предложение: §f"+offer.label+".");
      return;
    }
    player.sendMessage("§aТы уже помог этому выжившему. §fСпасибо за помощь!");
  } catch {}
});

function isNight() {
  try {
    const time = world.getTimeOfDay();
    return time >= 12500 && time <= 23000;
  } catch { return false; }
}
function nightPressure() {
  if (!isNight() || cityClock%1200!==0) return;
  for (const p of world.getAllPlayers()) {
    try {
      // Keep a strict local cap so night events cannot accumulate endless mobs.
      const hostileTypes=new Set(["minecraft:zombie","minecraft:husk","minecraft:spider",
        "minecraft:cave_spider","minecraft:ravager","minecraft:witch","apoc:runner",
        "apoc:brute","apoc:crawler"]);
      const nearby=p.dimension.getEntities({location:p.location,maxDistance:48})
        .filter(e=>hostileTypes.has(e.typeId));
      if(nearby.length>=6) continue;
      const angle=Math.random()*Math.PI*2;
      const distance=20+Math.random()*10;
      const pos={x:p.location.x+Math.cos(angle)*distance,y:p.location.y,z:p.location.z+Math.sin(angle)*distance};
      const ground=p.dimension.getBlock({x:Math.floor(pos.x),y:Math.floor(pos.y)-1,z:Math.floor(pos.z)});
      const feet=p.dimension.getBlock({x:Math.floor(pos.x),y:Math.floor(pos.y),z:Math.floor(pos.z)});
      const head=p.dimension.getBlock({x:Math.floor(pos.x),y:Math.floor(pos.y)+1,z:Math.floor(pos.z)});
      if(!ground||!feet||!head||ground.isAir||!feet.isAir||!head.isAir) continue;
      const roll=Math.random();
      const type=roll<0.05?"apoc:brute":roll<0.14?"apoc:crawler":roll<0.28?"minecraft:husk":"minecraft:zombie";
      const zombie=p.dimension.spawnEntity(type,pos);
      zombie.nameTag=type==="apoc:brute"?"§4Тяжеловес":type==="apoc:crawler"?"§2Ползучий заражённый":"§2Заражённый";
      zombie.addTag(INFECTED_MARK+"_night");
      p.sendMessage("§c[ОПАСНОСТЬ] §fС наступлением ночи заражённые стали активнее.");
    } catch {}
  }
}
function ensureShelterFacilities(dim,anchor) {
  const x=Math.floor(anchor.x)+52, y=Math.floor(anchor.y), z=Math.floor(anchor.z)+10;
  const facilities=[
    [2,2,3,"minecraft:brewing_stand"],
    [6,2,2,"minecraft:chest"],
    [6,2,3,"minecraft:barrel"],
    [6,2,5,"minecraft:smithing_table"],
    [2,2,5,"minecraft:lectern"],
    [4,2,3,"minecraft:jukebox"],
    [4,2,4,"minecraft:bell"],
    [3,2,4,"minecraft:lantern"],
    [4,2,6,"BED"],
    [7,2,2,"BED"],
    [7,2,6,"BED"]
  ];
  for(const [dx,dy,dz,type] of facilities) {
    try {
      if(type==="BED") { putBed(dim,x+dx,y+dy-1,z+dz); continue; }
      const block=dim.getBlock({x:x+dx,y:y+dy-1,z:z+dz});
      if(block && (block.isAir||block.typeId===type)) block.setType(type);
    } catch {}
  }
}

function survivorScheduleTarget(role, night, patrolIndex, anchor) {
  // Shelter origin is 52 blocks east and 10 blocks south of the first spawn.
  const x=Math.floor(anchor.x)+52, y=Math.floor(anchor.y), z=Math.floor(anchor.z)+10;
  // Each sleep point is beside (not inside) a bed block.
  const beds=[
    {x:x+2.5,y:y+1,z:z+1.5},
    {x:x+4.5,y:y+1,z:z+1.5},
    {x:x+6.5,y:y+1,z:z+1.5},
    {x:x+2.5,y:y+1,z:z+5.5},
    {x:x+6.5,y:y+1,z:z+5.5},
    {x:x+4.5,y:y+1,z:z+5.5},
    {x:x+7.5,y:y+1,z:z+1.5},
    {x:x+7.5,y:y+1,z:z+5.5}
  ];
  const sleepIndex={apoc_med:0,apoc_supply:1,apoc_mech:2,apoc_watch:3,apoc_scientist:4,apoc_farmer:5,apoc_cook:6,apoc_scout:7}[role] ?? 0;
  if(night) return beds[sleepIndex];
  const work={
    apoc_med:{x:x+3.5,y:y+1,z:z+3.5},
    apoc_supply:{x:x+5.5,y:y+1,z:z+2.5},
    apoc_mech:{x:x+5.5,y:y+1,z:z+5.5},
    apoc_scientist:{x:x+2.5,y:y+1,z:z+6.5},
    apoc_farmer:{x:x+14.5,y:y+1,z:z+3.5},
    apoc_cook:{x:x+7.5,y:y+1,z:z+3.5}
  };
  if(role==="apoc_watch"||role==="apoc_scout") {
    const patrol=role==="apoc_scout"?[
      {x:x+12.5,y:y,z:z+2.5},
      {x:x+15.5,y:y,z:z+8.5},
      {x:x+10.5,y:y,z:z+13.5}
    ]:[
      {x:x+9.5,y:y,z:z+2.5},
      {x:x+8.5,y:y,z:z+9.5},
      {x:x-1.5,y:y,z:z+7.5}
    ];
    return patrol[patrolIndex%patrol.length];
  }
  return work[role] || beds[0];
}
function survivorWalkable(npc, x, z) {
  try {
    const px=Math.floor(x), py=Math.floor(npc.location.y), pz=Math.floor(z);
    const ground=npc.dimension.getBlock({x:px,y:py-1,z:pz});
    const feet=npc.dimension.getBlock({x:px,y:py,z:pz});
    const head=npc.dimension.getBlock({x:px,y:py+1,z:pz});
    return !!ground && !ground.isAir && !!feet && feet.isAir && !!head && head.isAir;
  } catch { return false; }
}
function runSurvivorSchedule(npc, role) {
  if(!spawnAnchor || !role) return;
  let night=false;
  try { const t=world.getTimeOfDay(); night=t>=12500&&t<=23000; } catch {}
  const patrolIndex=Math.floor(cityClock/600)%3;
  const target=survivorScheduleTarget(role,night,patrolIndex,spawnAnchor);
  try {
    const position=npc.location;
    const dx=target.x-position.x, dy=target.y-position.y, dz=target.z-position.z;
    const distance=Math.hypot(dx,dz);
    const previous=survivorMotion.get(npc.id);
    const targetKey=Math.floor(target.x)+":"+Math.floor(target.z);
    const moved=previous ? Math.hypot(position.x-previous.x,position.z-previous.z) : 1;
    const stuck=previous && previous.targetKey===targetKey && distance>2 && moved<0.2
      ? previous.stuck+1 : 0;
    survivorMotion.set(npc.id,{x:position.x,z:position.z,targetKey,stuck});
    const teleportLimit=night?8:15;
    if(distance>teleportLimit || stuck>=10) {
      // Long-range recovery is reserved for a genuinely stuck villager; checkForBlocks avoids unsafe placement.
      npc.teleport(target,{dimension:npc.dimension,checkForBlocks:true});
      survivorMotion.set(npc.id,{x:target.x,z:target.z,targetKey,stuck:0});
    } else if(distance>1.8) {
      // Pick a nearby clear walking direction, favouring the work/patrol destination.
      const base=Math.atan2(dz,dx);
      const offsets=[0,-0.45,0.45,-0.9,0.9,-1.45,1.45,Math.PI];
      let chosen=null, best=-Infinity;
      for(const offset of offsets) {
        const angle=base+offset;
        const vx=Math.cos(angle), vz=Math.sin(angle);
        if(!survivorWalkable(npc,position.x+vx*1.25,position.z+vz*1.25)) continue;
        const score=vx*(dx/distance)+vz*(dz/distance)-Math.abs(offset)*0.025;
        if(score>best) { best=score; chosen={x:vx,z:vz}; }
      }
      const direction=chosen || {x:dx/distance,z:dz/distance};
      const strength=Math.min(0.045,0.018+distance*0.0015);
      npc.applyImpulse({x:direction.x*strength,y:Math.max(-0.01,Math.min(0.01,dy*0.002)),z:direction.z*strength});
    }
  } catch {}
}

function tendFarmerPlot(npc) {
  if(!spawnAnchor) return 0;
  const x=Math.floor(spawnAnchor.x)+52+11;
  const y=Math.floor(spawnAnchor.y);
  const z=Math.floor(spawnAnchor.z)+10+1;
  let harvested=0;
  for(let dx=0;dx<7 && harvested<2;dx++) {
    for(let dz=0;dz<5 && harvested<2;dz++) {
      if(dx===3&&dz===2) continue;
      try {
        const block=npc.dimension.getBlock({x:x+dx,y,z:z+dz});
        if(!block || block.typeId!=="minecraft:wheat") continue;
        const growth=block.permutation.getState("growth");
        if(growth!==7) continue;
        block.setPermutation(BlockPermutation.resolve("minecraft:wheat",{growth:0}));
        depositWorkerProduction(npc,"minecraft:wheat",1);
        harvested++;
      } catch {}
    }
  }
  return harvested;
}
function tickSurvivorRoutines() {
  cityClock++;
  if(cityClock%20!==0) return;
  nightPressure();
  for(const p of world.getAllPlayers()) {
    try {
      const survivors=p.dimension.getEntities({tags:[SURVIVOR_MARK],location:p.location,maxDistance:180});
      for(const npc of survivors) {
        const role=roleFor(npc);
        // Survivors follow a day/night timetable: work or patrol by day, return indoors at night.
        runSurvivorSchedule(npc,role);
        if(role==="apoc_farmer" && cityClock%200===0) {
          const harvested=tendFarmerPlot(npc);
          if(harvested>0) p.sendMessage("§a[ФЕРМА] §fФермер собрал и пересадил урожай: "+harvested+" пшеницы отправлено на склад.");
        }
        // Independent survivor work cycles: each role periodically contributes a useful resource.
        if(cityClock%1200===0 && role && workerProductionCycle.get(npc.id)!==cityClock) {
          workerProductionCycle.set(npc.id,cityClock);
          const production={
            apoc_med:["minecraft:honey_bottle",1],
            apoc_supply:["minecraft:bread",2],
            apoc_mech:["minecraft:iron_nugget",3],
            apoc_scientist:["minecraft:paper",2],
            apoc_farmer:["minecraft:wheat",3],
            apoc_cook:["minecraft:baked_potato",2],
            apoc_scout:["minecraft:arrow",2]
          }[role];
          if(production) {
            try {
              const [item,amount]=production;
              const destination=depositWorkerProduction(npc,item,amount);
              if(cityClock%2400===0) p.sendMessage("§a[ПОСЕЛЕНИЕ] §f"+npc.nameTag+" подготовил припасы: "+amount+" × "+item.replace("minecraft:","")+". Сложено: "+destination+".");
            } catch {}
          }
        }
        // The settlement guard calls for help when infected approach the safehouse.
        if(role==="apoc_watch") {
          const nearby=npc.dimension.getEntities({location:npc.location,maxDistance:14})
            .filter(e=>e.typeId==="minecraft:zombie"||e.typeId==="minecraft:husk"||
              e.typeId==="apoc:runner"||e.typeId==="apoc:brute"||e.typeId==="apoc:crawler");
          if(nearby.length>0) {
            const guards=npc.dimension.getEntities({tags:["apoc_settlement_guard"],location:npc.location,maxDistance:24});
            if(guards.length===0) {
              try {
                const guard=npc.dimension.spawnEntity("minecraft:iron_golem",{
                  x:npc.location.x+2,y:npc.location.y,z:npc.location.z+2
                });
                guard.addTag("apoc_settlement_guard");
                guard.nameTag="§6Защитник поселения";
                guard.nameTagVisible=true;
                p.sendMessage("§6[ПОСЕЛЕНИЕ] §fСторож поднял тревогу. Защитник охраняет убежище.");
              } catch {}
            }
          }
        }
        if(Math.random()<0.002) {
          const lines=role?ROLE_LINES[role]:null;
          if(lines) p.sendMessage(lines.hello);
        }
      }
    } catch {}
  }
}
world.afterEvents.playerSpawn.subscribe(({player,initialSpawn})=>{
  if(!initialSpawn||generationStarted) return;
  generationStarted=true;
  cityDimension=player.dimension;
  const currentAnchor={x:Math.floor(player.location.x),y:Math.floor(player.location.y),z:Math.floor(player.location.z)};
  spawnAnchor=currentAnchor;
  try {
    const savedX=world.getDynamicProperty("apoc_city_origin_x");
    const savedY=world.getDynamicProperty("apoc_city_origin_y");
    const savedZ=world.getDynamicProperty("apoc_city_origin_z");
    if(typeof savedX==="number"&&typeof savedY==="number"&&typeof savedZ==="number") {
      spawnAnchor={x:savedX,y:savedY,z:savedZ};
    } else {
      world.setDynamicProperty("apoc_city_origin_x",currentAnchor.x);
      world.setDynamicProperty("apoc_city_origin_y",currentAnchor.y);
      world.setDynamicProperty("apoc_city_origin_z",currentAnchor.z);
    }
    if (world.getDynamicProperty(CITY_MARK) === true) {
      citySaved = true;
      generated = true;
      cachesFilled = true; // Never refill opened/looted chests when a player rejoins.
      // Upgrade old generated shelters without rebuilding the city over player changes.
      ensureShelterFacilities(cityDimension,spawnAnchor);
      return;
    }
  } catch {}
  system.runTimeout(()=>makeCity(cityDimension,spawnAnchor),80);
  system.runTimeout(()=>populateCity(cityDimension,spawnAnchor),1400);
});
system.runInterval(()=>{
  let placed=0;
  while(jobs.length&&placed<180) {
    const b=jobs.shift();
    try {
      const block=b.dim.getBlock({x:b.x,y:b.y,z:b.z});
      if(block) {
        if(b.permutation) block.setPermutation(BlockPermutation.resolve(b.permutation.type,b.permutation.states));
        else block.setType(b.type);
      }
    } catch {}
    placed++;
  }
  // Fill caches only after every queued building and street block exists.
  if (generated && jobs.length === 0 && !cachesFilled && cityDimension && spawnAnchor) {
    fillCityCaches(cityDimension,spawnAnchor);
    cachesFilled = true;
  }
  // Remember that the city was generated so rejoining never rebuilds it over player changes.
  if (generated && jobs.length === 0 && !citySaved) {
    try { world.setDynamicProperty(CITY_MARK,true); citySaved = true; } catch {}
  }
  tickSurvivorRoutines();
},1);
