const state = {
  data: null,
  svgTexts: { rdc: null, etage: null },
  config: { nodeDepart: null },
  currentFloor: null,
  svgEl: null,
  svgViewBox: null,
  startRef: null,
  endRef: null,
  fixedStartRef: null,
  clickMode: null,
  graph: null,
  pathRefs: [],
  collapsedGroups: {
  floors: {
    rdc: true,
    etage: true
  },
  types: {}
},
};

const els = {
  floorSelect: document.getElementById('floorSelect'),
  startSelect: document.getElementById('startSelect'),
  endSelect: document.getElementById('endSelect'),
  drawPath: document.getElementById('drawPath'),
  clearPath: document.getElementById('clearPath'),
  clearPathFixed: document.getElementById('clearPathFixed'),
  setStartMode: document.getElementById('setStartMode'),
  setEndMode: document.getElementById('setEndMode'),
  searchInput: document.getElementById('searchInput'),
  searchInputFixed: document.getElementById('searchInputFixed'),
  destinationList: document.getElementById('destinationList'),
  fileState: document.getElementById('fileState'),
  selectionState: document.getElementById('selectionState'),
  destinationState: document.getElementById('destinationState'),
  modeState: document.getElementById('modeState'),
  fixedState: document.getElementById('fixedState'),
  graphInfo: document.getElementById('graphInfo'),
  status: document.getElementById('status'),
  canvasWrap: document.getElementById('canvasWrap'),
  canvasInner: document.getElementById('canvasInner'),
  mapStage: document.getElementById('mapStage'),
  svgContainer: document.getElementById('svgContainer'),
  overlay: document.getElementById('overlay'),
};

const GROUP_ORDER = [
  'Salles de classes',
  'Ateliers',
  'Administration',
  'Escaliers',
  'Autres'
];

function setStatus(msg) { els.status.textContent = msg; }

function isFixedStartMode() {
  return !!state.fixedStartRef;
}

function getRoomType(name) {
  const n = name.toLowerCase();

  if (n.includes('atelier')) return 'Ateliers';
  if (n.includes('admin') || n.includes('bureau')) return 'Administration';
  if (n.includes('wc') || n.includes('toilette')) return 'Sanitaires';
  if (n.includes('lab')) return 'Laboratoires';
  if (n.includes('salle') || /^[a-z]\d+/i.test(n)) return 'Salles de classe';

  return 'Autres';
}

function initCollapsedGroups() {
  state.collapsedGroups.floors = {
    rdc: false,
    etage: false
  };

  state.collapsedGroups.types = {};

  for (const entry of getDestinationEntries()) {
    const key = `${entry.floor}:${entry.group}`;
    state.collapsedGroups.types[key] = true;
  }
}

function setMode(mode) {
  if (isFixedStartMode()) {
    state.clickMode = 'set-end';
    els.modeState.textContent = 'Mode: destination';
    return;
  }
  state.clickMode = mode;
  els.modeState.textContent = `Mode: ${mode || 'select'}`;
}

function applyUIMode() {
  document.body.classList.toggle('fixed-start-mode', isFixedStartMode());
  els.fixedState.textContent = isFixedStartMode()
    ? `Departure: fixed (${state.fixedStartRef})`
    : 'Departure: free';
  setMode(isFixedStartMode() ? 'set-end' : null);
}

