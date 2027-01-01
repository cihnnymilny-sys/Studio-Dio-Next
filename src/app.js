import './styles.css';
import * as THREE from 'three';

const PROJECT_KEY = 'studio-dio-project-v1';
const PROJECTS_KEY = 'studio-dio-projects-v1';
const SETTINGS_KEY = 'studio-dio-settings-v1';
const AI_CONFIG_KEY = 'studio-dio-ai-connection-v1';
const STUDIO_SESSION_KEY = 'studio-dio-studio-session-v1';
const PANEL_LAYOUT_KEY = 'studio-dio-editor-layout-v1';
const DEFAULT_PANEL_WIDTHS = { explorer: 230, properties: 280 };
const MAX_OBJECTS = 500;
const WORLD_SCALE = 5;

const $ = selector => document.querySelector(selector);
const canvas = $('#sceneCanvas');
const homeView = $('#homeView');
const editorView = $('#editorView');
const toast = $('#toast');
const outputLog = $('#outputLog');
const objectList = $('#objectList');
const properties = $('#properties');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 300);
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
const worldObjects = new Map();
const activePointers = new Map();
let renderer = null;
let worldRoot = null;
let measurementGuide = null;
let renderFrame = 0;

const templates = [
  { name: 'Baseplate', category: 'Blank', description: 'A simple world with a sky and a tiled baseplate.', art: 'baseplate',
    objects: [
      { name: 'Baseplate', x: 50, y: 50, width: 86, height: 70, color: '#737984', kind: 'Part', material: 'Studs' },
      { name: 'SpawnLocation', x: 50, y: 50, width: 13, height: 8, elevation: 0.18, color: '#b8c1cf', kind: 'SpawnLocation' }
    ] },
  { name: 'Classic Baseplate', category: 'Blank', description: 'A classic studded platform ready to build on.', art: 'classic',
    objects: [{ name: 'Baseplate', x: 50, y: 60, width: 86, height: 20, color: '#737984', kind: 'Part', material: 'Studs' }] },
  { name: 'Flat Terrain', category: 'Themed', description: 'A wide green field for your next creation.', art: 'terrain',
    objects: [{ name: 'Grass', x: 50, y: 59, width: 90, height: 26, color: '#57965b', kind: 'Terrain', material: 'Grass' }] },
  { name: 'Platformer', category: 'Gameplay', description: 'A set of platforms to start a jumping game.', art: 'platformer',
    objects: [
      { name: 'StartPlatform', x: 28, y: 72, width: 25, height: 9, color: '#438fbe', kind: 'Part' },
      { name: 'Platform', x: 51, y: 53, width: 19, height: 8, color: '#8c63c8', kind: 'Part' },
      { name: 'GoalPlatform', x: 76, y: 34, width: 17, height: 8, color: '#e6a638', kind: 'Part' }
    ] },
  { name: 'Laser Tag', category: 'Gameplay', description: 'A colorful arena with cover and spawn points.', art: 'lasertag',
    objects: [
      { name: 'ArenaFloor', x: 50, y: 64, width: 82, height: 23, color: '#596a83', kind: 'Part' },
      { name: 'BlueCover', x: 31, y: 48, width: 15, height: 19, color: '#37a7c7', kind: 'Part' },
      { name: 'RedCover', x: 68, y: 42, width: 15, height: 22, color: '#cc4667', kind: 'Part' }
    ] },
  { name: 'Obby Course', category: 'Gameplay', description: 'A small obstacle course with varied blocks.', art: 'obby',
    objects: [
      { name: 'Start', x: 20, y: 73, width: 20, height: 8, color: '#53a85e', kind: 'Part' },
      { name: 'Jump1', x: 41, y: 60, width: 13, height: 7, color: '#e0a43c', kind: 'Part' },
      { name: 'Jump2', x: 59, y: 46, width: 13, height: 7, color: '#d96956', kind: 'Part' },
      { name: 'Finish', x: 81, y: 32, width: 18, height: 8, color: '#8065c6', kind: 'Part' }
    ] }
];

let settings = loadSettings();
let panelWidths = loadPanelWidths();
let effectivePanelWidths = { ...DEFAULT_PANEL_WIDTHS };
let project = null;
let selectedId = null;
let selectedIds = new Set();
let selectedTool = 'Select';
let multiSelectMode = false;
let currentCategory = 'All';
let currentPage = 'Templates';
let dragging = null;
let cameraZoom = 1;
let cameraPan = { x: 0, y: 0 };
let cameraYaw = 0;
let cameraPitch = 0.86;
let cameraOrbitMode = false;
let gridSnap = true;
let gridSnapStep = 1;
const undoStack = [];
const redoStack = [];
const HISTORY_LIMIT = 80;
let propertyEditSnapshot = null;
let studioSession = loadStudioSession();
let toastTimer;
let introTimer;
let audioContext;
let testMode = false;
let testPlayer = null;
let testMovementTimer = 0;
const testMovementKeys = new Set();
let activeCutsceneId = null;
let cutscenePlayhead = 0;
let cutsceneAnimationFrame = 0;
let cutsceneLastFrameTime = 0;
let cutsceneStartValues = null;
let aiConfig = loadAIConfig();
let aiMode = 'chat';
let aiMessages = [];
let compactEditor = window.matchMedia('(max-width: 680px), (max-height: 500px) and (orientation: landscape) and (max-width: 1100px)').matches;
const desktopPanelOpen = { explorerPanel: true, propertiesPanel: true };
const mobilePanelOpen = { explorerPanel: false, propertiesPanel: false };

function historySnapshot() {
  return project ? JSON.stringify(project) : null;
}

function updateHistoryButtons() {
  const undoButton = $('#undoButton');
  const redoButton = $('#redoButton');
  if (undoButton) undoButton.disabled = undoStack.length === 0;
  if (redoButton) redoButton.disabled = redoStack.length === 0;
}

function recordUndo(snapshot = historySnapshot()) {
  if (!snapshot) return;
  undoStack.push(snapshot);
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  redoStack.length = 0;
  updateHistoryButtons();
}

function restoreHistory(source, destination) {
  if (!project || !source.length) return;
  destination.push(historySnapshot());
  project = normalizeProject(JSON.parse(source.pop()));
  selectedIds = new Set([...selectedIds].filter(id => project.objects.some(object => object.id === id)));
  if (!selectedIds.has(selectedId)) selectedId = [...selectedIds].at(-1) || null;
  render();
  persist();
  updateHistoryButtons();
}

function undo() {
  restoreHistory(undoStack, redoStack);
}

function redo() {
  restoreHistory(redoStack, undoStack);
}

function selectedObjects() {
  if (!project) return [];
  const ids = selectedIds.size ? selectedIds : selectedId ? new Set([selectedId]) : new Set();
  return project.objects.filter(object => ids.has(object.id));
}

function nudgeSelection(axis, amount) {
  const objects = selectedObjects().filter(object => !object.locked);
  if (!objects.length) return showToast('Select an unlocked object first', 'error');
  const before = historySnapshot();
  for (const object of objects) {
    if (axis === 'x') object.x = Math.max(0, Math.min(100, object.x + amount * WORLD_SCALE * 0.2));
    else if (axis === 'z') object.y = Math.max(0, Math.min(100, object.y + amount * WORLD_SCALE * 0.2));
    else if (axis === 'elevation') object.elevation = Math.max(-40, Math.min(80, object.elevation + amount * 0.2));
    else object.rotation = Math.max(-3600, Math.min(3600, object.rotation + amount));
  }
  recordUndo(before);
  render();
  persist();
}

function makeId() {
  return crypto.randomUUID();
}

function defaultProject() {
  return makeProject(templates[0]);
}

function makeProject(template) {
  return {
    id: makeId(),
    name: template.name === 'Baseplate' ? 'Untitled Project' : template.name,
    template: template.name,
    updatedAt: new Date().toISOString(),
    objects: template.objects.map((item, index) => ({
      id: makeId(),
      name: item.name,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      sizeY: objectWorldHeight({ kind: item.kind || 'Part', name: item.name }),
      elevation: Number(item.elevation) || 0,
      rotation: 0,
      rotationX: 0,
      rotationZ: 0,
      color: item.color,
      kind: item.kind || 'Part',
      material: item.material || 'Plastic',
      locked: false,
      script: ''
    })),
    cutscenes: []
  };
}

function normalizeProject(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.objects)) {
    throw new Error('The selected file is not a Studio Dio project.');
  }
  if (value.objects.length > MAX_OBJECTS) {
    throw new Error(`A project can contain up to ${MAX_OBJECTS} objects.`);
  }
  const objects = value.objects.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`Object ${index + 1} is invalid.`);
    const number = key => {
      const result = Number(item[key]);
      return Number.isFinite(result) ? result : 0;
    };
    const color = /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : '#60a5fa';
    return {
      id: typeof item.id === 'string' && item.id ? item.id : makeId(),
      name: typeof item.name === 'string' ? item.name.slice(0, 80) : `Object ${index + 1}`,
      x: Math.min(100, Math.max(0, number('x'))),
      y: Math.min(100, Math.max(0, number('y'))),
      width: Math.min(100, Math.max(2, number('width') || 16)),
      height: Math.min(100, Math.max(2, number('height') || 16)),
      sizeY: Math.min(50, Math.max(0.1, number('sizeY') || objectWorldHeight(item))),
      elevation: Math.max(-40, Math.min(80, number('elevation'))),
      rotation: Math.max(-3600, Math.min(3600, number('rotation'))),
      rotationX: Math.max(-3600, Math.min(3600, number('rotationX'))),
      rotationZ: Math.max(-3600, Math.min(3600, number('rotationZ'))),
      color,
      kind: typeof item.kind === 'string' ? item.kind.slice(0, 32) : 'Part',
      material: typeof item.material === 'string' ? item.material.slice(0, 32) : 'Plastic',
      locked: Boolean(item.locked),
      grouped: Boolean(item.grouped),
      script: typeof item.script === 'string' ? item.script.slice(0, 100000) : ''
    };
  });
  const cutscenes = Array.isArray(value.cutscenes)
    ? value.cutscenes.slice(0, 20).map((cutscene, index) => {
      const events = Array.isArray(cutscene.events) ? cutscene.events.slice(0, 200) : [];
      return {
        id: typeof cutscene.id === 'string' && cutscene.id ? cutscene.id : makeId(),
        name: typeof cutscene.name === 'string' && cutscene.name.trim() ? cutscene.name.trim().slice(0, 80) : `Cutscene ${index + 1}`,
        duration: clampNumber(cutscene.duration, 1, 120, 10),
        events: events.filter(event => event && objects.some(object => object.id === event.objectId)).map(event => ({
          id: typeof event.id === 'string' && event.id ? event.id : makeId(),
          time: clampNumber(event.time, 0, 120, 0),
          objectId: event.objectId,
          action: ['Pose', 'Punch', 'Kick', 'Block', 'Impact', 'Camera Shake', 'Slow Motion'].includes(event.action) ? event.action : 'Pose',
          x: clampNumber(event.x, 0, 100, 50),
          y: clampNumber(event.y, 0, 100, 50),
          elevation: clampNumber(event.elevation, -40, 80, 0),
          rotation: clampNumber(event.rotation, -3600, 3600, 0),
          cameraZoom: clampNumber(event.cameraZoom, 0.6, 2.5, 1)
        })).sort((a, b) => a.time - b.time)
      };
    })
    : [];
  return {
    id: typeof value.id === 'string' && value.id ? value.id : makeId(),
    name: typeof value.name === 'string' && value.name.trim() ? value.name.trim().slice(0, 80) : 'Untitled Project',
    template: typeof value.template === 'string' ? value.template : 'Custom',
    updatedAt: new Date().toISOString(),
    objects,
    cutscenes
  };
}

function readProjectList() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.map(normalizeProject) : [];
  } catch (error) {
    console.error('Could not read saved Studio Dio projects:', error);
    return [];
  }
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return { sounds: saved.sounds !== false, volume: Math.min(1, Math.max(0, Number(saved.volume ?? 0.35))) };
  } catch (error) {
    console.error('Could not read Studio Dio settings:', error);
    return { sounds: true, volume: 0.35 };
  }
}

function loadPanelWidths() {
  try {
    const saved = JSON.parse(localStorage.getItem(PANEL_LAYOUT_KEY) || '{}');
    const width = (key, fallback, min, max) => {
      const value = Number(saved[key]);
      return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
    };
    return {
      explorer: width('explorer', DEFAULT_PANEL_WIDTHS.explorer, 180, 360),
      properties: width('properties', DEFAULT_PANEL_WIDTHS.properties, 200, 380)
    };
  } catch (error) {
    console.error('Could not read the saved editor layout:', error);
    return { ...DEFAULT_PANEL_WIDTHS };
  }
}

function savePanelWidths() {
  try {
    localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(panelWidths));
  } catch (error) {
    console.error('Could not save the editor layout:', error);
    showToast('Could not save the editor layout', 'error');
  }
}

function loadAIConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(AI_CONFIG_KEY) || 'null');
    if (!saved || typeof saved.backendUrl !== 'string') return null;
    return {
      backendUrl: saved.backendUrl,
      token: '',
      expiresAt: 0,
      model: typeof saved.model === 'string' ? saved.model : ''
    };
  } catch (error) {
    console.error('Could not read AI connection settings:', error);
    return null;
  }
}

function loadStudioSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(STUDIO_SESSION_KEY) || 'null');
    return saved && typeof saved.id === 'string' ? saved : null;
  } catch {
    return null;
  }
}

function persistAIConfig() {
  if (!aiConfig) {
    localStorage.removeItem(AI_CONFIG_KEY);
    return;
  }
  localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({
    backendUrl: aiConfig.backendUrl,
    model: aiConfig.model
  }));
}

function randomToken(length = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function persistStudioSession() {
  if (studioSession) localStorage.setItem(STUDIO_SESSION_KEY, JSON.stringify(studioSession));
  else localStorage.removeItem(STUDIO_SESSION_KEY);
  renderStudioSession();
}

function renderStudioSession() {
  const link = $('#studioLink');
  const code = $('#touchCode');
  const status = $('#studioSessionStatus');
  link.value = studioSession?.link || '';
  code.value = studioSession?.touchCode || '';
  $('#copyStudioLink').disabled = !studioSession?.link;
  $('#copyTouchCode').disabled = !studioSession?.touchCode;
  $('#openStudioConnection').disabled = !studioSession?.link;
  status.textContent = studioSession
    ? `Authorized to project "${project?.name || 'Untitled Project'}" · ${studioSession.touchCode}`
    : 'No authorized project session.';
}

async function generateStudioSession(touchOnly = false) {
  if (!project) return;
  const id = crypto.randomUUID();
  const touchCode = `${Math.floor(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000)}`;
  const backend = aiConfig?.backendUrl?.replace(/\/$/, '');
  let link;
  if (backend) {
    try {
      const response = await fetch(`${backend}/api/session/create`, {
        method: 'POST',
        headers: aiConfig.token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${aiConfig.token}` } : { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: project.id, projectName: project.name, project })
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.link) {
        link = result.link;
      }
    } catch (error) {
      console.warn('Studio session backend unavailable:', error);
    }
  }
  if (!link) {
    const origin = window.location.origin === 'null' ? 'https://studio-dio.local' : window.location.origin;
    link = `${origin}/connect/${encodeURIComponent(id)}`;
  }
  studioSession = { id, link, touchCode, projectId: project.id, createdAt: Date.now() };
  persistStudioSession();
  showToast(touchOnly ? 'Touch code generated' : 'Studio Link generated');
  log(`Authorized Studio session created for "${project.name}".`);
}

async function copyText(value, label) {
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    showToast(`${label} copied`);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    document.execCommand('copy');
    textarea.remove();
    showToast(`${label} copied`);
  }
}

async function joinStudioSession(sessionId = '', touchCode = '') {
  if (!aiConfig?.backendUrl) {
    showToast('Configure the Studio Dio backend before joining a session', 'error');
    return;
  }
  try {
    const response = await fetch(`${aiConfig.backendUrl.replace(/\/$/, '')}/api/session/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, touchCode })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Could not join the Studio session.');
    studioSession = {
      id: result.id,
      link: `${window.location.origin}/connect/${encodeURIComponent(result.id)}`,
      touchCode: result.touchCode,
      projectId: result.projectId,
      createdAt: Date.now()
    };
    persistStudioSession();
    openProject(normalizeProject(result.project), false);
    showToast('Connected to the authorized Studio session');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function backendOrigin(value) {
  const url = new URL(value.trim());
  const localDevelopment = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(localDevelopment && url.protocol === 'http:')) {
    throw new Error('The AI backend must use HTTPS.');
  }
  return url.origin;
}

function setAIStatus(message, connected = Boolean(aiConfig?.token)) {
  $('#aiConnectionStatus').textContent = message;
  $('#assistantStatus').textContent = message;
  $('#aiTestButton').disabled = !connected;
  $('#aiDisconnectButton').disabled = !Boolean(aiConfig?.token);
  $('#aiModelSelect').disabled = !connected;
  $('#assistantDisconnected').hidden = connected;
  $('#assistantConnected').hidden = !connected;
}

async function aiRequest(path, options = {}, config = aiConfig) {
  if (!config?.backendUrl || !config.token) throw new Error('Connect OpenAI in Settings first.');
  let response;
  try {
    response = await fetch(`${config.backendUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token}`,
        ...options.headers
      }
    });
  } catch (error) {
    console.error('AI backend request failed:', error);
    throw new Error('Could not reach the AI backend. Check its HTTPS URL and deployment.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `AI backend returned ${response.status}.`);
  return result;
}

async function loadAIModels() {
  const result = await aiRequest('/api/models', { method: 'GET' });
  const select = $('#aiModelSelect');
  const available = Array.isArray(result.models) ? result.models : [];
  select.replaceChildren();
  for (const model of available) {
    const option = document.createElement('option');
    option.value = model;
    option.textContent = model;
    select.append(option);
  }
  if (!available.length) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'No models returned by this API account';
    select.append(empty);
    aiConfig.model = '';
  } else if (!available.includes(aiConfig.model)) {
    aiConfig.model = available.includes('gpt-4o-mini') ? 'gpt-4o-mini' : available[0];
  }
  select.value = aiConfig.model;
  persistAIConfig();
  return available.length;
}

async function connectAI() {
  let origin;
  let apiKey = $('#aiApiKey').value.trim();
  try {
    origin = backendOrigin($('#aiBackendUrl').value);
    if (!apiKey) throw new Error('Enter your OpenAI API key.');
    $('#aiConnectButton').disabled = true;
    $('#aiConnectionStatus').textContent = 'Connecting securely...';
    const response = await fetch(`${origin}/api/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.token) {
      throw new Error(result.error || `Backend returned ${response.status}.`);
    }
    aiConfig = { backendUrl: origin, token: result.token, expiresAt: result.expiresAt, model: '' };
    persistAIConfig();
    const count = await loadAIModels();
    setAIStatus(`Connected · ${count} models available`, true);
    log('OpenAI connection verified by the configured backend.');
    showToast('OpenAI connected');
    playSound('confirm');
  } catch (error) {
    console.error('Could not connect the AI assistant:', error);
    $('#aiConnectionStatus').textContent = error.message;
    if (aiConfig) setAIStatus(error.message, false);
    showToast(error.message || 'Could not connect OpenAI', 'error');
  } finally {
    apiKey = '';
    $('#aiApiKey').value = '';
    $('#aiConnectButton').disabled = false;
  }
}

async function testAIConnection() {
  try {
    $('#aiConnectionStatus').textContent = 'Testing connection...';
    const result = await aiRequest('/api/test', { method: 'POST', body: '{}' });
    await loadAIModels();
    const message = `Connected · ${result.modelCount} models available`;
    setAIStatus(message, true);
    showToast('OpenAI connection test passed');
  } catch (error) {
    console.error('AI connection test failed:', error);
    setAIStatus(error.message, false);
    showToast(error.message, 'error');
  }
}

async function disconnectAI() {
  if (!aiConfig?.token) return;
  $('#aiDisconnectButton').disabled = true;
  $('#aiConnectionStatus').textContent = 'Disconnecting...';
  try {
    await aiRequest('/api/disconnect', { method: 'POST', body: '{}' });
    aiConfig.token = '';
    aiConfig.expiresAt = 0;
    persistAIConfig();
    aiMessages = [];
    $('#assistantMessages').replaceChildren();
    setAIStatus('Disconnected. The backend credential was revoked.', false);
    showToast('OpenAI disconnected');
  } catch (error) {
    console.error('Could not disconnect AI backend:', error);
    setAIStatus(`${error.message} Revoke the connection when the backend is reachable.`, true);
    $('#aiDisconnectButton').disabled = false;
  }
}

function appendAssistantMessage(role, text) {
  const message = document.createElement('p');
  message.className = `assistant-message assistant-message--${role}`;
  message.textContent = text;
  $('#assistantMessages').append(message);
  $('#assistantMessages').scrollTop = $('#assistantMessages').scrollHeight;
}

function projectContext() {
  const includeScripts = $('#aiIncludeScripts').checked;
  let scriptCharacters = 0;
  return JSON.stringify({
    name: project.name,
    objects: project.objects.map(({ id, name, kind, x, y, width, height, sizeY, elevation, rotation, rotationX, rotationZ, color, material, script }) => {
      const object = { id, name, kind, x, y, width, height, sizeY, elevation, rotation, rotationX, rotationZ, color, material };
      if (includeScripts && kind.endsWith('Script') && scriptCharacters < 10000) {
        object.script = script.slice(0, 10000 - scriptCharacters);
        scriptCharacters += object.script.length;
      }
      return object;
    })
  });
}

function normalizeAIAction(action) {
  if (!action || typeof action !== 'object' || typeof action.type !== 'string') return null;
  if (action.type === 'add_part') {
    return {
      type: 'add_part',
      name: typeof action.name === 'string' ? action.name.slice(0, 80) : 'AI Part',
      x: clampNumber(action.x, 0, 100, 50),
      y: clampNumber(action.y, 0, 100, 50),
      width: clampNumber(action.width, 2, 100, 16),
      height: clampNumber(action.height, 2, 100, 16),
      sizeY: clampNumber(action.sizeY, 0.1, 50, 1.2),
      elevation: clampNumber(action.elevation, -40, 80, 0),
      rotation: clampNumber(action.rotation, -3600, 3600, 0),
      rotationX: clampNumber(action.rotationX, -3600, 3600, 0),
      rotationZ: clampNumber(action.rotationZ, -3600, 3600, 0),
      material: ['Plastic', 'Metal', 'Wood', 'Neon'].includes(action.material) ? action.material : 'Plastic',
      color: /^#[0-9a-f]{6}$/i.test(action.color) ? action.color : '#8b72d6'
    };
  }
  if (action.type === 'create_script') {
    return {
      type: 'create_script',
      name: typeof action.name === 'string' ? action.name.slice(0, 80) : 'AI Script',
      kind: ['Script', 'LocalScript', 'ModuleScript'].includes(action.kind) ? action.kind : 'Script',
      source: typeof action.source === 'string' ? action.source.slice(0, 100000) : ''
    };
  }
  if (action.type === 'rename_project') {
    return { type: 'rename_project', name: typeof action.name === 'string' ? action.name.trim().slice(0, 80) : '' };
  }
  if (['update_object', 'delete_object'].includes(action.type) && typeof action.id === 'string') {
    const current = project.objects.find(object => object.id === action.id);
    if (!current) return null;
    if (action.type === 'delete_object') return { type: action.type, id: action.id };
    const allowed = ['name', 'x', 'y', 'width', 'height', 'sizeY', 'elevation', 'rotation', 'rotationX', 'rotationZ', 'color', 'material', 'script'];
    const fields = {};
    for (const key of allowed) {
      if (!(key in (action.fields || {}))) continue;
      const value = action.fields[key];
      if (key === 'color') {
        if (/^#[0-9a-f]{6}$/i.test(value)) fields.color = value;
      } else if (key === 'material') {
        if (['Plastic', 'Metal', 'Wood', 'Neon'].includes(value)) fields.material = value;
      } else if (key === 'script') {
        if (current.kind.endsWith('Script') && typeof value === 'string') fields.script = value.slice(0, 100000);
      } else if (key === 'name') {
        if (typeof value === 'string') fields.name = value.slice(0, 80);
      } else if (Number.isFinite(Number(value))) {
        fields[key] = key.startsWith('rotation')
          ? clampNumber(value, -3600, 3600, current[key])
          : clampNumber(
            value,
            key === 'width' || key === 'height' ? 2 : key === 'elevation' ? -40 : key === 'sizeY' ? 0.1 : 0,
            key === 'elevation' ? 80 : key === 'sizeY' ? 50 : 100,
            current[key]
          );
      }
    }
    return { type: action.type, id: action.id, fields };
  }
  return null;
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

async function applyAIEdit(responseText) {
  let result;
  try {
    result = JSON.parse(responseText);
  } catch {
    appendAssistantMessage('assistant', 'The model returned an invalid edit plan. No project changes were made.');
    return;
  }
  const actions = Array.isArray(result.actions) ? result.actions.slice(0, 20).map(normalizeAIAction).filter(Boolean) : [];
  if (!actions.length) {
    appendAssistantMessage('assistant', result.message || 'No supported workspace changes were proposed.');
    return;
  }
  const deletes = actions.filter(action => action.type === 'delete_object');
  const changes = actions.filter(action => action.type !== 'delete_object');
  if (changes.length) {
    const summary = changes.slice(0, 8).map(action => {
      if (action.type === 'add_part') return `Create part “${action.name}”`;
      if (action.type === 'create_script') return `Create ${action.kind} “${action.name}”`;
      if (action.type === 'update_object') return `Edit ${project.objects.find(object => object.id === action.id)?.name || 'object'}`;
      if (action.type === 'rename_project') return `Rename project to “${action.name}”`;
      return action.type;
    });
    const more = changes.length > summary.length ? `\n…and ${changes.length - summary.length} more change(s)` : '';
    if (!window.confirm(`Review Dio’s proposed changes (${changes.length}):\n\n${summary.join('\n')}${more}\n\nScripts will be stored as source and will not execute. Apply these edits?`)) {
      for (let index = actions.length - 1; index >= 0; index--) {
        if (actions[index].type !== 'delete_object') actions.splice(index, 1);
      }
    }
  }
  if (deletes.length && !window.confirm(`Dio also proposes deleting ${deletes.length} object${deletes.length === 1 ? '' : 's'}. Confirm deletion?`)) {
    for (let index = actions.length - 1; index >= 0; index--) {
      if (actions[index].type === 'delete_object') actions.splice(index, 1);
    }
  }
  if (!actions.length) {
    appendAssistantMessage('assistant', 'No edits were applied.');
    return;
  }
  recordUndo();
  for (const action of actions) {
    if (action.type === 'add_part' && project.objects.length < MAX_OBJECTS) {
      project.objects.push({
        id: makeId(), ...action, kind: 'Part', locked: false, grouped: false, script: ''
      });
    } else if (action.type === 'create_script' && project.objects.length < MAX_OBJECTS) {
      project.objects.push({
        id: makeId(), name: action.name, x: 50, y: 50, width: 16, height: 16, sizeY: 1.2, elevation: 0, rotation: 0, rotationX: 0, rotationZ: 0,
        color: '#b07ad8', kind: action.kind, material: 'Plastic', locked: false, grouped: false, script: action.source
      });
    } else if (action.type === 'update_object') {
      const object = project.objects.find(item => item.id === action.id);
      if (object) Object.assign(object, action.fields);
    } else if (action.type === 'delete_object') {
      project.objects = project.objects.filter(item => item.id !== action.id);
      selectedIds.delete(action.id);
      if (selectedId === action.id) selectedId = [...selectedIds].at(-1) || null;
    } else if (action.type === 'rename_project' && action.name) {
      project.name = action.name;
    }
  }
  render();
  persist();
  log(`AI Edit applied ${actions.length} workspace action${actions.length === 1 ? '' : 's'}.`);
  appendAssistantMessage('assistant', result.message || `${actions.length} workspace changes applied.`);
  showToast('AI changes applied');
}

async function sendAssistantMessage(message) {
  if (!message.trim() || !aiConfig?.token) return;
  aiMessages.push({ role: 'user', content: message.trim() });
  appendAssistantMessage('user', message.trim());
  $('#assistantInput').value = '';
  $('#assistantSend').disabled = true;
  $('#assistantStatus').textContent = 'Thinking...';
  const requestMessages = aiMessages.slice(-20);
  try {
    const result = await aiRequest('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        messages: requestMessages,
        mode: aiMode,
        model: aiConfig.model,
        ...(aiMode === 'edit' ? { workspace: projectContext() } : {})
      })
    });
    if (aiMode === 'edit') {
      await applyAIEdit(result.text || '');
      aiMessages.push({ role: 'assistant', content: result.text || '' });
    } else {
      const answer = result.text || 'The AI backend returned an empty response.';
      aiMessages.push({ role: 'assistant', content: answer });
      appendAssistantMessage('assistant', answer);
    }
    $('#assistantStatus').textContent = `Connected · ${aiConfig.model}`;
  } catch (error) {
    console.error('AI assistant request failed:', error);
    appendAssistantMessage('assistant', `Request failed: ${error.message}`);
    $('#assistantStatus').textContent = 'Connection error';
    showToast(error.message, 'error');
  } finally {
    $('#assistantSend').disabled = false;
  }
}

function showToast(message, sound = 'confirm') {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2400);
  playSound(sound);
}

function log(message) {
  const entry = document.createElement('div');
  entry.className = 'output-entry';
  entry.textContent = `${new Date().toLocaleTimeString()}  ${message}`;
  outputLog.append(entry);
  outputLog.scrollTop = outputLog.scrollHeight;
}

function persist() {
  if (!project) return false;
  project.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(PROJECT_KEY, JSON.stringify(project));
    const projects = readProjectList().filter(item => item.id !== project.id);
    projects.unshift(normalizeProject(project));
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects.slice(0, 30)));
    if (studioSession && aiConfig?.backendUrl && aiConfig?.token) {
      fetch(`${aiConfig.backendUrl.replace(/\/$/, '')}/api/session/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiConfig.token}` },
        body: JSON.stringify({ sessionId: studioSession.id, project })
      }).catch(() => {});
    }
    return true;
  } catch (error) {
    console.error('Could not save the project:', error);
    log(`Save failed: ${error.message}`);
    showToast('Could not save project on this device', 'error');
    return false;
  }
}

function readCurrentProject() {
  try {
    const value = localStorage.getItem(PROJECT_KEY);
    return value ? normalizeProject(JSON.parse(value)) : null;
  } catch (error) {
    console.error('Could not load the last Studio Dio project:', error);
    return null;
  }
}

function playSound(type = 'click') {
  if (!settings.sounds || settings.volume === 0) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioContext ||= new AudioCtx();
    if (audioContext.state === 'suspended') audioContext.resume();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const tones = { click: 640, open: 500, select: 740, confirm: 820, error: 220, place: 590 };
    const start = audioContext.currentTime;
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(tones[type] || tones.click, start);
    oscillator.frequency.exponentialRampToValueAtTime((tones[type] || tones.click) * 0.72, start + 0.055);
    gain.gain.setValueAtTime(Math.max(0.001, settings.volume * 0.08), start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.065);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.07);
  } catch (error) {
    console.warn('Interface sound could not be played:', error);
  }
}

function renderHome() {
  const search = $('#homeSearch').value.trim().toLowerCase();
  const visibleTemplates = templates.filter(item => {
    const matchesCategory = currentCategory === 'All' || item.category === currentCategory;
    const matchesSearch = `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(search);
    return matchesCategory && matchesSearch;
  });
  const templateGrid = $('#templateGrid');
  templateGrid.replaceChildren();
  for (const template of visibleTemplates) {
    const card = document.createElement('button');
    card.className = 'template-card';
    card.innerHTML = `<span class="template-art template-art--${template.art}" aria-hidden="true"><span class="art-horizon"></span><span class="art-platform"></span><span class="art-part art-part-one"></span><span class="art-part art-part-two"></span></span>`;
    const title = document.createElement('strong');
    title.textContent = template.name;
    const detail = document.createElement('span');
    detail.className = 'template-detail';
    detail.textContent = `${template.category} · ${template.description}`;
    card.append(title, detail);
    card.addEventListener('click', () => openProject(makeProject(template), true));
    templateGrid.append(card);
  }
  if (!visibleTemplates.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No templates match that search.';
    templateGrid.append(empty);
  }
  renderSavedProjects();
}

function renderSavedProjects() {
  const list = $('#projectList');
  list.replaceChildren();
  for (const saved of readProjectList()) {
    const row = document.createElement('article');
    row.className = 'project-row';
    const open = document.createElement('button');
    open.className = 'project-open';
    open.textContent = saved.name;
    open.addEventListener('click', () => openProject(saved, true));
    const date = document.createElement('span');
    date.className = 'project-date';
    date.textContent = `Saved ${new Date(saved.updatedAt).toLocaleDateString()}`;
    const exportButton = document.createElement('button');
    exportButton.className = 'small-tool';
    exportButton.textContent = 'Export';
    exportButton.addEventListener('click', () => exportProject(saved));
    const deleteButton = document.createElement('button');
    deleteButton.className = 'small-tool danger-tool';
    deleteButton.textContent = 'Remove';
    deleteButton.addEventListener('click', () => removeProject(saved.id));
    row.append(open, date, exportButton, deleteButton);
    list.append(row);
  }
  if (!list.children.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No saved projects yet. Choose a template to get started.';
    list.append(empty);
  }
}

function switchHomePage(page) {
  currentPage = page;
  const showFiles = page === 'Files';
  const showCloud = page === 'Cloud';
  $('#templatesSection').hidden = showFiles || showCloud;
  $('#filesSection').hidden = !showFiles;
  $('#cloudSection').hidden = !showCloud;
  $('#homeCategories').hidden = showFiles || showCloud;
  document.querySelectorAll('.nav-item').forEach(button => {
    button.classList.toggle('active', button.dataset.page === page);
  });
  if (page === 'Files') renderSavedProjects();
  playSound('select');
}

function openHome(page = 'Templates') {
  if (testMode) {
    testMode = false;
    stopGuestDummyPlaytest();
    editorView.classList.remove('test-mode');
  }
  stopCutscenePlayback();
  clearTimeout(introTimer);
  $('#introOverlay').hidden = true;
  editorView.hidden = true;
  homeView.hidden = false;
  switchHomePage(page);
}

function openProject(nextProject, showIntro) {
  stopGuestDummyPlaytest();
  stopCutscenePlayback();
  project = normalizeProject(nextProject);
  selectedId = project.objects[0]?.id || null;
  selectedIds = new Set(selectedId ? [selectedId] : []);
  undoStack.length = 0;
  redoStack.length = 0;
  updateHistoryButtons();
  cameraZoom = 1;
  cameraPan = { x: 0, y: 0 };
  cameraYaw = 0;
  cameraPitch = 0.86;
  $('#editorView').classList.remove('ui-hidden');
  testMode = false;
  $('#playButton').textContent = '▶ Test';
  $('#playButton').classList.remove('test-active');
  editorView.classList.remove('test-mode');
  homeView.hidden = true;
  editorView.hidden = false;
  $('#explorerPanel').classList.remove('mobile-open');
  render();
  renderStudioSession();
  persist();
  log(`Opened "${project.name}".`);
  if (showIntro) startIntro();
  else $('#introOverlay').hidden = true;
  resizeCanvas();
  playSound('open');
}

function startIntro() {
  const overlay = $('#introOverlay');
  overlay.hidden = false;
  clearTimeout(introTimer);
  introTimer = setTimeout(() => {
    overlay.hidden = true;
    playSound('confirm');
  }, 2800);
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  initializeViewport();
  if (!renderer) return;
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  renderScene();
}

function initializeViewport() {
  if (renderer) return;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    scene.background = new THREE.Color('#a9c8d8');
    scene.fog = new THREE.Fog('#a9c8d8', 48, 125);
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(140, 32, 18),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          skyTop: { value: new THREE.Color('#5e91b8') },
          skyBottom: { value: new THREE.Color('#d5e5e9') }
        },
        vertexShader: `
          varying vec3 worldPosition;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            worldPosition = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }
        `,
        fragmentShader: `
          uniform vec3 skyTop;
          uniform vec3 skyBottom;
          varying vec3 worldPosition;
          void main() {
            float height = normalize(worldPosition + vec3(0.0, 18.0, 0.0)).y;
            float blend = smoothstep(-0.15, 0.8, height);
            gl_FragColor = vec4(mix(skyBottom, skyTop, blend), 1.0);
          }
        `
      })
    );
    sky.renderOrder = -1;
    scene.add(sky);

    const hemisphere = new THREE.HemisphereLight('#e7f4ff', '#66734f', 2.1);
    scene.add(hemisphere);
    const ambient = new THREE.AmbientLight('#ffffff', 0.32);
    scene.add(ambient);

    const sunlight = new THREE.DirectionalLight('#fff1d7', 3.1);
    sunlight.position.set(-18, 30, 14);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(2048, 2048);
    sunlight.shadow.camera.left = -34;
    sunlight.shadow.camera.right = 34;
    sunlight.shadow.camera.top = 34;
    sunlight.shadow.camera.bottom = -34;
    sunlight.shadow.camera.near = 1;
    sunlight.shadow.camera.far = 90;
    sunlight.shadow.bias = -0.00015;
    sunlight.shadow.normalBias = 0.025;
    sunlight.shadow.radius = 4;
    scene.add(sunlight);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: '#68747b', roughness: 0.96, metalness: 0.02 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.08;
    floor.receiveShadow = true;
    scene.add(floor);

    const majorGrid = new THREE.GridHelper(100, 20, '#e1ecf3', '#c4d4de');
    majorGrid.position.y = -0.064;
    majorGrid.material.transparent = true;
    majorGrid.material.opacity = 0.3;
    majorGrid.material.depthWrite = false;
    scene.add(majorGrid);
    const grid = new THREE.GridHelper(100, 100, '#d6e4ec', '#a8bbc7');
    grid.position.y = -0.062;
    grid.material.transparent = true;
    grid.material.opacity = 0.17;
    grid.material.depthWrite = false;
    scene.add(grid);

    worldRoot = new THREE.Group();
    scene.add(worldRoot);
    camera.fov = 48;
    camera.near = 0.1;
    camera.far = 300;
  } catch (error) {
    renderer = null;
    console.error('Could not initialize the 3D viewport:', error);
    showToast('3D viewport could not start on this device', 'error');
  }
}

