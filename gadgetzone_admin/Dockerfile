# Étape 1 : Build de l'interface Admin
FROM node:20-alpine AS build-stage

WORKDIR /app

# Copie des fichiers de package pour le cache
COPY package*.json ./
RUN npm ci

# Copie du code source
COPY . .

# Construction de l'interface Admin (Vite)
RUN npm run build-only

# Étape 2 : Runtime Node.js
FROM node:20-alpine

WORKDIR /app

# Copie du package.json et package-lock.json
COPY package*.json ./
RUN npm ci --omit=dev

# Copie du serveur et des fichiers nécessaires
COPY server.js ./
COPY src/backend ./src/backend
# Copie du dossier dist construit à l'étape 1
COPY --from=build-stage /app/dist ./dist

# Création du dossier d'uploads (persistent volume) et permissions non-root
RUN mkdir -p public/uploads/products public/uploads/brands && chown -R node:node /app

# Configuration environnement
ENV NODE_ENV=production
ENV BACKEND_PORT=3001
ENV PORT=3001

USER node

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:3001/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Lancement du serveur
CMD ["node", "server.js"]
