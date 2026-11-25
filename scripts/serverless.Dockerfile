FROM public.ecr.aws/lambda/nodejs:22
WORKDIR /var/task
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
RUN npm ci --include=dev --no-audit --no-fund
COPY frontend frontend
COPY backend backend
COPY scripts/generate-pdf-fonts.mjs scripts/generate-pdf-fonts.mjs
COPY scripts/check-function-size.mjs scripts/check-function-size.mjs
RUN npm run build
COPY scripts scripts
ENV PDF_CHROMIUM_MODE=serverless
ENV NEXT_TEST_PDF=1
ENTRYPOINT []
CMD ["npm", "run", "test:next"]