function renderScene() {
  if (!project || !renderer || !worldRoot || editorView.hidden) return;
  syncWorldObjects();
  updateMeasurementGuide();
  updateCamera();
  if (renderFrame) return;
  renderFrame = window.requestAnimationFrame(() => {
    renderFrame = 0;
    if (!editorView.hidden) renderer.render(scene, camera);
  });
}

function poseActor(group, action, pulse = 0) {
  const limbs = group?.userData.limbs;
  if (!limbs) return;
  for (const limb of Object.values(limbs)) limb.rotation.set(0, 0, 0);
  if (action === 'Punch') limbs.rightArm.rotation.z = -1.05 - pulse * 0.1;
  else if (action === 'Kick') limbs.rightLeg.rotation.x = 0.95 + pulse * 0.1;
  else if (action === 'Block') {
    limbs.leftArm.rotation.z = 0.8;
    limbs.rightArm.rotation.z = -0.8;
  } else if (action === 'Impact') {
    limbs.leftArm.rotation.z = 0.9;
    limbs.rightArm.rotation.z = -0.9;
    group.rotation.z = Math.sin(pulse * Math.PI) * 0.08;
  }
}

function updateMeasurementGuide() {
  const selected = selectedObjects();
  if (selected.length < 2) {
    if (measurementGuide) {
      scene.remove(measurementGuide);
      measurementGuide.geometry.dispose();
      measurementGuide.material.dispose();
      measurementGuide = null;
    }
    return;
  }
  const start = worldObjects.get(selected[0].id)?.position;
  const end = worldObjects.get(selected[1].id)?.position;
  if (!start || !end) return;
  const geometry = new THREE.BufferGeometry().setFromPoints([start.clone(), end.clone()]);
  if (!measurementGuide) {
    measurementGuide = new THREE.Line(
      geometry,
      new THREE.LineDashedMaterial({ color: '#ffe07a', dashSize: 0.2, gapSize: 0.12 })
    );
    measurementGuide.renderOrder = 10;
    scene.add(measurementGuide);
  } else {
    measurementGuide.geometry.dispose();
    measurementGuide.geometry = geometry;
  }
  measurementGuide.computeLineDistances();
}

