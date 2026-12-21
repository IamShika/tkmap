// =================== CONFIG ===================
const APP_VERSION = 'BETA Aug1.5H';
// version identifer [release] {month Jan, Feb, Mar, Apr, May, Jun, Jul, Aug, Sep, Oct, Nov, Dec}{howmanyversionnow}{is "H"alf a month}
const CENTER = [14.085933, 100.608844];
// FLOORS is indexed by "level": index 0 = Ground floor (G, no floor-plan image), index N = Floor N.
// Pins, places, the floor pill and the walkway editor all use this same index. Navigation floor = index + 1.
const FLOORS = [
  {
    id: 'floorG',
    name: 'Ground floor',
    img: null,
    bounds: [[14.086142, 100.606071], [14.083915, 100.610199]]
  },
  {
    id: 'floor1',
    name: 'Floor 1',
    img: 'images/floor_1.png',
    bounds: [[14.086142, 100.606071], [14.083915, 100.610199]]
  },
  {
    id: 'floor2',
    name: 'Floor 2',
    img: 'images/floor_2.png',
    bounds: [[14.086142, 100.606071], [14.083915, 100.610199]]
  },
  {
    id: 'floor3',
    name: 'Floor 3',
    img: 'images/floor_3.png',
    bounds: [[14.086142, 100.606071], [14.083915, 100.610199]]
  },
  {
    id: 'floor4',
    name: 'Floor 4',
    img: 'images/floor_4.png',
    bounds: [[14.086142, 100.606071], [14.083915, 100.610199]]
  },
  {
    id: 'floor5',
    name: 'Floor 5',
    img: 'images/floor_5.png',
    bounds: [[14.086142, 100.606071], [14.083915, 100.610199]]
  },
  {
    id: 'floor6',
    name: 'Floor 6',
    img: 'images/floor_6.png',
    bounds: [[14.086142, 100.606071], [14.083915, 100.610199]]
  }
];

// Floor-label helpers: one place that turns a level index into what the person reads (G, 1, 2, 3 ...)
const FloorUtil = {
  label(level) { level = Number(level) || 0; return level === 0 ? 'G' : String(level); },
  /** updates the big floor button ("3 F", or just "G" on the Ground floor) */
  showCurrent(level) {
    const n = document.getElementById('currentFloorNum'); if (!n) return;
    n.textContent = FloorUtil.label(level);
    const f = n.parentElement && n.parentElement.querySelector('.floor-label');
    if (f) f.style.display = Number(level) === 0 ? 'none' : '';
  },
  /** "Floor 3" / "Floor G" for one level */
  one(level) { return `${t('floor')} ${FloorUtil.label(level)}`; },
  /** "อาคาร 3 · ชั้น 2" for a pin (building found from its coordinates), plain floor text otherwise */
  where(r) {
    const ft = FloorUtil.text(r.floor);
    try {
      if ((r.type === 'pin' || r.type === 'place') && r.lat != null && window.NavSystem && NavSystem.buildingAt) {
        const b = NavSystem.buildingAt({ lat: r.lat, lng: r.lng }, r.type === 'pin' ? 20 : 5);
        if (b && b.name !== r.name) return ft ? `${b.name} · ${ft}` : b.name;
      }
    } catch (e) { /* building lookup is optional */ }
    return ft;
  },
  /** Text for a place/pin/search-result floor value: a level, a list of levels, or 'all' */
  text(f, allText) {
    if (Array.isArray(f)) {
      if (f.includes('all')) return allText || 'ชั้นทั้งหมด';
      const nums = f.map(Number).filter(n => !isNaN(n)).sort((a, b) => a - b);
      return nums.length ? `${t('floor')} ${nums.map(FloorUtil.label).join(', ')}` : '';
    }
    if (f === 'all') return allText || 'ชั้นทั้งหมด';
    if (f === undefined || f === null || f === '') return '';
    return FloorUtil.one(f);
  }
};
window.FloorUtil = FloorUtil;

// =================== SEARCH CONFIG ===================
const SEARCH_MAX_RESULTS = 5; // rows shown before "See all (N)"

// Locations from JSON file
let locationsFromFile = [];

// Load locations.json
fetch('locations.json')
  .then(r => r.json())
  .then(data => {
    locationsFromFile = Array.isArray(data) ? data : (data.locations || []);
    console.log('Loaded', locationsFromFile.length, 'locations from file');
  })
  .catch(err => console.warn('locations.json not found, using pins only'));

// Initialize savedBuildings (used by search, may be populated by dev-tools)
let savedBuildings = [];

// =================== ACCESSIBILITY HELPERS ===================

