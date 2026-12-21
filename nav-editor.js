// =================== MAP EDITOR (dev mode only) ===================
// Draws everything navigation.js needs. A crosshair stays in the middle of the screen: pan the map under it, press a button.
// Finger-friendly (no dragging of tiny dots).
//
//   Add     – a Building (clickable on the map: name, number, floors, 3D height), a Room (inside a building) or a Place (garden, parking,
//             canteen ...). Box (rotatable rectangle) or Draw (corner by corner). Rooms may be any shape whose edges don't cross (L, U...) and may not overlap; they need a door unless
//             marked open. Buildings and Places can be any shape and need no door.
//   Door    – lands on the wall of any building, room or place (within WALL_M). Never auto-joins a path.
//   Stairs  – stairs / lift on several floors at once. Never auto-joins a path.
//   Path    – walkway lines. Snaps to existing points and lines so you can join them yourself.
//   Gate    – numbered school gate (blue circle on the map). Floor G only.
//   Area    – big open space (field, courtyard): people walk straight across it.
//   Wall    – a line people cannot walk through (fence, wall). Per floor. Blocks straight-line shortcuts, not drawn paths.
//   Edit    – tap a room, door, gate, point, line or area to change or delete it.
//   Check   – lists rooms without a door, overlaps, duplicate gate numbers, unlinked points.
//
// Walkway data (data/navgraph.json), version 4, explicit graph (no pin skeleton, no auto-join):
//   { version, autoFromPins:false, settings:{joinDistance:0}, nodes:{id:{lat,lng,floor,type,name?,placeId?,num?}},
//     edges:[{from,to}], transitions:[{id,type,nodes}], areas:[{id,floor,poly:[[lat,lng]..]}], walls:[{id,floor,line:[[lat,lng]..]}] }
// A walk-in building / place may list openSides:[side numbers] (side i = corner i -> corner i+1); none = every side open.
// Buildings, rooms and places are all places (data/places.json); `kind` says which: 'building' | 'room' | 'place'. A box has a `shape` {lat,lng,w,d,rot}.
// Buildings also carry `number`, `floors` (count) and `heightM`. Save → /save_navgraph, /save_place, /delete_place.
(function () {
  'use strict';
  const NC = window.NavCore;
  const $ = id => document.getElementById(id);
  const mapObj = () => window.mapEngine && window.mapEngine.map;
  const NS = () => window.NavSystem;
  const floorNow = () => (NS() ? NS().userFloor() : 1);
  const lvl = () => floorNow() - 1;                                               // navigation floor -> place level (G = 0)
  const nFloors = () => (typeof FLOORS !== 'undefined' ? FLOORS.length : 3);
  const lab = n => (window.FloorUtil ? FloorUtil.label(n - 1) : String(n));      // navigation floor -> label (1 -> G, 2 -> 1 ...)
  const EMPTY = { type: 'FeatureCollection', features: [] };
  const uid = () => Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
  const lsDel = k => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const toast = (m, type) => { if (typeof showToast === 'function') showToast(m, type || 'info'); };
  // Thai text for the editor (follows the map's language switch: th / t-th = Thai, en = English).
  const TH = {
"Move": "ย้าย",
"Moving ": "กำลังย้าย ",
"Pan the map. It follows the +. Then tap Place here.": "เลื่อนแผนที่ สิ่งที่เลือกจะเลื่อนตาม + แล้วแตะ วางตรงนี้",
"Place here": "วางตรงนี้",
"Cancel": "ยกเลิก",
"Copy this floor": "คัดลอกชั้นนี้",
"Copy to other floors": "คัดลอกไปชั้นอื่น",
"Merge": "รวมห้อง",
"Cut": "ตัดห้อง",
"Hide tools": "ซ่อนเครื่องมือ",
"Show tools": "แสดงเครื่องมือ",
"Type": "ประเภท",
"Reaches floors": "ไปถึงชั้น",
"Tick every floor these stairs reach. Adding a floor puts them at the same spot there; draw a path to them on that floor.": "ติ๊กทุกชั้นที่บันไดนี้ไปถึง ชั้นที่เพิ่มจะวางบันไดที่ตำแหน่งเดิม แล้ววาดทางเดินไปหาบนชั้นนั้น",
"Stairs need at least two floors": "บันไดต้องมีอย่างน้อย 2 ชั้น",
"Floors updated": "อัปเดตชั้นแล้ว",
"Not on this floor any more. Now showing floor ": "ไม่อยู่บนชั้นนี้แล้ว กำลังแสดงชั้น ",
"Name (all floors)": "ชื่อ (ทุกชั้น)",
"Cut room": "ตัดห้อง",
"Put the + outside one wall and tap Add point, then outside the other wall and tap Add point. Add more points for an L-shaped cut.": "วาง + นอกผนังด้านหนึ่งแล้วแตะ เพิ่มจุด จากนั้นวางนอกผนังอีกด้านแล้วแตะ เพิ่มจุด เพิ่มจุดได้อีกถ้าจะตัดเป็นรูปตัว L",
"Add point": "เพิ่มจุด",
"Remove point": "ลบจุด",
"Cut here": "ตัดตรงนี้",
"The line must cross the room from one wall to another.": "เส้นต้องลากผ่านห้องจากผนังด้านหนึ่งไปอีกด้าน",
"Cut into ": "ตัดเป็น ",
" rooms. The new part is selected: give it a name.": " ห้องแล้ว เลือกส่วนใหม่ไว้แล้ว ตั้งชื่อได้เลย",
" points": " จุด",
"Merge rooms": "รวมห้อง",
"Tap the room to merge with. It must touch this one, on the same floor.": "แตะห้องที่จะรวมด้วย ต้องติดกับห้องนี้และอยู่ชั้นเดียวกัน",
"Merge into one room": "รวมเป็นห้องเดียว",
"Name": "ชื่อ",
"The rooms don't touch. Pick a room right next to this one.": "ห้องไม่ติดกัน เลือกห้องที่อยู่ติดกับห้องนี้",
"Pick another room on this floor.": "เลือกห้องอื่นบนชั้นนี้",
"Could not load the merge tool. Check the internet connection.": "โหลดเครื่องมือรวมห้องไม่ได้",
"Rooms merged": "รวมห้องแล้ว",
"Doors on the wall between them were removed.": "ประตูบนผนังระหว่างสองห้องถูกลบแล้ว",
"The merged outline crosses itself. Fix the corners first.": "ขอบห้องที่รวมแล้วตัดกันเอง แก้มุมก่อน",
"Copies this room and its doors to the floors you tick, at the same spot.": "คัดลอกห้องนี้พร้อมประตูไปยังชั้นที่ติ๊ก ที่ตำแหน่งเดิม",
"Now showing floor ": "กำลังแสดงชั้น ",
"Copies the rooms, places and stairs inside it on floor ": "คัดลอกห้อง สถานที่ และบันไดที่อยู่ข้างในจากชั้น ",
" to the floors you tick. Doors come along; draw the paths on the new floor.": " ไปยังชั้นที่ติ๊ก ประตูจะตามไปด้วย ส่วนทางเดินต้องวาดใหม่บนชั้นนั้น",
"Renumber rooms by floor (721 to 731)": "เปลี่ยนเลขห้องตามชั้น (721 เป็น 731)",
"Copy to ticked floors": "คัดลอกไปชั้นที่ติ๊ก",
"Tick at least one floor": "ติ๊กอย่างน้อย 1 ชั้น",
"Nothing inside it on this floor": "ไม่มีห้องหรือบันไดข้างในบนชั้นนี้",
"Copied ": "คัดลอกแล้ว ",
" rooms, ": " ห้อง, ",
" stairs": " บันได",
" skipped (already there)": " ข้าม (มีอยู่แล้ว)",
"Snap": "ยึดเกาะ",
"Box": "กล่อง",
">Place here</button>": ">วางตรงนี้</button>",
"Draw": "วาด",
"Walk around the stairs with Add point, then tap Place here.": "ไล่ตามขอบบันไดด้วย เพิ่มจุด แล้วแตะ วางตรงนี้",
"Add at least 3 corners": "เพิ่มอย่างน้อย 3 มุม",
"Where the flight starts on this floor": "จุดเริ่มขึ้น/ลงบันไดชั้นนี้",
"Optional. Put the + where people step on (it sticks to the outline). Routes go there and say which floor the stairs lead to.": "ไม่บังคับ วาง + ตรงจุดที่คนเริ่มเดินขึ้นหรือลง (จะติดกับขอบ) เส้นทางจะพาไปที่จุดนี้และบอกว่าบันไดไปชั้นไหน",
"Up start at +": "ตั้งจุดขึ้นที่ +",
"Down start at +": "ตั้งจุดลงที่ +",
"up to floor ": "ขึ้นชั้น ",
"down to floor ": "ลงชั้น ",
"Stairs start": "จุดเริ่มบันได",
"Drawn outline. To change it, delete and draw again.": "วาดขอบเอง ถ้าจะแก้ ให้ลบแล้ววาดใหม่",
"Point ": "จุดที่ ",
"Move point to +": "ย้ายจุดไปที่ +",
"Add point after": "เพิ่มจุดถัดไป",
"Delete point": "ลบจุด",
"Back to wall": "กลับไปที่กำแพง",
"Cut out a piece": "ตัดบางส่วนออก",
"Mark here": "มาร์กตรงนี้",
"Remove red part": "ลบส่วนสีแดง",
"Other side": "อีกด้าน",
"Cancel": "ยกเลิก",
"Cut the wall": "ตัดกำแพง",
"Put the + on the wall where the cut starts, then tap Mark here.": "วาง + บนกำแพงตรงจุดเริ่มตัด แล้วแตะ มาร์กตรงนี้",
"Now put the + where the cut ends and tap Mark here.": "วาง + ตรงจุดสิ้นสุดการตัด แล้วแตะ มาร์กตรงนี้",
"The red part will be removed. On a closed wall, Other side picks the other part.": "ส่วนสีแดงจะถูกลบ ถ้ากำแพงเป็นวงปิด แตะ อีกด้าน เพื่อเลือกอีกส่วน",
"The red part will be removed.": "ส่วนสีแดงจะถูกลบ",
"Put the + on this wall (within 3 m).": "วาง + บนกำแพงนี้ (ไม่เกิน 3 ม.)",
"Piece removed": "ตัดออกแล้ว",
"A wall needs at least 2 points": "กำแพงต้องมีอย่างน้อย 2 จุด",
"Tap a white dot to move that point, or cut out a piece.": "แตะจุดสีขาวเพื่อย้ายจุดนั้น หรือตัดบางส่วนออก",
". Pan so + is where the point should go.": " เลื่อนแผนที่ให้ + อยู่ตรงที่ต้องการ",
"Size": "ขนาด",
"Box drawn around it on every floor it reaches. Width 0 = dot only.": "กล่องนี้แสดงทุกชั้นที่ไปถึง กว้าง 0 = แสดงเป็นจุด",
"Rooms without a door": "ห้องที่ยังไม่มีประตู",
"Overlapping rooms": "ห้องที่ทับกัน",
"Duplicate gate numbers": "เลขประตูรั้วซ้ำ",
"Not on a path": "ยังไม่อยู่บนทางเดิน",
"Paths crossing a wall": "ทางเดินตัดผ่านกำแพง",
"No way in": "ไม่มีทางเข้า",
"Wall ends almost meet": "ปลายกำแพงเกือบชนกัน",
"Show ": "แสดงอีก ",
"Routes to these use a dashed line. Draw a path to each.": "เส้นทางไปจุดเหล่านี้จะเป็นเส้นประ วาดทางเดินไปหาแต่ละจุด",
"Join them so no one slips through the gap.": "ต่อให้ชิดกัน จะได้ไม่มีช่องให้เส้นทางลัดผ่าน",
" cm gap · ": " ซม. · ",
" more": " รายการ",
"How to use": "วิธีใช้",
"Got it": "เข้าใจแล้ว",
"Map editor in 3 steps": "แก้แผนที่ใน 3 ขั้น",
"Drag the map so the <b>+</b> sits where you want something.": "ลากแผนที่ให้ <b>+</b> อยู่ตรงจุดที่ต้องการ",
"Pick a tool above, then tap the blue button.": "เลือกเครื่องมือด้านบน แล้วแตะปุ่มสีฟ้า",
"Tap <b>Save</b> when done. <b>Check</b> lists anything to fix.": "แตะ <b>บันทึก</b> เมื่อเสร็จ แท็บ <b>ตรวจ</b> บอกสิ่งที่ต้องแก้",
"Snap: on": "ยึดเกาะ: เปิด",
"Snap: off": "ยึดเกาะ: ปิด",
"Snapping on: the + sticks to corners, edges, walls and paths.": "เปิดการยึดเกาะ: + จะติดกับมุม ขอบ กำแพง และทางเดิน",
" (joined to another wall)": " (ต่อกับกำแพงอื่นแล้ว)",
"Wall ends almost meet (": "ปลายกำแพงเกือบชนกัน (",
" cm gap, floor ": " ซม., ชั้น ",
"). Tap Join wall ends.": ") กด ต่อปลายกำแพง",
"Join wall ends": "ต่อปลายกำแพง",
"Joined ": "ต่อแล้ว ",
" wall ends": " ปลายกำแพง",
"Door added to the wall. Draw a path to it if people should walk there.": "เพิ่มประตูบนกำแพงแล้ว วาดทางเดินไปหาถ้าคนต้องเดินไปที่นั่น",
"Put the + on a wall (within ": "วาง + บนผนังหรือกำแพง (ไม่เกิน ",
"Snapping off: things go exactly where the + is.": "ปิดการยึดเกาะ: วางตรงตำแหน่ง + พอดี",
    "Old unsaved walkway edits were found in this browser. They were downloaded as navgraph-unsaved-draft.json and the latest map was loaded. Draw those edits again.": "พบการแก้ทางเดินเก่าที่ยังไม่บันทึกในเบราว์เซอร์นี้ ระบบดาวน์โหลดไว้เป็น navgraph-unsaved-draft.json แล้วโหลดแผนที่ล่าสุดแทน กรุณาวาดส่วนนั้นใหม่",
    " points · ": " จุด · ",
    " lines · ": " เส้น · ",
    " areas · ": " พื้นที่ · ",
    " walls": " กำแพง",
    "The map could not be loaded from the server when the editor opened. Your changes are kept in this browser: reload the page (Ctrl+F5) and open the editor again.": "ตอนเปิดตัวแก้ไข โหลดแผนที่จากเซิร์ฟเวอร์ไม่ได้ งานที่แก้ยังเก็บไว้ในเบราว์เซอร์นี้ ให้โหลดหน้าใหม่ (Ctrl+F5) แล้วเปิดตัวแก้ไขอีกครั้ง",
    " room": " ห้อง",
    "s have": "",
    " has": "",
    " no door. Fix it in Check, then Save.": "ยังไม่มีประตู แก้ในแท็บตรวจ แล้วกดบันทึก",
    "Saved": "บันทึกแล้ว",
    "Map saved": "บันทึกแผนที่แล้ว",
    "Not saved — draft kept in this browser": "ยังไม่บันทึก เก็บฉบับร่างไว้ในเบราว์เซอร์นี้",
    "No server — draft kept in this browser": "ไม่พบเซิร์ฟเวอร์ เก็บฉบับร่างไว้ในเบราว์เซอร์นี้",
    "Server not reachable. Use ⋮ → Export JSON for the walkways (rooms need the server).": "ติดต่อเซิร์ฟเวอร์ไม่ได้ ใช้ ⋮ → ส่งออก JSON สำหรับทางเดิน (ห้องต้องใช้เซิร์ฟเวอร์)",
    "Imported": "นำเข้าแล้ว",
    "Import failed: ": "นำเข้าไม่สำเร็จ: ",
    "Gate ": "ประตูรั้ว ",
    "Door of ": "ประตูของ ",
    "Lift": "ลิฟต์",
    "Point": "จุด",
    "Stairs": "บันได",
    "Room \"": "ห้อง \"",
    "\" has no door": "\" ยังไม่มีประตู",
    "\" overlaps \"": "\" ทับกับ \"",
    "Gate number ": "หมายเลขประตูรั้ว ",
    " is used ": " ถูกใช้ ",
    " times": " ครั้ง",
    " (floor ": " (ชั้น ",
    ") is not on a path. Routes will use a dashed line.": ") ไม่ได้อยู่บนทางเดิน เส้นทางจะใช้เส้นประแทน",
    "A path crosses a wall (floor ": "ทางเดินตัดผ่านกำแพง (ชั้น ",
    "). Leave a gap in the wall where people walk through.": ") เว้นช่องในกำแพงตรงที่คนเดินผ่าน",
    "\" has no way in: every open side is behind a wall. Open another side or add a door.": "\" ไม่มีทางเข้า ทุกด้านที่เปิดถูกกำแพงกั้น เปิดด้านอื่นหรือเพิ่มประตู",
    "Move the map so + sits on the path start": "เลื่อนแผนที่ให้ + อยู่ที่จุดเริ่มทางเดิน",
    " point": " จุด",
    " m to +)": " ม. ถึง +)",
    "Move the map first": "เลื่อนแผนที่ก่อน",
    "Add at least 2 points": "เพิ่มอย่างน้อย 2 จุด",
    "Path added · ": "เพิ่มทางเดินแล้ว · ",
    "Add at least 3 corners": "เพิ่มอย่างน้อย 3 มุม",
    "Open area added. People walk straight across it.": "เพิ่มพื้นที่โล่งแล้ว คนจะเดินตัดตรงผ่านได้",
    "Wall added · ": "เพิ่มกำแพงแล้ว · ",
    " m. Straight-line shortcuts no longer cross it.": " ม. ทางลัดเส้นตรงจะไม่ตัดผ่านอีก",
    "Nothing to undo": "ไม่มีอะไรให้ย้อนกลับ",
    "Width and depth must be at least 1.5 m": "กว้างและลึกต้องอย่างน้อย 1.5 ม.",
    "Overlaps ": "ทับกับ ",
    ". Move the map, or tick Allow overlap.": " เลื่อนแผนที่ หรือติ๊ก อนุญาตให้ทับ",
    "Room placed. Now put + on its wall and add a door.": "วางห้องแล้ว ต่อไปวาง + บนผนังแล้วเพิ่มประตู",
    " added": " เพิ่มแล้ว",
    ". Open room, no door needed.": " ห้องเปิด ไม่ต้องมีประตู",
    ". Doors are optional: use the Door tab if people enter at a set spot.": " ประตูไม่บังคับ ใช้แท็บประตูถ้าคนเข้าตรงจุดเดียว",
    "The edges cross. Move a corner so no two edges cross.": "เส้นขอบตัดกัน ขยับมุมให้เส้นขอบไม่ตัดกัน",
    "Too small": "เล็กเกินไป",
    ". Fix the corners, or tick Allow overlap.": " แก้มุม หรือติ๊ก อนุญาตให้ทับ",
    "Overlaps \"": "ทับกับ \"",
    "\". Not changed (tick Allow overlap to force).": "\" ไม่ได้เปลี่ยน (ติ๊ก อนุญาตให้ทับ เพื่อบังคับ)",
    "Needs at least 3 corners": "ต้องมีอย่างน้อย 3 มุม",
    "At least one side must stay open (or add a door)": "ต้องเปิดไว้อย่างน้อยหนึ่งด้าน (หรือเพิ่มประตู)",
    "Delete ": "ลบ",
    "\" and its doors?": "\" และประตูทั้งหมดของมัน?",
    "Put the + on a building, room or place wall (within ": "วาง + บนผนังอาคาร ห้อง หรือสถานที่ (ไม่เกิน ",
    "Door added to \"": "เพิ่มประตูให้ \"",
    "\". Draw a path to it if people should walk there.": "\" แล้ว วาดทางเดินไปหาถ้าคนต้องเดินไปที่นั่น",
    "Tick at least two floors": "ติ๊กอย่างน้อยสองชั้น",
    " placed on floors ": " วางแล้วที่ชั้น ",
    ". Draw paths to it.": " วาดทางเดินไปหา",
    "Gates go on floor G. Switch floor first.": "ประตูรั้วอยู่ชั้น G เท่านั้น เปลี่ยนชั้นก่อน",
    " already exists": " มีอยู่แล้ว",
    " placed": " วางแล้ว",
    "Room not found": "ไม่พบห้อง",
    "\">Category</label><select id=\"": "\">หมวดหมู่</label><select id=\"",
    "> Allow overlap</label>": "> อนุญาตให้ทับ</label>",
    "<span id=\"neFloorTxt\">Floor G</span>": "<span id=\"neFloorTxt\">ชั้น G</span>",
    "<button class=\"ne-pill primary\" id=\"neSave\"><span class=\"ne-dot\" id=\"neDot\"></span>Save</button>": "<button class=\"ne-pill primary\" id=\"neSave\"><span class=\"ne-dot\" id=\"neDot\"></span>บันทึก</button>",
    "Export JSON</button>": "ส่งออก JSON</button>",
    "Import walkways JSON</button>": "นำเข้า JSON ทางเดิน</button>",
    "Import old places file</button>": "นำเข้าไฟล์สถานที่เก่า</button>",
    "Import old buildings (this browser)</button>": "นำเข้าอาคารเก่า (เบราว์เซอร์นี้)</button>",
    "Delete all my walkways</button>": "ลบทางเดินทั้งหมดของฉัน</button>",
    "Undo</button>": "ย้อนกลับ</button>",
    "Add point</button></div>": "เพิ่มจุด</button></div>",
    "Delete every path, door, stair, gate and area you drew? (Buildings, rooms and places stay.) You can still press Undo.": "ลบทางเดิน ประตู บันได ประตูรั้ว พื้นที่ และกำแพงทั้งหมดที่วาด? (อาคาร ห้อง และสถานที่ยังอยู่) ยังกดย้อนกลับได้",
    "\">Floor ": "\">ชั้น ",
    "Floor ": "ชั้น ",
    "<div class=\"ne-title\">Add</div>": "<div class=\"ne-title\">เพิ่ม</div>",
    "A whole building. People tap it on the map to see its name, number and floors.": "อาคารทั้งหลัง คนแตะบนแผนที่เพื่อดูชื่อ เลข และจำนวนชั้น",
    "A room inside a building. It needs a door unless it is open.": "ห้องในอาคาร ต้องมีประตู ยกเว้นเป็นห้องเปิด",
    "Garden, parking, canteen, field: anything that is not a building or a room.": "สวน ลานจอดรถ โรงอาหาร สนาม: อะไรก็ได้ที่ไม่ใช่อาคารหรือห้อง",
    "Box</button><button data-rm=\"draw\" class=\"": "กล่อง</button><button data-rm=\"draw\" class=\"",
    "Draw</button></div>": "วาด</button></div>",
    "<p class=\"ne-tip\">Put the <b>+</b> in the middle, set the size, tap Place.</p>": "<p class=\"ne-tip\">วาง <b>+</b> ตรงกลาง ตั้งขนาด แล้วแตะ วาง</p>",
    " corner": " มุม",
    "</p><p class=\"ne-tip\">Walk around the edge with <b>Add point</b>. The + turns green on another shape's corner so shared walls line up. Then Close shape.": "</p><p class=\"ne-tip\">ไล่ตามขอบด้วย <b>เพิ่มจุด</b> + จะเป็นสีเขียวเมื่ออยู่บนมุมของรูปอื่น ผนังที่ใช้ร่วมกันจะได้ตรงกัน แล้วกด ปิดรูป",
    " L or U shapes are fine; edges may not cross.": " รูปตัว L หรือ U ได้ แต่เส้นขอบห้ามตัดกัน",
    "Name": "ชื่อ",
    "e.g. Academic Building": "เช่น อาคารเรียน",
    "e.g. Room 101": "เช่น ห้อง 101",
    "e.g. Garden": "เช่น สวน",
    "Building number": "เลขที่",
    "placeholder=\"e.g. 6\"": "placeholder=\"เช่น 6\"",
    "Floors": "จำนวนชั้น",
    "Width m": "กว้าง ม.",
    "Depth m": "ลึก ม.",
    "Rotate °": "หมุน °",
    "> Open room, no door needed</label>": "> ห้องเปิด ไม่ต้องมีประตู</label>",
    "<p class=\"ne-warn\" id=\"neWarn\" hidden>Cannot place here: overlaps another room or the edges cross.</p>": "<p class=\"ne-warn\" id=\"neWarn\" hidden>วางตรงนี้ไม่ได้: ทับห้องอื่นหรือเส้นขอบตัดกัน</p>",
    "<button class=\"ne-main\" id=\"neGo\">Place ": "<button class=\"ne-main\" id=\"neGo\">วาง",
    ">Close shape</button>": ">ปิดรูป</button>",
    "<div class=\"ne-title\">Add a door</div><p class=\"ne-tip\">Put the <b>+</b> on a wall of a building, room or place (it turns green) and tap Place. Each can have several doors. Doors do not join a path by themselves: draw the path to them.": "<div class=\"ne-title\">เพิ่มประตู</div><p class=\"ne-tip\">วาง <b>+</b> บนผนังอาคาร ห้อง หรือสถานที่ (จะเป็นสีเขียว) แล้วแตะ วาง มีได้หลายประตู ประตูไม่ต่อกับทางเดินเอง ต้องวาดทางเดินไปหา",
    " still without a door.</b>": " ยังไม่มีประตู</b>",
    "placeholder=\"Optional, e.g. Back door\"": "placeholder=\"ไม่บังคับ เช่น ประตูหลัง\"",
    "<button class=\"ne-main\" id=\"neGo\">Place door here</button>": "<button class=\"ne-main\" id=\"neGo\">วางประตูตรงนี้</button>",
    "<div class=\"ne-title\">Add stairs or lift</div><p class=\"ne-tip\">Tick every floor it reaches, put the <b>+</b> on it and tap Place. It stands alone: draw paths to it on each floor.</p>": "<div class=\"ne-title\">เพิ่มบันไดหรือลิฟต์</div><p class=\"ne-tip\">ติ๊กทุกชั้นที่ไปถึง วาง <b>+</b> บนตำแหน่งแล้วแตะ วาง มันตั้งอยู่เดี่ยวๆ ต้องวาดทางเดินไปหาในแต่ละชั้น</p>",
    "<div class=\"ne-field\"><label for=\"neVKind\">Kind</label><select id=\"neVKind\"><option value=\"stairs\"": "<div class=\"ne-field\"><label for=\"neVKind\">ชนิด</label><select id=\"neVKind\"><option value=\"stairs\"",
    ">Stairs</option><option value=\"elevator\"": ">บันได</option><option value=\"elevator\"",
    ">Lift</option></select></div>": ">ลิฟต์</option></select></div>",
    "placeholder=\"e.g. Stairs A\"": "placeholder=\"เช่น บันได A\"",
    "<div class=\"ne-field\"><label>Floors</label><div class=\"ne-chks\" id=\"neVFloors\">": "<div class=\"ne-field\"><label>ชั้น</label><div class=\"ne-chks\" id=\"neVFloors\">",
    "<button class=\"ne-main\" id=\"neGo\">Place here</button>": "<button class=\"ne-main\" id=\"neGo\">วางตรงนี้</button>",
    "<div class=\"ne-title\">Draw a path</div>": "<div class=\"ne-title\">วาดทางเดิน</div>",
    "<p class=\"ne-tip\">Pan the map so the <b>+</b> is on the corridor, tap <b>Add point</b>. The + turns green when it snaps to an existing point or line, so paths join up. End on a door, stairs or gate to connect it.</p>": "<p class=\"ne-tip\">เลื่อนแผนที่ให้ <b>+</b> อยู่บนทางเดิน แตะ <b>เพิ่มจุด</b> + จะเป็นสีเขียวเมื่อเกาะจุดหรือเส้นที่มีอยู่ ทางเดินจึงต่อกัน จบที่ประตู บันได หรือประตูรั้วเพื่อเชื่อมต่อ</p>",
    ">Next</button>": ">ถัดไป</button>",
    "<div class=\"ne-title\">Add a school gate</div><p class=\"ne-tip\">Floor G only. Put the <b>+</b> on the gate. It shows as a blue numbered circle; the name appears when someone taps it.</p>": "<div class=\"ne-title\">เพิ่มประตูรั้วโรงเรียน</div><p class=\"ne-tip\">ชั้น G เท่านั้น วาง <b>+</b> บนประตูรั้ว จะแสดงเป็นวงกลมสีฟ้ามีเลข ชื่อจะขึ้นเมื่อมีคนแตะ</p>",
    "Number": "หมายเลข",
    "placeholder=\"e.g. Main gate\"": "placeholder=\"เช่น ประตูหน้า\"",
    "<button class=\"ne-main\" id=\"neGo\">Place gate here</button>": "<button class=\"ne-main\" id=\"neGo\">วางประตูรั้วตรงนี้</button>",
    "<div class=\"ne-title\">Draw an open area</div>": "<div class=\"ne-title\">วาดพื้นที่โล่ง</div>",
    "<p class=\"ne-tip\">For big open ground (field, courtyard). Walk around its edge with <b>Add point</b>, then Close area. People walk straight across it, no paths needed inside.</p>": "<p class=\"ne-tip\">สำหรับลานกว้าง (สนาม ลาน) ไล่ตามขอบด้วย <b>เพิ่มจุด</b> แล้วกด ปิดพื้นที่ คนจะเดินตัดตรงผ่าน ไม่ต้องวาดทางเดินข้างใน</p>",
    ">Close area</button>": ">ปิดพื้นที่</button>",
    "<div class=\"ne-title\">Draw a wall</div>": "<div class=\"ne-title\">วาดกำแพง</div>",
    " · floor ": " · ชั้น ",
    "<p class=\"ne-tip\">A fence or wall people cannot walk through. Walk along it with <b>Add point</b>, then Finish wall. The + turns green on a corner, the edge of a building, room or place, or another wall. Leave a gap where people pass. Drawn paths still cross it; only straight-line shortcuts stop.</p>": "<p class=\"ne-tip\">รั้วหรือกำแพงที่คนเดินผ่านไม่ได้ ไล่ตามแนวด้วย <b>เพิ่มจุด</b> แล้วกด จบกำแพง + จะเป็นสีเขียวที่มุม ขอบอาคาร ห้อง สถานที่ หรือกำแพงอื่น เว้นช่องตรงที่คนเดินผ่าน ทางเดินที่วาดไว้ยังผ่านได้ หยุดเฉพาะทางลัดเส้นตรง</p>",
    ">Finish wall</button>": ">จบกำแพง</button>",
    "<div class=\"ne-title\">Checker</div><p class=\"ne-sub\">": "<div class=\"ne-title\">ตัวตรวจ</div><p class=\"ne-sub\">",
    " error": " ข้อผิดพลาด",
    " warning": " คำเตือน",
    "<p class=\"ne-tip\">All good. Every room has a door, nothing overlaps, gate numbers are unique, and every door, stair and gate is on a path.</p>": "<p class=\"ne-tip\">เรียบร้อย ทุกห้องมีประตู ไม่มีอะไรทับกัน เลขประตูรั้วไม่ซ้ำ และประตู บันได ประตูรั้วทุกจุดอยู่บนทางเดิน</p>",
    "Move to +</button>": "ย้ายไปที่ +</button>",
    "Delete</button>": "ลบ</button>",
    " door": " ประตู",
    "No door (optional)": "ไม่มีประตู (ไม่บังคับ)",
    "Open room": "ห้องเปิด",
    "No door yet": "ยังไม่มีประตู",
    "<div class=\"ne-field\"><label for=\"neRKind\">Type</label><select id=\"neRKind\">": "<div class=\"ne-field\"><label for=\"neRKind\">ประเภท</label><select id=\"neRKind\">",
    "<p class=\"ne-tip\">Tap a white corner dot on the map to move, add or delete that corner.</p>": "<p class=\"ne-tip\">แตะจุดมุมสีขาวบนแผนที่เพื่อย้าย เพิ่ม หรือลบมุมนั้น</p>",
    "About": "ข้อมูล",
    "<div class=\"ne-field\"><label for=\"neRPano\">360°</label><select id=\"neRPano\"><option value=\"\">— none —</option>": "<div class=\"ne-field\"><label for=\"neRPano\">360°</label><select id=\"neRPano\"><option value=\"\">— ไม่มี —</option>",
    "<div class=\"ne-field\"><label for=\"neRPhoto\">Photo</label><input id=\"neRPhoto\" type=\"file\" accept=\"image/*\"></div>": "<div class=\"ne-field\"><label for=\"neRPhoto\">รูปภาพ</label><input id=\"neRPhoto\" type=\"file\" accept=\"image/*\"></div>",
    "<div class=\"ne-field\"><label>Open sides</label><div class=\"ne-chks\" id=\"neSides\">": "<div class=\"ne-field\"><label>ด้านที่เปิด</label><div class=\"ne-chks\" id=\"neSides\">",
    "</div><p class=\"ne-tip\">No door, so people walk in from any open side (green on the map). Tap a side to close it.</p></div>": "</div><p class=\"ne-tip\">ไม่มีประตู คนจึงเดินเข้าจากด้านที่เปิดด้านไหนก็ได้ (สีเขียวบนแผนที่) แตะด้านเพื่อปิด</p></div>",
    "<div class=\"ne-field\"><label>Doors</label><div class=\"ne-chks\">": "<div class=\"ne-field\"><label>ประตู</label><div class=\"ne-chks\">",
    "Door ": "ประตู ",
    "<span class=\"ne-sub\">none</span>": "<span class=\"ne-sub\">ไม่มี</span>",
    "Add door</button>": "เพิ่มประตู</button>",
    "<div class=\"ne-title\">Corner ": "<div class=\"ne-title\">มุมที่ ",
    " of ": " จาก ",
    ". Pan so + is where the corner should go (it snaps to other rooms' corners).</p>": " เลื่อนแผนที่ให้ + อยู่ตรงที่มุมควรอยู่ (เกาะมุมของห้องอื่นได้)</p>",
    "<button class=\"ne-main\" id=\"neCMove\">Move corner to +</button>": "<button class=\"ne-main\" id=\"neCMove\">ย้ายมุมไปที่ +</button>",
    "Add corner after</button><button class=\"ne-sec danger\" id=\"neCDel\">": "เพิ่มมุมถัดไป</button><button class=\"ne-sec danger\" id=\"neCDel\">",
    "Delete corner</button></div>": "ลบมุม</button></div>",
    "Back to room</button></div>": "กลับไปที่ห้อง</button></div>",
    "<div class=\"ne-title\">Gate ": "<div class=\"ne-title\">ประตูรั้ว ",
    "<p class=\"ne-sub\">Sits on the wall of \"": "<p class=\"ne-sub\">อยู่บนผนังของ \"",
    "Open room</button></div>": "เปิดห้อง</button></div>",
    "placeholder=\"Optional\"": "placeholder=\"ไม่บังคับ\"",
    "<div class=\"ne-title\">Path line</div><p class=\"ne-sub\">": "<div class=\"ne-title\">เส้นทางเดิน</div><p class=\"ne-sub\">",
    "Delete line</button></div>": "ลบเส้น</button></div>",
    "<div class=\"ne-title\">Wall</div><p class=\"ne-sub\">": "<div class=\"ne-title\">กำแพง</div><p class=\"ne-sub\">",
    " points · floor ": " จุด · ชั้น ",
    "</p><p class=\"ne-tip\">Straight-line shortcuts do not cross it. Drawn paths still do.</p>": "</p><p class=\"ne-tip\">ทางลัดเส้นตรงจะไม่ตัดผ่าน ทางเดินที่วาดไว้ยังผ่านได้</p>",
    "Delete wall</button></div>": "ลบกำแพง</button></div>",
    "<div class=\"ne-title\">Open area</div><p class=\"ne-sub\">": "<div class=\"ne-title\">พื้นที่โล่ง</div><p class=\"ne-sub\">",
    " corners · floor ": " มุม · ชั้น ",
    "</p><p class=\"ne-tip\">People walk straight across it.</p>": "</p><p class=\"ne-tip\">คนเดินตัดตรงผ่านได้</p>",
    "Delete area</button></div>": "ลบพื้นที่</button></div>",
    "<div class=\"ne-title\">Edit</div><p class=\"ne-tip\">Tap a room, door, gate, point, line, wall or open area on the map, or pick a room below.</p>": "<div class=\"ne-title\">แก้ไข</div><p class=\"ne-tip\">แตะห้อง ประตู ประตูรั้ว จุด เส้น กำแพง หรือพื้นที่โล่งบนแผนที่ หรือเลือกจากรายการด้านล่าง</p>",
    "<div class=\"ne-field\"><label for=\"neRFind\">Find</label><input id=\"neRFind\" type=\"search\" placeholder=\"Room name\" value=\"": "<div class=\"ne-field\"><label for=\"neRFind\">ค้นหา</label><input id=\"neRFind\" type=\"search\" placeholder=\"ชื่อห้อง\" value=\"",
    "No match": "ไม่พบ",
    "Nothing yet. Use the Add tab.": "ยังไม่มี ใช้แท็บเพิ่ม",
    "no. ": "เลข ",
    " floors": " ชั้น",
    "all floors": "ทุกชั้น",
    "floor ": "ชั้น ",
    " · open": " · เปิด",
    "Imported ": "นำเข้า ",
    ", skipped ": " ข้าม ",
    " already here": " ที่มีอยู่แล้ว",
    ". Check each one in Edit, then press Save.": " ตรวจแต่ละรายการในแท็บแก้ไข แล้วกดบันทึก",
    "No old buildings saved in this browser": "ไม่มีอาคารเก่าในเบราว์เซอร์นี้",
    "At least 1.5 m": "อย่างน้อย 1.5 ม.",
    "Photo added": "เพิ่มรูปแล้ว",
    "Upload failed. The photo needs the Flask server.": "อัปโหลดไม่สำเร็จ รูปต้องใช้เซิร์ฟเวอร์ Flask",
    "Pick a free gate number": "เลือกหมายเลขประตูรั้วที่ยังว่าง",
    "Unsaved changes": "มีการแก้ที่ยังไม่บันทึก",
    "Discard the unfinished line?": "ทิ้งเส้นที่ยังวาดไม่เสร็จ?",
    "Draft kept. Press Save inside the editor to publish it.": "เก็บฉบับร่างไว้แล้ว กดบันทึกในตัวแก้ไขเพื่อเผยแพร่",
    "Building": "อาคาร",
    "Room": "ห้อง",
    "Place": "สถานที่",
    "Add": "เพิ่ม",
    "Door": "ประตู",
    "Path": "ทางเดิน",
    "Gate": "ประตูรั้ว",
    "Area": "พื้นที่",
    "Wall": "กำแพง",
    "Edit": "แก้ไข",
    "Check": "ตรวจ",
    "North": "ทิศเหนือ",
    "North-east": "ตะวันออกเฉียงเหนือ",
    "East": "ทิศตะวันออก",
    "South-east": "ตะวันออกเฉียงใต้",
    "South": "ทิศใต้",
    "South-west": "ตะวันตกเฉียงใต้",
    "West": "ทิศตะวันตก",
    "North-west": "ตะวันตกเฉียงเหนือ",
    "buildings": "อาคาร",
    "rooms": "ห้อง",
    "places": "สถานที่"
    };
  const isTh = () => typeof currentLanguage !== 'undefined' && /th/.test(currentLanguage);
  const T = s => (isTh() && Object.prototype.hasOwnProperty.call(TH, s) ? TH[s] : s);
  const S = () => (isTh() ? '' : 's');               // English plural s
  const SNAP_PX = 18;
  const JOIN_M = 0.5;              // wall ends closer than this to another wall get joined onto it
  const WALL_M = 2;               // a door must sit within this many metres of a room wall
  const OVERLAP_TOL = 0.1;        // rooms may touch; overlapping by more than this (m) is blocked
  const MLAT = 111320;
  const KINDS = ['building', 'room', 'place'];
  const KIND = { building: { get label() { return T('Building'); }, icon: 'apartment', col: '#7b61ff', rank: 2 }, room: { get label() { return T('Room'); }, icon: 'meeting_room', col: '#1a73e8', rank: 0 }, place: { get label() { return T('Place'); }, icon: 'park', col: '#2e9f5b', rank: 1 } };
  const CATS = { building: ['academic', 'อาคารอเนกประสงค์', 'โรงยิม', 'other'], room: ['classroom', 'library', 'lab', 'cafeteria', 'restroom', 'office', 'other'], place: ['cafeteria', 'สวน (Garden)', 'ลานจอดรถ (Parking)', 'สนามกีฬา', 'poi', 'other'] };
  const BLD_CATS = ['academic', 'อาคารอเนกประสงค์', 'โรงยิม', 'TK โดม', 'โรงเผาขยะ'], ROOM_CATS = ['classroom', 'library', 'lab', 'restroom', 'office'];
  const FLOOR_M = 3.5;            // metres per floor, for the 3D height
  const MODES = [
    { id: 'room', icon: 'add_home_work', label: 'Add' },
    { id: 'door', icon: 'door_front', label: 'Door' },
    { id: 'stairs', icon: 'stairs', label: 'Stairs' },
    { id: 'walk', icon: 'timeline', label: 'Path' },
    { id: 'gate', icon: 'trip_origin', label: 'Gate' },
    { id: 'area', icon: 'grass', label: 'Area' },
    { id: 'wall', icon: 'fence', label: 'Wall' },
    { id: 'edit', icon: 'edit', label: 'Edit' },
    { id: 'check', icon: 'fact_check', label: 'Check' }
  ];

  let ver = 0, checkKey = '';                                    // ver bumps on every data change; Check reruns only then
  let data = null, base = null, oldDraftNote = '', rooms = [], roomDirty = new Set(), roomGone = new Set(), issues = [];
  let isOpen = false, mode = 'room', draft = [], sel = null, history = [], dirty = false;
  let moving = false;
  let merging = null;
  let cutting = null;                                             // Cut: { id, pts: [[lat,lng]..] } while drawing the cut line                                             // Merge: { a, b, ring, name } while picking the second room                                             // Move: the selected thing follows the + until Place here
  let snapOn = lsGet('ne_snap') !== '0', clearOldBuildings = false, ui = null, layersReady = false, reloadTimer = null, raf = 0, savedNote = '';
  const form = { dName: '', vKind: 'stairs', vName: '', vFloors: null, vW: 3, vD: 5, vRot: 0, vMode: 'box', rKind: 'room', rName: '', rCat: 'classroom', rNumber: '', rFloors: 3, rW: 8, rD: 6, rRot: 0, rMode: 'box', rOpen: false, over: false, gNum: '', gName: '' };

  // ---------------------------------------------------------------- data
  async function loadData() {
    // base = the graph as it was on the server when this editor loaded it. Save sends it along, so the server
    // applies only OUR changes to the newest file and keeps what others saved meanwhile.
    let d = null, server = null;
    for (const url of ['/get_navgraph', 'data/navgraph.json']) {
      try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (j && typeof j === 'object' && !Array.isArray(j)) { server = j; break; } } } catch (e) { /* next */ }
    }
    try { const raw = lsGet('dev_navgraph'); if (raw) { d = JSON.parse(raw); dirty = true; } } catch (e) { /* corrupt draft */ }
    if (d) {
      // unsaved draft in this browser: its base is what it was started from
      try { base = JSON.parse(lsGet('dev_navgraph_base') || 'null'); } catch (e) { base = null; }
      if (!base && server) {
        // A draft from before the merge update has no base, so nobody can tell its own edits from others' newer work:
        // saving it would delete that work. Keep it as a downloaded file and start from the server's map.
        downloadJson(d, 'navgraph-unsaved-draft.json');
        lsDel('dev_navgraph'); dirty = false; d = null;
        oldDraftNote = T('Old unsaved walkway edits were found in this browser. They were downloaded as navgraph-unsaved-draft.json and the latest map was loaded. Draw those edits again.');
      }
    }
    if (!d) { d = server; base = server ? JSON.parse(JSON.stringify(server)) : null; }
    setData(d);
  }
  function setData(d) {
    ver++;
    data = Object.assign({ nodes: {}, edges: [], transitions: [], areas: [], walls: [] }, d || {});
    data.version = '4'; data.autoFromPins = false;                                  // explicit graph: only what you draw
    data.settings = Object.assign({}, data.settings, { joinDistance: 0 });
    data.nodes = data.nodes || {}; data.edges = data.edges || []; data.transitions = data.transitions || []; data.areas = data.areas || []; data.walls = data.walls || [];
  }
  function loadRooms() {
    ver++;
    roomDirty = new Set(); roomGone = new Set();
    try {
      const raw = lsGet('dev_rooms');
      if (raw) { const j = JSON.parse(raw); rooms = j.rooms || []; roomDirty = new Set(j.dirty || []); roomGone = new Set(j.gone || []); dirty = true; return; }
    } catch (e) { /* corrupt draft */ }
    rooms = JSON.parse(JSON.stringify(places().filter(p => p && p.coords && p.coords.length >= 3)));
  }
  function persistRooms() {
    if (roomDirty.size || roomGone.size) lsSet('dev_rooms', JSON.stringify({ rooms, dirty: Array.from(roomDirty), gone: Array.from(roomGone) }));
    else lsDel('dev_rooms');
  }

  function graph() { return NS() && NS().getGraph(); }
  function coord(id) {
    if (data.nodes[id]) return data.nodes[id];
    const g = graph();
    return g && g.nodes.get(id) || null;
  }
  const hasEdge = (a, b) => data.edges.some(e => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  function addEdge(a, b) { if (a && b && a !== b && !hasEdge(a, b)) data.edges.push({ from: a, to: b }); }
  function removeEdge(a, b) { data.edges = data.edges.filter(e => !((e.from === a && e.to === b) || (e.from === b && e.to === a))); }

  function snapshot() { history.push(JSON.stringify({ d: data, r: rooms, rd: Array.from(roomDirty), rg: Array.from(roomGone) })); if (history.length > 60) history.shift(); }
  function restore(s) { const j = JSON.parse(s); setData(j.d); rooms = j.r; roomDirty = new Set(j.rd); roomGone = new Set(j.rg); }
  /** The stairs/lift column a node belongs to (all its floors), or just the node. */
  let tags = [];
  /** "↑ 2" / "↓ G" tags beside stairs start points on floor f (HTML: the map font may lack arrows and Thai). */
  function endTags(f) {
    tags.forEach(m => m.remove()); tags = [];
    if (!isOpen || typeof maplibregl === 'undefined') return;
    Object.keys(data.nodes).forEach(k => {
      const n = data.nodes[k]; if (n.type !== 'stairend' || (n.floor || 1) !== f) return;
      const t = endTarget(n), el = document.createElement('div');
      el.className = 'ne-endtag ' + n.dir; el.innerHTML = ic(n.dir === 'up' ? 'arrow_upward' : 'arrow_downward') + (t ? esc(lab(t)) : '?');
      tags.push(new maplibregl.Marker({ element: el, anchor: 'left', offset: [9, 0] }).setLngLat([n.lng, n.lat]).addTo(mapObj()));
    });
  }
  /** Outline of a stairs/lift point: drawn corners, else its box, else none. */
  const stairPoly = n => n.poly && n.poly.length >= 3 ? n.poly : n.box ? corners(n, n.box.w, n.box.d, n.box.rot || 0) : null;
  /** End points of stairs point id: {up, down} node ids. */
  const endsOf = id => { const e = {}; Object.keys(data.nodes).forEach(k => { const n = data.nodes[k]; if (n.type === 'stairend' && n.stair === id) e[n.dir] = k; }); return e; };
  /** The floor an end leads to: next floor above (up) or below (down) in its column. */
  function endTarget(n) {
    const fl = groupOf(n.stair).map(o => data.nodes[o].floor || 1).sort((a, b) => a - b), f = n.floor || 1;
    return n.dir === 'up' ? fl.find(x => x > f) : fl.slice().reverse().find(x => x < f);
  }
  function setEnd(dir) {
    const id = sel.id, n = data.nodes[id]; if (!n) return;
    const c = target() || centerLL(), have = endsOf(id)[dir];
    snapshot();
    if (have) { data.nodes[have].lat = c.lat; data.nodes[have].lng = c.lng; }
    else newNode(c, n.floor || 1, 'stairend', { stair: id, dir });
    changed();
  }
  const groupOf = id => { const t = data.transitions.find(x => x.nodes.includes(id)); return t ? t.nodes.filter(o => data.nodes[o]) : [id]; };
  /** Stairs <-> lift for the whole column. */
  function setStairType(id, type) {
    snapshot();
    groupOf(id).forEach(o => { data.nodes[o].type = type; });
    const t = data.transitions.find(x => x.nodes.includes(id)); if (t) t.type = type === 'elevator' ? 'elevator' : 'staircase';
    changed();
  }
  /** Make the column reach exactly `floors` (navigation floors). New floors copy the stairs at the same spot; dropped floors lose their node,
   *  start points and path lines there. */
  function setStairFloors(id, floors) {
    if (floors.length < 2) { toast(T('Stairs need at least two floors'), 'error'); renderSheet(); return; }
    const group = groupOf(id), base = data.nodes[id], byF = {};
    group.forEach(o => { byF[data.nodes[o].floor || 1] = o; });
    snapshot();
    let t = data.transitions.find(x => x.nodes.includes(id));
    if (!t) { t = { id: 't_' + uid(), type: base.type === 'elevator' ? 'elevator' : 'staircase', nodes: [id] }; data.transitions.push(t); }
    floors.forEach(f => {
      if (byF[f]) return;
      const extra = JSON.parse(JSON.stringify(base)); delete extra.floor;
      t.nodes.push(newNode(base, f, base.type, extra));
    });
    Object.keys(byF).map(Number).filter(f => !floors.includes(f)).forEach(f => deleteNode(byF[f]));
    t.nodes.sort((a, b) => (data.nodes[a].floor || 1) - (data.nodes[b].floor || 1));
    let msg = T('Floors updated');
    if (!data.nodes[id]) {                                          // this floor was dropped: follow the stairs to a floor they still reach
      const keep = t.nodes.find(o => data.nodes[o]); sel = keep ? { kind: 'node', id: keep } : null;
      if (keep && typeof switchFloor === 'function') { switchFloor(data.nodes[keep].floor - 1); msg = T('Not on this floor any more. Now showing floor ') + lab(data.nodes[keep].floor); }
    }
    changed(); toast(msg, 'success');
  }
  function deleteNode(id) {
    Object.keys(data.nodes).forEach(k => { if (data.nodes[k].stair === id) deleteNode(k); });   // its start points go with it
    delete data.nodes[id];
    data.edges = data.edges.filter(e => e.from !== id && e.to !== id);
    data.transitions.forEach(t => { t.nodes = t.nodes.filter(n => n !== id); });
    data.transitions = data.transitions.filter(t => t.nodes.length >= 2);
  }
  function newNode(ll, floor, type, extra) {
    const id = 'n' + uid();
    data.nodes[id] = Object.assign({ lat: ll.lat, lng: ll.lng, floor, type: type || 'corridor' }, extra || {});
    return id;
  }
  function splitEdge(a, b, ll) {
    const A = coord(a); if (!A) return null;
    const id = newNode(ll, A.floor || 1, 'corridor');
    removeEdge(a, b); addEdge(a, id); addEdge(id, b);
    return id;
  }

  // ---------------------------------------------------------------- room geometry (metres around a reference point)
  const roomById = id => rooms.find(r => r.id === id);
  /** What an old place (no `kind` yet) really is: same rule navigation.js used for buildings; rooms by category; the rest are places. */
  function classify(p) {
    if (p.isBuilding === true || (p.isBuilding !== false && (BLD_CATS.includes(p.category) || /^(อาคาร|building)/i.test(p.name || '')))) return 'building';
    return ROOM_CATS.includes(p.category) ? 'room' : 'place';
  }
  const kindOf = r => r.kind || classify(r);
  const isAll = r => [].concat(r.floor).includes('all');
  const lvlOf = r => { const f = [].concat(r.floor).map(Number).filter(n => !isNaN(n)); return f.length ? f[0] : 0; };
  const onLevel = (r, l) => isAll(r) || [].concat(r.floor).map(Number).includes(l);     // 'all' = every floor
  const navFloor = r => (isAll(r) ? floorNow() : lvlOf(r) + 1);
  const roomsHere = () => rooms.filter(r => r.coords && r.coords.length >= 3 && onLevel(r, lvl()));
  const doorsOf = id => Object.keys(data.nodes).filter(k => { const n = data.nodes[k]; return n.placeId === id && (n.type === 'door' || n.type === 'entrance'); });
  const needsDoor = r => kindOf(r) === 'room' && !r.open;      // only rooms must have a door
  const isDrawing = () => mode === 'walk' || mode === 'area' || mode === 'wall' || (mode === 'room' && form.rMode === 'draw') || (mode === 'stairs' && form.vMode === 'draw');
  const wallsHere = () => data.walls.filter(w => w.floor === floorNow() && w.line && w.line.length >= 2);
  const wallLen = w => { let m = 0; for (let i = 1; i < w.line.length; i++) m += NC.distance({ lat: w.line[i - 1][0], lng: w.line[i - 1][1] }, { lat: w.line[i][0], lng: w.line[i][1] }); return Math.round(m); };
  /** The routing engine's own wall maths, on the walls drawn here (nothing else of the graph is needed). */
  function wallGraph() { const g = Object.create(NC.NavGraph.prototype); g.addWalls(NC.doorGaps(data.walls, data.nodes)); return g; }
  /** A doorless building or place: people may walk in from its open sides. */
  const isWalkIn = r => kindOf(r) !== 'room' && r.coords && r.coords.length >= 3 && !doorsOf(r.id).length;
  const sideOpen = (r, i) => !(r.openSides && r.openSides.length) || r.openSides.includes(i);
  const DIRS = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'];
  function sideName(r, i) {
    const c = centroid(r.coords), a = r.coords[i], b = r.coords[(i + 1) % r.coords.length], k = Math.cos(c.lat * Math.PI / 180);
    const ang = Math.atan2(((a[1] + b[1]) / 2 - c.lng) * k, (a[0] + b[0]) / 2 - c.lat) * 180 / Math.PI;
    return T(DIRS[Math.round(((ang + 360) % 360) / 45) % 8]) + ' · ' + Math.round(NC.distance({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] })) + ' m';
  }
  const gates = () => Object.keys(data.nodes).map(k => data.nodes[k]).filter(n => n.type === 'gate');

  /** Rectangle corners [[lat,lng]x4] from centre, width (east-west), depth (north-south), rotation in degrees (counter-clockwise). */
  function corners(c, w, d, rot) {
    const a = rot * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), k = Math.cos(c.lat * Math.PI / 180);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(s => {
      const x = s[0] * w / 2, y = s[1] * d / 2;
      return [c.lat + (x * sa + y * ca) / MLAT, c.lng + (x * ca - y * sa) / (MLAT * k)];
    });
  }
  const toM = coords => { const ref = coords[0], k = Math.cos(ref[0] * Math.PI / 180); return coords.map(p => [(p[1] - ref[1]) * k * MLAT, (p[0] - ref[0]) * MLAT]); };
  const areaM2 = coords => { const P = toM(coords); let a = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; }); return Math.abs(a) / 2; };
  /** A real outline: no tiny edge and no two edges crossing. Concave shapes (L, U) are fine. */
  function isSimple(coords) {
    const P = toM(coords), n = P.length;
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) return false;
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;              // neighbours share a corner
        const c = P[j], d = P[(j + 1) % n];
        if (cr(a, b, c) * cr(a, b, d) < -1e-9 && cr(c, d, a) * cr(c, d, b) < -1e-9) return false;
      }
    }
    return areaM2(coords) > 0.01;
  }
  /** Cut a simple polygon (metres) into triangles (ear clipping) so the convex overlap test works on any shape. */
  function triangles(P) {
    if (P.length <= 3) return [P];
    let a2 = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a2 += p[0] * q[1] - q[0] * p[1]; });
    const idx = P.map((_, i) => i); if (a2 < 0) idx.reverse();
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const out = [];
    while (idx.length > 3) {
      let cut = false;
      for (let i = 0; i < idx.length && !cut; i++) {
        const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length], a = P[ia], b = P[ib], c = P[ic];
        if (cr(a, b, c) <= 1e-9) continue;                 // reflex or flat corner: not an ear
        if (idx.some(j => j !== ia && j !== ib && j !== ic && cr(a, b, P[j]) > 1e-9 && cr(b, c, P[j]) > 1e-9 && cr(c, a, P[j]) > 1e-9)) continue;
        out.push([a, b, c]); idx.splice(i, 1); cut = true;
      }
      if (!cut) return [P];                                // degenerate: fall back to the whole outline
    }
    out.push(idx.map(i => P[i]));
    return out;
  }
  /** Do two convex polygons (metres) overlap by more than OVERLAP_TOL metres? (separating-axis test) */
  function satOverlap(P, Q) {
    const range = (poly, nx, ny) => poly.reduce((r, p) => { const v = p[0] * nx + p[1] * ny; return [Math.min(r[0], v), Math.max(r[1], v)]; }, [Infinity, -Infinity]);
    for (const poly of [P, Q]) {
      for (let i = 0; i < poly.length; i++) {
        const j = (i + 1) % poly.length, nx = poly[j][1] - poly[i][1], ny = poly[i][0] - poly[j][0], l = Math.hypot(nx, ny) || 1;
        const a = range(P, nx / l, ny / l), b = range(Q, nx / l, ny / l);
        if (Math.min(a[1], b[1]) - Math.max(a[0], b[0]) <= OVERLAP_TOL) return false;
      }
    }
    return true;
  }
  /** Do two room outlines [[lat,lng]..] overlap by more than OVERLAP_TOL metres? Works for concave rooms too. */
  function overlaps(A, B) {
    const ref = { lat: A[0][0], lng: A[0][1] }, k = Math.cos(ref.lat * Math.PI / 180);
    const m = p => [(p[1] - ref.lng) * k * MLAT, (p[0] - ref.lat) * MLAT];
    const TA = triangles(A.map(m)), TB = triangles(B.map(m));
    return TA.some(t => TB.some(u => satOverlap(t, u)));
  }
  /** Rooms may not overlap each other. Buildings and places can overlap anything (a room sits inside a building). */
  const clashes = (coords, level, ignoreId, kind) => (kind !== 'room' ? [] : rooms.filter(r => r.id !== ignoreId && kindOf(r) === 'room' && r.coords && r.coords.length >= 3 && onLevel(r, level) && overlaps(coords, r.coords)));
  function pointIn(ll, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const yi = poly[i][0], xi = poly[i][1], yj = poly[j][0], xj = poly[j][1];
      if ((yi > ll.lat) !== (yj > ll.lat) && ll.lng < (xj - xi) * (ll.lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function centroid(coords) {
    const n = coords.length; let la = 0, lo = 0;
    coords.forEach(c => { la += c[0]; lo += c[1]; });
    return { lat: la / n, lng: lo / n };
  }
  /** Closest point on a polygon outline: {lat,lng,dist}. */
  function nearWall(coords, ll) {
    let best = null;
    for (let i = 0; i < coords.length; i++) {
      const b = coords[(i + 1) % coords.length], q = NC.project(ll, { lat: coords[i][0], lng: coords[i][1] }, { lat: b[0], lng: b[1] });
      if (!best || q.dist < best.dist) best = q;
    }
    return best;
  }
  /** Nearest wall of any room on this floor (or just room `only`) within `max` metres. */
  function wallSnap(ll, only, max) {
    let best = null;
    roomsHere().forEach(r => {
      if (only && r.id !== only) return;
      const q = nearWall(r.coords, ll), score = q.dist + (kindOf(r) === 'room' ? 0 : 0.05);     // a room wall wins a tie with its building's wall
      if (q.dist <= (max || WALL_M) && (!best || score < best.score)) best = { room: r, lat: q.lat, lng: q.lng, dist: q.dist, score };
    });
    return best;
  }

  // ---------------------------------------------------------------- snapping (paths only)
  function floorNodes(f) {
    const out = [];
    Object.keys(data.nodes).forEach(id => { const n = data.nodes[id]; if ((n.floor || 1) === f) out.push({ id, lat: n.lat, lng: n.lng, manual: true }); });
    return out;
  }
  function distPx(p, a, b) {        // point-to-segment distance on screen
    const bx = b.x - a.x, by = b.y - a.y, l2 = bx * bx + by * by;
    let t = l2 ? ((p.x - a.x) * bx + (p.y - a.y) * by) / l2 : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + bx * t), p.y - (a.y + by * t));
  }
  // The crosshair is lifted above the bottom sheet on phones, so "centre" = where the crosshair really is.
  function centerPt() {
    const c = mapObj().getContainer(), r = c.getBoundingClientRect();
    if (ui && ui.cross && !ui.root.hidden) { const q = ui.cross.getBoundingClientRect(); if (q.width) return { x: q.left + q.width / 2 - r.left, y: q.top + q.height / 2 - r.top }; }
    return { x: c.clientWidth / 2, y: c.clientHeight / 2 };
  }
  function centerLL() { const p = centerPt(), c = mapObj().unproject([p.x, p.y]); return { lat: c.lat, lng: c.lng }; }
  /** Snap to almost anything on this floor. First any point within SNAP_PX: path points, doors, stairs, gates,
   *  corners of buildings / rooms / places / open areas, wall points, the shape being drawn. Else the nearest spot on any line:
   *  paths, walls, outlines, area edges. Path points and lines keep their ids so a new path joins the network. */
  function snapAny(exceptRoomId) {
    const map = mapObj(), c = centerPt(), f = floorNow();
    const scr = (lat, lng) => map.project([lng, lat]);
    let best = null, bd = SNAP_PX;
    const vtx = (lat, lng, extra) => { const p = scr(lat, lng), d = Math.hypot(p.x - c.x, p.y - c.y); if (d < bd) { bd = d; best = Object.assign({ type: 'corner', lat, lng }, extra); } };
    floorNodes(f).forEach(n => vtx(n.lat, n.lng, { type: 'node', id: n.id, manual: true }));
    const shapes = roomsHere().filter(r => r.id !== exceptRoomId).map(r => r.coords.concat([r.coords[0]]))
      .concat(data.areas.filter(a => a.floor === f && a.poly && a.poly.length >= 3).map(a => a.poly.concat([a.poly[0]])))
      .concat(wallsHere().filter(w => w.id !== exceptRoomId).map(w => w.line))
      .concat(floorNodes(f).map(n => stairPoly(data.nodes[n.id] || n)).filter(Boolean).map(P => P.concat([P[0]])));
    shapes.forEach(L => L.forEach(q => vtx(q[0], q[1])));
    if (mode === 'wall') draft.slice(0, -1).forEach(q => vtx(q.lat, q.lng));   // a wall may close a loop on itself
    if (best) return best;
    const ll = centerLL(); bd = SNAP_PX * 0.7;
    const seg = (A, B, extra) => {
      const d = distPx(c, scr(A.lat, A.lng), scr(B.lat, B.lng));
      if (d < bd) { const q = NC.project(ll, A, B); bd = d; best = Object.assign({ type: 'outline', lat: q.lat, lng: q.lng }, extra); }
    };
    data.edges.forEach(e => { const A = data.nodes[e.from], B = data.nodes[e.to]; if (A && B && (A.floor || 1) === f && (B.floor || 1) === f) seg(A, B, { type: 'edge', a: e.from, b: e.to }); });
    shapes.forEach(L => { for (let i = 1; i < L.length; i++) seg({ lat: L[i - 1][0], lng: L[i - 1][1] }, { lat: L[i][0], lng: L[i][1] }); });
    return best;
  }
  /** What the + is snapping to right now. Paths join points/lines; doors stick to a room wall; the rest never snap. */
  function target() {
    if (mode === 'door') return doorTarget();
    if (mode === 'edit' && sel && sel.kind === 'wcut') { const w = wallById(sel.id), m = w && wallAt(w, centerLL()); return m && m.d <= 3 ? { type: 'outline', lat: m.lat, lng: m.lng } : null; }   // cut marks always sit on the wall, snap or not
    if (!snapOn) return null;
    if (mode === 'room' && form.rMode !== 'draw') return null;                 // a box is placed by its middle
    const sv = mode === 'edit' && sel && sel.kind === 'node' && data.nodes[sel.id], vert = sv && /stairs|elevator|stairend/.test(sv.type);
    if (mode === 'edit' && !(sel && (sel.kind === 'corner' || sel.kind === 'wpt')) && !vert) return null;
    return snapAny(sel && (sel.kind === 'corner' || sel.kind === 'wpt') ? sel.id : null);
  }
  /** Door spot: the nearest room/building/place outline or drawn wall within WALL_M. Snapping off: exactly at the +, same rule for which wall. */
  function doorTarget() {
    const ll = centerLL(), r = wallSnap(ll);
    let w = null;
    wallsHere().forEach(x => { for (let i = 1; i < x.line.length; i++) { const q = NC.project(ll, { lat: x.line[i - 1][0], lng: x.line[i - 1][1] }, { lat: x.line[i][0], lng: x.line[i][1] }); if (q.dist <= WALL_M && (!w || q.dist < w.dist)) w = q; } });
    if (!r && !w) return null;
    const p = r && (!w || r.dist <= w.dist + 0.05) ? r : w;        // an outline wins a tie: the door then belongs to that room
    const room = r && r.dist <= WALL_M + 0.5 ? r.room : null;          // a door on a drawn wall still belongs to the building it touches
    return snapOn ? { type: 'wall', lat: p.lat, lng: p.lng, room } : { type: 'free', lat: ll.lat, lng: ll.lng, room };
  }

  // ---------------------------------------------------------------- persistence
  const counts = () => KINDS.map(k => rooms.filter(r => kindOf(r) === k).length + ' ' + T(k + 's')).join(' · ') + ' · ' + Object.keys(data.nodes).length + T(' points · ') + data.edges.length + T(' lines · ') + data.areas.length + T(' areas · ') + data.walls.length + T(' walls');
  const useCount = m => +(lsGet('ne_used_' + m) || 0);
  function bumpUse(m) { const n = useCount(m); if (n < 9) lsSet('ne_used_' + m, String(n + 1)); }
  function changed() {
    ver++; bumpUse(mode); lsSet('ne_intro', '1');                  // first real edit: the 3-step card has done its job
    dirty = true; savedNote = '';
    lsSet('dev_navgraph', JSON.stringify(data));
    if (base) lsSet('dev_navgraph_base', JSON.stringify(base));
    persistRooms();
    renderAll();
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => { if (NS()) NS().reloadGraph().then(renderAll); }, 350);
  }
  function touch(r) { roomDirty.add(r.id); dirty = true; persistRooms(); }
  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) {
      let msg = ''; try { msg = (await r.json()).msg || ''; } catch (e) { /* not json */ }
      const err = new Error(msg || (url + ' HTTP ' + r.status)); err.server = !!msg; throw err;
    }
    try { return await r.json(); } catch (e) { return null; }
  }
  async function saveServer() {
    if (!base) {     // the map never came from the server when the editor opened: saving would replace it with this nearly empty copy
      toast(T('The map could not be loaded from the server when the editor opened. Your changes are kept in this browser: reload the page (Ctrl+F5) and open the editor again.'), 'error');
      return;
    }
    const bad = issues.filter(i => i.code === 'nodoor');
    if (bad.length) { toast(bad.length + T(' room') + (bad.length > 1 ? T('s have') : T(' has')) + T(' no door. Fix it in Check, then Save.'), 'error'); setMode('check'); return; }
    const btn = $('neSave'); if (btn) btn.disabled = true;
    rooms.forEach(r => { if (!r.kind) { r.kind = kindOf(r); roomDirty.add(r.id); } });     // old places get their type written on the first Save
    try {
      for (const id of Array.from(roomDirty)) { const r = roomById(id); if (r) { r.kind = kindOf(r); await post('/save_place', r); } roomDirty.delete(id); }
      for (const id of Array.from(roomGone)) { await post('/delete_place', { id }); roomGone.delete(id); }
      persistRooms();
      const res = await post('/save_navgraph', base ? Object.assign({}, data, { _base: base }) : data);
      if (res && res.graph) setData(res.graph);              // merged: now also shows what others saved
      base = JSON.parse(JSON.stringify(data));
      history = [];                       // undo snapshots are from before the merge: restoring one would delete others' saved work
      lsDel('dev_navgraph'); lsDel('dev_navgraph_base'); lsDel('dev_rooms');
      if (clearOldBuildings) { lsDel('dev_buildings'); clearOldBuildings = false; }   // now saved as real buildings
      dirty = false; savedNote = T('Saved');
      toast(T('Map saved'), 'success');
      if (typeof loadPlaces === 'function') loadPlaces();
      await NS().reloadGraph();
    } catch (e) {
      lsSet('dev_navgraph', JSON.stringify(data)); if (base) lsSet('dev_navgraph_base', JSON.stringify(base)); persistRooms();
      savedNote = e.server ? T('Not saved — draft kept in this browser') : T('No server — draft kept in this browser');
      toast(e.server ? e.message : T('Server not reachable. Use ⋮ → Export JSON for the walkways (rooms need the server).'), 'error');
    }
    if (btn) btn.disabled = false;
    renderAll();
  }
  function exportJson() { downloadJson(data, 'navgraph.json'); }
  function downloadJson(obj, name) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function importJson(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const j = JSON.parse(rd.result);
        if (!j || typeof j !== 'object' || Array.isArray(j) || !j.nodes || !j.edges) throw new Error('not a navgraph file');
        snapshot(); setData(j); sel = null; draft = []; changed(); toast(T('Imported'), 'success');
      } catch (e) { toast(T('Import failed: ') + e.message, 'error'); }
    };
    rd.readAsText(file);
  }

  // ---------------------------------------------------------------- checker
  function nodeLabel(n) {
    if (n.type === 'gate') return T('Gate ') + n.num + (n.name ? ' (' + n.name + ')' : '');
    if (n.type === 'door') { const r = roomById(n.placeId); return T('Door of ') + (r ? r.name : '?'); }
    if (n.type === 'stairend') { const t = endTarget(n); return T('Stairs start') + (t ? ' · ' + T(n.dir === 'up' ? 'up to floor ' : 'down to floor ') + lab(t) : ''); }
    return (n.type === 'elevator' ? T('Lift') : n.type === 'stairs' ? T('Stairs') : T('Point')) + (n.name ? ' ' + n.name : '');
  }
  function check() {
    const out = [], linked = new Set();
    data.edges.forEach(e => { linked.add(e.from); linked.add(e.to); });
    rooms.forEach(r => {
      if (!r.coords || r.coords.length < 3) return;
      const c = centroid(r.coords), at = { lat: c.lat, lng: c.lng, floor: navFloor(r), sel: { kind: 'room', id: r.id } };
      if (needsDoor(r) && !doorsOf(r.id).length) out.push(Object.assign({ lvl: 'error', code: 'nodoor', text: T('Room "') + r.name + T('" has no door'), short: r.name }, at));
    });
    const lv = rooms.filter(r => kindOf(r) === 'room' && r.coords && r.coords.length >= 3);
    for (let i = 0; i < lv.length; i++) for (let j = i + 1; j < lv.length; j++) {
      if (lvlOf(lv[i]) === lvlOf(lv[j]) && overlaps(lv[i].coords, lv[j].coords)) {
        const c = centroid(lv[i].coords);
        out.push({ lvl: 'error', code: 'overlap', text: '"' + lv[i].name + T('" overlaps "') + lv[j].name + '"', lat: c.lat, lng: c.lng, floor: lvlOf(lv[i]) + 1, sel: { kind: 'room', id: lv[i].id } });
      }
    }
    const byNum = {};
    Object.keys(data.nodes).forEach(id => { const n = data.nodes[id]; if (n.type === 'gate') (byNum[n.num] = byNum[n.num] || []).push(id); });
    Object.keys(byNum).forEach(num => { if (byNum[num].length > 1) { const n = data.nodes[byNum[num][0]]; out.push({ lvl: 'error', code: 'gatedup', text: T('Gate number ') + num + T(' is used ') + byNum[num].length + T(' times'), lat: n.lat, lng: n.lng, floor: n.floor || 1, sel: { kind: 'node', id: byNum[num][0] } }); } });
    Object.keys(data.nodes).forEach(id => {
      const n = data.nodes[id];
      if (n.type === 'corridor' || linked.has(id) || (/stairs|elevator/.test(n.type) && Object.keys(endsOf(id)).length)) return;   // stairs with start points: the paths go to those
      out.push({ lvl: 'warn', code: 'lonely', text: nodeLabel(n) + T(' (floor ') + lab(n.floor || 1) + T(') is not on a path. Routes will use a dashed line.'), short: nodeLabel(n) + ' · ' + T('Floor ') + lab(n.floor || 1), lat: n.lat, lng: n.lng, floor: n.floor || 1, sel: { kind: 'node', id } });
    });
    const wg = wallGraph();
    data.edges.forEach(e => {
      const A = data.nodes[e.from], B = data.nodes[e.to]; if (!A || !B || (A.floor || 1) !== (B.floor || 1)) return;
      const f = A.floor || 1;
      if (wg.hasWalls(f) && wg.blocked(A, B, f)) out.push({ lvl: 'warn', code: 'wallcross', text: T('A path crosses a wall (floor ') + lab(f) + T('). Leave a gap in the wall where people walk through.'), lat: (A.lat + B.lat) / 2, lng: (A.lng + B.lng) / 2, floor: f, sel: { kind: 'edge', a: e.from, b: e.to } });
    });
    looseEnds().forEach(x => { const q = x.wall.line[x.i]; out.push({ lvl: 'warn', code: 'wallgap', text: T('Wall ends almost meet (') + Math.round(x.d * 100) + T(' cm gap, floor ') + lab(x.wall.floor) + T('). Tap Join wall ends.'), short: Math.round(x.d * 100) + T(' cm gap · ') + T('Floor ') + lab(x.wall.floor), lat: q[0], lng: q[1], floor: x.wall.floor, sel: { kind: 'wall', id: x.wall.id } }); });
    rooms.forEach(r => {
      if (!isWalkIn(r)) return;
      const f = isAll(r) ? 1 : lvlOf(r) + 1;                                          // walk-in buildings are entered on the ground
      if (!wg.entrySpots(r.coords, f, r.openSides).length) { const c = centroid(r.coords); out.push({ lvl: 'warn', code: 'noentry', text: '"' + r.name + T('" has no way in: every open side is behind a wall. Open another side or add a door.'), lat: c.lat, lng: c.lng, floor: f, sel: { kind: 'room', id: r.id } }); }
    });
    return out;
  }
  function goTo(it) {
    if (!it) return;
    if (it.floor !== floorNow() && typeof switchFloor === 'function') switchFloor(it.floor - 1);
    mapObj().easeTo({ center: [it.lng, it.lat], zoom: Math.max(mapObj().getZoom(), 20), duration: 500, offset: [0, ui ? -ui.sheet.offsetHeight / 2 : 0] });   // keep it above the sheet
    setMode('edit'); sel = it.sel; renderAll();
  }

  // ---------------------------------------------------------------- map layers
  const COL = { door: '#34c759', entrance: '#30b0c7', stairs: '#af52de', elevator: '#5856d6', gate: '#1a73e8', draft: '#12b5cb', bad: '#ff3b30' };
  const SOURCES = ['ne-areas', 'ne-rooms', 'ne-stairs', 'ne-walls', 'ne-cut', 'ne-sides', 'ne-preview', 'ne-pin-edges', 'ne-pin-nodes', 'ne-edges', 'ne-nodes', 'ne-sel', 'ne-handles', 'ne-draft', 'ne-draft-pts', 'ne-snap'];
  const PLACE_LAYERS = ['places-fill', 'places-outline', 'places-label', 'nav-stairs-fill', 'nav-stairs-line', 'nav-doors'];
  function ensureLayers() {
    const map = mapObj(); if (!map) return false;
    if (layersReady && map.getSource('ne-edges')) return true;
    try {
      SOURCES.forEach(id => { if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY }); });
      const L = (o) => map.addLayer(o);
      const roomCol = ['case', ['get', 'nodoor'], '#ff9500', ['get', 'c']];
      L({ id: 'ne-areas-fill', type: 'fill', source: 'ne-areas', paint: { 'fill-color': '#34c759', 'fill-opacity': 0.16 } });
      L({ id: 'ne-areas-line', type: 'line', source: 'ne-areas', paint: { 'line-color': '#1e8e3e', 'line-width': ['case', ['get', 'sel'], 4, 2.5], 'line-dasharray': [2, 2] } });
      L({ id: 'ne-rooms-fill', type: 'fill', source: 'ne-rooms', paint: { 'fill-color': roomCol, 'fill-opacity': ['case', ['get', 'sel'], 0.45, 0.22] } });
      L({ id: 'ne-rooms-line', type: 'line', source: 'ne-rooms', paint: { 'line-color': roomCol, 'line-width': ['case', ['get', 'sel'], 4, 2.5] } });
      L({ id: 'ne-sides-closed', type: 'line', source: 'ne-sides', filter: ['!', ['get', 'open']], paint: { 'line-color': '#8e8e93', 'line-width': 4, 'line-dasharray': [1.5, 1.5] } });
      L({ id: 'ne-sides-open', type: 'line', source: 'ne-sides', filter: ['get', 'open'], paint: { 'line-color': '#34c759', 'line-width': 5 } });
      L({ id: 'ne-stairs-fill', type: 'fill', source: 'ne-stairs', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['case', ['get', 'sel'], 0.5, 0.3] } });
      L({ id: 'ne-stairs-line', type: 'line', source: 'ne-stairs', paint: { 'line-color': ['get', 'c'], 'line-width': ['case', ['get', 'sel'], 4, 2.5] } });
      L({ id: 'ne-walls', type: 'line', source: 'ne-walls', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['get', 'cut'], '#8e8e93', '#9b1c1c'], 'line-width': ['case', ['get', 'sel'], 8, 5] } });   // grey while cutting so the red piece stands out
      L({ id: 'ne-cut', type: 'line', source: 'ne-cut', layout: { 'line-cap': 'round' }, paint: { 'line-color': COL.bad, 'line-width': 10, 'line-dasharray': [1, 0.6] } });
      L({ id: 'ne-preview-fill', type: 'fill', source: 'ne-preview', paint: { 'fill-color': ['case', ['get', 'bad'], COL.bad, COL.draft], 'fill-opacity': 0.28 } });
      L({ id: 'ne-preview-line', type: 'line', source: 'ne-preview', paint: { 'line-color': ['case', ['get', 'bad'], COL.bad, COL.draft], 'line-width': 3 } });
      L({ id: 'ne-pin-edges', type: 'line', source: 'ne-pin-edges', paint: { 'line-color': '#ffffff', 'line-width': 3, 'line-dasharray': [1, 2], 'line-opacity': 0.6 } });
      L({ id: 'ne-edges-casing', type: 'line', source: 'ne-edges', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#202124', 'line-width': 9, 'line-opacity': 0.45 } });
      L({ id: 'ne-edges', type: 'line', source: 'ne-edges', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 5 } });
      L({ id: 'ne-pin-nodes', type: 'circle', source: 'ne-pin-nodes', paint: { 'circle-radius': 4.5, 'circle-color': ['case', ['get', 'assumed'], 'rgba(255,255,255,0.4)', '#ffffff'], 'circle-stroke-color': '#5f6368', 'circle-stroke-width': 1.5, 'circle-opacity': 0.9 } });
      L({ id: 'ne-nodes', type: 'circle', source: 'ne-nodes', paint: {
        'circle-radius': ['match', ['get', 'type'], 'corridor', 5, 'gate', 9, 'stairend', 6.5, 7.5],
        'circle-color': ['match', ['get', 'type'], 'door', COL.door, 'entrance', COL.entrance, 'stairs', COL.stairs, 'stairend', COL.stairs, 'elevator', COL.elevator, 'gate', COL.gate, '#ffffff'],
        'circle-stroke-color': ['case', ['get', 'lonely'], COL.bad, ['match', ['get', 'type'], 'corridor', '#202124', '#ffffff']], 'circle-stroke-width': 2.5 } });
      L({ id: 'ne-sel-line', type: 'line', source: 'ne-sel', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#1a73e8', 'line-width': 8, 'line-opacity': 0.8 } });
      L({ id: 'ne-sel', type: 'circle', source: 'ne-sel', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 13, 'circle-color': 'rgba(26,115,232,0.18)', 'circle-stroke-color': '#1a73e8', 'circle-stroke-width': 3 } });
      L({ id: 'ne-draft', type: 'line', source: 'ne-draft', layout: { 'line-cap': 'butt' }, paint: { 'line-color': COL.draft, 'line-width': 5, 'line-dasharray': [1.6, 1.4] } });
      L({ id: 'ne-draft-pts', type: 'circle', source: 'ne-draft-pts', paint: { 'circle-radius': 7, 'circle-color': '#ffffff', 'circle-stroke-color': COL.draft, 'circle-stroke-width': 3.5 } });
      L({ id: 'ne-handles', type: 'circle', source: 'ne-handles', paint: { 'circle-radius': ['case', ['get', 'sel'], 11, 8], 'circle-color': ['case', ['get', 'sel'], '#ff9500', '#ffffff'], 'circle-stroke-color': '#1a73e8', 'circle-stroke-width': 3 } });
      L({ id: 'ne-snap', type: 'circle', source: 'ne-snap', paint: { 'circle-radius': 14, 'circle-color': 'rgba(52,199,89,0.15)', 'circle-stroke-color': '#34c759', 'circle-stroke-width': 3 } });
      layersReady = true; return true;
    } catch (e) { console.warn('map editor layers', e); return false; }
  }
  const setSrc = (id, features) => { const s = mapObj().getSource(id); if (s) s.setData({ type: 'FeatureCollection', features }); };
  const pt = (lng, lat, props) => ({ type: 'Feature', properties: props || {}, geometry: { type: 'Point', coordinates: [lng, lat] } });
  const ln = (coords, props) => ({ type: 'Feature', properties: props || {}, geometry: { type: 'LineString', coordinates: coords } });
  const poly = (coords, props) => { const ring = coords.map(c => [c[1], c[0]]); ring.push(ring[0]); return { type: 'Feature', properties: props || {}, geometry: { type: 'Polygon', coordinates: [ring] } }; };
  function placeLayersVisible(on) {
    const map = mapObj(); if (!map) return;
    PLACE_LAYERS.forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); });
  }

  function drawData() {
    const f = floorNow(), g = graph();
    const nodes = [], edges = [], pinNodes = [], pinEdges = [], linked = new Set();
    data.edges.forEach(e => { linked.add(e.from); linked.add(e.to); });
    Object.keys(data.nodes).forEach(id => {
      const n = data.nodes[id]; if ((n.floor || 1) !== f) return;
      const type = n.type || 'corridor';
      nodes.push(pt(n.lng, n.lat, { id, type, lonely: type !== 'corridor' && !linked.has(id) }));
    });
    data.edges.forEach(e => {
      const a = coord(e.from), b = coord(e.to); if (!a || !b || (a.floor || 1) !== f) return;
      edges.push(ln([[a.lng, a.lat], [b.lng, b.lat]], { a: e.from, b: e.to }));
    });
    if (g) {
      g.nodes.forEach(n => { if (n.source === 'pin' && n.floor === f) pinNodes.push(pt(n.lng, n.lat, { id: n.id, assumed: !!n.assumed })); });
      g.edges.forEach(e => {
        if (e.source !== 'pin') return;
        const a = g.nodes.get(e.a), b = g.nodes.get(e.b); if (!a || !b || a.floor !== f) return;
        pinEdges.push(ln([[a.lng, a.lat], [b.lng, b.lat]]));
      });
    }
    setSrc('ne-nodes', nodes); setSrc('ne-edges', edges); setSrc('ne-pin-nodes', pinNodes); setSrc('ne-pin-edges', pinEdges);
    setSrc('ne-rooms', roomsHere().sort((a, b) => KIND[kindOf(b)].rank - KIND[kindOf(a)].rank).map(r => poly(r.coords, { id: r.id, c: r.open && kindOf(r) === 'room' ? '#12b5cb' : KIND[kindOf(r)].col, nodoor: needsDoor(r) && !doorsOf(r.id).length, sel: !!(sel && (sel.kind === 'room' || sel.kind === 'corner') && sel.id === r.id) })));
    setSrc('ne-areas', data.areas.filter(a => a.floor === f).map(a => poly(a.poly, { id: a.id, sel: !!(sel && sel.kind === 'area' && sel.id === a.id) })));
    const sn0 = sel && sel.kind === 'node' && data.nodes[sel.id], selIds = sn0 ? groupOf(sn0.type === 'stairend' ? sn0.stair : sel.id) : [];
    setSrc('ne-stairs', Object.keys(data.nodes).filter(id => { const n = data.nodes[id]; return stairPoly(n) && (n.floor || 1) === f; })
      .map(id => { const n = data.nodes[id]; return poly(stairPoly(n), { id, c: n.type === 'elevator' ? COL.elevator : COL.stairs, sel: selIds.includes(id) }); }));
    endTags(f);
    setSrc('ne-walls', wallsHere().map(w => ln(w.line.map(q => [q[1], q[0]]), { id: w.id, sel: !!(sel && (sel.kind === 'wall' || sel.kind === 'wpt' || sel.kind === 'wcut') && sel.id === w.id), cut: !!(sel && sel.kind === 'wcut' && sel.id === w.id) })));
    const sr = sel && sel.kind === 'room' && roomById(sel.id);
    setSrc('ne-sides', sr && isWalkIn(sr) && onLevel(sr, lvl()) ? sr.coords.map((a, i) => { const b = sr.coords[(i + 1) % sr.coords.length]; return ln([[a[1], a[0]], [b[1], b[0]]], { open: sideOpen(sr, i) }); }) : []);
    const s = [];
    if (sel && sel.kind === 'node' && data.nodes[sel.id]) { const n = data.nodes[sel.id]; if ((n.floor || 1) === f) s.push(pt(n.lng, n.lat)); }
    if (sel && sel.kind === 'edge') { const a = coord(sel.a), b = coord(sel.b); if (a && b && (a.floor || 1) === f) s.push(ln([[a.lng, a.lat], [b.lng, b.lat]])); }
    setSrc('ne-sel', s);
    const hr = sel && (sel.kind === 'room' || sel.kind === 'corner') && roomById(sel.id);
    const hw = sel && (sel.kind === 'wall' || sel.kind === 'wpt') && wallById(sel.id);
    setSrc('ne-handles', hr && onLevel(hr, lvl()) ? hr.coords.map((c, i) => pt(c[1], c[0], { sel: sel.kind === 'corner' && sel.i === i }))
      : hw && hw.floor === f ? hw.line.slice(0, isClosed(hw.line) ? -1 : undefined).map((c, i) => pt(c[1], c[0], { sel: sel.kind === 'wpt' && sel.i === i }))
      : sel && sel.kind === 'wcut' ? sel.marks.map(m => pt(m.lng, m.lat, { sel: true })) : []);
  }

  /** Cheap part: the dashed draft line, room preview, snap ring and crosshair colour. Runs on every map move. */
  function drawLive() {
    raf = 0;
    if (!isOpen || !layersReady) return;
    const tg = target();
    const c = tg ? { lat: tg.lat, lng: tg.lng } : centerLL();
    const coords = draft.map(p => [p.lng, p.lat]);
    if (isDrawing() && draft.length) coords.push([c.lng, c.lat]);
    if ((mode === 'area' || mode === 'room') && draft.length >= 2) coords.push(coords[0]);
    setSrc('ne-draft', coords.length >= 2 ? [ln(coords)] : []);
    setSrc('ne-draft-pts', draft.map(p => pt(p.lng, p.lat)));
    setSrc('ne-snap', tg && tg.type !== 'free' ? [pt(tg.lng, tg.lat)] : []);
    let prev = [];
    if (mode === 'room' && form.rMode === 'draw' && draft.length >= 2) {
      const pc = draft.map(p => [p.lat, p.lng]).concat([[c.lat, c.lng]]);
      prev = [poly(pc, { bad: (form.rKind === 'room' && !isSimple(pc)) || (!form.over && clashes(pc, lvl(), null, form.rKind).length > 0) })];
    } else if (mode === 'room' && form.rMode !== 'draw' && +form.rW > 0 && +form.rD > 0) {
      const cs = corners(c, +form.rW, +form.rD, +form.rRot || 0);
      prev = [poly(cs, { bad: !form.over && clashes(cs, lvl(), null, form.rKind).length > 0 })];
    } else if (mode === 'stairs' && form.vMode === 'draw' && draft.length >= 2) {
      prev = [poly(draft.map(p => [p.lat, p.lng]).concat([[c.lat, c.lng]]), {})];
    } else if (mode === 'stairs' && form.vMode !== 'draw' && +form.vW > 0 && +form.vD > 0) {
      prev = [poly(corners(c, +form.vW, +form.vD, +form.vRot || 0), {})];
    }
    if (moving) prev = moveGhost(c);
    if (merging && merging.ring) prev = [poly(merging.ring, {})];
    if (cutting) {
      const cp = cutting.pts.concat([[c.lat, c.lng]]), R = roomById(cutting.id);
      setSrc('ne-draft', [ln(cp.map(q => [q[1], q[0]]))]);
      setSrc('ne-draft-pts', cutting.pts.map(q => pt(q[1], q[0])));
      const parts = R && cp.length >= 2 && window.polygonClipping ? splitRing(R.coords, cp) : [];
      prev = parts.length >= 2 ? parts.map(p => poly(p, {})) : [];
    }
    setSrc('ne-preview', prev);
    let cut = [];
    if (sel && sel.kind === 'wcut' && sel.marks.length) {
      const w = wallById(sel.id), m2 = sel.marks[1] || (tg && wallAt(w, c));
      if (w && m2) cut = [ln(cutParts(w, sel.marks[0], m2, sel.flip).gone.map(q => [q[1], q[0]]))];
    }
    setSrc('ne-cut', cut);
    if (ui) {
      ui.cross.classList.toggle('snap', !!tg && tg.type !== 'free');
      const m = $('neMeters'); if (m && mode === 'walk') m.textContent = draftInfo(c);
      const w = $('neWarn'); if (w) w.hidden = !(prev.length && prev[0].properties.bad) || moving;
    }
  }
  const live = () => { if (!raf) raf = requestAnimationFrame(drawLive); };

  function draftLength(extra) {
    let m = 0;
    for (let i = 1; i < draft.length; i++) m += NC.distance(draft[i - 1], draft[i]);
    if (extra && draft.length) m += NC.distance(draft[draft.length - 1], extra);
    return Math.round(m);
  }
  function draftInfo(c) {
    if (!draft.length) return T('Move the map so + sits on the path start');
    return draft.length + T(' point') + (draft.length > 1 ? S() : '') + ' · ' + draftLength() + ' m' + (c ? ' (+' + Math.round(NC.distance(draft[draft.length - 1], c)) + T(' m to +)') : '');
  }

  // ---------------------------------------------------------------- actions
  function addPoint() {
    const tg = target(), c = tg ? { lat: tg.lat, lng: tg.lng } : centerLL();
    const last = draft[draft.length - 1];
    if (last && NC.distance(last, c) < 0.3) { toast(T('Move the map first')); return; }
    draft.push({ lat: c.lat, lng: c.lng, floor: floorNow(), snap: tg });
    renderSheet(); drawLive();
  }
  function resolve(p) {
    const s = p.snap;
    if (s && s.type === 'node' && coord(s.id)) return s.id;
    if (s && s.type === 'edge' && hasEdge(s.a, s.b)) return splitEdge(s.a, s.b, p);
    return newNode(p, p.floor, 'corridor');
  }
  function commitDraft() {
    if (mode === 'area') { commitArea(); return; }
    if (mode === 'wall') { commitWall(); return; }
    if (mode === 'room') { commitRoomDraw(); return; }
    if (mode === 'stairs') { placeStairs(); return; }
    if (draft.length < 2) { toast(T('Add at least 2 points')); return; }
    snapshot();
    const ids = draft.map(resolve);
    for (let i = 1; i < ids.length; i++) addEdge(ids[i - 1], ids[i]);
    const m = draftLength(), n = draft.length;
    draft = [];
    changed(); toast(T('Path added · ') + n + T(' points · ') + m + ' m', 'success');
  }
  function commitArea() {
    if (draft.length < 3) { toast(T('Add at least 3 corners')); return; }
    snapshot();
    data.areas.push({ id: 'a' + uid(), floor: floorNow(), poly: draft.map(p => [p.lat, p.lng]) });
    draft = [];
    changed(); toast(T('Open area added. People walk straight across it.'), 'success');
  }
  const wallById = id => data.walls.find(w => w.id === id);
  const isClosed = L => L.length > 3 && NC.distance({ lat: L[0][0], lng: L[0][1] }, { lat: L[L.length - 1][0], lng: L[L.length - 1][1] }) < 0.01;
  /** Nearest spot on wall w to ll: position s = segment index + t, plus lat/lng and distance in m. */
  function wallAt(w, ll) {
    let best = null;
    for (let k = 1; k < w.line.length; k++) {
      const q = NC.project(ll, { lat: w.line[k - 1][0], lng: w.line[k - 1][1] }, { lat: w.line[k][0], lng: w.line[k][1] });
      if (!best || q.dist < best.d) best = { s: k - 1 + q.t, lat: q.lat, lng: q.lng, d: q.dist };
    }
    return best;
  }
  /** Split line L at positions a < b. Returns [head (start..a), mid (a..b), tail (b..end)] as [lat,lng] lists. */
  function splitAt(L, a, b) {
    const P = s => { const k = Math.min(Math.floor(s), L.length - 2), t = s - k; return [L[k][0] + (L[k + 1][0] - L[k][0]) * t, L[k][1] + (L[k + 1][1] - L[k][1]) * t]; };
    const head = L.filter((q, j) => j < a).concat([P(a)]);
    const mid = [P(a)].concat(L.filter((q, j) => j > a && j < b), [P(b)]);
    const tail = [P(b)].concat(L.filter((q, j) => j > b));
    return [head, mid, tail];
  }
  /** What a cut keeps and removes. Open wall: the part between the marks goes. Closed wall: flip picks which side goes. */
  function cutParts(w, m1, m2, flip) {
    const a = Math.min(m1.s, m2.s), b = Math.max(m1.s, m2.s), [head, mid, tail] = splitAt(w.line, a, b);
    if (!isClosed(w.line)) return { gone: mid, keep: [head, tail] };
    const round = tail.concat(head.slice(1));                     // the loop's other side, joined through the old start point
    return flip ? { gone: round, keep: [mid] } : { gone: mid, keep: [round] };
  }
  const lineLen = L => { let m = 0; for (let i = 1; i < L.length; i++) m += NC.distance({ lat: L[i - 1][0], lng: L[i - 1][1] }, { lat: L[i][0], lng: L[i][1] }); return m; };
  function applyCut() {
    const w = wallById(sel.id); if (!w || sel.marks.length < 2) return;
    const parts = cutParts(w, sel.marks[0], sel.marks[1], sel.flip).keep.filter(L => L.length >= 2 && lineLen(L) >= 0.2);   // drop crumbs under 20 cm
    snapshot();
    data.walls = data.walls.filter(x => x.id !== w.id);
    parts.forEach((L, i) => data.walls.push({ id: i ? 'w' + uid() : w.id, floor: w.floor, line: L }));
    sel = parts.length ? { kind: 'wall', id: w.id } : null;
    changed(); toast(T('Piece removed'), 'success');
  }
  function markCut() {
    const w = wallById(sel.id), m = w && wallAt(w, centerLL());
    if (!m || m.d > 3) { toast(T('Put the + on this wall (within 3 m).'), 'error'); return; }
    sel.marks.push(m); renderAll();
  }
  /** Move / add / delete point sel.i of the selected wall. A closed loop keeps its first and last point together. */
  function editWallPt(op) {
    const w = wallById(sel.id); if (!w) return;
    const L = w.line.map(q => q.slice()), i = sel.i, closed = isClosed(w.line), last = L.length - 1;
    if (op === 'move') { const c = (snapOn && snapAny(w.id)) || centerLL(); L[i] = [c.lat, c.lng]; if (closed && i === 0) L[last] = L[0].slice(); }
    else if (op === 'add') { const j = i < last ? i + 1 : i - 1, lo = Math.min(i, j); L.splice(lo + 1, 0, [(L[i][0] + L[j][0]) / 2, (L[i][1] + L[j][1]) / 2]); sel.i = lo + 1; }
    else if (op === 'del') {
      if (L.length - (closed ? 1 : 0) <= 2) { toast(T('A wall needs at least 2 points'), 'error'); return; }
      L.splice(i, 1); if (closed && i === 0) L[L.length - 1] = L[0].slice();
      sel.i = Math.max(0, i - 1);
    }
    snapshot(); w.line = L; changed();
  }
  /** Move each end of `line` onto another wall on `floor` if it is within JOIN_M: a wall point first, else the nearest spot on a wall line.
   *  Returns how many ends moved. Bigger gaps stay (they may be doorways). */
  function joinEnds(line, floor, selfId) {
    let moved = 0;
    [0, line.length - 1].forEach(i => {
      const e = { lat: line[i][0], lng: line[i][1] }; let best = null;
      data.walls.forEach(w => {
        if (w.id === selfId || w.floor !== floor) return;
        w.line.forEach(q => { const d = NC.distance(e, { lat: q[0], lng: q[1] }); if (d <= JOIN_M && (!best || d < best.d - 0.05)) best = { d, lat: q[0], lng: q[1] }; });
        for (let k = 1; k < w.line.length; k++) {
          const q = NC.project(e, { lat: w.line[k - 1][0], lng: w.line[k - 1][1] }, { lat: w.line[k][0], lng: w.line[k][1] });
          if (q.dist <= JOIN_M && (!best || q.dist < best.d - 0.05)) best = { d: q.dist, lat: q.lat, lng: q.lng };     // a wall point wins a near-tie
        }
      });
      if (best && best.d > 1e-6) { line[i] = [best.lat, best.lng]; moved++; }
    });
    return moved;
  }
  /** Is `e` inside wall x's bounding box grown by r degrees? */
  function near(x, e, r) {
    let a = 90, b = -90, c = 180, d = -180;
    x.line.forEach(q => { a = Math.min(a, q[0]); b = Math.max(b, q[0]); c = Math.min(c, q[1]); d = Math.max(d, q[1]); });
    return e.lat > a - r && e.lat < b + r && e.lng > c - r * 1.04 && e.lng < d + r * 1.04;
  }
  /** Loose ends: [{wall, d}] for every wall end that is 1 cm..JOIN_M from another wall. */
  function looseEnds() {
    const out = [];
    data.walls.forEach(w => [0, w.line.length - 1].forEach(i => {
      const e = { lat: w.line[i][0], lng: w.line[i][1] }; let d = Infinity;
      const r = JOIN_M / 111320 * 1.5;
      data.walls.forEach(x => {
        if (x.id === w.id || x.floor !== w.floor) return;
        if (!near(x, e, r)) return;
        for (let k = 1; k < x.line.length; k++) d = Math.min(d, NC.project(e, { lat: x.line[k - 1][0], lng: x.line[k - 1][1] }, { lat: x.line[k][0], lng: x.line[k][1] }).dist);
      });
      if (d >= 0.01 && d <= JOIN_M) out.push({ wall: w, i, d });
    }));
    return out;
  }
  function joinAllEnds() {
    snapshot(); let n = 0;
    data.walls.forEach(w => { n += joinEnds(w.line, w.floor, w.id); });
    changed(); toast(T('Joined ') + n + T(' wall ends'), 'success');
  }
  function commitWall() {
    if (draft.length < 2) { toast(T('Add at least 2 points')); return; }
    snapshot();
    const line = draft.map(p => [p.lat, p.lng]), j = joinEnds(line, floorNow());
    data.walls.push({ id: 'w' + uid(), floor: floorNow(), line });
    const m = draftLength(); draft = [];
    changed(); toast(T('Wall added · ') + m + T(' m. Straight-line shortcuts no longer cross it.') + (j ? T(' (joined to another wall)') : ''), 'success');
  }
  function undo() {
    if (draft.length) { draft.pop(); renderSheet(); drawLive(); return; }
    if (!history.length) { toast(T('Nothing to undo')); return; }
    restore(history.pop()); sel = null; changed();
  }

  function placeRoom(force) {
    const ll = centerLL(), w = +form.rW, d = +form.rD, rot = +form.rRot || 0;
    if (!(w >= 1.5 && d >= 1.5)) { toast(T('Width and depth must be at least 1.5 m'), 'error'); return; }
    const coords = corners(ll, w, d, rot), bad = clashes(coords, lvl(), null, form.rKind);
    if (bad.length && !force && !form.over) { toast(T('Overlaps ') + bad.map(r => '"' + r.name + '"').join(', ') + T('. Move the map, or tick Allow overlap.'), 'error'); return; }
    addRoom(coords, { lat: ll.lat, lng: ll.lng, w, d, rot });
  }
  function addRoom(coords, shape) {
    snapshot();
    const k = form.rKind, r = { id: k + '_' + uid(), kind: k, name: form.rName.trim() || KIND[k].label, category: form.rCat || CATS[k][0], floor: k === 'building' ? ['all'] : lvl(), coords, images: [], panoramaId: '', hours: '', about: '', shape };
    if (k === 'room') r.open = form.rOpen;
    if (k === 'building') { const n = Math.max(1, parseInt(form.rFloors, 10) || 1); r.number = String(form.rNumber).trim(); r.floors = n; r.heightM = Math.round(n * FLOOR_M * 10) / 10; }
    rooms.push(r); roomDirty.add(r.id);
    form.rName = ''; form.rNumber = ''; draft = [];
    changed();
    if (k === 'room' && !r.open) { setMode('door'); toast(T('Room placed. Now put + on its wall and add a door.'), 'success'); }
    else toast(KIND[k].label + T(' added') + (k === 'room' ? T('. Open room, no door needed.') : T('. Doors are optional: use the Door tab if people enter at a set spot.')), 'success');
  }
  function commitRoomDraw() {
    if (draft.length < 3) { toast(T('Add at least 3 corners')); return; }
    const coords = draft.map(p => [p.lat, p.lng]);
    if (form.rKind === 'room' && !isSimple(coords)) { toast(T('The edges cross. Move a corner so no two edges cross.'), 'error'); return; }
    if (areaM2(coords) < 2) { toast(T('Too small'), 'error'); return; }
    const bad = clashes(coords, lvl(), null, form.rKind);
    if (bad.length && !form.over) { toast(T('Overlaps ') + bad.map(r => '"' + r.name + '"').join(', ') + T('. Fix the corners, or tick Allow overlap.'), 'error'); return; }
    addRoom(coords, null);
  }
  /** Resize / rotate / move a room. Its doors ride along and are pulled back onto the new walls. */
  function reshape(r, patch, force) {
    const s = Object.assign({}, r.shape, patch), coords = corners(s, s.w, s.d, s.rot);
    const bad = clashes(coords, lvlOf(r), r.id, kindOf(r));
    if (bad.length && !force && !form.over) { toast(T('Overlaps "') + bad[0].name + T('". Not changed (tick Allow overlap to force).'), 'error'); renderSheet(); return false; }
    snapshot();
    const dl = s.lat - r.shape.lat, dg = s.lng - r.shape.lng;
    const ds = doorsOf(r.id).map(id => data.nodes[id]);
    ds.forEach(n => { n.lat += dl; n.lng += dg; });
    r.shape = s; r.coords = coords;
    ds.forEach(n => { const q = nearWall(coords, n); n.lat = q.lat; n.lng = q.lng; });
    touch(r); changed(); return true;
  }
  /** Apply a new outline (corner edit / move of a drawn room): edges may not cross, no overlap; doors are pulled back onto the walls. */
  function setCoords(r, coords) {
    if (kindOf(r) === 'room' && !isSimple(coords)) { toast(T('The edges cross. Move a corner so no two edges cross.'), 'error'); renderSheet(); return false; }
    const bad = clashes(coords, lvlOf(r), r.id, kindOf(r));
    if (bad.length && !form.over) { toast(T('Overlaps "') + bad[0].name + T('". Not changed (tick Allow overlap to force).'), 'error'); renderSheet(); return false; }
    snapshot();
    const ds = doorsOf(r.id).map(id => data.nodes[id]);
    r.coords = coords; r.shape = null;                    // a hand-edited outline is no longer a plain box
    ds.forEach(n => { const q = nearWall(coords, n); n.lat = q.lat; n.lng = q.lng; });
    touch(r); changed(); return true;
  }
  function editCorner(op) {
    const r = sel && roomById(sel.id); if (!r) return;
    const co = r.coords.map(c => c.slice()), i = sel.i;
    if (op === 'move') { const tg = snapOn ? snapAny(r.id) : null, c = tg || centerLL(); co[i] = [c.lat, c.lng]; }
    else if (op === 'add') { const j = (i + 1) % co.length; co.splice(i + 1, 0, [(co[i][0] + co[j][0]) / 2, (co[i][1] + co[j][1]) / 2]); }
    else if (op === 'del') { if (co.length <= 3) { toast(T('Needs at least 3 corners'), 'error'); return; } co.splice(i, 1); }
    const oldOpen = r.openSides, n = r.coords.length;
    if (setCoords(r, co) && op !== 'move') {
      if (oldOpen && oldOpen.length) { r.openSides = remapSides(oldOpen, op, i, n); if (r.openSides.length >= r.coords.length) delete r.openSides; touch(r); }
      sel = { kind: 'corner', id: r.id, i: op === 'add' ? i + 1 : Math.max(0, i - 1) };
    }
    renderAll();
  }
  /** Side numbers after a corner is added after `i` (side i splits in two) or corner `i` is deleted (sides i-1 and i merge). */
  function remapSides(open, op, i, n) {
    const out = new Set();
    open.forEach(j => {
      if (op === 'add') { if (j < i) out.add(j); else if (j === i) { out.add(i); out.add(i + 1); } else out.add(j + 1); }
      else { const jj = j === i ? (i - 1 + n) % n : j; out.add(jj < i ? jj : jj - 1); }
    });
    return Array.from(out).sort((a, b) => a - b);
  }
  function toggleSide(r, i) {
    const n = r.coords.length, cur = new Set(r.openSides && r.openSides.length ? r.openSides : Array.from({ length: n }, (_, k) => k));
    if (cur.has(i)) { if (cur.size === 1) { toast(T('At least one side must stay open (or add a door)'), 'error'); return; } cur.delete(i); } else cur.add(i);
    snapshot();
    if (cur.size === n) delete r.openSides; else r.openSides = Array.from(cur).sort((a, b) => a - b);
    touch(r); changed();
  }
  function deleteRoom(id) {
    const r = roomById(id); if (!r) return;
    if (!confirm(T('Delete ') + KIND[kindOf(r)].label.toLowerCase() + ' "' + r.name + T('" and its doors?'))) return;
    snapshot();
    doorsOf(id).forEach(deleteNode);
    rooms = rooms.filter(x => x.id !== id);
    roomDirty.delete(id); roomGone.add(id);
    sel = null; changed();
  }
  function placeDoor() {
    const tg = target();
    if (!tg) { toast(T('Put the + on a wall (within ') + WALL_M + ' m)', 'error'); return; }
    snapshot();
    const id = newNode(tg, floorNow(), 'door', { name: form.dName.trim() || undefined, placeId: tg.room ? tg.room.id : undefined });
    sel = { kind: 'node', id }; form.dName = '';
    changed(); toast(tg.room ? T('Door added to "') + tg.room.name + T('". Draw a path to it if people should walk there.') : T('Door added to the wall. Draw a path to it if people should walk there.'), 'success');
  }
  function placeStairs() {
    const floors = (form.vFloors || [1, 2]).slice().sort((a, b) => a - b);
    if (floors.length < 2) { toast(T('Tick at least two floors')); return; }
    const drawn = form.vMode === 'draw';
    if (drawn && draft.length < 3) { toast(T('Add at least 3 corners')); return; }
    const outline = drawn ? draft.map(p => [p.lat, p.lng]) : undefined;
    const ll = drawn ? centroid(outline) : (target() || centerLL());
    snapshot();
    const type = form.vKind;
    const box = !drawn && +form.vW > 0 && +form.vD > 0 ? { w: +form.vW, d: +form.vD, rot: +form.vRot || 0 } : undefined;   // footprint drawn around the point; routing still uses the point
    const ids = floors.map(fl => newNode(ll, fl, type, { name: form.vName.trim() || undefined, box, poly: outline && outline.map(q => q.slice()) }));
    draft = [];
    data.transitions.push({ id: 't_' + uid(), type: type === 'elevator' ? 'elevator' : 'staircase', nodes: ids });
    sel = { kind: 'node', id: ids[floors.indexOf(floorNow())] || ids[0] };
    changed();
    toast((type === 'elevator' ? T('Lift') : T('Stairs')) + T(' placed on floors ') + floors.map(lab).join(', ') + T('. Draw paths to it.'), 'success');
  }
  function nextGateNum() { const used = new Set(gates().map(n => +n.num)); let i = 1; while (used.has(i)) i++; return i; }
  function placeGate() {
    if (floorNow() !== 1) { toast(T('Gates go on floor G. Switch floor first.'), 'error'); return; }
    const num = parseInt(form.gNum, 10) || nextGateNum();
    if (gates().some(n => +n.num === num)) { toast(T('Gate ') + num + T(' already exists'), 'error'); return; }
    snapshot();
    const id = newNode(target() || centerLL(), 1, 'gate', { num, name: form.gName.trim() || undefined });
    sel = { kind: 'node', id }; form.gNum = ''; form.gName = '';
    changed(); toast(T('Gate ') + num + T(' placed'), 'success');
  }

  function tapSelect(pxPt) {
    const f = floorNow(), map = mapObj(), ll = map.unproject([pxPt.x, pxPt.y]), at = { lat: ll.lat, lng: ll.lng };
    const hr = sel && (sel.kind === 'room' || sel.kind === 'corner') && roomById(sel.id);
    if (hr && onLevel(hr, lvl())) {                                    // corner dots of the selected room come first
      let bi = -1, bd = 22;
      hr.coords.forEach((c, i) => { const p = map.project([c[1], c[0]]), d = Math.hypot(p.x - pxPt.x, p.y - pxPt.y); if (d < bd) { bd = d; bi = i; } });
      if (bi >= 0) { sel = { kind: 'corner', id: hr.id, i: bi }; renderAll(); return; }
    }
    const hw = sel && (sel.kind === 'wall' || sel.kind === 'wpt') && wallById(sel.id);
    if (hw && hw.floor === f) {
      let bi = -1, bd = 22;
      hw.line.forEach((c, i) => { const p = map.project([c[1], c[0]]), d = Math.hypot(p.x - pxPt.x, p.y - pxPt.y); if (d < bd) { bd = d; bi = i; } });
      if (bi >= 0) { sel = { kind: 'wpt', id: hw.id, i: isClosed(hw.line) && bi === hw.line.length - 1 ? 0 : bi }; renderAll(); return; }
    }
    if (sel && sel.kind === 'wcut') return;                          // cutting: taps on the map do not change the selection
    let node = null, nd = 24;
    Object.keys(data.nodes).forEach(id => {
      const n = data.nodes[id]; if ((n.floor || 1) !== f) return;
      const p = map.project([n.lng, n.lat]); const d = Math.hypot(p.x - pxPt.x, p.y - pxPt.y);
      if (d < nd) { nd = d; node = id; }
    });
    sel = node ? { kind: 'node', id: node } : null;
    if (!sel) {
      let be = null, bd = 14;
      data.edges.forEach(e => {
        const A = data.nodes[e.from], B = data.nodes[e.to]; if (!A || !B || (A.floor || 1) !== f) return;
        const d = distPx(pxPt, map.project([A.lng, A.lat]), map.project([B.lng, B.lat]));
        if (d < bd) { bd = d; be = e; }
      });
      if (be) sel = { kind: 'edge', a: be.from, b: be.to };
    }
    if (!sel) {
      let bw = null, bd = 14;
      wallsHere().forEach(w => { for (let i = 1; i < w.line.length; i++) { const d = distPx(pxPt, map.project([w.line[i - 1][1], w.line[i - 1][0]]), map.project([w.line[i][1], w.line[i][0]])); if (d < bd) { bd = d; bw = w; } } });
      if (bw) sel = { kind: 'wall', id: bw.id };
    }
    if (!sel) { const id = Object.keys(data.nodes).find(k => { const n = data.nodes[k]; return stairPoly(n) && (n.floor || 1) === f && pointIn(at, stairPoly(n)); }); if (id) sel = { kind: 'node', id }; }
    if (!sel) { const r = roomsHere().filter(x => pointIn(at, x.coords)).sort((a, b) => KIND[kindOf(a)].rank - KIND[kindOf(b)].rank || areaM2(a.coords) - areaM2(b.coords))[0]; if (r) sel = { kind: 'room', id: r.id }; }   // room beats place beats building, then the smallest
    if (!sel) { const a = data.areas.find(x => x.floor === f && pointIn(at, x.poly)); if (a) sel = { kind: 'area', id: a.id }; }
    renderAll();
  }
  /** Where the selected thing is anchored: this point sits under the + while moving. */
  function moveAnchor() {
    if (!sel) return null;
    if (sel.kind === 'room') { const r = roomById(sel.id); return r ? (r.shape ? { lat: r.shape.lat, lng: r.shape.lng } : centroid(r.coords)) : null; }
    const n = sel.kind === 'node' && data.nodes[sel.id]; return n ? { lat: n.lat, lng: n.lng } : null;
  }
  /** Outline drawn at the + while moving (red when a room would overlap). Points need none: the + is the ghost. */
  function moveGhost(c) {
    const a = moveAnchor(); if (!a) return [];
    const dl = c.lat - a.lat, dg = c.lng - a.lng, sh = q => [q[0] + dl, q[1] + dg];
    if (sel.kind === 'room') {
      const r = roomById(sel.id), cs = r.shape ? corners(c, r.shape.w, r.shape.d, r.shape.rot) : r.coords.map(sh);
      return [poly(cs, { bad: !form.over && clashes(cs, lvlOf(r), r.id, kindOf(r)).length > 0 })];
    }
    const sp = stairPoly(data.nodes[sel.id]);
    return sp ? [poly(sp.map(sh), {})] : [];
  }
  function startMove() {
    const a = moveAnchor(); if (!a) return;
    const map = mapObj(), p = map.project([a.lng, a.lat]), cp = centerPt();
    moving = true; renderAll();
    map.panBy([p.x - cp.x, p.y - cp.y], { duration: 300 });     // start with the + on the thing, so nothing jumps
  }
  function endMove(place) { if (place) moveSelected(); moving = false; renderAll(); }
  function moveSelected() {
    if (!sel) return;
    if (sel.kind === 'corner') { editCorner('move'); return; }
    if (sel.kind === 'room') {
      const r = roomById(sel.id), c = centerLL(); if (!r) return;
      if (r.shape) { reshape(r, { lat: c.lat, lng: c.lng }); return; }
      const m = centroid(r.coords), dl = c.lat - m.lat, dg = c.lng - m.lng;       // drawn room: slide the whole outline
      const ds = doorsOf(r.id).map(id => data.nodes[id]), old = ds.map(n => [n.lat, n.lng]);
      ds.forEach(n => { n.lat += dl; n.lng += dg; });                              // doors ride along
      if (!setCoords(r, r.coords.map(q => [q[0] + dl, q[1] + dg]))) ds.forEach((n, i) => { n.lat = old[i][0]; n.lng = old[i][1]; });
      return;
    }
    const n = sel.kind === 'node' && data.nodes[sel.id]; if (!n) return;
    const c = centerLL();
    if (n.type === 'door' && (!n.placeId || !snapOn)) {           // door on a drawn wall, or snapping off: same rule as placing one
      const t = doorTarget();
      if (!t) { toast(T('Put the + on a wall (within ') + WALL_M + ' m)', 'error'); return; }
      snapshot(); n.lat = t.lat; n.lng = t.lng; changed(); return;
    }
    if (n.type === 'door') {
      const w = wallSnap(c, n.placeId, 60);
      if (!w) { toast(T('Room not found'), 'error'); return; }
      snapshot(); n.lat = w.lat; n.lng = w.lng; changed(); return;
    }
    snapshot();
    if (n.type === 'stairs' || n.type === 'elevator' || n.type === 'stairend') { const t = target(); if (t) { c.lat = t.lat; c.lng = t.lng; } }
    if (n.type === 'stairs' || n.type === 'elevator') {           // whole column moves: every floor, its outline and its start points
      const dl = c.lat - n.lat, dg = c.lng - n.lng;
      groupOf(sel.id).forEach(o => {
        const m = data.nodes[o]; m.lat += dl; m.lng += dg;
        if (m.poly) m.poly = m.poly.map(q => [q[0] + dl, q[1] + dg]);
        Object.values(endsOf(o)).forEach(e => { data.nodes[e].lat += dl; data.nodes[e].lng += dg; });
      });
      changed(); return;
    }
    n.lat = c.lat; n.lng = c.lng;
    changed();
  }
  function deleteSelected() {
    if (!sel) return;
    if (sel.kind === 'room') { deleteRoom(sel.id); return; }
    snapshot();
    if (sel.kind === 'node') deleteNode(sel.id);
    else if (sel.kind === 'area') data.areas = data.areas.filter(a => a.id !== sel.id);
    else if (sel.kind === 'wall') data.walls = data.walls.filter(w => w.id !== sel.id);
    else removeEdge(sel.a, sel.b);
    sel = null; changed();
  }

  // ---------------------------------------------------------------- UI
  const places = () => (typeof allPlaces !== 'undefined' && Array.isArray(allPlaces) ? allPlaces : []);
  const ic = n => '<span class="material-symbols-rounded">' + n + '</span>';
  const fld = (id, label, val, attrs) => '<div class="ne-field"><label for="' + id + '">' + label + '</label><input id="' + id + '" value="' + esc(val) + '" ' + (attrs || '') + '></div>';
  const numFld = (id, label, val) => fld(id, label, val, 'type="number" inputmode="decimal" step="0.5"');
  const catFld = (id, cur, kind) => '<div class="ne-field"><label for="' + id + T('">Category</label><select id="') + id + '">' + (CATS[kind].includes(cur) || !cur ? CATS[kind] : CATS[kind].concat([cur])).map(c => '<option' + (c === cur ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></div>';
  const overFld = () => '<label class="ne-over"><input type="checkbox" id="neOver"' + (form.over ? ' checked' : '') + T('> Allow overlap</label>');

  function buildUI() {
    if (ui) return;
    const root = document.createElement('div'); root.className = 'ne-ui'; root.id = 'neUI'; root.hidden = true;
    root.innerHTML =
      '<div class="ne-top">' +
      '<button class="ne-round" id="neClose" aria-label="Close editor">' + ic('close') + '</button>' +
      '<button class="ne-pill ne-floorbtn" id="neFloorBtn" aria-haspopup="listbox" aria-expanded="false">' + ic('layers') + T('<span id="neFloorTxt">Floor G</span>') + ic('arrow_drop_down') + '</button>' +
      '<div class="ne-floors" id="neFloors" role="listbox" aria-label="Floor" hidden></div>' +
      T('<button class="ne-pill primary" id="neSave"><span class="ne-dot" id="neDot"></span>Save</button>') +
      '<button class="ne-round" id="neMore" aria-label="More" aria-expanded="false">' + ic('more_vert') + '</button>' +
      '<div class="ne-menu" id="neMenu" hidden>' +
      '<button id="neExport">' + ic('download') + T('Export JSON</button>') +
      '<button id="neImport">' + ic('upload') + T('Import walkways JSON</button>') +
      '<button id="neImportPlaces">' + ic('upload_file') + T('Import old places file</button>') +
      '<button id="neImportBld">' + ic('apartment') + T('Import old buildings (this browser)</button>') +
      '<button id="neClear" class="danger">' + ic('delete_sweep') + T('Delete all my walkways</button>') +
      '<div class="ne-menu-note" id="neCounts"></div></div>' +
      '<input type="file" id="neFile" accept="application/json,.json" hidden><input type="file" id="neFilePlaces" accept="application/json,.json" hidden></div>' +
      '<div class="ne-cross" id="neCross" aria-hidden="true"><svg viewBox="0 0 48 48"><circle class="ring" cx="24" cy="24" r="17"/><path class="tick" d="M24 3v10M24 35v10M3 24h10M35 24h10"/><circle class="dotc" cx="24" cy="24" r="3.2"/></svg></div>' +
      '<div class="ne-fabs" id="neFabs"><button class="ne-pill ne-snapbtn" id="neSnap" aria-pressed="true">' + ic('adjust') + '<span id="neSnapTxt"></span></button><button class="ne-pill" id="neUndo">' + ic('undo') + T('Undo</button>') +
      '<button class="ne-pill" id="neAdd">' + ic('add_circle') + T('Add point</button></div>') +
      '<div class="ne-sheet" id="neSheet"><button class="ne-grabbtn" id="neGrab" aria-expanded="true"><span class="ne-grab"></span>' + ic('expand_more') + '<span class="ne-grabtxt" id="neGrabTxt"></span></button>' +
      '<div class="ne-tabs" id="neTabs" role="tablist">' + MODES.map(m => '<button role="tab" data-mode="' + m.id + '">' + ic(m.icon) + '<span>' + T(m.label) + '</span>' + (m.id === 'check' ? '<i class="ne-badge" id="neBadge" hidden></i>' : '') + '</button>').join('') + '</div>' +
      '<div class="ne-body" id="neBody"></div></div>';
    document.body.appendChild(root);
    ui = { root, cross: $('neCross'), sheet: $('neSheet') };

    // collapse: the sheet shrinks to its handle + tool tabs so more map shows; remembered between visits
    const setCollapsed = c => {
      ui.sheet.classList.toggle('collapsed', c); lsSet('ne_collapsed', c ? '1' : '0');
      $('neGrab').setAttribute('aria-expanded', String(!c)); $('neGrab').setAttribute('aria-label', T(c ? 'Show tools' : 'Hide tools'));
      $('neGrabTxt').textContent = T(c ? 'Show tools' : 'Hide tools');
      syncSheetHeight(); live();
    };
    $('neGrab').onclick = () => setCollapsed(!ui.sheet.classList.contains('collapsed'));
    $('neTabs').addEventListener('click', () => { if (ui.sheet.classList.contains('collapsed')) setCollapsed(false); }, true);   // picking a tool opens the sheet
    setCollapsed(lsGet('ne_collapsed') === '1');
    $('neClose').onclick = closeEditor;
    $('neSave').onclick = saveServer;
    $('neUndo').onclick = undo;
    $('neAdd').onclick = addPoint;
    $('neSnap').onclick = () => { snapOn = !snapOn; lsSet('ne_snap', snapOn ? '1' : '0'); toast(T(snapOn ? 'Snapping on: the + sticks to corners, edges, walls and paths.' : 'Snapping off: things go exactly where the + is.')); renderAll(); };
    $('neMore').onclick = () => { const m = $('neMenu'); m.hidden = !m.hidden; $('neMore').setAttribute('aria-expanded', String(!m.hidden)); };
    $('neExport').onclick = () => { $('neMenu').hidden = true; exportJson(); };
    $('neImport').onclick = () => { $('neMenu').hidden = true; $('neFile').click(); };
    $('neFile').onchange = e => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; };
    $('neImportPlaces').onclick = () => { $('neMenu').hidden = true; $('neFilePlaces').click(); };
    $('neFilePlaces').onchange = e => { if (e.target.files[0]) importPlacesFile(e.target.files[0]); e.target.value = ''; };
    $('neImportBld').onclick = () => { $('neMenu').hidden = true; importLocalBuildings(); };
    $('neClear').onclick = () => {
      $('neMenu').hidden = true;
      if (!confirm(T('Delete every path, door, stair, gate and area you drew? (Buildings, rooms and places stay.) You can still press Undo.'))) return;
      snapshot(); setData({}); sel = null; draft = []; changed();
    };
    $('neTabs').addEventListener('scroll', tabFade, { passive: true });
    $('neTabs').addEventListener('click', e => { const b = e.target.closest('button[data-mode]'); if (b) setMode(b.dataset.mode); });
    $('neFloorBtn').onclick = () => { const l = $('neFloors'); l.hidden = !l.hidden; $('neFloorBtn').setAttribute('aria-expanded', String(!l.hidden)); };
    $('neFloors').addEventListener('click', e => {
      const b = e.target.closest('button[data-f]'); if (!b) return;
      $('neFloors').hidden = true; $('neFloorBtn').setAttribute('aria-expanded', 'false');
      if (typeof switchFloor === 'function') switchFloor(+b.dataset.f - 1);
    });
    if (window.ResizeObserver) new ResizeObserver(() => syncSheetHeight()).observe(ui.sheet);
  }
  function syncSheetHeight() { if (ui) document.documentElement.style.setProperty('--ne-sheet-h', ui.sheet.offsetHeight + 'px'); }

  function renderFloors() {
    const box = $('neFloors'); if (!box) return;
    const f = floorNow(); let h = '';
    for (let i = 1; i <= nFloors(); i++) h += '<button role="option" data-f="' + i + '" aria-selected="' + (i === f) + '" class="' + (i === f ? 'on' : '') + T('">Floor ') + lab(i) + '</button>';
    box.innerHTML = h;
    const t = $('neFloorTxt'); if (t) t.textContent = T('Floor ') + lab(f);
  }

  function renderSheet() {
    if (!ui) return;
    $('neTabs').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.mode === mode); b.setAttribute('aria-selected', String(b.dataset.mode === mode)); });
    $('neAdd').hidden = !isDrawing();
    $('neSnap').setAttribute('aria-pressed', String(snapOn)); $('neSnap').classList.toggle('off', !snapOn);
    $('neSnapTxt').textContent = T(snapOn ? 'Snap: on' : 'Snap: off');
    const undoBtn = $('neUndo'); if (undoBtn) undoBtn.disabled = !draft.length && !history.length;
    const body = $('neBody'); let h = '';
    if (mode === 'room') {
      const box = form.rMode !== 'draw', k = form.rKind;
      h = T('<div class="ne-title">Add</div>') +
        '<div class="ne-seg" id="neKind">' + KINDS.map(x => '<button data-k="' + x + '" class="' + (x === k ? 'on' : '') + '">' + ic(KIND[x].icon) + KIND[x].label + '</button>').join('') + '</div>' +
        '<p class="ne-tip">' + (k === 'building' ? T('A whole building. People tap it on the map to see its name, number and floors.') : k === 'room' ? T('A room inside a building. It needs a door unless it is open.') : T('Garden, parking, canteen, field: anything that is not a building or a room.')) + '</p>' +
        '<div class="ne-seg" id="neSeg"><button data-rm="box" class="' + (box ? 'on' : '') + '">' + ic('crop_square') + T('Box</button><button data-rm="draw" class="') + (box ? '' : 'on') + '">' + ic('draw') + T('Draw</button></div>') +
        (box ? T('<p class="ne-tip">Put the <b>+</b> in the middle, set the size, tap Place.</p>')
          : '<p class="ne-sub">' + draft.length + T(' corner') + (draft.length === 1 ? '' : S()) + T('</p><p class="ne-tip">Walk around the edge with <b>Add point</b>. The + turns green on another shape\'s corner so shared walls line up. Then Close shape.') + (k === 'room' ? T(' L or U shapes are fine; edges may not cross.') : '') + '</p>') +
        fld('neNName', T('Name'), form.rName, 'placeholder="' + (k === 'building' ? T('e.g. Academic Building') : k === 'room' ? T('e.g. Room 101') : T('e.g. Garden')) + '"') +
        (k === 'building' ? fld('neNNum', T('Building number'), form.rNumber, T('placeholder="e.g. 6"')) + fld('neNFl', T('Floors'), form.rFloors, 'type="number" inputmode="numeric" min="1" step="1"') : '') +
        catFld('neNCat', form.rCat, k) +
        (box ? numFld('neNW', T('Width m'), form.rW) + numFld('neND', T('Depth m'), form.rD) + numFld('neNRot', T('Rotate °'), form.rRot) : '') +
        (k === 'room' ? '<label class="ne-over"><input type="checkbox" id="neNOpen"' + (form.rOpen ? ' checked' : '') + T('> Open room, no door needed</label>') : '') +
        T('<p class="ne-warn" id="neWarn" hidden>Cannot place here: overlaps another room or the edges cross.</p>') + (k === 'room' ? overFld() : '') +
        (box ? T('<button class="ne-main" id="neGo">Place ') + (isTh() ? KIND[k].label : k) + '</button>' : '<button class="ne-main" id="neNext"' + (draft.length < 3 ? ' disabled' : '') + T('>Close shape</button>'));
    } else if (mode === 'door') {
      const need = rooms.filter(r => needsDoor(r) && !doorsOf(r.id).length).length;
      h = T('<div class="ne-title">Add a door</div><p class="ne-tip">Put the <b>+</b> on a wall of a building, room or place (it turns green) and tap Place. Each can have several doors. Doors do not join a path by themselves: draw the path to them.') + (need ? ' <b>' + need + T(' room') + (need > 1 ? S() : '') + T(' still without a door.</b>') : '') + '</p>' +
        fld('neDName', T('Name'), form.dName, T('placeholder="Optional, e.g. Back door"')) +
        T('<button class="ne-main" id="neGo">Place door here</button>');
    } else if (mode === 'stairs') {
      const fl = form.vFloors || (form.vFloors = [1, 2]);
      let chips = ''; for (let i = 1; i <= nFloors(); i++) chips += '<label class="ne-chk"><input type="checkbox" value="' + i + '"' + (fl.includes(i) ? ' checked' : '') + '><span>' + lab(i) + '</span></label>';
      h = T('<div class="ne-title">Add stairs or lift</div><p class="ne-tip">Tick every floor it reaches, put the <b>+</b> on it and tap Place. It stands alone: draw paths to it on each floor.</p>') +
        T('<div class="ne-field"><label for="neVKind">Kind</label><select id="neVKind"><option value="stairs"') + (form.vKind === 'stairs' ? ' selected' : '') + T('>Stairs</option><option value="elevator"') + (form.vKind === 'elevator' ? ' selected' : '') + T('>Lift</option></select></div>') +
        fld('neVName', T('Name'), form.vName, T('placeholder="e.g. Stairs A"')) +
        T('<div class="ne-field"><label>Floors</label><div class="ne-chks" id="neVFloors">') + chips + '</div></div>' +
        '<div class="ne-seg" id="neVSeg"><button data-vm="box" class="' + (form.vMode === 'box' ? 'on' : '') + '">' + ic('crop_square') + T('Box') + '</button><button data-vm="draw" class="' + (form.vMode === 'draw' ? 'on' : '') + '">' + ic('draw') + T('Draw') + '</button></div>' +
        (form.vMode === 'draw'
          ? '<p class="ne-sub">' + draft.length + T(' corner') + (draft.length === 1 ? '' : S()) + '</p><p class="ne-tip">' + T('Walk around the stairs with Add point, then tap Place here.') + '</p>' +
            '<button class="ne-main" id="neNext"' + (draft.length < 3 ? ' disabled' : '') + T('>Place here</button>')
          : numFld('neVW', T('Width m'), form.vW) + numFld('neVD', T('Depth m'), form.vD) + numFld('neVRot', T('Rotate °'), form.vRot) +
            T('<button class="ne-main" id="neGo">Place here</button>'));
    } else if (mode === 'walk') {
      h = T('<div class="ne-title">Draw a path</div>') +
        '<p class="ne-sub" id="neMeters">' + esc(draftInfo()) + '</p>' +
        T('<p class="ne-tip">Pan the map so the <b>+</b> is on the corridor, tap <b>Add point</b>. The + turns green when it snaps to an existing point or line, so paths join up. End on a door, stairs or gate to connect it.</p>') +
        '<button class="ne-main" id="neNext"' + (draft.length < 2 ? ' disabled' : '') + T('>Next</button>');
    } else if (mode === 'gate') {
      h = T('<div class="ne-title">Add a school gate</div><p class="ne-tip">Floor G only. Put the <b>+</b> on the gate. It shows as a blue numbered circle; the name appears when someone taps it.</p>') +
        fld('neGNum', T('Number'), form.gNum !== '' ? form.gNum : nextGateNum(), 'type="number" inputmode="numeric" min="1" step="1"') +
        fld('neGName', T('Name'), form.gName, T('placeholder="e.g. Main gate"')) +
        T('<button class="ne-main" id="neGo">Place gate here</button>');
    } else if (mode === 'area') {
      h = T('<div class="ne-title">Draw an open area</div>') +
        '<p class="ne-sub">' + draft.length + T(' corner') + (draft.length === 1 ? '' : S()) + '</p>' +
        T('<p class="ne-tip">For big open ground (field, courtyard). Walk around its edge with <b>Add point</b>, then Close area. People walk straight across it, no paths needed inside.</p>') +
        '<button class="ne-main" id="neNext"' + (draft.length < 3 ? ' disabled' : '') + T('>Close area</button>');
    } else if (mode === 'wall') {
      h = T('<div class="ne-title">Draw a wall</div>') +
        '<p class="ne-sub">' + draft.length + T(' point') + (draft.length === 1 ? '' : S()) + (draft.length ? ' · ' + draftLength() + ' m' : '') + T(' · floor ') + lab(floorNow()) + '</p>' +
        T('<p class="ne-tip">A fence or wall people cannot walk through. Walk along it with <b>Add point</b>, then Finish wall. The + turns green on a corner, the edge of a building, room or place, or another wall. Leave a gap where people pass. Drawn paths still cross it; only straight-line shortcuts stop.</p>') +
        '<button class="ne-main" id="neNext"' + (draft.length < 2 ? ' disabled' : '') + T('>Finish wall</button>');
    } else if (mode === 'check') {
      const er = issues.filter(i => i.lvl === 'error').length, wr = issues.length - er;
      h = T('<div class="ne-title">Checker</div><p class="ne-sub">') + er + T(' error') + (er === 1 ? '' : S()) + ' · ' + wr + T(' warning') + (wr === 1 ? '' : S()) + '</p>' +
        (issues.length ? issueGroups()
          : T('<p class="ne-tip">All good. Every room has a door, nothing overlaps, gate numbers are unique, and every door, stair and gate is on a path.</p>'));
    } else {
      h = editHtml();
    }
    const intro = !lsGet('ne_intro') ? '<div class="ne-intro" id="neIntro"><div class="ne-introhd"><b>' + T('Map editor in 3 steps') + '</b><button id="neIntroOk">' + T('Got it') + '</button></div><ol><li>' + T('Drag the map so the <b>+</b> sits where you want something.') + '</li><li>' + T('Pick a tool above, then tap the blue button.') + '</li><li>' + T('Tap <b>Save</b> when done. <b>Check</b> lists anything to fix.') + '</li></ol></div>' : '';
    body.innerHTML = intro + h;
    const tip = mode !== 'check' && mode !== 'edit' && useCount(mode) >= 3 && body.querySelector('.ne-tip');
    if (tip) { const d = document.createElement('details'); d.className = 'ne-how'; d.innerHTML = '<summary>' + ic('help') + T('How to use') + '</summary>'; tip.replaceWith(d); d.appendChild(tip); }   // learned: tip folds away
    wireBody();
    const ok = $('neIntroOk'); if (ok) ok.onclick = () => { lsSet('ne_intro', '1'); renderSheet(); };
    showTab();
    if (!window.ResizeObserver) syncSheetHeight();
  }
  /** Keep the active tool tab in view and show a fade on whichever side has more tabs. */
  let tabMode = '';
  function showTab() {
    const t = $('neTabs'), on = t && t.querySelector('button.on'); if (!t || tabMode === mode) return;   // layout reads only when the tool changes
    tabMode = mode;
    if (on && (on.offsetLeft < t.scrollLeft || on.offsetLeft + on.offsetWidth > t.scrollLeft + t.clientWidth)) t.scrollLeft = on.offsetLeft - (t.clientWidth - on.offsetWidth) / 2;
    tabFade();
  }
  function tabFade() {
    const t = $('neTabs'); if (!t) return;
    t.classList.toggle('more-l', t.scrollLeft > 2); t.classList.toggle('more-r', t.scrollLeft + t.clientWidth < t.scrollWidth - 2);
  }

  const GROUP = { nodoor: 'Rooms without a door', overlap: 'Overlapping rooms', gatedup: 'Duplicate gate numbers', lonely: 'Not on a path', wallcross: 'Paths crossing a wall', noentry: 'No way in', wallgap: 'Wall ends almost meet' };
  const GNOTE = { lonely: 'Routes to these use a dashed line. Draw a path to each.', wallgap: 'Join them so no one slips through the gap.' };
  const openGroups = new Set();
  /** Issues grouped by kind, errors first; long groups show 3 until opened. data-i keeps the index into `issues`. */
  function issueGroups() {
    const by = {};
    issues.forEach((it, i) => (by[it.code] = by[it.code] || []).push(i));
    return Object.keys(by).sort((a, b) => (issues[by[a][0]].lvl === 'error' ? 0 : 1) - (issues[by[b][0]].lvl === 'error' ? 0 : 1)).map(code => {
      const ids = by[code], lvl = issues[ids[0]].lvl, open = openGroups.has(code) || ids.length <= 4, shown = open ? ids : ids.slice(0, 3);
      return '<section class="ne-igroup ' + lvl + '"><h4>' + ic(lvl === 'error' ? 'error' : 'warning') + '<span>' + T(GROUP[code] || code) + '</span><b>' + ids.length + '</b></h4>' + (GNOTE[code] ? '<p class="ne-gnote">' + T(GNOTE[code]) + '</p>' : '') +
        shown.map(i => '<button class="ne-irow" data-i="' + i + '"><span>' + esc(issues[i].short || issues[i].text) + '</span>' + ic('chevron_right') + '</button>').join('') +
        (open ? '' : '<button class="ne-more" data-g="' + code + '">' + T('Show ') + (ids.length - 3) + T(' more') + '</button>') +
        (code === 'wallgap' ? '<button class="ne-sec" id="neJoin">' + ic('join') + T('Join wall ends') + '</button>' : '') + '</section>';
    }).join('');
  }
  function editHtml() {
    if (cutting) {
      const R = roomById(cutting.id), n = cutting.pts.length;
      return '<div class="ne-title">' + T('Cut room') + '</div><p class="ne-sub">' + esc(R ? R.name : '') + ' · ' + n + T(' points') + '</p><p class="ne-tip">' + T('Put the + outside one wall and tap Add point, then outside the other wall and tap Add point. Add more points for an L-shaped cut.') + '</p>' +
        '<div class="ne-row2"><button class="ne-sec" id="neCutAdd">' + ic('add_location') + T('Add point') + '</button><button class="ne-sec" id="neCutUndo"' + (n ? '' : ' disabled') + '>' + ic('undo') + T('Remove point') + '</button></div>' +
        '<button class="ne-main" id="neCutGo"' + (n >= 2 ? '' : ' disabled') + '>' + ic('content_cut') + T('Cut here') + '</button>' +
        '<div class="ne-row2"><button class="ne-sec" id="neCutCancel">' + ic('close') + T('Cancel') + '</button></div>';
    }
    if (merging) {
      const A = roomById(merging.a), B = merging.b && roomById(merging.b);
      if (!B) return '<div class="ne-title">' + T('Merge rooms') + '</div><p class="ne-sub">' + esc(A ? A.name : '') + '</p><p class="ne-tip">' + T('Tap the room to merge with. It must touch this one, on the same floor.') + '</p>' +
        '<div class="ne-row2"><button class="ne-sec" id="neMergeCancel">' + ic('close') + T('Cancel') + '</button></div>';
      return '<div class="ne-title">' + T('Merge rooms') + '</div><p class="ne-sub">' + esc(A.name) + ' + ' + esc(B.name) + '</p>' +
        '<div class="ne-field"><label for="neMName">' + T('Name') + '</label><input id="neMName" value="' + esc(merging.name) + '"></div>' +
        '<button class="ne-main" id="neMergeGo">' + ic('join_full') + T('Merge into one room') + '</button>' +
        '<div class="ne-row2"><button class="ne-sec" id="neMergeCancel">' + ic('close') + T('Cancel') + '</button></div>';
    }
    if (moving && sel) {
      const r = sel.kind === 'room' && roomById(sel.id), n = sel.kind === 'node' && data.nodes[sel.id];
      return '<div class="ne-title">' + T('Moving ') + esc(r ? r.name : n ? nodeLabel(n) : '') + '</div><p class="ne-tip">' + T('Pan the map. It follows the +. Then tap Place here.') + '</p>' +
        '<button class="ne-main" id="neMovePlace">' + ic('check') + T('Place here') + '</button>' +
        '<div class="ne-row2"><button class="ne-sec" id="neMoveCancel">' + ic('close') + T('Cancel') + '</button></div>';
    }
    const move = '<button class="ne-sec" id="neMove">' + ic('open_with') + T('Move') + '</button>';
    const del = '<button class="ne-sec danger" id="neDel">' + ic('delete') + T('Delete</button>');
    if (sel && sel.kind === 'room' && roomById(sel.id)) {
      const r = roomById(sel.id), nd = doorsOf(r.id).length, s = r.shape, k = kindOf(r);
      return '<div class="ne-title">' + KIND[k].label + '</div><p class="ne-sub">' + (nd ? nd + T(' door') + (nd > 1 ? S() : '') : (k !== 'room' ? T('No door (optional)') : r.open ? T('Open room') : T('No door yet'))) + '</p>' +
        T('<div class="ne-field"><label for="neRKind">Type</label><select id="neRKind">') + KINDS.map(x => '<option value="' + x + '"' + (x === k ? ' selected' : '') + '>' + KIND[x].label + '</option>').join('') + '</select></div>' +
        fld('neRName', T('Name'), r.name) +
        (k === 'building' ? fld('neRNum', T('Building number'), r.number || '', T('placeholder="e.g. 6"')) + fld('neRFl', T('Floors'), r.floors || '', 'type="number" inputmode="numeric" min="1" step="1"') : '') +
        catFld('neRCat', r.category, k) +
        (s ? numFld('neRW', T('Width m'), s.w) + numFld('neRD', T('Depth m'), s.d) + numFld('neRRot', T('Rotate °'), s.rot) : '') +
        T('<p class="ne-tip">Tap a white corner dot on the map to move, add or delete that corner.</p>') +
        (k === 'room' ? '<label class="ne-over"><input type="checkbox" id="neROpen"' + (r.open ? ' checked' : '') + T('> Open room, no door needed</label>') : '') +
        fld('neRAbout', T('About'), r.about || '') +
        (typeof allPins !== 'undefined' && allPins.length ? T('<div class="ne-field"><label for="neRPano">360°</label><select id="neRPano"><option value="">— none —</option>') + allPins.map(p => '<option value="' + esc(p.id) + '"' + (p.id === r.panoramaId ? ' selected' : '') + '>' + esc(p.name || p.id) + '</option>').join('') + '</select></div>' : '') +
        T('<div class="ne-field"><label for="neRPhoto">Photo</label><input id="neRPhoto" type="file" accept="image/*"></div>') +
        (k === 'room' ? overFld() : '') +
        (isWalkIn(r) ? T('<div class="ne-field"><label>Open sides</label><div class="ne-chks" id="neSides">') + r.coords.map((c, i) => '<button class="ne-chip ne-side' + (sideOpen(r, i) ? ' on' : '') + '" data-side="' + i + '" aria-pressed="' + sideOpen(r, i) + '">' + ic(sideOpen(r, i) ? 'check' : 'block') + esc(sideName(r, i)) + '</button>').join('') + T('</div><p class="ne-tip">No door, so people walk in from any open side (green on the map). Tap a side to close it.</p></div>') : '') +
        T('<div class="ne-field"><label>Doors</label><div class="ne-chks">') + (doorsOf(r.id).map((id, i) => '<button class="ne-chip" data-door="' + id + '">' + ic('door_front') + esc(data.nodes[id].name || (T('Door ') + (i + 1))) + '</button>').join('') || T('<span class="ne-sub">none</span>')) + '</div></div>' +
        '<div class="ne-row2"><button class="ne-sec" id="neAddDoor">' + ic('door_front') + T('Add door</button>') + move + '</div>' +
        (k !== 'building' && !isAll(r) ? '<div class="ne-row2"><button class="ne-sec" id="neMerge">' + ic('join_full') + T('Merge') + '</button><button class="ne-sec" id="neCut">' + ic('content_cut') + T('Cut') + '</button></div>' : '') +
        (k === 'building' ? copyHtml(r.floors) : !isAll(r) ? copyHtml(0, true) : '') +
        '<div class="ne-row2">' + del + '</div>';
    }
    if (sel && sel.kind === 'corner' && roomById(sel.id)) {
      const r = roomById(sel.id);
      return T('<div class="ne-title">Corner ') + (sel.i + 1) + T(' of ') + r.coords.length + '</div><p class="ne-sub">' + esc(r.name) + T('. Pan so + is where the corner should go (it snaps to other rooms\' corners).</p>') +
        T('<button class="ne-main" id="neCMove">Move corner to +</button>') +
        '<div class="ne-row2"><button class="ne-sec" id="neCAdd">' + ic('add') + T('Add corner after</button><button class="ne-sec danger" id="neCDel">') + ic('delete') + T('Delete corner</button></div>') +
        '<div class="ne-row2"><button class="ne-sec" id="neCBack">' + ic('arrow_back') + T('Back to room</button></div>');
    }
    if (sel && sel.kind === 'node' && data.nodes[sel.id]) {
      const n = data.nodes[sel.id];
      if (n.type === 'gate') {
        return T('<div class="ne-title">Gate ') + esc(n.num) + '</div>' +
          fld('neGENum', T('Number'), n.num, 'type="number" inputmode="numeric" min="1" step="1"') + fld('neEName', T('Name'), n.name || '') +
          '<div class="ne-row2">' + move + del + '</div>';
      }
      const room = n.type === 'door' && roomById(n.placeId);
      const isV = n.type === 'stairs' || n.type === 'elevator';
      const bx = isV && n.poly ? '<p class="ne-sub">' + T('Drawn outline. To change it, delete and draw again.') + '</p>' : isV ? numFld('neSW', T('Width m'), n.box ? n.box.w : 0) + numFld('neSD', T('Depth m'), n.box ? n.box.d : 0) + numFld('neSRot', T('Rotate °'), n.box ? n.box.rot || 0 : 0) + '<p class="ne-tip">' + T('Box drawn around it on every floor it reaches. Width 0 = dot only.') + '</p>' : '';
      let ends = '';
      if (isV) {
        const e = endsOf(sel.id), up = endTarget({ stair: sel.id, dir: 'up', floor: n.floor || 1 }), dn = endTarget({ stair: sel.id, dir: 'down', floor: n.floor || 1 });
        const chip = (dir, t) => e[dir] ? '<button class="ne-chip on" data-end="' + e[dir] + '">' + ic(dir === 'up' ? 'arrow_upward' : 'arrow_downward') + T(dir === 'up' ? 'up to floor ' : 'down to floor ') + lab(t) + '</button>' : '';
        ends = '<div class="ne-title" style="font-size:15px;margin-top:6px">' + T('Stairs start') + '</div>' +
          (e.up || e.down ? '<div class="ne-chks">' + (up ? chip('up', up) : '') + (dn ? chip('down', dn) : '') + '</div>' : '') +
          '<div class="ne-row2">' + (up ? '<button class="ne-sec" id="neEndUp">' + ic('arrow_upward') + T('Up start at +') + '</button>' : '') +
          (dn ? '<button class="ne-sec" id="neEndDn">' + ic('arrow_downward') + T('Down start at +') + '</button>' : '') + '</div>' +
          '<p class="ne-tip">' + T('Optional. Put the + where people step on (it sticks to the outline). Routes go there and say which floor the stairs lead to.') + '</p>';
      }
      let vfl = '';
      if (isV) {
        const have = groupOf(sel.id).map(o => data.nodes[o].floor || 1);
        let chips = '';
        for (let i = 1; i <= nFloors(); i++) chips += '<label class="ne-chip ne-copyf"><input type="checkbox" value="' + i + '"' + (have.includes(i) ? ' checked' : '') + '>' + esc(lab(i)) + '</label>';
        vfl = '<div class="ne-field"><label for="neVType">' + T('Type') + '</label><select id="neVType"><option value="stairs"' + (n.type === 'stairs' ? ' selected' : '') + '>' + T('Stairs') + '</option><option value="elevator"' + (n.type === 'elevator' ? ' selected' : '') + '>' + T('Lift') + '</option></select></div>' +
          '<div class="ne-field ne-copy"><label>' + ic('layers') + T('Reaches floors') + '</label><div class="ne-chks" id="neVFl">' + chips + '</div><p class="ne-tip">' + T('Tick every floor these stairs reach. Adding a floor puts them at the same spot there; draw a path to them on that floor.') + '</p></div>';
      }
      return '<div class="ne-title">' + esc(nodeLabel(n)) + '</div>' + vfl + bx + ends + (room ? T('<p class="ne-sub">Sits on the wall of "') + esc(room.name) + '"</p><div class="ne-row2"><button class="ne-sec" id="neToRoom">' + ic('meeting_room') + T('Open room</button></div>') : '') +
        fld('neEName', T(isV ? 'Name (all floors)' : 'Name'), n.name || '', T('placeholder="Optional"')) + '<div class="ne-row2">' + move + del + '</div>';
    }
    if (sel && sel.kind === 'edge') {
      const a = coord(sel.a), b = coord(sel.b);
      return T('<div class="ne-title">Path line</div><p class="ne-sub">') + (a && b ? Math.round(NC.distance(a, b)) + ' m' : '') + '</p>' +
        '<div class="ne-row2"><button class="ne-sec danger" id="neDel">' + ic('delete') + T('Delete line</button></div>');
    }
    if (sel && sel.kind === 'wpt' && wallById(sel.id)) {
      const w = wallById(sel.id), n = w.line.length - (isClosed(w.line) ? 1 : 0);
      return '<div class="ne-title">' + T('Point ') + (sel.i + 1) + T(' of ') + n + '</div><p class="ne-sub">' + T('Wall') + T('. Pan so + is where the point should go.') + '</p>' +
        '<button class="ne-main" id="neWMove">' + T('Move point to +') + '</button>' +
        '<div class="ne-row2"><button class="ne-sec" id="neWAdd">' + ic('add') + T('Add point after') + '</button><button class="ne-sec danger" id="neWDel">' + ic('delete') + T('Delete point') + '</button></div>' +
        '<div class="ne-row2"><button class="ne-sec" id="neWBack">' + ic('arrow_back') + T('Back to wall') + '</button></div>';
    }
    if (sel && sel.kind === 'wcut' && wallById(sel.id)) {
      const two = sel.marks.length >= 2, closed = isClosed(wallById(sel.id).line);
      return '<div class="ne-title">' + T('Cut the wall') + '</div><p class="ne-tip">' +
        T(!sel.marks.length ? 'Put the + on the wall where the cut starts, then tap Mark here.' : !two ? 'Now put the + where the cut ends and tap Mark here.' : closed ? 'The red part will be removed. On a closed wall, Other side picks the other part.' : 'The red part will be removed.') + '</p>' +
        (two ? '<button class="ne-main danger" id="neWApply">' + ic('content_cut') + T('Remove red part') + '</button>' : '<button class="ne-main" id="neWMark">' + T('Mark here') + '</button>') +
        '<div class="ne-row2">' + (two && closed ? '<button class="ne-sec" id="neWFlip">' + ic('swap_horiz') + T('Other side') + '</button>' : '') + '<button class="ne-sec" id="neWBack">' + ic('close') + T('Cancel') + '</button></div>';
    }
    if (sel && sel.kind === 'wall') {
      const w = data.walls.find(x => x.id === sel.id);
      return T('<div class="ne-title">Wall</div><p class="ne-sub">') + (w ? wallLen(w) + ' m · ' + w.line.length + T(' points · floor ') + lab(w.floor) : '') + T('</p><p class="ne-tip">Straight-line shortcuts do not cross it. Drawn paths still do.</p>') +
        '<p class="ne-tip">' + T('Tap a white dot to move that point, or cut out a piece.') + '</p>' +
        '<div class="ne-row2"><button class="ne-sec" id="neWCut">' + ic('content_cut') + T('Cut out a piece') + '</button><button class="ne-sec danger" id="neDel">' + ic('delete') + T('Delete wall</button></div>');
    }
    if (sel && sel.kind === 'area') {
      const a = data.areas.find(x => x.id === sel.id);
      return T('<div class="ne-title">Open area</div><p class="ne-sub">') + (a ? a.poly.length + T(' corners · floor ') + lab(a.floor) : '') + T('</p><p class="ne-tip">People walk straight across it.</p>') + copyHtml() +
        '<div class="ne-row2"><button class="ne-sec danger" id="neDel">' + ic('delete') + T('Delete area</button></div>');
    }
    return T('<div class="ne-title">Edit</div><p class="ne-tip">Tap a room, door, gate, point, line, wall or open area on the map, or pick a room below.</p>') +
      T('<div class="ne-field"><label for="neRFind">Find</label><input id="neRFind" type="search" placeholder="Room name" value="') + esc(form.find || '') + '"></div>' +
      '<div id="neRList">' + roomListHtml() + '</div><p class="ne-sub">' + esc(counts()) + '</p>';
  }

  // ---- Merge two rooms: polygon union (vendor/polygon-clipping, loaded the first time it is needed)
  let clipP = null;
  function loadClip() {
    if (window.polygonClipping) return Promise.resolve(window.polygonClipping);
    if (!clipP) clipP = new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'vendor/polygon-clipping.umd.min.js'; sc.onload = () => ok(window.polygonClipping); sc.onerror = () => { clipP = null; no(); }; document.head.appendChild(sc); });
    return clipP;
  }
  const llOf = q => ({ lat: q[0], lng: q[1] });
  /** Pull points of `pts` that are within tol metres onto a corner or edge of `ring` (rooms drawn side by side never line up exactly). */
  function snapRing(pts, ring, tol) {
    return pts.map(q => {
      const p = llOf(q); let best = null;
      ring.forEach(c => { const d = NC.distance(p, llOf(c)); if (d <= tol && (!best || d < best.d)) best = { d, q: c.slice() }; });
      if (best) return best.q;
      for (let i = 0; i < ring.length; i++) { const pr = NC.project(p, llOf(ring[i]), llOf(ring[(i + 1) % ring.length])); if (pr.dist <= tol && (!best || pr.dist < best.d)) best = { d: pr.dist, q: [pr.lat, pr.lng] }; }
      return best ? best.q : q.slice();
    });
  }
  /** Drop repeated points and corners that sit (almost) on a straight line. */
  function tidyRing(ring) {
    let r = ring.filter((q, i) => NC.distance(llOf(q), llOf(ring[(i + 1) % ring.length])) > 0.05);
    let changedAny = true;
    while (changedAny && r.length > 3) {
      changedAny = false;
      for (let i = 0; i < r.length; i++) {
        const a = r[(i + r.length - 1) % r.length], b = r[i], c = r[(i + 1) % r.length];
        if (NC.project(llOf(b), llOf(a), llOf(c)).dist < 0.05) { r.splice(i, 1); changedAny = true; break; }
      }
    }
    return r;
  }
  /** Union of two outlines [[lat,lng]..]; null if they do not touch. */
  function unionRing(A, B) {
    const pc = window.polygonClipping; if (!pc) return null;
    const b2 = snapRing(B, A, 0.5), a2 = snapRing(A, b2, 0.5);   // up to 0.5 m gap counts as touching
    const closed = r => r.map(q => [q[1], q[0]]).concat([[r[0][1], r[0][0]]]);
    const out = pc.union([closed(a2)], [closed(b2)]);
    if (out.length !== 1) return null;                              // two separate pieces = they don't touch
    return tidyRing(out[0][0].slice(0, -1).map(p => [p[1], p[0]]));   // outer ring only; a hole (rooms around a courtyard) is dropped
  }
  function pickMerge(pxPt) {
    const map = mapObj(), ll = map.unproject([pxPt.x, pxPt.y]), at = { lat: ll.lat, lng: ll.lng }, A = roomById(merging.a);
    const B = roomsHere().filter(x => x.id !== merging.a && kindOf(x) !== 'building' && !isAll(x) && pointIn(at, x.coords)).sort((a, b) => areaM2(a.coords) - areaM2(b.coords))[0];
    if (!A || !B) { toast(T('Pick another room on this floor.')); return; }
    loadClip().then(() => {
      const ring = unionRing(A.coords, B.coords);
      if (!ring) { toast(T("The rooms don't touch. Pick a room right next to this one."), 'error'); return; }
      merging = { a: A.id, b: B.id, ring, name: A.name };
      renderAll(); drawLive();
    }, () => toast(T('Could not load the merge tool. Check the internet connection.'), 'error'));
  }
  // ---- Cut a room along a line: room minus a 2 cm "knife" along the line, then the pieces' knife edges are put back on the line
  function cutAddPoint() {
    if (!cutting) return;
    const tg = snapOn ? snapAny(cutting.id) : null, c = tg || centerLL();
    const last = cutting.pts[cutting.pts.length - 1];
    if (last && NC.distance(llOf(last), c) < 0.3) { toast(T('Move the map first')); return; }
    cutting.pts.push([c.lat, c.lng]); renderSheet(); drawLive();
  }
  /** Pieces [[lat,lng]..] of room outline A cut by polyline L; fewer than 2 = the line does not cross the room. */
  function splitRing(A, L) {
    const pc = window.polygonClipping; if (!pc || L.length < 2) return [];
    const lat0 = A[0][0], lng0 = A[0][1], KY = 111320, KX = Math.cos(lat0 * Math.PI / 180) * 111320;
    const toM = q => [(q[1] - lng0) * KX, (q[0] - lat0) * KY], toLL = p => [lat0 + p[1] / KY, lng0 + p[0] / KX];
    const pts = L.map(toM), EXT = 1.5, W = 0.01;
    const ext = (a, b) => { const dx = a[0] - b[0], dy = a[1] - b[1], d = Math.hypot(dx, dy) || 1; return [a[0] + dx / d * EXT, a[1] + dy / d * EXT]; };
    pts[0] = ext(pts[0], pts[1]); pts[pts.length - 1] = ext(pts[pts.length - 1], pts[pts.length - 2]);   // ends reach past the walls
    const knife = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy); if (d < 1e-6) continue;
      const nx = -dy / d * W, ny = dx / d * W;
      knife.push([[[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], [a[0] + nx, a[1] + ny]]]);
      if (i < pts.length - 1) knife.push([[[b[0] - W, b[1] - W], [b[0] + W, b[1] - W], [b[0] + W, b[1] + W], [b[0] - W, b[1] + W], [b[0] - W, b[1] - W]]]);   // fill the bend
    }
    const room = A.map(toM); room.push(room[0]);
    let out; try { out = pc.difference([room], ...knife); } catch (e) { return []; }
    const area = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    const onLine = p => { let best = null; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0, q = [a[0] + dx * t, a[1] + dy * t], dd = Math.hypot(p[0] - q[0], p[1] - q[1]); if (!best || dd < best.d) best = { d: dd, q }; } return best; };
    return out.map(P => P[0].slice(0, -1)).filter(r => area(r) > 0.5)
      .map(r => r.map(p => { const o = onLine(p); return o && o.d < W * 3 ? o.q : p; }))   // knife edge -> exactly on the cut line, so the parts share a wall
      .map(r => tidyRing(r.map(toLL)));
  }
  function cutRoom() {
    const A = roomById(cutting.id); if (!A) return;
    const parts = splitRing(A.coords, cutting.pts).sort((a, b) => areaM2(b) - areaM2(a));
    if (parts.length < 2) { toast(T('The line must cross the room from one wall to another.'), 'error'); return; }
    if (kindOf(A) === 'room' && parts.some(p => !isSimple(p))) { toast(T('The merged outline crosses itself. Fix the corners first.'), 'error'); return; }
    snapshot();
    const ds = doorsOf(A.id);
    A.coords = parts[0]; A.shape = null; delete A.openSides;
    const made = parts.slice(1).map((p, i) => {
      const c = JSON.parse(JSON.stringify(A));
      Object.assign(c, { id: kindOf(A) + '_' + uid(), coords: p, name: A.name + ' (' + (i + 2) + ')', images: [], panoramaId: '', about: '' });
      rooms.push(c); roomDirty.add(c.id); return c;
    });
    const all = [A].concat(made);
    ds.forEach(id => {                                            // each door goes to the part whose wall it is on
      const n = data.nodes[id]; let best = null;
      all.forEach(r => { const q = nearWall(r.coords, n), d = NC.distance(n, q); if (!best || d < best.d) best = { d, r, q }; });
      n.placeId = best.r.id; n.lat = best.q.lat; n.lng = best.q.lng;
    });
    touch(A); cutting = null; sel = { kind: 'room', id: made[0].id };
    changed();
    toast(T('Cut into ') + all.length + T(' rooms. The new part is selected: give it a name.'), 'success');
  }
  function mergeRooms() {
    const A = roomById(merging.a), B = roomById(merging.b), ring = merging.ring; if (!A || !B || !ring) return;
    if (kindOf(A) === 'room' && !isSimple(ring)) { toast(T('The merged outline crosses itself. Fix the corners first.'), 'error'); return; }
    snapshot();
    const ds = doorsOf(A.id).concat(doorsOf(B.id));
    let gone = 0;
    ds.forEach(id => {
      const n = data.nodes[id], q = nearWall(ring, n);
      if (NC.distance(n, q) > 0.4) { deleteNode(id); gone++; return; }   // was on the wall between them: now inside the room
      n.lat = q.lat; n.lng = q.lng; n.placeId = A.id;
    });
    A.coords = ring; A.shape = null; delete A.openSides; A.name = (merging.name || '').trim() || A.name;
    if (B.open && !A.open) A.open = B.open;
    rooms = rooms.filter(x => x.id !== B.id); roomDirty.delete(B.id); roomGone.add(B.id);
    touch(A); merging = null; sel = { kind: 'room', id: A.id };
    changed();
    toast(T('Rooms merged') + (gone ? '. ' + T('Doors on the wall between them were removed.') : ''), 'success');
  }

  /** "Copy this floor" box: tick target floors (a building offers only its own floors). */
  function copyHtml(floors, one) {
    const f = floorNow(), max = Math.min(nFloors(), +floors > 0 ? +floors : nFloors());
    let chips = '';
    for (let i = 1; i <= max; i++) if (i !== f) chips += '<label class="ne-chip ne-copyf"><input type="checkbox" value="' + i + '">' + esc(lab(i)) + '</label>';
    if (!chips) return '';
    return '<div class="ne-field ne-copy"><label>' + ic('content_copy') + T(one ? 'Copy to other floors' : 'Copy this floor') + '</label><p class="ne-tip">' + (one ? T('Copies this room and its doors to the floors you tick, at the same spot.') : T('Copies the rooms, places and stairs inside it on floor ') + esc(lab(f)) + T(' to the floors you tick. Doors come along; draw the paths on the new floor.')) + '</p>' +
      '<div class="ne-chks" id="neCopyFloors">' + chips + '</div>' +
      '<label class="ne-over"><input type="checkbox" id="neCopyRenum" checked> ' + T('Renumber rooms by floor (721 to 731)') + '</label>' +
      '<button class="ne-sec" id="neCopyGo">' + ic('content_copy') + T('Copy to ticked floors') + '</button></div>';
  }
  function copyFloorFromSheet() {
    const targets = Array.from(document.querySelectorAll('#neCopyFloors input:checked')).map(i => +i.value);
    if (!targets.length) { toast(T('Tick at least one floor')); return; }
    const region = sel.kind === 'room' ? (roomById(sel.id) || {}).coords : (data.areas.find(a => a.id === sel.id) || {}).poly;
    const r = sel.kind === 'room' ? roomById(sel.id) : null, isB = r && kindOf(r) === 'building';
    // a single room: copy just it; its building number (if any) drives renumbering
    const host = r && !isB ? rooms.find(x => kindOf(x) === 'building' && x.coords && pointIn(centroid(r.coords), x.coords)) : r;
    if (region) cloneFloor(region, floorNow(), targets, $('neCopyRenum').checked, isB ? r.id : null, host && host.number, r && !isB ? r.id : null);
  }
  /** Room numbers follow the floor: building-floor-room (721 in building 7 -> 731) or floor-room (131 -> 231).
   *  Only 3-digit numbers; G has no floor digit, so names there are left alone. */
  const renumber = (name, from, to, bno) => (from < 1 || to < 1 || to > 9) ? name : String(name).replace(/(^|\D)(\d)(\d)(\d)(?!\d)/g, (m, p, a, b, c) =>
    (String(a) === String(bno) && +b === from) ? p + a + to + c : +a === from ? p + to + b + c : m);
  /** Copy rooms/places (with their doors) and stairs/lifts inside `region` on nav floor `srcF` to each nav floor in `targets`.
   *  A copy that would overlap something already on the target floor is skipped, so running it twice does not double up. */
  function cloneFloor(region, srcF, targets, renum, skipId, bno, onlyId) {
    const srcL = srcF - 1, inside = ll => pointIn(ll, region);
    const srcRooms = onlyId ? rooms.filter(r => r.id === onlyId) : rooms.filter(r => r.id !== skipId && kindOf(r) !== 'building' && !isAll(r) && r.coords && r.coords.length >= 3 && onLevel(r, srcL) && inside(centroid(r.coords)));
    const srcStairs = onlyId ? [] : Object.keys(data.nodes).filter(k => { const n = data.nodes[k]; return (n.type === 'stairs' || n.type === 'elevator') && (n.floor || 1) === srcF && inside(n); });
    if (!srcRooms.length && !srcStairs.length) { toast(T('Nothing inside it on this floor'), 'error'); return; }
    snapshot();
    let nr = 0, ns = 0, skipped = 0;
    const strip = o => { const c = JSON.parse(JSON.stringify(o)); delete c.floor; return c; };
    targets.forEach(tf => {
      const tl = tf - 1;
      srcRooms.forEach(r => {
        const coords = r.coords.map(q => q.slice());
        if (clashes(coords, tl, null, kindOf(r)).length) { skipped++; return; }
        const c = JSON.parse(JSON.stringify(r));
        Object.assign(c, { id: kindOf(r) + '_' + uid(), floor: tl, coords, name: renum ? renumber(r.name, srcL, tl, bno) : r.name, images: [], panoramaId: '' });
        if (c.shape) c.shape = Object.assign({}, r.shape);
        rooms.push(c); roomDirty.add(c.id); nr++;
        doorsOf(r.id).forEach(did => { const d = data.nodes[did]; newNode(d, tf, d.type, Object.assign(strip(d), { placeId: c.id })); });
      });
      srcStairs.forEach(id => {
        const g = groupOf(id); if (g.some(o => (data.nodes[o].floor || 1) === tf)) return;   // column already reaches that floor
        const n = data.nodes[id], nid = newNode(n, tf, n.type, strip(n));
        const t = data.transitions.find(x => x.nodes.includes(id)), byFloor = (a, b) => (data.nodes[a].floor || 1) - (data.nodes[b].floor || 1);
        if (t) { t.nodes.push(nid); t.nodes.sort(byFloor); }
        else data.transitions.push({ id: 't_' + uid(), type: n.type === 'elevator' ? 'elevator' : 'staircase', nodes: [id, nid].sort(byFloor) });
        ns++;
      });
    });
    changed();
    // show the result: jump to the first floor copied to (copies sit on top of the old spot, so on this floor nothing seems to change)
    const to = targets.slice().sort((a, b) => a - b)[0];
    if ((nr || ns) && typeof switchFloor === 'function') { sel = null; switchFloor(to - 1); }
    toast(T('Copied ') + nr + T(' rooms, ') + ns + T(' stairs') + (skipped ? ', ' + skipped + T(' skipped (already there)') : '') + (nr || ns ? ' · ' + T('Now showing floor ') + lab(to) : ''), nr || ns ? 'success' : 'info');
  }

  const COLL = new Intl.Collator('th');                         // one collator: localeCompare per pair is slow with Thai
  function roomListHtml() {
    const q = (form.find || '').trim().toLowerCase();
    const list = rooms.filter(r => r.coords && r.coords.length >= 3 && (!q || (String(r.name) + ' ' + (r.number || '') + ' ' + kindOf(r)).toLowerCase().includes(q)))
      .sort((a, b) => KINDS.indexOf(kindOf(a)) - KINDS.indexOf(kindOf(b)) || lvlOf(a) - lvlOf(b) || COLL.compare(String(a.name), String(b.name)));
    if (!list.length) return '<p class="ne-sub">' + (rooms.length ? T('No match') : T('Nothing yet. Use the Add tab.')) + '</p>';
    return list.map(r => {
      const n = doorsOf(r.id).length, bad = needsDoor(r) && !n, k = kindOf(r);
      const info = k === 'building' ? (r.number ? T('no. ') + r.number + ' · ' : '') + (r.floors || '?') + T(' floors') : (isAll(r) ? T('all floors') : T('floor ') + lab(lvlOf(r) + 1)) + (k === 'room' && r.open ? T(' · open') : ' · ' + n + T(' door') + (n === 1 ? '' : S()));
      return '<button class="ne-issue ' + (bad ? 'error' : '') + '" data-room="' + esc(r.id) + '">' + ic(bad ? 'error' : KIND[k].icon) + '<span>' + esc(r.name) + ' · ' + KIND[k].label.toLowerCase() + ' · ' + info + '</span></button>';
    }).join('');
  }
  /** Change what a shape is. Buildings show on every floor; a room sits on one floor. */
  function convertKind(r, k) {
    if (k === kindOf(r)) return;
    snapshot();
    r.kind = k;
    if (k === 'building') {
      r.number = r.number || numFromName(r.name); r.floors = r.floors || 3; r.heightM = r.heightM || r.floors * FLOOR_M; r.floor = ['all']; delete r.open;
    } else if (isAll(r) && k === 'room') r.floor = lvl();
    if (!CATS[k].includes(r.category) && k !== 'place') r.category = CATS[k][0];
    touch(r); changed(); renderSheet();
  }
  function selectRoom(id) { const r = roomById(id); if (!r) return; const c = centroid(r.coords); goTo({ floor: navFloor(r), lat: c.lat, lng: c.lng, sel: { kind: 'room', id } }); }
  const numFromName = n => { const m = /^(?:อาคาร|building)\s*(.+)$/i.exec(n || ''); return m ? m[1].trim() : ''; };
  /** Bring old place objects in as buildings / rooms / places. Skips ones already here (same id or same name). */
  function addImported(list, forceKind) {
    const ids = new Set(rooms.map(r => r.id)), names = new Set(rooms.map(r => String(r.name).trim()));
    let added = 0, skipped = 0;
    snapshot();
    list.forEach(p => {
      if (!p || !Array.isArray(p.coords) || p.coords.length < 3 || ids.has(p.id) || names.has(String(p.name).trim())) { skipped++; return; }
      const r = JSON.parse(JSON.stringify(p)), k = forceKind || classify(p);
      r.kind = k; delete r.isBuilding;
      if (!r.id) r.id = k + '_' + uid();
      if (k === 'building') {
        const m = /(\d+)\s*ชั้น/.exec(r.about || '');
        r.number = r.number != null ? String(r.number) : numFromName(r.name);
        r.floors = Number(r.floors) || (r.heightM ? Math.max(1, Math.round(r.heightM / FLOOR_M)) : m ? +m[1] : 3);
        r.heightM = r.heightM || Math.round(r.floors * FLOOR_M * 10) / 10;
        r.floor = ['all']; r.category = r.category || 'academic';
      } else if (k === 'room' && isAll(r)) r.floor = 0;
      r.images = r.images || []; r.panoramaId = r.panoramaId || '';
      rooms.push(r); roomDirty.add(r.id); added++;
    });
    changed(); setMode('edit'); renderAll();
    toast(T('Imported ') + added + (skipped ? T(', skipped ') + skipped + T(' already here') : '') + T('. Check each one in Edit, then press Save.'), 'success');
    return { added, skipped };
  }
  function importPlacesFile(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try { const j = JSON.parse(rd.result); addImported(Array.isArray(j) ? j : j.places); } catch (e) { toast(T('Import failed: ') + e.message, 'error'); }
    };
    rd.readAsText(file);
  }
  function importLocalBuildings() {
    let list = []; try { list = JSON.parse(lsGet('dev_buildings') || '[]'); } catch (e) { /* none */ }
    if (!list.length) { toast(T('No old buildings saved in this browser')); return; }
    const res = addImported(list.map(b => ({ id: b.id, name: b.name, coords: b.coords, number: b.number, floors: b.floors, heightM: b.heightM, color: b.color, category: 'academic' })), 'building');
    if (res.added) clearOldBuildings = true;                     // forgotten after a successful Save
  }
  function wireBody() {
    const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
    on('neNext', 'onclick', commitDraft);
    on('neJoin', 'onclick', joinAllEnds);
    on('neGo', 'onclick', e => { if (mode === 'room') placeRoom(e.shiftKey); else if (mode === 'door') placeDoor(); else if (mode === 'gate') placeGate(); else placeStairs(); });
    on('neOver', 'onchange', e => { form.over = e.target.checked; live(); });
    // new room form
    const rf = (id, key, redraw) => on(id, 'oninput', e => { form[key] = e.target.value; if (redraw) drawLive(); });
    rf('neVW', 'vW', 1); rf('neVD', 'vD', 1); rf('neVRot', 'vRot', 1);
    rf('neNName', 'rName'); rf('neNNum', 'rNumber'); rf('neNFl', 'rFloors'); rf('neNW', 'rW', 1); rf('neND', 'rD', 1); rf('neNRot', 'rRot', 1);
    on('neNCat', 'onchange', e => { form.rCat = e.target.value; });
    on('neNOpen', 'onchange', e => { form.rOpen = e.target.checked; });
    const kseg = $('neKind');
    if (kseg) kseg.onclick = e => { const b = e.target.closest('button[data-k]'); if (b && b.dataset.k !== form.rKind) { form.rKind = b.dataset.k; form.rCat = CATS[form.rKind][0]; renderAll(); } };
    const vseg = $('neVSeg');
    if (vseg) vseg.onclick = e => { const b = e.target.closest('button[data-vm]'); if (b && b.dataset.vm !== form.vMode) { form.vMode = b.dataset.vm; draft = []; renderAll(); } };
    const seg = $('neSeg');
    if (seg) seg.onclick = e => { const b = e.target.closest('button[data-rm]'); if (b && b.dataset.rm !== form.rMode) { form.rMode = b.dataset.rm; draft = []; renderAll(); } };
    on('neDName', 'oninput', e => { form.dName = e.target.value; });
    on('neVKind', 'onchange', e => { form.vKind = e.target.value; });
    on('neVName', 'oninput', e => { form.vName = e.target.value; });
    on('neGNum', 'oninput', e => { form.gNum = e.target.value; });
    on('neGName', 'oninput', e => { form.gName = e.target.value; });
    const vf = $('neVFloors');
    if (vf) vf.onchange = () => { form.vFloors = Array.from(vf.querySelectorAll('input:checked')).map(i => +i.value); };
    on('neMove', 'onclick', startMove);
    on('neMovePlace', 'onclick', () => endMove(true));
    on('neMoveCancel', 'onclick', () => endMove(false));
    on('neCopyGo', 'onclick', copyFloorFromSheet);
    on('neMerge', 'onclick', () => { merging = { a: sel.id }; renderAll(); loadClip().catch(() => {}); });
    on('neMergeCancel', 'onclick', () => { merging = null; renderAll(); });
    on('neMName', 'oninput', e => { if (merging) merging.name = e.target.value; });
    on('neMergeGo', 'onclick', () => mergeRooms());
    on('neCut', 'onclick', () => { cutting = { id: sel.id, pts: [] }; renderAll(); loadClip().then(drawLive, () => toast(T('Could not load the merge tool. Check the internet connection.'), 'error')); });
    on('neCutAdd', 'onclick', cutAddPoint);
    on('neCutUndo', 'onclick', () => { cutting.pts.pop(); renderSheet(); drawLive(); });
    on('neCutCancel', 'onclick', () => { cutting = null; renderAll(); });
    on('neCutGo', 'onclick', () => cutRoom());
    on('neDel', 'onclick', deleteSelected);
    $('neBody').querySelectorAll('.ne-irow[data-i]').forEach(b => { b.onclick = () => goTo(issues[+b.dataset.i]); });
    $('neBody').querySelectorAll('.ne-more[data-g]').forEach(b => { b.onclick = () => { openGroups.add(b.dataset.g); renderSheet(); }; });
    const bindRooms = () => $('neBody').querySelectorAll('[data-room]').forEach(b => { b.onclick = () => selectRoom(b.dataset.room); });
    bindRooms();
    on('neRFind', 'oninput', e => { form.find = e.target.value; $('neRList').innerHTML = roomListHtml(); bindRooms(); });
    $('neBody').querySelectorAll('[data-door]').forEach(b => { b.onclick = () => { sel = { kind: 'node', id: b.dataset.door }; renderAll(); }; });
    on('neCMove', 'onclick', () => editCorner('move')); on('neCAdd', 'onclick', () => editCorner('add')); on('neCDel', 'onclick', () => editCorner('del'));
    on('neCBack', 'onclick', () => { sel = { kind: 'room', id: sel.id }; renderAll(); });
    const sn = sel && sel.kind === 'node' && data.nodes[sel.id];
    if (sn && (sn.type === 'stairs' || sn.type === 'elevator')) {
      const size = () => {
        const w = +$('neSW').value, d = +$('neSD').value, rot = +$('neSRot').value || 0;
        snapshot();
        groupOf(sel.id).forEach(o => { const m = data.nodes[o]; if (w > 0 && d > 0) m.box = { w, d, rot }; else delete m.box; });
        changed();
      };
      on('neSW', 'onchange', size); on('neSD', 'onchange', size); on('neSRot', 'onchange', size);
      on('neVType', 'onchange', e => setStairType(sel.id, e.target.value));
      const vf = $('neVFl');
      if (vf) vf.onchange = () => setStairFloors(sel.id, Array.from(vf.querySelectorAll('input:checked')).map(i => +i.value));
    }
    on('neWCut', 'onclick', () => { sel = { kind: 'wcut', id: sel.id, marks: [], flip: false }; renderAll(); });
    on('neWMark', 'onclick', markCut); on('neWApply', 'onclick', applyCut);
    on('neWFlip', 'onclick', () => { sel.flip = !sel.flip; drawLive(); });
    on('neWMove', 'onclick', () => editWallPt('move')); on('neWAdd', 'onclick', () => editWallPt('add')); on('neWDel', 'onclick', () => editWallPt('del'));
    on('neWBack', 'onclick', () => { sel = { kind: 'wall', id: sel.id }; renderAll(); });
    on('neEndUp', 'onclick', () => setEnd('up')); on('neEndDn', 'onclick', () => setEnd('down'));
    $('neBody').querySelectorAll('[data-end]').forEach(b => { b.onclick = () => { sel = { kind: 'node', id: b.dataset.end }; renderAll(); }; });
    on('neToRoom', 'onclick', () => { const n = data.nodes[sel.id]; if (n && n.placeId) { sel = { kind: 'room', id: n.placeId }; renderAll(); } });

    const r = sel && sel.kind === 'room' && roomById(sel.id);
    if (r) {
      on('neRName', 'oninput', e => { r.name = e.target.value; touch(r); });
      on('neRName', 'onchange', () => changed());
      on('neROpen', 'onchange', e => { r.open = e.target.checked; touch(r); changed(); });
      on('neRCat', 'onchange', e => { r.category = e.target.value; touch(r); changed(); });
      on('neRNum', 'oninput', e => { r.number = e.target.value.trim(); touch(r); });
      on('neRFl', 'onchange', e => { const n = Math.max(1, parseInt(e.target.value, 10) || 1); r.floors = n; r.heightM = Math.round(n * FLOOR_M * 10) / 10; touch(r); changed(); });
      on('neRKind', 'onchange', e => convertKind(r, e.target.value));
      on('neRAbout', 'oninput', e => { r.about = e.target.value; touch(r); });
      const sides = $('neSides'); if (sides) sides.onclick = e => { const b = e.target.closest('button[data-side]'); if (b) toggleSide(r, +b.dataset.side); };
      on('neRPano', 'onchange', e => { r.panoramaId = e.target.value; touch(r); changed(); });
      const num = (id, key) => on(id, 'onchange', e => { const v = +e.target.value; if (key === 'rot' || v >= 1.5) reshape(r, { [key]: v }); else { toast(T('At least 1.5 m'), 'error'); renderSheet(); } });
      num('neRW', 'w'); num('neRD', 'd'); num('neRRot', 'rot');
      on('neAddDoor', 'onclick', () => { const ctr = r.shape || centroid(r.coords); setMode('door'); mapObj().easeTo({ center: [ctr.lng, ctr.lat], duration: 400 }); });
      on('neRPhoto', 'onchange', async e => {
        const file = e.target.files[0]; if (!file) return;
        const fd = new FormData(); fd.append('file', file);
        try {
          const j = await (await fetch('/upload_image', { method: 'POST', body: fd })).json();
          if (j.status !== 'success') throw new Error('upload');
          r.images = (r.images || []).concat(j.filename); touch(r); changed(); toast(T('Photo added'), 'success');
        } catch (err) { toast(T('Upload failed. The photo needs the Flask server.'), 'error'); }
      });
    }
    const n = sel && sel.kind === 'node' && data.nodes[sel.id];
    if (n) {
      on('neEName', 'oninput', e => { const v = e.target.value || undefined; (n.type === 'stairs' || n.type === 'elevator' ? groupOf(sel.id) : [sel.id]).forEach(o => { data.nodes[o].name = v; }); lsSet('dev_navgraph', JSON.stringify(data)); if (base) lsSet('dev_navgraph_base', JSON.stringify(base)); dirty = true; });
      on('neEName', 'onchange', () => { snapshot(); changed(); });
      on('neGENum', 'onchange', e => {
        const v = parseInt(e.target.value, 10);
        if (!(v >= 1) || Object.keys(data.nodes).some(k => k !== sel.id && data.nodes[k].type === 'gate' && +data.nodes[k].num === v)) { toast(T('Pick a free gate number'), 'error'); renderSheet(); return; }
        snapshot(); n.num = v; changed();
      });
    }
  }

  function setMode(m) {
    if (m === mode) return;
    mode = m; draft = []; sel = null; moving = false; merging = null; cutting = null;
    ui.root.dataset.mode = m;
    renderAll();
  }

  function renderAll() {
    if (!isOpen || !ui) return;
    const key = ver + '|' + floorNow() + '|' + currentLanguage;
    if (key !== checkKey) { issues = check(); checkKey = key; }
    if (ensureLayers()) { drawData(); drawLive(); }
    renderFloors(); renderSheet();
    ui.root.classList.toggle('has-sel', !!sel && !merging && (moving || !!cutting || sel.kind === 'node' || sel.kind === 'corner' || sel.kind === 'wpt' || sel.kind === 'wcut'));
    const dot = $('neDot'); if (dot) dot.hidden = !dirty;
    const bd = $('neBadge'), er = issues.filter(i => i.lvl === 'error').length; if (bd) { bd.hidden = !er; bd.textContent = er; }
    const c = $('neCounts'); if (c) c.textContent = counts() + (savedNote ? ' · ' + savedNote : '');
    const s = $('neSave'); if (s) s.title = savedNote || (dirty ? T('Unsaved changes') : T('Saved'));
  }

  // ---------------------------------------------------------------- map input
  function onClick(e) {
    if (!isOpen) return;
    if (e.target.closest && e.target.closest('.maplibregl-ctrl, .gps-btn, .layer-switcher')) return;
    e.stopPropagation(); e.preventDefault();                  // keep place polygons/pins from opening while drawing
    if (mode !== 'edit' || moving) return;                   // while moving, taps don't change the selection
    const r = mapObj().getContainer().getBoundingClientRect();
    if (merging) { pickMerge({ x: e.clientX - r.left, y: e.clientY - r.top }); return; }
    if (cutting) return;                                         // cut points go where the + is
    tapSelect({ x: e.clientX - r.left, y: e.clientY - r.top });
  }
  function onKey(e) {
    if (!isOpen) return;
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|SELECT|TEXTAREA/.test(tag)) return;
    if (e.key === 'Enter' && isDrawing()) { e.preventDefault(); addPoint(); }
    else if (e.key === 'Enter' && mode === 'room') placeRoom(e.shiftKey);
    else if (e.key === 'Backspace' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); undo(); }
    else if (e.key === 'Delete' && sel) deleteSelected();
    else if (e.key === 'Enter' && cutting) { e.preventDefault(); cutAddPoint(); }
    else if (e.key === 'Escape') { if (cutting) { cutting = null; renderAll(); } else if (merging) { merging = null; renderAll(); } else if (moving) endMove(false); else if (draft.length) { draft = []; renderSheet(); drawLive(); } else if (sel) { sel = null; renderAll(); } }
  }

  async function openEditor() {
    if (isOpen) return;
    const map = mapObj(); if (!map || !NS()) return;
    if (typeof closeAllSidebars === 'function') closeAllSidebars();
    try { if (NS().S.mode !== 'idle') NS().end(); } catch (e) { /* ignore */ }
    try { document.getElementById('devPanel') && document.getElementById('devPanel').classList.add('hidden'); } catch (e) { /* ignore */ }
    await loadData();
    loadRooms();
    await NS().reloadGraph();
    buildUI();
    isOpen = true; draft = []; sel = null; history = []; mode = 'room';
    if (oldDraftNote) { toast(oldDraftNote, 'error'); oldDraftNote = ''; }
    ui.root.hidden = false; ui.root.dataset.mode = mode;
    document.body.classList.add('ne-active');
    map.getContainer().addEventListener('click', onClick, true);
    map.on('move', live); map.on('moveend', live);
    document.addEventListener('keydown', onKey);
    map.doubleClickZoom.disable();
    if (NS().setNetworkVisible) NS().setNetworkVisible(false);       // the editor draws its own lines
    placeLayersVisible(false);                                       // the editor draws its own rooms
    ensureLayers();
    renderAll();
    setTimeout(() => { map.resize(); renderAll(); }, 60);
  }

  function closeEditor() {
    if (!isOpen) return;
    if (draft.length && !confirm(T('Discard the unfinished line?'))) return;
    isOpen = false; draft = []; sel = null;
    ui.root.hidden = true; $('neMenu').hidden = true;
    document.body.classList.remove('ne-active');
    const map = mapObj();
    map.getContainer().removeEventListener('click', onClick, true);
    map.off('move', live); map.off('moveend', live);
    document.removeEventListener('keydown', onKey);
    map.doubleClickZoom.enable();
    SOURCES.forEach(id => { if (map.getSource(id)) map.getSource(id).setData(EMPTY); });
    tags.forEach(m => m.remove()); tags = [];
    placeLayersVisible(true);
    document.documentElement.style.removeProperty('--ne-sheet-h');
    if (NS() && NS().setNetworkVisible) { NS().setNetworkVisible(true); NS().reloadGraph().then(() => NS().refreshNetwork && NS().refreshNetwork()); }
    if (dirty) toast(T('Draft kept. Press Save inside the editor to publish it.'));
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    if (!mapObj() || !NS()) { setTimeout(boot, 200); return; }
    const orig = window.switchFloor;
    if (typeof orig === 'function' && !orig.__neHooked) {
      const hooked = function () { const r = orig.apply(this, arguments); if (isOpen) { draft = []; sel = null; renderAll(); } return r; };
      hooked.__neHooked = true; hooked.__navHooked = orig.__navHooked; window.switchFloor = hooked;
    }
    fetch('config.json').then(r => r.json()).then(cfg => {
      if (!cfg.devMode) return;
      const btn = $('navEditorBtn');
      if (btn) { btn.style.display = ''; btn.addEventListener('click', () => { openEditor(); }); }
      document.addEventListener('keydown', e => { if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyW') { e.preventDefault(); isOpen ? closeEditor() : openEditor(); } });
    }).catch(() => { });
    window.addEventListener('languagechange', () => {           // rebuild the editor in the new language
      if (!ui) return;
      const shown = !ui.root.hidden;
      ui.root.remove(); ui = null; buildUI();
      ui.root.hidden = !shown; ui.root.dataset.mode = mode;
      renderAll();
    });
    window.NavEditor = {
      open: openEditor, close: closeEditor, setMode, addPoint, commit: commitDraft, undo, placeDoor, placeStairs, placeRoom, placeGate, check,
      cloneFloor, renumber, unionRing, splitRing, get cutting() { return cutting; }, loadClip, get merging() { return merging; }, get sel() { return sel; }, get moving() { return moving; },
      get data() { return data; }, get rooms() { return rooms; }, get draft() { return draft; }, get isOpen() { return isOpen; }, get dirty() { return dirty; },
      counts: () => (data ? counts() : '')
    };
    document.dispatchEvent(new Event('navEditorReady'));
  }
  boot();
}());
