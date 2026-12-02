import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScadaLayout } from './layouts/ScadaLayout';
import { SectionTabs } from './components/SectionTabs';
import { SECTION_TABS, resolveRouteId } from './config/navigation';
import { gridApi } from './services/api';

const lazyPage = (loader, exportName) =>
  lazy(() => loader().then((m) => ({ default: m[exportName] })));

const UserGuidePage = lazyPage(() => import('./pages/UserGuidePage'), 'UserGuidePage');
const OverviewPage = lazyPage(() => import('./pages/OverviewPage'), 'OverviewPage');
const DigitalTwinPage = lazyPage(() => import('./pages/DigitalTwinPage'), 'DigitalTwinPage');
const SimulatorPage = lazyPage(() => import('./pages/SimulatorPage'), 'SimulatorPage');
const FaultAnalysisPage = lazyPage(() => import('./pages/FaultAnalysisPage'), 'FaultAnalysisPage');
const HeatmapPage = lazyPage(() => import('./pages/HeatmapPage'), 'HeatmapPage');
const SensorOptimizationPage = lazyPage(() => import('./pages/SensorOptimizationPage'), 'SensorOptimizationPage');
const RobustnessPage = lazyPage(() => import('./pages/RobustnessPage'), 'RobustnessPage');
const PerformancePage = lazyPage(() => import('./pages/PerformancePage'), 'PerformancePage');
const CriticalLoadsPage = lazyPage(() => import('./pages/CriticalLoadsPage'), 'CriticalLoadsPage');
const RecoveryPage = lazyPage(() => import('./pages/RecoveryPage'), 'RecoveryPage');
const ResiliencePage = lazyPage(() => import('./pages/ResiliencePage'), 'ResiliencePage');
const ReportsPage = lazyPage(() => import('./pages/ReportsPage'), 'ReportsPage');
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'), 'SettingsPage');

