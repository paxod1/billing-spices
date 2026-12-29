'use client';

import React from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import { formatCompactINR, formatINR } from '@/lib/format';
import type { DashboardChartPoint } from './DashboardChart';

export default function CompanyTrendLineChart({ data }: { data: DashboardChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
        <YAxis
          width={68}
          tick={{ fontSize: 11, fill: '#64748B' }}
          tickFormatter={formatCompactINR}
        />
        <ReferenceLine y={0} stroke="#94A3B8" strokeDasharray="3 3" />
        <Tooltip
          formatter={(val: number) => formatINR(val)}
          contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#E2E8F0' }}
        />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Line
          type="monotone"
          dataKey="sales"
          name="Sales Revenue"
          stroke="#689D4B"
          strokeWidth={2.5}
          dot={{ r: 4, strokeWidth: 2, fill: '#FFFFFF' }}
          activeDot={{ r: 6 }}
        />
        <Line
          type="monotone"
          dataKey="profit"
          name="Net Profit"
          stroke="#0F172A"
          strokeWidth={2.5}
          dot={{ r: 4, strokeWidth: 2, fill: '#FFFFFF' }}
          activeDot={{ r: 6 }}
        />
        <Line
          type="monotone"
          dataKey="expenses"
          name="Operating Exp."
          stroke="#F59E0B"
          strokeWidth={2}
          dot={{ r: 3.5, strokeWidth: 2, fill: '#FFFFFF' }}
          activeDot={{ r: 5 }}
        />
        <Line
          type="monotone"
          dataKey="drawings"
          name="Owner Drawings"
          stroke="#2563EB"
          strokeWidth={2}
          strokeDasharray="5 3"
          dot={{ r: 3.5, strokeWidth: 2, fill: '#FFFFFF' }}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