// Focus trap for modal/sidebar — returns cleanup function
function trapFocus(container) {
  const focusableSelectors = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [role="button"][tabindex]';
  const focusables = container.querySelectorAll(focusableSelectors);
  if (focusables.length === 0) return null;

  const first = focusables[0];
  const last = focusables[focusables.length - 1];

  const handler = (e) => {
    if (e.key !== 'Tab') return;
    if (e.shiftKey) {
      if (document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  container.addEventListener('keydown', handler);
  first.focus();
  return () => container.removeEventListener('keydown', handler);
}

// Debounce utility
function debounce(fn, delay) {
  let timer;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

// Sanitize text for safe innerHTML usage
function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// =================== SOUND EFFECTS SYSTEM ===================
let soundEffectsEnabled = localStorage.getItem('soundEffects') !== 'false';
let soundFiles = [];
let currentSound = null;

// Load sound files from sounds/ folder
async function loadSoundFiles() {
  // List of potential sound files (you can add more)
  const soundFileNames = [
    'sound1.ogg', 'sound2.ogg', 'sound3.ogg',
    'sound4.ogg', 'sound5.ogg', 'sound6.ogg',
    'sound7.ogg', 'sound8.ogg', 'sound9.ogg',
    'sound10.ogg', 'sound11.ogg', 'sound12.ogg',
    'sound14.ogg', 'sound15.ogg', 'sound16.ogg'
  ];

  soundFiles = soundFileNames.map(name => `sounds/${name}`);
}

function playRandomSound() {
  if (!soundEffectsEnabled || currentLanguage !== 't-th') return;
  if (soundFiles.length === 0) return;

  try {
    // Stop current sound if playing
    if (currentSound) {
      currentSound.pause();
      currentSound.currentTime = 0;
    }

    // Pick random sound
    const randomIndex = Math.floor(Math.random() * soundFiles.length);
    currentSound = new Audio(soundFiles[randomIndex]);
    currentSound.volume = 0.3; // 30% volume
    currentSound.play().catch(err => {
      // Silently fail if sound doesn't exist or can't play
      console.debug('Sound play failed:', err);
    });
  } catch (err) {
    console.debug('Sound error:', err);
  }
}

// Initialize sounds
loadSoundFiles();

// =================== GLITCH SOUND SYSTEM ===================
const glitchSoundFiles = [
  'sounds/Glitch/Glitch1.mp3',
  'sounds/Glitch/Glitch2.mp3',
  'sounds/Glitch/Glitch3.mp3',
  'sounds/Glitch/Glitch4.mp3',
  'sounds/Glitch/Glitch5.mp3'
];
let currentGlitchSound = null;

function playGlitchSound() {
  // Glitch sounds play on search clear regardless of language
  // But in t-th mode, the regular sounds will play over it
  if (currentLanguage === 't-th' && soundEffectsEnabled) return; // t-th plays over it

  try {
    if (currentGlitchSound) {
      currentGlitchSound.pause();
      currentGlitchSound.currentTime = 0;
    }

    const randomIndex = Math.floor(Math.random() * glitchSoundFiles.length);
    currentGlitchSound = new Audio(glitchSoundFiles[randomIndex]);
    currentGlitchSound.volume = 0.25;
    currentGlitchSound.playbackRate = 1.5; // Make the glitch sound play faster
    currentGlitchSound.play().catch(err => {
      console.debug('Glitch sound play failed:', err);
    });
  } catch (err) {
    console.debug('Glitch sound error:', err);
  }
}

// =================== SETTINGS & TRANSLATIONS ===================
let currentLanguage = localStorage.getItem('language') || 'th';
let currentTheme = localStorage.getItem('theme') || ((window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light');
let displayMode = localStorage.getItem('displayMode') || 'auto';
let translations = {};

// Load translations
fetch('translations.json')
  .then(r => r.json())
  .then(data => {
    translations = data;
    applyTranslations();
  })
  .catch(err => console.warn('translations.json not found'));

function t(key) {
  return translations[currentLanguage]?.[key] || key;
}

function applyTranslations() {
  // Update all elements with data-translate attribute
  document.querySelectorAll('[data-translate]').forEach(el => {
    const key = el.getAttribute('data-translate');
    const translation = t(key);

    // For option elements, update textContent
    if (el.tagName === 'OPTION') {
      el.textContent = translation;
    }
    // For other elements, replace textContent
    else {
      el.textContent = translation;
    }
  });

  // aria-label + tooltip from translations (data-aria="key")
  document.querySelectorAll('[data-aria]').forEach(el => {
    const v = t(el.getAttribute('data-aria'));
    if (v && v !== el.getAttribute('data-aria')) { el.setAttribute('aria-label', v); if (el.hasAttribute('title')) el.setAttribute('title', v); }
  });
  if (typeof FloorUtil !== 'undefined' && typeof currentFloor === 'number') FloorUtil.showCurrent(currentFloor);

  // Update all translatable elements
  const searchInputEl = document.getElementById('searchInput');
  if (searchInputEl) searchInputEl.placeholder = t('searchPlaceholder');

  // Update sidebar titles
  const mainSidebarTitle = document.querySelector('#mainSidebar .sidebar-title');
  if (mainSidebarTitle) mainSidebarTitle.textContent = t('menu').toUpperCase();

  const devSidebarTitle = document.querySelector('#devSidebar .sidebar-title');
  if (devSidebarTitle) devSidebarTitle.innerHTML = '<i class="fa-solid fa-map-location-dot"></i> ' + t('devTools');

  // Update close button titles
  document.querySelectorAll('.close-btn').forEach(btn => {
    btn.title = t('close');
  });

  // Update menu items
  document.querySelectorAll('.menu-item').forEach(item => {
    const modalId = item.getAttribute('data-modal');
    const action = item.getAttribute('data-action');
    const textSpan = item.querySelector('.menu-text') || item;

    if (modalId === 'saved') textSpan.textContent = t('savedPlaces');
    if (modalId === 'about') textSpan.textContent = t('about');
    if (modalId === 'howto') textSpan.textContent = t('howto');
    if (modalId === 'settings') textSpan.textContent = t('settings');
    if (modalId === 'donate') textSpan.textContent = t('donate');
    if (action === 'feedback') textSpan.textContent = t('feedback');
  });

  // Update route creator sections
  const pathSectionHeaders = document.querySelectorAll('.path-section h4');
  if (pathSectionHeaders[0]) pathSectionHeaders[0].textContent = t('routeCreator');
  if (pathSectionHeaders[1]) pathSectionHeaders[1].textContent = t('add360Pin');

  document.querySelectorAll('.step-title').forEach((el, i) => {
    const titles = [t('nameYourRoute'), t('drawYourRoute'), t('saveYourRoute'),
    t('placePinOnMap'), t('addPinDetails'), t('savePin')];
    if (titles[i]) el.textContent = titles[i];
  });

  // Buttons
  const btnTexts = {
    'startPathBtn': 'startDrawing',
    'undoPointBtn': 'undo',
    'clearPathBtn': 'clear',
    'finishPathBtn': 'finish',
    'savePathBtn': 'saveRoute',
    'startPlacingPin': 'placePin',
    'confirmPinLocation': 'confirmLocation',
    'savePin': 'savePin',
    'cancelPin': 'cancel'
  };

  Object.entries(btnTexts).forEach(([id, key]) => {
    const btn = document.getElementById(id);
    if (btn && btn.querySelector('.btn-icon')) {
      const icon = btn.querySelector('.btn-icon').outerHTML;
      let translatedText = t(key);
      if (typeof translatedText === 'string') {
        translatedText = translatedText.replace(/^[^\w\s]+\s/, '');
      }
      btn.innerHTML = icon + ' ' + translatedText;
    }
  });

  // Update saved routes headers
  const savedRoutesHeaders = document.querySelectorAll('.saved-routes-header h4');
  if (savedRoutesHeaders[0]) savedRoutesHeaders[0].textContent = t('savedRoutes');
  if (savedRoutesHeaders[1]) savedRoutesHeaders[1].textContent = t('savedPins');

  // Update floor pill
  initFloorPill();

  // Update current floor display
  const currentFloorNum = document.getElementById('currentFloorNum');
  if (currentFloorNum) {
    FloorUtil.showCurrent(currentFloor);
  }

  // Update placeholders
  const pathName = document.getElementById('pathName');
  if (pathName) pathName.placeholder = t('routeNamePlaceholder');

  const pinName = document.getElementById('pinName');
  if (pinName) pinName.placeholder = t('locationNamePlaceholder');

  // Update path status
  const pathStatus = document.getElementById('pathStatus');
  if (pathStatus && !drawingMode) pathStatus.textContent = t('readyToDraw');

  const pinPlacingStatus = document.getElementById('pinPlacingStatus');
  if (pinPlacingStatus) pinPlacingStatus.textContent = t('readyToPlace');
}

function changeLanguage(lang) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('languageLoadingOverlay');
    const loadingText = document.getElementById('languageLoadingText');

    // Stop all currently playing sounds
    if (currentSound) {
      currentSound.pause();
      currentSound.currentTime = 0;
      currentSound = null;
    }

    if (loadingText) loadingText.textContent = t('changingLanguage');
    if (overlay) overlay.classList.add('active');

    setTimeout(() => {
      currentLanguage = lang;
      localStorage.setItem('language', lang);
      applyTranslations();

      // Dispatch language change event
      window.dispatchEvent(new Event('languagechange'));

      setTimeout(() => {
        if (overlay) overlay.classList.remove('active');

        // Play sound8 when switching TO t-th
        if (lang === 't-th' && soundEffectsEnabled) {
          if (currentSound) {
            currentSound.pause();
            currentSound.currentTime = 0;
          }
          currentSound = new Audio('sounds/sound8.ogg');
          currentSound.volume = 0.3;
          currentSound.play().catch(err => console.debug('Sound play failed:', err));
        }

        resolve();
      }, 1500);
    }, 100);
  });
}

function applyTheme(theme, persist) {
  if (theme === 'dark') {
    document.body.classList.add('dark-theme');
  } else {
    document.body.classList.remove('dark-theme');
  }
  currentTheme = theme;
  if (persist !== false) localStorage.setItem('theme', theme);     // the first automatic choice is not saved: the phone setting keeps deciding until the person picks one
}

/** Auto: a touch screen picks by its short side (phones < 600px, tablets up to 1400px long), so a tablet stays a tablet when it turns. Mouse screens go by width. */
function autoDisplay() {
  const w = window.innerWidth, h = window.innerHeight, short = Math.min(w, h);
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches && Math.max(w, h) <= 1400) return short < 600 ? 'phone' : 'tablet';
  return w <= 768 ? 'phone' : w <= 1024 ? 'tablet' : 'desktop';
}

function applyDisplayMode(mode) {
  displayMode = mode;
  localStorage.setItem('displayMode', mode);
  const shown = mode === 'auto' ? autoDisplay() : mode;
  // Tablet = the phone UI in a left column (Google Maps tablet), so it reuses every phone rule plus .gm-tablet.
  document.body.setAttribute('data-display', shown === 'tablet' ? 'phone' : shown);
  document.body.classList.toggle('gm-tablet', shown === 'tablet');
  // Wide screens show the place as a floating card with the search pill inside its top (Google Maps web); phones and upright tablets use the bottom sheet.
  document.body.classList.toggle('gm-card', shown === 'desktop' || (shown === 'tablet' && window.innerWidth > window.innerHeight));
}

// Initialize settings
applyTheme(currentTheme, false);
applyDisplayMode(displayMode);

// =================== TOAST SYSTEM ===================
const toastContainer = document.getElementById('toastContainer');

function showToast(message, type = 'info', options = {}) {
  const duration = options.duration ?? 3000;
  const t = document.createElement('div');
  t.className = `toast ${type}`;

  const msg = document.createElement('div');
  msg.className = 'message';
  msg.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.className = 'close';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.onclick = () => hideToast(t);

  t.appendChild(msg);
  t.appendChild(closeBtn);
  toastContainer.appendChild(t);

  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => hideToast(t), duration);

  return t;
}

function hideToast(el) {
  el.classList.remove('show');
  el.classList.add('hide');
  setTimeout(() => { try { el.remove(); } catch (e) { } }, 300);
}

// =================== MAP INIT (MapLibre GL JS) ===================
console.log('Initializing map with MapLibre...');

// School config loaded from data/config.json later, using defaults first
const mapEngine = new MapEngine('map', {
  center: CENTER,
  zoom: 17,
  bounds: FLOORS[0].bounds, // [[lat1,lng1],[lat2,lng2]] — fitBounds on load
  maxZoom: 21,
  minZoom: 14,
  pitch: 0,
  bearing: 0
});

// Raw MapLibre map for direct API access
const map = mapEngine.map;
window.mapEngine = mapEngine;

let currentFloor = 0;

// Load floor overlay and 3D buildings once map is ready
mapEngine._ready.then(() => {
  // Floor overlay
  const overlayBounds = {
    topLeft: FLOORS[currentFloor].bounds[0],
    topRight: [FLOORS[currentFloor].bounds[0][0], FLOORS[currentFloor].bounds[1][1]],
    bottomRight: FLOORS[currentFloor].bounds[1],
    bottomLeft: [FLOORS[currentFloor].bounds[1][0], FLOORS[currentFloor].bounds[0][1]]
  };
  mapEngine.setFloorOverlay(FLOORS[currentFloor].img, overlayBounds);

  // Load 3D buildings
  mapEngine.loadBuildings('data/buildings.geojson');

  // Load custom dev buildings so they show up and are searchable
  try {
    const customBldgs = JSON.parse(localStorage.getItem('dev_buildings') || '[]');
    customBldgs.forEach(bldg => {
      // Add to map
      mapEngine.addBuildingFromCoords(bldg.id, bldg.coords, bldg);
      // Make it searchable (search code expects labelPosition)
      bldg.labelPosition = bldg.coords[0];
      bldg.floors = bldg.floors || Math.max(1, Math.round((bldg.heightM || 12) / 3.5)); // from real height
      savedBuildings.push(bldg);
    });
  } catch (e) { }

  // Load custom dev paths so they show up
  try {
    const customPaths = JSON.parse(localStorage.getItem('dev_paths') || '[]');
    customPaths.forEach(path => {
      mapEngine.addLine('saved_path_' + path.id, path.coords, {
        color: '#0a84ff', weight: 5
      });
      // Optionally add to savedPaths if paths ever become searchable
      if (typeof savedPaths !== 'undefined') {
        savedPaths.push(path);
      }
    });
  } catch (e) { }

  console.log('Map initialized with MapLibre GL JS');
});

setTimeout(() => {
  mapEngine.resize();
}, 200);

window.addEventListener('resize', () => {
  mapEngine.resize();
  applyDisplayMode(displayMode);      // auto re-detects; a chosen tablet still flips card/sheet when turned
});

// ---- Leaflet Compat: patch map methods immediately ----
(function patchMapCompat() {
  // Store handler mappings for map.off compatibility
  const _handlerMap = new Map();

  // Wrap map.on to convert MapLibre e.lngLat → Leaflet e.latlng
  const _origOn = map.on.bind(map);
  const _origOff = map.off.bind(map);

  map.on = function (event, arg1, arg2) {
    let layerId = null;
    let handler = null;

    if (typeof arg1 === 'function') {
      handler = arg1;
    } else {
      layerId = arg1;
      handler = arg2;
    }

    if (typeof handler !== 'function') {
      return _origOn.apply(map, arguments); // fallback just in case
    }

    const wrappedHandler = (e) => {
      if (e && e.lngLat) {
        e.latlng = { lat: e.lngLat.lat, lng: e.lngLat.lng };
      }
      handler(e);
    };

    const key = event + '_' + (layerId || '') + '_' + (handler.name || '') + '_' + handler.toString().slice(0, 50);
    _handlerMap.set(key, wrappedHandler);
    handler._wrappedCompat = wrappedHandler;

    if (layerId) {
      _origOn(event, layerId, wrappedHandler);
    } else {
      _origOn(event, wrappedHandler);
    }
    return map;
  };

  map.off = function (event, arg1, arg2) {
    let layerId = null;
    let handler = null;

    if (typeof arg1 === 'function') {
      handler = arg1;
    } else {
      layerId = arg1;
      handler = arg2;
    }

    if (handler && handler._wrappedCompat) {
      if (layerId) {
        _origOff(event, layerId, handler._wrappedCompat);
      } else {
        _origOff(event, handler._wrappedCompat);
      }
    } else {
      try { _origOff.apply(map, arguments); } catch (e) { }
    }
    return map;
  };

  // map.removeLayer compat
  map.removeLayer = function (layer) {
    if (layer && typeof layer.remove === 'function') layer.remove();
  };

  // map.hasLayer compat
  map.hasLayer = function (layer) {
    return !!(layer && layer._id);
  };

  // map.closePopup compat
  map.closePopup = function () { mapEngine.closePopup(); };

  // map.fitBounds with L.latLngBounds compat
  const _origFit = map.fitBounds.bind(map);
  map.fitBounds = function (bounds, options = {}) {
    if (bounds && bounds._sw) {
      const sw = [bounds._sw.lng, bounds._sw.lat];
      const ne = [bounds._ne.lng, bounds._ne.lat];
      const pad = options.padding ? options.padding[0] || 50 : 50;
      _origFit([sw, ne], { padding: pad });
    } else if (Array.isArray(bounds)) {
      mapEngine.fitBounds(bounds, options);
    } else {
      _origFit(bounds, options);
    }
  };

  // map.panTo compat removed to prevent infinite recursion

  // map.getZoom is native to MapLibre, no patch needed
  // map.dragging compat
  map.dragging = {
    disable: () => mapEngine.disableDragging(),
    enable: () => mapEngine.enableDragging()
  };

  // map.invalidateSize compat
  map.invalidateSize = function () { mapEngine.resize(); };
})();

// =================== GLOBAL CONFIG & STATE ===================
window.onerror = function (msg, url, lineNo, columnNo, error) {
  alert('JS Error: ' + msg + '\nLine: ' + lineNo + '\nFile: ' + url);
  return false;
};

// State variables
let allPins = [];
let markers = [];
let viewerInstance = null;
let drawingMode = false;
let currentPathCoords = [];
let currentPolyline = null;
let savedPaths = [];
let drawnPathLayers = [];

// Enhanced pathmaker globals
// Enhanced pathmaker globals
let pathPointMarkers = []; // Visual markers at each waypoint

// =================== PLACES ===================
let allPlaces = [];
let placeMarkers = [];
let savedPlaces = JSON.parse(localStorage.getItem('saved_places') || '[]');

// =================== SIDEBAR LOGIC ===================
const menuToggle = document.getElementById('menuToggle');
const mainSidebar = document.getElementById('mainSidebar');
const closeMainBtn = document.getElementById('closeSidebarBtn');

window.devMode = false;
// Re-fetch config.json to populate devMode and API proxy settings
fetch('config.json')
  .then(r => {
    console.log('[Config] config.json fetch status:', r.status, r.ok ? 'OK' : 'FAILED');
    if (!r.ok) throw new Error(`config.json returned ${r.status}`);
    return r.json();
  })
  .then(cfg => {
    window.devMode = !!cfg.devMode;
    if (window.devMode) loadPSV().catch(() => {});   // dev tools use the viewer directly

    // Show 3D toggle only in dev mode
    const toggle3dEl = document.getElementById('toggle3dOption');
    if (toggle3dEl) toggle3dEl.style.display = window.devMode ? '' : 'none';

    // Cloudflare Worker proxy URL (preferred — keeps API keys server-side)
    if (cfg.workerUrl) {
      mapEngine.setWorkerUrl(cfg.workerUrl);
    // If satellite tiles never load, go back to the Map view and say so (instead of a blank map)
    mapEngine.onSatelliteFailed = (reason, detail) => {
      document.querySelectorAll('#layerSwitcherPanel .layer-option:not([data-layer="3d"])').forEach(opt => {
        const on = opt.getAttribute('data-layer') === 'osm';
        opt.classList.toggle('active', on);
        opt.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      showToast(t('satellite_failed') + (detail ? '\n(' + String(detail).slice(0, 320) + ')' : ''), 'error', { duration: 12000 });
    };
      console.log('[Config] Worker proxy URL set successfully');
    }

    // Legacy fallback: direct API keys (local dev with server.py only)
    if (cfg.gistdaApiKey) {
      mapEngine.setGistdaApiKey(cfg.gistdaApiKey);
      console.log('[Config] GISTDA API key set (direct/legacy)');
    }

    if (cfg.googleMapsApiKey) {
      mapEngine.setGoogleMapsApiKey(cfg.googleMapsApiKey);
      console.log('[Config] Google Maps API key set (direct/legacy)');
    }

    if (cfg.satelliteProvider) {
      mapEngine.setSatelliteProvider(cfg.satelliteProvider);
    }

    // User's localStorage preference overrides config.json default
    const savedProvider = localStorage.getItem('satelliteProvider');
    if (savedProvider) {
      mapEngine.setSatelliteProvider(savedProvider);
    }

    const savedMapProvider = localStorage.getItem('mapProvider');
    if (savedMapProvider) {
      mapEngine.setMapProvider(savedMapProvider);
    }

    // Restore saved base layer state
    const savedBaseLayer = localStorage.getItem('baseMapType') || 'satellite';   // first visit: satellite (falls back to Map if its tiles fail)
    if (savedBaseLayer) {
      mapEngine.switchBaseLayer(savedBaseLayer);

      // Update UI active states for layer switcher panel
      if (layerSwitcherPanel) {
        layerSwitcherPanel.querySelectorAll('.layer-option').forEach(opt => {
          opt.classList.remove('active');
          opt.setAttribute('aria-selected', 'false');
          if (opt.getAttribute('data-layer') === savedBaseLayer) {
            opt.classList.add('active');
            opt.setAttribute('aria-selected', 'true');
          }
        });
      }
    }
  })
  .catch(err => {
    console.error('[Config] Failed to load config.json:', err);
  });

function closeAllSidebars() {
  if (typeof clearDestMarker === 'function') clearDestMarker();
  if (mainSidebar) mainSidebar.classList.remove('open');
  if (mainSidebar) {
    mainSidebar.classList.remove('active');
    mainSidebar.setAttribute('aria-hidden', 'true');
    if (mainSidebar.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }
  if (menuToggle) {
    menuToggle.setAttribute('aria-expanded', 'false');
  }
  const placeSidebar = document.getElementById('placeSidebar');
  if (placeSidebar) placeSidebar.classList.remove('open');
  // Accessibility: release focus trap and restore focus
  if (window._sidebarFocusTrap) {
    window._sidebarFocusTrap();
    window._sidebarFocusTrap = null;
  }
  if (window._sidebarPreviousFocus) {
    window._sidebarPreviousFocus.focus();
    window._sidebarPreviousFocus = null;
  }
}

if (menuToggle) {
  menuToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = mainSidebar.classList.contains('open');
    closeAllSidebars();
    if (!isOpen) {
      mainSidebar.classList.add('open');
      mainSidebar.setAttribute('aria-hidden', 'false');
      menuToggle.setAttribute('aria-expanded', 'true');
      window._sidebarPreviousFocus = document.activeElement;
      window._sidebarFocusTrap = trapFocus(mainSidebar);
    }
  });
}

if (closeMainBtn) {
  closeMainBtn.addEventListener('click', () => mainSidebar.classList.remove('open'));
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeAllSidebars();
    // Close modal if open
    if (modalOverlay && modalOverlay.classList.contains('active')) {
      closeModal();
    }
    // Close floor pill if open
    const floorPillEl = document.getElementById('floorPill');
    if (floorPillEl && floorPillEl.classList.contains('expanded')) {
      floorPillEl.classList.remove('expanded');
    }
    // Close search recommendations if open
    const searchRecs = document.getElementById('searchRecommendations');
    if (searchRecs && searchRecs.classList.contains('active')) {
      searchRecs.classList.remove('active');
    }
    // Close layer switcher panel if open
    const layerPanel = document.getElementById('layerSwitcherPanel');
    if (layerPanel && layerPanel.classList.contains('open')) {
      layerPanel.classList.remove('open');
      const layerBtn = document.getElementById('layerSwitcherBtn');
      if (layerBtn) layerBtn.setAttribute('aria-expanded', 'false');
    }
  }
});

document.addEventListener('click', (e) => {
  const clickedInMain = mainSidebar && mainSidebar.contains(e.target);
  const clickedToggle = menuToggle && menuToggle.contains(e.target);

  if (!clickedInMain && !clickedToggle) {
    // Only close main sidebar, don't use closeAllSidebars() which aggressively closes placeSidebar too
    if (mainSidebar) mainSidebar.classList.remove('open');
    if (menuToggle) menuToggle.setAttribute('aria-expanded', 'false');
  }
});

// Close place sidebar when clicking empty map space
if (mapEngine && mapEngine._ready) {
  mapEngine._ready.then(() => {
    mapEngine.map.on('click', (e) => {
      const features = mapEngine.map.queryRenderedFeatures(e.point);
      const clickedPlace = features.some(f => (f.layer.id.startsWith('poly-fill-') || f.layer.id === 'places-fill'));
      if (!clickedPlace) {
        const placeSidebar = document.getElementById('placeSidebar');
        if (placeSidebar) placeSidebar.classList.remove('open');
      }
    });
  });
}

// =================== MODAL SYSTEM ===================
const modalOverlay = document.getElementById('modalOverlay');
const modalTitle = document.getElementById('modalTitle');
const modalBody = document.getElementById('modalBody');
const modalClose = document.getElementById('modalClose');

