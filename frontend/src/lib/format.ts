export function formatINR(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  // Word joiner (\u2060) + NBSP (\u00A0) keeps minus, rupee sign, and digits on a single line
  return safe < 0 ? `-\u2060₹\u00A0${formatted}` : `₹\u00A0${formatted}`;
}

export function formatCompactINR(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_00_00_000) {
    return `${sign}₹${(abs / 1_00_00_000).toFixed(abs >= 10_00_00_000 ? 1 : 2)}Cr`;
  }
  if (abs >= 1_00_000) {
    return `${sign}₹${(abs / 1_00_000).toFixed(abs >= 10_00_000 ? 1 : 2)}L`;
  }
  if (abs >= 1_000) {
    return `${sign}₹${(abs / 1_000).toFixed(0)}k`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

export function formatKg(qty: number | string | null | undefined): string {
  const num = Number(qty ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)} KG`;
}

export function formatDate(date: string | Date | null | undefined): string {
  if (!date) return '—';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function toDateInputValue(date?: Date | string): string {
  const d = date ? new Date(date) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function convertToKg(unit: string, qty: number, bagWeightKg = 50): number {
  const n = Number(qty) || 0;
  const u = unit.toLowerCase();
  if (u === 'kg') return Math.round(n * 1000) / 1000;
  if (u === 'quintal') return Math.round(n * 100 * 1000) / 1000;
  if (u === 'gram') return Math.round((n / 1000) * 10000) / 10000;
  if (u === 'bag') return Math.round(n * bagWeightKg * 1000) / 1000;
  return n;
}

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function isWithin24Hours(createdAt?: string | Date | null): boolean {
  if (!createdAt) return false;
  const ts = new Date(createdAt).getTime();
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= 24 * 60 * 60 * 1000;
}
