// src/game/partida.js
'use strict';

const Ronda = require('./ronda');

class Partida {
  constructor(roomId, metaPuntos = 100) {
    this.roomId = roomId;
    this.metaPuntos = metaPuntos;
    this.puntos = { 1: 0, 2: 0 };
    this.historialRondas = [];
    this.rondaActual = null;
    this.ganador = null;
    this.estado = 'esperando'; // esperando | jugando | terminada
    this.totalRondas = 0;
    this.lastActivity = Date.now();
  }

  iniciarRonda() {
    this.rondaActual = new Ronda();
    this.rondaActual.repartir();
    const inicio = this.rondaActual.determinarInicio();
    this.estado = 'jugando';
    this.totalRondas++;
    this.lastActivity = Date.now();
    return { ronda: this.rondaActual, inicio };
  }

  finalizarRonda(resultado) {
    // resultado: { ganador: 1|2|null, puntos: number, tipo: string }
    if (resultado.ganador) {
      this.puntos[resultado.ganador] += resultado.puntos;
    }

    this.historialRondas.push({
      numero: this.historialRondas.length + 1,
      ...resultado,
      puntosAcumulados: { ...this.puntos },
    });

    this.lastActivity = Date.now();

    // Check if match is over
    const p1Gano = this.puntos[1] >= this.metaPuntos;
    const p2Gano = this.puntos[2] >= this.metaPuntos;

    if (p1Gano || p2Gano) {
      // Both reached? Whoever has more points wins
      if (p1Gano && p2Gano) {
        this.ganador = this.puntos[1] >= this.puntos[2] ? 1 : 2;
      } else {
        this.ganador = p1Gano ? 1 : 2;
      }
      this.estado = 'terminada';
      return { finPartida: true, ganador: this.ganador };
    }

    return { finPartida: false };
  }

  getEstadoParaJugador(slot) {
    return {
      puntos: this.puntos,
      meta: this.metaPuntos,
      totalRondas: this.totalRondas,
      estado: this.estado,
      ganador: this.ganador,
    };
  }
}

module.exports = Partida;