function generateSettingsHTML() {
  const showSoundToggle = currentLanguage === 't-th';

  return `
    <div style="padding: 10px 0;">
      <!-- Language Setting -->
      <div class="settings-row">
        <span class="settings-label"><b>${t('language')}</b></span>
        <select class="settings-select" id="languageSelect">
          <option value="th" ${currentLanguage === 'th' ? 'selected' : ''}>ภาษาไทย</option>
          <option value="t-th" ${currentLanguage === 't-th' ? 'selected' : ''}>ภาษาไทยเดิม</option>
          <option value="en" ${currentLanguage === 'en' ? 'selected' : ''}>English</option>
        </select>
      </div>

      ${showSoundToggle ? `
      <!-- Traditional Thai Sound Effects (only in t-th) -->
      <div class="theme-toggle-container">
        <span class="theme-toggle-label">
          <span class="material-symbols-rounded theme-icon">volume_up</span>
          <b>${t('traditionalThaiSounds')}</b>
          <span class="material-symbols-rounded info-tooltip" data-tooltip="${t('soundsTooltip')}" style="margin-left:8px;cursor:help;color:var(--accent);">help</span>
        </span>
        <div class="theme-toggle ${soundEffectsEnabled ? 'active' : ''}" id="soundEffectsToggle">
          <div class="theme-toggle-slider" style="display:flex;align-items:center;justify-content:center;">
            <span class="material-symbols-rounded">${soundEffectsEnabled ? 'volume_up' : 'volume_off'}</span>
          </div>
        </div>
      </div>
      ` : ''}

      <!-- Theme Setting -->
      <div class="theme-toggle-container">
        <span class="theme-toggle-label">
          <span class="material-symbols-rounded theme-icon">${currentTheme === 'dark' ? 'dark_mode' : 'light_mode'}</span>
          <b>${t('theme')}</b>
        </span>
        <div class="theme-toggle ${currentTheme === 'dark' ? 'active' : ''}" id="themeToggle">
          <div class="theme-toggle-slider" style="display:flex;align-items:center;justify-content:center;">
            <span class="material-symbols-rounded">${currentTheme === 'dark' ? 'dark_mode' : 'light_mode'}</span>
          </div>
        </div>
      </div>

      <!-- Display Mode Setting -->
      <div class="settings-row">
        <span class="settings-label"><b>${t('displayMode')}</b></span>
        <select class="settings-select" id="displayModeSelect">
          <option value="auto" ${displayMode === 'auto' ? 'selected' : ''}>${t('auto')}</option>
          <option value="phone" ${displayMode === 'phone' ? 'selected' : ''}>${t('phone')}</option>
          <option value="tablet" ${displayMode === 'tablet' ? 'selected' : ''}>${t('tablet')}</option>
          <option value="desktop" ${displayMode === 'desktop' ? 'selected' : ''}>${t('desktop')}</option>
        </select>
      </div>

      <details class="settings-advanced">
      <summary>${t('settings_advanced')}</summary>
      <!-- Map Provider Setting -->
      <div class="settings-row">
        <span class="settings-label"><b>${t('mapProvider')}</b></span>
        <select class="settings-select" id="mapProviderSelect">
          <option value="osm" ${(localStorage.getItem('mapProvider') || mapEngine._mapProvider || 'osm') === 'osm' ? 'selected' : ''}>${t('osm')}</option>
          <option value="google" ${(localStorage.getItem('mapProvider') || mapEngine._mapProvider || 'osm') === 'google' ? 'selected' : ''}>${t('google')}</option>
        </select>
      </div>

      <!-- Satellite Provider Setting -->
      <div class="settings-row">
        <span class="settings-label"><b>${t('satelliteProvider')}</b></span>
        <select class="settings-select" id="satelliteProviderSelect">
          <option value="google" ${(localStorage.getItem('satelliteProvider') || mapEngine._satelliteProvider || 'google') === 'google' ? 'selected' : ''}>${t('google')}</option>
          <option value="gistda" ${(localStorage.getItem('satelliteProvider') || mapEngine._satelliteProvider || 'google') === 'gistda' ? 'selected' : ''}>${t('gistda')}</option>
        </select>
      </div>
      </details>
    </div>
  `;
}

// About + How-to: text lives in translations.json (aboutInfo / howtoGuide); the markup is built here.
const escHTML = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linkRow = l => `<a class="info-row" href="${escHTML(l.href)}" target="_blank" rel="noopener"><span class="material-symbols-rounded info-row-icon" aria-hidden="true">${escHTML(l.icon || 'open_in_new')}</span><span class="info-row-text"><span class="info-row-title">${escHTML(l.t)}</span>${l.sub ? `<span class="info-row-sub">${escHTML(l.sub)}</span>` : ''}</span><span class="material-symbols-rounded info-row-go" aria-hidden="true">chevron_right</span></a>`;
function renderAbout() {
  const a = t('aboutInfo'); if (!a || typeof a !== 'object') return '';
  return `<div class="info-page"><div class="info-head"><span class="info-logo material-symbols-rounded" aria-hidden="true">map</span><div><div class="info-name">${escHTML(a.name)}</div><p class="info-lead">${escHTML(a.tagline)}</p><div class="info-meta">${escHTML(a.version)} ${escHTML(APP_VERSION)}</div></div></div>` +
    a.sections.map(sec => `<section class="info-sec"><h3 class="info-h">${escHTML(sec.h)}</h3>${sec.p ? `<p class="info-p">${escHTML(sec.p)}</p>` : ''}${(sec.links || []).map(linkRow).join('')}</section>`).join('') +
    `<p class="info-thanks">${escHTML(a.thanks)}</p></div>`;
}
function renderHowto() {
  const g = t('howtoGuide'); if (!g || typeof g !== 'object') return '';
  const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const word = touch ? g.tap : g.click;
  const fill = p => escHTML(p).replace(/{tap}/g, word).replace(/{tapl}/g, word.toLowerCase());
  return `<div class="info-page"><p class="info-lead">${escHTML(g.intro)}</p><ol class="howto-steps">` +
    g.steps.map(st => `<li class="howto-step"><span class="material-symbols-rounded howto-icon" aria-hidden="true">${escHTML(st.icon)}</span><div><h3 class="howto-h">${escHTML(st.h)}</h3><p class="info-p">${fill(st.p)}</p></div></li>`).join('') +
    `</ol><section class="info-sec"><h3 class="info-h">${escHTML(g.more_h)}</h3>` +
    g.more.map(m => `<div class="info-row is-static"><span class="material-symbols-rounded info-row-icon" aria-hidden="true">${escHTML(m.icon)}</span><span class="info-row-text"><span class="info-row-sub">${fill(m.p)}</span></span></div>`).join('') +
    `</section>` + (touch ? '' : `<section class="info-sec"><h3 class="info-h">${escHTML(g.desk_h)}</h3><ul class="info-list">${g.desk.map(d => `<li>${escHTML(d)}</li>`).join('')}</ul></section>`) + `</div>`;
}

const modalContent = {
  about: {
    get title() { return t('aboutTitle'); },
    get body() { return renderAbout(); }
  },
  howto: {
    get title() { return t('howtoTitle'); },
    get body() { return renderHowto(); }
  },
  settings: {
    get title() { return t('settings'); },
    body: generateSettingsHTML()
  },
  donate: {
    get title() { return t('donateTitle'); },
    get body() { return t('donateContent'); }
  },
  saved: {
    get title() { return t('savedPlaces'); },
    get body() { return '<div id="savedPlacesList">Loading...</div>'; }
  }
};

function openModal(modalId) {
  if (modalId && modalContent[modalId]) {
    modalTitle.textContent = modalContent[modalId].title;

    if (modalId === 'settings') {
      modalBody.innerHTML = generateSettingsHTML();

      // Attach event listeners for settings
      const languageSelect = document.getElementById('languageSelect');
      const themeToggle = document.getElementById('themeToggle');
      const displayModeSelect = document.getElementById('displayModeSelect');

      if (languageSelect) {
        languageSelect.addEventListener('change', (e) => {
          changeLanguage(e.target.value).then(() => {
            // Regenerate settings modal with new language
            modalBody.innerHTML = generateSettingsHTML();
            // Reattach listeners
            setTimeout(() => openModal('settings'), 0);
          });
        });
      }

      if (themeToggle) {
        themeToggle.addEventListener('click', () => {
          const newTheme = currentTheme === 'light' ? 'dark' : 'light';
          applyTheme(newTheme);
          themeToggle.classList.toggle('active');

          // Update icon
          const slider = themeToggle.querySelector('.theme-toggle-slider');
          const icon = themeToggle.closest('.theme-toggle-container').querySelector('.theme-icon');
          if (slider && icon) {
            slider.innerHTML = `<span class="material-symbols-rounded">${newTheme === 'dark' ? 'dark_mode' : 'light_mode'}</span>`;
            icon.innerHTML = `<span class="material-symbols-rounded">${newTheme === 'dark' ? 'dark_mode' : 'light_mode'}</span>`;
          }
        });
      }

      // Sound Effects Toggle (only in t-th mode)
      const soundEffectsToggle = document.getElementById('soundEffectsToggle');
      if (soundEffectsToggle) {
        soundEffectsToggle.addEventListener('click', () => {
          soundEffectsEnabled = !soundEffectsEnabled;
          localStorage.setItem('soundEffects', soundEffectsEnabled);
          soundEffectsToggle.classList.toggle('active');

          // Update icon
          const slider = soundEffectsToggle.querySelector('.theme-toggle-slider');
          if (slider) {
            slider.innerHTML = `<span class="material-symbols-rounded">${soundEffectsEnabled ? 'volume_up' : 'volume_off'}</span>`;
          }

          if (soundEffectsEnabled) {
            // Play sound to confirm it's on
            playRandomSound();
          } else {
            // Stop any currently playing sound
            if (currentSound) {
              currentSound.pause();
              currentSound.currentTime = 0;
              currentSound = null;
            }
          }

          showToast(soundEffectsEnabled ? t('soundOn') : t('soundOff'), 'info');
        });
      }

      // Tooltip tap handler for mobile
      const tooltips = document.querySelectorAll('.info-tooltip');
      tooltips.forEach(tooltip => {
        tooltip.addEventListener('click', (e) => {
          e.stopPropagation();
          tooltip.classList.toggle('show');
          // Hide after 3 seconds
          setTimeout(() => tooltip.classList.remove('show'), 3000);
        });
      });

      // Hide tooltips when clicking elsewhere
      document.addEventListener('click', () => {
        tooltips.forEach(t => t.classList.remove('show'));
      });

      if (displayModeSelect) {
        displayModeSelect.addEventListener('change', (e) => {
          applyDisplayMode(e.target.value);
          showToast(t('displayMode') + ': ' + t(e.target.value), 'success');
        });
      }

      // Map Provider selector
      const mapProviderSelect = document.getElementById('mapProviderSelect');
      if (mapProviderSelect) {
        mapProviderSelect.addEventListener('change', (e) => {
          const provider = e.target.value;
          localStorage.setItem('mapProvider', provider);
          mapEngine.setMapProvider(provider);

          // If map view is currently active, re-switch to apply the new provider
          if (mapEngine.getCurrentBaseLayer() === 'osm') {
            mapEngine._hideMapLayers();
            mapEngine.switchBaseLayer('osm');
          }

          showToast(t('mapProvider') + ': ' + t(provider), 'success');
        });
      }

      // Satellite Provider selector
      const satelliteProviderSelect = document.getElementById('satelliteProviderSelect');
      if (satelliteProviderSelect) {
        satelliteProviderSelect.addEventListener('change', (e) => {
          const provider = e.target.value;
          localStorage.setItem('satelliteProvider', provider);
          mapEngine.setSatelliteProvider(provider);

          // If satellite view is currently active, re-switch to apply the new provider
          if (mapEngine.getCurrentBaseLayer() === 'satellite') {
            // Reset layer state so it re-creates with the new provider
            mapEngine._hideSatelliteLayers();
            mapEngine.switchBaseLayer('satellite');
          }

          showToast(t('satelliteProvider') + ': ' + t(provider), 'success');
        });
      }
    } else if (modalId === 'saved') {
      modalBody.innerHTML = modalContent[modalId].body;
      const container = document.getElementById('savedPlacesList');
      const savedPlaces = JSON.parse(localStorage.getItem('saved_places') || '[]');
      if (savedPlaces.length === 0) {
        container.innerHTML = '<p class="info-empty">' + t('noSavedPlaces') + '</p>';
      } else {
        container.innerHTML = '';
        savedPlaces.forEach(id => {
          const place = allPlaces.find(p => p.id === id);
          if (place) {
            const item = document.createElement('div');
            item.className = 'info-row saved-row';
            item.setAttribute('role', 'button'); item.tabIndex = 0;
            const floorStr = FloorUtil.text(place.floor) || FloorUtil.one(0);
            const icon = window.GmUI ? GmUI.iconFor(place.category) : 'place';
            const hue = window.GmUI ? GmUI.hueFor(place.category) : 'var(--accent)';
            item.innerHTML = `
              <span class="gm-recent-icon" style="--hue:${hue}"><span class="material-symbols-rounded">${icon}</span></span>
              <span class="info-row-text"><span class="info-row-title">${escHTML(place.name)}</span><span class="info-row-sub">${escHTML([place.category ? t(place.category) : '', floorStr].filter(Boolean).join(' · '))}</span></span>
              <span class="material-symbols-rounded info-row-go" aria-hidden="true">chevron_right</span>
            `;
            item.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.onclick(); } };
            item.onclick = () => {
              closeModal();
              openPlaceSidebar(place);
            };
            container.appendChild(item);
          }
        });
      }
    } else {
      modalBody.innerHTML = modalContent[modalId].body;
    }

    modalOverlay.classList.add('active');
    // Accessibility: trap focus inside modal
    window._modalPreviousFocus = document.activeElement;
    window._modalFocusTrap = trapFocus(document.querySelector('.modal-content'));
  }
}

document.querySelectorAll('.menu-item').forEach(item => {
  const handleMenuAction = (e) => {
    e.stopPropagation();
    const modalId = item.getAttribute('data-modal');
    const action = item.getAttribute('data-action');

    if (action === 'feedback') {
      // Open feedback form in new tab
      window.open('https://forms.gle/o3W4wVamF4PA1AFy9', '_blank');
    } else if (modalId) {
      closeAllSidebars();          // one close gets you back to the map
      openModal(modalId);
    }
  };

  item.addEventListener('click', handleMenuAction);

  // Keyboard support: Enter and Space activate menu items
  item.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleMenuAction(e);
    }
  });
});

function closeModal() {
  if (modalOverlay) {
    // Accessibility: release focus trap and restore focus
    if (window._modalFocusTrap) {
      window._modalFocusTrap();
      window._modalFocusTrap = null;
    }
    modalOverlay.classList.add('closing');
    const onTransitionEnd = () => {
      modalOverlay.classList.remove('active', 'closing');
      modalOverlay.removeEventListener('transitionend', onTransitionEnd);
    };
    modalOverlay.addEventListener('transitionend', onTransitionEnd);
    // Fallback in case transitionend doesn't fire
    setTimeout(() => {
      modalOverlay.classList.remove('active', 'closing');
    }, 300);
    // Restore focus after close transition
    if (window._modalPreviousFocus) {
      setTimeout(() => {
        if (window._modalPreviousFocus) {
          window._modalPreviousFocus.focus();
          window._modalPreviousFocus = null;
        }
      }, 310);
    }
  }
}

if (modalClose) {
  modalClose.addEventListener('click', (e) => {
    e.stopPropagation();
    closeModal();
  });
}

if (modalOverlay) {
  modalOverlay.addEventListener('click', (e) => {
    if (e.target === modalOverlay) {
      e.stopPropagation();
      closeModal();
    }
  });
}

// =================== LOAD PINS ===================
let mainPathPolyline = null;

