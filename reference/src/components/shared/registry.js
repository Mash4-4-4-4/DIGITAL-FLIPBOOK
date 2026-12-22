// Every sticker set, one tray tab each. `w` is the starting width as a % of the page.
const STICKER_SETS=[
  {name:'CDs',w:32,items:CD_MANIFEST},{name:'Cameras',w:48,items:CAMERAS_MANIFEST},
  {name:'Flowers',w:26,items:FLOWERS_MANIFEST},{name:'Scraps',w:22,items:SCRAPS_MANIFEST},
  {name:'Alphabets',w:14,items:ALPHABETS_MANIFEST},{name:'Christmas',w:34,items:CHRISTMAS_MANIFEST},
  {name:'JK',w:40,items:JK_MANIFEST},{name:'Coffee',w:22,items:COFFEE_MANIFEST},{name:'Songs',w:34,items:SONGS_MANIFEST}];
const findSticker=id=>STICKER_SETS.flatMap(s=>s.items).find(c=>c.id==id);
