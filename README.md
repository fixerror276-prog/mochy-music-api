# Mochy Music REST API

A high-performance Node.js REST API providing music search, detailed metadata, direct audio streaming URLs, synchronized and plain lyrics, related track queues, album and artist lookups, and charts.

Adapted from the provider architecture of [Mochy-Music](https://github.com/realidkroo/Mochy-Music).

---

## Features

- **Blazing Fast**: In-memory LRU TTL caching layer + Vercel Edge caching headers (`s-maxage=3600`) deliver responses in single-digit milliseconds for cached hits.
- **Direct Playable Streaming URLs**: Employs validated native client signatures to extract direct `googlevideo` audio streams without signature ciphers.
- **Audio Proxy Streaming**: Built-in HTTP 206 Partial Content range stream endpoint (`/api/song/:id/audio`) ready for direct inclusion in HTML `<audio>` elements or mobile players.
- **Synced & Plain Lyrics**: Integrated LRCLIB provider with clean title/artist heuristics and timestamped LRC parsing.
- **Rich Music Metadata**: Search songs, albums, artists, playlists, and discover trending charts.
- **Serverless & Edge Ready**: Native Vercel zero-config deployment.

---

## Endpoints

### 1. Health & Status
```http
GET /api/health
```
Returns system status, active version, cache hit rate, and registered endpoints.

### 2. Search Music
```http
GET /api/search?q={query}&filter={all|songs|videos|albums|artists|playlists}
```
**Parameters:**
- `q` (required): Search keywords (e.g. `Adele Someone Like You`).
- `filter` (optional): `all` (default), `songs`, `videos`, `albums`, `artists`, `playlists`.

### 3. Search Suggestions
```http
GET /api/search/suggestions?q={query}
```
Returns autocomplete queries and instant suggestions.

### 4. Song Details & Streams
```http
GET /api/song/:id
```
Returns title, artist, album, duration, thumbnails, view count, and available audio stream formats.

### 5. Direct Streaming URLs
```http
GET /api/song/:id/stream?quality={high|medium|low|auto}
```
Returns direct playable audio URLs with bitrate, mimeType, contentLength, and audio quality tags.

### 6. Audio Streaming Proxy (HTTP 206 Range)
```http
GET /api/song/:id/audio
```
Direct audio pipe with byte-range seeking support.

### 7. Lyrics (Synced & Plain)
```http
GET /api/song/:id/lyrics
GET /api/lyrics?track={name}&artist={artist}
```
Returns plain text lyrics and parsed timestamped synced lyrics (`parsedSyncedLyrics`).

### 8. Related Tracks / Up Next
```http
GET /api/song/:id/related
```
Returns recommended queue tracks for continuous playback.

### 9. Album Details
```http
GET /api/album/:id
```
Returns album metadata, track list, and durations.

### 10. Artist Details
```http
GET /api/artist/:id
```
Returns artist bio, top tracks, albums, and singles.

### 11. Charts & Trending
```http
GET /api/charts
```
Returns current trending songs and top music charts.

---

## Installation & Local Development

```bash
git clone https://github.com/fixerror276-prog/mochy-music-api.git
cd mochy-music-api
npm install
npm start
```
The server will start on `http://localhost:3000`.

---

## Deployment to Vercel

```bash
npx vercel --prod
```
Or connect the repository on your Vercel Dashboard for automated continuous deployment.

---

## License

MIT