function loadPins() {
  // Try server API first (local dev with server.py), fall back to static file (GitHub Pages)
  fetch('/get_pins')
    .then(r => { if (!r.ok) throw new Error('API not available'); return r.json(); })
    .catch(() => fetch('data/pins.json').then(r => r.json()))
    .then(pins => {
      console.log('Loaded pins from server:', pins?.length || 0);

      (pins || []).forEach(pin => {
        if (!pin.id) {
          pin.id = `pin_${pin.name.toLowerCase().replace(/\s+/g, '_')}_${pin.lat.toFixed(5)}_${pin.lng.toFixed(5)}`;
        }
      });

      allPins = pins || [];

      // Clear existing markers
      markers.forEach(id => mapEngine.removeMarker(id));
      markers = [];

      if (mainPathPolyline) {
        mapEngine.removeLine('main-path');
        mainPathPolyline = null;
      }

      allPins.forEach(pin => {
        const pinFloor = pin.floor !== undefined ? pin.floor : 0;

        // Only draw text pins if Developer Tools are active
        if (window.devMode) {
          const markerId = mapEngine.addMarker([pin.lat, pin.lng], {
            id: `pin_marker_${pin.id}`,
            floor: pinFloor,
            className: 'custom-pin-text',
            html: `<div style="
              font-family: 'Kanit', sans-serif;
              font-weight: 600;
              font-size: 14px;
              color: #0a84ff;
              text-shadow: -1px -1px 0 #fff, 1px -1px 0 #fff, -1px 1px 0 #fff, 1px 1px 0 #fff;
              white-space: nowrap;
              transform: translate(-50%, -50%);
              cursor: pointer;
              pointer-events: auto;
            ">${pin.name}</div>`,
            popup: `<div style="text-align:center;">
              <strong>${pin.name}</strong><br>
              <button onclick='openViewer("${pin.id}")'
                      style="margin-top:10px;padding:8px 16px;background:#0a84ff;color:white;border:none;border-radius:8px;cursor:pointer;font-family:Kanit,sans-serif;">
                ดูสตรีทวิว 360°
              </button>
            </div>`,
            onClick: () => mapEngine.panTo([pin.lat, pin.lng])
          });
          markers.push(markerId);
        }
      });
      mapEngine.updateMarkerVisibility(currentFloor);
      drawStreetViewPaths();
    })
    .catch(err => {
      allPins = [];
    })
    .finally(() => {
      // Optional: do something after load
    });
}

function getPolygonCenter(coords) {
  if (!coords || coords.length === 0) return [0, 0];
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
  for (let c of coords) {
    if (c[0] < minLat) minLat = c[0];
    if (c[0] > maxLat) maxLat = c[0];
    if (c[1] < minLng) minLng = c[1];
    if (c[1] > maxLng) maxLng = c[1];
  }
  return [(minLat + maxLat) / 2, (minLng + maxLng) / 2];
}

function loadPlaces() {
  fetch('/get_places')
    .then(r => { if (!r.ok) throw new Error('API not available'); return r.json(); })
    .catch(() => fetch('data/places.json').then(r => r.json()))
    .then(places => {
      allPlaces = places || [];
      renderPlaces();
      openSharedPlace();
      setTimeout(showFloorHintOnce, 1500);
    })
    .catch(err => {
      console.log('No places data found');
      allPlaces = [];
    });
}

/** First visit: say once that GPS can't know the floor, next to the floor button. */
function showFloorHintOnce() {
  try { if (localStorage.getItem('floor_hint_seen')) return; } catch (e) { return; }
  const pill = document.getElementById('floorPill'); if (!pill) return;
  const tip = document.createElement('div');
  tip.className = 'floor-hint'; tip.setAttribute('role', 'status'); tip.textContent = t('floor_hint');
  document.body.appendChild(tip);
  const place = () => { const r = pill.getBoundingClientRect(); tip.style.top = (r.top + r.height / 2) + 'px'; tip.style.right = (window.innerWidth - r.left + 10) + 'px'; };
  place();
  const done = () => { tip.remove(); pill.removeEventListener('click', done); window.removeEventListener('resize', place); try { localStorage.setItem('floor_hint_seen', '1'); } catch (e) {} };
  pill.addEventListener('click', done);
  window.addEventListener('resize', place);
  setTimeout(done, 8000);
}

/** ?place=<id> or ?place=pin:<id> (a shared link) opens that place once the data is in. */
function openSharedPlace() {
  let id = null; try { id = new URLSearchParams(location.search).get('place'); } catch (e) {}
  if (!id) return;
  const tryOpen = (n) => {
    if (id.startsWith('pin:')) {
      const pin = allPins.find(p => String(p.id) === id.slice(4));
      if (!pin) { if (n < 20) setTimeout(() => tryOpen(n + 1), 300); return; }
      selectSearchResult({ type: 'pin', id: pin.id, name: pin.name, floor: pin.floor, lat: pin.lat, lng: pin.lng });
    } else {
      const p = allPlaces.find(x => String(x.id) === id); if (!p) return;
      const c = getPolygonCenter(p.coords);
      selectSearchResult({ type: 'place', id: p.id, name: p.name, floor: p.floor, lat: c[0], lng: c[1] });
    }
  };
  mapEngine._ready.then(() => tryOpen(0));
}

const ROOM_ZOOM = 19.2;
const ACCESSIBLE_RE = /คนพิการ|ผู้พิการ|disabled|wheelchair|accessible/i;   // these names get the wheelchair icon on the map   // room names appear at this zoom (map-engine RULE.room)
function renderPlaces() {
  // Clear old markers
  placeMarkers.forEach(m => m.remove());
  placeMarkers = [];
  const labels = [];
  // Room centres on this floor: a building holding any of them hides its name and stops taking taps when zoomed in (ROOM_ZOOM)
  const onFloor = p => Array.isArray(p.floor) ? (p.floor.includes('all') || p.floor.map(Number).includes(currentFloor)) : (p.floor === 'all' || Number(p.floor) === currentFloor);
  const roomPts = allPlaces.filter(r => r.kind === 'room' && r.coords && r.coords.length >= 3 && onFloor(r)).map(r => getPolygonCenter(r.coords));
  const inside = (pt, c) => { let o = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) if ((c[i][0] > pt[0]) !== (c[j][0] > pt[0]) && pt[1] < (c[j][1] - c[i][1]) * (pt[0] - c[i][0]) / (c[j][0] - c[i][0]) + c[i][1]) o = !o; return o; };

  allPlaces.forEach(p => {
    // Support p.floor being a single number, 'all', or an array
    const floorMatch = p.kind === 'building' || (Array.isArray(p.floor)       // a building outline shows on every floor
      ? (p.floor.includes('all') || p.floor.map(Number).includes(currentFloor))
      : (p.floor === 'all' || Number(p.floor) === currentFloor));

    if (!floorMatch || !p.coords || p.coords.length < 3) { mapEngine.removePolygon(p.id); return; }     // not on this floor: take it off the map
    const kind = p.kind || (window.NavSystem && NavSystem.isBuildingPlace(p) ? 'building' : 'place'), c = getPolygonCenter(p.coords);
    // only a real "Building N" is shortened to N on the map
    const zoomOff = kind === 'building' && roomPts.some(pt => inside(pt, p.coords)) ? ROOM_ZOOM : 0;
    labels.push({ id: p.id, lat: c[0], lng: c[1], kind, zoomOff, big: kind === 'place' && ringAreaM2(p.coords) >= 600, text: kind === 'building' ? buildingLabel(p) : p.name, short: kind === 'building' && p.number && /^(อาคาร|building)/i.test(p.name) ? String(p.number) : '', icon: ACCESSIBLE_RE.test(p.name || '') ? 'accessible' : '', onClick: () => openPlaceSidebar(p) });

    // Visibility logic
    let fillOpacity = 0;
    let strokeOpacity = 0;
    if (window.devMode) {
      fillOpacity = 0.3;
      strokeOpacity = 1;
    } else if (navigationController && navigationController.isNavigating && navigationController.currentDestinationId === p.id) {
      strokeOpacity = 1;
    }

    // Rooms keep a thin outline and faint fill so their walls read inside the building; other places stay hover-only
    const room = kind === 'room';
    // Single addPolygon call — includes label, hover, visibility, and click handler
    mapEngine.addPolygon(p.id, p.coords, {
      color: '#1a73e8',
      fillColor: '#1a73e8',
      fillOpacity: fillOpacity || 0.4,
      opacity: strokeOpacity || 0.9,
      restFill: room ? 0.07 : 0,
      restLine: Math.max(window.devMode ? 0 : strokeOpacity, room ? 0.6 : 0),   // navigation destination stays outlined
      weight: room ? 1.5 : 2,
      zoomOff,
      label: '',                                       // names are HTML labels (setLabels), not map text
      interactiveHover: true,
      onClick: (e) => {
        openPlaceSidebar(p);
      }
    });


  });
  syncBuildings();
  mapEngine.setLabels(labels);
}

/** Area of an outline [[lat,lng]..] in square metres: big open places (cafeteria, field) get their label earlier when zoomed out. */
function ringAreaM2(c) {
  const k = Math.cos(c[0][0] * Math.PI / 180) * 111320;
  let a = 0;
  for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += (p[1] - c[0][1]) * k * (q[0] - c[0][0]) * 111320 - (q[1] - c[0][1]) * k * (p[0] - c[0][0]) * 111320; }
  return Math.abs(a) / 2;
}

const buildingLabel = p => (p.number && !String(p.name).includes(p.number) ? `${p.name} ${p.number}` : p.name);

/** Buildings from places.json (kind 'building') are drawn by the buildings layer (flat + 3D). Skips the redraw when nothing changed. */
let _bldSig = '';
function syncBuildings() {
  const list = allPlaces.filter(p => p.kind === 'building' && p.coords && p.coords.length >= 3);
  const sig = JSON.stringify(list.map(p => [p.id, p.name, p.number, p.floors, p.heightM, p.color, p.coords]));
  if (sig === _bldSig) return;
  _bldSig = sig;
  mapEngine.setPlaceBuildings(list.map(p => ({
    id: p.id, coords: p.coords,
    props: Object.assign({ name: buildingLabel(p), heightM: p.heightM || (p.floors || 3) * 3.5 }, { color: p.color || '#6b4eff' })
  })));
}

// MapEngine might need a quick addPolygon/removePolygon helper since map-engine.js's native removeLine/Polygon is messy.
// Actually mapEngine.addPolygon exists. 
// For removing:
if (!mapEngine.removePolygon) {
  mapEngine.removePolygon = function (id) {
    const layerIdFill = `poly-fill-${id}`;
    const layerIdOutline = `poly-outline-${id}`;
    const sourceId = `poly-src-${id}`;
    if (this.map.getLayer(layerIdFill)) this.map.removeLayer(layerIdFill);
    if (this.map.getLayer(layerIdOutline)) this.map.removeLayer(layerIdOutline);
    if (this.map.getSource(sourceId)) this.map.removeSource(sourceId);
  }
}

