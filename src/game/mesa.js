// src/game/mesa.js
'use strict';

const { Ficha } = require('./ficha');

// A tile as placed on the board, with explicit exposed values on each side
class FichaEnMesa {
  constructor(ficha, izquierda, derecha) {
    this.ficha = ficha;
    this.izquierda = izquierda;
    this.derecha = derecha;
  }

  toJSON() {
    return {
      ficha: this.ficha.toJSON(),
      izquierda: this.izquierda,
      derecha: this.derecha,
    };
  }
}

class Mesa {
  constructor() {
    this.fichas = []; // Array of FichaEnMesa
  }

  get vacia() {
    return this.fichas.length === 0;
  }

  get extremoIzq() {
    return this.vacia ? null : this.fichas[0].izquierda;
  }

  get extremoDer() {
    return this.vacia ? null : this.fichas[this.fichas.length - 1].derecha;
  }

  // Place the very first tile (no sides yet)
  colocarPrimera(ficha) {
    this.fichas.push(new FichaEnMesa(ficha, ficha.a, ficha.b));
  }

  // Place a tile on a specific side. Returns true if successful.
  colocar(ficha, lado) {
    if (this.vacia) {
      this.colocarPrimera(ficha);
      return true;
    }

    if (lado === 'izq') {
      const extremo = this.extremoIzq;
      if (!ficha.encajaCon(extremo)) return false;
      // The matching value goes to the right (touching existing), other goes left (new exposed)
      const nuevoExtremo = ficha.a === extremo ? ficha.b : ficha.a;
      this.fichas.unshift(new FichaEnMesa(ficha, nuevoExtremo, extremo));
    } else {
      const extremo = this.extremoDer;
      if (!ficha.encajaCon(extremo)) return false;
      const nuevoExtremo = ficha.a === extremo ? ficha.b : ficha.a;
      this.fichas.push(new FichaEnMesa(ficha, extremo, nuevoExtremo));
    }
    return true;
  }

  puedeColocar(ficha) {
    if (this.vacia) return true;
    return ficha.encajaCon(this.extremoIzq) || ficha.encajaCon(this.extremoDer);
  }

  ladosDisponibles(ficha) {
    if (this.vacia) return ['der'];
    const lados = [];
    if (ficha.encajaCon(this.extremoIzq)) lados.push('izq');
    if (ficha.encajaCon(this.extremoDer)) lados.push('der');
    // Deduplicate if both extremes are equal
    if (this.extremoIzq === this.extremoDer && lados.length === 2) return ['izq', 'der'];
    return [...new Set(lados)];
  }

  esCapicua() {
    if (this.fichas.length < 2) return false;
    return this.extremoIzq === this.extremoDer;
  }

  toJSON() {
    return this.fichas.map(f => f.toJSON());
  }
}

module.exports = { Mesa, FichaEnMesa };
