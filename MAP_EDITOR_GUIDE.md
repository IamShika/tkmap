# THK MAP: what each part does

Open the editor: dev mode on (`config.json` `devMode: true`), then the Map Editor button (or Alt+Shift+W). A **+** stays in the middle of the screen. Move the map under it, then press a button.

## The three kinds of shape (all saved in `data/places.json`)

| Kind | What it is | Needs door? | Shape rules | On map |
|---|---|---|---|---|
| Building | A whole building. Name, number, floors. | No (optional) | Any shape, may overlap | Every floor. Clickable. 3D height = floors x 3.5 m |
| Room | A room inside a building | Yes, unless "open room" | Any shape whose edges don't cross (L, U ok), no overlap with other rooms | One floor |
| Place | Garden, parking, canteen, field | No (optional) | Any shape, may overlap | One floor (old imported ones: every floor) |

Tapping a building on the map opens its card: name, "Building 6 - 3 floors", photos, 360.

## Editor tabs

The editor follows the map's language switch (Thai / traditional Thai = Thai, English = English).

- **Add**: pick Building / Room / Place, then Box (size + rotate) or Draw (corner by corner).
- **Door**: put + on any wall (within 2 m) and press Place. Many doors per shape. Doors do not join a path by themselves. Doors also snap to drawn walls: a door on a wall opens a 1.6 m gap in it for routing (a door on a fence = a way through).
- **Stairs**: stairs or lift on several floors at once.
- **Path**: walkway lines. Snaps to points and lines so you join them.
- **Gate**: numbered school gate (floor G).
- **Area**: big open ground (field, courtyard). People walk straight across.
- **Wall**: a fence or wall people cannot walk through, drawn per floor like a path (Add point, Finish wall). The + snaps to corners, wall ends, and anywhere along a building, room or place edge or another wall. Rooms (not marked open) are walled automatically, with a gap at each door: you do not draw walls around rooms. Straight-line shortcuts do not cross it; drawn paths still do. In Edit, tap a wall to delete it.
- **Open sides** (Edit, on a building or place with no door): one chip per side. Tap to close a side; at least one stays open. Green on the map = open, grey dashed = closed.
- **Edit**: list of everything (search by name or number). Tap a shape, door, gate, point, line or area to change or delete it. Building: number, floors. Type dropdown converts Building / Room / Place. Corner dots: move, add, delete a corner.
- **Check**: rooms without a door, overlapping rooms, duplicate gate numbers, points not on a path.
- **Save**: sends places, doors and walkways to the server. Draft is kept in the browser until saved.
- **Menu (three dots)**: Export / Import walkways JSON, **Import old places file**, **Import old buildings (this browser)**, Delete all walkways.

## Migrate the old data

1. Put the old `places1.json` on your computer.
2. Map Editor, menu, **Import old places file**, choose `places1.json`.
3. It adds buildings (academic, gym, dome, hall, "อาคาร N"), rooms (classroom, lab, library, restroom, office) and places (everything else). Same id or same name already in `places.json` is skipped.
4. Edit tab: check each one. Wrong type? Use the Type dropdown. Set the real number of floors for each building (default 3, or read from the "about" text).
5. If you drew buildings with the old dev-tools Buildings tab: menu, **Import old buildings (this browser)** (same browser you drew them in).
6. Check tab, then **Save**. Old doors in `navgraph.json` that point at deleted places show in Check: delete them.

- **Snapping everywhere**: paths, walls, open areas, drawn room corners, corner moves, stairs and gates snap first to any point (path points, doors, stairs, gates, corners of buildings / rooms / places / areas, wall points), else to any line (paths, walls, outlines, area edges). A path that snaps to a path point or line joins the network.
- **Snap button** (next to Undo): turns snapping on or off for paths, room corners, walls and doors. Off = things go exactly where the + is (a door must still be within 2 m of a wall). Remembered in this browser. The button reads **Snap: on** (teal outline) or **Snap: off** (grey). Thai: ยึดเกาะ: เปิด / ปิด.
- **Wall ends join**: when you finish a wall, each end within 0.5 m of another wall jumps onto it (a wall point first, else the wall line), so no gap is left. Gaps over 0.5 m stay, as they may be doorways. Old walls with 1-50 cm gaps show in Check as "Wall ends almost meet"; tap **Join wall ends** to fix them all at once (Undo works).

## Map labels (what visitors see)

- Names are HTML chips (font Kanit), not map text, so Thai always shows. Tap a chip to open the card.
- Buildings: "Building N" shows just the number when zoomed out, the full name when closer. Places show from zoom 18.4, rooms from 19.2.
- Crowded labels are hidden: building first, then place, then room. A label never shows half-cut at the screen edge.
- A building outline shows on every floor. Rooms and places only on their own floor.
- Chips are hidden while the Map Editor is open.

