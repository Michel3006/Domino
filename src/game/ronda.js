// src/game/ronda.js
'use strict';

const { crearMazo, barajar } = require('./ficha');
const { Mesa } = require('./mesa');

class Ronda {
  constructor() {
    this.mesa = new Mesa();
    this.manos = { 1: [], 2: [] };
    this.pozo = [];
    this.turno = null;
    this.iniciador = null;
    this.fichaInicial = null;
    this.estado = 'esperando'; // esperando | jugando | cerrada | trancada
    this.ultimaAccion = null;
    this.lastActivity = Date.now();
  }

  repartir() {
    const mazo = barajar(crearMazo());
    this.manos[1] = mazo.slice(0, 7);
    this.manos[2] = mazo.slice(7, 14);
    this.pozo = mazo.slice(14);
    this.estado = 'esperando';
  }

  determinarInicio() {
    const iniciador = this._elegirIniciador();
    this.iniciador = iniciador;
    this.turno = iniciador;
    this.fichaInicial = this._elegirFichaInicial(iniciador);

    // Place the starting tile automatically
    this._colocarFichaDeInicio(iniciador, this.fichaInicial);
    this.estado = 'jugando';
    this.lastActivity = Date.now();

    return { iniciador, fichaInicial: this.fichaInicial };
  }

  _elegirIniciador() {
    const doblesJ1 = this.manos[1].filter(f => f.esDoble).sort((a, b) => b.a - a.a);
    const doblesJ2 = this.manos[2].filter(f => f.esDoble).sort((a, b) => b.a - a.a);

    if (doblesJ1.length > 0 || doblesJ2.length > 0) {
      const maxD1 = doblesJ1[0]?.a ?? -1;
      const maxD2 = doblesJ2[0]?.a ?? -1;
      if (maxD1 > maxD2) return 1;
      if (maxD2 > maxD1) return 2;
    }

    const maxJ1 = Math.max(...this.manos[1].map(f => f.puntos));
    const maxJ2 = Math.max(...this.manos[2].map(f => f.puntos));
    if (maxJ1 > maxJ2) return 1;
    if (maxJ2 > maxJ1) return 2;
    return 1; // default
  }

  _elegirFichaInicial(jugador) {
    const mano = this.manos[jugador];
    const dobles = mano.filter(f => f.esDoble).sort((a, b) => b.a - a.a);
    if (dobles.length > 0) return dobles[0];
    return mano.reduce((max, f) => f.puntos > max.puntos ? f : max);
  }

  _colocarFichaDeInicio(jugador, ficha) {
    const mano = this.manos[jugador];
    const idx = mano.findIndex(f => f.equals(ficha));
    if (idx >= 0) mano.splice(idx, 1);
    this.mesa.colocarPrimera(ficha);
    this.turno = jugador === 1 ? 2 : 1;
    this.ultimaAccion = { tipo: 'inicio', jugador, ficha: ficha.toJSON() };
  }

  // --- Actions ---

