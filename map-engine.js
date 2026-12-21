// =================== MAP ENGINE (MapLibre GL JS) ===================
// Wraps MapLibre GL JS with a clean API for the school tour project.
// Handles [lat,lng] ↔ [lng,lat] conversion automatically.
// All public methods accept [lat, lng] order (like Leaflet).

class MapEngine {
    constructor(containerId, options = {}) {
        this.containerId = containerId;
        this._markers = new Map();
        this._popups = new Map();
        this._sourceCounter = 0;
        this._markerCounter = 0;
        this._activePopup = null;
        this._floorSourceId = null;
        this._floorLayerId = null;
        this._buildingsLoaded = false;
        this._eventHandlers = {};
        this._currentBaseLayer = 'osm';
        this._mapProvider = 'google'; // 'osm' or 'google' (default Google; Settings can switch)
        this._satelliteProvider = 'google'; // 'google' or 'gistda'
        this._googleApiKey = null;
        this._googleLayerAdded = false;
        this._googleSessionToken = null;
        this._googleRoadmapLayerAdded = false;
        this._googleRoadmapSessionToken = null;
        this._gistdaApiKey = null;
        this._gistdaLayerAdded = false;
        this._workerUrl = null; // Cloudflare Worker proxy URL (Bug 1)
        this._3dMode = false; // 2D/3D toggle state (Bug 3)

        const center = options.center || [14.085933, 100.608844];
        // Start at a safe zoom that definitely has tiles, then fitBounds after load
        const zoom = options.zoom || 17;
        const bounds = options.bounds || null;

        // Calculate maxBounds from school bounds with padding
        const schoolBounds = bounds || [[14.083915, 100.606071], [14.086142, 100.610199]];
        const latPad = 0.003;
        const lngPad = 0.004;
        const maxBoundsArr = [
            [schoolBounds[0][1] - lngPad, schoolBounds[0][0] - latPad], // SW [lng, lat]
            [schoolBounds[1][1] + lngPad, schoolBounds[1][0] + latPad]  // NE [lng, lat]
        ];

        this.map = new maplibregl.Map({
            container: containerId,
            style: {
                version: 8,
                glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
                sources: {
                    'osm-tiles': {
                        type: 'raster',
                        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
                        tileSize: 256,
                        maxzoom: 19, // OSM tiles max at z19 — MapLibre will overscale beyond this
                        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    }
                },
                layers: [{
                    id: 'osm-layer',
                    type: 'raster',
                    source: 'osm-tiles',
                    minzoom: 0,
                    maxzoom: 22 // Allow rendering up to z22 by overscaling
                }]
            },
            center: this._toMapLibre(center),
            zoom: zoom,
            maxZoom: options.maxZoom || 21,
            minZoom: options.minZoom || 14,
            maxBounds: maxBoundsArr,
            pitch: 0,
            maxPitch: 85,
            bearing: 0,
            // Phone speed: no MSAA (invisible at 2x+ density), cap render density at 2, short tile/label fades
            antialias: false,
            pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
            fadeDuration: 100,
            refreshExpiredTiles: false,   // no background re-fetch + re-fade of tiles already on screen
            renderWorldCopies: false,
        });

        this.map.addControl(new maplibregl.NavigationControl({
            showCompass: true,
            showZoom: true,
            visualizePitch: true
        }), 'bottom-right');

        // Wait for map to be ready, then fit to school bounds
        this._ready = new Promise(resolve => {
            let isResolved = false;
            const finish = () => {
                if (isResolved) return;
                isResolved = true;
                // Fit to school bounds on initial load for reliable positioning
                if (bounds) {
                    const sw = this._toMapLibre(bounds[0]);
                    const ne = this._toMapLibre(bounds[1]);
                    maplibregl.Map.prototype.fitBounds.call(this.map, [sw, ne], {
                        padding: { top: 60, bottom: 20, left: 20, right: 20 },
                        duration: 0 // Instant on first load
                    });
                }
                resolve();
            };

            this.map.on('load', finish);

            // Fallback: If map is stuck loading an asset, force resolve after 2 seconds
            setTimeout(finish, 2000);
        });
    }

    // ---- Coordinate Conversion ----
    // Input: [lat, lng] (user/data format)
    // Output: [lng, lat] (MapLibre format)
    _toMapLibre(latLng) {
        if (Array.isArray(latLng)) return [latLng[1], latLng[0]];
        if (latLng.lng !== undefined) return [latLng.lng, latLng.lat];
        return latLng;
    }

    _toLatLng(lngLat) {
        if (Array.isArray(lngLat)) return [lngLat[1], lngLat[0]];
        return { lat: lngLat.lat, lng: lngLat.lng };
    }

    _genId(prefix) {
        return `${prefix}_${++this._sourceCounter}`;
    }

    // ---- View Controls ----
    setView(latLng, zoom, options = {}) {
        this.map.flyTo({
            center: this._toMapLibre(latLng),
            zoom: zoom,
            duration: options.animate === false ? 0 : 1000
        });
    }

    panTo(latLng) {
        this.map.panTo(this._toMapLibre(latLng));
    }

    flyTo(latLng, zoom, options = {}) {
        this.map.flyTo({
            center: this._toMapLibre(latLng),
            zoom: zoom || this.map.getZoom(),
            pitch: options.pitch,
            bearing: options.bearing,
            duration: options.duration || 1500
        });
    }

    fitBounds(bounds, options = {}) {
        // bounds: [[lat1,lng1],[lat2,lng2]]
        const sw = this._toMapLibre(bounds[0]);
        const ne = this._toMapLibre(bounds[1]);
        maplibregl.Map.prototype.fitBounds.call(this.map, [sw, ne], {
            padding: options.padding || 50,
            duration: options.duration || 1000
        });
    }

    getZoom() { return this.map.getZoom(); }
    getCenter() { return this._toLatLng(this.map.getCenter()); }
    resize() { this.map.resize(); }

    // ---- Floor Image Overlay ----
    async setFloorOverlay(imageUrl, bounds) {
        await this._ready;
        // Ground floor has no floor-plan picture: hide the overlay instead of showing the previous floor's image
        if (!imageUrl) {
            if (this._floorLayerId && this.map.getLayer(this._floorLayerId)) this.map.setLayoutProperty(this._floorLayerId, 'visibility', 'none');
            return;
        }
        if (this._floorLayerId && this.map.getLayer(this._floorLayerId)) this.map.setLayoutProperty(this._floorLayerId, 'visibility', 'visible');
        // bounds: { topLeft, topRight, bottomRight, bottomLeft } each [lat,lng]
        const coords = [
            this._toMapLibre(bounds.topLeft),
            this._toMapLibre(bounds.topRight),
            this._toMapLibre(bounds.bottomRight),
            this._toMapLibre(bounds.bottomLeft)
        ];

        if (this._floorSourceId && this.map.getSource(this._floorSourceId)) {
            // Update existing
            this.map.getSource(this._floorSourceId).updateImage({ url: imageUrl, coordinates: coords });
        } else {
            this._floorSourceId = 'floor-overlay-source';
            this._floorLayerId = 'floor-overlay-layer';
            this.map.addSource(this._floorSourceId, {
                type: 'image',
                url: imageUrl,
                coordinates: coords
            });
            this.map.addLayer({
                id: this._floorLayerId,
                type: 'raster',
                source: this._floorSourceId,
                paint: { 'raster-opacity': 0.85 }
            });
        }
    }

