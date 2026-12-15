# Étape 1 : Build
FROM node:20-alpine AS build-stage

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Injection des URLs pour le site client (personnalisable via --build-arg)
ARG VITE_API_URL=https://manage.panyem.com/api
ARG VITE_SITE_URL=https://panyem.com
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_SITE_URL=$VITE_SITE_URL

RUN npm run build-only

# Étape 2 : Serveur Nginx
FROM nginx:stable-alpine

# Copie des fichiers buildés
COPY --from=build-stage /app/dist /usr/share/nginx/html

# Ajout de la config Nginx pour SPA (gestion des routes)
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
