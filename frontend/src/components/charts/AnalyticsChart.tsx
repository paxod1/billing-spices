'use client';

import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { formatCompactINR, formatINR } from '@/lib/format';

export interface AnalyticsChartPoint {
  monthKey: string;
  monthLabel: string;
  totalSales: number;
  cogs: number;
  operatingExpenses: number;
  netProfit: number;
  ownerWithdrawals: number;
  retainedSurplus: number;
}

export default function AnalyticsChart({ data }: { data: AnalyticsChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
        <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
        <YAxis
          width={64}
          tick={{ fontSize: 11, fill: '#64748B' }}
          tickFormatter={formatCompactINR}
        />
        <Tooltip
          formatter={(v: number) => formatINR(v)}
          contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#E2E8F0' }}
        />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="netProfit" name="Net Monthly Profit" fill="#689D4B" radius={[4, 4, 0, 0]} />
        <Bar dataKey="ownerWithdrawals" name="Owner Withdrawals" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
        <Line
          type="monotone"
          dataKey="retainedSurplus"
          name="Retained Surplus"
          stroke="#0F172A"
          strokeWidth={2}
          dot={{ r: 4 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
