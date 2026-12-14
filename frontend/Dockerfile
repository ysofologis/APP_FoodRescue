# Frontend Dockerfile
# Multi-stage build for Angular application

# Build stage
FROM node:20-alpine AS build
WORKDIR /app

# Install dependencies
COPY frontend/package*.json ./
RUN npm ci --only=dev

# Copy source and build
COPY frontend/ .
RUN npm run build --prod

# Production stage (using nginx)
FROM nginx:alpine AS production

# Copy built files
COPY --from=build /app/dist/food-rescue-frontend/browser /usr/share/nginx/html

# Custom nginx config for SPA routing
COPY <<'EOF' /etc/nginx/conf.d/default.conf
server {
    listen 80;
    server_name localhost;
    
    root /usr/share/nginx/html;
    index index.html;
    
    location / {
        try_files $uri $uri/ /index.html;
    }
    
    # API proxy - forward /api to backend service
    location /api/ {
        proxy_pass http://food-rescue-api:3000/api/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
EOF

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]