  jugarFicha(jugador, fichaIndex, lado) {
    if (this.estado !== 'jugando') return { valido: false, error: 'Ronda no activa' };
    if (this.turno !== jugador) return { valido: false, error: 'No es tu turno' };

    const mano = this.manos[jugador];
    if (fichaIndex < 0 || fichaIndex >= mano.length) {
      return { valido: false, error: 'Índice de ficha inválido' };
    }

    const ficha = mano[fichaIndex];
    const ladosDisponibles = this.mesa.ladosDisponibles(ficha);

    if (ladosDisponibles.length === 0) {
      return { valido: false, error: 'Ficha no encaja en ningún extremo' };
    }

    // If only one side is available and player chose differently, auto-correct
    let ladoFinal = lado;
    if (ladosDisponibles.length === 1) {
      ladoFinal = ladosDisponibles[0];
    } else if (!ladosDisponibles.includes(lado)) {
      return { valido: false, error: 'Lado inválido para esta ficha' };
    }

    const ok = this.mesa.colocar(ficha, ladoFinal);
    if (!ok) return { valido: false, error: 'No se pudo colocar la ficha' };

    // Remove from hand
    mano.splice(fichaIndex, 1);
    this.lastActivity = Date.now();

    // Check for win (empty hand)
    if (mano.length === 0) {
      this.estado = 'cerrada';
      const oponente = jugador === 1 ? 2 : 1;
      const puntos = this._sumarMano(this.manos[oponente]);
      const capicua = this.mesa.esCapicua();
      this.ultimaAccion = { tipo: 'cierre', jugador, ficha: ficha.toJSON(), lado: ladoFinal };
      return {
        valido: true,
        finRonda: true,
        tipo: 'cierre',
        ganador: jugador,
        puntos,
        capicua,
        fichaJugada: ficha.toJSON(),
        lado: ladoFinal,
      };
    }

    const capicua = false; // Only relevant on last tile
    this.turno = jugador === 1 ? 2 : 1;
    this.ultimaAccion = { tipo: 'jugar', jugador, ficha: ficha.toJSON(), lado: ladoFinal };

    return {
      valido: true,
      finRonda: false,
      capicua,
      fichaJugada: ficha.toJSON(),
      lado: ladoFinal,
    };
  }

  robarDelPozo(jugador) {
    if (this.estado !== 'jugando') return { valido: false, error: 'Ronda no activa' };
    if (this.turno !== jugador) return { valido: false, error: 'No es tu turno' };
    if (this.pozo.length === 0) return { valido: false, error: 'Pozo vacío' };

    const ficha = this.pozo.pop();
    this.manos[jugador].push(ficha);
    this.lastActivity = Date.now();

    const puedeJugar = this.mesa.puedeColocar(ficha);
    this.ultimaAccion = { tipo: 'robar', jugador };

    return { valido: true, ficha, puedeJugar };
  }

  pasarTurno(jugador) {
    if (this.estado !== 'jugando') return { valido: false, error: 'Ronda no activa' };
    if (this.turno !== jugador) return { valido: false, error: 'No es tu turno' };

    this.lastActivity = Date.now();

    // Check for tranca
    if (this._estaTrancada()) {
      this.estado = 'trancada';
      const resultado = this._resolverTranca();
      this.ultimaAccion = { tipo: 'tranca', ...resultado };
      return { valido: true, finRonda: true, tipo: 'tranca', ...resultado };
    }

    this.turno = jugador === 1 ? 2 : 1;
    this.ultimaAccion = { tipo: 'pasar', jugador };
    return { valido: true, finRonda: false };
  }

  // Check if a player can play (used before forcing pass)
  puedeJugar(jugador) {
    return this.manos[jugador].some(f => this.mesa.puedeColocar(f));
  }

  _estaTrancada() {
    if (this.pozo.length > 0) return false;
    return !this.puedeJugar(1) && !this.puedeJugar(2);
  }

  _sumarMano(mano) {
    return mano.reduce((sum, f) => sum + f.puntos, 0);
  }

  _resolverTranca() {
    const p1 = this._sumarMano(this.manos[1]);
    const p2 = this._sumarMano(this.manos[2]);
    if (p1 < p2) return { ganador: 1, puntos: p2 - p1 };
    if (p2 < p1) return { ganador: 2, puntos: p1 - p2 };
    return { ganador: null, puntos: 0 };
  }

  // Safe state for a specific player (never exposes opponent's hand)
  getEstadoParaJugador(slot) {
    const oponente = slot === 1 ? 2 : 1;
    return {
      mesa: this.mesa.toJSON(),
      turno: this.turno,
      pozoCount: this.pozo.length,
      miMano: this.manos[slot].map(f => f.toJSON()),
      fichasOponente: this.manos[oponente].length,
      ultimaAccion: this.ultimaAccion,
      estado: this.estado,
      extremos: this.mesa.vacia ? null : {
        izq: this.mesa.extremoIzq,
        der: this.mesa.extremoDer,
      },
    };
  }
}

module.exports = Ronda;
