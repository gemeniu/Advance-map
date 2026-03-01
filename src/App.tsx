import React, { useEffect, useRef, useState, useCallback } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { 
  Layers, Globe, Map as MapIcon, Moon, AlertTriangle, Crosshair, 
  Activity, Plane, Ship, CloudRain, Loader2, Wifi, WifiOff
} from 'lucide-react';
import { useFlightStore } from './store';
import { connectWebSocket, disconnectWebSocket } from './services/websocket';
import { useFlightTracking } from './hooks/useFlightTracking';

const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY || 'MQH5LBDRNTJzHAQ3dlhB';
const STADIA_KEY = import.meta.env.VITE_STADIA_KEY || '8471b784-1a44-4bb4-ae3c-65d4105d767e';

const STYLES = {
  satellite: {
    id: 'satellite',
    name: 'Satellite',
    provider: 'MapTiler',
    icon: <Globe className="w-4 h-4" />,
    url: `https://api.maptiler.com/maps/satellite/style.json?key=${MAPTILER_KEY}`
  },
  dark: {
    id: 'dark',
    name: 'Dark',
    provider: 'Stadia',
    icon: <Moon className="w-4 h-4" />,
    url: `https://tiles.stadiamaps.com/styles/alidade_smooth_dark.json?api_key=${STADIA_KEY}`
  },
  terrain: {
    id: 'terrain',
    name: 'Terrain',
    provider: 'Stadia',
    icon: <MapIcon className="w-4 h-4" />,
    url: `https://tiles.stadiamaps.com/styles/outdoors.json?api_key=${STADIA_KEY}`
  }
};

type StyleKey = keyof typeof STYLES;