function objectWorldHeight(object) {
  if (object.kind === 'Terrain') return 0.42;
  if (object.kind === 'Character' || object.kind === 'GuestDummy') return 2.3;
  if (object.kind === 'GUI') return 0.12;
  if (object.kind === 'SpawnLocation') return 0.24;
  if (/baseplate/i.test(object.name)) return 0.18;
  return 1.2;
}

function createObjectMaterial(object, color = object.color) {
  const presets = {
    Plastic: { roughness: 0.46, metalness: 0.03 },
    Metal: { roughness: 0.24, metalness: 0.78 },
    Wood: { roughness: 0.88, metalness: 0 },
    Neon: { roughness: 0.26, metalness: 0.04, emissive: color, emissiveIntensity: 0.75 }
  };
  return new THREE.MeshStandardMaterial({
    color,
    ...(presets[object.material] || presets.Plastic)
  });
}

function addRenderablePart(group, geometry, material, position = [0, 0, 0], outline = false) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  if (outline) {
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: '#f5f8ff', transparent: true, opacity: 0.9 })
    );
    edges.visible = false;
    edges.userData.selectionOutline = true;
    mesh.add(edges);
  }
  return mesh;
}

function createObjectGroup(object) {
  const group = new THREE.Group();
  group.userData.projectId = object.id;
  group.userData.kind = object.kind;
  group.userData.materialSignature = `${object.kind}|${object.color}|${object.material}`;

  if (object.kind === 'SpawnLocation') {
    addRenderablePart(group, new THREE.CylinderGeometry(0.5, 0.54, 1, 32), createObjectMaterial(object), [0, 0, 0], true);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.31, 0.035, 8, 32),
      new THREE.MeshStandardMaterial({ color: '#edf5ff', roughness: 0.5, metalness: 0.12 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.47;
    ring.castShadow = true;
    group.add(ring);
  } else if (object.kind === 'Character' || object.kind === 'GuestDummy') {
    const base = new THREE.Color(object.color);
    const body = createObjectMaterial(object, base);
    const limbs = createObjectMaterial(object, base.clone().multiplyScalar(0.78));
    const head = createObjectMaterial(object, base.clone().multiplyScalar(1.12));
    addRenderablePart(group, new THREE.BoxGeometry(0.58, 0.42, 0.32), body, [0, 0.64, 0], true);
    addRenderablePart(group, new THREE.SphereGeometry(0.22, 20, 16), head, [0, 1.06, 0], true);
    const leftArm = addRenderablePart(group, new THREE.BoxGeometry(0.2, 0.48, 0.24), limbs, [-0.42, 0.64, 0], true);
    const rightArm = addRenderablePart(group, new THREE.BoxGeometry(0.2, 0.48, 0.24), limbs, [0.42, 0.64, 0], true);
    const leftLeg = addRenderablePart(group, new THREE.BoxGeometry(0.25, 0.48, 0.27), limbs, [-0.16, 0.23, 0], true);
    const rightLeg = addRenderablePart(group, new THREE.BoxGeometry(0.25, 0.48, 0.27), limbs, [0.16, 0.23, 0], true);
    group.userData.limbs = { leftArm, rightArm, leftLeg, rightLeg };
    group.userData.characterRig = true;
  } else {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    addRenderablePart(group, geometry, createObjectMaterial(object), [0, 0, 0], true);
  }

  return group;
}

function disposeObjectGroup(group) {
  group.traverse(child => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
        material.dispose();
      }
    }
  });
}

function syncWorldObjects() {
  const activeIds = new Set(project.objects.map(object => object.id));
  for (const [id, group] of worldObjects) {
    if (activeIds.has(id)) continue;
    worldRoot.remove(group);
    disposeObjectGroup(group);
    worldObjects.delete(id);
  }

  for (const object of project.objects) {
    let group = worldObjects.get(object.id);
    const signature = `${object.kind}|${object.color}|${object.material}`;
    if (!group || group.userData.materialSignature !== signature) {
      if (group) {
        worldRoot.remove(group);
        disposeObjectGroup(group);
      }
      group = createObjectGroup(object);
      worldObjects.set(object.id, group);
      worldRoot.add(group);
    }

    const width = Math.max(0.25, object.width / WORLD_SCALE);
    const depth = Math.max(0.25, object.height / WORLD_SCALE);
    const height = object.sizeY || objectWorldHeight(object);
    group.position.set(
      (object.x - 50) / WORLD_SCALE,
      object.elevation + (group.userData.characterRig ? 0 : height / 2),
      (object.y - 50) / WORLD_SCALE
    );
    group.rotation.set(
      THREE.MathUtils.degToRad(object.rotationX || 0),
      -THREE.MathUtils.degToRad(object.rotation),
      THREE.MathUtils.degToRad(object.rotationZ || 0)
    );
    group.scale.set(width, group.userData.characterRig ? height / 1.2 : height, depth);
    group.visible = !(testMode && object.kind === 'GuestDummy');
    group.traverse(child => {
      if (child.userData.selectionOutline) child.visible = selectedIds.has(object.id) || object.id === selectedId;
    });
  }
}

function updateCamera() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const distance = 14 / cameraZoom;
  const cosPitch = Math.cos(cameraPitch);
  const direction = new THREE.Vector3(
    Math.sin(cameraYaw) * cosPitch,
    Math.sin(cameraPitch),
    Math.cos(cameraYaw) * cosPitch
  );
  const right = new THREE.Vector3(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
  const forward = direction.clone().negate();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const worldPerPixel = (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / rect.height;
  const target = testMode && testPlayer
    ? testPlayer.group.position.clone().add(new THREE.Vector3(0, 1.15, 0))
    : new THREE.Vector3(0, 0.25, 0)
      .addScaledVector(right, -cameraPan.x * worldPerPixel)
      .addScaledVector(up, cameraPan.y * worldPerPixel);
  camera.position.copy(target).addScaledVector(direction, distance);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
}

function render() {
  if (!project) return;
  $('#projectName').textContent = project.name;
  $('#menuProjectName').textContent = project.name;
  renderScene();
  renderObjectList();
  renderProperties();
  renderAssetManager();
  renderCutscenes();
}

function renderObjectList() {
  const search = $('#explorerSearch').value.trim().toLowerCase();
  objectList.replaceChildren();
  const workspace = document.createElement('div');
  workspace.className = 'explorer-service';
  workspace.textContent = '▾  Workspace';
  objectList.append(workspace);
  const camera = document.createElement('div');
  camera.className = 'explorer-service explorer-child';
  camera.textContent = '◈  Camera';
  objectList.append(camera);
  for (const object of project.objects) {
    if (!`${object.name} ${object.kind}`.toLowerCase().includes(search)) continue;
    const item = document.createElement('button');
    item.className = `object-item${selectedIds.has(object.id) || object.id === selectedId ? ' selected' : ''}`;
    item.setAttribute('aria-pressed', String(selectedIds.has(object.id) || object.id === selectedId));
    const icon = document.createElement('span');
    icon.className = 'object-kind-icon';
    icon.textContent = object.kind.endsWith('Script') ? '{ }' : object.kind === 'Terrain' ? '▲' : '▰';
    const label = document.createElement('span');
    label.textContent = object.name;
    const locked = document.createElement('span');
    locked.className = 'object-lock';
    locked.textContent = object.locked ? '⌑' : '';
    item.append(icon, label, locked);
    item.addEventListener('click', event => {
      if (event.shiftKey) {
        if (selectedIds.has(object.id)) selectedIds.delete(object.id);
        else selectedIds.add(object.id);
        selectedId = selectedIds.has(object.id) ? object.id : [...selectedIds].at(-1) || null;
      } else {
        selectedIds = new Set([object.id]);
        selectedId = object.id;
      }
      render();
      playSound('select');
    });
    objectList.append(item);
  }
  for (const service of ['Players', 'Lighting', 'ReplicatedStorage', 'ServerScriptService']) {
    if (search && !service.toLowerCase().includes(search)) continue;
    const row = document.createElement('div');
    row.className = 'explorer-service';
    row.textContent = `▸  ${service}`;
    objectList.append(row);
  }
}

function renderProperties() {
  const object = project.objects.find(item => item.id === selectedId);
  properties.replaceChildren();
  if (!object) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'Select an object';
    properties.append(empty);
    return;
  }

  const fields = [
    { label: 'Name', key: 'name', type: 'text' },
    { label: 'Position X (studs)', key: 'x', type: 'number', read: value => (value - 50) / WORLD_SCALE, write: value => 50 + value * WORLD_SCALE, min: -10, max: 10 },
    { label: 'Position Y (studs)', key: 'elevation', type: 'number', min: -40, max: 80 },
    { label: 'Position Z (studs)', key: 'y', type: 'number', read: value => (value - 50) / WORLD_SCALE, write: value => 50 + value * WORLD_SCALE, min: -10, max: 10 },
    { label: 'Size X (studs)', key: 'width', type: 'number', read: value => value / WORLD_SCALE, write: value => value * WORLD_SCALE, min: 0.4, max: 20 },
    { label: 'Size Y (studs)', key: 'sizeY', type: 'number', min: 0.1, max: 50 },
    { label: 'Size Z (studs)', key: 'height', type: 'number', read: value => value / WORLD_SCALE, write: value => value * WORLD_SCALE, min: 0.4, max: 20 },
    { label: 'Rotation X (°)', key: 'rotationX', type: 'number', min: -3600, max: 3600 },
    { label: 'Rotation Y (°)', key: 'rotation', type: 'number', min: -3600, max: 3600 },
    { label: 'Rotation Z (°)', key: 'rotationZ', type: 'number', min: -3600, max: 3600 },
    { label: 'Material', key: 'material', type: 'select' }
  ];
  const filter = $('#propertySearch').value.trim().toLowerCase();
  const grid = document.createElement('div');
  grid.className = 'property-grid';
  for (const field of fields) {
    if (filter && !field.label.toLowerCase().includes(filter)) continue;
    const label = document.createElement('label');
    label.className = 'property-field';
    label.textContent = field.label;
    if (field.type === 'select') {
      const select = document.createElement('select');
      for (const value of ['Plastic', 'Metal', 'Wood', 'Neon']) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        select.append(option);
      }
      label.append(select);
      select.value = object[field.key];
      select.addEventListener('change', () => {
        const before = historySnapshot();
        object[field.key] = select.value;
        recordUndo(before);
        persist();
        render();
      });
      grid.append(label);
      continue;
    }
    const input = document.createElement('input');
    input.type = field.type;
    input.value = field.read ? field.read(object[field.key]).toFixed(2).replace(/\.?0+$/, '') : object[field.key];
    if (field.type === 'number') {
      input.step = '0.1';
      input.min = String(field.min ?? -3600);
      input.max = String(field.max ?? 3600);
    }
    let before = null;
    input.addEventListener('input', () => {
      if (field.type === 'number' && !input.value) return;
      const numericValue = Number(input.value);
      if (field.type === 'number' && !Number.isFinite(numericValue)) return;
      before ??= historySnapshot();
      const nextValue = field.type === 'number'
        ? Math.max(field.min ?? -3600, Math.min(field.max ?? 3600, numericValue))
        : input.value;
      if (field.type === 'number' && nextValue !== numericValue) input.value = String(nextValue);
      object[field.key] = field.write ? field.write(nextValue) : nextValue;
      if (field.key === 'name') renderObjectList();
      persist();
      renderScene();
    });
    input.addEventListener('change', () => {
      recordUndo(before);
      before = null;
      render();
    });
    label.append(input);
    grid.append(label);
  }
  const colorLabel = document.createElement('label');
  colorLabel.className = 'property-field';
  colorLabel.textContent = 'Color';
  const color = document.createElement('input');
  color.type = 'color';
  color.value = object.color;
  let colorBefore = null;
  color.addEventListener('input', () => {
    colorBefore ??= historySnapshot();
    object.color = color.value;
    persist();
    renderScene();
    renderObjectList();
  });
  color.addEventListener('change', () => {
    recordUndo(colorBefore);
    colorBefore = null;
    render();
  });
  colorLabel.append(color);
  grid.append(colorLabel);
  properties.append(grid);
  const selectionLabel = document.createElement('p');
  selectionLabel.className = 'selection-count';
  selectionLabel.textContent = selectedObjects().length > 1
    ? `${selectedObjects().length} objects selected`
    : 'Enable Multi to add or remove objects from the touch selection';
  properties.append(selectionLabel);
  if (selectedObjects().length >= 2) {
    const [first, second] = selectedObjects();
    const distance = worldObjects.get(first.id)?.position.distanceTo(worldObjects.get(second.id)?.position) ?? 0;
    const measure = document.createElement('p');
    measure.className = 'measurement-readout';
    measure.textContent = `Distance between first two selected: ${distance.toFixed(2)} studs`;
    properties.append(measure);
  }
  const nudge = document.createElement('div');
  nudge.className = 'transform-pad';
  nudge.setAttribute('aria-label', 'Touch transform controls');
  for (const [label, axis, amount] of [
    ['−X', 'x', -1], ['+X', 'x', 1],
    ['−Y', 'elevation', -1], ['+Y', 'elevation', 1],
    ['−Z', 'z', -1], ['+Z', 'z', 1],
    ['Rotate −15°', 'rotation', -15], ['Rotate +15°', 'rotation', 15]
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'small-tool';
    button.textContent = label;
    button.addEventListener('click', () => nudgeSelection(axis, amount));
    nudge.append(button);
  }
  properties.append(nudge);
  if (object.kind.endsWith('Script')) {
    const edit = document.createElement('button');
    edit.className = 'secondary-button full-width';
    edit.textContent = 'Edit source';
    edit.addEventListener('click', () => editScript(object));
    properties.append(edit);
  }
}

