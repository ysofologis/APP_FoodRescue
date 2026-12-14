# Backend Dockerfile
# Multi-stage build for NestJS application

# Build stage
FROM node:20-alpine AS build
WORKDIR /app

# Install dependencies
COPY backend/package*.json ./
RUN npm ci --only=production && npm cache clean --force

# Copy source and build
COPY backend/ .
RUN npm run build

# Production stage
FROM node:20-alpine AS production
WORKDIR /app

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nextjs -u 1001

# Copy package files and dependencies
COPY backend/package*.json ./
COPY --from=build /app/node_modules ./node_modules

# Copy built application
COPY --from=build /app/dist ./dist
COPY backend/food-rescue.db ./

# Change ownership
RUN chown -R nextjs:nodejs /app
USER nextjs

# Expose port and start
EXPOSE 3000
ENV NODE_ENV=production
CMD ["node", "dist/main"]