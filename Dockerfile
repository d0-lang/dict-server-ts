FROM oven/bun:1.4.4-slim
WORKDIR /app

# Every workspace's package.json, so the lockfile matches.
COPY package.json bun.lock tsconfig.json ./
COPY packages/core/package.json packages/core/
COPY apps/importer/package.json apps/importer/
COPY apps/server/package.json apps/server/
RUN bun install --frozen-lockfile --production

# Kiwi's model, Korean's analyzer, which isn't on npm (models/kiwi).
COPY apps/server/scripts/kiwi-model.ts apps/server/scripts/
RUN bun apps/server/scripts/kiwi-model.ts

COPY packages/core/src packages/core/src
COPY apps/server/src apps/server/src
# The server as one file: loading its packages' thousands of files took 3 s, and
# far longer from a cold disk. Three folders deep, as the sources are, since
# they find `languages/` and `spec/` from their own path. The analyzers stay
# packages: they read their WebAssembly from their folders.
RUN bun build apps/server/src/index.ts \
  --target=bun --outdir=apps/server/dist --sourcemap=linked \
  --external lindera-wasm-unidic --external kiwi-nlp
# Each language's settings, read at startup (grammar files are the importer's).
COPY languages languages
# The templates, the default legal documents with INCLUDE_LEGAL=true. Mount
# your filled-in copies and point PRIVACY_FILE and TOS_FILE at them.
COPY legal legal

# The release this image is, so compose.yaml fetches its dictionaries.
ARG VERSION=""
ENV DICT_RELEASE=$VERSION

# Dictionaries are mounted at /app/data and the key at /app/identity, see compose.yaml.
# Created here so named volumes mounted on them start out writable by bun.
RUN mkdir -p /app/data /app/identity && chown bun:bun /app/data /app/identity
USER bun
EXPOSE 3000
CMD ["bun", "apps/server/dist/index.js"]