function renderAssetManager() {
  const content = $('#assetManagerContent');
  if (!content || !project) return;
  const summary = $('#assetManagerSummary');
  summary.textContent = `${project.objects.length} project assets`;
  content.replaceChildren();
  if (!project.objects.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'No project assets yet. Add an object from the Toolbox or editor toolbar.';
    content.append(empty);
    return;
  }
  for (const object of project.objects) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `asset-manager-row${object.id === selectedId ? ' selected' : ''}`;
    row.setAttribute('aria-pressed', String(object.id === selectedId));
    const color = document.createElement('span');
    color.className = 'asset-color';
    color.style.backgroundColor = object.color;
    const label = document.createElement('span');
    label.className = 'asset-manager-name';
    label.textContent = object.name;
    const kind = document.createElement('span');
    kind.className = 'asset-manager-kind';
    kind.textContent = object.kind;
    row.append(color, label, kind);
    row.addEventListener('click', () => {
      selectedId = object.id;
      selectedIds = new Set([object.id]);
      render();
      playSound('select');
    });
    content.append(row);
  }
}

function currentCutscene() {
  return project?.cutscenes.find(item => item.id === activeCutsceneId) || project?.cutscenes[0] || null;
}

function renderCutscenes() {
  const select = $('#cutsceneSelect');
  const timeline = $('#cutsceneTimeline');
  if (!select || !timeline || !project) return;
  const current = currentCutscene();
  select.replaceChildren();
  for (const cutscene of project.cutscenes) {
    const option = document.createElement('option');
    option.value = cutscene.id;
    option.textContent = cutscene.name;
    select.append(option);
  }
  if (!project.cutscenes.length) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'No cutscene';
    select.append(empty);
  }
  if (current) {
    activeCutsceneId = current.id;
    select.value = current.id;
  }
  const playhead = $('#cutscenePlayhead');
  playhead.max = String(current?.duration || 10);
  playhead.value = String(Math.min(cutscenePlayhead, current?.duration || 10));
  $('#cutsceneTimeReadout').textContent = `${Number(playhead.value).toFixed(1)}s`;
  timeline.replaceChildren();
  if (!current) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'Create a cutscene or generate a two-character fight sequence.';
    timeline.append(empty);
    return;
  }
  for (const cue of current.events) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `cutscene-cue${Math.abs(cue.time - cutscenePlayhead) < 0.06 ? ' active' : ''}`;
    row.style.setProperty('--cue-progress', `${Math.min(100, cue.time / current.duration * 100)}%`);
    const time = document.createElement('span');
    time.textContent = `${cue.time.toFixed(1)}s`;
    const label = document.createElement('span');
    label.textContent = `${cue.action} · ${project.objects.find(object => object.id === cue.objectId)?.name || 'Missing actor'}`;
    row.append(time, label);
    row.addEventListener('click', () => {
      cutscenePlayhead = cue.time;
      playhead.value = String(cue.time);
      $('#cutsceneTimeReadout').textContent = `${cue.time.toFixed(1)}s`;
      renderCutscenes();
    });
    timeline.append(row);
  }
}

function createCutscene(name = 'Untitled Cutscene', duration = 10) {
  const cutscene = { id: makeId(), name, duration, events: [] };
  project.cutscenes.push(cutscene);
  activeCutsceneId = cutscene.id;
  cutscenePlayhead = 0;
  render();
  persist();
  selectDock('cutscenePanel');
  log(`Cutscene "${name}" created.`);
}

function addCutsceneKeyframe() {
  const cutscene = currentCutscene();
  const actor = project.objects.find(object => object.id === selectedId);
  if (!cutscene) return showToast('Create a cutscene first', 'error');
  if (!actor || !['Character', 'GuestDummy'].includes(actor.kind)) {
    return showToast('Select a Character or Guest Dummy to add a keyframe', 'error');
  }
  if (cutscene.events.length >= 200) return showToast('A cutscene can contain up to 200 keyframes', 'error');
  recordUndo();
  cutscene.events.push({
    id: makeId(),
    time: cutscenePlayhead,
    objectId: actor.id,
    action: $('#cutsceneAction').value,
    x: actor.x,
    y: actor.y,
    elevation: actor.elevation,
    rotation: actor.rotation,
    cameraZoom
  });
  cutscene.events.sort((a, b) => a.time - b.time);
  render();
  persist();
  showToast(`${$('#cutsceneAction').value} keyframe added`);
}

function createFightPreset() {
  if (project.objects.length + 2 > MAX_OBJECTS) return showToast(`A project can contain up to ${MAX_OBJECTS} objects`, 'error');
  recordUndo();
  const left = {
    id: makeId(), name: 'Fighter A', kind: 'GuestDummy', x: 42, y: 50, width: 3, height: 3,
    sizeY: 2.3, elevation: 0, rotation: 90, rotationX: 0, rotationZ: 0, color: '#4aa9e8',
    material: 'Plastic', locked: false, grouped: false, script: ''
  };
  const right = { ...left, id: makeId(), name: 'Fighter B', x: 58, rotation: -90, color: '#e65f76' };
  project.objects.push(left, right);
  const events = [
    { time: 0, object: left, action: 'Pose', x: 42, y: 50, rotation: 90 },
    { time: 0, object: right, action: 'Pose', x: 58, y: 50, rotation: -90 },
    { time: 0.8, object: left, action: 'Punch', x: 47, y: 50, rotation: 90 },
    { time: 1.1, object: right, action: 'Impact', x: 56, y: 50, rotation: -90 },
    { time: 1.8, object: left, action: 'Pose', x: 45, y: 50, rotation: 90 },
    { time: 2.1, object: right, action: 'Kick', x: 53, y: 50, rotation: -90 },
    { time: 2.4, object: left, action: 'Impact', x: 48, y: 50, rotation: 90 },
    { time: 3.2, object: left, action: 'Pose', x: 46, y: 50, rotation: 90 },
    { time: 3.2, object: right, action: 'Pose', x: 55, y: 50, rotation: -90 }
  ].map(cue => ({
    id: makeId(), time: cue.time, objectId: cue.object.id, action: cue.action,
    x: cue.x, y: cue.y, elevation: 0, rotation: cue.rotation, cameraZoom: cue.action === 'Impact' ? 1.35 : 1
  }));
  const cutscene = { id: makeId(), name: 'Fight Scene', duration: 4, events };
  project.cutscenes.push(cutscene);
  activeCutsceneId = cutscene.id;
  selectedId = left.id;
  selectedIds = new Set([left.id, right.id]);
  cutscenePlayhead = 0;
  render();
  persist();
  selectDock('cutscenePanel');
  log('Generated a two-actor fight cutscene with punch, kick, and impact beats.');
  showToast('Fight scene created');
}

function stopCutscenePlayback() {
  if (cutsceneAnimationFrame) cancelAnimationFrame(cutsceneAnimationFrame);
  cutsceneAnimationFrame = 0;
  if (cutsceneStartValues) {
    for (const [id, values] of cutsceneStartValues.objects) {
      const object = project.objects.find(item => item.id === id);
      if (object) Object.assign(object, values);
    }
    cameraZoom = cutsceneStartValues.cameraZoom;
    cameraPan = { ...cutsceneStartValues.cameraPan };
  }
  cutsceneStartValues = null;
  $('#playCutscene').textContent = '▶ Play';
  render();
}

function playCutscene() {
  const cutscene = currentCutscene();
  if (!cutscene || !cutscene.events.length) return showToast('Add at least one keyframe first', 'error');
  stopCutscenePlayback();
  cutsceneStartValues = {
    objects: new Map(project.objects.map(object => [object.id, {
      x: object.x, y: object.y, elevation: object.elevation, rotation: object.rotation
    }])),
    cameraZoom,
    cameraPan: { ...cameraPan }
  };
  cutsceneLastFrameTime = performance.now();
  $('#playCutscene').textContent = '■ Stop';
  log(`Playing cutscene "${cutscene.name}".`);
  const frame = now => {
    if (!currentCutscene() || !cutsceneStartValues) return;
    const elapsed = Math.max(0, (now - cutsceneLastFrameTime) / 1000);
    cutsceneLastFrameTime = now;
    const activeSlowMotion = [...cutscene.events].reverse().find(cue => cue.time <= cutscenePlayhead && cue.action === 'Slow Motion');
    const nextCueTime = cutscene.events.find(cue => cue.time > cutscenePlayhead)?.time ?? cutscene.duration;
    const slowMotionActive = activeSlowMotion && cutscenePlayhead < activeSlowMotion.time + 0.8 && cutscenePlayhead < nextCueTime;
    const time = Math.min(cutscene.duration, cutscenePlayhead + elapsed * (slowMotionActive ? 0.35 : 1));
    cutscenePlayhead = time;
    for (const [id, start] of cutsceneStartValues.objects) {
      const actor = project.objects.find(object => object.id === id);
      if (!actor) continue;
      const events = cutscene.events.filter(cue => cue.objectId === id);
      const previous = [...events].reverse().find(cue => cue.time <= time);
      const next = events.find(cue => cue.time > time);
      const from = previous || { time: 0, ...start, cameraZoom: cutsceneStartValues.cameraZoom };
      const to = next || from;
      const span = Math.max(0.001, to.time - from.time);
      const progress = previous && next ? Math.max(0, Math.min(1, (time - from.time) / span)) : previous ? 1 : 0;
      const ease = progress * progress * (3 - 2 * progress);
      for (const key of ['x', 'y', 'elevation', 'rotation']) {
        actor[key] = from[key] + (to[key] - from[key]) * ease;
      }
      const currentCue = previous;
      const group = worldObjects.get(id);
      if (currentCue) {
        const phase = ((time - currentCue.time) % 0.35) / 0.35;
        poseActor(group, currentCue.action, phase);
      } else {
        poseActor(group, 'Pose');
      }
    }
    const zoomCue = [...cutscene.events].reverse().find(cue => cue.time <= time && ['Impact', 'Camera Shake'].includes(cue.action));
    cameraZoom = zoomCue ? zoomCue.cameraZoom : cutsceneStartValues.cameraZoom;
    cameraPan = { ...cutsceneStartValues.cameraPan };
    if (zoomCue?.action === 'Camera Shake') cameraPan.x += Math.sin(now * 0.045) * 1.8;
    $('#cutscenePlayhead').value = String(time);
    $('#cutsceneTimeReadout').textContent = `${time.toFixed(1)}s`;
    renderScene();
    if (time >= cutscene.duration) return stopCutscenePlayback();
    cutsceneAnimationFrame = requestAnimationFrame(frame);
  };
  cutsceneAnimationFrame = requestAnimationFrame(frame);
}

function setPointerRay(event) {
  const rect = canvas.getBoundingClientRect();
  pointerNdc.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(pointerNdc, camera);
}

