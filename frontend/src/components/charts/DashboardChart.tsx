'use client';

import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { formatCompactINR, formatINR } from '@/lib/format';

export interface DashboardChartPoint {
  monthKey: string;
  label: string;
  sales: number;
  expenses: number;
  profit: number;
  drawings: number;
}

export default function DashboardChart({ data }: { data: DashboardChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
        <YAxis
          width={64}
          tick={{ fontSize: 11, fill: '#64748B' }}
          tickFormatter={formatCompactINR}
        />
        <Tooltip
          formatter={(val: number) => formatINR(val)}
          contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#E2E8F0' }}
        />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="sales" name="Sales Revenue" fill="#689D4B" radius={[4, 4, 0, 0]} maxBarSize={56} />
        <Bar dataKey="profit" name="Net Profit" fill="#0F172A" radius={[4, 4, 0, 0]} maxBarSize={56} />
        <Bar dataKey="expenses" name="Operating Exp." fill="#F59E0B" radius={[4, 4, 0, 0]} maxBarSize={56} />
      </BarChart>
    </ResponsiveContainer>
  );
}