function openPlaceSidebar(place) {
  closeAllSidebars(); // Helper to close others
  const sidebar = document.getElementById('placeSidebar');
  if (!sidebar) return;

  // Set content
  const titleEl = document.getElementById('placeTitle');
  titleEl.textContent = place.name;
  if (ACCESSIBLE_RE.test(place.name || '')) titleEl.insertAdjacentHTML('afterbegin', `<span class="material-symbols-rounded acc-ic" role="img" aria-label="${escHTML(t('accessible_room'))}">accessible</span>`);

  const catTrans = place.category ? (t(place.category) || place.category) : '';
  const catEl = document.getElementById('placeCategory');

  const floorDisplay = FloorUtil.text(place.floor) || `${t('floor')} G`;
  let where = place.buildingName ? `${place.buildingName} · ${floorDisplay}` : floorDisplay;
  if (place.kind === 'building') where = [place.number ? `${t('building_word')} ${place.number}` : '', place.floors ? `${place.floors} ${t('floors_word')}` : ''].filter(Boolean).join(' · ') || floorDisplay;
  else if (place.kind === 'room') {           // which building is it in?
    try { const c = getPolygonCenter(place.coords), b = window.NavSystem && NavSystem.buildingAt({ lat: c[0], lng: c[1] }, 5); if (b) where = `${b.name} · ${floorDisplay}`; } catch (e) { /* optional */ }
  }
  document.getElementById('placeLocationText').textContent = where;
  const sub = [catTrans && catTrans !== place.name ? catTrans : '', where].filter(Boolean).join(' · ');
  catEl.textContent = sub;
  catEl.parentElement.style.display = sub ? '' : 'none';
  // saving and "nearby" only make sense for places, not for a room pin
  ['placeSaveBtn', 'placeNearbyBtn'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = place.isPin ? 'none' : ''; });

  // Build image carousel
  const images = place.images || (place.image ? [place.image] : []);
  const track = document.getElementById('carouselTrack');
  const dots = document.getElementById('carouselDots');
  const counter = document.getElementById('carouselCounter');
  const prevBtn = document.getElementById('carouselPrev');
  const nextBtn = document.getElementById('carouselNext');
  const carousel = document.getElementById('placeImageCarousel');
  track.innerHTML = '';
  dots.innerHTML = '';

  // Add image slides
  images.forEach(img => {
    const slide = document.createElement('div');
    slide.className = 'carousel-slide';
    slide.style.backgroundImage = `url('images/streetview/${img}')`;
    track.appendChild(slide);
  });

  // Add 360° slide if panoramaId exists
  if (place.panoramaId) {
    const slide360 = document.createElement('div');
    slide360.className = 'carousel-slide-360';
    const viewerContainer = document.createElement('div');
    viewerContainer.style.cssText = 'width:100%;height:100%;position:relative;';
    viewerContainer.id = 'carousel360Viewer';
    slide360.appendChild(viewerContainer);

    // Overlay button to expand to full viewer
    const expandBtn = document.createElement('div');
    expandBtn.className = 'slide-360-expand';
    expandBtn.innerHTML = '<span class="material-symbols-rounded">fullscreen</span>';
    expandBtn.title = 'ขยาย 360°';
    slide360.appendChild(expandBtn);

    // Determine the panorama source
    const pin = allPins.find(p => p.id === place.panoramaId) || allPins.find(p => p.name === place.panoramaId);
    const panoSrc = pin
      ? `images/streetview/${pin.image}`
      : `images/streetview/${place.panoramaId}`;

    // Static preview: a live WebGL viewer here made phones lag (2nd GL canvas + big texture upload).
    // The real viewer opens on tap.
    viewerContainer.style.backgroundImage = `url('${panoSrc}')`;
    viewerContainer.style.backgroundSize = 'cover';
    viewerContainer.style.backgroundPosition = 'center';
    viewerContainer.style.backgroundColor = '#333';
    slide360.addEventListener('click', () => expandBtn.click());

    // Expand to full viewer on button click
    expandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sidebar.classList.remove('open');
      if (pin) {
        openViewer(place.panoramaId);
      } else {
        // Direct image — open a standalone viewer
        _openDirectPanorama(panoSrc, place.name);
      }
    });

    track.appendChild(slide360);
  }

  // No photo and no 360: no grey "No Image" box (it also needed an outside site); the card starts with the name
  carousel.classList.toggle('no-photo', images.length === 0 && !place.panoramaId);

  const totalSlides = track.children.length;
  dots.style.display = totalSlides > 1 ? '' : 'none';     // one dot for one photo says nothing
  let currentSlide = 0;

  // Build dots
  for (let i = 0; i < totalSlides; i++) {
    const dot = document.createElement('button');
    dot.className = 'carousel-dot' + (i === 0 ? ' active' : '');
    dot.addEventListener('click', () => goToSlide(i));
    dots.appendChild(dot);
  }

  // Counter
  const updateCounter = () => {
    counter.textContent = totalSlides > 1 ? `${currentSlide + 1} / ${totalSlides}` : '';
  };
  updateCounter();

  // Show/hide arrows
  const updateArrows = () => {
    prevBtn.style.display = totalSlides > 1 ? '' : 'none';
    nextBtn.style.display = totalSlides > 1 ? '' : 'none';
    // Always show controls on touch devices
    if (totalSlides > 1) carousel.classList.add('show-controls');
    else carousel.classList.remove('show-controls');
  };
  updateArrows();

  function goToSlide(idx) {
    currentSlide = idx;
    track.children[idx].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });
    dots.querySelectorAll('.carousel-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
    updateCounter();
  }

  prevBtn.onclick = () => goToSlide(currentSlide > 0 ? currentSlide - 1 : totalSlides - 1);
  nextBtn.onclick = () => goToSlide(currentSlide < totalSlides - 1 ? currentSlide + 1 : 0);

  // Sync dots on scroll (for swipe)
  track.addEventListener('scroll', () => {
    const scrollLeft = track.scrollLeft;
    const slideWidth = track.offsetWidth;
    const idx = Math.round(scrollLeft / slideWidth);
    if (idx !== currentSlide && idx >= 0 && idx < totalSlides) {
      currentSlide = idx;
      dots.querySelectorAll('.carousel-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
      updateCounter();
    }
  });

  // Populate Hours
  const hoursRow = document.getElementById('placeHoursRow');
  const hoursText = document.getElementById('placeHoursText');
  if (place.hours) {
    let text = '';
    if (typeof place.hours === 'string' && place.hours.trim() !== '') {
      text = place.hours;
    } else if (typeof place.hours === 'object') {
      const days = (place.hours.days && place.hours.days.length > 0) ? place.hours.days.join(', ') : '';
      const open = place.hours.open || '';
      const close = place.hours.close || '';

      if (days || open || close) {
        text = days;
        if (open && close) {
          text += text ? ` ${open} - ${close}` : `${open} - ${close}`;
        } else if (open) {
          text += text ? ` เปิด (Open) ${open}` : `เปิด (Open) ${open}`;
        } else if (close) {
          text += text ? ` ปิด (Close) ${close}` : `ปิด (Close) ${close}`;
        }
      }
    }

    if (text.trim() !== '') {
      hoursText.textContent = text.trim();
      hoursRow.style.display = 'flex';
    } else {
      hoursRow.style.display = 'none';
    }
  } else {
    hoursRow.style.display = 'none';
  }

  // Populate About Text
  const aboutText = document.getElementById('placeAboutText');
  aboutText.textContent = place.about || '';
  document.querySelector('.place-tabs').hidden = !(place.about && String(place.about).trim());   // one tab of real content needs no tab bar

  // Setup Tabs
  const tabs = document.querySelectorAll('.place-tab');
  const contents = document.querySelectorAll('.place-tab-content');
  tabs.forEach(tab => {
    tab.onclick = () => {
      tabs.forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); t.tabIndex = -1; });
      contents.forEach(c => c.style.display = 'none');
      tab.classList.add('active'); tab.setAttribute('aria-selected', 'true'); tab.tabIndex = 0;
      const targetId = 'placeTab' + tab.dataset.tab.charAt(0).toUpperCase() + tab.dataset.tab.slice(1);
      const targetContent = document.getElementById(targetId);
      if (targetContent) targetContent.style.display = 'block';
    };
  });
  // Reset to first tab
  if (tabs.length > 0) tabs[0].click();

  // 360 View Button
  const view360Btn = document.getElementById('placeView360Btn');
  if (place.panoramaId) {
    view360Btn.style.display = 'flex';
    view360Btn.onclick = () => {
      sidebar.classList.remove('open');
      openViewer(place.panoramaId, place.name);
    };
  } else {
    view360Btn.style.display = 'none';
  }

  // Save button
  const saveBtn = document.getElementById('placeSaveBtn');
  const updateSaveIcon = () => {
    const isSaved = savedPlaces.includes(place.id);
    saveBtn.innerHTML = `<div class="action-icon ${isSaved ? 'primary' : ''}"><span class="material-symbols-rounded">${isSaved ? 'bookmark' : 'bookmark_border'}</span></div><span>${t('pc_save')}</span>`;
  };
  updateSaveIcon();

  saveBtn.onclick = () => {
    if (savedPlaces.includes(place.id)) {
      savedPlaces = savedPlaces.filter(id => id !== place.id);
    } else {
      savedPlaces.push(place.id);
    }
    localStorage.setItem('saved_places', JSON.stringify(savedPlaces));
    updateSaveIcon();
  };

  // Share: the phone's share sheet, else copy a link that opens this place
  document.getElementById('placeShareBtn').onclick = async () => {
    const url = location.origin + location.pathname + '?place=' + encodeURIComponent(place.isPin ? 'pin:' + place.id : place.id);
    try {
      if (navigator.share) { await navigator.share({ title: place.name, url }); return; }
      await navigator.clipboard.writeText(url); showToast(t('pc_linkCopied'), 'success');
    } catch (e) { if (e && e.name !== 'AbortError') showToast(url, 'info'); }
  };
  // Nearby: other places, nearest first
  document.getElementById('placeNearbyBtn').onclick = () => {
    const c = place.center || getPolygonCenter(place.coords);
    const list = allPlaces.filter(p => p.id !== place.id && p.name && p.coords && p.kind !== 'building').map(p => {
      const pc = getPolygonCenter(p.coords);
      return { id: p.id, name: p.name, floor: p.floor !== undefined ? p.floor : 0, lat: pc[0], lng: pc[1], type: 'place', category: p.category, _d: MapEngine.distance(c[0], c[1], pc[0], pc[1]) };
    }).sort((a, b) => a._d - b._d);
    sidebar.classList.remove('open');
    searchInput.value = ''; searchInput.focus();
    if (searchEmptyState) searchEmptyState.style.display = 'none';
    (window.displaySearchResults || displaySearchResults)(list);
  };
  document.getElementById('placeSuggestEditBtn').onclick = () => window.open('https://forms.gle/o3W4wVamF4PA1AFy9', '_blank', 'noopener');

  // Nav button
  const navBtn = document.getElementById('placeNavBtn');
  navBtn.onclick = () => {
    sidebar.classList.remove('open');
    clearDestMarker();
    if (window.NavSystem && place.pinDest) {
      window.NavSystem.navigateTo(place.pinDest);
    } else if (window.NavSystem) {
      window.NavSystem.navigateTo({
        type: 'place',
        id: place.id,
        name: place.name,
        coords: place.coords,
        floor: place.floor
      });
    } else {
      showToast(t('gpsError'), 'error');
    }
  };

  // Close btn
  document.getElementById('closePlaceSidebarBtn').onclick = () => {
    sidebar.classList.remove('open');
    clearDestMarker();
  };

  // DevTools Edit Button
  const editBtn = document.getElementById('placeEditDevBtn');
  if (window.devTools && window.devTools.isVisible) {
    editBtn.style.display = 'flex';
    editBtn.onclick = () => {
      sidebar.classList.remove('open');
      window.devTools.editPlace(place.id);
    };
  } else {
    editBtn.style.display = 'none';
  }

  // Slide in
  sidebar.classList.add('open');

  // Pan map
  const center = place.center || getPolygonCenter(place.coords);
  if (window.innerWidth <= 700 && mapEngine.map && mapEngine.map.easeTo) {
    // phone: the sheet covers the lower half, so centre the place in the part of the map that stays visible
    mapEngine.map.easeTo({ center: [center[1], center[0]], padding: { bottom: Math.round(Math.min(window.innerHeight * 0.62, (document.getElementById('placeSidebar') || {}).offsetHeight || window.innerHeight * 0.5)) } , duration: 400 });
  } else {
    mapEngine.panTo([center[0], center[1]]);
  }
}
const all = allPins.map(p => [p.lat, p.lng]);
if (all.length > 1) {
  mapEngine._ready.then(() => {
    mapEngine.addLine('main-path', all, {
      color: '#0a84ff',
      weight: 6,
      onClick: (ev) => {
        const clickPos = MapEngine.eventLatLng(ev);
        let nearest = null, minD = Infinity;
        allPins.forEach(p => {
          const d = MapEngine.distance(clickPos.lat, clickPos.lng, p.lat, p.lng);
          if (d < minD) { minD = d; nearest = p; }
        });
        if (nearest) openViewer(nearest.name);
      }
    });
    mainPathPolyline = true;
  });
}

loadPins();
loadPlaces();

// getPolygonCenter is defined above (near loadPlaces) — removed duplicate here




function loadSavedPaths() {
  fetch('data/paths.json')
    .then(r => r.json())
    .then(paths => {
      if (paths && paths.length > 0) {
        paths.forEach(p => {
          const poly = L.polyline(p.coords, { color: '#0a84ff', weight: 5 }).addTo(map);

          // Click handler for 360° - find nearest panorama
          poly.on('click', (ev) => {
            if (p.panoramas && p.panoramas.length > 0) {
              // Find nearest panorama to click point
              let nearest = p.panoramas[0];
              let minDist = ev.latlng.distanceTo(L.latLng(nearest.lat, nearest.lng));

              p.panoramas.forEach(pano => {
                const dist = ev.latlng.distanceTo(L.latLng(pano.lat, pano.lng));
                if (dist < minDist) {
                  minDist = dist;
                  nearest = pano;
                }
              });

              openPanoramaViewer(nearest);
            } else {
              mapEngine.panTo(poly.getBounds().getCenter());
              showToast(`Path: ${p.name}`, 'info');
            }
          });

          // Add 360° markers along path
          if (p.panoramas && p.panoramas.length > 0) {
            p.panoramas.forEach(pano => {
              const marker = L.circleMarker([pano.lat, pano.lng], {
                radius: 6,
                fillColor: '#0a84ff',
                color: '#fff',
                weight: 2,
                fillOpacity: 0.9,
                className: 'panorama-marker'
              }).addTo(map);

              marker.bindTooltip(pano.name || '360° View', {
                direction: 'top',
                offset: [0, -8]
              });

              marker.on('click', () => {
                openPanoramaViewer(pano);
              });
            });
          }

          p.polyline = poly;
          drawnPathLayers.push(poly);
          savedPaths.push(p);
        });
      }
    })
    .catch(() => { })
    .finally(() => {
      try {
        const local = JSON.parse(localStorage.getItem('saved_paths') || '[]');
        local.forEach(p => {
          const poly = L.polyline(p.coords, { color: '#ff6b6b', weight: 5, dashArray: '10, 5' }).addTo(map);

          // Click handler for 360°
          poly.on('click', (ev) => {
            if (p.panoramas && p.panoramas.length > 0) {
              // Find nearest panorama to click point
              let nearest = p.panoramas[0];
              let minDist = ev.latlng.distanceTo(L.latLng(nearest.lat, nearest.lng));

              p.panoramas.forEach(pano => {
                const dist = ev.latlng.distanceTo(L.latLng(pano.lat, pano.lng));
                if (dist < minDist) {
                  minDist = dist;
                  nearest = pano;
                }
              });

              openPanoramaViewer(nearest);
            } else {
              mapEngine.panTo(poly.getBounds().getCenter());
              showToast(`Local: ${p.name}`, 'info');
            }
          });

          // Add 360° markers for local paths
          if (p.panoramas && p.panoramas.length > 0) {
            p.panoramas.forEach(pano => {
              const marker = L.circleMarker([pano.lat, pano.lng], {
                radius: 6,
                fillColor: '#ff6b6b',
                color: '#fff',
                weight: 2,
                fillOpacity: 0.9,
                className: 'panorama-marker'
              }).addTo(map);

              marker.bindTooltip(pano.name || '360° View', {
                direction: 'top',
                offset: [0, -8]
              });

              marker.on('click', () => {
                openPanoramaViewer(pano);
              });
            });
          }

          p.polyline = poly;
          drawnPathLayers.push(poly);
          savedPaths.push(p);
        });
      } catch (e) { }
    });
}

loadSavedPaths();

// =================== VIEWER ===================
// 360 viewer libs (three.js + Photo Sphere Viewer, ~1 MB) load on first use, not at page start.
let _psvPromise = null;
function loadPSV() {
  if (window.PhotoSphereViewer) return Promise.resolve();
  if (_psvPromise) return _psvPromise;
  const B = 'https://cdn.jsdelivr.net/npm/';
  const js = src => new Promise((ok, fail) => {
    const el = document.createElement('script');
    el.src = src; el.onload = ok; el.onerror = () => fail(new Error('load ' + src));
    document.head.appendChild(el);
  });
  ['core', 'virtual-tour-plugin', 'markers-plugin', 'plan-plugin'].forEach(n => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = B + '@photo-sphere-viewer/' + n + '@5/index.min.css';
    document.head.appendChild(l);
  });
  _psvPromise = js(B + 'three@0.160.0/build/three.min.js')
    .then(() => js(B + '@photo-sphere-viewer/core@5/index.min.js'))
    .then(() => Promise.all(['virtual-tour-plugin', 'markers-plugin', 'plan-plugin'].map(n => js(B + '@photo-sphere-viewer/' + n + '@5/index.min.js'))))
    .catch(e => { _psvPromise = null; throw e; });
  return _psvPromise;
}
// Run fn once the viewer libs are present. Returns true if the caller must stop (fn re-runs later).
function _psvGate(fn, args) {
  if (window.PhotoSphereViewer) return false;
  showToast(t('pano_loading'), 'info');
  loadPSV().then(() => fn(...args)).catch(() => showToast(t('pano_load_error'), 'error'));
  return true;
}

function _openDirectPanorama(src, name) {
  if (_psvGate(_openDirectPanorama, arguments)) return;
  const viewerOverlay = document.getElementById('viewerOverlay');
  viewerOverlay.style.display = 'flex';
  try {
    if (viewerInstance) {
      try { viewerInstance.destroy(); } catch (e) { }
      viewerInstance = null;
    }
    document.getElementById('viewer').innerHTML = '';
    showViewerLoading();
    
    // Ensure correct path
    const fullSrc = src.includes('/') ? src : `images/streetview/${src}`;

    viewerInstance = new PhotoSphereViewer.Viewer({
      lang: { loadError: t('pano_load_error') },
      container: document.getElementById('viewer'),
      panorama: fullSrc,
      caption: name || '360\u00b0 View',
      defaultZoomLvl: 0
    });
    
    viewerInstance.once('ready', () => {
      hideViewerLoading();
    });
  } catch (e) {
    hideViewerLoading();
    if (typeof showToast === 'function') showToast('Error loading 360\u00b0 view', 'error');
    console.error(e);
  }
}
const viewerOverlay = document.getElementById('viewerOverlay');
const viewerClose = document.getElementById('viewerClose');

// Show/hide loading spinner inside the viewer card
function showViewerLoading() {
  const viewerEl = document.getElementById('viewer');
  // Remove any existing spinner
  const existing = viewerEl.querySelector('.viewer-loading');
  if (existing) existing.remove();
  // Add spinner
  const loader = document.createElement('div');
  loader.className = 'viewer-loading';
  loader.innerHTML = '<div class="viewer-loading-spinner"></div><div class="viewer-loading-text">Loading 360\u00b0...</div>';
  viewerEl.appendChild(loader);
}

function hideViewerLoading() {
  const viewerEl = document.getElementById('viewer');
  const loader = viewerEl.querySelector('.viewer-loading');
  if (loader) loader.remove();
}

