import React, { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import { useFlightStore } from '../store';

export const useFlightTracking = (mapRef: React.MutableRefObject<maplibregl.Map | null>) => {
  const { flights, activeLayers, selectedFlight } = useFlightStore();
  const animationRef = useRef<number>();

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateSources = () => {
      const flightFeatures = flights.map(flight => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [flight.longitude, flight.latitude]
        },
        properties: {
          ...flight,
          color: flight.altitude > 9000 ? '#ef4444' : flight.altitude > 3000 ? '#f97316' : '#eab308'
        }
      }));

      const geojson: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: flightFeatures as any
      };

      const source = map.getSource('flights') as maplibregl.GeoJSONSource;
      if (source) {
        source.setData(geojson);
      } else {
        map.addSource('flights', {
          type: 'geojson',
          data: geojson,
          cluster: activeLayers.density,
          clusterMaxZoom: 14,
          clusterRadius: 50
        });

        // Heatmap for Density
        map.addLayer({
          id: 'flight-density',
          type: 'heatmap',
          source: 'flights',
          maxzoom: 9,
          paint: {
            'heatmap-weight': 1,
            'heatmap-intensity': [
              'interpolate', ['linear'], ['zoom'],
              0, 1,
              9, 3
            ],
            'heatmap-color': [
              'interpolate', ['linear'], ['heatmap-density'],
              0, 'rgba(33,102,172,0)',
              0.2, 'rgb(103,169,207)',
              0.4, 'rgb(209,229,240)',
              0.6, 'rgb(253,219,199)',
              0.8, 'rgb(239,138,98)',
              1, 'rgb(178,24,43)'
            ],
            'heatmap-radius': [
              'interpolate', ['linear'], ['zoom'],
              0, 2,
              9, 20
            ],
            'heatmap-opacity': 0.7
          }
        });

        // Add Layers
        map.addLayer({
          id: 'flight-points',
          type: 'symbol',
          source: 'flights',
          layout: {
            'icon-image': 'airport-15', // Built-in icon
            'icon-rotate': ['get', 'heading'],
            'icon-size': [
              'interpolate', ['linear'], ['zoom'],
              0, 0.5,
              10, 1,
              22, 2
            ],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true
          },
          paint: {
            'icon-color': [
              'case',
              ['==', ['get', 'isAnomaly'], true], '#a855f7',
              ['get', 'color']
            ],
            'icon-halo-color': '#000',
            'icon-halo-width': 1
          }
        });

        // Anomaly Highlight
        map.addLayer({
          id: 'flight-anomaly',
          type: 'circle',
          source: 'flights',
          filter: ['==', ['get', 'isAnomaly'], true],
          paint: {
            'circle-radius': 15,
            'circle-color': '#a855f7',
            'circle-opacity': 0.4,
            'circle-blur': 1
          }
        });

        // Collision Risk Ring
        map.addLayer({
          id: 'flight-risk',
          type: 'circle',
          source: 'flights',
          filter: ['==', ['get', 'isCollisionRisk'], true],
          paint: {
            'circle-radius': 20,
            'circle-color': 'transparent',
            'circle-stroke-color': '#ef4444',
            'circle-stroke-width': 2,
            'circle-opacity': 0.8
          }
        });

        // Speed Vector
        map.addLayer({
          id: 'flight-vectors',
          type: 'line',
          source: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] }
          },
          paint: {
            'line-color': '#3b82f6',
            'line-width': 2,
            'line-opacity': 0.6
          }
        });
      }

      // Update Speed Vectors
      if (activeLayers.speedVectors) {
        const vectorFeatures = flights.map(f => {
          // Calculate end point based on velocity and heading
          // Simple approximation for visualization
          const dist = (f.velocity * 60) / 111320; // Distance in degrees for 1 minute
          const rad = (f.heading * Math.PI) / 180;
          const endLng = f.longitude + dist * Math.sin(rad);
          const endLat = f.latitude + dist * Math.cos(rad);

          return {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [f.longitude, f.latitude],
                [endLng, endLat]
              ]
            }
          };
        });

        const vectorSource = map.getSource('flight-vectors') as maplibregl.GeoJSONSource;
        if (vectorSource) {
          vectorSource.setData({
            type: 'FeatureCollection',
            features: vectorFeatures as any
          });
        }
      } else {
        const vectorSource = map.getSource('flight-vectors') as maplibregl.GeoJSONSource;
        if (vectorSource) {
          vectorSource.setData({ type: 'FeatureCollection', features: [] });
        }
      }

      // Track Mode
      if (activeLayers.trackMode && selectedFlight) {
        const target = flights.find(f => f.icao24 === selectedFlight.icao24);
        if (target) {
          map.easeTo({
            center: [target.longitude, target.latitude],
            bearing: target.heading,
            duration: 1000,
            easing: (t) => t
          });
        }
      }
    };

    updateSources();

    // Animation Loop for smooth interpolation (Optional enhancement)
    const animate = () => {
      // In a full implementation, we would interpolate positions here
      // For now, we rely on the 10s updates and easeTo for tracking
      animationRef.current = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [flights, activeLayers, selectedFlight, mapRef]);

  // Handle Layer Visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (map.getLayer('flight-points')) {
      map.setLayoutProperty('flight-points', 'visibility', activeLayers.flights ? 'visible' : 'none');
    }
    if (map.getLayer('flight-risk')) {
      map.setLayoutProperty('flight-risk', 'visibility', activeLayers.collisionRisk ? 'visible' : 'none');
    }
    if (map.getLayer('flight-vectors')) {
      map.setLayoutProperty('flight-vectors', 'visibility', activeLayers.speedVectors ? 'visible' : 'none');
    }
    if (map.getLayer('flight-density')) {
      map.setLayoutProperty('flight-density', 'visibility', activeLayers.density ? 'visible' : 'none');
    }
    if (map.getLayer('flight-anomaly')) {
      map.setLayoutProperty('flight-anomaly', 'visibility', activeLayers.anomalies ? 'visible' : 'none');
    }
  }, [activeLayers, mapRef]);
};