function canvasPoint(event, elevation = 0) {
  setPointerRay(event);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevation);
  const hit = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
  if (!hit) return { x: 50, y: 50 };
  return {
    x: Math.max(0, Math.min(100, 50 + hit.x * WORLD_SCALE)),
    y: Math.max(0, Math.min(100, 50 + hit.z * WORLD_SCALE))
  };
}

function selectedObjectAt(event) {
  if (!project || !worldObjects.size) return null;
  setPointerRay(event);
  const intersections = raycaster.intersectObjects([...worldObjects.values()], true);
  for (const intersection of intersections) {
    if (intersection.object.userData.selectionOutline) continue;
    let node = intersection.object;
    while (node && typeof node.userData.projectId !== 'string') node = node.parent;
    const object = project.objects.find(item => item.id === node?.userData.projectId);
    if (object) return object;
  }
  return null;
}

function addObject(kind = 'Part') {
  if (project.objects.length >= MAX_OBJECTS) {
    showToast(`A project can contain up to ${MAX_OBJECTS} objects`, 'error');
    return;
  }
  const object = {
    id: makeId(),
    name: kind === 'GuestDummy' ? `Guest Dummy ${project.objects.filter(item => item.kind === 'GuestDummy').length + 1}` : `${kind} ${project.objects.filter(item => item.kind === kind).length + 1}`,
    x: 50, y: 50, width: kind === 'Terrain' ? 38 : 16, height: kind === 'Terrain' ? 18 : 16,
    sizeY: objectWorldHeight({ kind, name: `${kind} 1` }),
    elevation: 0,
    rotation: 0,
    rotationX: 0,
    rotationZ: 0,
    color: kind === 'Terrain' ? '#57965b' : kind === 'Character' ? '#f0b44c' : kind === 'GuestDummy' ? '#d9aa69' : kind === 'GUI' ? '#cf5070' : '#8b72d6',
    kind,
    material: kind === 'Terrain' ? 'Grass' : 'Plastic',
    locked: false,
    script: kind.endsWith('Script') ? '-- Write Luau source here' : ''
  };
  recordUndo();
  project.objects.push(object);
  selectedId = object.id;
  selectedIds = new Set([object.id]);
  render();
  persist();
  log(`${object.kind === 'GuestDummy' ? 'Guest Dummy' : kind} "${object.name}" added.`);
  showToast(object.kind === 'GuestDummy' ? 'Guest Dummy added' : `${kind} added`, 'place');
  if (kind.endsWith('Script')) editScript(object);
}

function removeSelected() {
  const ids = new Set(selectedObjects().map(object => object.id));
  if (!ids.size) return showToast('Select an object first', 'error');
  recordUndo();
  project.objects = project.objects.filter(item => !ids.has(item.id));
  selectedId = null;
  selectedIds.clear();
  render();
  persist();
  log('Selected object deleted.');
  showToast('Object deleted');
}

function duplicateSelected() {
  const objects = selectedObjects();
  if (!objects.length) return showToast('Select an object first', 'error');
  if (project.objects.length + objects.length > MAX_OBJECTS) return showToast(`A project can contain up to ${MAX_OBJECTS} objects`, 'error');
  recordUndo();
  const duplicates = objects.map(object => ({
    ...object, id: makeId(), name: `${object.name} Copy`,
    x: Math.min(100, object.x + 5), y: Math.min(100, object.y + 5)
  }));
  project.objects.push(...duplicates);
  selectedIds = new Set(duplicates.map(object => object.id));
  selectedId = duplicates.at(-1).id;
  render();
  persist();
  log(`Duplicated ${duplicates.length} object${duplicates.length === 1 ? '' : 's'}.`);
  showToast(duplicates.length === 1 ? 'Object duplicated' : `${duplicates.length} objects duplicated`);
}

function exportProject(target = project) {
  const blob = new Blob([JSON.stringify(target, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${target.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'studio-dio-project'}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Project exported');
}

function removeProject(id) {
  const remaining = readProjectList().filter(item => item.id !== id);
  try {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(remaining));
    if (project?.id === id) localStorage.removeItem(PROJECT_KEY);
    renderSavedProjects();
    showToast('Project removed from this device');
  } catch (error) {
    console.error('Could not remove saved project:', error);
    showToast('Could not remove project', 'error');
  }
}

function beginImport() {
  $('#projectFile').click();
}

async function importProject(file) {
  try {
    const imported = normalizeProject(JSON.parse(await file.text()));
    openProject(imported, false);
    showToast('Project imported');
  } catch (error) {
    console.error('Could not import project:', error);
    log(`Import failed: ${error.message}`);
    showToast(error.message || 'Could not import project', 'error');
  }
}

function editScript(object) {
  $('#scriptText').value = object.script;
  const dialog = $('#scriptDialog');
  const before = historySnapshot();
  dialog.showModal();
  $('#saveScript').onclick = event => {
    event.preventDefault();
    object.script = $('#scriptText').value.slice(0, 100000);
    recordUndo(before);
    persist();
    dialog.close();
    log(`Script source saved on "${object.name}".`);
    showToast('Script source saved');
  };
  playSound('open');
}

function setTool(tool) {
  selectedTool = tool;
  document.querySelectorAll('[data-tool]').forEach(button => {
    button.classList.toggle('active', button.dataset.tool === tool);
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  });
  log(`${tool} tool selected.`);
  playSound('select');
}

function startGuestDummyPlaytest() {
  const savedDummy = project.objects.find(object => object.kind === 'GuestDummy');
  const spawn = project.objects.find(object => object.kind === 'SpawnLocation');
  const runtimeSource = savedDummy || {
    id: 'runtime-guest-dummy', name: 'Guest Dummy', kind: 'GuestDummy',
    x: spawn?.x ?? 50, y: spawn?.y ?? 50, width: 3, height: 3, sizeY: 2.3,
    elevation: spawn?.elevation ?? 0, rotation: 0, rotationX: 0, rotationZ: 0,
    color: '#d9aa69', material: 'Plastic'
  };
  const group = createObjectGroup({ ...runtimeSource, kind: 'Character' });
  group.position.set((runtimeSource.x - 50) / WORLD_SCALE, runtimeSource.elevation, (runtimeSource.y - 50) / WORLD_SCALE);
  group.rotation.y = -THREE.MathUtils.degToRad(runtimeSource.rotation || 0);
  group.scale.set(runtimeSource.width / WORLD_SCALE, 2.3 / 1.2, runtimeSource.height / WORLD_SCALE);
  group.traverse(child => {
    if (child.userData.selectionOutline) child.visible = false;
  });
  group.userData.runtimeGuestDummy = true;
  scene.add(group);
  testPlayer = { group, keys: new Set(), savedId: savedDummy?.id || null };
  $('#testControls').hidden = false;
  cameraZoom = Math.max(cameraZoom, 1.2);
  testMovementTimer = window.setInterval(updateGuestDummyMovement, 33);
  if (!savedDummy) log('Play-test spawned a temporary Guest Dummy at the starting spawn; add a Guest Dummy to keep one in the project.');
}

function stopGuestDummyPlaytest() {
  if (testMovementTimer) window.clearInterval(testMovementTimer);
  testMovementTimer = 0;
  testMovementKeys.clear();
  if (testPlayer?.group) {
    scene.remove(testPlayer.group);
    disposeObjectGroup(testPlayer.group);
  }
  testPlayer = null;
  $('#testControls').hidden = true;
}

function updateGuestDummyMovement() {
  if (!testPlayer || !testMode) return;
  const keys = testMovementKeys;
  const group = testPlayer.group;
  const speed = 0.06;
  const forward = (keys.has('forward') ? 1 : 0) - (keys.has('backward') ? 1 : 0);
  const strafe = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
  const yaw = cameraYaw;
  group.position.x += (Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * speed;
  group.position.z += (-Math.cos(yaw) * forward + Math.sin(yaw) * strafe) * speed;
  group.position.y += ((keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0)) * speed;
  group.rotation.y += ((keys.has('rotateRight') ? 1 : 0) - (keys.has('rotateLeft') ? 1 : 0)) * 0.035;
  renderScene();
}

function setTestMode() {
  testMode = !testMode;
  if (testMode) {
    stopCutscenePlayback();
    startGuestDummyPlaytest();
    editorView.classList.add('test-mode');
  } else {
    stopGuestDummyPlaytest();
    editorView.classList.remove('test-mode');
  }
  $('#playButton').textContent = testMode ? '■ Stop' : '▶ Test';
  $('#playButton').classList.toggle('test-active', testMode);
  renderScene();
  log(testMode ? 'Local Guest Dummy play-test started. Use WASD/arrows, Space/Shift, Q/E, or the touch pad.' : 'Local Guest Dummy play-test stopped.');
  showToast(testMode ? 'Guest Dummy play-test started' : 'Play-test stopped');
}

function hideEditorUi() {
  $('#editorView').classList.add('ui-hidden');
  $('.editor-layout').style.gridTemplateColumns = 'minmax(0, 1fr)';
  $('#showUiButton').hidden = false;
  resizeCanvas();
  showToast('Editing UI hidden');
}

function showEditorUi() {
  $('#editorView').classList.remove('ui-hidden');
  $('#showUiButton').hidden = true;
  applyPanelWidths();
  resizeCanvas();
  showToast('Editing UI restored');
}

async function toggleWorkspaceFullscreen() {
  try {
    if (!document.fullscreenElement) await $('.workspace-section').requestFullscreen();
    else await document.exitFullscreen();
  } catch {
    showToast('Fullscreen is not available on this device', 'error');
  }
}

function openMenu(name, trigger) {
  const menu = $('#menuPopup');
  if (!menu.hidden && menu.dataset.menu === name) {
    menu.hidden = true;
    playSound('click');
    return;
  }
  const choices = {
    File: [['New project', () => openHome('Templates')], ['Save', () => saveCurrent()], ['Import project', beginImport], ['Export project', () => exportProject()]],
    Edit: [['Duplicate selected', duplicateSelected], ['Delete selected', removeSelected]],
    View: [
      ['Toggle Explorer', () => togglePanel('explorerPanel')],
      ['Toggle Properties', () => togglePanel('propertiesPanel')],
      ['Hide UI', hideEditorUi],
      ['Show UI', showEditorUi],
      ['Fullscreen workspace', toggleWorkspaceFullscreen],
      ['Toggle bottom panel', toggleBottomDock],
      ['Restore default layout', restoreDefaultLayout]
    ],
    Plugins: [['No plugins installed', () => showToast('Plugin support is not configured yet', 'error')]],
    Test: [[testMode ? 'Stop test preview' : 'Start test preview', setTestMode]],
    Window: [
      ['Show Explorer', () => setPanelOpen('explorerPanel', true)],
      ['Show Properties', () => setPanelOpen('propertiesPanel', true)],
      ['Show Output', () => selectDock('outputPanel')],
      ['Show Toolbox', () => selectDock('assetsPanel')],
      ['Show Asset Manager', () => selectDock('assetManagerPanel')]
    ],
    Help: [['Keyboard shortcuts', () => showToast('Ctrl+S saves · Delete removes · Esc closes menus')]]
  };
  menu.replaceChildren();
  menu.dataset.menu = name;
  for (const [label, action] of choices[name] || []) {
    const button = document.createElement('button');
    button.className = 'menu-option';
    button.textContent = label;
    button.addEventListener('click', () => {
      menu.hidden = true;
      action();
    });
    menu.append(button);
  }
  menu.hidden = false;
  const rect = trigger.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 210))}px`;
  playSound('open');
}

function saveCurrent() {
  if (persist()) {
    log('Project saved on this device.');
    showToast('Project saved');
  }
}

function applyPanelWidths() {
  const layout = $('.editor-layout');
  if (!layout) return;
  const tablet = window.innerWidth <= 1100;
  const minExplorer = tablet ? 180 : 200;
  const maxExplorer = tablet ? 240 : 360;
  const minProperties = tablet ? 200 : 220;
  const maxProperties = tablet ? 280 : 380;
  let explorer = Math.min(maxExplorer, Math.max(minExplorer, panelWidths.explorer));
  let propertiesWidth = Math.min(maxProperties, Math.max(minProperties, panelWidths.properties));
  const sideRoom = Math.max(minExplorer + minProperties, window.innerWidth - (tablet ? 240 : 360) - 16);
  const overflow = Math.max(0, explorer + propertiesWidth - sideRoom);
  const reducible = explorer - minExplorer + propertiesWidth - minProperties;
  if (overflow && reducible) {
    explorer -= overflow * (explorer - minExplorer) / reducible;
    propertiesWidth -= overflow * (propertiesWidth - minProperties) / reducible;
  }
  effectivePanelWidths = { explorer: Math.round(explorer), properties: Math.round(propertiesWidth) };
  const explorerOpen = desktopPanelOpen.explorerPanel;
  const propertiesOpen = desktopPanelOpen.propertiesPanel;
  const explorerTrack = explorerOpen ? `${effectivePanelWidths.explorer}px` : '0px';
  const propertiesTrack = propertiesOpen ? `${effectivePanelWidths.properties}px` : '0px';
  const explorerGutter = explorerOpen ? '8px' : '0px';
  const propertiesGutter = propertiesOpen ? '8px' : '0px';
  layout.style.gridTemplateColumns = `${explorerTrack} ${explorerGutter} minmax(0, 1fr) ${propertiesGutter} ${propertiesTrack}`;

  for (const splitter of document.querySelectorAll('.panel-resizer')) {
    const side = splitter.dataset.resizePanel;
    const open = side === 'explorer' ? explorerOpen : propertiesOpen;
    splitter.hidden = compactEditor || !open;
    const value = side === 'explorer' ? effectivePanelWidths.explorer : effectivePanelWidths.properties;
    splitter.setAttribute('aria-valuenow', String(value));
    splitter.setAttribute('aria-valuemin', String(side === 'explorer' ? minExplorer : minProperties));
    splitter.setAttribute('aria-valuemax', String(side === 'explorer' ? maxExplorer : maxProperties));
  }
}

function applyPanelOpenState(id) {
  const panel = $(`#${id}`);
  const open = compactEditor ? mobilePanelOpen[id] : desktopPanelOpen[id];
  panel.hidden = !compactEditor && !open;
  panel.classList.toggle('mobile-open', compactEditor && open);
  const toggle = id === 'explorerPanel' ? $('#menuButton') : $('#propertiesButton');
  if (toggle) toggle.setAttribute('aria-expanded', String(open));
}