## Other files

- `server.py`: Flask dev server. `/save_place`, `/delete_place`, `/save_navgraph`. A damaged JSON file is repaired on read and the bad copy is kept as `*.bad-<time>`. Writes are atomic.
- `navigation.js` + `nav-core.js`: routing on the graph you draw (doors, paths, areas, stairs, gates).
- `script.js`: map page, search, place card. `map-engine.js`: MapLibre wrapper (shared place polygons, buildings layer 2D/3D).
- `dev-tools.js`: older dev panel. Only the 360 pins tab is shown now.
- `AI_AGENT_LOGS.md`: change log.

## Still needs an update

- Opening hours field and removing a photo are not in the editor yet.
- Old doors that point at deleted rooms are not auto-cleaned.
- Rooms do not yet store which building they are in. The card finds it from the room position.
- Rooms can be L- or U-shaped. Only edges that cross each other are refused. Allow overlap skips the overlap check (and its red warning).
- Gate numbers are not drawn in the editor map.
- Walls of neighbouring rooms do not snap together except on corners.
- 360 pins tab (dev-tools) is the old UI and will move into the Map Editor.

## Getting started and the Checker (v2.8)
- **First time**: a small "Map editor in 3 steps" card shows at the top of the sheet. It closes on **Got it** or after your first edit, and is remembered in this browser.
- **Tips fold away**: after you have used a tool 3 times, its long how-to text folds under **How to use** so the button sits higher. Tap it to read again.
- **Tool tabs**: on a tablet or computer all 9 tools fit in one row. On a phone the row scrolls; a fade on the edge shows more tools that way.
- **Checker groups**: problems are grouped by kind (for example "Not on a path"), with a count. Long groups show 3 rows; tap **Show N more** for the rest. Tap a row to jump to it.
- The base-map layers button moves below the editor's top bar on bigger screens so it no longer hides behind the menu button.

## Stairs boxes and wall editing (v2.9)
- **Stairs / lift as a box**: the Stairs tab has Width, Depth and Rotate (default 3 x 5 m). The box shows on every floor it reaches; routing still uses its middle point. Tap inside the box in Edit to select it and change the size (applies to all its floors). Width 0 = dot only. Old stairs stay dots until you give them a size.
- **Move wall points**: in Edit, tap a wall. Its points show as white dots. Tap a dot, pan the + to the new spot, tap **Move point to +**. You can also add a point after it or delete it. A closed loop stays closed.
- **Cut out a piece**: tap a wall, then **Cut out a piece**. Put the + where the cut starts (it sticks to the wall) and tap **Mark here**, then the same where it ends. The part that will go turns red (the rest of the wall turns grey). Tap **Remove red part**. On a closed loop, **Other side** swaps which part goes. Undo works.

## Drawn stairs and stairs start points (v3.0)
- **Draw the stairs**: in the Stairs tab pick **Draw**, walk around the stairs with **Add point**, then **Place here**. Box still works for simple ones. The outline shows on every floor it reaches.
- **Where the flight starts** (optional): in Edit, tap the stairs on a floor. Put the + where people step on (it sticks to the outline) and tap **Up start at +** (goes up to the next floor) or **Down start at +** (goes down). The ground floor only has Up, the top floor only Down. Each start shows a purple tag on the map, e.g. "↑ 1" or "↓ G".
- **What routing does**: going up from floor A to B, the route walks to A's **up** start and arrives at B's **down** start. Passing a middle floor it crosses that landing from its down start to its up start, and still says one step, "take stairs up to floor N". Stairs without start points route through their middle point as before.
- Draw your paths to the start points (not the middle). A stairs point with start points is no longer listed as "not on a path"; the start points are, until a path reaches them.