function drawStreetViewPaths() {
  if (!allPins || allPins.length === 0) return;

  const floorPins = allPins.filter(p => (p.floor || 0) === currentFloor && !p.local);

  if (floorPins.length === 0) {
    if (window.mapEngine && typeof window.mapEngine.addStreetViewLayer === 'function') {
      window.mapEngine.addStreetViewLayer({ type: 'FeatureCollection', features: [] }, window.openViewer);
    }
    return;
  }

  // Sort pins logically to form a continuous path
  const sortedPins = [...floorPins].sort((a, b) => {
    const numA = parseInt(a.name.replace(/\D/g, '')) || 0;
    const numB = parseInt(b.name.replace(/\D/g, '')) || 0;
    if (numA && numB) return numA - numB;
    return a.name.localeCompare(b.name);
  });

  const features = [];
  const coords = [];

  sortedPins.forEach(p => {
    coords.push([p.lng, p.lat]);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { id: p.id, name: p.name }
    });
  });

  if (coords.length > 1) {
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: {}
    });
  }

  const geojson = { type: 'FeatureCollection', features };
  if (window.mapEngine && typeof window.mapEngine.addStreetViewLayer === 'function') {
    window.mapEngine.addStreetViewLayer(geojson, (id) => window.openViewer(id));
  }
}

function openViewer(idOrName, directName = null) {
  if (_psvGate(openViewer, arguments)) return;
  // Try finding by ID first, then fallback to name
  const pin = allPins.find(p => p.id === idOrName) || allPins.find(p => p.name === idOrName);
  
  if (!pin) {
    if (idOrName && (idOrName.endsWith('.jpg') || idOrName.endsWith('.png') || idOrName.includes('/'))) {
      _openDirectPanorama(idOrName, directName || '360° View');
      return;
    }
    showToast('Pin not found', 'error');
    return;
  }

  viewerOverlay.style.display = 'flex';

  try {
    if (viewerInstance) {
      try { viewerInstance.destroy(); } catch (e) { }
      viewerInstance = null;
    }

    document.getElementById('viewer').innerHTML = '';
    showViewerLoading();
    const src = pin.local ? pin.image : 'images/streetview/' + encodeURIComponent(pin.image);

    viewerInstance = new PhotoSphereViewer.Viewer({
      lang: { loadError: t('pano_load_error') },
      container: document.getElementById('viewer'),
      plugins: [
        [PhotoSphereViewer.MarkersPlugin, {}],
        [PhotoSphereViewer.VirtualTourPlugin, {
          positionMode: 'gps',
          renderMode: '3d',
          transitionOptions: {
            rotation: false,
          }
        }]
      ]
    });

    const virtualTour = viewerInstance.getPlugin(PhotoSphereViewer.VirtualTourPlugin);

    if (pin.local) {
      virtualTour.setNodes([{
        id: pin.id,
        panorama: src,
        name: pin.name,
        caption: pin.name + ' (Local)',
        links: []
      }], pin.id);
    } else {
      // Neighbours come from the WALKWAY network (walk outwards from a photo until the next photo). Hand-set
      // `connections` in pins.json still win; the old name-number guess is only the last fallback.
      let walkLinks = null;
      try { const g = window.NavSystem && NavSystem.getGraph(); if (g && !g.incomplete && g.pinLinks) walkLinks = g.pinLinks(); } catch (e) { walkLinks = null; }
      const known = new Set(allPins.filter(p => !p.local).map(p => p.id));
      const nodes = allPins.filter(p => !p.local).map(p => {
        let links = [];
        if (p.connections && Object.keys(p.connections).length > 0) {
          links = Object.keys(p.connections).filter(id => known.has(id)).map(targetId => ({ nodeId: targetId }));
        } else if (walkLinks && walkLinks[p.id]) {
          links = walkLinks[p.id].filter(id => known.has(id)).map(targetId => ({ nodeId: targetId }));
        } else {
          // Smart sequential auto-link logic
          const sameFloorPins = allPins.filter(other => other.floor === p.floor && !other.local);

          const sortedPins = [...sameFloorPins].sort((a, b) => {
            const numA = parseInt(a.name.replace(/\D/g, '')) || 0;
            const numB = parseInt(b.name.replace(/\D/g, '')) || 0;
            if (numA && numB) return numA - numB;
            return a.name.localeCompare(b.name);
          });

          const myIndex = sortedPins.findIndex(other => other.id === p.id);
          const myNum = parseInt(p.name.replace(/\D/g, '')) || 0;

          if (myIndex !== -1) {
            if (myNum > 0) {
              // I am a numbered room, link to previous and next in sorted list
              if (myIndex > 0) links.push({ nodeId: sortedPins[myIndex - 1].id });
              if (myIndex < sortedPins.length - 1) links.push({ nodeId: sortedPins[myIndex + 1].id });

              // Also link back to any unnumbered rooms that consider ME their closest node
              const unnumberedPins = sortedPins.filter(other => (parseInt(other.name.replace(/\D/g, '')) || 0) === 0);
              unnumberedPins.forEach(unnum => {
                const numberedPins = sortedPins.filter(other => (parseInt(other.name.replace(/\D/g, '')) || 0) > 0);
                const distances = numberedPins.map(other => {
                  const dx = (other.lng - unnum.lng) * 111320 * Math.cos(unnum.lat * Math.PI / 180);
                  const dy = (other.lat - unnum.lat) * 111320;
                  return { id: other.id, dist: Math.sqrt(dx * dx + dy * dy) };
                });
                distances.sort((a, b) => a.dist - b.dist);
                if (distances.length > 0 && distances[0].id === p.id) {
                  links.push({ nodeId: unnum.id });
                }
              });
            } else {
              // I am an unnumbered room, link me to my closest geographic numbered node
              const numberedPins = sortedPins.filter(other => (parseInt(other.name.replace(/\D/g, '')) || 0) > 0);
              const distances = numberedPins.map(other => {
                const dx = (other.lng - p.lng) * 111320 * Math.cos(p.lat * Math.PI / 180);
                const dy = (other.lat - p.lat) * 111320;
                return { id: other.id, dist: Math.sqrt(dx * dx + dy * dy) };
              });
              distances.sort((a, b) => a.dist - b.dist);
              if (distances.length > 0) {
                links.push({ nodeId: distances[0].id });
              }
            }
          }
        }

        return {
          id: p.id,
          panorama: 'images/streetview/' + encodeURIComponent(p.image),
          name: p.name,
          caption: p.name,
          links: links,
          gps: [p.lng, p.lat, 0],
          sphereCorrection: { pan: p.yawOffset || 0 }
        };
      });
      virtualTour.setNodes(nodes, pin.id);
    }
    // Hide spinner when panorama is loaded and rendered
    viewerInstance.addEventListener('ready', () => {
      hideViewerLoading();
    });

    // Catch loading errors to provide a helpful message about missing physical files
    viewerInstance.addEventListener('error', (e) => {
      hideViewerLoading();
      if (!pin.image.startsWith('blob:')) {
        showToast(`Photo not found: images/streetview/${pin.image} (check it is uploaded and the name matches exactly, upper/lower case too)`, 'error');
      }
    });

  } catch (err) {
    showToast('Cannot open 360\u00b0', 'error');
    viewerOverlay.style.display = 'none';
  }
}

if (viewerClose) {
  viewerClose.addEventListener('click', () => {
    if (viewerInstance) {
      try { viewerInstance.destroy(); } catch (e) { }
      viewerInstance = null;
    }
    // Also clean up dev-tools 360\u00b0 preview viewer
    if (window._devPreviewViewer) {
      try { window._devPreviewViewer.destroy(); } catch (e) { }
      window._devPreviewViewer = null;
    }
    viewerOverlay.style.display = 'none';
  });
}

window.openViewer = openViewer;

// Open panorama viewer for path 360\u00b0 photos
function openPanoramaViewer(panorama) {
  if (_psvGate(openPanoramaViewer, arguments)) return;
  if (!panorama) {
    showToast('Panorama not found', 'error');
    return;
  }

  viewerOverlay.style.display = 'flex';

  try {
    if (viewerInstance) {
      try { viewerInstance.destroy(); } catch (e) { }
      viewerInstance = null;
    }

    document.getElementById('viewer').innerHTML = '';
    showViewerLoading();
    const src = panorama.local ? panorama.image : `images/streetview/${panorama.image}`;

    viewerInstance = new PhotoSphereViewer.Viewer({
      lang: { loadError: t('pano_load_error') },
      container: document.getElementById('viewer'),
      panorama: src,
      caption: panorama.name || '360\u00b0 View'
    });

    // Hide spinner when panorama is loaded
    viewerInstance.addEventListener('ready', () => {
      hideViewerLoading();
    });

    viewerInstance.addEventListener('error', () => {
      hideViewerLoading();
    });
  } catch (err) {
    console.error('Panorama viewer error:', err);
    showToast('Cannot open 360\u00b0', 'error');
    viewerOverlay.style.display = 'none';
  }
}

window.openPanoramaViewer = openPanoramaViewer;

// =================== SOUND EFFECTS MANAGEMENT ===================

// =================== FLOOR PILL - Unified Component ===================
const floorPill = document.getElementById('floorPill');
const floorPillCurrent = document.getElementById('floorPillCurrent');
const floorPillList = document.getElementById('floorPillList');

// Initialize floor pill - populate ALL floors with sliding indicator
function initFloorPill() {
  if (!floorPillList) return;

  floorPillList.innerHTML = '';

  // Add floating indicator (the sliding blue circle)
  const indicator = document.createElement('div');
  indicator.className = 'floor-pill-indicator';
  indicator.id = 'floorPillIndicator';
  floorPillList.appendChild(indicator);

  // Add ALL floors
  FLOORS.forEach((floor, index) => {
    const item = document.createElement('div');
    item.className = 'floor-pill-item';
    item.setAttribute('data-floor', index);
    item.innerHTML = `
      <span class="floor-num">${FloorUtil.label(index)}</span>
      ${index === 0 ? '' : '<span class="floor-label">F</span>'}
    `;
    item.onclick = (e) => {
      e.stopPropagation();
      switchFloor(index);
    };
    floorPillList.appendChild(item);
  });

  // Position indicator at current floor after a short delay (to get correct heights)
  requestAnimationFrame(() => {
    updateIndicatorPosition(currentFloor, false);
  });

  // Update the current floor display in the button
  const currentFloorNumEl = document.getElementById('currentFloorNum');
  if (currentFloorNumEl) {
    FloorUtil.showCurrent(currentFloor);
  }
}

// Track current indicator Y position
let currentIndicatorY = 0;

// Update the sliding indicator position with spring animation
function updateIndicatorPosition(floorIndex, animate = true) {
  const indicator = document.getElementById('floorPillIndicator');
  const items = document.querySelectorAll('.floor-pill-item');

  if (!indicator || !items.length || !items[floorIndex]) return;

  const targetItem = items[floorIndex];
  const listRect = floorPillList.getBoundingClientRect();
  const itemRect = targetItem.getBoundingClientRect();

  // Calculate position relative to the list
  const topOffset = itemRect.top - listRect.top;
  const newY = topOffset + (itemRect.height / 2) - 16; // 16 = half of indicator height (32px)

  if (animate && currentIndicatorY !== newY) {
    // Determine direction
    const movingDown = newY > currentIndicatorY;

    // Set CSS custom properties for animation
    indicator.style.setProperty('--from-y', `${currentIndicatorY}px`);
    indicator.style.setProperty('--to-y', `${newY}px`);

    // Remove any existing animation class
    indicator.classList.remove('moving-up', 'moving-down');

    // Force reflow to restart animation
    void indicator.offsetWidth;

    // Add appropriate animation class
    indicator.classList.add(movingDown ? 'moving-down' : 'moving-up');

    // Clean up after animation
    setTimeout(() => {
      indicator.classList.remove('moving-up', 'moving-down');
      indicator.style.transform = `translateX(-50%) translateY(${newY}px) scaleY(1) scaleX(1)`;
    }, 400);
  } else {
    // No animation, just set position
    indicator.style.transform = `translateX(-50%) translateY(${newY}px) scaleY(1) scaleX(1)`;
  }

  currentIndicatorY = newY;
}

// Switch floor with sliding animation
function switchFloor(floorIndex) {
  if (floorIndex === currentFloor) {
    // Same floor clicked, just close
    if (floorPill) floorPill.classList.remove('expanded');
    return;
  }

  // Slide indicator to new position
  updateIndicatorPosition(floorIndex, true);

  currentFloor = floorIndex;

  // Update floor wayfinding color
  updateFloorColor(floorIndex);

  // Update pin visibility based on floor
  mapEngine.updateMarkerVisibility(floorIndex);

  // Update street view paths
  drawStreetViewPaths();

  // Update overlay via MapEngine
  const overlayBounds = {
    topLeft: FLOORS[floorIndex].bounds[0],
    topRight: [FLOORS[floorIndex].bounds[0][0], FLOORS[floorIndex].bounds[1][1]],
    bottomRight: FLOORS[floorIndex].bounds[1],
    bottomLeft: [FLOORS[floorIndex].bounds[1][0], FLOORS[floorIndex].bounds[0][1]]
  };
  mapEngine.setFloorOverlay(FLOORS[floorIndex].img, overlayBounds);

  // Update current floor display
  const currentFloorNumEl = document.getElementById('currentFloorNum');
  if (currentFloorNumEl) {
    FloorUtil.showCurrent(floorIndex);
  }

  // Auto-close floor pill
  if (floorPill) {
    floorPill.classList.remove('expanded');
    floorPill.setAttribute('aria-expanded', 'false');
  }
  // Update ARIA label
  if (floorPill) {
    floorPill.setAttribute('aria-label', t('aria_floor').replace('{floor}', FloorUtil.label(floorIndex)));
  }
  // the floor button and the where-am-I chip already show the floor; a toast only when no chip is visible
  const wc = document.getElementById('whereChip');
  if (!wc || wc.hidden) showToast(FloorUtil.one(floorIndex), 'info');
}

// Floor wayfinding color — updates indicator and exposes --floor-color
function updateFloorColor(floorIndex) {
  const root = document.documentElement;
  const floorColor = getComputedStyle(root).getPropertyValue(`--floor-${floorIndex}`).trim();
  if (floorColor) {
    root.style.setProperty('--floor-color', floorColor);
  }
}

window.switchFloor = switchFloor;

// Floor pill click - toggle expand/collapse
function toggleFloorPill() {
  if (floorPill) {
    floorPill.classList.toggle('expanded');
    const isExpanded = floorPill.classList.contains('expanded');
    floorPill.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
    // Update indicator position when expanded (after animation starts)
    if (isExpanded) {
      setTimeout(() => {
        updateIndicatorPosition(currentFloor, false);
      }, 50);
    }
  }
}

function closeFloorPill() {
  if (floorPill) {
    floorPill.classList.remove('expanded');
    floorPill.setAttribute('aria-expanded', 'false');
  }
}