function setPanelOpen(id, open) {
  if (compactEditor) {
    mobilePanelOpen[id] = open;
    if (open) {
      for (const otherId of Object.keys(mobilePanelOpen)) {
        if (otherId !== id) mobilePanelOpen[otherId] = false;
        applyPanelOpenState(otherId);
      }
    } else {
      applyPanelOpenState(id);
    }
  } else {
    desktopPanelOpen[id] = open;
    applyPanelOpenState(id);
    applyPanelWidths();
  }
  resizeCanvas();
}

function togglePanel(id) {
  const open = compactEditor ? mobilePanelOpen[id] : desktopPanelOpen[id];
  setPanelOpen(id, !open);
}

function restoreDefaultLayout() {
  panelWidths = { ...DEFAULT_PANEL_WIDTHS };
  desktopPanelOpen.explorerPanel = true;
  desktopPanelOpen.propertiesPanel = true;
  mobilePanelOpen.explorerPanel = false;
  mobilePanelOpen.propertiesPanel = false;
  if ($('#editorView').classList.contains('ui-hidden')) showEditorUi();
  $('.output-dock').hidden = false;
  $('#toggleDockButton').setAttribute('aria-pressed', 'true');
  applyPanelOpenState('explorerPanel');
  applyPanelOpenState('propertiesPanel');
  applyPanelWidths();
  savePanelWidths();
  selectDock('outputPanel');
  resizeCanvas();
  showToast('Default editor layout restored');
}

function startPanelResize(event) {
  if (compactEditor || event.button !== 0) return;
  const splitter = event.currentTarget;
  const side = splitter.dataset.resizePanel;
  const startX = event.clientX;
  const startWidth = effectivePanelWidths[side];
  const direction = side === 'explorer' ? 1 : -1;
  event.preventDefault();
  splitter.setPointerCapture(event.pointerId);
  const move = moveEvent => {
    panelWidths[side] = startWidth + direction * (moveEvent.clientX - startX);
    applyPanelWidths();
    resizeCanvas();
  };
  const finish = () => {
    splitter.removeEventListener('pointermove', move);
    splitter.removeEventListener('pointerup', finish);
    splitter.removeEventListener('pointercancel', finish);
    savePanelWidths();
  };
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', finish);
  splitter.addEventListener('pointercancel', finish);
}

function resizePanelWithKeyboard(event) {
  const side = event.currentTarget.dataset.resizePanel;
  const direction = side === 'explorer' ? 1 : -1;
  if (event.key === 'Home') {
    event.preventDefault();
    panelWidths[side] = DEFAULT_PANEL_WIDTHS[side];
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    panelWidths[side] = effectivePanelWidths[side] + direction * (event.key === 'ArrowRight' ? 12 : -12);
  } else {
    return;
  }
  applyPanelWidths();
  savePanelWidths();
  resizeCanvas();
}

function updateResponsiveLayout() {
  const nextCompact = window.matchMedia('(max-width: 680px), (max-height: 500px) and (orientation: landscape) and (max-width: 1100px)').matches;
  if (nextCompact !== compactEditor) {
    compactEditor = nextCompact;
    mobilePanelOpen.explorerPanel = false;
    mobilePanelOpen.propertiesPanel = false;
  }
  applyPanelOpenState('explorerPanel');
  applyPanelOpenState('propertiesPanel');
  applyPanelWidths();
  resizeCanvas();
}

function selectDock(id) {
  $('.output-dock').hidden = false;
  $('#toggleDockButton').setAttribute('aria-pressed', 'true');
  document.querySelectorAll('.dock-content').forEach(panel => { panel.hidden = panel.id !== id; });
  document.querySelectorAll('.dock-tab').forEach(button => button.classList.toggle('active', button.dataset.dock === id));
  playSound('select');
}

function toggleBottomDock() {
  const dock = $('.output-dock');
  dock.hidden = !dock.hidden;
  $('#toggleDockButton').setAttribute('aria-pressed', String(!dock.hidden));
  resizeCanvas();
  playSound('click');
}

function act(action) {
  const object = project?.objects.find(item => item.id === selectedId);
  switch (action) {
    case 'add-part': addObject('Part'); break;
    case 'add-terrain': addObject('Terrain'); break;
    case 'add-character': addObject('Character'); break;
    case 'add-guest-dummy': addObject('GuestDummy'); break;
    case 'add-gui': addObject('GUI'); break;
    case 'add-script': addObject('Script'); break;
    case 'add-local-script': addObject('LocalScript'); break;
    case 'add-module-script': addObject('ModuleScript'); break;
    case 'import': beginImport(); break;
    case 'color':
      if (!object) return showToast('Select an object first', 'error');
      $('#colorPicker').value = object.color;
      $('#colorPicker').click();
      break;
    case 'group':
      if (!object) return showToast('Select an object first', 'error');
      recordUndo();
      object.grouped = !object.grouped;
      render();
      persist();
      showToast(object.grouped ? 'Object added to the current group' : 'Object removed from the group');
      break;
    case 'lock':
      if (!object) return showToast('Select an object first', 'error');
      recordUndo();
      object.locked = !object.locked;
      render();
      persist();
      showToast(object.locked ? 'Object locked' : 'Object unlocked');
      break;
    case 'profile': showToast('Sign-in is not configured in this build', 'error'); break;
    case 'home': openHome('Templates'); break;
    case 'material':
      if (!object) return showToast('Select an object first', 'error');
      recordUndo();
      object.material = ({ Plastic: 'Metal', Metal: 'Wood', Wood: 'Neon', Neon: 'Plastic' })[object.material] || 'Plastic';
      render();
      persist();
      showToast(`Material changed to ${object.material}`);
      break;
    default: break;
  }
}

function startWorkspacePointer(event) {
  event.preventDefault();
  if (testMode) return;
  canvas.setPointerCapture(event.pointerId);
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (activePointers.size > 1) {
    const points = [...activePointers.values()];
    dragging = {
      type: 'pinch',
      startDistance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y),
      startCenter: {
        x: (points[0].x + points[1].x) / 2,
        y: (points[0].y + points[1].y) / 2
      },
      zoom: cameraZoom,
      pan: { ...cameraPan }
    };
    return;
  }
  if (event.button === 2 || cameraOrbitMode) {
    dragging = { type: 'orbit', startX: event.clientX, startY: event.clientY, yaw: cameraYaw, pitch: cameraPitch };
    return;
  }
  if (event.button === 1 || (event.shiftKey && !event.ctrlKey && !event.metaKey)) {
    dragging = { type: 'pan', startX: event.clientX, startY: event.clientY, panX: cameraPan.x, panY: cameraPan.y };
    return;
  }
  const object = selectedObjectAt(event);
  if (object && (event.ctrlKey || event.metaKey || multiSelectMode)) {
    selectedIds.add(object.id);
    selectedId = object.id;
  } else if (object) {
    selectedIds = new Set([object.id]);
    selectedId = object.id;
  } else {
    selectedId = null;
    selectedIds.clear();
  }
  const movableSelection = selectedObjects().filter(item => !item.locked);
  if (object && !object.locked && movableSelection.length && selectedIds.has(object.id)) {
    const point = canvasPoint(event, object.elevation);
    dragging = {
      type: 'object',
      before: historySnapshot(),
      objects: movableSelection.map(item => ({
        id: item.id, x: item.x, y: item.y, width: item.width, height: item.height,
        elevation: item.elevation, rotation: item.rotation
      })),
      tool: selectedTool,
      start: point,
      elevation: object.elevation
    };
  } else {
    dragging = object ? null : { type: 'pan', startX: event.clientX, startY: event.clientY, panX: cameraPan.x, panY: cameraPan.y };
  }
  render();
  playSound(object ? 'select' : 'click');
}