function cssEscape(value) {
  if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(value);
  return String(value).replace(/([ #;?%&,.+*~\\':"!^$\[\]()=>|\/@])/g, '\\$1');
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function round2(n) { return Math.round(n * 100) / 100; }
function isFiniteCoord(v) { return typeof v === 'number' && Number.isFinite(v); }

async function loadAppData() {
  const [configRes, jsonRes, rdcRes, etageRes] = await Promise.all([
    fetch('/api/config'),
    fetch('/data/salles.with-usage.json'),
    fetch('/data/rdc.svg'),
    fetch('/data/etage.svg'),
  ]);
  if (!configRes.ok || !jsonRes.ok || !rdcRes.ok || !etageRes.ok) {
    throw new Error('Unable to fetch app files.');
  }

  state.config = await configRes.json();
  state.data = normalizeData(await jsonRes.json());
  initCollapsedGroups();
  state.svgTexts.rdc = await rdcRes.text();
  state.svgTexts.etage = await etageRes.text();
  buildMissingViewBoxes();
  state.graph = buildGraph(state.data);
  resolveFixedDeparture();
  state.currentFloor = getInitialFloor();
  populateFloorSelect();
  populateDestinationSelectors();
  refreshGraphInfo();
  applyUIMode();
  renderAll();
  els.fileState.textContent = 'Files loaded from /data';
  setStatus(buildInitialStatus());
}

function buildInitialStatus() {
  if (isFixedStartMode()) {
    return 'Files loaded. Select a destination from the list or by clicking the map.';
  }
  return 'Files loaded. Select a current location and a destination.';
}

function normalizeData(raw) {
  if (!raw || !raw.floors) throw new Error('Invalid JSON schema: floors missing.');
  for (const [floorName, floor] of Object.entries(raw.floors)) {
    floor.label = floor.label || floorName;
    floor.rooms = Array.isArray(floor.rooms) ? floor.rooms : [];
    floor.navigationNodes = Array.isArray(floor.navigationNodes) ? floor.navigationNodes : [];
    floor.links = Array.isArray(floor.links) ? floor.links : [];

    for (const room of floor.rooms) {
      room.displayName = room.displayName || room.id;
      if (room.navigationNode && !room.navigationNode.usage) room.navigationNode.usage = 'Destination';
    }
    for (const node of floor.navigationNodes) {
      node.usage = node.usage || 'Navigation';
    }
  }
  raw.globalLinks = Array.isArray(raw.globalLinks) ? raw.globalLinks : [];
  return raw;
}

function buildMissingViewBoxes() {
  for (const [floorName, floor] of Object.entries(state.data.floors)) {
    if (floor.viewBox) continue;
    const text = state.svgTexts[floorName];
    if (!text) continue;
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const svg = doc.querySelector('svg');
    const viewBox = svg?.getAttribute('viewBox');
    if (!viewBox) continue;
    const [minX, minY, width, height] = viewBox.split(/\s+/).map(Number);
    floor.viewBox = { minX, minY, width, height };
  }
}

function getFloorNodeEntries(floorName) {
  const floor = state.data.floors[floorName];
  if (!floor) return [];

  const destinations = floor.rooms
    .filter(room => room.navigationNode && isFiniteCoord(room.navigationNode.x) && isFiniteCoord(room.navigationNode.y))
    .map(room => ({
      ref: `${floorName}:${room.id}`,
      id: room.id,
      floor: floorName,
      kind: 'destination',
      usage: 'Destination',
      displayName: room.displayName || room.id,
      x: room.navigationNode.x,
      y: room.navigationNode.y,
    }));

  const navigations = floor.navigationNodes
    .filter(node => isFiniteCoord(node.x) && isFiniteCoord(node.y))
    .map(node => ({
      ref: `${floorName}:${node.id}`,
      id: node.id,
      floor: floorName,
      kind: 'navigation',
      usage: 'Navigation',
      displayName: node.displayName || node.id,
      x: node.x,
      y: node.y,
    }));

  return [...destinations, ...navigations];
}

function getAllNodeEntries() {
  return Object.keys(state.data.floors).flatMap(getFloorNodeEntries);
}

function getDestinationEntries() {
  const items = [];
  for (const floorName of Object.keys(state.data.floors)) {
    const floor = state.data.floors[floorName];
    for (const room of floor.rooms) {
      if (!room.navigationNode || !isFiniteCoord(room.navigationNode.x) || !isFiniteCoord(room.navigationNode.y)) continue;
      const c = classifyRoom({
        displayName: room.displayName,
        id: room.id
      });

      items.push({
        ref: `${floorName}:${room.id}`,
        floor: floorName,
        id: room.id,
        displayName: room.displayName || room.id,
        group: c.group,
        sub: c.sub || null,
        x: room.navigationNode.x,
        y: room.navigationNode.y,
      });
    }
  }
  return items.sort((a, b) =>
  a.displayName.localeCompare(b.displayName, undefined, {
    numeric: true,
    sensitivity: 'base'
  })
);
}

function getEntryByRef(ref) {
  if (!ref) return null;
  const [floorName, id] = ref.split(':');
  return getFloorNodeEntries(floorName).find(entry => entry.id === id) || null;
}

function resolveNodeRef(idOrRef) {
  if (!idOrRef) return null;
  if (idOrRef.includes(':')) {
    return state.graph.nodes.has(idOrRef) ? idOrRef : null;
  }
  const matches = getAllNodeEntries().filter(entry => entry.id === idOrRef);
  if (matches.length === 1) return matches[0].ref;
  return matches[0]?.ref || null;
}

function resolveFixedDeparture() {
  const raw = state.config?.nodeDepart;
  if (!raw) {
    state.fixedStartRef = null;
    return;
  }
  const resolved = resolveNodeRef(raw);
  if (!resolved) {
    state.fixedStartRef = null;
    console.warn(`NODE_DEPART not found: ${raw}`);
    return;
  }
  state.fixedStartRef = resolved;
  state.startRef = resolved;
}

function getInitialFloor() {
  const fixed = getEntryByRef(state.fixedStartRef);
  if (fixed) return fixed.floor;
  const current = getEntryByRef(state.startRef);
  if (current) return current.floor;
  return state.data.floors.rdc ? 'rdc' : Object.keys(state.data.floors)[0] || null;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function addEdge(adjacency, from, to, weight, bidirectional = true) {
  if (!adjacency.has(from)) adjacency.set(from, []);
  adjacency.get(from).push({ to, weight });
  if (bidirectional) {
    if (!adjacency.has(to)) adjacency.set(to, []);
    adjacency.get(to).push({ to: from, weight });
  }
}

function buildGraph(data) {
  const nodes = new Map();
  const adjacency = new Map();
  let usesExplicitLinks = false;

  for (const floorName of Object.keys(data.floors)) {
    for (const node of getFloorNodeEntries(floorName)) {
      nodes.set(node.ref, node);
      adjacency.set(node.ref, []);
    }
  }

  for (const [floorName, floor] of Object.entries(data.floors)) {
    const allNodes = getFloorNodeEntries(floorName);
    const navNodes = allNodes.filter(n => n.kind === 'navigation');
    const destNodes = allNodes.filter(n => n.kind === 'destination');

    if (floor.links.length) {
      usesExplicitLinks = true;
      for (const link of floor.links) {
        const fromRef = `${floorName}:${link.from}`;
        const toRef = `${floorName}:${link.to}`;
        const fromNode = nodes.get(fromRef);
        const toNode = nodes.get(toRef);
        if (!fromNode || !toNode) continue;
        const weight = Number.isFinite(link.weight) ? link.weight : distance(fromNode, toNode);
        addEdge(adjacency, fromRef, toRef, weight, link.bidirectional !== false);
      }
      continue;
    }

    if (navNodes.length > 0) {
      for (const dest of destNodes) {
        const sortedNav = [...navNodes].sort((a, b) => distance(dest, a) - distance(dest, b));
        const nearest = sortedNav.slice(0, 2);
        for (const nav of nearest) {
          addEdge(adjacency, dest.ref, nav.ref, distance(dest, nav), true);
        }
      }

      for (const nav of navNodes) {
        const neighbors = [...navNodes]
          .filter(candidate => candidate.ref !== nav.ref)
          .sort((a, b) => distance(nav, a) - distance(nav, b))
          .slice(0, 3);
        for (const other of neighbors) {
          addEdge(adjacency, nav.ref, other.ref, distance(nav, other), true);
        }
      }
    } else {
      for (let i = 0; i < destNodes.length; i += 1) {
        for (let j = i + 1; j < destNodes.length; j += 1) {
          addEdge(adjacency, destNodes[i].ref, destNodes[j].ref, distance(destNodes[i], destNodes[j]), true);
        }
      }
    }
  }

  if (data.globalLinks.length) {
    usesExplicitLinks = true;
    for (const link of data.globalLinks) {
      const fromNode = nodes.get(link.from);
      const toNode = nodes.get(link.to);
      if (!fromNode || !toNode) continue;
      const weight = Number.isFinite(link.weight) ? link.weight : distance(fromNode, toNode);
      addEdge(adjacency, link.from, link.to, weight, link.bidirectional !== false);
    }
  }

  return {
    nodes,
    adjacency,
    mode: usesExplicitLinks ? 'explicit-links' : 'heuristic-links',
  };
}

function dijkstra(graph, startRef, endRef) {
  const distances = new Map();
  const previous = new Map();
  const unvisited = new Set(graph.nodes.keys());

  for (const ref of graph.nodes.keys()) distances.set(ref, Infinity);
  distances.set(startRef, 0);

  while (unvisited.size > 0) {
    let current = null;
    let currentDistance = Infinity;
    for (const ref of unvisited) {
      const d = distances.get(ref);
      if (d < currentDistance) {
        currentDistance = d;
        current = ref;
      }
    }
    if (current === null || currentDistance === Infinity) break;
    if (current === endRef) break;
    unvisited.delete(current);

    const neighbors = graph.adjacency.get(current) || [];
    for (const edge of neighbors) {
      if (!unvisited.has(edge.to)) continue;
      const tentative = currentDistance + edge.weight;
      if (tentative < distances.get(edge.to)) {
        distances.set(edge.to, tentative);
        previous.set(edge.to, current);
      }
    }
  }

  if (!Number.isFinite(distances.get(endRef))) return null;

  const path = [];
  let current = endRef;
  while (current) {
    path.unshift(current);
    current = previous.get(current) || null;
  }
  return { refs: path, totalWeight: distances.get(endRef) };
}

function populateFloorSelect() {
  els.floorSelect.innerHTML = '';
  for (const [key, floor] of Object.entries(state.data.floors)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = floor.label || key;
    els.floorSelect.appendChild(opt);
  }
  els.floorSelect.value = state.currentFloor || '';
}

function populateDestinationSelectors() {
  const destinations = getDestinationEntries();
  for (const select of [els.startSelect, els.endSelect]) {
    if (!select) continue;
    select.innerHTML = '<option value="">Select destination</option>';
    for (const entry of destinations) {
      const opt = document.createElement('option');
      opt.value = entry.ref;
      opt.textContent = `${entry.displayName} · ${entry.floor}`;
      select.appendChild(opt);
    }
  }
  if (state.startRef) els.startSelect.value = state.startRef;
  if (state.endRef) els.endSelect.value = state.endRef;
}

function refreshGraphInfo() {
  if (!state.graph) return;
  if (state.graph.mode === 'explicit-links') {
    els.graphInfo.textContent = 'Using explicit links from the JSON graph.';
  } else {
    els.graphInfo.textContent = 'Using heuristic fallback links. Add navigationNodes and explicit links for realistic corridor routing.';
  }
}

function updateFloorButtons() {
  document.querySelectorAll('.floor-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.floor === state.currentFloor);
  });
}

function getActiveSearchQuery() {
  return els.searchInput.value.trim().toLowerCase();
}

function renderDestinationList() {
  const q = getActiveSearchQuery();
  els.destinationList.innerHTML = '';

  const floors = {};

  // ─── regroupement ─────────────────────────────
  for (const entry of getDestinationEntries()) {
    const hay = `${entry.displayName} ${entry.id} ${entry.group}`.toLowerCase();
    if (q && !hay.includes(q)) continue;

    if (!floors[entry.floor]) floors[entry.floor] = {};
    const f = floors[entry.floor];

    if (!f[entry.group]) f[entry.group] = [];
    f[entry.group].push(entry);
  }

  // ─── render floors ───────────────────────────
  Object.keys(floors).forEach(floor => {
    const floorWrapper = document.createElement('div');
    floorWrapper.className = 'collapsible open';

    const floorHeader = document.createElement('div');
    floorHeader.className = 'group-header';

    const floorContent = document.createElement('div');
    floorContent.className = 'collapsible-content open';

    const label =
      floor === 'rdc'
        ? 'Rez de Chaussée'
        : floor === 'etage'
        ? 'Étage'
        : floor.toUpperCase();

    floorHeader.innerHTML = `<span class="chevron">▶</span> ${label}`;

    // toggle floor
    floorHeader.onclick = () => {
      floorContent.classList.toggle('open');
      floorWrapper.classList.toggle('open');
    };

    const groups = floors[floor];

    // ─── render groups ─────────────────────────
    GROUP_ORDER.forEach(group => {
      if (!groups[group]) return;
      const groupWrapper = document.createElement('div');
      groupWrapper.className = 'collapsible';

      const groupHeader = document.createElement('div');
      groupHeader.className = `sub-group-header cat-${group.toLowerCase().replace(/\s/g, '-')}`;

      const groupContent = document.createElement('div');
      groupContent.className = 'collapsible-content';

      groupHeader.innerHTML = `<span class="chevron">▶</span> ${group}`;

      // toggle group
      groupHeader.onclick = () => {
  const isOpen = groupWrapper.classList.contains('open');

  // Ferme tous les groupes frères dans le même étage
  floorContent.querySelectorAll(':scope > .collapsible').forEach(sibling => {
    sibling.classList.remove('open');
    sibling.querySelector('.collapsible-content')?.classList.remove('open');
  });

  // Ouvre uniquement si ce groupe était fermé
  if (!isOpen) {
    groupWrapper.classList.add('open');
    groupContent.classList.add('open');
  }
};
      // split zones / normal
      const zones = [];
      const normal = [];

      groups[group].forEach(e => {
        if (e.sub === 'Zones') zones.push(e);
        else normal.push(e);
      });

      const renderItem = (entry) => {
        const isActive = isFixedStartMode()
          ? entry.ref === state.endRef
          : (entry.ref === state.startRef || entry.ref === state.endRef);

        const item = document.createElement('div');
        item.className = 'room-item' + (isActive ? ' active' : '');

        item.innerHTML = `
          <div>${escapeHtml(entry.displayName)}</div>
        `;

        item.onclick = () => {
          if (isFixedStartMode()) {
            setDestination(entry.ref, { autoDraw: true, switchFloor: true });
          } else {
            setDestination(entry.ref, { autoDraw: false, switchFloor: true });
          }
        };

        groupContent.appendChild(item);
      };

      // normal + zones
      normal.forEach(renderItem);
      zones.forEach(renderItem);

      groupWrapper.appendChild(groupHeader);
      groupWrapper.appendChild(groupContent);
      floorContent.appendChild(groupWrapper);
    });

    floorWrapper.appendChild(floorHeader);
    floorWrapper.appendChild(floorContent);
    els.destinationList.appendChild(floorWrapper);
  });
}

document.getElementById('clearBtn').addEventListener('click', clearPath);

function syncStageSize() {
  const wrapRect = els.canvasWrap.getBoundingClientRect();
  const targetWidth = Math.max(320, Math.floor(wrapRect.width - 470));

  els.canvasInner.style.width    = `${targetWidth}px`;
  els.canvasInner.style.minWidth = '0';
  els.mapStage.style.width       = `${targetWidth}px`;
  els.mapStage.style.minWidth    = '0';
  els.overlay.style.width        = `${targetWidth}px`;

  if (state.svgEl) {
    state.svgEl.style.width = `${targetWidth}px`;
    requestAnimationFrame(() => {
      const rect = state.svgEl.getBoundingClientRect();
      els.mapStage.style.height    = `${Math.ceil(rect.height)}px`;
      els.overlay.style.height     = `${Math.ceil(rect.height)}px`;
      els.canvasInner.style.height = `${Math.ceil(rect.height)}px`;
      renderOverlay();
    });
  }
}


function renderFloor() {
  const floor = state.data.floors[state.currentFloor];
  els.svgContainer.innerHTML = '';
  els.overlay.innerHTML = '';
  state.svgEl = null;
  state.svgViewBox = null;

  const text = state.svgTexts[state.currentFloor];
  if (!floor || !text) return;
  els.svgContainer.innerHTML = text;
  state.svgEl = els.svgContainer.querySelector('svg');
  if (!state.svgEl) return;

  const vb = state.svgEl.getAttribute('viewBox');
  if (vb) {
    state.svgViewBox = vb.split(/\s+/).map(Number);
  } else if (floor.viewBox) {
    state.svgViewBox = [floor.viewBox.minX, floor.viewBox.minY, floor.viewBox.width, floor.viewBox.height];
    state.svgEl.setAttribute('viewBox', state.svgViewBox.join(' '));
  }

  state.svgEl.querySelectorAll('[id]').forEach(shape => {
    shape.style.cursor = 'pointer';
    shape.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const room = floor.rooms.find(r => r.id === shape.id && r.navigationNode);
      if (!room) return;
      const ref = `${state.currentFloor}:${room.id}`;
      if (isFixedStartMode()) {
        setDestination(ref, { autoDraw: true, switchFloor: false });
      } else if (state.clickMode === 'set-end') {
        setDestination(ref, { autoDraw: false, switchFloor: false });
      } else {
        setStart(ref, { switchFloor: false });
      }
    });
  });

  syncStageSize();
}

function svgToOverlay(svgX, svgY) {
  if (!state.svgEl || !state.svgViewBox) return null;
  const rect = state.svgEl.getBoundingClientRect();
  const overlayRect = els.overlay.getBoundingClientRect();
  const [minX, minY, width, height] = state.svgViewBox;
  return {
    x: ((svgX - minX) / width) * rect.width + (rect.left - overlayRect.left),
    y: ((svgY - minY) / height) * rect.height + (rect.top - overlayRect.top),
  };
}

function renderOverlay() {
  els.overlay.innerHTML = '';
  if (!state.svgEl) return;

  const floorEntries = getFloorNodeEntries(state.currentFloor);
  for (const entry of floorEntries) {
    const pos = svgToOverlay(entry.x, entry.y);
    if (!pos) continue;
    const node = document.createElement('div');
    node.className = `node ${entry.kind}`;
    if (entry.ref === state.startRef) node.classList.add('current');
    if (entry.ref === state.endRef) node.classList.add('target');
    node.style.left = `${pos.x}px`;
    node.style.top = `${pos.y}px`;
    node.title = `${entry.displayName} (${entry.usage})`;
    node.onclick = (ev) => {
      ev.stopPropagation();
      if (isFixedStartMode()) {
        if (entry.kind === 'destination') setDestination(entry.ref, { autoDraw: true, switchFloor: false });
      } else if (state.clickMode === 'set-end') {
        if (entry.kind === 'destination') setDestination(entry.ref, { autoDraw: false, switchFloor: false });
      } else {
        setStart(entry.ref, { switchFloor: false });
      }
    };
    els.overlay.appendChild(node);

    if (entry.kind === 'destination') {
      const label = document.createElement('div');
      label.className = 'node-label';
      label.style.left = `${pos.x}px`;
      label.style.top = `${pos.y}px`;
      label.textContent = entry.displayName;

      // afficher uniquement si c'est la destination sélectionnée
      if (entry.ref === state.endRef) {
        label.style.display = 'block';
      } else {
        label.style.display = 'none';
      }

      els.overlay.appendChild(label);
          }
    }

  if (state.pathRefs.length > 1) {
    const pathEntries = state.pathRefs
      .map(getEntryByRef)
      .filter(Boolean)
      .filter(entry => entry.floor === state.currentFloor);
    for (let i = 0; i < pathEntries.length - 1; i += 1) {
      const a = svgToOverlay(pathEntries[i].x, pathEntries[i].y);
      const b = svgToOverlay(pathEntries[i + 1].x, pathEntries[i + 1].y);
      if (!a || !b) continue;
      drawLine(a, b);
    }
  }
}

function classifyRoom(entry) {
  const name = (entry.displayName || entry.id).toLowerCase();

  // 1. ATELIERS (priorité haute)
  if (name.includes('atelier')) {
    return { group: 'Ateliers' };
  }

  // 2. ADMINISTRATION
  if (
    name.includes('admin') ||
    name.includes('bureau') ||
    name.includes('proviseur') ||
    name.includes('direction')
  ) {
    return { group: 'Administration' };
  }

  // 3. ESCALIERS
  if (name.includes('escalier') || name.includes('stairs')) {
    return { group: 'Escaliers' };
  }

  // 4. SALLES DE CLASSES
  if (
    name.includes('classe') ||
    /^[a-z]\d+/i.test(name) ||
    name.includes('salle')
  ) {
    return { group: 'Salles de classes' };
  }

  // 5. ZONES
  if (name.includes('zone')) {
    return { group: 'Autres', sub: 'Zones' };
  }

  return { group: 'Autres' };
}

function drawLine(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;
  const line = document.createElement('div');
  line.className = 'path-line';
  line.style.left = `${a.x}px`;
  line.style.top = `${a.y}px`;
  line.style.width = `${length}px`;
  line.style.transform = `translateY(-50%) rotate(${angle}deg)`;
  els.overlay.appendChild(line);
}

function setStart(ref, { switchFloor = true } = {}) {
  if (isFixedStartMode()) return;

  state.startRef = ref || null;
  if (state.startRef) els.startSelect.value = state.startRef;

  const entry = getEntryByRef(state.startRef);

  if (entry && switchFloor) {
    state.currentFloor = entry.floor;
    els.floorSelect.value = entry.floor;
    updateFloorButtons();
  }

  setMode(null);
  renderAll();
}

function setDestination(ref, { autoDraw = false, switchFloor = false } = {}) {
  state.endRef = ref || null;
  if (state.endRef) els.endSelect.value = state.endRef;

  const entry = getEntryByRef(state.endRef);

  // 🔥 IMPORTANT : avant render
  if (entry && switchFloor) {
    state.currentFloor = entry.floor;
    els.floorSelect.value = entry.floor;
    updateFloorButtons();
  }

  setMode(isFixedStartMode() ? 'set-end' : null);

  renderAll();

  if (autoDraw) drawPath();
}

function drawPath() {
  if (!state.startRef || !state.endRef) {
    setStatus(isFixedStartMode()
      ? 'Select a destination from the list or by clicking the map.'
      : 'Select a current location and a destination.');
    return;
  }

  if (state.startRef === state.endRef) {
    state.pathRefs = [state.startRef];
    setStatus('Current location and destination are the same.');
    renderAll();
    return;
  }

  // 🔥 AJOUT ICI
  const start = getEntryByRef(state.startRef);
  const end = getEntryByRef(state.endRef);

  const result = dijkstra(state.graph, state.startRef, state.endRef);
  if (!result) {
    state.pathRefs = [];
    setStatus('No path found. Add navigation nodes and explicit graph links.');
    renderAll();
    return;
  }

  state.pathRefs = result.refs;

  if (start?.floor === end?.floor) {
    state.currentFloor = start.floor;
    els.floorSelect.value = start.floor;
    updateFloorButtons(); // 🔥 important
  }

  renderAll();
  setStatus(`Path found. Total cost: ${round2(result.totalWeight)}.`);
}

function clearPath() {
  state.pathRefs = [];
  state.endRef = null;
  if (!isFixedStartMode()) {
    els.endSelect.value = '';
  }
  renderAll();
  setStatus(isFixedStartMode()
    ? 'Path cleared. Select a destination.'
    : 'Path cleared.');
}

function updateSelectionPills() {
  const start = getEntryByRef(state.startRef);
  const end = getEntryByRef(state.endRef);
  els.selectionState.textContent = `Current: ${start ? `${start.displayName} · ${start.floor}` : 'none'}`;
  els.destinationState.textContent = `Destination: ${end ? `${end.displayName} · ${end.floor}` : 'none'}`;
}

function renderAll() {
  populateDestinationSelectors();
  updateSelectionPills();
  renderDestinationList();
  renderFloor();
}

els.floorSelect.addEventListener('change', () => {
  state.currentFloor = els.floorSelect.value;
  state.pathRefs = state.pathRefs.filter(ref => ref.startsWith(`${state.currentFloor}:`));
  renderAll();
});
els.startSelect.addEventListener('change', () => {
  if (isFixedStartMode()) return;
  setStart(els.startSelect.value || null, { switchFloor: true });
});
els.endSelect.addEventListener('change', () => {
  setDestination(els.endSelect.value || null, { autoDraw: false, switchFloor: false });
});
els.searchInput.addEventListener('input', renderDestinationList);
els.setStartMode.addEventListener('click', () => {
  if (isFixedStartMode()) return;
  setMode(state.clickMode === 'set-start' ? null : 'set-start');
});
els.setEndMode.addEventListener('click', () => {
  if (isFixedStartMode()) return;
  setMode(state.clickMode === 'set-end' ? null : 'set-end');
});
els.drawPath.addEventListener('click', drawPath);
els.clearPath.addEventListener('click', clearPath);
els.clearPathFixed.addEventListener('click', clearPath);
window.addEventListener('resize', syncStageSize);

loadAppData().catch((err) => {
  console.error(err);
  els.fileState.textContent = 'Load failed';
  setStatus(err.message || 'Unable to load files.');
});
