// src/network/room-manager.js
'use strict';

const { MAX_ROOMS, ROOM_CODE_LENGTH } = require('../utils/constants');

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No confusing chars (0/O, 1/I)

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += CHARS[Math.floor(Math.random() * CHARS.length)];
  }
  return code;
}

class RoomManager {
  constructor() {
    this.rooms = new Map(); // roomId -> Room
    this.socketToRoom = new Map(); // socketId -> roomId
  }

  createRoom(socketId, playerName) {
    if (this.rooms.size >= MAX_ROOMS) {
      return { error: 'Servidor lleno. Intenta más tarde.' };
    }

    // Ensure unique code
    let roomId;
    let attempts = 0;
    do {
      roomId = generateRoomCode();
      attempts++;
      if (attempts > 100) return { error: 'No se pudo generar código único.' };
    } while (this.rooms.has(roomId));

    const room = {
      id: roomId,
      players: [
        { socketId, slot: 1, name: playerName, connected: true },
      ],
      status: 'waiting', // waiting | playing | finished
      createdAt: Date.now(),
    };

    this.rooms.set(roomId, room);
    this.socketToRoom.set(socketId, roomId);
    return { roomId, slot: 1 };
  }

  joinRoom(socketId, roomId, playerName) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'Sala no encontrada.' };
    if (room.status === 'playing') return { error: 'La partida ya comenzó.' };
    if (room.status === 'finished') return { error: 'La partida ya terminó.' };

    // Check if player is reconnecting
    const existing = room.players.find(p => p.slot === 2 && !p.connected);
    if (existing) {
      // Reconnect
      existing.socketId = socketId;
      existing.connected = true;
      this.socketToRoom.set(socketId, roomId);
      return { roomId, slot: 2, reconnecting: true };
    }

    if (room.players.length >= 2) return { error: 'Sala llena.' };

    room.players.push({
      socketId,
      slot: 2,
      name: playerName,
      connected: true,
    });

    this.socketToRoom.set(socketId, roomId);
    return { roomId, slot: 2 };
  }

  getRoom(roomId) {
    return this.rooms.get(roomId) || null;
  }

  getRoomBySocket(socketId) {
    const roomId = this.socketToRoom.get(socketId);
    if (!roomId) return null;
    return this.rooms.get(roomId) || null;
  }

  getRoomIdBySocket(socketId) {
    return this.socketToRoom.get(socketId) || null;
  }

  getSlotBySocket(socketId) {
    const room = this.getRoomBySocket(socketId);
    if (!room) return null;
    const player = room.players.find(p => p.socketId === socketId);
    return player?.slot ?? null;
  }

  getSocketBySlot(roomId, slot) {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    return room.players.find(p => p.slot === slot)?.socketId ?? null;
  }

  markDisconnected(socketId) {
    const room = this.getRoomBySocket(socketId);
    if (!room) return null;
    const player = room.players.find(p => p.socketId === socketId);
    if (player) player.connected = false;
    this.socketToRoom.delete(socketId);
    return { roomId: room.id, slot: player?.slot };
  }

  removeRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.players.forEach(p => this.socketToRoom.delete(p.socketId));
    this.rooms.delete(roomId);
  }

  setRoomStatus(roomId, status) {
    const room = this.rooms.get(roomId);
    if (room) room.status = status;
  }

  // Cleanup inactive rooms
  cleanup(activeGames) {
    const now = Date.now();
    const INACTIVE = 30 * 60 * 1000;
    let cleaned = 0;

    for (const [roomId, room] of this.rooms.entries()) {
      const game = activeGames.get(roomId);
      const allGone = room.players.every(p => !p.connected);
      const old = now - room.createdAt > INACTIVE;
      const gameOld = game && (now - game.lastActivity > INACTIVE);

      if (allGone || old || gameOld) {
        this.removeRoom(roomId);
        activeGames.delete(roomId);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      console.log(`[Limpieza] ${cleaned} salas eliminadas. Activas: ${this.rooms.size}`);
    }
  }
}

module.exports = RoomManager;