function moveWorkspacePointer(event) {
  if (activePointers.has(event.pointerId)) {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  if (!dragging) return;
  if (dragging.type === 'pinch') {
    const points = [...activePointers.values()];
    if (points.length < 2) return;
    const distance = Math.max(1, dragging.startDistance);
    const currentDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    const center = {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2
    };
    cameraZoom = Math.max(0.6, Math.min(2.5, dragging.zoom * currentDistance / distance));
    cameraPan = {
      x: dragging.pan.x + center.x - dragging.startCenter.x,
      y: dragging.pan.y + center.y - dragging.startCenter.y
    };
    renderScene();
    return;
  }
  if (dragging.type === 'orbit') {
    cameraYaw = dragging.yaw + (event.clientX - dragging.startX) * 0.008;
    cameraPitch = Math.max(0.08, Math.min(1.42, dragging.pitch + (event.clientY - dragging.startY) * 0.004));
    renderScene();
    return;
  }
  if (dragging.type === 'pan') {
    cameraPan = { x: dragging.panX + event.clientX - dragging.startX, y: dragging.panY + event.clientY - dragging.startY };
    renderScene();
    return;
  }
  const selected = dragging.objects
    .map(snapshot => ({ snapshot, object: project.objects.find(item => item.id === snapshot.id) }))
    .filter(item => item.object);
  if (!selected.length) return;
  const point = canvasPoint(event, dragging.elevation);
  const dx = point.x - dragging.start.x;
  const dy = point.y - dragging.start.y;
  const snap = gridSnap ? gridSnapStep * WORLD_SCALE : 0;
  for (const { snapshot, object: target } of selected) {
    if (dragging.tool === 'Scale') {
      target.width = Math.max(2, Math.min(100, snapshot.width + dx));
      target.height = Math.max(2, Math.min(100, snapshot.height + dy));
    } else if (dragging.tool === 'Rotate') {
      target.rotation = snapshot.rotation + dx * 3;
    } else {
      let nextX = Math.max(0, Math.min(100, snapshot.x + dx));
      let nextY = Math.max(0, Math.min(100, snapshot.y + dy));
      if (snap) {
        nextX = 50 + Math.round((nextX - 50) / snap) * snap;
        nextY = 50 + Math.round((nextY - 50) / snap) * snap;
      }
      target.x = nextX;
      target.y = nextY;
    }
  }
  renderScene();
}

function finishWorkspacePointer(event) {
  if (event?.pointerId !== undefined) activePointers.delete(event.pointerId);
  if (dragging?.type === 'pinch') {
    dragging = null;
    renderScene();
    return;
  }
  if (dragging?.type === 'object') {
    if (dragging.before !== historySnapshot()) recordUndo(dragging.before);
    persist();
    renderProperties();
  }
  dragging = null;
}

document.querySelectorAll('.nav-item').forEach(button => button.addEventListener('click', () => switchHomePage(button.dataset.page)));
document.querySelectorAll('.category').forEach(button => button.addEventListener('click', () => {
  currentCategory = button.dataset.category;
  document.querySelectorAll('.category').forEach(item => item.classList.toggle('active', item === button));
  renderHome();
  playSound('select');
}));
$('#homeSearch').addEventListener('input', renderHome);
$('#settingsButton').addEventListener('click', () => {
  $('#soundEnabled').checked = settings.sounds;
  $('#soundVolume').value = settings.volume;
  $('#aiBackendUrl').value = aiConfig?.backendUrl || '';
  setAIStatus(aiConfig?.token
    ? 'Connected for this session'
    : aiConfig ? 'Backend saved. Enter your key to connect.' : 'Backend not connected. Deploy the Cloudflare Worker first.',
  Boolean(aiConfig?.token));
  $('#settingsDialog').showModal();
  playSound('open');
});
$('#soundEnabled').addEventListener('change', event => {
  settings.sounds = event.target.checked;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (error) {
    console.error('Could not save sound settings:', error);
    showToast('Could not save sound settings', 'error');
  }
  playSound('click');
});
$('#soundVolume').addEventListener('input', event => {
  settings.volume = Number(event.target.value);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (error) {
    console.error('Could not save sound settings:', error);
    showToast('Could not save sound settings', 'error');
  }
});
$('#settingsDialog').addEventListener('close', () => { $('#aiApiKey').value = ''; });
$('#aiConnectButton').addEventListener('click', connectAI);
$('#aiTestButton').addEventListener('click', testAIConnection);
$('#aiDisconnectButton').addEventListener('click', disconnectAI);
$('#aiModelSelect').addEventListener('change', () => {
  if (!aiConfig) return;
  aiConfig.model = $('#aiModelSelect').value;
  persistAIConfig();
});
$('#assistantToggle').addEventListener('click', async () => {
  const panel = $('#assistantPanel');
  panel.hidden = !panel.hidden;
  if (panel.hidden) {
    playSound('click');
    return;
  }
  playSound('open');
  if (!aiConfig?.token) {
    setAIStatus(aiConfig ? 'Enter your OpenAI key in AI Connections to start.' : 'Connect OpenAI in AI Connections to start.', false);
    return;
  }
  setAIStatus('Checking secure backend...', true);
  try {
    const count = await loadAIModels();
    setAIStatus(`Connected · ${count} models available`, true);
    if (!$('#assistantMessages').children.length) {
      appendAssistantMessage('assistant', 'Hi! I can answer questions in Chat mode or propose supported project edits in Edit mode.');
    }
  } catch (error) {
    setAIStatus(error.message, false);
    console.error('Could not restore the AI connection:', error);
  }
});
$('#assistantClose').addEventListener('click', () => { $('#assistantPanel').hidden = true; playSound('click'); });
$('#assistantSettings').addEventListener('click', () => $('#settingsButton').click());
document.querySelectorAll('[data-ai-mode]').forEach(button => button.addEventListener('click', () => {
  aiMode = button.dataset.aiMode;
  document.querySelectorAll('[data-ai-mode]').forEach(tab => tab.classList.toggle('active', tab === button));
  $('#assistantInput').placeholder = aiMode === 'edit' ? 'Describe a change to make in this project...' : 'Ask Dio about your project...';
  playSound('select');
}));
$('#assistantForm').addEventListener('submit', event => {
  event.preventDefault();
  sendAssistantMessage($('#assistantInput').value);
});
$('#assistantInput').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    $('#assistantForm').requestSubmit();
  }
});
$('#importFromHome').addEventListener('click', beginImport);
$('#cloudExport').addEventListener('click', () => {
  const backup = new Blob([JSON.stringify(readProjectList(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(backup);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'studio-dio-backup.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Local project backup exported');
});
$('#projectFile').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (file) await importProject(file);
  event.target.value = '';
});
$('#homeButton').addEventListener('click', () => openHome('Files'));
$('#saveButton').addEventListener('click', saveCurrent);
$('#menuButton').addEventListener('click', () => togglePanel('explorerPanel'));
$('#propertiesButton').addEventListener('click', () => togglePanel('propertiesPanel'));
$('#deleteObject').addEventListener('click', removeSelected);
$('#playButton').addEventListener('click', setTestMode);
$('#toggleDockButton').addEventListener('click', toggleBottomDock);
$('#explorerSearch').addEventListener('input', renderObjectList);
$('#propertySearch').addEventListener('input', renderProperties);
$('#toolboxSearch').addEventListener('input', event => {
  const query = event.target.value.trim().toLowerCase();
  document.querySelectorAll('.toolbox-items .asset-action').forEach(button => {
    button.hidden = !button.dataset.assetName.toLowerCase().includes(query);
  });
});
$('#exportProjectAssets').addEventListener('click', () => exportProject());
$('#zoomIn').addEventListener('click', () => { cameraZoom = Math.min(2.5, cameraZoom + 0.15); renderScene(); playSound('click'); });
$('#zoomOut').addEventListener('click', () => { cameraZoom = Math.max(0.6, cameraZoom - 0.15); renderScene(); playSound('click'); });
$('#resetCamera').addEventListener('click', () => { cameraZoom = 1; cameraPan = { x: 0, y: 0 }; cameraYaw = 0; cameraPitch = 0.86; renderScene(); });
$('#hideUiButton').addEventListener('click', hideEditorUi);
$('#showUiButton').addEventListener('click', showEditorUi);
$('#fullscreenWorkspace').addEventListener('click', toggleWorkspaceFullscreen);
$('#gridSnapButton').addEventListener('click', () => {
  gridSnap = !gridSnap;
  $('#gridSnapButton').textContent = `Snap: ${gridSnap ? 'On' : 'Off'}`;
  showToast(`Grid snapping ${gridSnap ? 'enabled' : 'disabled'}`);
});
$('#gridSnapStep').addEventListener('change', event => {
  gridSnapStep = Number(event.target.value);
  showToast(`Grid spacing set to ${gridSnapStep} stud${gridSnapStep === 1 ? '' : 's'}`);
});
$('#undoButton').addEventListener('click', undo);
$('#redoButton').addEventListener('click', redo);
$('#multiSelectButton').addEventListener('click', event => {
  multiSelectMode = !multiSelectMode;
  event.currentTarget.textContent = `Multi: ${multiSelectMode ? 'On' : 'Off'}`;
  event.currentTarget.classList.toggle('test-active', multiSelectMode);
  event.currentTarget.setAttribute('aria-pressed', String(multiSelectMode));
  if (!multiSelectMode && selectedId) selectedIds = new Set([selectedId]);
  render();
});
$('#orbitCameraButton').addEventListener('click', event => {
  cameraOrbitMode = !cameraOrbitMode;
  event.currentTarget.classList.toggle('test-active', cameraOrbitMode);
  event.currentTarget.setAttribute('aria-pressed', String(cameraOrbitMode));
  showToast(`Camera orbit ${cameraOrbitMode ? 'enabled' : 'disabled'}`);
});
document.querySelectorAll('[data-test-move]').forEach(button => {
  const key = button.dataset.testMove;
  const press = event => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (testMode) testMovementKeys.add(key);
  };
  const release = event => {
    event.preventDefault();
    testMovementKeys.delete(key);
  };
  button.addEventListener('pointerdown', press);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
});
$('#newCutscene').addEventListener('click', () => createCutscene());
$('#fightPreset').addEventListener('click', createFightPreset);
$('#addCutsceneKeyframe').addEventListener('click', addCutsceneKeyframe);
$('#playCutscene').addEventListener('click', () => cutsceneStartValues ? stopCutscenePlayback() : playCutscene());
$('#cutsceneSelect').addEventListener('change', event => {
  activeCutsceneId = event.target.value || null;
  cutscenePlayhead = 0;
  renderCutscenes();
});
$('#cutscenePlayhead').addEventListener('input', event => {
  cutscenePlayhead = Number(event.target.value);
  $('#cutsceneTimeReadout').textContent = `${cutscenePlayhead.toFixed(1)}s`;
  renderCutscenes();
});
$('#generateStudioLink').addEventListener('click', () => generateStudioSession(false));
$('#generateTouchCode').addEventListener('click', () => generateStudioSession(true));
$('#copyStudioLink').addEventListener('click', () => copyText($('#studioLink').value, 'Studio Link'));
$('#copyTouchCode').addEventListener('click', () => copyText($('#touchCode').value, 'Touch Code'));
$('#openStudioConnection').addEventListener('click', () => {
  if (!studioSession?.link) return;
  window.open(studioSession.link, '_blank', 'noopener,noreferrer');
});
$('#joinStudioSession').addEventListener('click', () => joinStudioSession('', $('#joinTouchCode').value));
$('#skipIntro').addEventListener('click', () => {
  clearTimeout(introTimer);
  $('#introOverlay').hidden = true;
  playSound('click');
});
canvas.addEventListener('pointerdown', startWorkspacePointer);
canvas.addEventListener('pointermove', moveWorkspacePointer);
canvas.addEventListener('pointerup', finishWorkspacePointer);
canvas.addEventListener('pointercancel', finishWorkspacePointer);
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  cameraZoom = Math.max(0.6, Math.min(2.5, cameraZoom + (event.deltaY < 0 ? 0.08 : -0.08)));
  renderScene();
}, { passive: false });
document.querySelectorAll('[data-tool]').forEach(button => button.addEventListener('click', () => setTool(button.dataset.tool)));
document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => act(button.dataset.action)));
document.querySelectorAll('[data-menu]').forEach(button => button.addEventListener('click', () => openMenu(button.dataset.menu, button)));
document.querySelectorAll('.ribbon-tab').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('.ribbon-tab').forEach(tab => tab.classList.toggle('active', tab === button));
  log(`${button.dataset.ribbon} tools selected.`);
  if (button.dataset.ribbon === 'Avatar') addObject('Character');
  else if (button.dataset.ribbon === 'UI') addObject('GUI');
  else if (button.dataset.ribbon === 'Script') {
    const selected = project.objects.find(item => item.id === selectedId);
    if (selected?.kind === 'Script') editScript(selected);
    else addObject('Script');
  } else if (button.dataset.ribbon === 'Plugins') showToast('Plugin support is not configured yet', 'error');
  else playSound('select');
}));
document.querySelectorAll('[data-panel]').forEach(button => button.addEventListener('click', () => togglePanel(button.dataset.panel)));
document.querySelectorAll('[data-dock]').forEach(button => button.addEventListener('click', () => selectDock(button.dataset.dock)));
document.querySelectorAll('.panel-resizer').forEach(splitter => {
  splitter.addEventListener('pointerdown', startPanelResize);
  splitter.addEventListener('keydown', resizePanelWithKeyboard);
});
$('#colorPicker').addEventListener('input', event => {
  const objects = selectedObjects();
  if (!objects.length) return;
  $('#colorPicker').dataset.history ??= historySnapshot();
  for (const object of objects) object.color = event.target.value;
  render();
  persist();
});
$('#colorPicker').addEventListener('change', () => {
  recordUndo($('#colorPicker').dataset.history);
  delete $('#colorPicker').dataset.history;
});
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.menu-popup, .menu-trigger')) $('#menuPopup').hidden = true;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') $('#menuPopup').hidden = true;
  const textEditing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (testMode && !textEditing) {
    const movement = {
      w: 'forward', ArrowUp: 'forward',
      s: 'backward', ArrowDown: 'backward',
      a: 'left', ArrowLeft: 'left',
      d: 'right', ArrowRight: 'right',
      ' ': 'up', Spacebar: 'up',
      Shift: 'down',
      q: 'rotateLeft', e: 'rotateRight'
    }[event.key] || ({
      Q: 'rotateLeft', E: 'rotateRight', W: 'forward', A: 'left', S: 'backward', D: 'right'
    })[event.key];
    if (movement) {
      event.preventDefault();
      testMovementKeys.add(movement);
      return;
    }
    if (event.key === 'Escape') {
      setTestMode();
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !textEditing) {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y' && !textEditing) {
    event.preventDefault();
    redo();
    return;
  }
  if (project && editorView && !editorView.hidden) {
    if (event.key.toLowerCase() === 'q') cameraYaw -= 0.08;
    if (event.key.toLowerCase() === 'e') cameraYaw += 0.08;
    if (event.key === 'ArrowLeft') cameraPan.x -= 12;
    if (event.key === 'ArrowRight') cameraPan.x += 12;
    if (event.key === 'ArrowUp') cameraPan.y -= 12;
    if (event.key === 'ArrowDown') cameraPan.y += 12;
    if (['q', 'e', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key.toLowerCase()) ||
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) renderScene();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    if (project) saveCurrent();
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && !textEditing && project) {
    removeSelected();
  }
});
document.addEventListener('keyup', event => {
  const movement = {
    w: 'forward', ArrowUp: 'forward',
    s: 'backward', ArrowDown: 'backward',
    a: 'left', ArrowLeft: 'left',
    d: 'right', ArrowRight: 'right',
    ' ': 'up', Spacebar: 'up',
    Shift: 'down', q: 'rotateLeft', Q: 'rotateLeft',
    e: 'rotateRight', E: 'rotateRight'
  }[event.key];
  if (movement) testMovementKeys.delete(movement);
});
window.addEventListener('blur', () => testMovementKeys.clear());
window.addEventListener('resize', updateResponsiveLayout);
document.addEventListener('fullscreenchange', resizeCanvas);

applyPanelOpenState('explorerPanel');
applyPanelOpenState('propertiesPanel');
applyPanelWidths();
$('#soundEnabled').checked = settings.sounds;
$('#soundVolume').value = settings.volume;
$('#aiBackendUrl').value = aiConfig?.backendUrl || '';
if (aiConfig) persistAIConfig();
setAIStatus(aiConfig?.token
  ? 'Connected for this session'
  : aiConfig ? 'Backend saved. Enter your key to connect.' : 'Backend not connected. Deploy the Cloudflare Worker first.',
Boolean(aiConfig?.token));
renderStudioSession();
renderHome();
const studioLinkMatch = window.location.pathname.match(/^\/connect\/([^/]+)\/?$/);
if (studioLinkMatch) joinStudioSession(decodeURIComponent(studioLinkMatch[1]), '');
const previousProject = readCurrentProject();
if (previousProject) {
  project = previousProject;
  selectedId = project.objects[0]?.id || null;
  selectedIds = new Set(selectedId ? [selectedId] : []);
  persist();
}
updateHistoryButtons();
