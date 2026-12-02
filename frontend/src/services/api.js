const API_BASE = import.meta.env.VITE_API_BASE || '/api';

async function request(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const config = {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  };

  let res;
  try {
    res = await fetch(url, config);
  } catch (err) {
    throw new Error(
      `Backend API unreachable at ${url}. Ensure the FastAPI/OpenDSS backend server is running. (${err.message})`
    );
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let message = `HTTP ${res.status} ${res.statusText}`;
    if (contentType.includes('application/json')) {
      try {
        const errData = await res.json();
        if (typeof errData.detail === 'string') {
          message = errData.detail;
        } else if (Array.isArray(errData.detail)) {
          message = errData.detail
            .map((e) => `${(e.loc || []).join('.')}: ${e.msg}`)
            .join('; ');
        } else if (errData.message) {
          message = errData.message;
        }
      } catch {
        // Fallback to HTTP status
      }
    }
    throw new Error(message);
  }

  if (contentType.includes('application/json')) {
    return res.json();
  }
  return res;
}

export const gridApi = {
  getHealth: () => request('/health'),

  getNetworks: () => request('/networks'),

  runLoadFlow: (payload) =>
    request('/simulation/loadflow', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  simulateFault: (payload) =>
    request('/simulation/fault', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  localizeFault: (payload) =>
    request('/analysis/localize', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  optimizeSensors: (payload) =>
    request('/analysis/sensors', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runRobustness: (payload) =>
    request('/analysis/robustness', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runPerformance: (payload) =>
    request('/analysis/performance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reconfigureNetwork: (payload) =>
    request('/network/reconfigure', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateReport: (payload) =>
    request('/reports/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getReportDownloadUrl: (filename) =>
    `${API_BASE}/reports/download/${encodeURIComponent(filename)}`,

  getSimulationHistory: (networkId) =>
    request(`/simulations/history${networkId ? `?network_id=${encodeURIComponent(networkId)}` : ''}`),

  getDigitalTwinNetwork: (networkId) =>
    request(`/digital-twin/network?network_id=${encodeURIComponent(networkId)}`),

  getDigitalTwinState: (networkId, simulationId = null, sensors = []) => {
    const params = new URLSearchParams({ network_id: networkId });
    if (simulationId) params.set('simulation_id', simulationId);
    if (sensors && sensors.length > 0) params.set('sensors', sensors.join(','));
    return request(`/digital-twin/state?${params.toString()}`);
  },

  computeProbabilityHeatmap: (payload) =>
    request('/analysis/probability-heatmap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeCriticalLoads: (payload) =>
    request('/critical-loads/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  prioritizeCriticalLoads: (payload) =>
    request('/critical-loads/prioritize', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeFaultPrediction: (payload) =>
    request('/prediction/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPredictionHistory: (networkId) =>
    request(`/prediction/history${networkId ? `?network_id=${encodeURIComponent(networkId)}` : ''}`),

  calculateResilience: (payload) =>
    request('/resilience/calculate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getResilienceHistory: (networkId) =>
    request(`/resilience/history${networkId ? `?network_id=${encodeURIComponent(networkId)}` : ''}`),
};
