# 🎲 Dominó Cubano Online

Juego de dominó cubano para 2 jugadores en tiempo real, con Node.js + Socket.io.

## Cómo jugar

1. Un jugador crea la sala y comparte el código de 5 letras
2. El otro jugador ingresa el código para unirse
3. ¡La partida comienza automáticamente!

## Reglas resumidas

- Mazo de 28 fichas (doble 0 al doble 6)
- 7 fichas por jugador, 14 en el pozo
- Empieza quien tenga el doble más alto (o mayor suma)
- En tu turno: coloca una ficha válida, roba del pozo, o pasa
- **Cierre:** quedarse sin fichas → sumas los puntos del oponente
- **Tranca:** nadie puede jugar + pozo vacío → gana quien tenga menos puntos
- **Meta:** 100 puntos acumulados en múltiples rondas

---

## Instalación local

```bash
# Clonar el repo
git clone ...
cd domino-cubano

# Instalar dependencias
npm install

# Copiar y editar variables de entorno
cp .env.example .env

# Iniciar en desarrollo
npm run dev

# O producción
npm start
```

Abre http://localhost:3000

---

## Deploy en Render (gratis)

1. Sube el código a GitHub
2. Crea un **Web Service** en [render.com](https://render.com)
3. Conecta el repositorio
4. Configura:
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
   - **Plan:** Free
5. En **Environment Variables**, añade:
   - `NODE_ENV` = `production`
   - `ALLOWED_ORIGIN` = `https://tu-app.onrender.com`
   - `MAX_ROOMS` = `100`
   - `MAX_PLAYERS_PER_IP` = `5`
   - `TURN_TIMEOUT_MS` = `60000`

---

## Stack

- **Backend:** Node.js + Express + Socket.io
- **Frontend:** Vanilla JS + HTML/CSS (sin frameworks, sin Canvas)
- **Seguridad:** Helmet, express-rate-limit, validación server-side completa

## Seguridad implementada

- Rate limiting en HTTP (100 req/15min) y Socket.io (15 acc/5s)
- Límite de conexiones por IP
- Validación de todos los inputs en servidor
- Fichas del oponente nunca expuestas al cliente
- Sanitización de nombres de jugadores
- CORS restrictivo en producción
- Helmet con CSP
- Limpieza automática de salas inactivas
- Manejo seguro de errores (sin stack traces en producción)
# Domino
