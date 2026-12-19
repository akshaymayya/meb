"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { Badge } from "@/components/ui/badge";

interface DataPoint {
  label: string;
  current: number;
  prior: number;
}

interface CorridorRevenueChartProps {
  demoBookingTotal: number;
}

const BASE_SERIES: DataPoint[] = [
  { label: "Dec 05", current: 14200, prior: 11800 },
  { label: "Dec 06", current: 15800, prior: 12900 },
  { label: "Dec 07", current: 16400, prior: 13500 },
  { label: "Dec 08", current: 15900, prior: 13100 },
  { label: "Dec 09", current: 18600, prior: 14400 },
  { label: "Dec 10", current: 24500, prior: 17200 },
  { label: "Dec 11", current: 31800, prior: 20600 },
  { label: "Dec 12", current: 36200, prior: 23400 },
  { label: "Dec 13", current: 33900, prior: 24100 },
  { label: "Dec 14", current: 26800, prior: 21500 },
  { label: "Dec 15", current: 19400, prior: 17800 },
  { label: "Dec 16", current: 27900, prior: 18200 },
  { label: "Dec 17", current: 29600, prior: 19900 },
  { label: "Dec 18", current: 27100, prior: 22800 },
  { label: "Dec 19", current: 25400, prior: 24900 },
];

function buildSmoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export default function CorridorRevenueChart({ demoBookingTotal }: CorridorRevenueChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lineRef = useRef<SVGPathElement | null>(null);
  const areaRef = useRef<SVGPathElement | null>(null);
  const crosshairRef = useRef<SVGGElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  const width = 920;
  const height = 220;
  const padLeft = 46;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const maxVal = 40000;

  const series = useMemo(() => {
    const baseSum = BASE_SERIES.reduce((acc, d) => acc + d.current, 0);
    const scale = demoBookingTotal > 0 ? Math.max(0.45, Math.min(1.4, demoBookingTotal / 125200)) : 1;
    return BASE_SERIES.map((d) => ({
      ...d,
      current: Math.round(d.current * scale),
      prior: Math.round(d.prior * scale),
    }));
  }, [demoBookingTotal]);

  const coords = useMemo(() => {
    return series.map((d, i) => {
      const x = padLeft + (i / (series.length - 1)) * plotW;
      const yCurr = padTop + plotH - (Math.min(maxVal, d.current) / maxVal) * plotH;
      const yPrior = padTop + plotH - (Math.min(maxVal, d.prior) / maxVal) * plotH;
      return { x, yCurr, yPrior, ...d };
    });
  }, [series, plotW, plotH]);

  const currentLinePath = useMemo(
    () => buildSmoothPath(coords.map((c) => ({ x: c.x, y: c.yCurr }))),
    [coords]
  );

  const priorLinePath = useMemo(
    () => buildSmoothPath(coords.map((c) => ({ x: c.x, y: c.yPrior }))),
    [coords]
  );

  const currentAreaPath = useMemo(() => {
    if (coords.length === 0) return "";
    const baseline = padTop + plotH;
    return `${currentLinePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baseline} L ${coords[0].x.toFixed(2)} ${baseline} Z`;
  }, [currentLinePath, coords, plotH]);

  // Subtle GSAP draw-in on mount
  useEffect(() => {
    const line = lineRef.current;
    const area = areaRef.current;
    if (!line || !area) return;
    const len = line.getTotalLength();
    gsap.fromTo(
      line,
      { strokeDasharray: len, strokeDashoffset: len },
      { strokeDashoffset: 0, duration: 0.9, ease: "power2.out" }
    );
    gsap.fromTo(
      area,
      { opacity: 0 },
      { opacity: 1, duration: 0.75, delay: 0.15, ease: "power1.out" }
    );
  }, [currentLinePath]);

  // Smooth GSAP crosshair & tooltip transition on hover
  useEffect(() => {
    if (hoverIdx === null || !crosshairRef.current) return;
    const pt = coords[hoverIdx];
    if (!pt) return;
    gsap.to(crosshairRef.current, {
      opacity: 1,
      duration: 0.15,
      ease: "power2.out",
    });
    if (tooltipRef.current) {
      gsap.to(tooltipRef.current, {
        opacity: 1,
        y: 0,
        duration: 0.16,
        ease: "power2.out",
      });
    }
  }, [hoverIdx, coords]);

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    let closest = 0;
    let minDist = Infinity;
    coords.forEach((c, idx) => {
      const dist = Math.abs(c.x - relX);
      if (dist < minDist) {
        minDist = dist;
        closest = idx;
      }
    });
    setHoverIdx(closest);
  };

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : null;
  const totalCurrent = series.reduce((a, b) => a + b.current, 0);
  const totalPrior = series.reduce((a, b) => a + b.prior, 0);

  return (
    <div className="rounded-[24px] bg-[#fefefe] shadow-[inset_0_0_0_1.1px_#eaeaea] p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[17px] font-medium text-[#141417]">Corridor Revenue Trend</h2>
            <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200">
              DEMO DATA
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[12.5px] text-[#6b6b70] mt-1">
            <span>Daily · Dec 05 – Dec 19</span>
            <span className="inline-flex items-center gap-1.5 text-[#52525b]">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-gradient-to-b from-[#fd6240] to-[#fd4b23] inline-block" />
              This period · ₹{totalCurrent.toLocaleString("en-IN")}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#52525b]">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-gradient-to-b from-[#fed0c6] to-[#fec2b4] inline-block" />
              Prior baseline · ₹{totalPrior.toLocaleString("en-IN")}
            </span>
          </div>
        </div>

        {activePoint && (
          <div className="text-[12px] font-mono text-[#6b6b70] bg-[#f4f4f5] px-2.5 py-1 rounded-md self-start sm:self-auto">
            {activePoint.label}: <span className="font-semibold text-[#202020]">₹{activePoint.current.toLocaleString("en-IN")}</span>
          </div>
        )}
      </div>

      {/* Interactive SVG Area Chart */}
      <div className="w-full h-[230px] relative select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-full overflow-visible cursor-crosshair"
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="mebusAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fd4b23" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#fd4b23" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="mebusHoverBand" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fd4b23" stopOpacity="0" />
              <stop offset="100%" stopColor="#fd4b23" stopOpacity="0.09" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines & Y-Axis Labels */}
          {[0, 10000, 20000, 30000, 40000].map((val) => {
            const y = padTop + plotH - (val / maxVal) * plotH;
            return (
              <g key={val}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke={val === 0 ? "#e2e2e5" : "#ececee"}
                  strokeDasharray={val === 0 ? undefined : "3 3"}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#8b8b91"
                  className="font-mono"
                >
                  {val === 0 ? "₹0" : `₹${val / 1000}K`}
                </text>
              </g>
            );
          })}

          {/* X-Axis Labels */}
          {coords.map((c, idx) =>
            idx % 2 === 0 ? (
              <text
                key={c.label}
                x={c.x}
                y={height - 6}
                textAnchor="middle"
                fontSize="11"
                fill={hoverIdx === idx ? "#202020" : "#8b8b91"}
                fontWeight={hoverIdx === idx ? 600 : 400}
              >
                {c.label}
              </text>
            ) : null
          )}

          {/* Prior baseline curve */}
          <path
            d={priorLinePath}
            fill="none"
            stroke="#fea591"
            strokeWidth="1.8"
          />

          {/* Area fill */}
          <path ref={areaRef} d={currentAreaPath} fill="url(#mebusAreaGrad)" />

          {/* Current period primary curve */}
          <path
            ref={lineRef}
            d={currentLinePath}
            fill="none"
            stroke="#fd4b23"
            strokeWidth="2.3"
            strokeLinecap="round"
          />

          {/* Hover Crosshair, Band & Active Dots */}
          {activePoint && (
            <g ref={crosshairRef}>
              <rect
                x={activePoint.x - 12}
                y={activePoint.yCurr}
                width={24}
                height={padTop + plotH - activePoint.yCurr}
                fill="url(#mebusHoverBand)"
              />
              <line
                x1={activePoint.x}
                y1={padTop}
                x2={activePoint.x}
                y2={padTop + plotH}
                stroke="#fd4b23"
                strokeOpacity="0.45"
                strokeDasharray="3 3"
              />
              <rect
                x={activePoint.x - 12}
                y={padTop + plotH - 1.5}
                width={24}
                height={2.5}
                rx={1}
                fill="#fd4b23"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.yPrior}
                r="4"
                fill="#fea591"
                stroke="#ffffff"
                strokeWidth="1.8"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.yCurr}
                r="5.5"
                fill="#fd4b23"
                stroke="#ffffff"
                strokeWidth="2.2"
              />
            </g>
          )}
        </svg>

        {/* Floating Loopo Dark Tooltip */}
        {activePoint && (
          <div
            ref={tooltipRef}
            className="pointer-events-none absolute top-1 z-10 rounded-[8px] bg-[#1f1f22] text-white px-3 py-2 shadow-lg text-[11.5px] whitespace-nowrap transition-all duration-75"
            style={{
              left: `${Math.min(82, Math.max(8, (activePoint.x / width) * 100))}%`,
              transform: "translateX(-50%)",
            }}
          >
            <div className="text-[#a1a1aa] font-medium mb-1">{activePoint.label}</div>
            <div className="flex items-center gap-2 font-mono">
              <span className="w-2 h-2 rounded-full bg-[#fd4b23]" />
              <span className="text-[#a1a1aa]">Current:</span>
              <span className="font-semibold text-white">
                ₹{activePoint.current.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono mt-0.5">
              <span className="w-2 h-2 rounded-full bg-[#fea591]" />
              <span className="text-[#a1a1aa]">Baseline:</span>
              <span className="text-slate-200">
                ₹{activePoint.prior.toLocaleString("en-IN")}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