/** One floor up (+1) or down (-1), stopping at the top and G. */
function stepFloor(d) {
  const n = Math.max(0, Math.min(FLOORS.length - 1, currentFloor + d));
  if (n === currentFloor) { rollFloor('bump'); return; }
  rollFloor(d > 0 ? 'up' : 'down');
  switchFloor(n);
}
/** The new floor number slides in from where the finger went (up: from below, down: from above); 'bump' = already at the end. */
function rollFloor(dir) {
  const el = floorPillCurrent; if (!el) return;
  el.style.removeProperty('--drag');
  el.classList.remove('roll-up', 'roll-down', 'roll-bump');
  void el.offsetWidth;                                   // restart the animation
  el.classList.add('roll-' + dir);
  clearTimeout(rollFloor.t); rollFloor.t = setTimeout(() => el.classList.remove('roll-' + dir), 400);
}
let floorSwiped = false;
if (floorPillCurrent) {
  floorPillCurrent.addEventListener('click', (e) => {
    e.stopPropagation();
    if (floorSwiped) { floorSwiped = false; return; }   // a swipe already changed the floor
    toggleFloorPill();
  });
  // Swipe up on the floor button = floor up, swipe down = floor down (a tap still opens the list). Mouse wheel does the same.
  let sy = null, sx = 0;
  floorPillCurrent.addEventListener('pointerdown', e => { sy = e.clientY; sx = e.clientX; floorSwiped = false; });
  floorPillCurrent.addEventListener('pointermove', e => {   // the number follows the finger a little while swiping
    if (sy === null || floorPill.classList.contains('expanded')) return;
    floorPillCurrent.style.setProperty('--drag', Math.max(-12, Math.min(12, (e.clientY - sy) * 0.4)) + 'px');
  });
  floorPillCurrent.addEventListener('pointerup', e => {
    if (sy === null) return;
    const dy = e.clientY - sy, dx = e.clientX - sx; sy = null;
    if (Math.abs(dy) >= 24 && Math.abs(dy) > Math.abs(dx) && !floorPill.classList.contains('expanded')) { floorSwiped = true; stepFloor(dy < 0 ? 1 : -1); }
    else floorPillCurrent.style.removeProperty('--drag');
  });
  floorPillCurrent.addEventListener('pointercancel', () => { sy = null; floorPillCurrent.style.removeProperty('--drag'); });
  let wheelAt = 0;
  floorPillCurrent.addEventListener('wheel', e => {
    e.preventDefault();
    if (Date.now() - wheelAt < 250 || floorPill.classList.contains('expanded')) return;   // one floor per flick
    wheelAt = Date.now(); stepFloor(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
}

// Keyboard support for floor pill
if (floorPill) {
  floorPill.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFloorPill();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !floorPill.classList.contains('expanded')) {
      e.preventDefault(); stepFloor(e.key === 'ArrowUp' ? 1 : -1);
    } else if (e.key === 'Escape' && floorPill.classList.contains('expanded')) {
      e.stopPropagation();
      closeFloorPill();
    }
  });
}

// Close pill when clicking outside
document.addEventListener('click', (e) => {
  if (floorPill) {
    const clickedInPill = floorPill.contains(e.target);
    if (!clickedInPill) {
      closeFloorPill();
    }
  }
});

// Initialize floor pill
initFloorPill();
updateFloorColor(currentFloor);

// Update floor pill when language changes
window.addEventListener('languagechange', () => {
  initFloorPill();
  const currentFloorNumEl = document.getElementById('currentFloorNum');
  if (currentFloorNumEl) {
    FloorUtil.showCurrent(currentFloor);
  }
});

// =================== LAYER SWITCHER ===================
const layerSwitcherBtn = document.getElementById('layerSwitcherBtn');
const layerSwitcherPanel = document.getElementById('layerSwitcherPanel');

if (layerSwitcherBtn && layerSwitcherPanel) {
  // Toggle panel
  layerSwitcherBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = layerSwitcherPanel.classList.contains('open');
    layerSwitcherPanel.classList.toggle('open');
    layerSwitcherBtn.setAttribute('aria-expanded', !isOpen ? 'true' : 'false');
  });

  // Handle layer selection
  layerSwitcherPanel.querySelectorAll('.layer-option').forEach(option => {
    option.addEventListener('click', (e) => {
      e.stopPropagation();
      const layerType = option.getAttribute('data-layer');

      // ── 3D toggle (independent of base layer) ──
      if (layerType === '3d') {
        const is3D = mapEngine.is3DMode();
        mapEngine.set3DMode(!is3D); // handles pitch lock + gesture enable/disable

        if (!is3D) {
          // Entering 3D: tilt map
          mapEngine.map.easeTo({ pitch: 60, duration: 600 });
          option.classList.add('active');
          option.setAttribute('aria-selected', 'true');
          const lbl = document.getElementById('toggle3dLabel');
          if (lbl) lbl.textContent = '2D';
          showToast(t('view3DEnabled') || 'View: 3D', 'info');
        } else {
          // Returning to 2D: set3DMode already snaps pitch + locks gestures
          option.classList.remove('active');
          option.setAttribute('aria-selected', 'false');
          const lbl = document.getElementById('toggle3dLabel');
          if (lbl) lbl.textContent = '3D';
          showToast(t('view2DEnabled') || 'View: 2D', 'info');
        }

        // Close panel
        layerSwitcherPanel.classList.remove('open');
        layerSwitcherBtn.setAttribute('aria-expanded', 'false');
        return; // Don't touch base layer active states
      }

      // ── Base layer switch (osm / satellite) ──
      mapEngine.switchBaseLayer(layerType);

      // Update UI active states (only among non-3D options)
      layerSwitcherPanel.querySelectorAll('.layer-option:not([data-layer="3d"])').forEach(opt => {
        opt.classList.remove('active');
        opt.setAttribute('aria-selected', 'false');
      });
      option.classList.add('active');
      option.setAttribute('aria-selected', 'true');

      // Close panel after selection
      layerSwitcherPanel.classList.remove('open');
      layerSwitcherBtn.setAttribute('aria-expanded', 'false');

      // Show toast
      const layerName = layerType === 'satellite' ? 'Satellite' : 'Map';
      showToast(`Layer: ${layerName}`, 'info');
    });

    // Keyboard support
    option.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        option.click();
      }
    });
  });

  // Close panel when clicking outside
  document.addEventListener('click', (e) => {
    if (!layerSwitcherPanel.contains(e.target) && !layerSwitcherBtn.contains(e.target)) {
      layerSwitcherPanel.classList.remove('open');
      layerSwitcherBtn.setAttribute('aria-expanded', 'false');
    }
  });
}

// =================== SEARCH FUNCTIONALITY ===================
const searchInput = document.getElementById('searchInput');
const searchRecommendations = document.getElementById('searchRecommendations');
const searchEmptyState = document.getElementById('searchEmptyState');

function searchLocations(query) {
  if (!query || query.trim() === '') return [];

  query = query.toLowerCase().trim();
  let results = [];

  // Search in locations.json file
  const fileResults = locationsFromFile.filter(location => {
    // Search in name
    if (location.name.toLowerCase().includes(query)) return true;
    // Search in keywords if available
    if (location.keywords && Array.isArray(location.keywords)) {
      return location.keywords.some(keyword =>
        keyword.toLowerCase().includes(query)
      );
    }
    return false;
  });

  results = results.concat(fileResults);

  // Search in existing pins (allPins)
  if (allPins && allPins.length > 0) {
    const pinResults = allPins.filter(pin => {
      return pin.name && pin.name.toLowerCase().includes(query);
    }).map(pin => ({
      id: pin.id,
      name: pin.name,
      floor: pin.floor !== undefined ? pin.floor : 0,
      lat: pin.lat,
      lng: pin.lng,
      type: 'pin'
    }));

    results = results.concat(pinResults);
  }

  // Search in places (new feature)
  if (allPlaces && allPlaces.length > 0) {
    const placeResults = allPlaces.filter(place => {
      const matchName = (place.name && place.name.toLowerCase().includes(query)) || (place.number && String(place.number).toLowerCase() === query);
      const matchCategory = place.category && (t(place.category).toLowerCase().includes(query) || place.category.toLowerCase().includes(query));
      return matchName || matchCategory;
    }).map(place => {
      const center = getPolygonCenter(place.coords);
      return {
        id: place.id,
        name: place.name,
        floor: place.floor !== undefined ? place.floor : 0,
        lat: center[0],
        lng: center[1],
        type: 'place',
        category: place.category
      };
    });
    results = results.concat(placeResults);
  }

  // Search in buildings
  if (savedBuildings && savedBuildings.length > 0) {
    const buildingResults = savedBuildings.filter(building => {
      return building.name && building.name.toLowerCase().includes(query);
    }).map(building => ({
      name: building.name,
      lat: building.labelPosition[0],
      lng: building.labelPosition[1],
      type: 'building',
      buildingType: building.type,
      floors: building.floors
    }));

    results = results.concat(buildingResults);
  }

  // Remove duplicates: same thing (type + id); things without an id by name
  const uniqueResults = [];
  const seen = new Set();
  for (const result of results) {
    const k = result.id != null ? result.type + ':' + result.id : 'n:' + result.name;
    if (!seen.has(k)) { seen.add(k); uniqueResults.push(result); }
  }

  // Best match first: exact name, then starts with, then a word starts with, then contains, then category only. Ties: nearest to you.
  const me = searchOrigin();
  const score = r => {
    const n = String(r.name || '').toLowerCase();
    if (n === query) return 0;
    if (n.startsWith(query)) return 1;
    if (n.split(/[\s()·\-]+/).some(w => w.startsWith(query))) return 2;
    return n.includes(query) ? 3 : 4;
  };
  uniqueResults.forEach(r => { r._s = score(r); r._d = me && r.lat != null ? MapEngine.distance(me.lat, me.lng, r.lat, r.lng) : 0; });
  // With a position: exact name first, then nearest first (user wants the closest restroom, not the first in the file)
  uniqueResults.sort(me
    ? (a, b) => (a._s > 0) - (b._s > 0) || a._d - b._d || a._s - b._s
    : (a, b) => a._s - b._s || String(a.name).localeCompare(String(b.name), 'th'));
  return uniqueResults;
}

// Opens a search result (from the result list or from "recent searches"): switches floor, flies there, opens its card.
// ---- room (pin) card: same bottom sheet as places, plus a destination marker on the map
let destMarkerId = null;
function clearDestMarker() {
  if (destMarkerId) { try { mapEngine.removeMarker(destMarkerId); } catch (e) {} destMarkerId = null; }
  // the phone bottom sheet no longer covers the map: give the map its full height back
  try { const m = mapEngine.map; if (m && m.getPadding && m.getPadding().bottom) m.easeTo({ padding: { bottom: 0 }, duration: 250 }); } catch (e) {}
}
function openPinCard(pin) {
  const b = window.NavSystem && window.NavSystem.buildingAt ? window.NavSystem.buildingAt({ lat: pin.lat, lng: pin.lng }) : null;
  openPlaceSidebar({
    id: pin.id, name: pin.name, category: '', floor: pin.floor, center: [pin.lat, pin.lng],
    panoramaId: pin.image ? pin.id : null, images: [], about: '', isPin: true, buildingName: b ? b.name : '',
    pinDest: { type: 'pin', id: pin.id, name: pin.name, lat: pin.lat, lng: pin.lng, floor: pin.floor }
  });
  clearDestMarker();
  destMarkerId = mapEngine.addMarker([pin.lat, pin.lng], {
    id: 'search_dest_marker', floor: pin.floor !== undefined ? pin.floor : 0, className: 'dest-marker',
    html: '<span class="material-symbols-rounded dest-marker-pin">location_on</span>'
  });
}

function selectSearchResult(result) {
  playRandomSound(); // Play sound on click
  // For buildings, just zoom to location
  if (result.type === 'building') {
    mapEngine.setView([result.lat, result.lng], 19, { animate: true });
  } else {
    // For regular locations, switch floor if needed
    let targetFloor = result.floor;
    if (Array.isArray(targetFloor)) {
      const nums = targetFloor.map(Number).filter(n => !isNaN(n));
      targetFloor = (targetFloor.includes('all') || nums.includes(currentFloor) || !nums.length) ? currentFloor : nums[0];
    } else if (targetFloor === 'all' || targetFloor === undefined || targetFloor === null || isNaN(Number(targetFloor))) {
      targetFloor = currentFloor;
    } else targetFloor = Number(targetFloor);
    if (targetFloor !== currentFloor && targetFloor >= 0 && targetFloor < FLOORS.length) {
      window.__floorSource = 'search';   // not the person saying "I am on this floor"
      switchFloor(targetFloor);
      window.__floorSource = null;
    }
    mapEngine.setView([result.lat, result.lng], 19, { animate: true });

    if (result.type === 'pin' && result.id) {
      // A room is the reason this app exists: always drop a pin and open its card (name, building, floor, 360 photo, directions)
      const pin = allPins.find(p => p.id === result.id);
      if (pin) setTimeout(() => openPinCard(pin), 100);
    } else if (result.type === 'place' && result.id) {
      const p = allPlaces.find(x => x.id === result.id);
      if (p) openPlaceSidebar(p);
    }
  }

  // Close search dropdown
  searchRecommendations.classList.remove('active');
  clearResultDots();
  searchInput.value = '';
  if (searchEmptyState) searchEmptyState.style.display = 'none';
  if (searchInput.blur) searchInput.blur();

  if (result.type === 'building') showToast(`${t('searchResults')}: ${result.name}`, 'success');
}