    // ---- 3D Building Extrusions ----
    async loadBuildings(geojsonUrl) {
        await this._ready;
        try {
            const res = await fetch(geojsonUrl);
            const geojson = await res.json();
            // Always create the buildings layer, even if empty — structures may be added later
            this._addBuildingsLayer(geojson);
        } catch (e) {
            console.warn('Could not load buildings:', e);
            // Create an empty layer so addBuildingFromCoords can add to it
            this._addBuildingsLayer({ type: 'FeatureCollection', features: [] });
        }
    }

    _addBuildingsLayer(geojson) {
        // Protect against invalid GeoJSON (e.g. empty arrays)
        if (!geojson || Array.isArray(geojson) || !geojson.type) {
            geojson = { type: 'FeatureCollection', features: [] };
        }

        if (this._buildingsGeoJSON && this._buildingsGeoJSON.features && this._buildingsGeoJSON.features.length > 0) {
            const existingIds = new Set(this._buildingsGeoJSON.features.map(f => f.properties.id));
            (geojson.features || []).forEach(f => {
                if (!existingIds.has(f.properties.id)) {
                    this._buildingsGeoJSON.features.push(f);
                }
            });
        } else {
            this._buildingsGeoJSON = geojson;
        }

        if (this.map.getSource('buildings-source')) {
            this.map.getSource('buildings-source').setData(this._buildingsGeoJSON);
            return;
        }
        this.map.addSource('buildings-source', { type: 'geojson', data: this._buildingsGeoJSON });

        // Add 2D Fill Layer (flat polygon)
        this.map.addLayer({
            id: 'buildings-2d',
            type: 'fill',
            source: 'buildings-source',
            paint: {
                'fill-color': ['coalesce', ['get', 'color'], '#00aaff'],
                'fill-opacity': 0.22
            }
        });

        // Add outline for buildings
        this.map.addLayer({
            id: 'buildings-outline',
            type: 'line',
            source: 'buildings-source',
            paint: {
                'line-color': ['coalesce', ['get', 'color'], '#0088dd'],
                'line-width': 1.5,
                'line-opacity': 0.9
            }
        });

        // Real-height 3D layer. Height is in METRES (heightM, or `height` in imported GeoJSON); 12 m if not set.
        // Only visible in 3D mode - in flat 2D mode the plain footprint above is used instead.
        this.map.addLayer({
            id: 'buildings-3d',
            type: 'fill-extrusion',
            source: 'buildings-source',
            layout: { visibility: this._3dMode ? 'visible' : 'none' },
            paint: {
                'fill-extrusion-color': ['coalesce', ['get', 'color'], '#4A90E2'],
                'fill-extrusion-height': ['max', 0.5, ['to-number', ['coalesce', ['get', 'heightM'], ['get', 'height'], 12], 12]],
                'fill-extrusion-base': 0,
                'fill-extrusion-opacity': 0.88,
                'fill-extrusion-vertical-gradient': true
            }
        });

        // Labels are HTML (setLabels): the glyph server has no Thai letters.

        this._buildingsLoaded = true;
        this._applyBuildingMode();
    }

    updateBuildingsData(geojson) {
        this._buildingsGeoJSON = geojson;
        const source = this.map.getSource('buildings-source');
        if (source) {
            source.setData(geojson);
        }
    }

    /** Buildings that come from data/places.json (kind 'building'): replaces the previous set. list = [{id, coords[[lat,lng]], props}] */
    async setPlaceBuildings(list) {
        await this._ready;
        if (!this._buildingsGeoJSON) this._buildingsGeoJSON = { type: 'FeatureCollection', features: [] };
        const feats = this._buildingsGeoJSON.features.filter(f => !f.properties.fromPlace);
        list.forEach(b => {
            const ring = b.coords.map(c => this._toMapLibre(c)); ring.push(ring[0]);
            feats.push({ type: 'Feature', properties: { id: b.id, fromPlace: true, ...b.props }, geometry: { type: 'Polygon', coordinates: [ring] } });
        });
        this._buildingsGeoJSON.features = feats;
        const source = this.map.getSource('buildings-source');
        if (source) source.setData(this._buildingsGeoJSON); else this._addBuildingsLayer(this._buildingsGeoJSON);
    }

