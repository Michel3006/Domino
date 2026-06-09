// src/network/socket-handler.js
'use strict';

const Partida = require('../game/partida');
const { TURN_TIMEOUT_MS, RATE_LIMIT_ACTIONS, RATE_LIMIT_WINDOW_MS, RECONNECT_TIMEOUT_MS, MAX_PLAYER_NAME_LENGTH } = require('../utils/constants');

function sanitizeName(name) {
  if (typeof name !== 'string') return 'Jugador';
  return name
    .replace(/[<>"'&;]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .substring(0, MAX_PLAYER_NAME_LENGTH) || 'Jugador';
}

function isValidRoomCode(code) {
  if (typeof code !== 'string') return false;
  return /^[A-Z2-9]{4,6}$/.test(code.toUpperCase());
}

class SocketHandler {
  constructor(io, roomManager) {
    this.io = io;
    this.roomManager = roomManager;
    this.activeGames = new Map(); // roomId -> Partida
    this.turnTimers = new Map();  // roomId -> timeoutId
    this.actionTimestamps = new Map(); // socketId -> [timestamps]
    this.reconnectTimers = new Map(); // roomId_slot -> timeoutId

    // Cleanup every 5 minutes
    setInterval(() => {
      this.roomManager.cleanup(this.activeGames);
    }, 5 * 60 * 1000);

    // Memory log in production every 10 min
    if (process.env.NODE_ENV === 'production') {
      setInterval(() => {
        const mem = process.memoryUsage();
        console.log(`[Memoria] RSS: ${Math.round(mem.rss / 1024 / 1024)}MB | Heap: ${Math.round(mem.heapUsed / 1024 / 1024)}MB | Salas: ${this.roomManager.rooms.size}`);
      }, 10 * 60 * 1000);
    }
  }

  // --- Rate Limiting ---
  _isRateLimited(socketId) {
    const now = Date.now();
    const timestamps = this.actionTimestamps.get(socketId) || [];
    const recent = timestamps.filter(t => now - t < RATE_LIMIT_WINDOW_MS);
    if (recent.length >= RATE_LIMIT_ACTIONS) return true;
    recent.push(now);
    this.actionTimestamps.set(socketId, recent);
    return false;
  }

  // --- Turn Timer (disabled — players have unlimited time) ---
  _startTurnTimer(roomId, slot) {
    // No-op: turn timeout is disabled. Players may take as long as they need.
  }

  _clearTurnTimer(roomId) {
    const t = this.turnTimers.get(roomId);
    if (t) { clearTimeout(t); this.turnTimers.delete(roomId); }
  }

  // --- Reconnect Timer ---
  _startReconnectTimer(roomId, slot) {
    const key = `${roomId}_${slot}`;
    const existing = this.reconnectTimers.get(key);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.reconnectTimers.delete(key);
      const room = this.roomManager.getRoom(roomId);
      if (!room) return;

      const player = room.players.find(p => p.slot === slot && !p.connected);
      if (player) {
        // Opponent wins by default
        const opponentSlot = slot === 1 ? 2 : 1;
        const opponentSocket = this.roomManager.getSocketBySlot(roomId, opponentSlot);
        if (opponentSocket) {
          this.io.to(opponentSocket).emit('game_over', {
            ganador: opponentSlot,
            razon: 'abandono',
            finalScores: this.activeGames.get(roomId)?.puntos || { 1: 0, 2: 0 },
            totalRondas: this.activeGames.get(roomId)?.totalRondas || 0,
          });
        }
        this.roomManager.removeRoom(roomId);
        this.activeGames.delete(roomId);
        this._clearTurnTimer(roomId);
      }
    }, RECONNECT_TIMEOUT_MS);

    this.reconnectTimers.set(key, timer);
  }

  _cancelReconnectTimer(roomId, slot) {
    const key = `${roomId}_${slot}`;
    const t = this.reconnectTimers.get(key);
    if (t) { clearTimeout(t); this.reconnectTimers.delete(key); }
  }

  // --- Broadcast State ---
  _broadcastState(roomId) {
    const game = this.activeGames.get(roomId);
    const room = this.roomManager.getRoom(roomId);
    if (!game || !room || !game.rondaActual) return;

    [1, 2].forEach(slot => {
      const socketId = this.roomManager.getSocketBySlot(roomId, slot);
      if (!socketId) return;
      const rondaState = game.rondaActual.getEstadoParaJugador(slot);
      const partidaState = game.getEstadoParaJugador(slot);

      this.io.to(socketId).emit('state_update', {
        ...rondaState,
        ...partidaState,
        miSlot: slot,
        nombres: {
          1: room.players.find(p => p.slot === 1)?.name || 'Jugador 1',
          2: room.players.find(p => p.slot === 2)?.name || 'Jugador 2',
        },
      });
    });
  }

  _procesarPase(roomId, slot, esPorTimeout = false) {
    const game = this.activeGames.get(roomId);
    if (!game || !game.rondaActual) return;

    const resultado = game.rondaActual.pasarTurno(slot);
    if (!resultado.valido) return;

    if (resultado.finRonda) {
      this._finalizarRonda(roomId, resultado);
    } else {
      this._broadcastState(roomId);
      if (esPorTimeout) {
        const room = this.roomManager.getRoom(roomId);
        [1, 2].forEach(s => {
          const sid = this.roomManager.getSocketBySlot(roomId, s);
          if (sid) {
            const nombre = room?.players.find(p => p.slot === slot)?.name || `Jugador ${slot}`;
            this.io.to(sid).emit('mensaje', { texto: `${nombre} perdió su turno por tiempo.`, tipo: 'warn' });
          }
        });
      }
      this._startTurnTimer(roomId, game.rondaActual.turno);
    }
  }

  _finalizarRonda(roomId, resultado) {
    const game = this.activeGames.get(roomId);
    if (!game) return;

    this._clearTurnTimer(roomId);

    const { finPartida, ganador: ganadorPartida } = game.finalizarRonda(resultado);

    const room = this.roomManager.getRoom(roomId);
    const nombres = {
      1: room?.players.find(p => p.slot === 1)?.name || 'Jugador 1',
      2: room?.players.find(p => p.slot === 2)?.name || 'Jugador 2',
    };

    // Send round end to both players
    [1, 2].forEach(slot => {
      const socketId = this.roomManager.getSocketBySlot(roomId, slot);
      if (!socketId) return;
      const rondaState = game.rondaActual.getEstadoParaJugador(slot);
      this.io.to(socketId).emit('round_end', {
        ...resultado,
        puntos: game.puntos,
        finPartida,
        ganadorPartida,
        nombres,
        manoOponente: game.rondaActual.manos[slot === 1 ? 2 : 1].map(f => f.toJSON()),
        ...rondaState,
      });
    });

    if (finPartida) {
      this.roomManager.setRoomStatus(roomId, 'finished');
    }
  }

  // --- Main handler ---
  handleConnection(socket) {
    const ip = socket.handshake.address;
    console.log(`[Conexión] ${socket.id} desde ${ip}`);

    socket.on('create_room', (data) => {
      try {
        if (this.roomManager.socketToRoom.has(socket.id)) {
          socket.emit('error_general', { message: 'Ya estás en una sala.' });
          return;
        }
        const playerName = sanitizeName(data?.playerName);
        const result = this.roomManager.createRoom(socket.id, playerName);

        if (result.error) {
          socket.emit('error_general', { message: result.error });
          return;
        }

        socket.join(result.roomId);
        socket.emit('room_created', { roomId: result.roomId, slot: result.slot, playerName });
        console.log(`[Sala] Creada: ${result.roomId} por ${playerName}`);
      } catch (e) {
        console.error('[Error] create_room:', e.message);
      }
    });

    socket.on('join_room', (data) => {
      try {
        if (this.roomManager.socketToRoom.has(socket.id)) {
          socket.emit('join_error', { message: 'Ya estás en una sala.' });
          return;
        }

        const rawCode = String(data?.roomId || '').toUpperCase().trim();
        if (!isValidRoomCode(rawCode)) {
          socket.emit('join_error', { message: 'Código de sala inválido.' });
          return;
        }

        const playerName = sanitizeName(data?.playerName);
        const result = this.roomManager.joinRoom(socket.id, rawCode, playerName);

        if (result.error) {
          socket.emit('join_error', { message: result.error });
          return;
        }

        socket.join(result.roomId);
        const room = this.roomManager.getRoom(result.roomId);

        if (result.reconnecting) {
          this._cancelReconnectTimer(result.roomId, result.slot);
          socket.emit('room_joined', { roomId: result.roomId, slot: result.slot, playerName, reconnecting: true });

          // If game is active, resync state
          const game = this.activeGames.get(result.roomId);
          if (game && game.rondaActual) {
            this._broadcastState(result.roomId);
          }
          return;
        }

        // Notify host that opponent joined
        const hostSocket = this.roomManager.getSocketBySlot(result.roomId, 1);
        if (hostSocket) {
          this.io.to(hostSocket).emit('player_joined', { playerName, slot: 2 });
        }

        socket.emit('room_joined', { roomId: result.roomId, slot: result.slot, playerName });

        // Both players in — start the game automatically
        if (room.players.length === 2) {
          this._startGame(result.roomId);
        }
      } catch (e) {
        console.error('[Error] join_room:', e.message);
      }
    });

    socket.on('play_tile', (data) => {
      try {
        if (this._isRateLimited(socket.id)) {
          socket.emit('action_result', { success: false, message: 'Demasiadas acciones rápidas.' });
          return;
        }

        const roomId = this.roomManager.getRoomIdBySocket(socket.id);
        const slot = this.roomManager.getSlotBySocket(socket.id);
        if (!roomId || !slot) return;

        const game = this.activeGames.get(roomId);
        if (!game || !game.rondaActual) return;

        const fichaIndex = data?.fichaIndex;
        const lado = data?.lado;

        if (typeof fichaIndex !== 'number' || !Number.isInteger(fichaIndex) || fichaIndex < 0) {
          socket.emit('action_result', { success: false, message: 'Índice de ficha inválido.' });
          return;
        }

        if (!['izq', 'der'].includes(lado) && lado !== undefined) {
          socket.emit('action_result', { success: false, message: 'Lado inválido.' });
          return;
        }

        const resultado = game.rondaActual.jugarFicha(slot, fichaIndex, lado || 'der');

        if (!resultado.valido) {
          socket.emit('action_result', { success: false, message: resultado.error });
          return;
        }

        socket.emit('action_result', { success: true });

        if (resultado.finRonda) {
          this._finalizarRonda(roomId, resultado);
        } else {
          this._broadcastState(roomId);
          this._startTurnTimer(roomId, game.rondaActual.turno);
        }
      } catch (e) {
        console.error('[Error] play_tile:', e.message);
      }
    });

    socket.on('draw_tile', () => {
      try {
        if (this._isRateLimited(socket.id)) return;

        const roomId = this.roomManager.getRoomIdBySocket(socket.id);
        const slot = this.roomManager.getSlotBySocket(socket.id);
        if (!roomId || !slot) return;

        const game = this.activeGames.get(roomId);
        if (!game || !game.rondaActual) return;

        const resultado = game.rondaActual.robarDelPozo(slot);

        if (!resultado.valido) {
          socket.emit('action_result', { success: false, message: resultado.error });
          return;
        }

        socket.emit('tile_drawn', {
          ficha: resultado.ficha.toJSON(),
          puedeJugar: resultado.puedeJugar,
          pozoCount: game.rondaActual.pozo.length,
        });

        this._broadcastState(roomId);
        this._startTurnTimer(roomId, slot); // Reset timer since player did something
      } catch (e) {
        console.error('[Error] draw_tile:', e.message);
      }
    });

    socket.on('pass_turn', () => {
      try {
        if (this._isRateLimited(socket.id)) return;

        const roomId = this.roomManager.getRoomIdBySocket(socket.id);
        const slot = this.roomManager.getSlotBySocket(socket.id);
        if (!roomId || !slot) return;

        this._procesarPase(roomId, slot);
      } catch (e) {
        console.error('[Error] pass_turn:', e.message);
      }
    });

    socket.on('request_rematch', () => {
      try {
        const roomId = this.roomManager.getRoomIdBySocket(socket.id);
        const slot = this.roomManager.getSlotBySocket(socket.id);
        if (!roomId || !slot) return;

        const room = this.roomManager.getRoom(roomId);
        if (!room) return;

        // Mark this player wants rematch
        const player = room.players.find(p => p.slot === slot);
        if (player) player.wantsRematch = true;

        // Check if both want rematch
        const bothWant = room.players.every(p => p.wantsRematch);
        if (bothWant) {
          // Create new game in same room, swap slots
          room.players.forEach(p => {
            p.slot = p.slot === 1 ? 2 : 1;
            p.wantsRematch = false;
          });
          room.status = 'waiting';
          this.activeGames.delete(roomId);
          this._clearTurnTimer(roomId);
          this._startGame(roomId);
        } else {
          // Notify opponent
          const opSlot = slot === 1 ? 2 : 1;
          const opSocket = this.roomManager.getSocketBySlot(roomId, opSlot);
          if (opSocket) {
            this.io.to(opSocket).emit('rematch_requested', { fromSlot: slot });
          }
        }
      } catch (e) {
        console.error('[Error] request_rematch:', e.message);
      }
    });

    socket.on('disconnect', (reason) => {
      try {
        const result = this.roomManager.markDisconnected(socket.id);
        if (!result) return;

        const { roomId, slot } = result;
        this.actionTimestamps.delete(socket.id);
        console.log(`[Desconexión] Slot ${slot} en sala ${roomId}: ${reason}`);

        const game = this.activeGames.get(roomId);
        if (game && game.estado === 'jugando') {
          // Notify opponent and start reconnect timer
          const opSlot = slot === 1 ? 2 : 1;
          const opSocket = this.roomManager.getSocketBySlot(roomId, opSlot);
          if (opSocket) {
            this.io.to(opSocket).emit('player_disconnected', {
              slot,
              timeoutMs: RECONNECT_TIMEOUT_MS,
            });
          }
          this._startReconnectTimer(roomId, slot);
        }
      } catch (e) {
        console.error('[Error] disconnect:', e.message);
      }
    });
  }

  _startGame(roomId) {
    const room = this.roomManager.getRoom(roomId);
    if (!room) return;

    this.roomManager.setRoomStatus(roomId, 'playing');
    const game = new Partida(roomId);
    this.activeGames.set(roomId, game);

    const { ronda, inicio } = game.iniciarRonda();

    const nombres = {
      1: room.players.find(p => p.slot === 1)?.name || 'Jugador 1',
      2: room.players.find(p => p.slot === 2)?.name || 'Jugador 2',
    };

    // Send game start to each player (only their hand)
    [1, 2].forEach(slot => {
      const socketId = this.roomManager.getSocketBySlot(roomId, slot);
      if (!socketId) return;

      const rondaState = ronda.getEstadoParaJugador(slot);
      this.io.to(socketId).emit('game_start', {
        ...rondaState,
        miSlot: slot,
        nombres,
        iniciador: inicio.iniciador,
        fichaInicial: inicio.fichaInicial.toJSON(),
        meta: game.metaPuntos,
        puntos: game.puntos,
      });
    });

    this._startTurnTimer(roomId, ronda.turno);
    console.log(`[Juego] Iniciado en sala ${roomId}`);
  }
}

module.exports = SocketHandler;