## On the normal map (v3.1)
- **Stairs and lifts** you draw show on the normal map, on the floor being viewed: an outline (orange stairs, teal lift) and a round icon. Tap the icon for its name and the floors it serves (for example "ชั้น G-4"). Icons hide when zoomed far out.
- **Rooms** now always show a thin blue outline and faint fill inside their building, so you can see each room's corners without hovering. Other places stay hover-only.
- **Doors** show on the normal map as small white dots with a blue ring on the room edge, on the floor being viewed, from zoom 18 in. They hide while the Map Editor is open (it draws its own).
- **Zoomed in on a building with rooms** (zoom 19.2+, when room names appear): the building's name hides and the building stops opening its info on tap, so taps and hover go to the rooms. Zoom out to tap the building again. Buildings with no rooms on that floor keep their name.
- **Small place names** (shops, small gardens, courts) now appear from zoom 17.4 (was 18.4). Crowded labels still hide behind more important ones.
- **When a destination can't be reached** (for example a wall drawn all around a building with no gap), routes now follow the paths to the reachable point nearest the destination and draw a short dashed line for the rest, with a notice. Fix the data so it is reachable: cut a gap in the wall where the entrance is (Edit > tap the wall > Cut out a piece) or put a door on the wall.
- **When you start inside a walled-in building** (same cause: a closed wall and no path inside), the route now starts with a dashed line out to the nearest path, then follows the paths. Before, it drew one straight dashed line to the destination, through other buildings. Same data fix: cut a gap at the entrance and draw paths inside.

## Accessible rooms (wheelchair icon)

Put "คนพิการ" (or "Disabled" / "wheelchair") in a room or place name, for example "ห้องน้ำคนพิการชาย (อินทนิล)". On the normal map the name gets a blue wheelchair icon in front. Zoomed out (from zoom 17) the label shrinks to the icon alone, and if there is no room for the name the icon still shows.

## Move and Copy this floor (v3.3)
- **Move** (Edit tab, on a room, place, building, door, gate or stairs): the map pans so the + sits on the item, then the item follows the + as you pan (an outline shows where it lands; red = it would overlap). Tap **Place here** to drop it, or **Cancel** / Esc. Doors ride along with their room; a stairs column moves on every floor.
- **Copy this floor** (Edit tab, select a building or an open area): tick the target floors and tap **Copy to ticked floors**.
  - Copies every room and place whose middle is inside that building or area on the current floor, with their doors, to each ticked floor at the same spot.
  - Stairs and lifts inside it: their column is extended to the ticked floor (skipped if it already reaches it).
  - A copy that would overlap something already on the target floor is skipped, so running it twice does not double up.
  - **Renumber rooms by floor** (on by default): 3-digit numbers follow the floor: building-floor-room (721 in building 7 becomes 731) or floor-room (131 becomes 231). Names on G and names without such a number stay the same.
  - Photos and 360° links are not copied. Paths are not copied: draw them on the new floor, then run Check.
  - A single room has the same box (**Copy to other floors**): it copies just that room and its doors.
  - After copying, the editor jumps to the first floor you copied to, so you can see the copies. Tap **Save** to keep them.

## Merge two rooms (v3.5)
- Edit tab: select a room or place, tap **Merge** (รวมห้อง), then tap the room next to it on the map (same floor).
- The outline of both together shows on the map. Pick the name, then tap **Merge into one room**.
- The rooms must touch: a gap up to 0.5 m between them still counts. Rooms that are apart are refused.
- Doors on the outside walls move to the merged room. Doors on the wall between the two rooms are removed (they would be inside).
- The merged room is a drawn outline (no box size). Open sides reset. Undo brings both rooms back. Tap **Save** to keep it.
- Uses `vendor/polygon-clipping.umd.min.js` (MIT, see `vendor/polygon-clipping.LICENSE.md`), loaded only when you merge.

## Cut a room (v3.6)
- Edit tab: select a room or place, tap **Cut** (ตัดห้อง).
- Put the + just outside one wall, tap **Add point**. Put it outside the opposite wall, tap **Add point**. The map shows the parts.
- More points make a bent cut (an L shape). **Remove point** takes the last one back.
- Tap **Cut here**. The biggest part keeps the room (name, id, photos). The other part becomes a new room named "<name> (2)" and is selected so you can rename it.
- The parts share the cut line exactly, so they can be merged back later. Each door goes to the part whose wall it is on. A part with no door shows in Check.
- Snap on: points stick to corners and edges. Enter = Add point, Esc = cancel. Undo brings the whole room back.

## Editing stairs and lifts (v3.7)
Select stairs or a lift in the Edit tab:
- **Type**: Stairs or Lift, for the whole column (every floor).
- **Reaches floors**: tick each floor it reaches. A new floor puts the stairs at the same spot there (same box or outline); draw a path to them on that floor. Unticking a floor removes the stairs there with their start points and path lines. At least two floors. If you untick the floor you are looking at, the editor moves to a floor the stairs still reach.
- **Name (all floors)**: the name is set on every floor.
- Box size, Move and the start points work as before.

## Hide the tool sheet (v3.8)
Tap the handle at the top of the editor sheet (ซ่อนเครื่องมือ / Hide tools) to shrink it to just the tool tabs, so more map shows. Tap it again (แสดงเครื่องมือ / Show tools), or tap any tool tab, to open it. The editor remembers your choice.