    /** HTML labels for places. The map's glyph server has no Thai letters, so text is plain HTML (Kanit) and crowded labels are hidden.
     *  items: [{id, lat, lng, text, short, icon, kind: 'building'|'room'|'place', onClick}]. kind sets priority and the zoom a label appears at.
     *  icon (a Material Symbols name) leads the text; zoomed out, below the kind's zoom, the label shows the icon alone. */
    setLabels(items) {
        if (!this._lb) {
            const box = document.createElement('div');
            box.className = 'map-labels';
            this.map.getCanvasContainer().appendChild(box);
            const lb = this._lb = { box, els: new Map(), items: [] };
            this.map.on('move', () => this._layoutLabels(false));
            this.map.on('moveend', () => this._layoutLabels(true));
            this.map.on('resize', () => this._layoutLabels(true));
            if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { lb.els.forEach(e => { e.w = null; }); this._layoutLabels(true); });
        }
        const lb = this._lb, keep = new Set();
        items.forEach(it => {
            keep.add(it.id);
            let e = lb.els.get(it.id);
            if (!e) {
                const el = document.createElement('button');
                el.type = 'button'; el.className = 'map-label';
                const i = document.createElement('span'), l = document.createElement('span'), s = document.createElement('span');
                i.className = 'ml-i material-symbols-rounded'; i.setAttribute('aria-hidden', 'true');
                l.className = 'ml-l'; s.className = 'ml-s';
                el.append(i, l, s);
                el.addEventListener('click', ev => { ev.stopPropagation(); const h = e.it.onClick; if (h) h(); });
                lb.box.appendChild(el);
                e = { el, i, l, s, w: null, vis: false, short: false };
                lb.els.set(it.id, e);
            }
            if (!e.it || e.it.text !== it.text || e.it.short !== it.short || e.it.icon !== it.icon) e.w = null;
            e.it = it;
            e.l.textContent = it.text; e.s.textContent = it.short || ''; e.i.textContent = it.icon || '';
            if (it.icon) e.el.dataset.icon = it.icon; else delete e.el.dataset.icon;
            e.el.dataset.k = it.kind;
            e.el.setAttribute('aria-label', it.text);
        });
        lb.els.forEach((e, id) => { if (!keep.has(id)) { e.el.remove(); lb.els.delete(id); } });
        lb.items = items;
        this._layoutLabels(true);
    }

    /** full: decide which labels show (priority first, a label that would touch a stronger one is hidden). Otherwise only move the shown ones. */
    _layoutLabels(full) {
        const lb = this._lb;
        if (!lb) return;
        const map = this.map, z = map.getZoom(), cont = map.getContainer(), W = cont.clientWidth, H = cont.clientHeight;
        const RULE = { building: { prio: 3, zoom: 16, noShort: 17, full: 17.4 }, big: { prio: 2.5, zoom: 16 }, place: { prio: 2, zoom: 16.6 }, room: { prio: 1, zoom: 19.2 } };   // names early, like Google Maps; crowded spots fall back to the number   // big = a large place (cafeteria, field)
        const ICON_ZOOM = 17;                                           // icon-only labels (accessible rooms) show from here
        const pos = new Map();
        lb.els.forEach(e => { pos.set(e, map.project([e.it.lng, e.it.lat])); });
        if (full) {
            const cand = [];
            lb.els.forEach(e => {
                const r = (e.it.big && RULE.big) || RULE[e.it.kind] || RULE.place, p = pos.get(e);
                const minZ = e.it.icon ? Math.min(r.zoom, ICON_ZOOM) : e.it.kind === 'building' && !e.it.short ? r.noShort : r.zoom;
                e.vis = false;
                if (e.it.zoomOff && z >= e.it.zoomOff) return;                    // building with rooms: its name gives way to the room names
                if (z >= minZ && p.x > -60 && p.x < W + 60 && p.y > -30 && p.y < H + 30) cand.push({ e, r });
            });
            const pr = c => c.r.prio + (c.e.it.icon ? 0.5 : 0);           // an accessible room beats its plain neighbours
            cand.sort((a, b) => pr(b) - pr(a) || a.e.it.text.length - b.e.it.text.length);
            const boxes = [];
            cand.forEach(({ e, r }) => {
                e.short = e.it.icon ? z < r.zoom : !!e.it.short && z < (r.full || 0);
                if (!e.w) {                                           // measure both looks once
                    e.el.classList.add('is-short'); const sw = e.el.offsetWidth;
                    e.el.classList.remove('is-short'); e.w = [e.el.offsetWidth, sw, e.el.offsetHeight];
                }
                const p = pos.get(e), h = e.w[2] / 2 + 2;
                const box = sh => { const w = e.w[sh ? 1 : 0] / 2 + 3; return [p.x - w, p.y - h, p.x + w, p.y + h]; };
                const fits = b => !(b[0] < 4 || b[2] > W - 4 || b[1] < 4 || b[3] > H - 4) &&      // never show a half-cut label
                    !boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
                let b = box(e.short);
                if (!fits(b) && (e.it.icon || e.it.short) && !e.short) { e.short = true; b = box(true); }   // no room for the name: keep the icon / building number
                if (!fits(b)) return;
                boxes.push(b); e.vis = true;
            });
        }
        lb.els.forEach(e => {
            e.el.classList.toggle('is-short', e.short);
            e.el.classList.toggle('on', e.vis);
            if (e.vis) { const p = pos.get(e); e.el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-50%)`; }
        });
    }

    removeBuildingById(id) {
        if (!this._buildingsGeoJSON) return;
        const source = this.map.getSource('buildings-source');
        if (source) {
            this._buildingsGeoJSON.features = this._buildingsGeoJSON.features.filter(f => f.properties.id !== id);
            source.setData(this._buildingsGeoJSON);
        }
    }

    addBuildingFromCoords(id, coords, properties = {}) {
        // coords: array of [lat,lng] pairs
        // Convert to GeoJSON polygon coordinates [lng,lat]
        const ring = coords.map(c => this._toMapLibre(c));
        ring.push(ring[0]); // Close the ring

        const feature = {
            type: 'Feature',
            properties: { id, ...properties },
            geometry: { type: 'Polygon', coordinates: [ring] }
        };

        if (!this._buildingsGeoJSON) {
            this._buildingsGeoJSON = { type: 'FeatureCollection', features: [] };
        }

        // Check if building already exists and update it, or add new
        const existingIdx = this._buildingsGeoJSON.features.findIndex(f => f.properties.id === id);
        if (existingIdx !== -1) {
            this._buildingsGeoJSON.features[existingIdx] = feature;
        } else {
            this._buildingsGeoJSON.features.push(feature);
        }

        const source = this.map.getSource('buildings-source');
        if (source) {
            source.setData(this._buildingsGeoJSON);
        } else {
            this._addBuildingsLayer(this._buildingsGeoJSON);
        }
    }

    // ---- Street View Layer ----
    addStreetViewLayer(geojson, onClickCallback) {
        if (this.map.getSource('streetview-source')) {
            this.map.getSource('streetview-source').setData(geojson);
        } else {
            this.map.addSource('streetview-source', { type: 'geojson', data: geojson });

            // The line connecting the panoramas
            this.map.addLayer({
                id: 'streetview-path',
                type: 'line',
                source: 'streetview-source',
                layout: {
                    'line-join': 'round',
                    'line-cap': 'round'
                },
                paint: {
                    'line-color': '#0a84ff',
                    'line-width': 4,
                    'line-opacity': 0.7
                },
                filter: ['==', '$type', 'LineString']
            });

            // The visible dots for each panorama
            this.map.addLayer({
                id: 'streetview-points',
                type: 'circle',
                source: 'streetview-source',
                paint: {
                    'circle-radius': 10,
                    'circle-color': '#0a84ff',
                    'circle-stroke-width': 3,
                    'circle-stroke-color': '#ffffff'
                },
                filter: ['==', '$type', 'Point']
            });

            // Bug 2 Fix: Invisible hit-area layer with larger radius for mobile touch targets (added AFTER visible dots so it's on top)
            this.map.addLayer({
                id: 'streetview-points-hitarea',
                type: 'circle',
                source: 'streetview-source',
                paint: {
                    'circle-radius': 24,
                    'circle-color': 'rgba(0,0,0,0)', // Transparent color ensures it registers clicks
                    'circle-stroke-width': 0
                },
                filter: ['==', '$type', 'Point']
            });

            // Use hit-area layer for cursor + click so mobile gets the larger touch target
            this.map.on('mouseenter', 'streetview-points-hitarea', () => {
                this.map.getCanvas().style.cursor = 'pointer';
            });

            this.map.on('mouseleave', 'streetview-points-hitarea', () => {
                this.map.getCanvas().style.cursor = '';
            });

            this.map.on('click', 'streetview-points-hitarea', (e) => {
                if (document.body.classList.contains('dev-placing')) return;   // dev panel is placing a pin: a click there is not "open this photo"
                if (e.features.length > 0 && onClickCallback) {
                    onClickCallback(e.features[0].properties.id);
                }
            });
        }
    }

    // ---- Markers ----
    addMarker(latLng, options = {}) {
        const id = options.id || `marker_${++this._markerCounter}`;
        const el = document.createElement('div');
        el.className = options.className || 'map-marker';
        el.innerHTML = options.html || '<span class="material-symbols-rounded" style="font-size:32px;color:#0a84ff;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3));">location_on</span>';
        if (options.style) Object.assign(el.style, options.style);

        const marker = new maplibregl.Marker({
            element: el,
            anchor: options.anchor || 'bottom',
            draggable: options.draggable || false
        }).setLngLat(this._toMapLibre(latLng));

        if (options.popup) {
            const popup = new maplibregl.Popup({ offset: options.popupOffset || 25, closeButton: true })
                .setHTML(options.popup);
            marker.setPopup(popup);
        }

        marker.addTo(this.map);
        marker._engineId = id;

        if (options.onClick) {
            el.addEventListener('click', (e) => {
                e.stopPropagation();

                // Close all other open popups
                this._markers.forEach(m => {
                    const p = m.getPopup();
                    if (m !== marker && p && p.isOpen()) {
                        p.remove();
                    }
                });

                if (marker.getPopup()) marker.togglePopup();
                options.onClick(marker, e);
            });
        }

        marker._floor = options.floor; // Store floor for visibility filtering

        if (options.draggable && options.onDragEnd) {
            marker.on('dragend', () => {
                const pos = marker.getLngLat();
                options.onDragEnd({ lat: pos.lat, lng: pos.lng }, marker);
            });
        }

        this._markers.set(id, marker);
        return id;
    }

    removeMarker(id) {
        const marker = this._markers.get(id);
        if (marker) {
            marker.remove();
            this._markers.delete(id);
        }
    }

    getMarker(id) { return this._markers.get(id); }

    setMarkerPopup(id, html) {
        const marker = this._markers.get(id);
        if (!marker) return;
        const popup = new maplibregl.Popup({ offset: 25 }).setHTML(html);
        marker.setPopup(popup);
    }

    updateMarkerVisibility(currentFloor) {
        this._markers.forEach(marker => {
            if (marker._floor !== undefined && marker._floor !== null) {
                marker.getElement().style.display = (marker._floor === currentFloor) ? 'block' : 'none';
            }
        });
    }

    openMarkerPopup(id) {
        const marker = this._markers.get(id);
        if (marker) {
            this._markers.forEach(m => {
                const p = m.getPopup();
                if (m !== marker && p && p.isOpen()) {
                    p.remove();
                }
            });
            if (marker.getPopup() && !marker.getPopup().isOpen()) {
                marker.togglePopup();
            }
        }
    }

    updateMarkerPosition(id, latLng) {
        const marker = this._markers.get(id);
        if (marker) marker.setLngLat(this._toMapLibre(latLng));
    }

    setMarkerElement(id, html) {
        const marker = this._markers.get(id);
        if (marker) marker.getElement().innerHTML = html;
    }

    clearAllMarkers() {
        for (const [id, marker] of this._markers) {
            marker.remove();
        }
        this._markers.clear();
    }

    // ---- Lines (Polylines) ----
    addLine(id, coords, options = {}) {
        const sourceId = `line-src-${id}`;
        const layerId = `line-layer-${id}`;
        const geojson = {
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: coords.map(c => this._toMapLibre(c))
            }
        };

        if (this.map.getSource(sourceId)) {
            this.map.getSource(sourceId).setData(geojson);
            return id;
        }

        this.map.addSource(sourceId, { type: 'geojson', data: geojson });
        this.map.addLayer({
            id: layerId,
            type: 'line',
            source: sourceId,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
                'line-color': options.color || '#0a84ff',
                'line-width': options.weight || 5,
                'line-opacity': options.opacity || 1,
                'line-dasharray': options.dashArray ? options.dashArray.split(',').map(Number) : undefined
            }
        });

        if (options.onClick) {
            this.map.on('click', layerId, (e) => options.onClick(e));
            this.map.on('mouseenter', layerId, () => { this.map.getCanvas().style.cursor = 'pointer'; });
            this.map.on('mouseleave', layerId, () => { this.map.getCanvas().style.cursor = ''; });
        }

        return id;
    }

    updateLine(id, coords) {
        const sourceId = `line-src-${id}`;
        const source = this.map.getSource(sourceId);
        if (source) {
            source.setData({
                type: 'Feature',
                geometry: {
                    type: 'LineString',
                    coordinates: coords.map(c => this._toMapLibre(c))
                }
            });
        }
    }

    removeLine(id) {
        const layerId = `line-layer-${id}`;
        const sourceId = `line-src-${id}`;
        if (this.map.getLayer(layerId)) this.map.removeLayer(layerId);
        if (this.map.getSource(sourceId)) this.map.removeSource(sourceId);
    }

    setLineStyle(id, style) {
        const layerId = `line-layer-${id}`;
        if (!this.map.getLayer(layerId)) return;
        if (style.color) this.map.setPaintProperty(layerId, 'line-color', style.color);
        if (style.weight) this.map.setPaintProperty(layerId, 'line-width', style.weight);
        if (style.opacity !== undefined) this.map.setPaintProperty(layerId, 'line-opacity', style.opacity);
    }

    // ---- Polygons ----
    // Hoverable place outlines (the ~30 school places) share ONE source and 3 layers. They used to get
    // 1 source + 3 layers EACH (about 100 layers), which made phones drop frames. Other polygons
    // (dev tools, editors) keep their own layers further down.
    _sharedPolys() {
        if (this._sp) return this._sp;
        const sp = this._sp = { feats: new Map(), handlers: new Map(), hover: null, timer: 0 };
        const map = this.map, src = 'places-poly';
        const hov = ['boolean', ['feature-state', 'hover'], false];
        map.addSource(src, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'featureId' });
        map.addLayer({ id: 'places-fill', type: 'fill', source: src, paint: {
            'fill-color': ['coalesce', ['get', 'fillColor'], '#4A90E2'],
            'fill-opacity': ['case', hov, ['coalesce', ['get', 'fillOpacity'], 0.4], ['coalesce', ['get', 'restFill'], 0]] } });   // rest*: how it looks when not hovered
        map.addLayer({ id: 'places-outline', type: 'line', source: src, paint: {
            'line-color': ['coalesce', ['get', 'color'], '#4A90E2'],
            'line-width': ['coalesce', ['get', 'weight'], 2],
            'line-opacity': ['case', hov, ['coalesce', ['get', 'opacity'], 0.9], ['coalesce', ['get', 'restLine'], 0]] } });
        const setHover = (id, on) => { if (id !== null && id !== undefined) map.setFeatureState({ source: src, id }, { hover: on }); };
        // zoomOff: a shape (a building with rooms) that stops taking taps / hover from that zoom, so the rooms inside get them
        const live = f => { const h = sp.handlers.get(f.properties.featureId); return !(h && h.zoomOff && map.getZoom() >= h.zoomOff); };
        map.on('click', 'places-fill', e => {
            const f = e.features && e.features.find(live);
            const h = f && sp.handlers.get(f.properties.featureId);
            if (h && h.onClick) h.onClick(e);
        });
        map.on('mousemove', 'places-fill', e => {
            const f = e.features && e.features.find(live);
            const id = f ? f.properties.featureId : null;
            if (id === sp.hover) return;
            setHover(sp.hover, false);
            const old = sp.handlers.get(sp.hover);
            if (old && old.onMouseOut) old.onMouseOut(e);
            sp.hover = id;
            setHover(id, true);
            map.getCanvas().style.cursor = id === null ? '' : 'pointer';
            const h = sp.handlers.get(id);
            if (h && h.onMouseOver) h.onMouseOver(e);
        });
        map.on('mouseleave', 'places-fill', e => {
            setHover(sp.hover, false);
            const old = sp.handlers.get(sp.hover);
            if (old && old.onMouseOut) old.onMouseOut(e);
            sp.hover = null;
            map.getCanvas().style.cursor = '';
        });
        return sp;
    }

    // Many addPolygon calls in a row (renderPlaces) become one setData.
    _flushSharedPolys() {
        const sp = this._sp;
        if (!sp || sp.timer) return;
        sp.timer = setTimeout(() => {
            sp.timer = 0;
            const src = this.map.getSource('places-poly');
            if (src) src.setData({ type: 'FeatureCollection', features: [...sp.feats.values()] });
        }, 0);
    }

    addPolygon(id, coords, options = {}) {
        if (options.interactiveHover) {
            const sp = this._sharedPolys();
            const ring = coords.map(c => this._toMapLibre(c));
            ring.push(ring[0]);
            sp.feats.set(id, { type: 'Feature', properties: {
                featureId: id, label: options.label || '',
                fillColor: options.fillColor || options.color || '#4A90E2', fillOpacity: options.fillOpacity || 0.4,
                color: options.color || '#4A90E2', weight: options.weight || 2, opacity: options.opacity || 0.9,
                restFill: options.restFill || 0, restLine: options.restLine || 0
            }, geometry: { type: 'Polygon', coordinates: [ring] } });
            sp.handlers.set(id, options);
            this._flushSharedPolys();
            return id;
        }
        const sourceId = `poly-src-${id}`;
        const fillLayerId = `poly-fill-${id}`;
        const outlineLayerId = `poly-outline-${id}`;
        const ring = coords.map(c => this._toMapLibre(c));
        ring.push(ring[0]);

        const geojson = {
            type: 'Feature',
            properties: { 
                featureId: id,
                label: options.label || ''
            },
            geometry: { type: 'Polygon', coordinates: [ring] }
        };

        if (this.map.getSource(sourceId)) {
            this.map.getSource(sourceId).setData(geojson);
            return id;
        }

        this.map.addSource(sourceId, { 
            type: 'geojson', 
            data: geojson,
            promoteId: 'featureId' // Required for feature-state with string IDs
        });
        
        const isHoverable = !!options.interactiveHover;
        
        this.map.addLayer({
            id: fillLayerId,
            type: 'fill',
            source: sourceId,
            paint: {
                'fill-color': options.fillColor || options.color || '#4A90E2',
                'fill-opacity': isHoverable ? 
                    ['case', ['boolean', ['feature-state', 'hover'], false], (options.fillOpacity || 0.4), 0] 
                    : (options.fillOpacity || 0.4)
            }
        });
        this.map.addLayer({
            id: outlineLayerId,
            type: 'line',
            source: sourceId,
            paint: {
                'line-color': options.color || '#4A90E2',
                'line-width': options.weight || 2,
                'line-opacity': isHoverable ? 
                    ['case', ['boolean', ['feature-state', 'hover'], false], (options.opacity || 0.9), 0] 
                    : (options.opacity || 0.9)
            }
        });
        
        if (options.label) {
            this.map.addLayer({
                id: `poly-label-${id}`,
                type: 'symbol',
                source: sourceId,
                layout: {
                    'text-field': ['get', 'label'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 14,
                    'text-anchor': 'center',
                    'text-justify': 'center'
                },
                paint: {
                    'text-color': '#111111',
                    'text-halo-color': '#ffffff',
                    'text-halo-width': 1.5,
                    'text-halo-blur': 1
                }
            });
        }

        if (options.onClick) {
            this.map.on('click', fillLayerId, (e) => options.onClick(e));
        }
        
        // Always add mouse enter/leave for interactiveHover, and merge with options.onMouseOver
        this.map.on('mouseenter', fillLayerId, (e) => {
            this.map.getCanvas().style.cursor = 'pointer';
            if (isHoverable) {
                this.map.setFeatureState({ source: sourceId, id: id }, { hover: true });
            }
            if (options.onMouseOver) options.onMouseOver(e);
        });
        
        this.map.on('mouseleave', fillLayerId, (e) => {
            this.map.getCanvas().style.cursor = '';
            if (isHoverable) {
                this.map.setFeatureState({ source: sourceId, id: id }, { hover: false });
            }
            if (options.onMouseOut) options.onMouseOut(e);
        });

        return id;
    }

    updatePolygon(id, coords) {
        const sf = this._sp && this._sp.feats.get(id);
        if (sf) {
            const r = coords.map(c => this._toMapLibre(c)); r.push(r[0]);
            sf.geometry = { type: 'Polygon', coordinates: [r] };
            this._flushSharedPolys();
            return;
        }
        const sourceId = `poly-src-${id}`;
        const ring = coords.map(c => this._toMapLibre(c));
        ring.push(ring[0]);
        const source = this.map.getSource(sourceId);
        if (source) {
            source.setData({
                type: 'Feature',
                geometry: { type: 'Polygon', coordinates: [ring] }
            });
        }
    }

    removePolygon(id) {
        if (this._sp && this._sp.feats.delete(id)) { this._sp.handlers.delete(id); this._flushSharedPolys(); return; }
        [`poly-fill-${id}`, `poly-outline-${id}`, `poly-label-${id}`].forEach(layerId => {
            if (this.map.getLayer(layerId)) this.map.removeLayer(layerId);
        });
        const sourceId = `poly-src-${id}`;
        if (this.map.getSource(sourceId)) this.map.removeSource(sourceId);
    }

    setPolygonStyle(id, style) {
        const sf = this._sp && this._sp.feats.get(id);
        if (sf) {
            const pr = sf.properties;
            if (style.fillColor) pr.fillColor = style.fillColor;
            if (style.fillOpacity !== undefined) pr.fillOpacity = style.fillOpacity;
            if (style.color) pr.color = style.color;
            if (style.weight) pr.weight = style.weight;
            this._flushSharedPolys();
            return;
        }
        const fillId = `poly-fill-${id}`;
        const outlineId = `poly-outline-${id}`;
        if (style.fillColor && this.map.getLayer(fillId))
            this.map.setPaintProperty(fillId, 'fill-color', style.fillColor);
        if (style.fillOpacity !== undefined && this.map.getLayer(fillId))
            this.map.setPaintProperty(fillId, 'fill-opacity', style.fillOpacity);
        if (style.color && this.map.getLayer(outlineId))
            this.map.setPaintProperty(outlineId, 'line-color', style.color);
        if (style.weight && this.map.getLayer(outlineId))
            this.map.setPaintProperty(outlineId, 'line-width', style.weight);
    }

    // ---- Popups (standalone) ----
    showPopup(latLng, html, options = {}) {
        this.closePopup();
        this._activePopup = new maplibregl.Popup({
            closeButton: options.closeButton !== false,
            closeOnClick: options.closeOnClick !== false,
            offset: options.offset || 0,
            className: options.className || ''
        })
            .setLngLat(this._toMapLibre(latLng))
            .setHTML(html)
            .addTo(this.map);
        return this._activePopup;
    }

    closePopup() {
        if (this._activePopup) {
            this._activePopup.remove();
            this._activePopup = null;
        }
    }

    // ---- Circle (for GPS accuracy) ----
    addCircle(id, latLng, radiusMeters, options = {}) {
        // Approximate circle with 64-point polygon
        const center = this._toMapLibre(latLng);
        const points = 64;
        const coords = [];
        const km = radiusMeters / 1000;
        const lat = center[1];
        const lng = center[0];

        for (let i = 0; i <= points; i++) {
            const angle = (i / points) * 2 * Math.PI;
            const dx = km * Math.cos(angle) / (111.32 * Math.cos(lat * Math.PI / 180));
            const dy = km * Math.sin(angle) / 110.574;
            coords.push([lng + dx, lat + dy]);
        }

        const sourceId = `circle-src-${id}`;
        const layerId = `circle-layer-${id}`;

        if (this.map.getSource(sourceId)) {
            this.map.getSource(sourceId).setData({
                type: 'Feature',
                geometry: { type: 'Polygon', coordinates: [coords] }
            });
            return id;
        }

        this.map.addSource(sourceId, {
            type: 'geojson',
            data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] } }
        });
        this.map.addLayer({
            id: layerId,
            type: 'fill',
            source: sourceId,
            paint: {
                'fill-color': options.color || 'rgba(10, 132, 255, 0.15)',
                'fill-outline-color': options.outlineColor || 'rgba(10, 132, 255, 0.4)'
            }
        });
        return id;
    }

    removeCircle(id) {
        const layerId = `circle-layer-${id}`;
        const sourceId = `circle-src-${id}`;
        if (this.map.getLayer(layerId)) this.map.removeLayer(layerId);
        if (this.map.getSource(sourceId)) this.map.removeSource(sourceId);
    }

    // ---- Map Interaction ----
    enableDragging() {
        this.map.dragPan.enable();
    }

    disableDragging() {
        this.map.dragPan.disable();
    }

    // ---- Events ----
    on(event, handler) {
        this.map.on(event, handler);
    }

    off(event, handler) {
        this.map.off(event, handler);
    }

    // ---- Base Layer Switching (Google Maps Satellite + GISTDA fallback) ----

    // Bug 1 Fix: Cloudflare Worker proxy URL — routes API requests server-side so keys never reach the browser
    setWorkerUrl(url) {
        this._workerUrl = url;
        console.log('[MapEngine] Worker proxy URL set:', url);
    }

    setGoogleMapsApiKey(apiKey) {
        this._googleApiKey = apiKey;
        console.log('[MapEngine] Google Maps API key set:', apiKey ? apiKey.substring(0, 12) + '...' : 'null');
    }

    setGistdaApiKey(apiKey) {
        this._gistdaApiKey = apiKey;
        console.log('[MapEngine] GISTDA API key set:', apiKey ? apiKey.substring(0, 8) + '...' : 'null');
    }

    setSatelliteProvider(provider) {
        this._satelliteProvider = provider;
        console.log('[MapEngine] Satellite provider set to:', provider);
    }

    setMapProvider(provider) {
        this._mapProvider = provider;
        console.log('[MapEngine] Map provider set to:', provider);
    }

    // Bug 3 Fix: 2D/3D mode toggle — used by DevTools and the layer switcher
    // When disabling 3D: snap to pitch 0 AND lock pitch gestures so the user
    // cannot tilt the map back manually.
    set3DMode(enabled) {
        this._3dMode = !!enabled;
        this._applyBuildingMode();
        if (enabled) {
            // Unlock pitch gestures
            this.map.touchPitch.enable();
            this.map.dragRotate.enable();
        } else {
            // Snap flat and lock gestures
            this.map.easeTo({ pitch: 0, bearing: 0, duration: 400 });
            // Small delay so the easing doesn't fight the disable
            setTimeout(() => {
                this.map.touchPitch.disable();
                this.map.dragRotate.disable();
            }, 420);
        }
        console.log('[MapEngine] 3D mode:', this._3dMode);
    }

    is3DMode() {
        return this._3dMode;
    }

    // 3D on  -> extruded buildings (real height in metres); 3D off -> flat footprints.
    _applyBuildingMode() {
        try {
            if (!this.map.getLayer('buildings-3d')) return;
            this.map.setLayoutProperty('buildings-3d', 'visibility', this._3dMode ? 'visible' : 'none');
            this.map.setLayoutProperty('buildings-2d', 'visibility', this._3dMode ? 'none' : 'visible');
        } catch (e) { /* style still loading */ }
    }

    enterDrawingMode() {
        this._previous3dMode = this._3dMode;
        if (this._3dMode) {
            this.set3DMode(false);
        }
    }

    exitDrawingMode() {
        if (this._previous3dMode !== undefined && this._previous3dMode !== this._3dMode) {
            this.set3DMode(this._previous3dMode);
        }
        this._previous3dMode = undefined;   // only restore once, so unrelated cancels do not flip 3D back on
    }

    async _createGoogleSession(mapType = 'satellite') {
        if (mapType === 'satellite' && this._googleSessionToken) return this._googleSessionToken;
        if (mapType === 'roadmap' && this._googleRoadmapSessionToken) return this._googleRoadmapSessionToken;

        try {
            console.log(`[MapEngine] Creating Google Maps tile session for ${mapType}...`);
            let data;

            if (this._workerUrl) {
                // Bug 1 Fix: Route through Cloudflare Worker proxy — API key stays server-side
                const res = await fetch(`${this._workerUrl}/google/session?mapType=${mapType}`);
                if (!res.ok) {
                    const errText = await res.text();
                    throw new Error(`Worker session endpoint returned ${res.status}: ${errText}`);
                }
                data = await res.json();
            } else {
                // Legacy: direct API call (local dev only)
                if (!this._googleApiKey) throw new Error('No Google Maps API key or worker URL configured');
                const res = await fetch(`https://tile.googleapis.com/v1/createSession?key=${this._googleApiKey}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mapType: mapType, language: 'th', region: 'TH' })
                });
                if (!res.ok) {
                    const errText = await res.text();
                    throw new Error(`Session API returned ${res.status}: ${errText}`);
                }
                data = await res.json();
            }

            if (mapType === 'satellite') this._googleSessionToken = data.session;
            else if (mapType === 'roadmap') this._googleRoadmapSessionToken = data.session;

            console.log(`[MapEngine] Google Maps ${mapType} session created successfully`);
            return data.session;
        } catch (err) {
            console.error(`[MapEngine] Failed to create Google Maps ${mapType} session:`, err);
            this._googleSessionError = 'Google session: ' + (err && err.message ? err.message : err);
            this._lastSatError = this._googleSessionError;
            return null;
        }
    }

    async _ensureGoogleSatelliteLayer() {
        if (this._googleLayerAdded) return true;
        // Allow when using worker proxy (no local key needed)
        if (!this._googleApiKey && !this._workerUrl) {
            console.warn('[MapEngine] Cannot add Google satellite layer: no API key or worker URL set');
            return false;
        }

        const session = await this._createGoogleSession('satellite');
        if (!session) {
            console.error('[MapEngine] No session token — cannot add Google satellite layer');
            return false;
        }

        this._googleLayerAdded = true;

        // Bug 1 Fix: Use worker proxy URL when available, otherwise fall back to direct (local dev)
        const tileUrl = this._workerUrl
            ? `${this._workerUrl}/google/tiles/{z}/{x}/{y}?session=${session}`
            : `https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${session}&key=${this._googleApiKey}`;
        console.log('[MapEngine] Adding Google satellite source');

        try {
            this.map.addSource('google-satellite', {
                type: 'raster',
                tiles: [tileUrl],
                tileSize: 256,
                minzoom: 0,
                maxzoom: 22,
                attribution: '&copy; Google Maps'
            });

            const firstLayerAfterBase = this._getFirstNonBaseLayer();
            this.map.addLayer({
                id: 'google-satellite-layer',
                type: 'raster',
                source: 'google-satellite',
                minzoom: 0,
                maxzoom: 22,
                layout: { 'visibility': 'none' }
            }, firstLayerAfterBase);

            console.log('[MapEngine] Google satellite layer added successfully');

            this.map.on('error', (e) => {
                if (e.sourceId === 'google-satellite') {
                    console.error('[MapEngine] Google tile error:', e.error?.message || e);
                }
            });

            return true;
        } catch (err) {
            console.error('[MapEngine] Failed to add Google satellite layer:', err);
            this._googleLayerAdded = false;
            return false;
        }
    }

    async _ensureGoogleRoadmapLayer() {
        if (this._googleRoadmapLayerAdded) return true;
        // Allow when using worker proxy (no local key needed)
        if (!this._googleApiKey && !this._workerUrl) {
            console.warn('[MapEngine] Cannot add Google roadmap layer: no API key or worker URL set');
            return false;
        }

        const session = await this._createGoogleSession('roadmap');
        if (!session) {
            console.error('[MapEngine] No session token — cannot add Google roadmap layer');
            return false;
        }

        this._googleRoadmapLayerAdded = true;

        // Bug 1 Fix: Use worker proxy URL when available
        const tileUrl = this._workerUrl
            ? `${this._workerUrl}/google/tiles/{z}/{x}/{y}?session=${session}`
            : `https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${session}&key=${this._googleApiKey}`;
        console.log('[MapEngine] Adding Google roadmap source');

        try {
            this.map.addSource('google-roadmap', {
                type: 'raster',
                tiles: [tileUrl],
                tileSize: 256,
                minzoom: 0,
                maxzoom: 22,
                attribution: '&copy; Google Maps'
            });

            const firstLayerAfterBase = this._getFirstNonBaseLayer();
            this.map.addLayer({
                id: 'google-roadmap-layer',
                type: 'raster',
                source: 'google-roadmap',
                minzoom: 0,
                maxzoom: 22,
                layout: { 'visibility': 'none' }
            }, firstLayerAfterBase);

            console.log('[MapEngine] Google roadmap layer added successfully');

            this.map.on('error', (e) => {
                if (e.sourceId === 'google-roadmap') {
                    console.error('[MapEngine] Google tile error:', e.error?.message || e);
                }
            });

            return true;
        } catch (err) {
            console.error('[MapEngine] Failed to add Google roadmap layer:', err);
            this._googleRoadmapLayerAdded = false;
            return false;
        }
    }

    _ensureGistdaLayer() {
        if (this._gistdaLayerAdded) return true;
        // Bug 1 Fix: Allow GISTDA through worker proxy even without a local API key
        if (!this._gistdaApiKey && !this._workerUrl) return false;
        this._gistdaLayerAdded = true;

        try {
            // Use worker proxy URL when available, otherwise use direct key
            const tileUrl = this._workerUrl
                ? `${this._workerUrl}/gistda/tiles/{z}/{x}/{y}`
                : `https://basemap.sphere.gistda.or.th/tiles/thailand_images/EPSG3857/{z}/{x}/{y}.jpeg?key=${this._gistdaApiKey}`;
            this.map.addSource('gistda-satellite', {
                type: 'raster',
                tiles: [tileUrl],
                tileSize: 256,
                minzoom: 1,
                maxzoom: 19,
                attribution: '&copy; <a href="https://sphere.gistda.or.th">GISTDA</a>'
            });

            const firstLayerAfterBase = this._getFirstNonBaseLayer();
            this.map.addLayer({
                id: 'gistda-satellite-layer',
                type: 'raster',
                source: 'gistda-satellite',
                minzoom: 0,
                maxzoom: 22,
                layout: { 'visibility': 'none' }
            }, firstLayerAfterBase);

            console.log('[MapEngine] GISTDA satellite layer added as fallback');
            return true;
        } catch (err) {
            console.error('[MapEngine] Failed to add GISTDA layer:', err);
            this._gistdaLayerAdded = false;
            return false;
        }
    }

    _getFirstNonBaseLayer() {
        const layers = this.map.getStyle().layers;
        for (const layer of layers) {
            if (layer.id !== 'osm-layer' && layer.id !== 'google-satellite-layer' && layer.id !== 'gistda-satellite-layer' && layer.id !== 'google-roadmap-layer') {
                return layer.id;
            }
        }
        return undefined;
    }

    _hideSatelliteLayers() {
        if (this.map.getLayer('google-satellite-layer')) {
            this.map.setLayoutProperty('google-satellite-layer', 'visibility', 'none');
        }
        if (this.map.getLayer('gistda-satellite-layer')) {
            this.map.setLayoutProperty('gistda-satellite-layer', 'visibility', 'none');
        }
    }

    _hideMapLayers() {
        if (this.map.getLayer('osm-layer')) {
            this.map.setLayoutProperty('osm-layer', 'visibility', 'none');
        }
        if (this.map.getLayer('google-roadmap-layer')) {
            this.map.setLayoutProperty('google-roadmap-layer', 'visibility', 'none');
        }
    }

    // Safety net: if the visible satellite source never loads a tile (worker blocks this origin,
    // quota used up, offline...) go back to the normal map instead of leaving a blank screen.
    _watchSatelliteTiles() {
        const visible = ['google-satellite', 'gistda-satellite'].find(id => {
            const l = this.map.getLayer(id + '-layer');
            return l && this.map.getLayoutProperty(id + '-layer', 'visibility') === 'visible';
        });
        if (!visible) return;
        if (this._satWatch) { this.map.off('error', this._satWatch.onErr); this.map.off('sourcedata', this._satWatch.onData); clearTimeout(this._satWatch.timer); }
        const w = { errors: 0, ok: false };
        const stop = () => { this.map.off('error', w.onErr); this.map.off('sourcedata', w.onData); clearTimeout(w.timer); };
        const fail = () => {
            stop();
            console.error('[MapEngine] Satellite tiles are not loading, going back to Map view');
            this._hideSatelliteLayers();
            if (this.map.getLayer('osm-layer')) this.map.setLayoutProperty('osm-layer', 'visibility', 'visible');
            this._currentBaseLayer = 'osm';
            try { localStorage.setItem('baseMapType', 'osm'); } catch (e) {}
            if (!this._lastSatError) this._lastSatError = 'no tile arrived in 12 s (network or worker too slow)';
            if (this.onSatelliteFailed) this.onSatelliteFailed('tiles', [this._googleSessionError, this._tileError || this._lastSatError].filter(Boolean).join('\n'));
        };
        w.onErr = (e) => { if (e.sourceId === visible && !w.ok) { const er = e.error || {}; this._tileError = visible + ' tile: ' + (er.status ? 'HTTP ' + er.status + ' ' : '') + (er.message || '').replace(/\?session=[^&\s]*/, ''); this._lastSatError = this._tileError; if (++w.errors >= 3) fail(); } };
        w.onData = (e) => { if (e.sourceId === visible && e.tile && !w.ok) { w.ok = true; stop(); } };
        w.timer = setTimeout(() => { if (!w.ok) fail(); }, 12000);
        this._satWatch = w;
        this.map.on('error', w.onErr);
        this.map.on('sourcedata', w.onData);
    }

    async switchBaseLayer(layerType) {
        // layerType: 'osm' | 'satellite'
        console.log('[MapEngine] switchBaseLayer called:', layerType);

        if (layerType === 'satellite') {
            let satelliteReady = false;

            const tryGoogle = async () => {
                if (this._googleApiKey || this._workerUrl) {
                    const ready = await this._ensureGoogleSatelliteLayer();
                    if (ready) {
                        this._hideMapLayers();
                        this._hideSatelliteLayers();
                        this.map.setLayoutProperty('google-satellite-layer', 'visibility', 'visible');
                        return true;
                    }
                }
                return false;
            };

            const tryGistda = () => {
                if (this._gistdaApiKey || this._workerUrl) {
                    const ready = this._ensureGistdaLayer();
                    if (ready) {
                        this._hideMapLayers();
                        this._hideSatelliteLayers();
                        this.map.setLayoutProperty('gistda-satellite-layer', 'visibility', 'visible');
                        return true;
                    }
                }
                return false;
            };

            if (this._satelliteProvider === 'gistda') {
                satelliteReady = tryGistda();
                if (!satelliteReady) {
                    console.log('[MapEngine] Falling back to Google satellite...');
                    satelliteReady = await tryGoogle();
                }
            } else {
                // Default to Google
                satelliteReady = await tryGoogle();
                if (!satelliteReady) {
                    console.log('[MapEngine] Falling back to GISTDA satellite...');
                    satelliteReady = tryGistda();
                }
            }

            if (!satelliteReady) {
                console.error('[MapEngine] No satellite layer available. Keeping Map visible.');
                if (this.onSatelliteFailed) this.onSatelliteFailed('session', this._lastSatError);
                return;
            }
            this._watchSatelliteTiles();
        } else {
            // Default: 'osm' (Map view)
            this._hideSatelliteLayers();
            this._hideMapLayers(); // Hide both OSM and Google Roadmap first

            if (this._mapProvider === 'google' && (this._googleApiKey || this._workerUrl)) {
                const ready = await this._ensureGoogleRoadmapLayer();
                if (ready) {
                    this.map.setLayoutProperty('google-roadmap-layer', 'visibility', 'visible');
                } else {
                    console.log('[MapEngine] Google roadmap unavailable, falling back to OSM');
                    if (this.map.getLayer('osm-layer')) this.map.setLayoutProperty('osm-layer', 'visibility', 'visible');
                }
            } else {
                if (this.map.getLayer('osm-layer')) this.map.setLayoutProperty('osm-layer', 'visibility', 'visible');
            }
        }

        this._currentBaseLayer = layerType;
        localStorage.setItem('baseMapType', layerType);
    }

    getCurrentBaseLayer() {
        return this._currentBaseLayer;
    }

    // ---- Utilities ----
    static distance(lat1, lng1, lat2, lng2) {
        const R = 6371e3;
        const p1 = lat1 * Math.PI / 180;
        const p2 = lat2 * Math.PI / 180;
        const dp = (lat2 - lat1) * Math.PI / 180;
        const dl = (lng2 - lng1) * Math.PI / 180;
        const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    // Get map click coordinates as {lat, lng}
    static eventLatLng(e) {
        return { lat: e.lngLat.lat, lng: e.lngLat.lng };
    }
}

// Export
window.MapEngine = MapEngine;