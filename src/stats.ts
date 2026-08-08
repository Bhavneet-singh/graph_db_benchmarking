export interface Stats {
  count: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  stdDev: number;
  p50: number;
  p95: number;
  p99: number;
  throughput: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0];
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const frac = index - lower;
  return sorted[lower] + frac * (sorted[lower + 1] - sorted[lower]);
}

export function calculateStats(latencies: number[], elapsedSec?: number): Stats {
  const count = latencies.length;
  if (count === 0) {
    return {
      count: 0,
      mean: 0,
      median: 0,
      min: 0,
      max: 0,
      stdDev: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      throughput: 0,
    };
  }

  let sum = 0;
  let sumSq = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of latencies) {
    sum += v;
    sumSq += v * v;
    if (v < min) min = v;
    if (v > max) max = v;
  }

  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  const sorted = [...latencies].sort((a, b) => a - b);

  return {
    count,
    mean,
    median: percentile(sorted, 50),
    min,
    max,
    stdDev: Math.sqrt(variance),
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    throughput: elapsedSec !== undefined && elapsedSec > 0 ? count / elapsedSec : 0,
  };
}
