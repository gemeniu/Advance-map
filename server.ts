import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import cors from 'cors';
import axios from 'axios';
import dotenv from 'dotenv';
import http from 'http';

dotenv.config();

const app = express();
const PORT = 3000;
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(cors());
app.use(express.json());

// OpenSky Credentials
const OPENSKY_USERNAME = process.env.OPENSKY_USERNAME;
const OPENSKY_PASSWORD = process.env.OPENSKY_PASSWORD;

// Cache & State
let cachedFlights: any = null;
let lastFetchTime = 0;
let isFetching = false;
let anomalyCount = 0;
let fetchInterval = 10000; // 10 seconds default
let consecutiveFailures = 0;

// [REDIS-READY] In a production environment, cachedFlights would be stored in Redis
// e.g., await redis.set('flights_cache', JSON.stringify(cachedFlights), 'EX', 60);

// Flight Intelligence Engine
const previousStates = new Map<string, any>();

function processFlights(states: any[]) {
  const processed = [];
  anomalyCount = 0;

  for (const state of states) {
    const [
      icao24, callsign, origin_country, time_position, last_contact,
      longitude, latitude, baro_altitude, on_ground, velocity, true_track,
      vertical_rate, sensors, geo_altitude, squawk, spi, position_source
    ] = state;

    if (longitude === null || latitude === null) continue;

    const currentFlight = {
      icao24,
      callsign: callsign ? callsign.trim() : 'UNKNOWN',
      origin_country,
      longitude,
      latitude,
      altitude: baro_altitude || geo_altitude || 0,
      velocity: velocity || 0,
      heading: true_track || 0,
      vertical_rate: vertical_rate || 0,
      isAnomaly: false,
      isCollisionRisk: false
    };

    // Anomaly Detection
    const prevState = previousStates.get(icao24);
    if (prevState) {
      const altDrop = prevState.altitude - currentFlight.altitude;
      const speedDrop = (prevState.velocity - currentFlight.velocity) / (prevState.velocity || 1);
      const headingChange = Math.abs(prevState.heading - currentFlight.heading);
      const vertRateAbnormal = Math.abs(currentFlight.vertical_rate) > 15;

      if (altDrop > 500 || speedDrop > 0.4 || vertRateAbnormal || headingChange > 60) {
        currentFlight.isAnomaly = true;
        anomalyCount++;
      }
    }

    previousStates.set(icao24, currentFlight);
    processed.push(currentFlight);
  }

  // Proximity Risk Detection (O(N^2) simplified for max 500)
  for (let i = 0; i < processed.length; i++) {
    for (let j = i + 1; j < processed.length; j++) {
      const f1 = processed[i];
      const f2 = processed[j];
      
      // Simple distance calculation (approximate)
      const dx = f1.longitude - f2.longitude;
      const dy = f1.latitude - f2.latitude;
      const distSq = dx * dx + dy * dy;
      
      // ~5km is roughly 0.045 degrees
      if (distSq < 0.002) {
        f1.isCollisionRisk = true;
        f2.isCollisionRisk = true;
      }
    }
  }

  // Limit to 500
  return processed.slice(0, 500);
}

async function fetchOpenSkyData(bbox?: { lamin: number, lomin: number, lamax: number, lomax: number }) {
  if (isFetching) return cachedFlights;
  isFetching = true;

  try {
    const auth = (OPENSKY_USERNAME && OPENSKY_PASSWORD) 
      ? { username: OPENSKY_USERNAME, password: OPENSKY_PASSWORD }
      : undefined;

    let url = 'https://opensky-network.org/api/states/all';
    if (bbox) {
      url += `?lamin=${bbox.lamin}&lomin=${bbox.lomin}&lamax=${bbox.lamax}&lomax=${bbox.lomax}`;
    }

    const response = await axios.get(url, { 
      auth,
      timeout: 5000 
    });

    if (response.data && response.data.states) {
      cachedFlights = processFlights(response.data.states);
      lastFetchTime = Date.now();
      consecutiveFailures = 0;
      fetchInterval = 10000; // Reset to 10s on success
    }
  } catch (error: any) {
    console.error('OpenSky API Error:', error.message);
    // On failure, we just keep the cachedFlights
    consecutiveFailures++;
    // Exponential backoff: 10s, 20s, 40s, max 120s
    fetchInterval = Math.min(10000 * Math.pow(2, consecutiveFailures), 120000);
    console.log(`Retrying in ${fetchInterval / 1000} seconds...`);
  } finally {
    isFetching = false;
  }

  return cachedFlights;
}

// REST API
app.get('/api/flights', async (req, res) => {
  const { lamin, lomin, lamax, lomax } = req.query;
  
  let bbox;
  if (lamin && lomin && lamax && lomax) {
    bbox = {
      lamin: Number(lamin),
      lomin: Number(lomin),
      lamax: Number(lamax),
      lomax: Number(lomax)
    };
  }

  const data = await fetchOpenSkyData(bbox);
  res.json({
    flights: data || [],
    total: data ? data.length : 0,
    anomalies: anomalyCount,
    timestamp: lastFetchTime
  });
});

// WebSocket Broadcast
// [KAFKA-READY] In production, this would subscribe to a Kafka topic for flight updates
async function broadcastLoop() {
  if (wss.clients.size > 0) {
    const data = await fetchOpenSkyData();
    if (data) {
      const payload = JSON.stringify({
        type: 'FLIGHT_UPDATE',
        flights: data,
        total: data.length,
        anomalies: anomalyCount,
        timestamp: lastFetchTime
      });

      wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(payload);
        }
      });
    }
  }
  
  setTimeout(broadcastLoop, fetchInterval);
}

// Start the loop
broadcastLoop();

wss.on('connection', async (ws) => {
  console.log('Client connected to WebSocket');
  
  if (!cachedFlights) {
    await fetchOpenSkyData();
  }

  if (cachedFlights) {
    ws.send(JSON.stringify({
      type: 'FLIGHT_UPDATE',
      flights: cachedFlights,
      total: cachedFlights.length,
      anomalies: anomalyCount,
      timestamp: lastFetchTime
    }));
  }
  
  ws.on('close', () => {
    console.log('Client disconnected');
  });
});

// Vite Middleware
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
