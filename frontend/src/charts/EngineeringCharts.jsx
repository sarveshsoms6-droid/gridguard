import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '../context/themeContext';

function useChartPalette() {
  const { isDark } = useTheme();
  return {
    isDark,
    tooltipStyle: isDark
      ? {
          backgroundColor: '#0a1424',
          border: '1px solid #1e3556',
          borderRadius: '8px',
          fontSize: '12px',
          color: '#e2e8f0',
        }
      : {
          backgroundColor: '#ffffff',
          border: '1px solid #cbd5e1',
          borderRadius: '8px',
          fontSize: '12px',
          color: '#0f172a',
          boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
        },
    gridStroke: isDark ? '#162742' : '#e2e8f0',
    axisStroke: isDark ? '#1e314f' : '#cbd5e1',
    tickFill: isDark ? '#94a3b8' : '#475569',
    labelFill: isDark ? '#64748b' : '#475569',
    legendStyle: { fontSize: '11px', color: isDark ? '#cbd5e1' : '#334155' },
    cyanLine: isDark ? '#22d3ee' : '#0891b2',
    blueSeries: isDark ? '#3b82f6' : '#2563eb',
    warnLine: isDark ? '#f59e0b' : '#d97706',
    adaptColor: (color) => (!isDark && color === '#22d3ee' ? '#0891b2' : color),
  };
}

export function VoltageProfileChart({ buses = [], comparisonBuses = null, height = 260 }) {
  const palette = useChartPalette();
  const data = buses.map((b) => {
    const cmp = comparisonBuses
      ? comparisonBuses.find((x) => x.bus_id === b.bus_id)
      : null;
    return {
      bus: b.bus_id,
      v_min: b.v_min_pu !== null ? Number(b.v_min_pu.toFixed(4)) : null,
      v_avg: b.v_avg_pu !== null ? Number(b.v_avg_pu.toFixed(4)) : null,
      v_cmp: cmp && cmp.v_min_pu !== null ? Number(cmp.v_min_pu.toFixed(4)) : undefined,
    };
  });

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 10, right: 16, left: -10, bottom: 4 }}>
        <CartesianGrid stroke={palette.gridStroke} strokeDasharray="3 3" />
        <XAxis
          dataKey="bus"
          tick={{ fill: palette.tickFill, fontSize: 10 }}
          stroke={palette.axisStroke}
        />
        <YAxis
          domain={[0.75, 1.08]}
          tick={{ fill: palette.tickFill, fontSize: 10 }}
          stroke={palette.axisStroke}
          unit=" pu"
        />
        <Tooltip contentStyle={palette.tooltipStyle} />
        <Legend wrapperStyle={palette.legendStyle} />
        <ReferenceLine y={1.05} stroke={palette.warnLine} strokeDasharray="4 4" label={{ value: '1.05', fill: palette.warnLine, fontSize: 10 }} />
        <ReferenceLine y={0.95} stroke={palette.warnLine} strokeDasharray="4 4" label={{ value: '0.95', fill: palette.warnLine, fontSize: 10 }} />
        <ReferenceLine y={0.9} stroke="#ef4444" strokeDasharray="3 3" />
        <Line
          type="monotone"
          dataKey="v_min"
          name="Min Phase V (pu)"
          stroke={palette.cyanLine}
          strokeWidth={2}
          dot={{ r: 2.5, fill: palette.cyanLine }}
        />
        <Line
          type="monotone"
          dataKey="v_avg"
          name="Avg Phase V (pu)"
          stroke={palette.blueSeries}
          strokeWidth={1.6}
          dot={false}
        />
        {comparisonBuses && (
          <Line
            type="monotone"
            dataKey="v_cmp"
            name="Post-Event V (pu)"
            stroke="#ef4444"
            strokeWidth={2}
            dot={{ r: 2.5, fill: '#ef4444' }}
          />
        )}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function CurrentProfileChart({ branches = [], height = 260 }) {
  const palette = useChartPalette();
  const data = branches.slice(0, 35).map((br) => ({
    branch: br.branch_id,
    i_max: Number((br.i_max_amps || 0).toFixed(2)),
    norm_amps: Number((br.norm_amps || 0).toFixed(0)),
    loading_pct: Number((br.loading_pct || 0).toFixed(1)),
  }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 10, right: 16, left: -10, bottom: 4 }}>
        <CartesianGrid stroke={palette.gridStroke} strokeDasharray="3 3" />
        <XAxis
          dataKey="branch"
          tick={{ fill: palette.tickFill, fontSize: 9 }}
          stroke={palette.axisStroke}
        />
        <YAxis tick={{ fill: palette.tickFill, fontSize: 10 }} stroke={palette.axisStroke} unit=" A" />
        <Tooltip contentStyle={palette.tooltipStyle} />
        <Legend wrapperStyle={palette.legendStyle} />
        <Bar dataKey="i_max" name="Max Phase Current (A)" fill={palette.blueSeries} radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function GenericMetricLineChart({
  data,
  xKey,
  xLabel,
  series,
  yUnit = '',
  height = 240,
}) {
  const palette = useChartPalette();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 10, right: 16, left: -8, bottom: 10 }}>
        <CartesianGrid stroke={palette.gridStroke} strokeDasharray="3 3" />
        <XAxis
          dataKey={xKey}
          tick={{ fill: palette.tickFill, fontSize: 10 }}
          stroke={palette.axisStroke}
          label={{ value: xLabel, position: 'insideBottom', offset: -6, fill: palette.labelFill, fontSize: 10 }}
        />
        <YAxis tick={{ fill: palette.tickFill, fontSize: 10 }} stroke={palette.axisStroke} unit={yUnit} />
        <Tooltip contentStyle={palette.tooltipStyle} />
        <Legend wrapperStyle={palette.legendStyle} />
        {series.map((s) => {
          const stroke = palette.adaptColor(s.color);
          return (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.name}
              stroke={stroke}
              strokeWidth={2}
              dot={{ r: 3, fill: stroke }}
            />
          );
        })}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function GenericComparisonBarChart({
  data,
  xKey,
  bars,
  yUnit = '',
  height = 260,
}) {
  const palette = useChartPalette();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 10, right: 16, left: -8, bottom: 6 }}>
        <CartesianGrid stroke={palette.gridStroke} strokeDasharray="3 3" />
        <XAxis dataKey={xKey} tick={{ fill: palette.tickFill, fontSize: 10 }} stroke={palette.axisStroke} />
        <YAxis tick={{ fill: palette.tickFill, fontSize: 10 }} stroke={palette.axisStroke} unit={yUnit} />
        <Tooltip contentStyle={palette.tooltipStyle} />
        <Legend wrapperStyle={palette.legendStyle} />
        {bars.map((b) => (
          <Bar
            key={b.key}
            dataKey={b.key}
            name={b.name}
            fill={palette.adaptColor(b.color)}
            radius={[4, 4, 0, 0]}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
