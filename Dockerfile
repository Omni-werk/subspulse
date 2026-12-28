FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

# Linux PDF-to-image & OCR tools for scanned/image-only bank statement PDFs
RUN apk add --no-cache poppler-utils tesseract-ocr tesseract-ocr-data-eng

COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY --from=builder /app/dist ./dist
EXPOSE 5173
CMD ["node", "server/index.js"]
