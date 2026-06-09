// public/js/app.js
// Frontend — Dominó Cubano

'use strict';

// ══════════════ STATE ══════════════
const state = {
  socket: null,
  roomId: null,
  mySlot: null,
  playerName: null,
  pendingMode: null, // 'create' | 'join'

  // Game state (received from server)
  miMano: [],
  mesa: [],
  turno: null,
  pozoCount: 0,
  fichasOponente: 0,
  extremos: null,
  puntos: { 1: 0, 2: 0 },
  meta: 100,
  nombres: { 1: 'Jugador 1', 2: 'Jugador 2' },

  // UI state
  selectedTileIndex: null,
  canDraw: false,
  canPass: false,
  timerInterval: null,
  turnStartTime: null,
  TURN_TIMEOUT_MS: 60000,
};

// ══════════════ HELPERS ══════════════
function sanitizeText(t) {
  return String(t).replace(/[<>&"']/g, '').substring(0, 50);
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function showOverlay(id) {
  document.getElementById(id).classList.remove('hidden');
}

function hideOverlay(id) {
  document.getElementById(id).classList.add('hidden');
}

let toastTimeout = null;
function showToast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = sanitizeText(msg);
  el.className = `toast${type ? ' ' + type : ''}`;
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => el.classList.add('hidden'), 3000);
}

// ══════════════ PIP RENDERER ══════════════
function makePipGrid(value) {
  const div = document.createElement('div');
  div.className = `pip-grid pips-${value}`;
  const count = parseInt(value);
  for (let i = 0; i < count; i++) {
    const pip = document.createElement('span');
    pip.className = 'pip';
    div.appendChild(pip);
  }
  return div;
}

// ══════════════ TILE RENDERER ══════════════
function createTileElement({ a, b }, options = {}) {
  const { orientation = 'vertical', clickable = false, selected = false, disabled = false } = options;

  const isDouble = a === b;
  const div = document.createElement('div');

  let cls = 'domino';
  if (orientation === 'vertical') cls += ' vertical';
  else if (orientation === 'horizontal') cls += isDouble ? ' double-on-table' : ' horizontal';

  if (clickable) cls += ' playable';
  if (selected) cls += ' selected';
  if (disabled) cls += ' disabled';
  div.className = cls;

  // For horizontal, a is on left; for vertical a is on top
  // a and b come from the server's FichaEnMesa.izquierda/derecha or just the raw tile
  const halfA = document.createElement('div');
  halfA.className = 'dom-half';
  halfA.appendChild(makePipGrid(a));

  const divider = document.createElement('div');
  divider.className = 'dom-divider';

  const halfB = document.createElement('div');
  halfB.className = 'dom-half';
  halfB.appendChild(makePipGrid(b));

  div.appendChild(halfA);
  div.appendChild(divider);
  div.appendChild(halfB);

  return div;
}

function createFacedownTile() {
  const div = document.createElement('div');
  div.className = 'domino facedown';
  return div;
}

// ══════════════ RENDER HAND ══════════════
function renderMyHand() {
  const container = document.getElementById('my-hand');
  container.innerHTML = '';

  const isMyTurn = state.turno === state.mySlot;
  const ext = state.extremos;

  state.miMano.forEach((tile, index) => {
    const canPlay = ext ? (tile.a === ext.izq || tile.b === ext.izq || tile.a === ext.der || tile.b === ext.der) : !state.mesa.length;
    const isSelected = state.selectedTileIndex === index;

    const el = createTileElement(tile, {
      orientation: 'vertical',
      clickable: isMyTurn && canPlay,
      selected: isSelected,
      disabled: isMyTurn && !canPlay,
    });

    if (isMyTurn && canPlay) {
      el.addEventListener('click', () => handleTileClick(index, tile));
    }

    container.appendChild(el);
  });

  document.getElementById('count-p1').textContent = state.miMano.length;
}

function renderOpponentHand() {
  const container = document.getElementById('opponent-hand');
  container.innerHTML = '';
  for (let i = 0; i < state.fichasOponente; i++) {
    container.appendChild(createFacedownTile());
  }
  document.getElementById('count-p2').textContent = state.fichasOponente;
}

// ══════════════ RENDER BOARD ══════════════
function renderBoard() {
  const container = document.getElementById('game-table');
  // Always clear completely — the hint div lives here and gets removed by
  // innerHTML='', so we recreate it dynamically to avoid getElementById
  // returning null on the second render (which crashed the function silently).
  container.innerHTML = '';

  if (!state.mesa || state.mesa.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'table-empty-hint';
    hint.textContent = 'La mesa está vacía';
    container.appendChild(hint);
    return;
  }

  state.mesa.forEach((fichaEnMesa, idx) => {
    const { izquierda: a, derecha: b } = fichaEnMesa;
    const el = createTileElement({ a, b }, { orientation: 'horizontal' });
    if (idx === state.mesa.length - 1) el.classList.add('placing');
    container.appendChild(el);
  });

  // Auto-scroll: smoothly center the most recently placed tile in the board viewport
  requestAnimationFrame(() => {
    const wrapper = container.parentElement;
    const placing = container.querySelector('.placing');
    if (!wrapper || !placing) return;
    const tileCenter = placing.offsetLeft + placing.offsetWidth / 2;
    const scrollTarget = tileCenter - wrapper.offsetWidth / 2;
    wrapper.scrollTo({ left: Math.max(0, scrollTarget), behavior: 'smooth' });
  });
}

// ══════════════ UPDATE UI ══════════════
function updateUI() {
  renderMyHand();
  renderOpponentHand();
  renderBoard();

  // Scores
  document.getElementById('score-p1').textContent = `${state.puntos[state.mySlot] ?? 0} pts`;
  const opSlot = state.mySlot === 1 ? 2 : 1;
  document.getElementById('score-p2').textContent = `${state.puntos[opSlot] ?? 0} pts`;
  document.getElementById('pool-count').textContent = state.pozoCount;
  document.getElementById('meta-pts').textContent = state.meta;

  // Names
  document.getElementById('name-p1').textContent = sanitizeText(state.nombres[state.mySlot] || 'Tú');
  document.getElementById('name-p2').textContent = sanitizeText(state.nombres[opSlot] || 'Oponente');

  updateTurnUI();
  updateActionButtons();
}

function updateTurnUI() {
  const isMyTurn = state.turno === state.mySlot;
  const turnText = document.getElementById('turn-text');

  if (isMyTurn) {
    turnText.textContent = '🎲 Tu turno — elige una ficha';
    turnText.className = 'turn-text my-turn';
    startTimerBar();
  } else {
    const opSlot = state.mySlot === 1 ? 2 : 1;
    const opName = sanitizeText(state.nombres[opSlot] || 'Oponente');
    turnText.textContent = `⏳ Turno de ${opName}…`;
    turnText.className = 'turn-text';
    stopTimerBar();
  }
}

function updateActionButtons() {
  const isMyTurn = state.turno === state.mySlot;
  const btnDraw = document.getElementById('btn-draw');
  const btnPass = document.getElementById('btn-pass');
  const actionMsg = document.getElementById('action-msg');

  btnDraw.classList.add('hidden');
  btnPass.classList.add('hidden');
  actionMsg.textContent = '';

  if (!isMyTurn) return;

  // Check if any tile can be played
  const ext = state.extremos;
  const hasPlayable = state.miMano.some(t =>
    !ext || t.a === ext.izq || t.b === ext.izq || t.a === ext.der || t.b === ext.der || state.mesa.length === 0
  );

  if (!hasPlayable) {
    if (state.pozoCount > 0) {
      btnDraw.classList.remove('hidden');
      actionMsg.textContent = 'No tienes fichas válidas. Roba del pozo.';
    } else {
      btnPass.classList.remove('hidden');
      actionMsg.textContent = 'Pozo vacío. Debes pasar.';
    }
  }
}

// ══════════════ TIMER BAR (disabled — unlimited turn time) ══════════════
function startTimerBar() { /* no-op */ }
function stopTimerBar() { /* no-op */ }

// ══════════════ TILE INTERACTION ══════════════
function handleTileClick(index, tile) {
  if (state.turno !== state.mySlot) return;

  state.selectedTileIndex = index;

  // Determine which sides are available
  const ext = state.extremos;
  if (!ext || state.mesa.length === 0) {
    // First move or empty board — just play
    playSide(index, 'der');
    return;
  }

  const fitsLeft  = tile.a === ext.izq || tile.b === ext.izq;
  const fitsRight = tile.a === ext.der || tile.b === ext.der;

  if (fitsLeft && fitsRight && ext.izq !== ext.der) {
    // Need to ask
    showSideSelector(index);
  } else if (fitsLeft) {
    playSide(index, 'izq');
  } else if (fitsRight) {
    playSide(index, 'der');
  }

  renderMyHand(); // Update selection highlight
}

let pendingPlayIndex = null;
function showSideSelector(index) {
  pendingPlayIndex = index;
  document.getElementById('side-selector').classList.remove('hidden');
}

function hideSideSelector() {
  document.getElementById('side-selector').classList.add('hidden');
  pendingPlayIndex = null;
}

function playSide(index, lado) {
  state.socket.emit('play_tile', { fichaIndex: index, lado });
  state.selectedTileIndex = null;
  hideSideSelector();
}

// ══════════════ SOCKET SETUP ══════════════
function initSocket() {
  if (state.socket) return;

  state.socket = io({ transports: ['websocket', 'polling'] });
  const s = state.socket;

  s.on('connect', () => console.log('[Socket] Conectado:', s.id));
  s.on('disconnect', () => showToast('Conexión perdida. Reconectando…', 'warn'));
  s.on('reconnect', () => showToast('Reconectado ✓', 'success'));

  s.on('error_general', (data) => showToast(sanitizeText(data?.message || 'Error'), 'warn'));

  // Room events
  s.on('room_created', (data) => {
    state.roomId = data.roomId;
    state.mySlot = data.slot;
    document.getElementById('lobby-code').textContent = data.roomId;
    showScreen('screen-lobby');
  });

  s.on('player_joined', (data) => {
    showToast(`${sanitizeText(data.playerName)} se unió. ¡Iniciando partida!`, 'success');
  });

  s.on('room_joined', (data) => {
    state.roomId = data.roomId;
    state.mySlot = data.slot;
    // Game will start automatically via game_start event
  });

  s.on('join_error', (data) => {
    const el = document.getElementById('join-error');
    el.textContent = sanitizeText(data.message || 'Error al unirse');
    el.classList.remove('hidden');
  });

  // Game start
  s.on('game_start', (data) => {
    applyState(data);
    hideOverlay('overlay-gameover');
    hideOverlay('overlay-round');
    showScreen('screen-game');
    updateUI();
    showToast('¡La partida ha comenzado!', 'success');
  });

  // State update
  s.on('state_update', (data) => {
    applyState(data);
    updateUI();
  });

  // Tile drawn (personal event)
  s.on('tile_drawn', (data) => {
    // Tile already added on server; next state_update will reflect it
    const t = data.ficha;
    showToast(`Robaste [${t.a}|${t.b}]${data.puedeJugar ? ' — ¡puedes jugarla!' : ''}`, data.puedeJugar ? 'success' : '');
  });

  s.on('action_result', (data) => {
    if (!data.success) showToast(sanitizeText(data.message || 'Acción inválida'), 'warn');
  });

  // Round end
  s.on('round_end', (data) => {
    applyState(data);
    stopTimerBar();
    showRoundEnd(data);
  });

  // Disconnect / reconnect
  s.on('player_disconnected', (data) => {
    const secs = Math.round((data.timeoutMs || 120000) / 1000);
    document.getElementById('dc-title').textContent = 'Oponente desconectado';
    document.getElementById('dc-msg').textContent = 'Esperando reconexión…';
    let remaining = secs;
    document.getElementById('dc-countdown').textContent = remaining;
    showOverlay('overlay-disconnect');

    const dcTimer = setInterval(() => {
      remaining--;
      document.getElementById('dc-countdown').textContent = remaining;
      if (remaining <= 0) clearInterval(dcTimer);
    }, 1000);
  });

  s.on('game_over', (data) => {
    stopTimerBar();
    hideOverlay('overlay-disconnect');
    showGameOver(data);
  });

  s.on('rematch_requested', () => {
    showToast('Oponente quiere revancha. ¡Acepta!', '');
  });

  s.on('mensaje', (data) => {
    showToast(sanitizeText(data.texto), data.tipo === 'warn' ? 'warn' : '');
  });
}

function applyState(data) {
  if (data.miMano !== undefined) state.miMano = data.miMano;
  if (data.mesa !== undefined) state.mesa = data.mesa;
  if (data.turno !== undefined) state.turno = data.turno;
  if (data.pozoCount !== undefined) state.pozoCount = data.pozoCount;
  if (data.fichasOponente !== undefined) state.fichasOponente = data.fichasOponente;
  if (data.extremos !== undefined) state.extremos = data.extremos;
  if (data.puntos !== undefined) state.puntos = data.puntos;
  if (data.meta !== undefined) state.meta = data.meta;
  if (data.nombres !== undefined) state.nombres = data.nombres;
  if (data.miSlot !== undefined && !state.mySlot) state.mySlot = data.miSlot;
  state.selectedTileIndex = null;
}

// ══════════════ ROUND END OVERLAY ══════════════
function showRoundEnd(data) {
  const isWinner = data.ganador === state.mySlot;
  const noWinner = data.ganador === null;

  let emoji = noWinner ? '🤝' : (isWinner ? '🎉' : '😔');
  let title = noWinner ? 'Empate en Tranca' : (isWinner ? '¡Ganaste la ronda!' : 'Ronda perdida');
  let msg = '';

  if (data.tipo === 'cierre') {
    msg = isWinner ? `Cerraste y sumas ${data.puntos} puntos.` : `Tu oponente cerró y sumó ${data.puntos} puntos.`;
  } else if (data.tipo === 'tranca') {
    if (noWinner) msg = 'Ambos con los mismos puntos. Nadie suma.';
    else msg = `Tranca. ${isWinner ? 'Ganaste' : 'Perdiste'} la ronda por ${data.puntos} puntos.`;
  }

  if (data.capicua && isWinner) {
    emoji = '🎊';
    msg = '¡CAPICÚA! ' + msg;
    showToast('¡Capicúa! 🎊', 'success');
  }

  if (data.finPartida) {
    showGameOver({ ganador: data.ganadorPartida, finalScores: data.puntos, razon: 'puntos' });
    return;
  }

  document.getElementById('round-emoji').textContent = emoji;
  document.getElementById('round-title').textContent = title;
  document.getElementById('round-msg').textContent = msg;

  const myPts = data.puntos[state.mySlot] ?? 0;
  const opPts = data.puntos[state.mySlot === 1 ? 2 : 1] ?? 0;
  document.getElementById('round-scores').innerHTML =
    `<p>Tú: <strong>${myPts} pts</strong></p><p>Oponente: <strong>${opPts} pts</strong></p>`;

  // Show opponent's hand
  const handsEl = document.getElementById('round-hands');
  if (data.manoOponente && data.manoOponente.length > 0) {
    handsEl.innerHTML = `<p class="revealed-hand-label">Fichas del oponente:</p>`;
    const row = document.createElement('div');
    row.className = 'revealed-hand-row';
    data.manoOponente.forEach(t => {
      row.appendChild(createTileElement(t, { orientation: 'vertical' }));
    });
    handsEl.appendChild(row);
    handsEl.classList.remove('hidden');
  } else {
    handsEl.classList.add('hidden');
  }

  showOverlay('overlay-round');
}

function showGameOver(data) {
  const isWinner = data.ganador === state.mySlot;

  let emoji, title, msg;
  if (data.razon === 'abandono') {
    emoji = '🏆'; title = '¡Ganaste!'; msg = 'Tu oponente abandonó la partida.';
  } else {
    emoji = isWinner ? '🏆' : '😔';
    title = isWinner ? '¡Ganaste la partida!' : 'Partida perdida';
    msg = isWinner ? 'Llegaste a la meta de puntos primero.' : 'Tu oponente llegó primero a la meta.';
  }

  document.getElementById('go-emoji').textContent = emoji;
  document.getElementById('go-title').textContent = title;
  document.getElementById('go-msg').textContent = msg;

  const scores = data.finalScores || state.puntos;
  const myPts = scores[state.mySlot] ?? 0;
  const opPts = scores[state.mySlot === 1 ? 2 : 1] ?? 0;
  document.getElementById('go-scores').innerHTML =
    `<p>Tú: <strong>${myPts} pts</strong></p><p>Oponente: <strong>${opPts} pts</strong></p>`;

  document.getElementById('rematch-status').classList.add('hidden');
  showOverlay('overlay-gameover');
}

// ══════════════ EVENT LISTENERS ══════════════
function setupUI() {
  // Menu buttons
  document.getElementById('btn-create').addEventListener('click', () => {
    state.pendingMode = 'create';
    document.getElementById('name-title').textContent = 'Crear Sala';
    document.getElementById('input-name').value = localStorage.getItem('playerName') || '';
    showScreen('screen-name');
  });

  document.getElementById('btn-join-open').addEventListener('click', () => {
    document.getElementById('input-join-name').value = localStorage.getItem('playerName') || '';
    document.getElementById('input-code').value = '';
    document.getElementById('join-error').classList.add('hidden');
    showScreen('screen-join');
  });

  document.getElementById('btn-rules-open').addEventListener('click', () => showOverlay('overlay-rules'));
  document.getElementById('btn-rules-close').addEventListener('click', () => hideOverlay('overlay-rules'));

  // Name screen
  document.getElementById('btn-back-name').addEventListener('click', () => showScreen('screen-menu'));
  document.getElementById('btn-name-confirm').addEventListener('click', () => {
    const name = document.getElementById('input-name').value.trim();
    if (!name) { showToast('Ingresa tu nombre', 'warn'); return; }
    state.playerName = name.substring(0, 20);
    localStorage.setItem('playerName', state.playerName);
    initSocket();
    state.socket.emit('create_room', { playerName: state.playerName });
  });
  document.getElementById('input-name').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('btn-name-confirm').click();
  });

  // Join screen
  document.getElementById('btn-back-join').addEventListener('click', () => showScreen('screen-menu'));
  document.getElementById('btn-join-confirm').addEventListener('click', () => {
    const code = document.getElementById('input-code').value.toUpperCase().trim();
    const name = document.getElementById('input-join-name').value.trim();
    if (!code || code.length < 4) { showToast('Ingresa el código de sala', 'warn'); return; }
    if (!name) { showToast('Ingresa tu nombre', 'warn'); return; }
    state.playerName = name.substring(0, 20);
    localStorage.setItem('playerName', state.playerName);
    initSocket();
    state.socket.emit('join_room', { roomId: code, playerName: state.playerName });
  });
  document.getElementById('input-code').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('btn-join-confirm').click();
  });

  // Lobby
  document.getElementById('btn-copy-code').addEventListener('click', () => {
    const code = state.roomId;
    if (!code) return;
    navigator.clipboard?.writeText(code).then(() => showToast('Código copiado ✓', 'success'))
      .catch(() => showToast(`Código: ${code}`));
  });

  document.getElementById('btn-cancel-lobby').addEventListener('click', () => {
    state.roomId = null;
    state.mySlot = null;
    showScreen('screen-menu');
  });

  // Game actions
  document.getElementById('btn-draw').addEventListener('click', () => {
    state.socket?.emit('draw_tile');
  });

  document.getElementById('btn-pass').addEventListener('click', () => {
    state.socket?.emit('pass_turn');
  });

  // Side selector
  document.getElementById('btn-izq').addEventListener('click', () => {
    if (pendingPlayIndex !== null) playSide(pendingPlayIndex, 'izq');
  });
  document.getElementById('btn-der').addEventListener('click', () => {
    if (pendingPlayIndex !== null) playSide(pendingPlayIndex, 'der');
  });
  document.getElementById('btn-cancel-side').addEventListener('click', () => {
    state.selectedTileIndex = null;
    hideSideSelector();
    renderMyHand();
  });

  // Round end
  document.getElementById('btn-next-round').addEventListener('click', () => {
    hideOverlay('overlay-round');
    // Server will send new round data automatically — nothing to do
  });

  // Game over
  document.getElementById('btn-rematch').addEventListener('click', () => {
    state.socket?.emit('request_rematch');
    document.getElementById('rematch-status').classList.remove('hidden');
    document.getElementById('btn-rematch').disabled = true;
  });

  document.getElementById('btn-menu-go').addEventListener('click', () => {
    hideOverlay('overlay-gameover');
    state.roomId = null;
    state.mySlot = null;
    state.miMano = [];
    state.mesa = [];
    showScreen('screen-menu');
  });
}

// ══════════════ INIT ══════════════
document.addEventListener('DOMContentLoaded', () => {
  setupUI();
  showScreen('screen-menu');
});
