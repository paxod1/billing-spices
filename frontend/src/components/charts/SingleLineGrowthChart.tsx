'use client';

import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { formatCompactINR, formatINR } from '@/lib/format';
import type { DashboardChartPoint } from './DashboardChart';

interface TooltipPayloadItem {
  payload?: DashboardChartPoint & { fullLabel?: string };
}

function CustomGrowthTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const pt = payload[0].payload;
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-lg px-3.5 py-2.5 text-xs space-y-1 min-w-[190px]">
      <div className="font-bold text-slate-900 pb-0.5 border-b border-slate-100">
        {pt.fullLabel || pt.label}
      </div>
      <div className="flex items-center justify-between gap-4 text-[#43682F] font-semibold">
        <span>Sales</span>
        <span className="tabular-nums">{formatINR(pt.sales)}</span>
      </div>
      <div
        className={`flex items-center justify-between gap-4 font-semibold ${
          pt.profit >= 0 ? 'text-slate-800' : 'text-rose-600'
        }`}
      >
        <span>Profit</span>
        <span className="tabular-nums">{formatINR(pt.profit)}</span>
      </div>
      {pt.expenses > 0 && (
        <div className="flex items-center justify-between gap-4 text-amber-700 font-medium">
          <span>Expenses</span>
          <span className="tabular-nums">{formatINR(pt.expenses)}</span>
        </div>
      )}
    </div>
  );
}

export default function SingleLineGrowthChart({
  data,
}: {
  data: Array<DashboardChartPoint & { fullLabel?: string }>;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="growthSalesFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#689D4B" stopOpacity={0.28} />
            <stop offset="95%" stopColor="#689D4B" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
        <XAxis
          dataKey="fullLabel"
          tick={{ fontSize: 11, fill: '#64748B' }}
          axisLine={{ stroke: '#CBD5E1' }}
          tickLine={false}
        />
        <YAxis
          width={68}
          tick={{ fontSize: 11, fill: '#64748B' }}
          tickFormatter={formatCompactINR}
          axisLine={{ stroke: '#CBD5E1' }}
          tickLine={false}
        />
        <ReferenceLine y={0} stroke="#CBD5E1" strokeWidth={1.5} />
        <Tooltip content={<CustomGrowthTooltip />} />
        <Area
          type="monotone"
          dataKey="sales"
          name="Sales Revenue"
          stroke="#4F8137"
          strokeWidth={2.5}
          fill="url(#growthSalesFill)"
          dot={{ r: 3.5, strokeWidth: 2, fill: '#4F8137', stroke: '#FFFFFF' }}
          activeDot={{ r: 6, fill: '#4F8137', stroke: '#FFFFFF', strokeWidth: 2 }}
        />
        <Line
          type="monotone"
          dataKey="profit"
          name="Net Profit"
          stroke="#CBD5E1"
          strokeWidth={1.5}
          strokeDasharray="4 4"
          dot={{ r: 3, fill: '#CBD5E1', stroke: '#FFFFFF', strokeWidth: 1.5 }}
          activeDot={{ r: 5, fill: '#0F172A', stroke: '#FFFFFF', strokeWidth: 1.5 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
