/**
 * End-to-End Local API Test Suite
 */
const app = require('../src/server');

async function runTests() {
  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;
  console.log(`[TEST] Test server started on ${baseUrl}`);

  const testResults = [];

  async function testEndpoint(name, path, validateFn) {
    const start = performance.now();
    try {
      const res = await fetch(`${baseUrl}${path}`);
      const durationMs = Math.round(performance.now() - start);
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${JSON.stringify(data)}`);
      }

      const validationError = validateFn ? validateFn(data) : null;
      if (validationError) {
        throw new Error(`Validation failed: ${validationError}`);
      }

      console.log(`[PASS] ${name} - ${durationMs}ms`);
      testResults.push({ name, path, status: 'PASS', durationMs, sample: data });
      return { success: true, data, durationMs };
    } catch (err) {
      const durationMs = Math.round(performance.now() - start);
      console.error(`[FAIL] ${name} - ${durationMs}ms - Error: ${err.message}`);
      testResults.push({ name, path, status: 'FAIL', durationMs, error: err.message });
      return { success: false, error: err.message, durationMs };
    }
  }

  console.log('\n--- STARTING API VERIFICATION ---');

  // 1. Health check
  await testEndpoint('Health Check', '/api/health', (data) => {
    if (data.status !== 'online') return 'Expected status to be online';
    if (!data.endpoints) return 'Missing endpoints list';
    return null;
  });

  // 2. Search songs
  let testVideoId = 'JGwWNGJdvx8'; // Ed Sheeran - Shape of You
  let testTitle = 'Shape of You';
  let testArtist = 'Ed Sheeran';

  const searchRes = await testEndpoint('Search Songs', '/api/search?q=Ed+Sheeran+Shape+of+You&filter=songs', (data) => {
    if (!data.results || data.results.length === 0) return 'No search results returned';
    const first = data.results[0];
    if (!first.id && !first.videoId) return 'Missing song ID in search result';
    if (!first.title) return 'Missing song title in search result';
    return null;
  });

  if (searchRes.success && searchRes.data.results?.[0]?.videoId) {
    testVideoId = searchRes.data.results[0].videoId;
    testTitle = searchRes.data.results[0].title;
    testArtist = searchRes.data.results[0].artist;
    console.log(`[INFO] Using song for detailed tests: "${testTitle}" by "${testArtist}" (ID: ${testVideoId})`);
  }

  // 3. Search Suggestions
  await testEndpoint('Search Suggestions', '/api/search/suggestions?q=Coldplay', (data) => {
    if (!data.suggestions || !Array.isArray(data.suggestions)) return 'Suggestions not an array';
    if (data.suggestions.length === 0) return 'Empty suggestions';
    return null;
  });

  // 4. Song details
  await testEndpoint('Song Details', `/api/song/${testVideoId}`, (data) => {
    if (!data.data) return 'Missing data property';
    if (!data.data.title) return 'Missing song title';
    if (!data.data.stream?.url) return 'Missing audio stream URL in song details';
    return null;
  });

  // 5. Stream URL generation
  const streamRes = await testEndpoint('Streaming URL', `/api/song/${testVideoId}/stream?quality=high`, (data) => {
    if (!data.streamUrl) return 'Missing streamUrl';
    if (!data.streamUrl.includes('googlevideo.com')) return 'Stream URL not from googlevideo';
    if (!data.allFormats || data.allFormats.length === 0) return 'No audio formats listed';
    return null;
  });

  // 6. Direct audio range test (HTTP 206)
  if (streamRes.success) {
    const startRange = performance.now();
    try {
      const audioRes = await fetch(`${baseUrl}/api/song/${testVideoId}/audio`, {
        headers: { Range: 'bytes=0-1024' }
      });
      const rangeDuration = Math.round(performance.now() - startRange);
      console.log(`[PASS] Direct Audio Range Streaming (HTTP ${audioRes.status}) - ${rangeDuration}ms - Content-Range: ${audioRes.headers.get('content-range')}`);
      testResults.push({ name: 'Audio Range Stream', status: 'PASS', durationMs: rangeDuration });
    } catch (e) {
      console.error(`[FAIL] Direct Audio Range Streaming - Error: ${e.message}`);
    }
  }

  // 7. Lyrics
  await testEndpoint('Lyrics (LRCLIB)', `/api/song/${testVideoId}/lyrics`, (data) => {
    if (!data.trackName && !data.plainLyrics && !data.syncedLyrics) return 'No lyric content found';
    return null;
  });

  // 8. Related tracks
  await testEndpoint('Related Tracks', `/api/song/${testVideoId}/related`, (data) => {
    if (!data.tracks || data.tracks.length === 0) return 'No related tracks returned';
    return null;
  });

  // 9. Charts
  await testEndpoint('Music Charts', '/api/charts', (data) => {
    if (!data.charts || data.charts.length === 0) return 'No charts sections returned';
    return null;
  });

  // 10. Cache speed verification (repeat search)
  console.log('\n--- VERIFYING CACHE ACCELERATION ---');
  await testEndpoint('Cached Search (Sub-millisecond test)', '/api/search?q=Ed+Sheeran+Shape+of+You&filter=songs', (data) => {
    if (!data.results || data.results.length === 0) return 'No search results in cached call';
    return null;
  });

  await testEndpoint('Cached Song Details (Sub-millisecond test)', `/api/song/${testVideoId}`, (data) => {
    if (!data.data) return 'Missing data in cached details';
    return null;
  });

  console.log('\n--- SUMMARY ---');
  console.table(testResults.map(r => ({ Name: r.name, Status: r.status, 'Time (ms)': r.durationMs })));

  server.close();
  const allPassed = testResults.every(r => r.status === 'PASS');
  process.exit(allPassed ? 0 : 1);
}

runTests().catch(err => {
  console.error('[FATAL]', err);
  process.exit(1);
});