function formatTimeNow() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [backendHealth, setBackendHealth] = useState(null);
  const [networks, setNetworks] = useState([]);
  const [selectedNetworkId, setSelectedNetworkId] = useState('ieee33');

  const [loadFlowResult, setLoadFlowResult] = useState(null);
  const [faultResult, setFaultResult] = useState(null);
  const [localizationResult, setLocalizationResult] = useState(null);
  const [sensorResult, setSensorResult] = useState(null);
  const [robustnessResult, setRobustnessResult] = useState(null);
  const [performanceResult, setPerformanceResult] = useState(null);
  const [criticalLoadsResult, setCriticalLoadsResult] = useState(null);
  const [recoveryResult, setRecoveryResult] = useState(null);
  const [resilienceResult, setResilienceResult] = useState(null);
  const [generatedReport, setGeneratedReport] = useState(null);

  const [activeSensors, setActiveSensors] = useState([]);
  const [recentEvents, setRecentEvents] = useState([]);
  const [simulationHistory, setSimulationHistory] = useState([]);
  const [lastSimTimestamp, setLastSimTimestamp] = useState(null);
  const [loadingMap, setLoadingMap] = useState({});
  const [toast, setToast] = useState(null);
  const autoSolvedNetRef = useRef(null);

  const [settings, setSettings] = useState({
    voltageDropThresholdPu: 0.03,
    ansiMinPu: 0.95,
  });

  const pushEvent = useCallback((kind, title, detail) => {
    setRecentEvents((prev) => [
      { kind, title, detail, timestamp: formatTimeNow() },
      ...prev.slice(0, 24),
    ]);
  }, []);

  const showToast = useCallback((type, message) => {
    setToast({ type, message });
  }, []);

  const refreshHistory = useCallback(async (nid) => {
    try {
      const res = await gridApi.getSimulationHistory(nid);
      setSimulationHistory(res.history || []);
    } catch {
      // ignore if offline
    }
  }, []);

  const setBusy = (key, value) => {
    setLoadingMap((prev) => ({ ...prev, [key]: value }));
  };

  // Load initial health & network catalog
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const [health, nets] = await Promise.all([
          gridApi.getHealth(),
          gridApi.getNetworks(),
        ]);
        if (cancelled) return;
        setBackendHealth(health);
        const list = nets.networks || [];
        setNetworks(list);
        if (list.length > 0) {
          const defaultNet = list.find((n) => n.id === 'ieee33') || list[0];
          setSelectedNetworkId(defaultNet.id);
          setActiveSensors(defaultNet.default_sensors || []);
        }
      } catch (err) {
        if (!cancelled) {
          setBackendHealth({ opendss_available: false, status: 'offline' });
          showToast('warning', err.message);
        }
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  const currentTopology = useMemo(
    () => networks.find((n) => n.id === selectedNetworkId) || null,
    [networks, selectedNetworkId]
  );

  // Switch network handler
  const handleSelectNetwork = useCallback(
    (netId) => {
      autoSolvedNetRef.current = null;
      setSelectedNetworkId(netId);
      const net = networks.find((n) => n.id === netId);
      setActiveSensors(net?.default_sensors || []);
      setLoadFlowResult(null);
      setFaultResult(null);
      setLocalizationResult(null);
      setSensorResult(null);
      setRobustnessResult(null);
      setPerformanceResult(null);
      setCriticalLoadsResult(null);
      setRecoveryResult(null);
      setResilienceResult(null);
      setGeneratedReport(null);
      pushEvent('INFO', `Switched Feeder to ${net?.name || netId}`, 'Ready for OpenDSS solve');
    },
    [networks, pushEvent]
  );

  // Auto-run initial load flow once when a feeder is selected
  useEffect(() => {
    const netId = currentTopology?.id;
    if (!netId || autoSolvedNetRef.current === netId) return;
    autoSolvedNetRef.current = netId;
    let cancelled = false;
    async function runInitial() {
      setBusy('loadflow', true);
      try {
        const res = await gridApi.runLoadFlow({
          network_id: netId,
          load_multiplier: 1.0,
        });
        if (cancelled) return;
        setLoadFlowResult(res);
        setLastSimTimestamp(formatTimeNow());
        refreshHistory(netId);
        pushEvent(
          'LOADFLOW',
          `Initial Load Flow (${netId})`,
          `Losses: ${res.summary.total_loss_kw.toFixed(2)} kW · Min V: ${res.summary.min_bus_voltage_pu.toFixed(4)} pu`
        );
      } catch {
        if (!cancelled) {
          autoSolvedNetRef.current = null;
        }
      } finally {
        setBusy('loadflow', false);
      }
    }
    runInitial();
    return () => {
      cancelled = true;
    };
  }, [currentTopology?.id, pushEvent, refreshHistory]);

  const handleRunLoadFlow = async (loadMultiplier = 1.0) => {
    setBusy('loadflow', true);
    try {
      const res = await gridApi.runLoadFlow({
        network_id: selectedNetworkId,
        load_multiplier: loadMultiplier,
      });
      setLoadFlowResult(res);
      setFaultResult(null);
      setLocalizationResult(null);
      setLastSimTimestamp(formatTimeNow());
      refreshHistory(selectedNetworkId);
      pushEvent(
        'LOADFLOW',
        `Load Flow Solved (${selectedNetworkId} @ ${Math.round(loadMultiplier * 100)}%)`,
        `Loss ${res.summary.total_loss_kw.toFixed(2)} kW · V_min ${res.summary.min_bus_voltage_pu.toFixed(4)} pu`
      );
      showToast('info', `OpenDSS load flow converged in ${res.execution_time_ms.toFixed(1)} ms.`);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusy('loadflow', false);
    }
  };

  const handleRunFaultAndLocalize = async (params) => {
    setBusy('fault', true);
    try {
      const simRes = await gridApi.simulateFault({
        network_id: selectedNetworkId,
        branch_id: params.branch_id,
        fault_type: params.fault_type,
        alpha: params.alpha,
        fault_resistance_ohm: params.fault_resistance_ohm,
        fault_reactance_ohm: params.fault_reactance_ohm,
        duration_ms: params.duration_ms,
        load_multiplier: params.load_multiplier,
        sensor_buses: activeSensors,
      });

      // Blind localization receives ONLY the sanitized sensor observations & scenario validation handle
      const locRes = await gridApi.localizeFault({
        network_id: selectedNetworkId,
        scenario_id: simRes.scenario_id,
        method: params.method,
        sensor_buses: activeSensors,
        voltage_drop_threshold_pu: settings.voltageDropThresholdPu,
      });

      setFaultResult(simRes);
      setLocalizationResult(locRes);
      setLastSimTimestamp(formatTimeNow());
      refreshHistory(selectedNetworkId);
      pushEvent(
        'FAULT',
        `${params.fault_type} Fault on ${params.branch_id}`,
        `Est: ${locRes.estimated_branch_id} (${Math.round(locRes.estimated_alpha * 100)}%) · Err: ${locRes.localization_error_km.toFixed(3)} km`
      );
      showToast(
        locRes.exact_branch_match ? 'info' : 'warning',
        `Fault localized to ${locRes.estimated_branch_id} (Error: ${locRes.localization_error_km.toFixed(4)} km).`
      );
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusy('fault', false);
    }
  };

  const handleOptimizeSensors = async (params) => {
    setBusy('sensors', true);
    try {
      const res = await gridApi.optimizeSensors({
        network_id: selectedNetworkId,
        ...params,
      });
      setSensorResult(res);
      setLastSimTimestamp(formatTimeNow());
      pushEvent(
        'SENSORS',
        `Sensor Optimization (${res.num_sensors} sensors)`,
        `Coverage: ${res.optimized.coverage_pct.toFixed(1)}% · Loc Acc: ${res.optimized.localization_accuracy_pct.toFixed(1)}%`
      );
      showToast('info', `Optimized ${res.num_sensors} sensors: [${res.recommended_buses.join(', ')}].`);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusy('sensors', false);
    }
  };

  const handleRunRobustness = async (params) => {
    setBusy('robustness', true);
    try {
      const res = await gridApi.runRobustness({
        network_id: selectedNetworkId,
        sensor_buses: activeSensors,
        ...params,
      });
      setRobustnessResult(res);
      setLastSimTimestamp(formatTimeNow());
      pushEvent(
        'ROBUSTNESS',
        `Robustness Suite (${res.summary.total_scenarios} scenarios)`,
        `Uncertainty: ${res.uncertainty_indicator} · Mean Error: ${res.summary.mean_error_km.toFixed(4)} km`
      );
      showToast('info', `Robustness sweeps completed (${res.summary.total_scenarios} OpenDSS scenarios).`);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusy('robustness', false);
    }
  };

  const handleRunPerformance = async (params) => {
    setBusy('performance', true);
    try {
      const res = await gridApi.runPerformance({
        network_id: selectedNetworkId,
        sensor_buses: activeSensors,
        ...params,
      });
      setPerformanceResult(res);
      setLastSimTimestamp(formatTimeNow());
      pushEvent(
        'PERFORMANCE',
        `Performance Benchmark (${res.test_scenarios_count} held-out cases)`,
        `Robustness Score: ${res.robustness_score.toFixed(1)}/100`
      );
      showToast('info', 'Performance benchmark completed across held-out test scenarios.');
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusy('performance', false);
    }
  };

  const handleAnalyzeCriticalLoads = useCallback(
    async (params) => {
      setBusy('critical_loads', true);
      try {
        const res = await gridApi.analyzeCriticalLoads({
          network_id: selectedNetworkId,
          ...params,
        });
        setCriticalLoadsResult(res);
        setLastSimTimestamp(formatTimeNow());
        refreshHistory(selectedNetworkId);
        pushEvent(
          'CRITICAL_LOADS',
          `Critical Load Analysis (${res.faulted_branch_id || 'Nominal'})`,
          `Affected: ${res.summary.total_affected_loads} loads (${res.summary.total_affected_demand_kw.toFixed(1)} kW)`
        );
      } catch (err) {
        showToast('error', err.message);
      } finally {
        setBusy('critical_loads', false);
      }
    },
    [selectedNetworkId, pushEvent, showToast, refreshHistory]
  );

  const handleRunReconfigure = async (params) => {
    setBusy('recovery', true);
    try {
      const res = await gridApi.reconfigureNetwork({
        network_id: selectedNetworkId,
        faulted_branch_id: params.faulted_branch_id,
      });
      setRecoveryResult(res);
      setLastSimTimestamp(formatTimeNow());
      refreshHistory(selectedNetworkId);
      pushEvent(
        'RECOVERY',
        `Reconfiguration for Fault on ${params.faulted_branch_id}`,
        `Restored: ${res.restored_load_kw.toFixed(1)} kW · Unrestored: ${res.unrestored_load_kw.toFixed(1)} kW`
      );
      showToast(
        res.restoration_supported ? 'info' : 'warning',
        res.restoration_supported
          ? `Restored ${res.restored_load_kw.toFixed(1)} kW via tie switching.`
          : 'Network topology has no alternate restoration path for this section.'
      );
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusy('recovery', false);
    }
  };

  const handleCalculateResilience = useCallback(
    async ({ run_full_suite = false } = {}) => {
      setBusy('resilience', true);
      try {
        const res = await gridApi.calculateResilience({
          network_id: selectedNetworkId,
          sensor_buses: activeSensors,
          faulted_branch_id:
            faultResult?.fault_config?.branch_id ||
            criticalLoadsResult?.faulted_branch_id ||
            recoveryResult?.faulted_branch_id ||
            null,
          run_full_suite,
          localization_result: localizationResult,
          performance_result: performanceResult,
          sensor_result: sensorResult,
          critical_loads_result: criticalLoadsResult,
          recovery_result: recoveryResult,
          robustness_result: robustnessResult,
        });
        setResilienceResult(res);
        setLastSimTimestamp(formatTimeNow());
        refreshHistory(selectedNetworkId);
        pushEvent(
          'RESILIENCE',
          `Grid Resilience Score: ${res.overall_score !== null ? res.overall_score.toFixed(1) : 'N/A'}/100`,
          `${res.is_provisional ? 'Provisional' : 'Complete'} · Weakest: ${res.weakest_category}`
        );
        showToast(
          'info',
          `Resilience Score computed: ${res.overall_score !== null ? res.overall_score.toFixed(1) : 'N/A'}/100 (${res.is_provisional ? 'Provisional' : 'Complete'}).`
        );
      } catch (err) {
        showToast('error', err.message);
      } finally {
        setBusy('resilience', false);
      }
    },
    [
      selectedNetworkId,
      activeSensors,
      faultResult,
      criticalLoadsResult,
      recoveryResult,
      localizationResult,
      performanceResult,
      sensorResult,
      robustnessResult,
      pushEvent,
      showToast,
      refreshHistory,
    ]
  );

  const handleGenerateReport = async (params) => {
    setBusy('reports', true);
    try {
      const res = await gridApi.generateReport(params);
      setGeneratedReport(res);
      pushEvent('REPORT', 'Engineering PDF Generated', res.filename);
      showToast('info', `Generated PDF report: ${res.filename}`);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusy('reports', false);
    }
  };

  const canonicalTab = resolveRouteId(activeTab);

  const handleNavigate = useCallback((tab) => {
    setActiveTab(resolveRouteId(tab));
  }, []);

  // Compute dynamic network status directly from latest simulation results
  const networkStatus = useMemo(() => {
    if (localizationResult?.detection?.fault_detected) {
      return 'FAULT DETECTED';
    }
    if (loadFlowResult?.network_status) {
      return loadFlowResult.network_status;
    }
    return 'STANDBY';
  }, [localizationResult, loadFlowResult]);

  return (
    <ScadaLayout
      activeTab={canonicalTab}
      onTabChange={handleNavigate}
      networks={networks}
      selectedNetworkId={selectedNetworkId}
      onSelectNetwork={handleSelectNetwork}
      networkStatus={networkStatus}
      backendHealth={backendHealth}
      lastSimTimestamp={lastSimTimestamp}
      toast={toast}
      onDismissToast={() => setToast(null)}
    >
      <Suspense
        fallback={
          <div className="scada-panel p-8 text-center text-xs text-slate-400">
            Loading module...
          </div>
        }
      >
        {canonicalTab === 'guide' && <UserGuidePage onNavigate={handleNavigate} />}

        {canonicalTab === 'overview' && (
          <OverviewPage
            topology={currentTopology}
            loadFlowResult={loadFlowResult}
            faultResult={faultResult}
            localizationResult={localizationResult}
            sensorResult={sensorResult}
            activeSensors={activeSensors}
            networkStatus={networkStatus}
            recentEvents={recentEvents}
            simulationHistory={simulationHistory}
            loading={Boolean(loadingMap.loadflow)}
            onRunLoadFlow={() => handleRunLoadFlow(1.0)}
            onNavigate={handleNavigate}
          />
        )}

        {(canonicalTab === 'simulator' || canonicalTab === 'digital_twin') && (
          <div className="space-y-4">
            <SectionTabs
              tabs={SECTION_TABS.simulator}
              activeTab={canonicalTab}
              onChange={handleNavigate}
            />
            {canonicalTab === 'simulator' ? (
              <SimulatorPage
                topology={currentTopology}
                networks={networks}
                selectedNetworkId={selectedNetworkId}
                onSelectNetwork={handleSelectNetwork}
                loadFlowResult={loadFlowResult}
                activeSensors={activeSensors}
                loading={Boolean(loadingMap.loadflow)}
                onRunLoadFlow={handleRunLoadFlow}
              />
            ) : (
              <DigitalTwinPage
                topology={currentTopology}
                selectedNetworkId={selectedNetworkId}
                activeSensors={activeSensors}
                loadFlowResult={loadFlowResult}
                faultResult={faultResult}
                recoveryResult={recoveryResult}
                onStepLoadFlow={(mult) => handleRunLoadFlow(mult)}
              />
            )}
          </div>
        )}

        {(canonicalTab === 'fault_detection' ||
          canonicalTab === 'fault_localization' ||
          canonicalTab === 'fault_heatmap') && (
          <div className="space-y-4">
            <SectionTabs
              tabs={SECTION_TABS.fault_analysis}
              activeTab={canonicalTab}
              onChange={handleNavigate}
            />
            {canonicalTab === 'fault_heatmap' ? (
              <HeatmapPage
                topology={currentTopology}
                selectedNetworkId={selectedNetworkId}
                activeSensors={activeSensors}
                faultResult={faultResult}
                loadFlowResult={loadFlowResult}
                simulationHistory={simulationHistory}
                onNavigateFaults={() => handleNavigate('fault_localization')}
              />
            ) : (
              <FaultAnalysisPage
                topology={currentTopology}
                activeSensors={activeSensors}
                faultResult={faultResult}
                localizationResult={localizationResult}
                loading={Boolean(loadingMap.fault)}
                onRunFaultAndLocalize={handleRunFaultAndLocalize}
                viewMode={canonicalTab === 'fault_detection' ? 'detection' : 'localization'}
                voltageDropThresholdPu={settings.voltageDropThresholdPu}
                onNavigate={handleNavigate}
              />
            )}
          </div>
        )}

        {canonicalTab === 'sensors' && (
          <SensorOptimizationPage
            topology={currentTopology}
            loadFlowResult={loadFlowResult}
            sensorResult={sensorResult}
            activeSensors={activeSensors}
            loading={Boolean(loadingMap.sensors)}
            onOptimizeSensors={handleOptimizeSensors}
            onApplySensors={(buses) => {
              setActiveSensors(buses);
              showToast('info', `Applied ${buses.length} optimized sensor buses to active configuration.`);
            }}
          />
        )}

        {(canonicalTab === 'perf_evaluation' || canonicalTab === 'perf_robustness') && (
          <div className="space-y-4">
            <SectionTabs
              tabs={SECTION_TABS.performance_robustness}
              activeTab={canonicalTab}
              onChange={handleNavigate}
            />
            {canonicalTab === 'perf_evaluation' ? (
              <PerformancePage
                performanceResult={performanceResult}
                activeSensors={activeSensors}
                loading={Boolean(loadingMap.performance)}
                onRunPerformance={handleRunPerformance}
              />
            ) : (
              <RobustnessPage
                activeSensors={activeSensors}
                robustnessResult={robustnessResult}
                loading={Boolean(loadingMap.robustness)}
                onRunRobustness={handleRunRobustness}
              />
            )}
          </div>
        )}

        {(canonicalTab === 'recovery_critical' || canonicalTab === 'recovery_restoration') && (
          <div className="space-y-4">
            <SectionTabs
              tabs={SECTION_TABS.network_recovery}
              activeTab={canonicalTab}
              onChange={handleNavigate}
            />
            {canonicalTab === 'recovery_critical' ? (
              <CriticalLoadsPage
                topology={currentTopology}
                selectedNetworkId={selectedNetworkId}
                activeSensors={activeSensors}
                faultResult={faultResult}
                loadFlowResult={loadFlowResult}
                criticalLoadsResult={criticalLoadsResult}
                loading={Boolean(loadingMap.critical_loads)}
                onAnalyzeCriticalLoads={handleAnalyzeCriticalLoads}
              />
            ) : (
              <RecoveryPage
                topology={currentTopology}
                recoveryResult={recoveryResult}
                activeSensors={activeSensors}
                loading={Boolean(loadingMap.recovery)}
                onRunReconfigure={handleRunReconfigure}
              />
            )}
          </div>
        )}

        {canonicalTab === 'resilience' && (
          <ResiliencePage
            selectedNetworkId={selectedNetworkId}
            resilienceResult={resilienceResult}
            loading={Boolean(loadingMap.resilience)}
            onCalculateResilience={handleCalculateResilience}
          />
        )}

        {canonicalTab === 'reports' && (
          <ReportsPage
            selectedNetworkId={selectedNetworkId}
            loadFlowResult={loadFlowResult}
            faultResult={faultResult}
            localizationResult={localizationResult}
            sensorResult={sensorResult}
            robustnessResult={robustnessResult}
            performanceResult={performanceResult}
            recoveryResult={recoveryResult}
            criticalLoadsResult={criticalLoadsResult}
            resilienceResult={resilienceResult}
            loading={Boolean(loadingMap.reports)}
            onGenerateReport={handleGenerateReport}
            generatedReport={generatedReport}
          />
        )}

        {canonicalTab === 'settings' && (
          <SettingsPage
            activeSensors={activeSensors}
            topology={currentTopology}
            backendHealth={backendHealth}
            settings={settings}
            onUpdateSettings={setSettings}
          />
        )}
      </Suspense>
    </ScadaLayout>
  );
}

export default App;
