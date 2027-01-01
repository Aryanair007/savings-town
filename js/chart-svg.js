/**
 * Savings Town — Monthly Bar Chart (Concrete Grey & Neon Electric Lime)
 */
import { formatINR } from "./utils.js";

export function renderMonthlyChartSVG(months, bestMonthKey = null) {
  if (!Array.isArray(months) || months.length === 0) {
    return `<p class="empty-hint">No monthly data yet.</p>`;
  }

  const maxVal = Math.max(...months.map((m) => m.displayNet || 0), 1);
  const w = 320;
  const h = 152;
  const padTop = 26;
  const padBottom = 30;
  const padX = 14;
  const chartH = h - padTop - padBottom;
  const colW = (w - padX * 2) / months.length;
  const barW = Math.min(30, colW * 0.54);

  const bars = months
    .map((m, idx) => {
      const val = m.displayNet || 0;
      const barH = val > 0 ? Math.max(8, (val / maxVal) * chartH) : 3;
      const x = padX + idx * colW + (colW - barW) / 2;
      const y = padTop + chartH - barH;
      const isBest = bestMonthKey && m.key === bestMonthKey && val > 0;
      const fill = val <= 0 ? "#B2B4B0" : isBest ? "#B8F500" : "#252625";
      const valLabel = val > 0 ? formatINR(val, { compact: true }) : "₹0";

      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="6" fill="${fill}">
            <title>${m.long}: ${formatINR(m.net)}</title>
          </rect>
          ${
            val > 0
              ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#202120">${valLabel}</text>`
              : ""
          }
          <text x="${(x + barW / 2).toFixed(1)}" y="${(h - 10).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="${isBest ? "700" : "500"}" fill="${isBest ? "#202120" : "#626461"}">${m.short}</text>
        </g>
      `;
    })
    .join("");

  return `
    <svg class="monthly-chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Monthly savings bar chart" xmlns="http://www.w3.org/2000/svg">
      <line x1="${padX}" y1="${padTop + chartH}" x2="${w - padX}" y2="${padTop + chartH}" stroke="#A9AAA8" stroke-width="1"/>
      ${bars}
    </svg>
  `;
}
