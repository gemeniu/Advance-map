import { create } from 'zustand';

export interface Flight {
  icao24: string;
  callsign: string;
  origin_country: string;
  longitude: number;
  latitude: number;
  altitude: number;
  velocity: number;
  heading: number;
  vertical_rate: number;
  isAnomaly: boolean;
  isCollisionRisk: boolean;
}

interface FlightState {
  flights: Flight[];
  selectedFlight: Flight | null;
  activeLayers: {
    flights: boolean;
    speedVectors: boolean;
    density: boolean;
    anomalies: boolean;
    collisionRisk: boolean;
    trackMode: boolean;
  };
  connectionStatus: 'connected' | 'disconnected' | 'connecting';
  totalFlights: number;
  totalAnomalies: number;
  
  setFlights: (flights: Flight[]) => void;
  setSelectedFlight: (flight: Flight | null) => void;
  toggleLayer: (layer: keyof FlightState['activeLayers']) => void;
  setConnectionStatus: (status: FlightState['connectionStatus']) => void;
  setCounts: (total: number, anomalies: number) => void;
}

export const useFlightStore = create<FlightState>((set) => ({
  flights: [],
  selectedFlight: null,
  activeLayers: {
    flights: true,
    speedVectors: false,
    density: false,
    anomalies: true,
    collisionRisk: true,
    trackMode: false
  },
  connectionStatus: 'connecting',
  totalFlights: 0,
  totalAnomalies: 0,

  setFlights: (flights) => set({ flights }),
  setSelectedFlight: (flight) => set({ selectedFlight: flight }),
  toggleLayer: (layer) => set((state) => ({
    activeLayers: {
      ...state.activeLayers,
      [layer]: !state.activeLayers[layer]
    }
  })),
  setConnectionStatus: (status) => set({ connectionStatus: status }),
  setCounts: (total, anomalies) => set({ totalFlights: total, totalAnomalies: anomalies })
}));
