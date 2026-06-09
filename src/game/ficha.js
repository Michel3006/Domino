// src/game/ficha.js
'use strict';

class Ficha {
  constructor(a, b) {
    // Normalize: smaller value always in .a
    this.a = Math.min(a, b);
    this.b = Math.max(a, b);
  }

  get puntos() {
    return this.a + this.b;
  }

  get esDoble() {
    return this.a === this.b;
  }

  encajaCon(numero) {
    return this.a === numero || this.b === numero;
  }

  // Get the "other" value when matching a side
  otroValor(numero) {
    if (this.a === numero) return this.b;
    if (this.b === numero) return this.a;
    return null;
  }

  equals(otra) {
    return this.a === otra.a && this.b === otra.b;
  }

  toJSON() {
    return { a: this.a, b: this.b };
  }

  static fromJSON(obj) {
    return new Ficha(obj.a, obj.b);
  }
}

// Create full 28-tile domino set
function crearMazo() {
  const mazo = [];
  for (let i = 0; i <= 6; i++) {
    for (let j = i; j <= 6; j++) {
      mazo.push(new Ficha(i, j));
    }
  }
  return mazo;
}

// Fisher-Yates shuffle
function barajar(arr) {
  const mazo = [...arr];
  for (let i = mazo.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mazo[i], mazo[j]] = [mazo[j], mazo[i]];
  }
  return mazo;
}

module.exports = { Ficha, crearMazo, barajar };