export default function App() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  
  const [currentStyle, setCurrentStyle] = useState<StyleKey>('satellite');
  const [fallbackTriggered, setFallbackTriggered] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  
  const [viewState, setViewState] = useState({
    lng: 0,
    lat: 20,
    zoom: 2.5,
    pitch: 0,
    bearing: 0
  });

  const [cursorState, setCursorState] = useState({
    lng: 0,
    lat: 0
  });

  const { 
    flights, 
    selectedFlight, 
    activeLayers, 
    connectionStatus, 
    totalFlights, 
    totalAnomalies,
    toggleLayer,
    setSelectedFlight
  } = useFlightStore();

  useFlightTracking(mapRef);

  // Initialize Map
  useEffect(() => {
    if (!mapContainer.current) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: STYLES[currentStyle].url,
      center: [viewState.lng, viewState.lat],
      zoom: viewState.zoom,
      pitch: viewState.pitch,
      bearing: viewState.bearing
    });

    mapRef.current = map;

    // Controls
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.FullscreenControl(), 'bottom-right');
    map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl(), 'bottom-left');

    map.on('load', () => {
      setIsLoading(false);
    });

    map.on('mousemove', (e) => {
      setCursorState({
        lng: e.lngLat.lng,
        lat: e.lngLat.lat
      });
    });

    map.on('move', () => {
      const center = map.getCenter();
      setViewState({
        lng: center.lng,
        lat: center.lat,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing()
      });
    });

    map.on('click', 'flight-points', (e) => {
      if (e.features && e.features.length > 0) {
        const feature = e.features[0];
        const flight = flights.find(f => f.icao24 === feature.properties.icao24);
        if (flight) {
          setSelectedFlight(flight);
        }
      }
    });

    map.on('mouseenter', 'flight-points', () => {
      map.getCanvas().style.cursor = 'pointer';
    });

    map.on('mouseleave', 'flight-points', () => {
      map.getCanvas().style.cursor = '';
    });

    map.on('error', (e) => {
      console.error('Map error:', e.error?.message || 'Unknown error');
      const errorMsg = e.error?.message || '';
      if (errorMsg.includes('401') || errorMsg.includes('403') || errorMsg.includes('Failed to fetch') || errorMsg.includes('Load failed')) {
        if (currentStyle === 'satellite' && !fallbackTriggered) {
          console.warn("MapTiler failed. Triggering automatic failover to Stadia Dark.");
          setFallbackTriggered(true);
          handleStyleChange('dark', map);
        }
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount

  // WebSocket Connection
  useEffect(() => {
    connectWebSocket();
    return () => {
      disconnectWebSocket();
    };
  }, []);

  // Handle Style Change
  const handleStyleChange = (styleKey: StyleKey, mapInstance = mapRef.current) => {
    if (!mapInstance) return;
    
    setIsLoading(true);
    setCurrentStyle(styleKey);
    if (styleKey === 'satellite') setFallbackTriggered(false);

    const center = mapInstance.getCenter();
    const zoom = mapInstance.getZoom();
    const pitch = mapInstance.getPitch();
    const bearing = mapInstance.getBearing();

    mapInstance.setStyle(STYLES[styleKey].url);

    mapInstance.once('styledata', () => {
      mapInstance.jumpTo({ center, zoom, pitch, bearing });
      setIsLoading(false);
    });
  };

  return (
    <div className="w-full h-screen relative bg-[#050505] text-white font-mono overflow-hidden selection:bg-emerald-500/30">
      
      {/* Top Bar */}
      <div className="absolute top-0 left-0 right-0 z-10 p-4 pointer-events-none flex justify-between items-start">
        <div className="pointer-events-auto bg-black/80 backdrop-blur-md border border-white/10 p-4 rounded-lg shadow-2xl flex items-center gap-4">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-emerald-500 rounded flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.4)]">
            <Globe className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-emerald-400">
              WORLDVIEW ULTRA
            </h1>
            <div className="flex items-center gap-2 mt-0.5">
              <Crosshair className="w-3 h-3 text-emerald-400" />
              <p className="text-[10px] text-gray-400 uppercase tracking-widest">Multi-Layer Flight Intelligence</p>
            </div>
          </div>
        </div>

        {/* Status Bar */}
        <div className="pointer-events-auto bg-black/80 backdrop-blur-md border border-white/10 p-3 rounded-lg shadow-2xl flex gap-6 text-xs tracking-widest">
          <div className="flex flex-col">
            <span className="text-gray-500 text-[9px] uppercase">Aircraft</span>
            <span className="text-blue-400 font-bold text-sm">{totalFlights}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-gray-500 text-[9px] uppercase">Anomalies</span>
            <span className="text-purple-400 font-bold text-sm">{totalAnomalies}</span>
          </div>
          <div className="flex flex-col items-end border-l border-white/10 pl-6">
            <span className="text-gray-500 text-[9px] uppercase mb-1">Status</span>
            {connectionStatus === 'connected' ? (
              <div className="flex items-center gap-2 text-emerald-400">
                <Wifi className="w-4 h-4" />
                <span>LIVE</span>
              </div>
            ) : connectionStatus === 'connecting' ? (
              <div className="flex items-center gap-2 text-yellow-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>CONNECTING</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-red-400">
                <WifiOff className="w-4 h-4" />
                <span>DISCONNECTED</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Failsafe Alert */}
      {connectionStatus === 'disconnected' && (
        <div className="absolute top-24 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div className="bg-red-950/90 border border-red-500/50 text-red-200 px-6 py-3 rounded-lg shadow-[0_0_30px_rgba(239,68,68,0.3)] flex items-center gap-4 backdrop-blur-md animate-pulse">
            <WifiOff className="w-6 h-6 text-red-400" />
            <div className="flex flex-col">
              <span className="font-black tracking-widest text-sm">LIVE FEED DISCONNECTED</span>
              <span className="text-[10px] uppercase opacity-80">Retrying connection... Last known data displayed.</span>
            </div>
          </div>
        </div>
      )}

      {/* Loading Overlay */}
      {isLoading && (
        <div className="absolute inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center pointer-events-none transition-opacity duration-500">
          <div className="flex flex-col items-center gap-4 bg-black/80 p-6 rounded-xl border border-white/10 shadow-2xl">
            <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
            <p className="text-xs uppercase tracking-widest text-emerald-400 animate-pulse">Initializing Map Engine...</p>
          </div>
        </div>
      )}

      {/* Left Panel - Layers */}
      <div className="absolute top-24 left-4 z-10 pointer-events-auto flex flex-col gap-2 w-64">
        <div className="bg-black/80 backdrop-blur-md border border-white/10 rounded-lg shadow-2xl overflow-hidden">
          <div className="text-[10px] text-gray-500 uppercase tracking-widest px-4 py-3 border-b border-white/10 flex items-center gap-2 bg-white/5">
            <Activity className="w-3 h-3" /> Intelligence Layers
          </div>
          <div className="p-2 flex flex-col gap-1">
            <LayerToggle 
              active={activeLayers.flights} 
              onClick={() => toggleLayer('flights')} 
              icon={<Plane className="w-4 h-4" />} 
              label="Live Aircraft" 
            />
            <LayerToggle 
              active={activeLayers.speedVectors} 
              onClick={() => toggleLayer('speedVectors')} 
              icon={<Activity className="w-4 h-4" />} 
              label="Speed Vectors" 
            />
            <LayerToggle 
              active={activeLayers.density} 
              onClick={() => toggleLayer('density')} 
              icon={<Layers className="w-4 h-4" />} 
              label="Traffic Density" 
            />
            <LayerToggle 
              active={activeLayers.anomalies} 
              onClick={() => toggleLayer('anomalies')} 
              icon={<AlertTriangle className="w-4 h-4" />} 
              label="Anomalies" 
            />
            <LayerToggle 
              active={activeLayers.collisionRisk} 
              onClick={() => toggleLayer('collisionRisk')} 
              icon={<Crosshair className="w-4 h-4" />} 
              label="Collision Risk" 
            />
            <LayerToggle 
              active={activeLayers.trackMode} 
              onClick={() => toggleLayer('trackMode')} 
              icon={<Globe className="w-4 h-4" />} 
              label="Track Mode" 
            />
          </div>
        </div>
      </div>

      {/* Right Panel - Entity HUD */}
      {selectedFlight && (
        <div className="absolute top-24 right-4 z-10 pointer-events-auto flex flex-col gap-2 w-72">
          <div className="bg-black/80 backdrop-blur-md border border-white/10 rounded-lg shadow-2xl overflow-hidden">
            <div className="text-[10px] text-gray-500 uppercase tracking-widest px-4 py-3 border-b border-white/10 flex items-center justify-between bg-white/5">
              <div className="flex items-center gap-2">
                <Plane className="w-3 h-3" /> Entity HUD
              </div>
              <button onClick={() => setSelectedFlight(null)} className="hover:text-white transition-colors">✕</button>
            </div>
            <div className="p-4 flex flex-col gap-4">
              <div>
                <div className="text-2xl font-bold text-blue-400">{selectedFlight.callsign}</div>
                <div className="text-xs text-gray-500 uppercase tracking-widest">{selectedFlight.origin_country} • {selectedFlight.icao24}</div>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white/5 p-2 rounded border border-white/10">
                  <div className="text-[9px] text-gray-500 uppercase tracking-widest mb-1">Altitude</div>
                  <div className="text-sm font-bold">{selectedFlight.altitude.toFixed(0)} m</div>
                </div>
                <div className="bg-white/5 p-2 rounded border border-white/10">
                  <div className="text-[9px] text-gray-500 uppercase tracking-widest mb-1">Speed</div>
                  <div className="text-sm font-bold">{selectedFlight.velocity.toFixed(1)} m/s</div>
                </div>
                <div className="bg-white/5 p-2 rounded border border-white/10">
                  <div className="text-[9px] text-gray-500 uppercase tracking-widest mb-1">Heading</div>
                  <div className="text-sm font-bold">{selectedFlight.heading.toFixed(1)}°</div>
                </div>
                <div className="bg-white/5 p-2 rounded border border-white/10">
                  <div className="text-[9px] text-gray-500 uppercase tracking-widest mb-1">V-Rate</div>
                  <div className="text-sm font-bold">{selectedFlight.vertical_rate.toFixed(1)} m/s</div>
                </div>
              </div>

              {(selectedFlight.isAnomaly || selectedFlight.isCollisionRisk) && (
                <div className={`p-3 rounded border ${selectedFlight.isCollisionRisk ? 'bg-red-500/20 border-red-500/50 text-red-400' : 'bg-purple-500/20 border-purple-500/50 text-purple-400'}`}>
                  <div className="text-[10px] uppercase tracking-widest font-bold mb-1">Risk Status</div>
                  <div className="text-xs">
                    {selectedFlight.isCollisionRisk ? 'PROXIMITY ALERT' : 'ANOMALY DETECTED'}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Coordinates Bar */}
      <div className="absolute bottom-0 left-0 right-0 z-10 p-2 pointer-events-none flex justify-center">
        <div className="pointer-events-auto bg-black/80 backdrop-blur-md border border-white/10 px-4 py-1.5 rounded shadow-2xl flex items-center gap-6 text-[10px] text-emerald-400/80 tracking-widest">
          <div className="flex items-center gap-2">
            <span className="text-gray-500">LAT</span>
            <span>{cursorState.lat.toFixed(4)}°</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">LNG</span>
            <span>{cursorState.lng.toFixed(4)}°</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">Z</span>
            <span>{viewState.zoom.toFixed(1)}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">P</span>
            <span>{viewState.pitch.toFixed(0)}°</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">B</span>
            <span>{viewState.bearing.toFixed(0)}°</span>
          </div>
        </div>
      </div>

      {/* Map Container */}
      <div ref={mapContainer} className="w-full h-full" />
    </div>
  );
}

// Helper Component for Layer Toggles
function LayerToggle({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center justify-between px-3 py-2.5 rounded text-xs transition-all duration-300 ${
        active 
          ? 'bg-white/10 text-white border border-white/20' 
          : 'text-gray-400 hover:bg-white/5 hover:text-gray-200 border border-transparent'
      }`}
    >
      <div className="flex items-center gap-3">
        <div className={active ? 'text-emerald-400' : 'text-gray-500'}>
          {icon}
        </div>
        <span className="font-medium">{label}</span>
      </div>
      <div className={`w-2 h-2 rounded-full ${active ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]' : 'bg-gray-700'}`} />
    </button>
  );
}