// Every match gets a small dot on the map while the list is open (tap a chip -> see where all restrooms are)
let resultDotIds = [];
function clearResultDots() { resultDotIds.forEach(id => { try { mapEngine.removeMarker(id); } catch (e) {} }); resultDotIds = []; }
window.clearResultDots = clearResultDots;
function showResultDots(results) {
  clearResultDots();
  if (results.length < 2) return;
  results.forEach((r, i) => {
    if (r.lat == null || r.type === 'building') return;
    const f = Array.isArray(r.floor) ? (r.floor.map(Number).find(n => !isNaN(n)) ?? currentFloor) : (isNaN(Number(r.floor)) ? currentFloor : Number(r.floor));
    resultDotIds.push(mapEngine.addMarker([r.lat, r.lng], { id: 'result_dot_' + i, floor: f, className: 'result-dot-marker', html: '<span class="result-dot" style="--hue:' + (window.GmUI ? GmUI.hueFor(r.category) : 'var(--h-red)') + '"></span>', onClick: () => selectSearchResult(r) }));
  });
}
let searchShowAll = false;
function displaySearchResults(results) {
  if (!searchRecommendations) return;

  searchRecommendations.innerHTML = '';
  showResultDots(results);
  const allResults = results;
  if (!searchShowAll) results = results.slice(0, SEARCH_MAX_RESULTS);

  if (results.length === 0) {
    // Show "Not found" message
    const notFoundDiv = document.createElement('div');
    notFoundDiv.className = 'search-result-item not-found';
    notFoundDiv.innerHTML = '';
    const nfTitle = document.createElement('div'); nfTitle.textContent = t('notFound');
    const nfHelp = document.createElement('div'); nfHelp.className = 'not-found-help'; nfHelp.textContent = t('search_noResultsHelp');
    notFoundDiv.append(nfTitle, nfHelp);
    searchRecommendations.appendChild(notFoundDiv);
  } else {
    // Show results
    results.forEach(result => {
      const resultDiv = document.createElement('div');
      resultDiv.className = 'search-result-item';

      // Determine icon and info text based on type
      const { icon: iconName, sub: infoText } = resultLook(result);
      const hue = window.GmUI ? window.GmUI.hueFor(result.type === 'building' ? 'building' : result.category) : 'var(--h-red)';
      const acc = ACCESSIBLE_RE.test(result.name || '') ? `<span class="material-symbols-rounded acc-ic" role="img" aria-label="${escHTML(t('accessible_room'))}">accessible</span>` : '';
      resultDiv.innerHTML = `
        <span class="gm-recent-icon" style="--hue:${hue}"><span class="material-symbols-rounded">${iconName}</span></span>
        <span class="gm-recent-text"><span class="gm-recent-title">${acc}${escHTML(result.name)}</span>${infoText ? `<span class="gm-recent-subtitle">${escHTML(infoText)}</span>` : ''}</span>
      `;

      resultDiv.addEventListener('click', () => {
        if (window.SearchHistory) window.SearchHistory.add(result);
        selectSearchResult(result);
      });

      searchRecommendations.appendChild(resultDiv);
    });
    if (allResults.length > SEARCH_MAX_RESULTS) {
      const more = document.createElement('button');
      more.type = 'button'; more.className = 'search-see-all';
      more.textContent = searchShowAll ? t('search_seeLess') : t('search_seeAll').replace('{n}', allResults.length);
      more.addEventListener('mousedown', e => e.preventDefault());     // keep the keyboard open on phones
      more.addEventListener('click', e => { e.stopPropagation(); searchShowAll = !searchShowAll; (window.displaySearchResults || displaySearchResults)(allResults); });
      searchRecommendations.appendChild(more);
    }
  }

  searchRecommendations.classList.add('active');
}
/** Where "nearest" is measured from: the live GPS dot, else a quiet one-off fix (only if location is already allowed; never prompts). */
let _searchFix = null;
function searchOrigin() {
  const live = window.NavSystem && NavSystem.tracker && NavSystem.tracker.pos;
  if (live) return live;
  return _searchFix && Date.now() - _searchFix.t < 120000 ? _searchFix : null;
}
function refreshSearchFix() {
  if (searchOrigin() || !navigator.geolocation || !navigator.permissions) return;
  navigator.permissions.query({ name: 'geolocation' }).then(st => {
    if (st.state !== 'granted') return;
    navigator.geolocation.getCurrentPosition(p => {
      _searchFix = { lat: p.coords.latitude, lng: p.coords.longitude, t: Date.now() };
      const q = searchInput && searchInput.value.trim();
      if (q) searchInput.dispatchEvent(new Event('input', { bubbles: true }));   // re-rank what is on screen
    }, () => {}, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  }).catch(() => {});
}
const distText = d => d < 1000 ? `${Math.round(d / 5) * 5} ${t('unit_m')}` : `${(d / 1000).toFixed(1)} ${t('unit_km')}`;

/** Icon + "category · building · floor" for a search row (search-history.js uses the same). */
function resultLook(r) {
  if (r.type === 'building') return { icon: 'apartment', sub: [r.buildingType, r.floors ? `${r.floors} ${t('floors_word')}` : ''].filter(Boolean).join(' · ') };
  const icon = r.type === 'pin' ? 'meeting_room' : (window.GmUI ? GmUI.iconFor(r.category) : 'location_on');
  return { icon, sub: [r._d > 0 ? distText(r._d) : '', r.category ? t(r.category) : '', r.floor !== undefined ? FloorUtil.where(r) : ''].filter(Boolean).join(' · ') };
}
window.resultLook = resultLook;
window.displaySearchResults = displaySearchResults;

if (searchInput) {
  const searchClear = document.getElementById('searchClear');

  // Update clear button visibility
  const updateClearButton = () => {
    if (searchClear) {
      if (searchInput.value.length > 0) {
        searchClear.classList.add('visible');
      } else {
        searchClear.classList.remove('visible');
      }
    }
  };

  const debouncedSearch = debounce((query) => {
    if (query.trim() === '') {
      searchRecommendations.classList.remove('active');
      searchInput.setAttribute('aria-expanded', 'false');
      if (searchEmptyState) searchEmptyState.style.display = 'block';
      return;
    }

    if (searchEmptyState) searchEmptyState.style.display = 'none';
    searchShowAll = false;
    const results = searchLocations(query);
    (window.displaySearchResults || displaySearchResults)(results);
    searchInput.setAttribute('aria-expanded', searchRecommendations.classList.contains('active') ? 'true' : 'false');
  }, 200);

  searchInput.addEventListener('input', (e) => {
    updateClearButton();
    if (e.target.value.trim() === '') {
      searchRecommendations.classList.remove('active');
      clearResultDots();
      if (searchEmptyState) searchEmptyState.style.display = 'block';
    } else {
      if (searchEmptyState) searchEmptyState.style.display = 'none';
    }
    debouncedSearch(e.target.value);
  });

  // Digital glitch particle effect
  const createSnapEffect = (text) => {
    const container = searchInput.parentElement;
    const inputStyle = getComputedStyle(searchInput);
    const paddingLeft = parseFloat(inputStyle.paddingLeft) || 0;
    const inputOffset = searchInput.offsetLeft || 0;
    const startX = inputOffset + paddingLeft;
    const fontSize = parseFloat(inputStyle.fontSize);

    // Calculate accurate text width using a temporary element
    const tempSpan = document.createElement('span');
    tempSpan.style.font = inputStyle.font;
    tempSpan.style.fontSize = inputStyle.fontSize;
    tempSpan.style.fontFamily = inputStyle.fontFamily;
    tempSpan.style.fontWeight = inputStyle.fontWeight;
    tempSpan.style.letterSpacing = inputStyle.letterSpacing;
    tempSpan.style.visibility = 'hidden';
    tempSpan.style.position = 'absolute';
    tempSpan.textContent = text;
    document.body.appendChild(tempSpan);
    const measuredTextWidth = tempSpan.offsetWidth;
    document.body.removeChild(tempSpan);

    // Constrain width to not overflow the search input
    const paddingRight = parseFloat(inputStyle.paddingRight);
    const maxWidth = searchInput.offsetWidth - paddingLeft - paddingRight - 10; // 10px buffer
    const textWidth = Math.min(measuredTextWidth, maxWidth);

    // Updated color palette for a "data deletion" vibe
    const glitchColors = [
      '#FF3131',
      '#00F5FF',
      '#FFFFFF',
      '#8c00ff',
      '#1a1a1b',
      '#ff2d55',
      '#FF5C5C'
    ];

    // Create red neon rectangle that "eats" the text first
    const wipeRect = document.createElement('div');
    wipeRect.className = 'text-wipe-rect';
    wipeRect.style.left = `${startX}px`;
    wipeRect.style.top = '8px';
    wipeRect.style.width = `${textWidth}px`;
    wipeRect.style.height = `${searchInput.offsetHeight - 16}px`;
    container.appendChild(wipeRect);

    // Remove rectangle after brief moment and spawn particles
    setTimeout(() => {
      wipeRect.remove();
    }, 150);

    // Create particles based on text length (spawn where text is) - delayed to happen after wipe
    const particleCount = Math.min(text.length * 3, 45);

    setTimeout(() => {
      for (let i = 0; i < particleCount; i++) {
        const particle = document.createElement('span');
        particle.className = 'search-particle';

        // Random square size (2-8px)
        const size = 2 + Math.random() * 8;
        particle.style.setProperty('--size', `${size}px`);

        // Random starting color (so not all green at once)
        const startColor = glitchColors[Math.floor(Math.random() * glitchColors.length)];
        particle.style.setProperty('--start-color', startColor);

        // Position only within text area
        const xPos = startX + Math.random() * textWidth;
        particle.style.left = `${xPos}px`;
        particle.style.top = `${10 + Math.random() * 20}px`; // Centered vertically

        // Random animation values - scatter outward
        const tx = (Math.random() - 0.5) * 110;
        const ty = (Math.random() - 0.5) * 25;
        const delay = Math.random() * 0.2; // Staggered start

        particle.style.setProperty('--tx', `${tx}px`);
        particle.style.setProperty('--ty', `${ty}px`);
        //particle.style.animationDelay = `${delay}s`;                //delay of particle before moving

        // Randomly assign one of 5 color cycling animations for variety
        const colorAnimIndex = Math.floor(Math.random() * 5) + 1;
        particle.style.setProperty('--start-color', colorAnimIndex > 3 ? 'var(--accent)' : 'var(--muted)');   // calm: theme colours, no neon cycling
        particle.style.animationName = 'glitchMove';
        particle.style.animationDuration = '0.7s';
        particle.style.animationTimingFunction = 'linear';
        particle.style.animationFillMode = 'forwards';

        container.appendChild(particle);

        // Remove particle after animation (match 0.9s animation + buffer)
        setTimeout(() => particle.remove(), 1100);
      }
    }, 150); // Delay particle spawn to match wipe rectangle disappearance


  };

  // Clear button click handler
  if (searchClear) {
    searchClear.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Place card open (wide screens): the × in the search pill closes the card, like Google Maps
      const ps = document.getElementById('placeSidebar');
      if (!searchInput.value && ps && ps.classList.contains('open') && document.body.classList.contains('gm-card')) {
        document.getElementById('closePlaceSidebarBtn').click(); return;
      }

      // Create snap effect before clearing + play glitch sound
      if (searchInput.value.length > 0) {
        createSnapEffect(searchInput.value);
        playGlitchSound();
      }

      searchInput.value = '';
      searchRecommendations.classList.remove('active');
      clearResultDots();
      if (searchEmptyState) searchEmptyState.style.display = 'block';
      updateClearButton();
      searchInput.focus();
    });
  }

  // Mobile/Phone mode: expand search bar on focus, collapse on blur
  const topbar = document.getElementById('topbar');
  searchInput.addEventListener('focus', refreshSearchFix);
  // Swipe down on the search bar opens the search (like pulling down the Google Maps search)
  const sbox = document.getElementById('gmSearchBox');
  if (sbox) {
    let py = null, px = 0;
    sbox.addEventListener('pointerdown', e => { py = e.clientY; px = e.clientX; });
    sbox.addEventListener('pointerup', e => {
      if (py === null) return;
      const dy = e.clientY - py, dx = e.clientX - px; py = null;
      if (Math.abs(dy) < 24 || Math.abs(dy) <= Math.abs(dx) || (e.target.closest && e.target.closest('#menuToggle, .search-clear'))) return;
      const isOpen = document.activeElement === searchInput || searchRecommendations.classList.contains('active') || (searchEmptyState && searchEmptyState.style.display !== 'none');
      if (dy > 0 && !isOpen) {                         // pull down: open
        searchInput.focus();
        sbox.classList.remove('pulled', 'pushed'); void sbox.offsetWidth; sbox.classList.add('pulled');
      } else if (dy < 0 && isOpen) {                   // push up: close (the typed text stays)
        searchInput.blur();
        searchRecommendations.classList.remove('active'); clearResultDots();
        if (searchEmptyState) searchEmptyState.style.display = 'none';
        sbox.classList.remove('pulled', 'pushed'); void sbox.offsetWidth; sbox.classList.add('pushed');
      }
    });
    sbox.addEventListener('pointercancel', () => { py = null; });
  }
  if (topbar) {
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim() === '') {
        if (searchEmptyState) searchEmptyState.style.display = 'block';
      }

      // Check for phone display mode OR actual small screen width
      const isPhoneMode = document.body.getAttribute('data-display') === 'phone';
      const isSmallScreen = window.innerWidth <= 768;
      if (isPhoneMode || isSmallScreen) {
        topbar.classList.add('search-focused');
        const gmSearchBox = document.getElementById('gmSearchBox');
        if (gmSearchBox) gmSearchBox.classList.add('search-focused');

        // Also expand search recommendations
        if (searchRecommendations) {
          searchRecommendations.classList.add('expanded');
        }
      }
    });

    searchInput.addEventListener('blur', () => {
      topbar.classList.remove('search-focused');
      const gmSearchBox = document.getElementById('gmSearchBox');
      if (gmSearchBox) gmSearchBox.classList.remove('search-focused');
      // Collapse search recommendations after a small delay (allows clicking results)
      setTimeout(() => {
        if (searchRecommendations) {
          searchRecommendations.classList.remove('expanded');
        }
      }, 200);
    });
  }

  // Close search when clicking outside
  document.addEventListener('click', (e) => {
    if (searchRecommendations && searchInput) {
      const clickedInSearch = searchInput.contains(e.target);
      const clickedInResults = searchRecommendations.contains(e.target);
      const clickedInEmptyState = searchEmptyState && searchEmptyState.contains(e.target);

      if (!clickedInSearch && !clickedInResults && !clickedInEmptyState) {
        searchRecommendations.classList.remove('active');
        if (searchEmptyState) searchEmptyState.style.display = 'none';
      }
    }
  });
}

// =================== GLOBAL CLICK SOUND HANDLER ===================
// Add sound to all clicks when in t-th mode
document.addEventListener('click', (e) => {
  if (currentLanguage === 't-th' && soundEffectsEnabled) {
    // Check if clicked element is interactive
    const target = e.target;
    const isInteractive =
      target.tagName === 'BUTTON' ||
      target.tagName === 'A' ||
      target.tagName === 'INPUT' ||
      target.classList.contains('menu-item') ||
      target.classList.contains('search-result-item') ||
      target.classList.contains('floor-item') ||
      target.classList.contains('floor-pill-item') ||
      target.classList.contains('floor-pill-current') ||
      target.classList.contains('path-item') ||
      target.classList.contains('btn') ||
      target.closest('button') ||
      target.closest('.menu-item') ||
      target.closest('.floor-pill') ||
      target.closest('.clickable');

    if (isInteractive) {
      playRandomSound();
    }
  }
}, true); // Use capture phase to catch all clicks

// =================== GPS & NAVIGATION ===================
// The GPS tracker, route planner, turn-by-turn panel and directions picker live in
// nav-core.js (routing engine), navigation.js (GPS + UI) and nav-editor.js (dev-only walkway editor).
// navigation.js assigns the facade below (isNavigating / currentDestinationId / navigateToLocation).
let navigationController = null;

// =================== FLUENT EMOJI PARSER ===================
// Parse emojis to use Microsoft's Windows 11 Fluent Emojis across all platforms
console.log('App loaded!');
console.log('Sound effects:', soundEffectsEnabled ? 'enabled' : 'disabled');


// (.gm-search-directions is wired in navigation.js; the suggestions/recent list is search-history.js)

// Bottom Sheet Drag Logic for Mobile
const placeSidebar = document.getElementById('placeSidebar');
const handle = document.querySelector('.bottom-sheet-handle');
let startY = 0;
let currentY = 0;
let isDragging = false;

if (placeSidebar && handle) {
  const onTouchStart = (e) => {
    if (document.body.getAttribute('data-display') !== 'phone') return; // bottom sheet: phones and tablets
    startY = e.touches[0].clientY;
    isDragging = true;
    placeSidebar.style.transition = 'none';
  };

  const onTouchMove = (e) => {
    if (!isDragging) return;
    currentY = e.touches[0].clientY;
    const deltaY = currentY - startY;
    if (deltaY > 0) { // Only allow dragging down
      placeSidebar.style.transform = `translateY(${deltaY}px)`;
    }
  };

  const onTouchEnd = (e) => {
    if (!isDragging) return;
    isDragging = false;
    placeSidebar.style.transition = ''; // Restore CSS transition
    const deltaY = currentY - startY;

    if (deltaY > 100) {
      // Dragged down enough, close it
      placeSidebar.style.transform = '';
      placeSidebar.classList.remove('open');
    } else {
      // Snap back
      placeSidebar.style.transform = '';
    }
  };

  handle.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: true });
  document.addEventListener('touchend', onTouchEnd);
};
