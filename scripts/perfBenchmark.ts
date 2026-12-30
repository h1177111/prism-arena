import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import zlib from 'node:zlib';
import { MAP_LIST } from '../src/shared/maps.ts';
import { ArenaSimulation } from '../src/shared/matchSimulation.ts';
import type { GameMode, MapId } from '../src/shared/types.ts';

interface SimBenchRow {
  label: string;
  ticks: number;
  stepAvgMs: number;
  stepP95Ms: number;
  stepP99Ms: number;
  snapAvgMs: number;
  snapAvgKb: number;
  heapDeltaMb: number;
}

interface AssetChunkStat {
  file: string;
  ext: '.js' | '.css';
  isMainEntry: boolean;
  rawKb: number;
  gzipKb: number;
}

const DT_MS = 50; // 20 Hz simulation tick
const WARMUP_TICKS = 20;
const STANDARD_TICKS = 200;
const TEN_HUMAN_TICKS = 100;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

function padRight(text: string, width: number): string {
  return text.length >= width ? text : text + ' '.repeat(width - text.length);
}

function padLeft(text: string, width: number): string {
  return text.length >= width ? text : ' '.repeat(width - text.length) + text;
}

function fmt(n: number, digits = 2): string {
  return n.toFixed(digits);
}

function fmtSigned(n: number, digits = 2): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}`;
}

function benchmarkStandardMatch(
  label: string,
  mode: GameMode,
  mapId: MapId,
  measuredTicks = STANDARD_TICKS
): SimBenchRow {
  let now = Date.now();
  const sim = new ArenaSimulation(
    { broadcast: () => {}, sendToPlayer: () => {} },
    mode,
    mapId
  );

  for (let i = 0; i < WARMUP_TICKS; i++) {
    now += DT_MS;
    sim.step(now);
  }

  const stepTimes: number[] = new Array(measuredTicks);
  const snapTimes: number[] = new Array(measuredTicks);
  let totalSnapBytes = 0;

  const heapBefore = process.memoryUsage().heapUsed;

  for (let i = 0; i < measuredTicks; i++) {
    now += DT_MS;

    const t0 = performance.now();
    sim.step(now);
    const t1 = performance.now();
    stepTimes[i] = t1 - t0;

    const s0 = performance.now();
    const snap = sim.buildSnapshot(now);
    const json = JSON.stringify(snap);
    const s1 = performance.now();
    snapTimes[i] = s1 - s0;
    totalSnapBytes += Buffer.byteLength(json, 'utf8');
  }

  const heapAfter = process.memoryUsage().heapUsed;
  const sortedSteps = [...stepTimes].sort((a, b) => a - b);

  return {
    label,
    ticks: measuredTicks,
    stepAvgMs: mean(stepTimes),
    stepP95Ms: percentile(sortedSteps, 95),
    stepP99Ms: percentile(sortedSteps, 99),
    snapAvgMs: mean(snapTimes),
    snapAvgKb: totalSnapBytes / measuredTicks / 1024,
    heapDeltaMb: (heapAfter - heapBefore) / (1024 * 1024),
  };
}

function benchmarkTenHumanTactical(): SimBenchRow {
  let now = Date.now();
  const sim = new ArenaSimulation(
    { broadcast: () => {}, sendToPlayer: () => {} },
    'tactical',
    'annex'
  );

  const humanIds: string[] = [];
  for (let i = 0; i < 10; i++) {
    const id = sim.joinPlayer(
      null,
      `Player ${i + 1}`,
      'auto',
      'tactical',
      undefined,
      { mapId: 'annex', useSiegeLobby: false }
    );
    humanIds.push(id);
  }

  for (let i = 0; i < WARMUP_TICKS; i++) {
    now += DT_MS;
    sim.step(now);
  }

  const stepTimes: number[] = new Array(TEN_HUMAN_TICKS);
  const snapTimes: number[] = new Array(TEN_HUMAN_TICKS);
  let totalSnapBytes = 0;

  const heapBefore = process.memoryUsage().heapUsed;

  for (let i = 0; i < TEN_HUMAN_TICKS; i++) {
    now += DT_MS;

    const t0 = performance.now();
    sim.step(now);
    const t1 = performance.now();
    stepTimes[i] = t1 - t0;

    const s0 = performance.now();
    for (let h = 0; h < humanIds.length; h++) {
      const snap = sim.buildSnapshotForPlayer(humanIds[h], now);
      const json = JSON.stringify(snap);
      totalSnapBytes += Buffer.byteLength(json, 'utf8');
    }
    const s1 = performance.now();
    snapTimes[i] = s1 - s0;
  }

  const heapAfter = process.memoryUsage().heapUsed;
  const sortedSteps = [...stepTimes].sort((a, b) => a - b);

  return {
    label: 'tactical:annex (10-human)',
    ticks: TEN_HUMAN_TICKS,
    stepAvgMs: mean(stepTimes),
    stepP95Ms: percentile(sortedSteps, 95),
    stepP99Ms: percentile(sortedSteps, 99),
    snapAvgMs: mean(snapTimes),
    snapAvgKb: totalSnapBytes / (TEN_HUMAN_TICKS * humanIds.length) / 1024,
    heapDeltaMb: (heapAfter - heapBefore) / (1024 * 1024),
  };
}

function runSimulationBenchmarks(): void {
  const tacticalRows: SimBenchRow[] = MAP_LIST.map((map) =>
    benchmarkStandardMatch(`tactical:${map.id}`, 'tactical', map.id, STANDARD_TICKS)
  );
  const classicRow = benchmarkStandardMatch('classic:labyrinth (8v8)', 'classic', 'labyrinth', STANDARD_TICKS);
  const tenHumanRow = benchmarkTenHumanTactical();

  const allRows: SimBenchRow[] = [...tacticalRows, classicRow, tenHumanRow];

  console.log('\n=== 1. Simulation CPU & Snapshot Benchmark (20 Hz, dt = 50ms) ===\n');

  const headers = [
    padRight('Scenario', 27),
    padLeft('Ticks', 6),
    padLeft('step avg', 10),
    padLeft('step p95', 10),
    padLeft('step p99', 10),
    padLeft('snap+JSON', 11),
    padLeft('JSON KB', 10),
    padLeft('Heap Δ MB', 11),
  ].join(' | ');

  const sep = '-'.repeat(headers.length);
  console.log(headers);
  console.log(sep);

  for (const row of allRows) {
    const line = [
      padRight(row.label, 27),
      padLeft(String(row.ticks), 6),
      padLeft(`${fmt(row.stepAvgMs, 3)} ms`, 10),
      padLeft(`${fmt(row.stepP95Ms, 3)} ms`, 10),
      padLeft(`${fmt(row.stepP99Ms, 3)} ms`, 10),
      padLeft(`${fmt(row.snapAvgMs, 3)} ms`, 11),
      padLeft(`${fmt(row.snapAvgKb, 2)} KB`, 10),
      padLeft(`${fmtSigned(row.heapDeltaMb, 2)} MB`, 11),
    ].join(' | ');
    console.log(line);
  }
  console.log(sep);
  console.log(
    'Note: For 10-human row, snap+JSON is total per tick for all 10 players; JSON KB is per-player avg.\n'
  );

  const tacAvgP95 = mean(tacticalRows.map((r) => r.stepP95Ms));
  const tacAvgSnapMs = mean(tacticalRows.map((r) => r.snapAvgMs));
  const tacAvgSnapKb = mean(tacticalRows.map((r) => r.snapAvgKb));

  console.log('Summary:');
  console.log(`  - Tactical 6-map avg step() p95      : ${fmt(tacAvgP95, 3)} ms`);
  console.log(`  - Classic 8v8 step() p95             : ${fmt(classicRow.stepP95Ms, 3)} ms`);
  console.log(
    `  - Tactical 6-map avg snap+JSON       : ${fmt(tacAvgSnapMs, 3)} ms  (${fmt(tacAvgSnapKb, 2)} KB)`
  );
  console.log(
    `  - 10-Human Tactical step() p95       : ${fmt(tenHumanRow.stepP95Ms, 3)} ms  (per-player avg ${fmt(tenHumanRow.snapAvgKb, 2)} KB)`
  );
}

function walkDirectoryStats(dirPath: string): { fileCount: number; totalBytes: number } {
  if (!fs.existsSync(dirPath)) {
    return { fileCount: 0, totalBytes: 0 };
  }
  let fileCount = 0;
  let totalBytes = 0;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const sub = walkDirectoryStats(full);
      fileCount += sub.fileCount;
      totalBytes += sub.totalBytes;
    } else if (entry.isFile()) {
      fileCount += 1;
      totalBytes += fs.statSync(full).size;
    }
  }
  return { fileCount, totalBytes };
}

function parseMainEntryScript(indexHtml: string): string | null {
  const scriptRegex = /<script\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(indexHtml)) !== null) {
    const tag = match[0];
    if (!/\btype\s*=\s*["']module["']/i.test(tag)) continue;
    const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (srcMatch?.[1]) {
      const cleaned = srcMatch[1].split(/[?#]/)[0];
      return path.basename(cleaned);
    }
  }
  return null;
}

function runBundleAndAssetAudit(): void {
  console.log('\n=== 2. Bundle & Asset Audit ===\n');

  const rootDir = process.cwd();
  const distIndexPath = path.join(rootDir, 'dist', 'index.html');
  const distAssetsDir = path.join(rootDir, 'dist', 'assets');

  if (!fs.existsSync(distIndexPath) || !fs.existsSync(distAssetsDir)) {
    console.log('dist/index.html or dist/assets/ not found. Run `npm run build` first to audit bundle sizes.');
  } else {
    const indexHtml = fs.readFileSync(distIndexPath, 'utf8');
    const mainEntryFile = parseMainEntryScript(indexHtml);

    const files = fs
      .readdirSync(distAssetsDir, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .filter((name) => name.endsWith('.js') || name.endsWith('.css'))
      .sort();

    const chunks: AssetChunkStat[] = files.map((file) => {
      const buf = fs.readFileSync(path.join(distAssetsDir, file));
      const gzipBuf = zlib.gzipSync(buf, { level: 9 });
      return {
        file,
        ext: file.endsWith('.css') ? '.css' : '.js',
        isMainEntry: mainEntryFile !== null && file === mainEntryFile,
        rawKb: buf.length / 1024,
        gzipKb: gzipBuf.length / 1024,
      };
    });

    const jsChunks = chunks.filter((c) => c.ext === '.js');
    const cssChunks = chunks.filter((c) => c.ext === '.css');
    const mainEntry = jsChunks.find((c) => c.isMainEntry) ?? null;

    const totalJsRawKb = jsChunks.reduce((acc, c) => acc + c.rawKb, 0);
    const totalJsGzipKb = jsChunks.reduce((acc, c) => acc + c.gzipKb, 0);
    const totalCssRawKb = cssChunks.reduce((acc, c) => acc + c.rawKb, 0);
    const totalCssGzipKb = cssChunks.reduce((acc, c) => acc + c.gzipKb, 0);

    console.log('Bundle Totals:');
    if (mainEntry) {
      console.log(
        `  - Main Entry JS (${mainEntry.file}) : ${fmt(mainEntry.rawKb, 2)} KB raw  |  ${fmt(mainEntry.gzipKb, 2)} KB gzip`
      );
    } else {
      console.log(
        `  - Main Entry JS (${mainEntryFile ?? 'not detected'}) : not found in dist/assets/`
      );
    }
    console.log(
      `  - Total JS (${jsChunks.length} chunk${jsChunks.length === 1 ? '' : 's'}) : ${fmt(totalJsRawKb, 2)} KB raw  |  ${fmt(totalJsGzipKb, 2)} KB gzip`
    );
    console.log(
      `  - Total CSS (${cssChunks.length} file${cssChunks.length === 1 ? '' : 's'}) : ${fmt(totalCssRawKb, 2)} KB raw  |  ${fmt(totalCssGzipKb, 2)} KB gzip`
    );

    console.log('\nPer-Chunk Breakdown (sorted by raw KB desc):');
    const sortedChunks = [...chunks].sort((a, b) => b.rawKb - a.rawKb);
    const fileColWidth = Math.max(24, ...sortedChunks.map((c) => c.file.length + (c.isMainEntry ? 8 : 0)));
    const header = [
      padRight('Chunk', fileColWidth),
      padLeft('Type', 5),
      padLeft('Raw KB', 11),
      padLeft('Gzip KB', 11),
    ].join(' | ');
    const sep = '-'.repeat(header.length);
    console.log(header);
    console.log(sep);
    for (const c of sortedChunks) {
      const name = c.isMainEntry ? `${c.file} [entry]` : c.file;
      console.log(
        [
          padRight(name, fileColWidth),
          padLeft(c.ext.slice(1).toUpperCase(), 5),
          padLeft(`${fmt(c.rawKb, 2)} KB`, 11),
          padLeft(`${fmt(c.gzipKb, 2)} KB`, 11),
        ].join(' | ')
      );
    }
    console.log(sep);
  }

  const modelsDir = path.join(rootDir, 'public', 'models');
  const modelsStats = walkDirectoryStats(modelsDir);
  console.log(
    `\nPublic 3D Models (public/models/): ${modelsStats.fileCount} files, ${fmt(modelsStats.totalBytes / 1024, 2)} KB (${fmt(modelsStats.totalBytes / (1024 * 1024), 2)} MB)\n`
  );
}

runSimulationBenchmarks();
runBundleAndAssetAudit();
