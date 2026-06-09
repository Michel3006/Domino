// server.js
'use strict';

require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const RoomManager = require('./src/network/room-manager');
const SocketHandler = require('./src/network/socket-handler');
const { SOCKET_MAX_BUFFER, MAX_PLAYERS_PER_IP } = require('./src/utils/constants');

const app = express();
const server = http.createServer(app);

const ALLOWED_ORIGIN = process.env.NODE_ENV === 'production'
  ? process.env.ALLOWED_ORIGIN
  : 'http://localhost:3000';

// --- Security middleware ---
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'", 'ws:', 'wss:'],
      imgSrc: ["'self'", 'data:'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://fonts.googleapis.com'],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
    },
  },
  noSniff: true,
  frameguard: { action: 'deny' },
  hsts: process.env.NODE_ENV === 'production'
    ? { maxAge: 31536000, includeSubDomains: true }
    : false,
}));

app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// HTTP rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: 'Demasiadas solicitudes. Intenta en 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
  });
});

// --- Socket.io ---
const io = new Server(server, {
  cors: {
    origin: process.env.NODE_ENV === 'production' ? ALLOWED_ORIGIN : '*',
    methods: ['GET', 'POST'],
    credentials: false,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
  maxHttpBufferSize: SOCKET_MAX_BUFFER,
});

// Per-IP connection limiting
const connectionsPerIP = new Map();

io.on('connection', (socket) => {
  const ip = socket.handshake.address;
  const current = connectionsPerIP.get(ip) || 0;

  if (current >= MAX_PLAYERS_PER_IP) {
    socket.emit('error_general', { message: 'Demasiadas conexiones desde tu IP.' });
    socket.disconnect(true);
    return;
  }

  connectionsPerIP.set(ip, current + 1);

  socket.on('disconnect', () => {
    const count = connectionsPerIP.get(ip) || 1;
    if (count <= 1) connectionsPerIP.delete(ip);
    else connectionsPerIP.set(ip, count - 1);
  });

  socketHandler.handleConnection(socket);
});

// --- Error handling ---
app.use((err, req, res, next) => {
  console.error('[Error HTTP]', err.stack);
  res.status(500).json({
    error: process.env.NODE_ENV === 'production'
      ? 'Error interno del servidor.'
      : err.message,
  });
});

process.on('uncaughtException', (err) => {
  console.error('[UncaughtException]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[UnhandledRejection]', reason);
});

// --- Start ---
const roomManager = new RoomManager();
const socketHandler = new SocketHandler(io, roomManager);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🎲 Dominó Cubano corriendo en http://localhost:${PORT}`);
});
