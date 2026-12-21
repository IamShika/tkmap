// =================== NAV CORE (pure routing engine) ===================
// No DOM / map code in here, so it can be unit-tested in Node and reused anywhere.
//   Browser: window.NavCore      Node: require('./nav-core.js')
//
// Floors are 1-indexed everywhere in this file (floor 1 = ground).
// NOTE: data/pins.json stores 0-indexed floors; NavGraph.addPins() converts them.
//
// What lives here:
//   - geometry helpers (distance, bearing, projection, polygons)
//   - NavGraph      : walkway graph (manual data + auto-derived from 360° pins), A* routing
//   - buildSteps    : turns a point list into turn-by-turn maneuvers
//   - RouteProgress : projects live GPS fixes onto a route (progress, off-route, arrival)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NavCore = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const R = 6371008.8;
  const D2R = Math.PI / 180;

  const DEFAULTS = {
    walkSpeed: 1.35,            // m/s
    stairsSecondsPerFloor: 22,
    elevatorSeconds: 30,
    elevatorSecondsPerFloor: 5,
    stairsCostPerFloor: 18,     // routing cost (metres-equivalent) of one flight of stairs
    elevatorCost: 12,
    joinDistance: 4,            // auto-link separate walkway pieces closer than this (m)
    maxPinEdge: 90,             // never auto-link two 360° pins further apart than this (m)
    pinAttachDistance: 15,      // a 360° pin this close to a hand-drawn walkway is attached to it (m)
    pinLinkDistance: 120,       // 360° photos further apart than this along the walkway are not linked (m)
    pinLinkMax: 4,              // at most this many neighbours per 360° photo
    areaEdgeTol: 2,             // m: a node this close to an open area's outline counts as inside it
    areaRimStep: 8,             // m: extra points around an open area's outline, so a route can cross it to any side
    areaReach: 12,              // m: a doorless destination this close to an open area is walked to straight from it
    maxGap: 80,                 // an unlinked door/stairs/gate joins the nearest connected node within this (m)
    maxSnap: 70,                // max distance from start/destination to the nearest walkway (m)
    turnMin: 25,                // degrees: below this a bend is "straight on"
    stairNamePattern: /stair|บันได/i,
    elevatorNamePattern: /elevator|\blift\b|ลิฟต์|ลิฟท์/i
  };

  // ------------------------------------------------------------------ geometry
  function distance(a, b) {
    const dLat = (b.lat - a.lat) * D2R;
    const dLng = (b.lng - a.lng) * D2R * Math.cos(((a.lat + b.lat) / 2) * D2R);
    return Math.sqrt(dLat * dLat + dLng * dLng) * R;
  }

  /** Compass bearing a→b in degrees, 0..360 (0 = north, 90 = east). */
  function bearing(a, b) {
    const dy = b.lat - a.lat;
    const dx = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * D2R);
    return (Math.atan2(dx, dy) / D2R + 360) % 360;
  }

  /** Signed turn from heading `from` to heading `to`: + = clockwise (right), range -180..180. */
  function angleDiff(from, to) {
    return ((to - from + 540) % 360) - 180;
  }

  /** Closest point to p on segment a-b. Returns {lat,lng,t,dist(m)}. */
  function project(p, a, b) {
    const k = Math.cos(a.lat * D2R);
    const bx = (b.lng - a.lng) * k, by = b.lat - a.lat;
    const px = (p.lng - a.lng) * k, py = p.lat - a.lat;
    const l2 = bx * bx + by * by;
    let t = l2 === 0 ? 0 : (px * bx + py * by) / l2;
    t = Math.max(0, Math.min(1, t));
    const qx = bx * t, qy = by * t;
    return { lat: a.lat + qy, lng: a.lng + qx / k, t, dist: Math.hypot(px - qx, py - qy) * D2R * R };
  }

  function lerp(a, b, t) {
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
  }

  /** coords: [[lat,lng],...] */
  function pointInPolygon(p, coords) {
    let inside = false;
    for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
      const yi = coords[i][0], xi = coords[i][1], yj = coords[j][0], xj = coords[j][1];
      if (((yi > p.lat) !== (yj > p.lat)) && (p.lng < (xj - xi) * (p.lat - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function polygonCentroid(coords) {
    if (!coords || !coords.length) return null;
    const lat0 = coords[0][0], lng0 = coords[0][1], k = Math.cos(lat0 * D2R);
    let a2 = 0, cx = 0, cy = 0;
    for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
      const x1 = (coords[j][1] - lng0) * k, y1 = coords[j][0] - lat0;
      const x2 = (coords[i][1] - lng0) * k, y2 = coords[i][0] - lat0;
      const f = x1 * y2 - x2 * y1;
      a2 += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
    }
    if (Math.abs(a2) < 1e-14) {
      let la = 0, lo = 0;
      coords.forEach(c => { la += c[0]; lo += c[1]; });
      return { lat: la / coords.length, lng: lo / coords.length };
    }
    const c = { lat: lat0 + cy / (3 * a2), lng: lng0 + cx / (3 * a2) / k };
    // A concave footprint can put the centroid outside — fall back to the vertex mean then.
    if (!pointInPolygon(c, coords)) {
      let la = 0, lo = 0;
      coords.forEach(q => { la += q[0]; lo += q[1]; });
      const m = { lat: la / coords.length, lng: lo / coords.length };
      return pointInPolygon(m, coords) ? m : { lat: coords[0][0], lng: coords[0][1] };
    }
    return c;
  }

  /** 0 when inside, else metres to the nearest edge. */
  const BUILDING_MARGIN = 15;     // m: a stairs / lift this close to a building outline counts as that building's
  /** Is q inside an open area's outline (or within tol metres of it)? Does the straight line A-B stay inside? */
  function areaInside(poly, q, tol) { return distanceToPolygon(q, poly) <= tol; }
  function areaClear(poly, A, B, tol) {
    const len = distance(A, B), steps = Math.max(2, Math.ceil(len / 1.5));
    for (let i = 1; i < steps; i++) if (!areaInside(poly, lerp(A, B, i / steps), tol)) return false;
    return true;
  }
  /** Can someone walk straight from A to B: inside the area, except the last `gap` metres before B (B just outside it)? */
  function areaReachable(poly, A, B, tol, gap) {
    const len = distance(A, B), steps = Math.max(2, Math.ceil(len / 1.5));
    for (let i = 1; i < steps; i++) {
      const q = lerp(A, B, i / steps);
      if (!areaInside(poly, q, tol) && len * (1 - i / steps) > gap) return false;
    }
    return distanceToPolygon(B, poly) <= gap;
  }
  function distanceToPolygon(p, coords) {
    if (pointInPolygon(p, coords)) return 0;
    let best = Infinity;
    for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
      const d = project(p, { lat: coords[j][0], lng: coords[j][1] }, { lat: coords[i][0], lng: coords[i][1] }).dist;
      if (d < best) best = d;
    }
    return best;
  }

  /** Nearest point on a polygon's boundary to p (used to aim at a building's edge). */
  function nearestPointOnPolygon(p, coords) {
    let best = null;
    for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
      const q = project(p, { lat: coords[j][0], lng: coords[j][1] }, { lat: coords[i][0], lng: coords[i][1] });
      if (!best || q.dist < best.dist) best = q;
    }
    return best;
  }

  // ------------------------------------------------------------------ binary heap
  class MinHeap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(pri, val) {
      const a = this.a; a.push([pri, val]);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p][0] <= a[i][0]) break;
        [a[p], a[i]] = [a[i], a[p]]; i = p;
      }
    }
    pop() {
      const a = this.a;
      if (!a.length) return null;
      const top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top;
    }
  }

  const edgeKey = (a, b) => (a < b ? a + '\u0000' + b : b + '\u0000' + a);

  // ------------------------------------------------------------------ NavGraph
  class NavGraph {
    constructor(options) {
      this.opts = Object.assign({}, DEFAULTS, options || {});
      this.nodes = new Map();      // id -> {id,lat,lng,floor,name,type,placeId?,pinId?,assumed?,source}
      this.adj = new Map();        // id -> [{to,cost,len,kind,seconds}]
      this.edges = [];             // walkable (same-floor) segments, used for snapping
      this.transitions = [];       // {id,type,nodes:[ids by floor]}
      this._edgeKeys = new Set();
      this.stats = { manualNodes: 0, pinNodes: 0, syntheticStairs: 0, joins: 0 };
    }

    // ---- construction
    addNode(n) {
      const node = Object.assign({ type: 'corridor', floor: 1, name: '', source: 'manual' }, n);
      node.floor = Math.round(Number(node.floor)) || 1;
      this.nodes.set(node.id, node);
      if (!this.adj.has(node.id)) this.adj.set(node.id, []);
      return node;
    }

    addEdge(a, b, o) {
      o = o || {};
      const A = this.nodes.get(a), B = this.nodes.get(b);
      if (!A || !B || a === b || A.floor !== B.floor) return false;
      const key = edgeKey(a, b);
      if (this._edgeKeys.has(key)) return false;
      this._edgeKeys.add(key);
      const len = distance(A, B);
      this.edges.push({ a, b, len, source: o.source || 'manual' }); this._snapCache = null;
      const base = { cost: len, len, kind: 'walk', seconds: len / this.opts.walkSpeed };
      this.adj.get(a).push(Object.assign({ to: b }, base));
      if (o.bidirectional !== false) this.adj.get(b).push(Object.assign({ to: a }, base));
      return true;
    }

    /** nodes: node ids; ordering is irrelevant, they are sorted by floor. */
    addTransition(tr) {
      const type = /elev|lift/i.test(tr.type || '') ? 'elevator' : 'stairs';
      const ids = (tr.nodes || []).filter(id => this.nodes.has(id))
        .sort((x, y) => this.nodes.get(x).floor - this.nodes.get(y).floor);
      if (ids.length < 2) return false;
      this.transitions.push({ id: tr.id || ('tr_' + this.transitions.length), type, nodes: ids });
      // Stairs may mark where a flight starts on each floor: 'up' end (step on to go up) and 'down' end (step on to go down).
      // The climb from floor f leaves at f's up end and arrives at f+1's down end; missing ends fall back to the stairs point.
      const end = (id, dir) => { const e = this._ends && this._ends[id], x = e && e[dir]; return x && this.nodes.has(x) ? x : id; };
      ids.forEach(id => {                                    // walk across the landing between this floor's two ends
        const a = end(id, 'down'), b = end(id, 'up'); if (a === b) return;
        const len = distance(this.nodes.get(a), this.nodes.get(b)), base = { cost: len, len, kind: 'landing', seconds: len / this.opts.walkSpeed };
        this.adj.get(a).push(Object.assign({ to: b }, base)); this.adj.get(b).push(Object.assign({ to: a }, base));
      });
      for (let i = 0; i < ids.length - 1; i++) {
        const lo = end(ids[i], 'up'), hi = end(ids[i + 1], 'down');
        const A = this.nodes.get(ids[i]), B = this.nodes.get(ids[i + 1]);
        const floors = Math.abs(B.floor - A.floor) || 1;
        const secs = type === 'elevator'
          ? this.opts.elevatorSeconds + this.opts.elevatorSecondsPerFloor * floors
          : this.opts.stairsSecondsPerFloor * floors;
        const cost = type === 'elevator'
          ? this.opts.elevatorCost + 2 * floors
          : this.opts.stairsCostPerFloor * floors;
        this.adj.get(lo).push({ to: hi, cost, len: 0, kind: type, seconds: secs });
        this.adj.get(hi).push({ to: lo, cost, len: 0, kind: type, seconds: secs });
      }
      return true;
    }

    static build(input) {
      input = input || {};
      let manual = input.manual;
      if (!manual || Array.isArray(manual) || typeof manual !== 'object') manual = {};
      const g = new NavGraph(manual.settings);

      Object.entries(manual.nodes || {}).forEach(([id, n]) => {
        if (n && isFinite(n.lat) && isFinite(n.lng)) { g.addNode(Object.assign({}, n, { id, source: 'manual' })); g.stats.manualNodes++; }
      });
      // pins go in before manual edges so a hand-drawn edge may end on a pin node ("pin:<id>")
      // Floors that have a hand-drawn walkway: there the pins hang ON the walkway instead of forming their own skeleton.
      const walkFloors = new Set();
      (manual.edges || []).forEach(e => { const a = g.nodes.get(e.from), b = g.nodes.get(e.to); if (a && b && a.floor === b.floor) walkFloors.add(a.floor); });
      if (manual.autoFromPins !== false) g.addPins(input.pins || [], walkFloors);
      (manual.edges || []).forEach(e => g.addEdge(e.from, e.to, { bidirectional: e.bidirectional, source: 'manual' }));
      g._ends = {};                                          // stairs point id -> {up, down} end node ids
      Object.entries(manual.nodes || {}).forEach(([id, n]) => { if (n && n.type === 'stairend' && n.stair && (n.dir === 'up' || n.dir === 'down')) (g._ends[n.stair] = g._ends[n.stair] || {})[n.dir] = id; });
      (manual.transitions || []).forEach(tr => g.addTransition(tr));
      g.joinNearby();
      if (manual.autoFromPins !== false) g.attachPins(walkFloors);
      g.addWalls(manual.walls);
      g.addAreas(manual.areas);
      g.linkIsolated();
      return g;
    }

    /** 360° pins are placed along corridors, so they double as a walkway skeleton. */
    addPins(pins, walkFloors) {
      walkFloors = walkFloors || new Set();
      const byFloor = new Map();
      (pins || []).forEach(p => {
        if (!p || !isFinite(p.lat) || !isFinite(p.lng)) return;
        const floor = (Number(p.floor) || 0) + 1;                // pins are 0-indexed
        const name = String(p.name || '');
        const type = this.opts.elevatorNamePattern.test(name) ? 'elevator'
          : this.opts.stairNamePattern.test(name) ? 'stairs' : 'corridor';
        const id = 'pin:' + (p.id || (name + '_' + p.lat + '_' + p.lng));
        this.addNode({ id, lat: p.lat, lng: p.lng, floor, name, type, pinId: p.id, source: 'pin' });
        this.stats.pinNodes++;
        if (!byFloor.has(floor)) byFloor.set(floor, []);
        byFloor.get(floor).push(id);
      });

      // Minimum spanning tree per floor (Prim). For pins along a corridor this is just the chain.
      byFloor.forEach((ids, floor) => {
        if (ids.length < 2 || walkFloors.has(floor)) return;     // walkway floors: pins attach to the walkway (attachPins)
        const inTree = new Set([ids[0]]);
        const best = new Map();
        const upd = from => ids.forEach(o => {
          if (inTree.has(o)) return;
          const d = distance(this.nodes.get(from), this.nodes.get(o));
          if (!best.has(o) || d < best.get(o).d) best.set(o, { d, from });
        });
        upd(ids[0]);
        while (inTree.size < ids.length) {
          let pick = null;
          best.forEach((v, k) => { if (!inTree.has(k) && (!pick || v.d < pick.d)) pick = { k, d: v.d, from: v.from }; });
          if (!pick) break;
          if (pick.d <= this.opts.maxPinEdge) this.addEdge(pick.from, pick.k, { source: 'pin' });
          inTree.add(pick.k); best.delete(pick.k); upd(pick.k);
        }
      });

      this._deriveStairColumns(byFloor);
    }

    /**
     * Pins named "Stair…"/"Lift…" mark a vertical connection, but only on the floor where someone
     * placed the pin. Stairs stack, so we assume the same column exists on every floor from 1 up to the
     * highest floor that has pins and add (flagged `assumed`) nodes for the missing floors.
     */
    _deriveStairColumns(byFloor) {
      const maxFloor = Math.max(1, ...Array.from(byFloor.keys()));
      const vertical = [];
      byFloor.forEach(ids => ids.forEach(id => { const n = this.nodes.get(id); if (n.type !== 'corridor') vertical.push(n); }));
      const used = new Set();
      const manualVertical = Array.from(this.nodes.values()).filter(n => n.source === 'manual' && n.type !== 'corridor');

      vertical.forEach(seed => {
        if (used.has(seed.id)) return;
        const cluster = [seed]; used.add(seed.id);
        for (let i = 0; i < cluster.length; i++) {
          vertical.forEach(o => {
            if (!used.has(o.id) && o.type === seed.type && distance(cluster[i], o) <= 8) { used.add(o.id); cluster.push(o); }
          });
        }
        const c = { lat: cluster.reduce((s, n) => s + n.lat, 0) / cluster.length, lng: cluster.reduce((s, n) => s + n.lng, 0) / cluster.length };
        // The admin already modelled this staircase by hand — don't second-guess it.
        if (manualVertical.some(m => distance(m, c) <= 10)) return;

        const have = new Map(cluster.map(n => [n.floor, n.id]));
        const ids = [];
        for (let f = 1; f <= maxFloor; f++) {
          if (have.has(f)) { ids.push(have.get(f)); continue; }
          const id = 'stair:' + seed.id + ':F' + f;
          this.addNode({ id, lat: c.lat, lng: c.lng, floor: f, name: seed.name, type: seed.type, assumed: true, source: 'pin' });
          this.stats.syntheticStairs++;
          ids.push(id);
          // hook the assumed stair onto that floor's corridor if there is one close by
          let near = null, nd = 20;
          (byFloor.get(f) || []).forEach(o => { const d = distance(c, this.nodes.get(o)); if (d < nd) { nd = d; near = o; } });
          if (near) this.addEdge(id, near, { source: 'pin' });
        }
        if (ids.length >= 2) this.addTransition({ id: 'auto_' + seed.id, type: seed.type, nodes: ids });
      });
    }

    /** Pins that did not land within joinDistance of a walkway but are close (<= pinAttachDistance): hook them on. */
    attachPins(walkFloors) {
      if (!walkFloors || !walkFloors.size) return;
      // A pin "belongs to the walkway" when its walk-component contains hand-drawn nodes. Others get hooked on.
      for (let guard = 0, max = this.nodes.size + 5; guard < max; guard++) {
        const comp = this._components();
        const drawn = new Set();
        this.nodes.forEach(n => { if (n.source === 'manual') drawn.add(comp.get(n.id)); });
        let best = null;
        this.nodes.forEach(n => {
          if (!n.pinId || n.assumed || !walkFloors.has(n.floor) || drawn.has(comp.get(n.id))) return;
          for (const e of this.edges) {
            const A = this.nodes.get(e.a), B = this.nodes.get(e.b);
            if (A.floor !== n.floor || !drawn.has(comp.get(e.a))) continue;     // only attach to the real walkway
            const q = project(n, A, B);
            if (q.dist <= this.opts.pinAttachDistance && (!best || q.dist < best.d)) best = { n, e, q, d: q.dist };
          }
        });
        if (!best) break;
        const { n, e, q } = best;
        if (q.t <= 0.02) this.addEdge(n.id, e.a, { source: 'join' });
        else if (q.t >= 0.98) this.addEdge(n.id, e.b, { source: 'join' });
        else {
          const jid = 'join:' + n.id + ':' + this.nodes.size;
          this.addNode({ id: jid, lat: q.lat, lng: q.lng, floor: n.floor, type: 'corridor', source: 'join' });
          this._removeEdge(e);
          this.addEdge(e.a, jid, { source: e.source });
          this.addEdge(jid, e.b, { source: e.source });
          this.addEdge(n.id, jid, { source: 'join' });
        }
        this.stats.joins++;
      }
    }

    /**
     * 360° photo neighbours taken from the walkway: from each photo, walk outwards along the network and
     * stop at the first photos met (a photo "blocks" the way, so you link to the next one, not the one after).
     * Returns { pinId: [pinId, ...] }, symmetric, nearest first.
     */
    pinLinks(options) {
      const o = Object.assign({ maxDist: this.opts.pinLinkDistance, maxLinks: this.opts.pinLinkMax }, options || {});
      const pinNodes = Array.from(this.nodes.values()).filter(n => n.pinId && !n.assumed);
      const found = new Map();                 // pinId -> Map(otherPinId -> metres)
      pinNodes.forEach(n => found.set(n.pinId, new Map()));
      pinNodes.forEach(src => {
        const dist = new Map([[src.id, 0]]);
        const heap = new MinHeap();
        heap.push(0, src.id);
        while (heap.size) {
          const [pri, u] = heap.pop();
          const du = dist.get(u);
          if (pri > du + 1e-9) continue;
          const un = this.nodes.get(u);
          if (u !== src.id && un.pinId && !un.assumed) { found.get(src.pinId).set(un.pinId, du); continue; }   // met a photo: stop here
          // Photos hang off the walkway on a short spur. Passing the spot where one is attached counts as meeting it.
          let blocked = false;
          if (u !== src.id) for (const e of this.adj.get(u) || []) {
            const m = this.nodes.get(e.to);
            if (e.kind !== 'walk' || !m || !m.pinId || m.assumed || m.pinId === src.pinId || e.len > this.opts.pinAttachDistance + 0.5) continue;
            const d = du + e.len, f = found.get(src.pinId);
            if (d <= o.maxDist && (!f.has(m.pinId) || f.get(m.pinId) > d)) f.set(m.pinId, d);
            blocked = true;
          }
          if (blocked) continue;
          for (const e of this.adj.get(u) || []) {
            const nd = du + (e.kind === 'walk' ? e.len : e.cost);
            if (nd > o.maxDist || (dist.has(e.to) && dist.get(e.to) <= nd)) continue;
            dist.set(e.to, nd); heap.push(nd, e.to);
          }
        }
      });
      // A photo the walkway cannot reach (a separate, unconnected piece) still gets its nearest neighbour on the same floor.
      pinNodes.forEach(n => {
        if (found.get(n.pinId).size) return;
        let best = null;
        pinNodes.forEach(m => { if (m === n || m.floor !== n.floor) return; const d = distance(n, m); if (d <= this.opts.maxPinEdge && (!best || d < best.d)) best = { d, id: m.pinId }; });
        if (best) found.get(n.pinId).set(best.id, best.d);
      });
      const out = {};
      pinNodes.forEach(n => { out[n.pinId] = []; });
      pinNodes.forEach(n => {
        Array.from(found.get(n.pinId).entries()).sort((a, b) => a[1] - b[1]).slice(0, o.maxLinks).forEach(([other]) => {
          if (!out[n.pinId].includes(other)) out[n.pinId].push(other);
          if (out[other] && !out[other].includes(n.pinId)) out[other].push(n.pinId);
        });
      });
      return out;
    }

    /**
     * Open areas (field, courtyard): people may walk straight across them. Every node that sits in (or within
     * areaEdgeTol of) the outline is joined to every other such node whose straight line stays inside it.
     * Area: { id, floor (1-based), poly: [[lat,lng],...] }.
     */
    /**
     * Walls: lines (building wall, fence, hedge) on one floor that straight-line shortcuts may not cross: across an open
     * area, into / out of a walk-in building, the last metres to a destination. Hand-drawn walkways are not checked.
     * Wall: { id, floor (1-based), line: [[lat,lng],...] }.
     */
    addWalls(walls) {
      this.walls = [];
      (walls || []).forEach(w => {
        const line = w && w.line;
        if (!line || line.length < 2) return;
        this.walls.push({ id: w.id, floor: Math.round(Number(w.floor)) || 1, pts: line.map(q => ({ lat: q[0], lng: q[1] })) });
      });
    }
    hasWalls(floor) { return !!(this.walls && this.walls.some(w => w.floor === floor)); }

    /** Does the straight line A-B cross a wall on `floor`? Touching a wall within 0.3 m of either end does not count. */
    blocked(A, B, floor) {
      if (!this.walls || !this.walls.length) return false;
      const k = Math.cos(A.lat * Math.PI / 180) * 111320, m = 111320;
      const bx = (B.lng - A.lng) * k, by = (B.lat - A.lat) * m, len = Math.hypot(bx, by);
      if (len < 0.01) return false;
      const e = 0.3 / len;
      for (const w of this.walls) {
        if (w.floor !== floor) continue;
        for (let i = 1; i < w.pts.length; i++) {
          const P = w.pts[i - 1], Q = w.pts[i];
          const px = (P.lng - A.lng) * k, py = (P.lat - A.lat) * m, rx = (Q.lng - P.lng) * k, ry = (Q.lat - P.lat) * m;
          const den = bx * ry - by * rx;
          if (Math.abs(den) < 1e-9) continue;                     // parallel
          const t = (px * ry - py * rx) / den, u = (px * by - py * bx) / den;
          if (t > e && t < 1 - e && u >= 0 && u <= 1) return true;
        }
      }
      return false;
    }
    /** Is p within d metres of a wall line on `floor`? */
    nearWallLine(p, floor, d) {
      return !!(this.walls && this.walls.some(w => w.floor === floor && w.pts.some((P, i) => i > 0 && project(p, w.pts[i - 1], P).dist <= d)));
    }
    /** Spots on a walk-in outline where people can get in / out: on an open side, and not on a wall line. */
    entrySpots(coords, floor, open) {
      const s = wallSpots(coords, open);
      return this.hasWalls(floor) ? s.filter(sp => !this.nearWallLine(sp, floor, 1)) : s;
    }

    addAreas(areas) {
      this.areas = [];
      (areas || []).forEach((a, k) => {
        const poly = a && a.poly;
        if (!poly || poly.length < 3) return;
        const floor = Math.round(Number(a.floor)) || 1, tol = this.opts.areaEdgeTol;
        const inside = q => areaInside(poly, q, tol);
        const ids = [], aid = a.id || ('area_' + k);
        this.nodes.forEach(n => { if (n.floor === floor && n.type !== 'gap' && inside(n)) ids.push(n.id); });
        // Points around the outline (only when a walkway reaches the area, so they never form an island):
        // without them a route could only cross between the few walkway points that happen to lie in the area.
        const step = this.opts.areaRimStep;
        if (ids.length && step > 0) {
          let per = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; per += distance({ lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] }); });
          outlinePoints(poly, Math.max(step, per / 20)).forEach((p, i) => {
            const id = 'area:' + aid + ':' + i;
            this.addNode({ id, lat: p.lat, lng: p.lng, floor, type: 'area', source: 'area', rim: true });
            ids.push(id);
          });
        }
        const clear = (A, B) => areaClear(poly, A, B, tol) && !this.blocked(A, B, floor);
        for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
          const A = this.nodes.get(ids[i]), B = this.nodes.get(ids[j]);
          if (clear(A, B) && this.addEdge(ids[i], ids[j], { source: 'area' })) this.stats.areaEdges = (this.stats.areaEdges || 0) + 1;
        }
        this.areas.push({ id: aid, floor, poly, nodeIds: ids });
      });
    }

    /** Area (with a little tolerance) that contains p. */
    areaOf(p, floor) {
      const tol = this.opts.areaEdgeTol;
      return (this.areas || []).find(a => a.floor === floor && areaInside(a.poly, p, tol)) || null;
    }

    /** Nodes of the area around p that p can walk straight to (nearest first, at most `max`). */
    areaVia(p, floor, max) {
      const a = this.areaOf(p, floor); if (!a) return [];
      const tol = this.opts.areaEdgeTol;
      return a.nodeIds.map(id => this.nodes.get(id)).filter(n => n && !n.rim && areaClear(a.poly, p, n, tol) && !this.blocked(p, n, floor))
        .sort((x, y) => distance(p, x) - distance(p, y)).slice(0, max || 4).map(n => n.id);
    }

    /** Where to aim for a destination with no door: the nearest spot on its outline (or just its centre). */
    endSpot(from, end) {
      const c = end.coords;
      if (!c || c.length < 3) return { lat: end.lat, lng: end.lng };
      const open = end.openSides && end.openSides.length ? end.openSides : null;
      let cands = open ? [] : [{ lat: end.lat, lng: end.lng }];
      c.forEach((p, i) => {
        if (open && !open.includes(i)) return;                   // a closed side: nobody gets in there
        const q = c[(i + 1) % c.length];
        cands.push({ lat: p[0], lng: p[1] }, { lat: (p[0] + q[0]) / 2, lng: (p[1] + q[1]) / 2 });
        const n = project(from, { lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] }); cands.push({ lat: n.lat, lng: n.lng });
      });
      if (this.hasWalls(end.floor)) { const free = cands.filter(p => !this.nearWallLine(p, end.floor, 1)); if (free.length) cands = free; }
      if (!cands.length) return { lat: end.lat, lng: end.lng };
      let best = null;
      cands.forEach(p => { const d = distance(from, p); if (!best || d < best.d) best = { d, p }; });
      return best.p;
    }

    /** Person and destination in the same open area, straight line inside it: just walk there. */
    areaDirect(start, end) {
      if (!this.areas || !this.areas.length || start.floor !== end.floor) return null;
      const A = this.areaOf(start, start.floor); if (!A) return null;
      const tol = this.opts.areaEdgeTol;
      const doors = end.placeId ? this.doorsFor(end.placeId, end.floor).filter(d => d.floor === end.floor) : [];
      const spots = doors.length ? doors.map(d => ({ lat: d.lat, lng: d.lng })) : [this.endSpot(start, end)].concat(this.entrySpots(end.coords, end.floor, end.openSides));
      // A doorless building just outside the area (within areaReach) counts: walk across the area, then the last few metres to its wall.
      const gap = !doors.length && end.coords && end.coords.length >= 3 ? this.opts.areaReach : tol;   // a pin / point must be inside the area
      let best = null;
      spots.forEach(sp => { if (areaReachable(A.poly, start, sp, tol, gap) && !this.blocked(start, sp, start.floor)) { const d = distance(start, sp); if (!best || d < best.d) best = { d, sp }; } });
      if (!best) return null;
      const pts = [{ lat: start.lat, lng: start.lng, floor: start.floor, kind: 'start' }, { lat: best.sp.lat, lng: best.sp.lng, floor: end.floor, kind: 'end', destName: end.name || '' }];
      return finalizeRoute(tidyPoints(pts), 'graph', this.opts, { snapStart: 0, snapEnd: 0, door: !!doors.length, inArea: true });
    }

    areaAt(p, floor) {
      return (this.areas || []).find(a => a.floor === floor && pointInPolygon(p, a.poly)) || null;
    }

    /**
     * A door / stairs / lift / gate the editor left unconnected (no walk edge) still has to be reachable: the
     * visitor has to walk there, so join it to the nearest connected node on its floor with a 'gap' edge.
     * Routes draw a gap as a dashed curve. Costs 1.5x so a drawn path always wins. Stairs keep their floor links.
     */
    linkIsolated() {
      const maxGap = this.opts.maxGap;
      if (!(maxGap > 0)) return;
      const hasWalk = id => this.adj.get(id).some(x => x.kind === 'walk');
      const linked = Array.from(this.nodes.values()).filter(n => hasWalk(n.id) && !n.rim);
      this.nodes.forEach(n => {
        if (hasWalk(n.id) || n.type === 'corridor') return;
        let best = null;
        linked.forEach(m => {
          if (m.floor !== n.floor) return;
          const d = distance(n, m);
          if (d <= maxGap && (!best || d < best.d) && !this.blocked(n, m, n.floor)) best = { d, m };
        });
        // A spot in the middle of a path can be nearer than any path point (a door beside a long walkway):
        // split that path there, so the route turns off where the door is instead of walking to the path's end and back.
        let cut = null;
        this.edges.forEach(e => {
          const A = this.nodes.get(e.a), B = this.nodes.get(e.b);
          if (!A || !B || A.floor !== n.floor || A.rim || B.rim) return;
          const p = project(n, A, B);
          if (p.t <= 0.02 || p.t >= 0.98 || p.dist > maxGap) return;
          if ((!cut || p.dist < cut.p.dist) && (!best || p.dist < best.d - 0.5) && !this.blocked(n, p, n.floor)) cut = { e, p };
        });
        if (cut) {
          const A = this.nodes.get(cut.e.a), jid = 'gapj:' + n.id;
          this.addNode({ id: jid, lat: cut.p.lat, lng: cut.p.lng, floor: A.floor, type: 'corridor', source: 'join' });
          this._removeEdge(cut.e);
          this.addEdge(cut.e.a, jid, { source: cut.e.source }); this.addEdge(jid, cut.e.b, { source: cut.e.source });
          best = { d: cut.p.dist, m: this.nodes.get(jid) };
          linked.push(best.m);
        }
        if (!best) return;
        const base = { cost: best.d * 1.5, len: best.d, kind: 'gap', seconds: best.d / this.opts.walkSpeed };
        this.adj.get(n.id).push(Object.assign({ to: best.m.id }, base));
        this.adj.get(best.m.id).push(Object.assign({ to: n.id }, base));
        n.gapTo = best.m.id; this.stats.gaps = (this.stats.gaps || 0) + 1;
      });
    }

    /** Link separate walkway pieces that touch (within joinDistance), splitting edges for T-junctions. */
    joinNearby() {
      const J = this.opts.joinDistance;
      if (!(J > 0)) return;
      for (let guard = 0, max = this.nodes.size + 5; guard < max; guard++) {
        const comp = this._components();           // walk links only: stairs must not hide a gap on a floor
        let best = null;
        const nodes = Array.from(this.nodes.values());
        // 1) node ↔ node
        for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          if (a.floor !== b.floor || comp.get(a.id) === comp.get(b.id)) continue;
          const d = distance(a, b);
          if (d <= J && (!best || d < best.d)) best = { d, kind: 'nn', a: a.id, b: b.id };
        }
        // 2) node ↔ middle of someone else's edge (T-junction)
        for (const n of nodes) for (const e of this.edges) {
          const A = this.nodes.get(e.a), B = this.nodes.get(e.b);
          if (A.floor !== n.floor || comp.get(n.id) === comp.get(e.a)) continue;
          const p = project(n, A, B);
          if (p.t <= 0 || p.t >= 1) continue;
          if (p.dist <= J && (!best || p.dist < best.d - 1e-6)) best = { d: p.dist, kind: 'nt', n: n.id, e, p };
        }
        if (!best) break;
        if (best.kind === 'nn') this.addEdge(best.a, best.b, { source: 'join' });
        else {
          const A = this.nodes.get(best.e.a), B = this.nodes.get(best.e.b);
          const jid = 'join:' + best.n + ':' + this.nodes.size;
          this.addNode({ id: jid, lat: best.p.lat, lng: best.p.lng, floor: A.floor, type: 'corridor', source: 'join' });
          this._removeEdge(best.e);
          this.addEdge(best.e.a, jid, { source: best.e.source });
          this.addEdge(jid, best.e.b, { source: best.e.source });
          this.addEdge(best.n, jid, { source: 'join' });
        }
        this.stats.joins++;
      }
    }

    _removeEdge(e) {
      this.edges = this.edges.filter(x => x !== e); this._snapCache = null;
      this._edgeKeys.delete(edgeKey(e.a, e.b));
      const strip = (from, to) => { const l = this.adj.get(from); const i = l.findIndex(x => x.to === to && x.kind === 'walk'); if (i >= 0) l.splice(i, 1); };
      strip(e.a, e.b); strip(e.b, e.a);
    }

    /** Connected components over same-floor walk links. */
    _components() {
      const comp = new Map(); let c = 0;
      this.nodes.forEach((_, id) => {
        if (comp.has(id)) return;
        const stack = [id]; comp.set(id, c);
        while (stack.length) {
          const u = stack.pop();
          this.adj.get(u).forEach(e => { if (e.kind === 'walk' && !comp.has(e.to)) { comp.set(e.to, c); stack.push(e.to); } });
        }
        c++;
      });
      return comp;
    }

    get isEmpty() { return this.nodes.size === 0; }
    hasFloor(floor) { for (const n of this.nodes.values()) if (n.floor === floor) return true; return false; }

    // ---- snapping
    /** Closest point of the walkway network (same floor) to p. withRim: open-area outlines count too (routing only). */
    snap(p, floor, withRim) {
      let best = null;
      const key = (withRim ? 'r' : 'w') + floor, cache = this._snapCache || (this._snapCache = {});
      if (!cache[key]) {           // edges of this floor, built once (the area mesh makes the list long)
        cache[key] = { list: this.edges.filter(e => { const A = this.nodes.get(e.a), B = this.nodes.get(e.b); return A.floor === floor && (withRim || !(A.rim || B.rim)); }) };
      }
      for (const e of cache[key].list) {
        const A = this.nodes.get(e.a), B = this.nodes.get(e.b);
        const q = project(p, A, B);
        if (!best || q.dist < best.dist) best = { edge: e, t: q.t, point: { lat: q.lat, lng: q.lng }, dist: q.dist };
      }
      // isolated nodes (no walk edge) can still be reached, e.g. a lone stairs node
      this.nodes.forEach(n => {
        if (n.floor !== floor || this.adj.get(n.id).some(x => x.kind === 'walk')) return;
        const d = distance(p, n);
        if (!best || d < best.dist) best = { node: n.id, point: { lat: n.lat, lng: n.lng }, dist: d };
      });
      if (!best || !this.hasWalls(floor) || !this.blocked(p, best.point, floor)) return best;
      // the nearest walkway is behind a wall: take the nearest one in reach that is not (else keep the nearest)
      const lim = Math.max(best.dist + 1, this.opts.maxSnap || 60), cands = [];
      for (const e of cache[key].list) {
        const q = project(p, this.nodes.get(e.a), this.nodes.get(e.b));
        if (q.dist <= lim) cands.push({ edge: e, t: q.t, point: { lat: q.lat, lng: q.lng }, dist: q.dist });
      }
      cands.sort((x, y) => x.dist - y.dist);
      return cands.find(c => !this.blocked(p, c.point, floor)) || best;
    }

    /** Nodes explicitly bound to a place (door/entrance nodes created in the editor). */
    doorFor(placeId, floor) {
      let found = null;
      this.nodes.forEach(n => { if (n.placeId === placeId && (!floor || n.floor === floor || !found)) found = n; });
      return found;
    }

    /** Every door bound to a place (a room may have several entrances), preferring the given floor. */
    doorsFor(placeId, floor) {
      const all = [];
      this.nodes.forEach(n => { if (n.placeId === placeId && (n.type === 'door' || n.type === 'entrance')) all.push(n); });
      const here = all.filter(n => !floor || n.floor === floor);
      return here.length ? here : all;
    }

    // ---- routing
    /**
     * Ways into / out of a doorless outline: every spot on its wall ({at}), plus, for each open area beside it, from its
     * area points straight to the nearest wall spot they can reach ({via: area point, at}). maxSpots thins the wall spots.
     */
    wallVariants(coords, floor, maxSpots, open) {
      let spots = this.entrySpots(coords, floor, open);
      if (maxSpots && spots.length > maxSpots) { const k = spots.length / maxSpots; spots = Array.from({ length: maxSpots }, (_, i) => spots[Math.floor(i * k)]); }
      const out = spots.map(sp => ({ at: sp }));
      const tol = this.opts.areaEdgeTol, gap = this.opts.areaReach;
      (this.areas || []).forEach(a => {
        if (a.floor !== floor) return;
        const near = spots.filter(sp => distanceToPolygon(sp, a.poly) <= gap);
        if (!near.length) return;
        const picks = [];
        a.nodeIds.forEach(id => {
          const n = this.nodes.get(id); let pick = null;
          near.forEach(sp => { const d = distance(n, sp); if ((!pick || d < pick.d) && areaReachable(a.poly, n, sp, tol, gap) && !this.blocked(n, sp, floor)) pick = { d, sp, id }; });
          if (pick) picks.push(pick);
        });
        // walkway points in the area are always tried; of the outline points (crossed in straight lines anyway) only the 6 nearest the wall
        const isRim = pk => this.nodes.get(pk.id).rim;
        picks.filter(pk => !isRim(pk)).concat(picks.filter(isRim).sort((x, y) => x.d - y.d).slice(0, 6))
          .forEach(pk => out.push({ via: pk.id, at: pk.sp }));
      });
      return out;
    }

    /**
     * The destination can't be reached (e.g. a wall with no gap seals it off): walk the paths to the reachable point
     * nearest to it, then a dashed straight leg the rest of the way. Same floor only; null if nothing is reachable.
     */
    findRouteNear(start, end, options) {
      if (start.floor !== end.floor) return null;
      const near = (p, k) => [...this.nodes.values()].filter(n => n.floor === p.floor && n.type !== 'door' && (this.adj.get(n.id) || []).some(x => x.kind === 'walk'))
        .map(n => ({ n, d: distance(n, p) })).filter(c => c.d < 150).sort((a, b) => a.d - b.d).slice(0, k).map(c => c.n);
      // shortcut: 25 path points near the end, 8 near the start - enough for one sealed building at each end
      const ends = [null].concat(near(end, 25)), starts = [null].concat(near(start, 8));   // null = the real point
      for (const s of starts) for (const e of ends) {
        if (!s && !e) continue;                          // the full route already failed
        const opt = Object.assign({}, options, s ? { startCoords: null } : {}, e ? { endCoords: null } : {});
        const r = this.findRoute(s ? { lat: s.lat, lng: s.lng, floor: s.floor } : start, e ? { lat: e.lat, lng: e.lng, floor: e.floor } : end, opt);
        if (!r) continue;
        const pts = r.points.map(p => Object.assign({}, p));
        if (e) {
          const last = pts[pts.length - 1]; last.kind = undefined; last.connectorNext = true;
          pts.push({ lat: end.lat, lng: end.lng, floor: end.floor, kind: 'end', destName: end.name || '' });
        }
        if (s) {                                         // start is walled in (no gap, no path inside): dashed line out to the nearest path
          pts[0].kind = undefined;
          pts.unshift({ lat: start.lat, lng: start.lng, floor: start.floor, kind: 'start', connectorNext: true });
        }
        return finalizeRoute(tidyPoints(pts), 'graph', this.opts, Object.assign({}, r.meta, { approx: true, nearOnly: !!e, startNear: !!s }));
      }
      return null;
    }

    /**
     * start/end: {lat,lng,floor, placeId?}.  Returns a route or null when the graph can't connect them
     * (callers then fall back to a direct line).
     */
    findRoute(start, end, options) {
      options = options || {};
      let direct = this.areaDirect(start, end);         // straight across an open area: competes with the walkway routes below
      if (options.startCoords && options.startCoords === options.endCoords && start.floor === end.floor && !this.blocked(start, end, start.floor)) {
        // both points inside the same walk-in building: just walk across it
        const pts = [{ lat: start.lat, lng: start.lng, floor: start.floor, kind: 'start' }, { lat: end.lat, lng: end.lng, floor: end.floor, kind: 'end', destName: end.name || '' }];
        return finalizeRoute(tidyPoints(pts), 'graph', this.opts, { snapStart: 0, snapEnd: 0, door: false, inBuilding: true });
      }
      // Variants to try, keep the quickest: start from the nearest area nodes in sight, and for the destination
      // each door of a room, or (no door) each area node in sight of its nearest spot.
      const S = [{}], E = [{}];
      this.areaVia(start, start.floor).forEach(id => S.push({ startVia: id }));
      if (this.areas && this.areas.some(a => a.floor === start.floor)) S.push({ startRim: true });   // also try joining at the nearest open-area edge
      // Starting inside a walk-in building (no door; the caller passes its outline): leave through any spot of its wall,
      // or straight across an open area beside it, instead of only along walkways drawn inside it.
      if (options.startCoords && options.startCoords.length >= 3) {
        this.wallVariants(options.startCoords, start.floor, 20, options.startOpen).forEach(v => S.push(v.via ? { startVia: v.via, startAt: v.at, startAcross: true } : { startAt: v.at }));
      }
      if (end.placeId && !options.doorId) {
        const ds = this.doorsFor(end.placeId, end.floor);
        if (ds.length > 1) { E.length = 0; ds.forEach(d => E.push({ doorId: d.id })); }
        else if (!ds.length) {
          const at = this.endSpot(start, end); this.areaVia(at, end.floor).forEach(id => E.push({ endVia: id, endAt: at }));
          // no door: any spot on the wall may be the quickest way in, or straight across an open area in front of it
          this.wallVariants(end.coords, end.floor, 0, end.openSides).forEach(v => E.push(v.via ? { endVia: v.via, endAt: v.at, endAcross: true } : { endAt: v.at }));
        }
      } else if (!end.placeId && options.endCoords && options.endCoords.length >= 3) {
        // a point inside a walk-in building (no door; the caller passes its outline): come in through any spot of its wall,
        // then walk inside to the point itself
        this.wallVariants(options.endCoords, end.floor, 20, options.endOpen).forEach(v => E.push(v.via ? { endVia: v.via, endAt: v.at, endAcross: true, endInside: true } : { endAt: v.at, endInside: true }));
      }
      // Every start option is tried with every end option. Leaving a walk-in building for another walk-in building would
      // mean >1000 searches, so then keep only the 6 wall exits that point best toward the destination.
      if (E.length > 12) {
        const tgt = { lat: end.lat, lng: end.lng };
        const score = so => distance(start, so.startAt) + (so.startVia ? distance(so.startAt, this.nodes.get(so.startVia)) + distance(this.nodes.get(so.startVia), tgt) : distance(so.startAt, tgt));
        const exits = S.filter(so => so.startAt).sort((x, y) => score(x) - score(y)).slice(0, 6);
        S.splice(0, S.length, ...S.filter(so => !so.startAt), ...exits);
      }
      let best = direct;
      S.forEach(so => E.forEach(eo => {
        const r = this._routeTo(start, end, Object.assign({}, options, so, eo));
        if (r && (!best || r.seconds < best.seconds)) best = r;
      }));
      return best;
    }

    _routeTo(start, end, options) {
      // Building-aware: when the person is on an upper floor of a known building (startPoly) the route starts at THAT
      // building's stairs / lift, not at whatever walkway happens to be nearest. Same for a destination upstairs (endPoly).
      const cross = start.floor !== end.floor;
      const forceS = !!(cross && options.startPoly && start.floor > 1), forceE = !!(cross && options.endPoly && end.floor > 1);
      if (forceS || forceE) {
        const r0 = this._findRoute(start, end, Object.assign({}, options, { bridgeStart: forceS, bridgeEnd: forceE }));
        if (r0) { r0.meta.approx = true; r0.meta.byBuilding = true; return r0; }
      }
      let r = this._findRoute(start, end, options);
      if (r) return r;
      // Indoor floors usually have no drawn walkway: only stairs / elevators. When the normal attempt fails, let the
      // route walk (approximately) to the nearest stairs / elevator on the floor that has no usable path, instead of
      // giving up (which used to end in a straight "fly over there" line).
      if (this.isEmpty || start.floor === end.floor) return null;
      const combos = [{ bridgeStart: true }, { bridgeEnd: true }, { bridgeStart: true, bridgeEnd: true }];
      for (const c of combos) {
        r = this._findRoute(start, end, Object.assign({}, options, c));
        if (r) { r.meta.approx = true; return r; }
      }
      return null;
    }

    /** Nearest node on `floor` that is part of a stairs / elevator link (optionally elevator-only). */
    bridgeSnap(p, floor, accessible, poly) {
      const cands = [];
      this.nodes.forEach(n => {
        if (n.floor !== floor) return;
        const links = this.adj.get(n.id).filter(x => (x.kind === 'stairs' || x.kind === 'elevator') && !(accessible && x.kind === 'stairs'));
        if (!links.length) return;
        cands.push({ n, d: distance(p, n), inB: poly ? distanceToPolygon(n, poly) <= BUILDING_MARGIN : false });
      });
      // inside (or right next to) the building outline wins; if the building has none on this floor, use the nearest anywhere
      const has = !!(poly && cands.some(c => c.inB));
      const pool = has ? cands.filter(c => c.inB) : cands;
      let best = null;
      pool.forEach(c => { if (!best || c.d < best.dist) best = { node: c.n.id, point: { lat: c.n.lat, lng: c.n.lng }, dist: c.d, bridge: true, inBuilding: has }; });
      return best;
    }

    _findRoute(start, end, options) {
      const accessible = !!options.accessible;
      const maxSnap = options.maxSnap != null ? options.maxSnap : this.opts.maxSnap;
      if (this.isEmpty) return null;

      const via = id => { const n = this.nodes.get(id); return n ? { node: n.id, point: { lat: n.lat, lng: n.lng }, dist: 0 } : null; };
      // leaving a walk-in building: the route is planned from a spot on its wall; the real start is put back in front below
      const inside = options.startAt && !options.bridgeStart ? start : null;
      if (inside) start = Object.assign({}, start, options.startAt);
      const sSnap = options.startVia && !options.bridgeStart && via(options.startVia) ? Object.assign(via(options.startVia), { dist: distance(start, this.nodes.get(options.startVia)) })
        : options.bridgeStart ? this.bridgeSnap(start, start.floor, accessible, options.startPoly) : this.snap(start, start.floor, !!options.startRim);
      let eSnap = null;
      const realEnd = options.endInside && options.endAt && !options.bridgeEnd ? end : null;     // the point inside the building, put back at the end below
      const door = options.doorId ? this.nodes.get(options.doorId) : (end.placeId ? this.doorFor(end.placeId, end.floor) : null);
      if (door) { end = Object.assign({}, end, { floor: door.floor }); eSnap = { node: door.id, point: { lat: door.lat, lng: door.lng }, dist: 0 }; }
      else if (options.endVia && !options.bridgeEnd && via(options.endVia)) {
        end = Object.assign({}, end, options.endAt);
        eSnap = Object.assign(via(options.endVia), { dist: distance(end, this.nodes.get(options.endVia)) });
      }
      else if (options.endAt && !options.bridgeEnd) { end = Object.assign({}, end, options.endAt); eSnap = this.snap(end, end.floor); }
      else if (end.coords && end.coords.length >= 3 && !options.bridgeEnd) {
        // room without a door (open area): walk to whichever corner, edge middle or centre of it is closest to a walkway
        const c = end.coords, cands = [{ lat: end.lat, lng: end.lng }];
        c.forEach((p, i) => { const q = c[(i + 1) % c.length]; cands.push({ lat: p[0], lng: p[1] }, { lat: (p[0] + q[0]) / 2, lng: (p[1] + q[1]) / 2 }); });
        if (end.openSides && end.openSides.length) {            // only spots on its open sides
          const o = end.openSides; cands.length = 0;
          c.forEach((p, i) => { if (!o.includes(i)) return; const q = c[(i + 1) % c.length]; cands.push({ lat: p[0], lng: p[1] }, { lat: (p[0] + q[0]) / 2, lng: (p[1] + q[1]) / 2 }); });
        }
        let blk = null;                                          // the best one through a wall, only if nothing else works
        cands.forEach(p => {
          const s = this.snap(p, end.floor); if (!s) return;
          if (this.blocked(p, s.point, end.floor)) { if (!blk || s.dist < blk.s.dist) blk = { s, p }; return; }
          if (!eSnap || s.dist < eSnap.dist) { eSnap = s; end = Object.assign({}, end, p); }
        });
        if (!eSnap && blk) { eSnap = blk.s; end = Object.assign({}, end, blk.p); }
      }
      else eSnap = options.bridgeEnd ? this.bridgeSnap(end, end.floor, accessible, options.endPoly) : this.snap(end, end.floor);
      if (!sSnap || !eSnap) return null;
      // straight legs drawn as solid lines: through a wall they are no route at all
      if (inside && this.blocked(inside, start, start.floor)) return null;
      if (realEnd && this.blocked(end, realEnd, end.floor)) return null;
      if (options.startVia && !options.bridgeStart && this.blocked(start, sSnap.point, start.floor)) return null;
      if (options.endVia && !options.bridgeEnd && !door && this.blocked(end, eSnap.point, end.floor)) return null;
      // a wall-spot option whose last / first metres would go through a wall: other spots will do
      if (inside && !options.startVia && this.blocked(start, sSnap.point, start.floor)) return null;
      if (options.endAt && !options.endVia && !options.bridgeEnd && !door && this.blocked(end, eSnap.point, end.floor)) return null;
      if ((sSnap.dist > maxSnap && !sSnap.bridge) || (eSnap.dist > maxSnap && !eSnap.bridge)) return null;

      const ends = s => s.edge
        ? [{ id: s.edge.a, extra: s.t * s.edge.len }, { id: s.edge.b, extra: (1 - s.t) * s.edge.len }]
        : [{ id: s.node, extra: 0 }];
      const sources = ends(sSnap).map(x => ({ id: x.id, g: x.extra }));
      const targets = new Map(ends(eSnap).map(x => [x.id, x.extra]));

      let nodePath = this._astar(sources, targets, end, accessible);
      let cost = nodePath ? nodePath.cost : Infinity;
      let sameEdge = false;
      if (sSnap.edge && eSnap.edge && sSnap.edge === eSnap.edge) {
        const direct = Math.abs(sSnap.t - eSnap.t) * sSnap.edge.len;
        if (direct <= cost) { sameEdge = true; cost = direct; }
      }
      if (!sameEdge && !nodePath) return null;

      // A connector (user → walkway) of a few metres is noise, not a "walk west 3 m, then turn" step: fold it in.
      const SHORT = 5;
      const dS = distance(start, sSnap.point), dE = distance(end, eSnap.point);
      const pts = [];
      if (dS <= SHORT) pts.push({ lat: sSnap.point.lat, lng: sSnap.point.lng, floor: start.floor, kind: 'start' });
      else {
        pts.push({ lat: start.lat, lng: start.lng, floor: start.floor, kind: 'start', connectorNext: !(options.startAcross && !options.bridgeStart) && !this.areaOf(start, start.floor) });
        pts.push({ lat: sSnap.point.lat, lng: sSnap.point.lng, floor: start.floor, kind: 'snap' });
      }
      if (inside) {                                       // walk from where the person is to that wall spot first (solid: inside the building)
        pts[0].kind = 'snap';
        pts.unshift({ lat: inside.lat, lng: inside.lng, floor: inside.floor, kind: 'start' });
      }
      if (!sameEdge) {
        nodePath.ids.forEach((id, i) => {
          const n = this.nodes.get(id);
          const prev = i > 0 ? this.nodes.get(nodePath.ids[i - 1]) : null;
          if (prev && prev.floor !== n.floor) {
            const e = this.adj.get(prev.id).find(x => x.to === id && x.kind !== 'walk' && x.kind !== 'gap');
            pts[pts.length - 1].via = e ? e.kind : 'stairs';        // the hop *leaving* the previous point
          }
          else if (prev) {
            const g = this.adj.get(prev.id).find(x => x.to === id);
            if (g && g.kind === 'gap') pts[pts.length - 1].connectorNext = true;     // unlinked point: dashed curve
            if (g && g.kind === 'landing') pts[pts.length - 1].landingNext = true;   // stairs landing: part of the climb, not its own step
          }
          pts.push({ lat: n.lat, lng: n.lng, floor: n.floor, kind: 'node', nodeId: id, nodeType: n.type, name: n.name });
        });
      }
      if (realEnd) {                                      // walk on from the wall spot to the point inside (solid: inside the building)
        if (dE > SHORT) pts.push({ lat: eSnap.point.lat, lng: eSnap.point.lng, floor: end.floor, kind: 'snap', connectorNext: !(options.endAcross && !options.bridgeEnd) && !this.areaOf(end, end.floor) });
        pts.push({ lat: end.lat, lng: end.lng, floor: end.floor, kind: 'snap' });
        pts.push({ lat: realEnd.lat, lng: realEnd.lng, floor: end.floor, kind: 'end', destName: realEnd.name || '' });
        return finalizeRoute(tidyPoints(pts), 'graph', this.opts, { snapStart: sSnap.dist, snapEnd: eSnap.dist, door: false });
      }
      if (dE <= SHORT) pts.push({ lat: eSnap.point.lat, lng: eSnap.point.lng, floor: end.floor, kind: 'end', destName: end.name || '' });
      else {
        pts.push({ lat: eSnap.point.lat, lng: eSnap.point.lng, floor: end.floor, kind: 'snap', connectorNext: !(options.endAcross && !options.bridgeEnd) && !this.areaOf(end, end.floor) });
        pts.push({ lat: end.lat, lng: end.lng, floor: end.floor, kind: 'end', destName: end.name || '' });
      }
      return finalizeRoute(tidyPoints(pts), 'graph', this.opts, { snapStart: sSnap.dist, snapEnd: eSnap.dist, door: !!door, startInBuilding: !!sSnap.inBuilding, endInBuilding: !!eSnap.inBuilding });
    }

    _astar(sources, targets, endPoint, accessible) {
      const T = '\u0000T';
      const g = new Map(), prev = new Map(), closed = new Set();
      const open = new MinHeap();
      const h = id => distance(this.nodes.get(id), endPoint);
      sources.forEach(s => { if (!g.has(s.id) || s.g < g.get(s.id)) { g.set(s.id, s.g); open.push(s.g + h(s.id), s.id); } });
      while (open.size) {
        const [, u] = open.pop();
        if (u === T) {
          const ids = []; let cur = prev.get(T);
          while (cur != null) { ids.push(cur); cur = prev.get(cur); }
          return { ids: ids.reverse(), cost: g.get(T) };
        }
        if (closed.has(u)) continue;
        closed.add(u);
        if (targets.has(u)) {
          const tg = g.get(u) + targets.get(u);
          if (!g.has(T) || tg < g.get(T)) { g.set(T, tg); prev.set(T, u); open.push(tg, T); }
        }
        for (const e of this.adj.get(u)) {
          if (accessible && e.kind === 'stairs') continue;
          if (closed.has(e.to)) continue;
          const ng = g.get(u) + e.cost;
          if (!g.has(e.to) || ng < g.get(e.to)) { g.set(e.to, ng); prev.set(e.to, u); open.push(ng + h(e.to), e.to); }
        }
      }
      return null;
    }
  }

  /** Points along a polygon's outline (corners included), about every 4 m, at most ~40. */
  /** open: side numbers people can walk through (side i runs from corner i to corner i+1); empty / missing = every side. */
  function wallSpots(c, open) {
    if (!c || c.length < 3) return [];
    let per = 0; c.forEach((p, i) => { const q = c[(i + 1) % c.length]; per += distance({ lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] }); });
    const all = outlinePoints(c, Math.max(4, per / 40));
    return open && open.length ? all.filter(sp => open.includes(sp.side)) : all;
  }
  /** Points along a polygon's outline ([[lat,lng],...]), corners included, about `step` metres apart. */
  function outlinePoints(c, step) {
    if (!c || c.length < 3) return [];
    const pts = c.map(p => ({ lat: p[0], lng: p[1] })), out = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length], n = Math.max(1, Math.round(distance(p, q) / step));
      for (let k = 0; k < n; k++) out.push({ lat: p.lat + (q.lat - p.lat) * k / n, lng: p.lng + (q.lng - p.lng) * k / n, side: i });
    });
    return out;
  }

  // ------------------------------------------------------------------ route assembly
  function tidyPoints(pts) {
    const out = [];
    pts.forEach(p => {
      const last = out[out.length - 1];
      if (last && last.floor === p.floor && distance(last, p) < 0.8) {
        // collapse near-duplicates (the later point's outgoing segment becomes the merged point's)
        if (p.kind === 'end') { last.kind = 'end'; last.destName = p.destName; }
        if (p.nodeId && !last.nodeId) { last.nodeId = p.nodeId; last.nodeType = p.nodeType; last.name = p.name; }
        last.via = p.via;
        last.connectorNext = p.connectorNext;
        last.landingNext = p.landingNext;
        return;
      }
      out.push(Object.assign({}, p));
    });
    if (out.length === 1) out.push(Object.assign({}, out[0], { kind: 'end' }));
    out[0].kind = 'start';
    out[out.length - 1].kind = 'end';
    out[out.length - 1].connectorNext = false;
    return out;
  }

  function segmentInfo(pts) {
    const segs = []; let cum = 0;
    for (let i = 0; i < pts.length; i++) {
      pts[i].cum = cum;
      if (i === pts.length - 1) break;
      const p = pts[i], q = pts[i + 1];
      const vertical = p.floor !== q.floor;
      const len = vertical ? 0 : distance(p, q);
      segs.push({ idx: i, vertical, len, floor: p.floor, toFloor: q.floor, kind: vertical ? (p.via || 'stairs') : 'walk', connector: !vertical && !!p.connectorNext, landing: !vertical && !!p.landingNext, heading: vertical ? null : bearing(p, q), cum0: cum, cum1: cum + len });
      cum += len;
    }
    return { segs, total: cum };
  }

  function finalizeRoute(pts, mode, opts, meta) {
    const { segs, total } = segmentInfo(pts);
    let seconds = 0;
    segs.forEach(s => {
      if (!s.vertical) seconds += s.len / opts.walkSpeed;
      else {
        const f = Math.abs(s.toFloor - s.floor);
        seconds += s.kind === 'elevator' ? opts.elevatorSeconds + opts.elevatorSecondsPerFloor * f : opts.stairsSecondsPerFloor * f;
      }
    });
    const route = {
      mode, points: pts, segments: segs, total, seconds,
      startFloor: pts[0].floor, endFloor: pts[pts.length - 1].floor,
      steps: buildSteps(pts, segs, opts),
      meta: meta || {}
    };
    return route;
  }

  /** A straight line, used when there is no walkway data covering start/destination. */
  function directRoute(start, end, options) {
    const opts = Object.assign({}, DEFAULTS, options || {});
    if (start.floor !== end.floor) return null;
    const pts = tidyPoints([
      { lat: start.lat, lng: start.lng, floor: start.floor, kind: 'start', connectorNext: true },
      { lat: end.lat, lng: end.lng, floor: end.floor, kind: 'end', destName: end.name || '' }
    ]);
    pts[0].connectorNext = true;
    return finalizeRoute(pts, 'direct', opts, {});
  }

  /**
   * Heading of the route over ~minLen metres before (dir<0) / after (dir>0) point i. Short kinks are
   * smoothed by looking further along, but never across a real bend (>40°), or that bend would be
   * double-counted as a second turn.
   */
  function smoothHeading(pts, segs, i, dir, minLen) {
    let k = dir < 0 ? i - 1 : i;
    if (k < 0 || k >= segs.length || segs[k].vertical) return null;
    const h0 = segs[k].heading;
    let acc = 0, far = null;
    while (k >= 0 && k < segs.length && !segs[k].vertical && Math.abs(angleDiff(h0, segs[k].heading)) < 40) {
      far = dir < 0 ? pts[k] : pts[k + 1];
      acc += segs[k].len;
      if (acc >= minLen) break;
      k += dir;
    }
    if (!far) return h0;
    return dir < 0 ? bearing(far, pts[i]) : bearing(pts[i], far);
  }

  function classifyTurn(deg, turnMin) {
    const a = Math.abs(deg);
    if (a < turnMin) return null;
    const side = deg > 0 ? 'right' : 'left';
    if (a < 55) return 'slight_' + side;
    if (a < 125) return side;
    if (a < 172) return 'sharp_' + side;
    return 'uturn';
  }

  /**
   * Maneuver list. Each step: {type:'head'|'turn'|'vertical'|'arrive', dir?, heading?, kind?, fromFloor?,
   * toFloor?, idx, cum, distance, floor, point}.  `distance` = length of the walk *after* the maneuver.
   */
  function buildSteps(pts, segs, opts) {
    opts = opts || DEFAULTS;
    const men = [];
    const n = pts.length;
    const verticalRun = i => {                 // vertical run starting at point i
      let j = i, kind = segs[i].kind;
      while (j < segs.length && ((segs[j].vertical && segs[j].kind === kind) || (segs[j].landing && segs[j + 1] && segs[j + 1].vertical && segs[j + 1].kind === kind))) j++;   // a landing between flights stays one climb
      return { end: j, kind };
    };
    let i = 0;
    while (i < n - 1) {
      const seg = segs[i];
      const prevSeg = i > 0 ? segs[i - 1] : null;
      if (seg.vertical) {
        if (!prevSeg || !prevSeg.vertical || prevSeg.kind !== seg.kind) {
          const run = verticalRun(i);
          const toFloor = pts[run.end].floor;
          men.push({ type: 'vertical', kind: run.kind, fromFloor: pts[i].floor, toFloor, up: toFloor > pts[i].floor, idx: i });
          i = run.end;
          continue;
        }
      } else if (!prevSeg || prevSeg.vertical) {
        men.push({ type: 'head', heading: smoothHeading(pts, segs, i, +1, 6) ?? seg.heading, idx: i });
      } else {
        const hin = smoothHeading(pts, segs, i, -1, 8), hout = smoothHeading(pts, segs, i, +1, 8);
        if (hin != null && hout != null) {
          const dir = classifyTurn(angleDiff(hin, hout), opts.turnMin);
          if (dir) men.push({ type: 'turn', dir, angle: angleDiff(hin, hout), idx: i });
        }
      }
      i++;
    }
    men.push({ type: 'arrive', idx: n - 1 });

    // Micro-steps ("turn left 5 m", "turn left 4 m"): two turns closer than 7 m are one manoeuvre. Same side -> keep the
    // later turn; zig-zag (left then right) -> both are just a kink in the path, drop both.
    const side = m => (m.dir || '').indexOf('left') >= 0 ? -1 : 1;
    for (let k = 0; k + 1 < men.length;) {
      const a = men[k], b = men[k + 1];
      if (a.type === 'turn' && b.type === 'turn' && pts[b.idx].cum - pts[a.idx].cum < 7) {
        if (side(a) === side(b)) men.splice(k, 1); else men.splice(k, 2);
        k = Math.max(0, k - 1);
      } else k++;
    }

    men.forEach((m, k) => {
      const p = pts[m.idx];
      const nextIdx = k + 1 < men.length ? men[k + 1].idx : m.idx;
      m.cum = p.cum;
      m.floor = p.floor;
      m.point = { lat: p.lat, lng: p.lng };
      m.distance = Math.max(0, (pts[nextIdx].cum) - p.cum);
      m.name = m.type === 'arrive' ? (pts[n - 1].destName || '') : (p.name || '');
    });
    return men;
  }

  // ------------------------------------------------------------------ route helpers
  /** Position (and floor) at `d` metres along the route — used by the demo walker and tests. */
  function pointAt(route, d) {
    const pts = route.points;
    d = Math.max(0, Math.min(route.total, d));
    for (const s of route.segments) {
      if (s.vertical) continue;
      if (d <= s.cum1 + 1e-9) {
        const t = s.len ? (d - s.cum0) / s.len : 0;
        const p = lerp(pts[s.idx], pts[s.idx + 1], t);
        return { lat: p.lat, lng: p.lng, floor: s.floor };
      }
    }
    const last = pts[pts.length - 1];
    return { lat: last.lat, lng: last.lng, floor: last.floor };
  }

  /**
   * Route as drawable polylines: [{floor, coords:[[lng,lat],...], passed, connector}].
   * `passed` parts (behind `progress`) are split off so the UI can grey them out.
   */
  function routeLines(route, progress) {
    const out = [];
    const add = (floor, A, B, passed, connector) => {
      const last = out[out.length - 1];
      if (last && last.floor === floor && last.passed === passed && last.connector === connector) last.coords.push([B.lng, B.lat]);
      else out.push({ floor, passed, connector, coords: [[A.lng, A.lat], [B.lng, B.lat]] });
    };
    route.segments.forEach(s => {
      if (s.vertical) return;
      const a = route.points[s.idx], b = route.points[s.idx + 1];
      if (progress == null || progress <= s.cum0 + 1e-6) add(s.floor, a, b, false, s.connector);
      else if (progress >= s.cum1 - 1e-6) add(s.floor, a, b, true, s.connector);
      else {
        const m = lerp(a, b, (progress - s.cum0) / s.len);
        add(s.floor, a, m, true, s.connector);
        add(s.floor, m, b, false, s.connector);
      }
    });
    return out;
  }

  // ------------------------------------------------------------------ live progress
  class RouteProgress {
    constructor(route, options) {
      this.opts = Object.assign({}, DEFAULTS, options || {});
      this.destPolygon = (options && options.destPolygon) || null;
      this.reset(route);
    }

    reset(route) {
      this.route = route;
      this.progress = 0;
      this.segIdx = route.segments.findIndex(s => !s.vertical && s.len > 0);
      if (this.segIdx < 0) this.segIdx = 0;
      this.offCount = 0;
    }

    /** Index of the next maneuver the user has not passed yet (the one to show in the banner). */
    upcomingStep() {
      const steps = this.route.steps;
      const s = this.segIdx, p = this.progress;
      for (let j = 0; j < steps.length; j++) {
        const m = steps[j];
        if (m.idx > s) return j;
        if (m.idx === s && p - m.cum < 4) return j;
      }
      return steps.length - 1;
    }

    /** Jump to the start of maneuver `j` (manual stepping when GPS is unavailable/inaccurate). */
    setStep(j) {
      const m = this.route.steps[Math.max(0, Math.min(this.route.steps.length - 1, j))];
      this.progress = m.cum;
      // segment that starts at this maneuver (or the last walk segment before it)
      let k = this.route.segments.findIndex(s => s.idx >= m.idx && !s.vertical && s.len > 0);
      if (k < 0) k = Math.max(0, this.route.segments.length - 1);
      this.segIdx = this.route.segments[k] ? this.route.segments[k].idx : 0;
      if (m.type === 'vertical') {          // wait at the foot of the stairs
        let q = this.route.segments.slice(0, m.idx).reverse().find(s => !s.vertical && s.len > 0);
        if (q) this.segIdx = q.idx;
      }
      this.offCount = 0;
      return m;
    }

    expectedFloor() {
      const s = this.route.segments[this.segIdx];
      return s ? s.floor : this.route.startFloor;
    }

    /**
     * pos: {lat,lng,floor,accuracy}. Returns
     * {status:'ok'|'off'|'arrived'|'wrongFloor', progress, remaining, distToRoute, stepIndex, expectedFloor}
     */
    update(pos) {
      const r = this.route, acc = Math.max(0, pos.accuracy || 0);
      const offLimit = Math.max(25, Math.min(acc * 1.2, 60));
      const arriveR = Math.max(10, Math.min(acc * 0.6, 25));
      const end = r.points[r.points.length - 1];
      const out = (status, extra) => Object.assign({
        status, progress: this.progress, remaining: Math.max(0, r.total - this.progress),
        distToRoute: 0, stepIndex: this.upcomingStep(), expectedFloor: this.expectedFloor()
      }, extra || {});

      if (pos.floor === end.floor) {
        const dEnd = distance(pos, end);
        const inside = this.destPolygon && pointInPolygon(pos, this.destPolygon) && this.progress >= r.total - 80;
        if (dEnd <= arriveR || inside) {
          this.progress = r.total; this.segIdx = Math.max(this.segIdx, r.segments.length - 1);
          return out('arrived', { distToRoute: dEnd, stepIndex: r.steps.length - 1, remaining: 0 });
        }
      }

      const walk = r.segments.filter(s => !s.vertical && s.len > 0 && s.floor === pos.floor && s.idx >= this.segIdx - 2);
      if (!walk.length) return out('wrongFloor');

      const best = list => {
        let b = null;
        list.forEach(s => {
          const q = project(pos, r.points[s.idx], r.points[s.idx + 1]);
          if (!b || q.dist < b.dist - 1) b = { s, q, dist: q.dist };     // ties (≤1 m) go to the earlier segment
        });
        return b;
      };
      const near = walk.filter(s => s.idx <= this.segIdx + 10);
      let hit = best(near);
      if (!hit || hit.dist > offLimit) {
        const far = best(walk.filter(s => s.idx > this.segIdx + 10));
        if (far && (!hit || far.dist < hit.dist)) hit = far;
      }
      if (!hit || hit.dist > offLimit) {
        this.offCount++;
        return out('off', { distToRoute: hit ? hit.dist : Infinity, offCount: this.offCount });
      }
      this.offCount = 0;
      this.progress = Math.max(this.progress, hit.s.cum0 + hit.q.t * hit.s.len);
      this.segIdx = Math.max(this.segIdx, hit.s.idx);
      return out('ok', { distToRoute: hit.dist });
    }

    /** Remaining time (s) from current progress. */
    remainingSeconds() {
      const o = this.opts; let secs = 0;
      this.route.segments.forEach(s => {
        if (s.vertical) {
          if (s.idx >= this.segIdx + 1 || (s.idx > this.segIdx)) {
            const f = Math.abs(s.toFloor - s.floor);
            secs += s.kind === 'elevator' ? o.elevatorSeconds + o.elevatorSecondsPerFloor * f : o.stairsSecondsPerFloor * f;
          }
        } else if (s.cum1 > this.progress) secs += (s.cum1 - Math.max(s.cum0, this.progress)) / o.walkSpeed;
      });
      return secs;
    }
  }

  /** Every closed room (kind 'room', not open) is walled on all sides, with a 1.6 m gap at each of its doors.
   *  places: places.json items; nodes: navgraph nodes {id:{lat,lng,floor,type,placeId}}. Returns walls like navgraph walls. */
  function roomWalls(places, nodes) {
    const out = [], GAP = 0.8;                                        // metres either side of a door
    const doors = Object.keys(nodes || {}).map(k => nodes[k]).filter(n => n && n.placeId && (n.type === 'door' || n.type === 'entrance'));
    (places || []).forEach(p => {
      if (!p || p.kind !== 'room' || p.open || !p.coords || p.coords.length < 3) return;
      const lv = [].concat(p.floor).map(Number).filter(n => !isNaN(n));
      (lv.length ? lv : [0]).forEach(l => {
        const floor = l + 1, mine = doors.filter(d => d.placeId === p.id && (d.floor || 1) === floor);
        p.coords.forEach((c, i) => {
          const q = p.coords[(i + 1) % p.coords.length], a = { lat: c[0], lng: c[1] }, b = { lat: q[0], lng: q[1] }, len = distance(a, b);
          if (len < 0.05) return;
          const cuts = mine.map(d => project(d, a, b)).filter(r => r.dist <= 1).map(r => [r.t - GAP / len, r.t + GAP / len]).sort((x, y) => x[0] - y[0]);
          let t0 = 0, k = 0;
          const seg = t1 => { if (t1 - t0 > 0.01) out.push({ id: 'rw_' + p.id + '_' + floor + '_' + i + '_' + (k++), floor, line: [[lerp(a, b, t0).lat, lerp(a, b, t0).lng], [lerp(a, b, t1).lat, lerp(a, b, t1).lng]] }); };
          cuts.forEach(cut => { seg(Math.max(t0, Math.min(1, cut[0]))); t0 = Math.max(t0, Math.min(1, cut[1])); });
          seg(1);
        });
      });
    });
    return out;
  }

  /** Drawn walls with a 1.6 m gap at every door (or entrance) that sits on them (within 1 m), so people can pass there. */
  function doorGaps(walls, nodes) {
    const GAP = 0.8, out = [];
    const doors = Object.keys(nodes || {}).map(k => nodes[k]).filter(n => n && (n.type === 'door' || n.type === 'entrance'));
    (walls || []).forEach(w => {
      const mine = doors.filter(d => (d.floor || 1) === w.floor);
      if (!mine.length || !w.line || w.line.length < 2) { out.push(w); return; }
      let k = 0;
      for (let i = 1; i < w.line.length; i++) {
        const a = { lat: w.line[i - 1][0], lng: w.line[i - 1][1] }, b = { lat: w.line[i][0], lng: w.line[i][1] }, len = distance(a, b);
        if (len < 0.05) continue;
        const cuts = mine.map(d => project(d, a, b)).filter(r => r.dist <= 1).map(r => [r.t - GAP / len, r.t + GAP / len]).sort((x, y) => x[0] - y[0]);
        let t0 = 0;
        const seg = t1 => { if (t1 - t0 > 0.01) out.push({ id: w.id + '_' + (k++), floor: w.floor, line: [[lerp(a, b, t0).lat, lerp(a, b, t0).lng], [lerp(a, b, t1).lat, lerp(a, b, t1).lng]] }); };
        cuts.forEach(c => { seg(Math.max(t0, Math.min(1, c[0]))); t0 = Math.max(t0, Math.min(1, c[1])); });
        seg(1);
      }
    });
    return out;
  }

  return {
    roomWalls, doorGaps,
    DEFAULTS, distance, bearing, angleDiff, project, lerp, pointInPolygon, polygonCentroid,
    distanceToPolygon, nearestPointOnPolygon, MinHeap, NavGraph, directRoute, buildSteps, pointAt,
    routeLines, RouteProgress, classifyTurn
  };
}));
