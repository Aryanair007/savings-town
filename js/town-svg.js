/**
 * Savings Town — Studio Isometric 3D Architectural Diorama & 3D UI Icons
 * Concrete grey matte architecture, central plaza with glowing fountain,
 * stairs, roads, glowing neon-lime waterfall, illuminated windows,
 * soft clouds, floating 3D neon-lime coins, and up to 8 sculptural lime trees.
 */
import { getTownState } from "./utils.js";

const p = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;

/** Soft contact/cast shadow beneath each isometric building. */
function isoCastShadow(cx, cy, rx, ry, h) {
  const dx = Math.min(26, h * 0.24 + 5);
  const dy = Math.min(14, h * 0.12 + 3);
  return `<polygon points="${p(cx - rx * 0.2, cy + ry * 0.9)} ${p(cx + rx, cy)} ${p(cx + rx + dx, cy + dy * 0.55)} ${p(cx + dx * 0.72, cy + ry + dy)}" fill="#202120" opacity="0.22"/>`;
}

/**
 * Architectural matte concrete prism with recessed lit windows, parapet deck,
 * optional setbacks, antenna, and controlled neon-lime illumination.
 */
function isoArchBuilding({
  cx,
  cy,
  rx,
  ry,
  h,
  top = "#E7E8E5",
  left = "#C5C6C3",
  right = "#8E908D",
  litPattern = "accent",
  hasCrown = false,
  hasAntenna = false,
  hasDoor = false,
  hasStairs = false,
  extraClass = "",
  label = "",
  delay = 0
}) {
  if (h <= 0) return "";

  const topPt = [cx, cy - ry];
  const rightPt = [cx + rx, cy];
  const botPt = [cx, cy + ry];
  const leftPt = [cx - rx, cy];

  const tTop = [topPt[0], topPt[1] - h];
  const tRight = [rightPt[0], rightPt[1] - h];
  const tBot = [botPt[0], botPt[1] - h];
  const tLeft = [leftPt[0], leftPt[1] - h];

  const floors = Math.max(1, Math.min(7, Math.floor((h - 12) / 13)));
  let windows = "";
  for (let f = 0; f < floors; f++) {
    const frac = 0.18 + (f / Math.max(1, floors)) * 0.64;
    const wy = -h + frac * h;
    const wh = floors >= 5 ? 4.8 : 5.8;

    // Left facade windows
    const skipLeftDoor = hasDoor && f === floors - 1;
    if (!skipLeftDoor) {
      for (const t of [0.16, 0.54]) {
        const lx0 = leftPt[0] + (botPt[0] - leftPt[0]) * t;
        const ly0 = leftPt[1] + (botPt[1] - leftPt[1]) * t + wy;
        const lx1 = leftPt[0] + (botPt[0] - leftPt[0]) * (t + 0.28);
        const ly1 = leftPt[1] + (botPt[1] - leftPt[1]) * (t + 0.28) + wy;
        const glow = litPattern === "hero" ? (f + (t > 0.3 ? 1 : 0)) % 3 === 0 : f === 0 && t < 0.3;
        windows += `<polygon ${glow ? 'class="window-glow"' : ""} points="${p(lx0, ly0)} ${p(lx1, ly1)} ${p(lx1, ly1 + wh)} ${p(lx0, ly0 + wh)}" fill="${glow ? "#B8F500" : "#353735"}" ${glow ? 'filter="url(#limeBloomSoft)"' : 'opacity="0.82"'}/>`;
      }
    }

    // Right facade windows
    for (const t of [0.16, 0.54]) {
      const rx0 = botPt[0] + (rightPt[0] - botPt[0]) * t;
      const ry0 = botPt[1] + (rightPt[1] - botPt[1]) * t + wy;
      const rx1 = botPt[0] + (rightPt[0] - botPt[0]) * (t + 0.28);
      const ry1 = botPt[1] + (rightPt[1] - botPt[1]) * (t + 0.28) + wy;
      const glow = litPattern === "hero" ? (f === 1 || (f === 3 && t > 0.3)) : (f === 0 || (f === 2 && t < 0.3));
      windows += `<polygon ${glow ? 'class="window-glow"' : ""} points="${p(rx0, ry0)} ${p(rx1, ry1)} ${p(rx1, ry1 + wh)} ${p(rx0, ry0 + wh)}" fill="${glow ? "#D0FF28" : "#252625"}" ${glow ? 'filter="url(#limeBloomSoft)"' : 'opacity="0.86"'}/>`;
    }
  }

  // Architectural doorway with glowing canopy
  let door = "";
  if (hasDoor) {
    const dx0 = leftPt[0] + (botPt[0] - leftPt[0]) * 0.34;
    const dy0 = leftPt[1] + (botPt[1] - leftPt[1]) * 0.34;
    const dx1 = leftPt[0] + (botPt[0] - leftPt[0]) * 0.66;
    const dy1 = leftPt[1] + (botPt[1] - leftPt[1]) * 0.66;
    door = `
      <polygon points="${p(dx0, dy0)} ${p(dx1, dy1)} ${p(dx1, dy1 - 12)} ${p(dx0, dy0 - 12)}" fill="#202120"/>
      <polygon points="${p(dx0 - 2, dy0 - 12)} ${p(dx1 + 2, dy1 - 12)} ${p(dx1 + 2, dy1 - 14.5)} ${p(dx0 - 2, dy0 - 14.5)}" fill="#B8F500" filter="url(#limeBloomSoft)"/>
    `;
  }

  // Tiny entry stairs
  let stairs = "";
  if (hasStairs) {
    const sx = cx - 9;
    const sy = cy + ry * 0.52;
    stairs = `
      <polygon points="${p(sx - 8, sy + 4)} ${p(sx + 2, sy + 9)} ${p(sx + 2, sy + 11.5)} ${p(sx - 8, sy + 6.5)}" fill="#B2B4B0"/>
      <polygon points="${p(sx - 12, sy + 6)} ${p(sx - 2, sy + 11)} ${p(sx - 2, sy + 13.5)} ${p(sx - 12, sy + 8.5)}" fill="#9EA09C"/>
    `;
  }

  // Recessed parapet roof
  const inS = 0.68;
  const parapet = `
    <polygon points="${p(cx, cy - h - ry * inS)} ${p(cx + rx * inS, cy - h)} ${p(cx, cy - h + ry * inS)} ${p(cx - rx * inS, cy - h)}" fill="#B6B8B4"/>
    <polygon points="${p(cx, cy - h - ry * (inS - 0.14))} ${p(cx + rx * (inS - 0.14), cy - h)} ${p(cx, cy - h + ry * (inS - 0.14))} ${p(cx - rx * (inS - 0.14), cy - h)}" fill="${hasCrown ? "#B8F500" : "#9E9F9C"}" opacity="${hasCrown ? "0.9" : "0.7"}"/>
  `;

  // Upper setback crown for landmark tower
  let crown = "";
  if (hasCrown) {
    const prx = rx * 0.58;
    const pry = ry * 0.58;
    const ph = 15;
    crown = `
      <polygon points="${p(cx - prx, cy - h)} ${p(cx, cy + pry - h)} ${p(cx, cy + pry - h - ph)} ${p(cx - prx, cy - h - ph)}" fill="#D4D5D2" stroke="rgba(32,33,32,0.08)" stroke-width="0.6"/>
      <polygon points="${p(cx, cy + pry - h)} ${p(cx + prx, cy - h)} ${p(cx + prx, cy - h - ph)} ${p(cx, cy + pry - h - ph)}" fill="#9A9C98" stroke="rgba(32,33,32,0.08)" stroke-width="0.6"/>
      <polygon points="${p(cx, cy - pry - h - ph)} ${p(cx + prx, cy - h - ph)} ${p(cx, cy + pry - h - ph)} ${p(cx - prx, cy - h - ph)}" fill="#E7E8E5"/>
      <polygon points="${p(cx - prx * 0.65, cy - h - ph)} ${p(cx, cy + pry * 0.65 - h - ph)} ${p(cx + prx * 0.65, cy - h - ph)} ${p(cx, cy - pry * 0.65 - h - ph)}" fill="#D0FF28" filter="url(#limeBloomSoft)"/>
    `;
  }

  // Slender illuminated roof spire
  const antenna = hasAntenna
    ? `<line x1="${cx.toFixed(1)}" y1="${(cy - h - 16).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(cy - h - 34).toFixed(1)}" stroke="#202120" stroke-width="1.5" stroke-linecap="round"/><circle cx="${cx.toFixed(1)}" cy="${(cy - h - 35).toFixed(1)}" r="2.4" fill="#D0FF28" filter="url(#limeBloomStrong)"/>`
    : "";

  return `
    <g class="town-building ${extraClass}" style="--delay: ${delay}ms;" aria-label="${label}">
      ${isoCastShadow(cx, cy, rx, ry, h)}
      ${stairs}
      <polygon points="${p(leftPt[0], leftPt[1])} ${p(botPt[0], botPt[1])} ${p(tBot[0], tBot[1])} ${p(tLeft[0], tLeft[1])}" fill="${left}" stroke="rgba(32,33,32,0.08)" stroke-width="0.5"/>
      <polygon points="${p(botPt[0], botPt[1])} ${p(rightPt[0], rightPt[1])} ${p(tRight[0], tRight[1])} ${p(tBot[0], tBot[1])}" fill="${right}" stroke="rgba(32,33,32,0.08)" stroke-width="0.5"/>
      <polygon points="${p(tTop[0], tTop[1])} ${p(tRight[0], tRight[1])} ${p(tBot[0], tBot[1])} ${p(tLeft[0], tLeft[1])}" fill="${top}" stroke="rgba(231,232,229,0.7)" stroke-width="0.6"/>
      ${windows}
      ${door}
      ${parapet}
      ${crown}
      ${antenna}
    </g>
  `;
}

/** Lush sculpted 3D lime-green miniature tree with contact shadow. */
function isoLimeTree(x, y, scale = 1, variant = 0, delay = 0) {
  const shadow = `<ellipse cx="4" cy="1.8" rx="10" ry="4.6" fill="#202120" opacity="0.24"/>`;
  const trunk = `<rect x="-1.9" y="-9.5" width="3.8" height="11" rx="1.6" fill="#323431"/>`;

  if (variant % 2 === 0) {
    return `
      <g class="town-tree" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(2)})" style="--delay: ${delay}ms;">
        ${shadow}
        ${trunk}
        <circle cx="-4" cy="-16" r="8.5" fill="#7FB800"/>
        <circle cx="4.5" cy="-16.5" r="8" fill="#6EA300"/>
        <circle cx="0" cy="-21.5" r="9.5" fill="#B8F500"/>
        <circle cx="-2.5" cy="-24" r="5.5" fill="#D0FF28" opacity="0.9"/>
      </g>
    `;
  }

  return `
    <g class="town-tree" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(2)})" style="--delay: ${delay}ms;">
      ${shadow}
      ${trunk}
      <polygon points="0,-36 -10.5,-10.5 0,-6" fill="#B8F500"/>
      <polygon points="0,-36 10.5,-10.5 0,-6" fill="#74A800"/>
      <polygon points="0,-36 -5,-22 4.5,-22" fill="#D0FF28" opacity="0.65"/>
    </g>
  `;
}

/** Floating glossy 3D neon-lime coin. */
function isoFloatingCoin(cx, cy, r = 9, cls = "") {
  return `
    <g class="floating-coin ${cls}" transform="translate(${cx}, ${cy})">
      <ellipse cx="0" cy="${(r + 8).toFixed(1)}" rx="${(r * 0.7).toFixed(1)}" ry="2.6" fill="#202120" opacity="0.16"/>
      <ellipse cx="0" cy="2.6" rx="${r}" ry="${(r * 0.62).toFixed(1)}" fill="#77AA00"/>
      <ellipse cx="0" cy="0" rx="${r}" ry="${(r * 0.62).toFixed(1)}" fill="url(#coinGrad)" stroke="#D0FF28" stroke-width="0.9" filter="url(#limeBloomSoft)"/>
      <text x="0" y="2.4" text-anchor="middle" font-family="Space Grotesk, sans-serif" font-size="${(r * 0.92).toFixed(1)}" font-weight="700" fill="#202120">₹</text>
    </g>
  `;
}

// 8 curated perimeter spots framing the architectural blocks, plaza & fountain
const TREE_SLOTS = [
  { x: 96, y: 184, s: 0.95, v: 0 },
  { x: 120, y: 206, s: 0.86, v: 1 },
  { x: 288, y: 204, s: 0.98, v: 0 },
  { x: 314, y: 180, s: 0.86, v: 1 },
  { x: 158, y: 224, s: 0.84, v: 1 },
  { x: 248, y: 226, s: 0.88, v: 0 },
  { x: 146, y: 132, s: 0.82, v: 0 },
  { x: 266, y: 134, s: 0.84, v: 1 }
];

export function renderTownSVG(totalSaved, savingEntryCount) {
  const state = getTownState(totalSaved, savingEntryCount);

  // Progressive architectural buildings (keep exact classes for test compatibility)
  const buildings = [
    // Tall central-back landmark (unlocked > ₹6,000)
    state.hasPurple
      ? isoArchBuilding({
          cx: 210,
          cy: 138,
          rx: 27,
          ry: 13.5,
          h: Math.max(76, state.purpleHeight),
          top: "#EAEBE8",
          left: "#CBCBC8",
          right: "#8B8D8A",
          litPattern: "hero",
          hasCrown: true,
          hasAntenna: true,
          extraClass: "building-purple",
          label: "Landmark concrete tower",
          delay: 200
        })
      : "",
    // Left stepped apartment block (unlocked > ₹1,000)
    state.hasGreen
      ? isoArchBuilding({
          cx: 150,
          cy: 162,
          rx: 23,
          ry: 11.5,
          h: state.greenHeight,
          top: "#E7E8E5",
          left: "#C4C5C2",
          right: "#8F918E",
          litPattern: "accent",
          extraClass: "building-green",
          label: "Concrete residential block",
          delay: 80
        })
      : "",
    // Right mid studio tower (unlocked > ₹3,000)
    state.hasGold
      ? isoArchBuilding({
          cx: 262,
          cy: 168,
          rx: 23,
          ry: 11.5,
          h: state.goldHeight,
          top: "#E9EAE7",
          left: "#C8C9C6",
          right: "#868885",
          litPattern: "hero",
          extraClass: "building-gold",
          label: "Concrete studio tower",
          delay: 140
        })
      : "",
    // Front pavilion (unlocked with first saving > ₹0)
    state.hasCoral
      ? isoArchBuilding({
          cx: 184,
          cy: 194,
          rx: 25,
          ry: 12.5,
          h: state.coralHeight,
          top: "#ECEDE9",
          left: "#CFD0CD",
          right: "#959794",
          litPattern: "accent",
          hasDoor: true,
          hasStairs: true,
          extraClass: "building-coral",
          label: "Modern savings pavilion",
          delay: 0
        })
      : ""
  ].join("");

  // Empty plot marker when totalSaved === 0
  const emptyPlot = !state.hasCoral
    ? `
      <g class="town-empty-marker">
        <polygon points="205,178 232,191 205,204 178,191" fill="rgba(184, 245, 0, 0.14)" stroke="#B8F500" stroke-width="1.2" stroke-dasharray="4 3"/>
        <line x1="205" y1="191" x2="205" y2="156" stroke="#202120" stroke-width="2" stroke-linecap="round"/>
        <path class="town-flag" d="M205,156 L226,162 L205,168 Z" fill="#B8F500" stroke="#202120" stroke-width="0.9" stroke-linejoin="round" filter="url(#limeBloomSoft)"/>
      </g>
    `
    : "";

  const backTrees = TREE_SLOTS.slice(6, 8)
    .map((slot, idx) =>
      state.trees > idx + 6 ? isoLimeTree(slot.x, slot.y, slot.s, slot.v, (idx + 6) * 55) : ""
    )
    .join("");
  const frontTrees = TREE_SLOTS.slice(0, 6)
    .map((slot, idx) =>
      state.trees > idx ? isoLimeTree(slot.x, slot.y, slot.s, slot.v, idx * 55) : ""
    )
    .join("");

  const ariaSummary = `3D concrete Savings Town floating island with fountain, glowing lime waterfall, ${
    [
      state.hasCoral ? "modern pavilion" : null,
      state.hasGreen ? "residential block" : null,
      state.hasGold ? "studio tower" : null,
      state.hasPurple ? "landmark tower" : null
    ]
      .filter(Boolean)
      .join(", ") || "empty survey plot"
  } and ${state.trees} electric-lime ${state.trees === 1 ? "tree" : "trees"}.`;

  return `
    <svg class="savings-town-svg" viewBox="0 0 410 318" role="img" aria-label="${ariaSummary}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="concreteTop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#E2E3E0"/>
          <stop offset="100%" stop-color="#C4C5C2"/>
        </linearGradient>
        <linearGradient id="wallLeft" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#AEAFAC"/>
          <stop offset="100%" stop-color="#848683"/>
        </linearGradient>
        <linearGradient id="wallRight" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#8E908D"/>
          <stop offset="100%" stop-color="#60625F"/>
        </linearGradient>
        <linearGradient id="waterfallGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#D0FF28"/>
          <stop offset="45%" stop-color="#B8F500"/>
          <stop offset="100%" stop-color="#8EE000" stop-opacity="0.18"/>
        </linearGradient>
        <linearGradient id="coinGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#E3FF66"/>
          <stop offset="55%" stop-color="#B8F500"/>
          <stop offset="100%" stop-color="#8CC400"/>
        </linearGradient>
        <radialGradient id="islandAmbientLime" cx="50%" cy="55%" r="50%">
          <stop offset="0%" stop-color="#B8F500" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#B8F500" stop-opacity="0"/>
        </radialGradient>
        <filter id="limeBloomSoft" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.4" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
        <filter id="limeBloomStrong" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="4.5" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
        <filter id="concreteGrain" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" result="noise"/>
          <feColorMatrix type="saturate" values="0" in="noise" result="gray"/>
          <feComponentTransfer in="gray" result="soft">
            <feFuncA type="linear" slope="0.048"/>
          </feComponentTransfer>
          <feBlend mode="multiply" in="SourceGraphic" in2="soft"/>
        </filter>
      </defs>

      <!-- Soft atmospheric concrete clouds behind island -->
      <g class="cloud cloud-1" opacity="0.82">
        <rect x="20" y="54" width="66" height="14" rx="7" fill="#E3E4E1"/>
        <circle cx="42" cy="52" r="10" fill="#E7E8E5"/>
        <circle cx="58" cy="54" r="8" fill="#DFDFDC"/>
      </g>
      <g class="cloud cloud-2" opacity="0.72">
        <rect x="308" y="68" width="68" height="13" rx="6.5" fill="#E3E4E1"/>
        <circle cx="330" cy="66" r="10" fill="#E7E8E5"/>
        <circle cx="350" cy="68" r="7.5" fill="#DFDFDC"/>
      </g>
      <g class="cloud cloud-3" opacity="0.6">
        <rect x="132" y="34" width="48" height="10" rx="5" fill="#E5E6E3"/>
      </g>

      <!-- Ambient lime glow beneath the floating island -->
      <ellipse cx="205" cy="244" rx="124" ry="26" fill="url(#islandAmbientLime)"/>
      <!-- Soft cast shadow below island -->
      <ellipse class="island-shadow" cx="205" cy="282" rx="116" ry="15" fill="#202120" opacity="0.28"/>

      <!-- Floating Isometric Square Architectural Island -->
      <g class="island-float">
        <!-- Lower stone foundation bevel -->
        <polygon points="74,198 205,260 205,274 96,222" fill="#5D5F5C"/>
        <polygon points="205,260 336,198 314,222 205,274" fill="#464845"/>

        <!-- Thick architectural retaining concrete walls -->
        <polygon points="56,178 205,248 205,264 74,198" fill="url(#wallLeft)"/>
        <polygon points="205,248 354,178 336,198 205,264" fill="url(#wallRight)"/>

        <!-- Subtle recessed wall seam panels -->
        <line x1="108" y1="203" x2="112" y2="218" stroke="#6E706D" stroke-width="1"/>
        <line x1="158" y1="226" x2="160" y2="242" stroke="#6E706D" stroke-width="1"/>
        <line x1="256" y1="224" x2="254" y2="240" stroke="#4D4F4C" stroke-width="1"/>
        <line x1="306" y1="201" x2="302" y2="216" stroke="#4D4F4C" stroke-width="1"/>

        <!-- Illuminated neon-lime island edge trim -->
        <polyline points="56,175 205,245 354,175" fill="none" stroke="#B8F500" stroke-width="3" stroke-linejoin="round" filter="url(#limeBloomSoft)"/>
        <polyline points="56,175 205,245 354,175" fill="none" stroke="#D0FF28" stroke-width="1.2" stroke-linejoin="round"/>

        <!-- Concrete top deck edge lip -->
        <polygon points="56,169 205,239 205,245 56,175" fill="#C9CAC7"/>
        <polygon points="205,239 354,169 354,175 205,245" fill="#9D9F9C"/>

        <!-- Main square concrete terrain diamond -->
        <polygon points="205,98 354,169 205,239 56,169" fill="url(#concreteTop)" filter="url(#concreteGrain)"/>

        <!-- Architectural miniature roads / cross-pathways -->
        <polygon points="118,139 292,221 280,227 106,145" fill="#6F716E"/>
        <polygon points="292,139 118,221 130,227 304,145" fill="#636562"/>
        <line x1="120" y1="145" x2="278" y2="220" stroke="#E5E6E2" stroke-width="0.9" stroke-dasharray="5 6" opacity="0.55"/>
        <line x1="290" y1="145" x2="132" y2="220" stroke="#E5E6E2" stroke-width="0.9" stroke-dasharray="5 6" opacity="0.55"/>

        <!-- Inner concrete terrace & subtle lime walkway border -->
        <polygon points="205,134 278,169 205,204 132,169" fill="#E4E5E2" stroke="rgba(32,33,32,0.12)" stroke-width="0.9"/>

        <!-- Architectural stairs at front plaza edge -->
        <polygon points="196,200 214,208 214,211 196,203" fill="#B5B6B3"/>
        <polygon points="191,202 209,210 209,213 191,205" fill="#A0A19E"/>

        <!-- Channel carrying glowing lime water from central fountain to the front edge -->
        <polygon points="222,190 258,208 248,214 212,196" fill="#B8F500" opacity="0.88" filter="url(#limeBloomSoft)"/>

        <!-- Glowing Neon-Lime Waterfall pouring over front-right concrete edge -->
        <g class="waterfall-flow">
          <path d="M248,214 L258,208 L266,212 L262,286 L244,292 Z" fill="url(#waterfallGrad)" filter="url(#limeBloomStrong)"/>
          <line class="waterfall-stream" x1="251" y1="215" x2="249" y2="286" stroke="#E7FF85" stroke-width="1.5" stroke-dasharray="6 6"/>
          <line class="waterfall-stream" x1="257" y1="212" x2="255" y2="283" stroke="#D0FF28" stroke-width="1.2" stroke-dasharray="5 7"/>
          <line class="waterfall-stream" x1="262" y1="213" x2="260" y2="278" stroke="#FFFFFF" stroke-width="0.9" stroke-dasharray="4 8" opacity="0.7"/>
          <!-- Glowing mist plume at base -->
          <ellipse cx="253" cy="288" rx="18" ry="6" fill="#B8F500" opacity="0.48" filter="url(#limeBloomStrong)"/>
          <ellipse cx="253" cy="287" rx="10" ry="3.2" fill="#D0FF28" opacity="0.8"/>
        </g>

        <!-- Central Plaza Miniature Fountain -->
        <g aria-label="Central glowing fountain">
          <ellipse cx="205" cy="184" rx="19" ry="9.5" fill="#9E9F9C" stroke="#E7E8E5" stroke-width="0.8"/>
          <ellipse cx="205" cy="182.5" rx="14.5" ry="7" fill="#B8F500" filter="url(#limeBloomSoft)"/>
          <ellipse class="fountain-ripple" cx="205" cy="182.5" rx="9" ry="4.2" fill="none" stroke="#E8FF90" stroke-width="1.2"/>
          <rect x="203.4" y="172" width="3.2" height="10" rx="1.4" fill="#D8D9D6"/>
          <circle cx="205" cy="171" r="2.6" fill="#D0FF28" filter="url(#limeBloomSoft)"/>
        </g>

        <!-- Back trees (slots 7–8) -->
        ${backTrees}

        <!-- Empty plot or progressive concrete architectural buildings -->
        ${emptyPlot}
        ${buildings}

        <!-- Front trees (slots 1–6) -->
        ${frontTrees}

        <!-- Miniature architectural bollards & lime garden strips -->
        <rect x="82" y="166" width="5" height="4" rx="1" fill="#252625" opacity="0.8"/>
        <rect x="322" y="166" width="5" height="4" rx="1" fill="#252625" opacity="0.8"/>
        <circle cx="94" cy="171" r="2.1" fill="#B8F500" filter="url(#limeBloomSoft)"/>
        <circle cx="316" cy="171" r="2.1" fill="#B8F500" filter="url(#limeBloomSoft)"/>
      </g>

      <!-- Subtle Floating 3D Neon-Lime Coins -->
      ${isoFloatingCoin(58, 114, 9.5, "coin-a")}
      ${isoFloatingCoin(354, 126, 8.5, "coin-b")}
      ${isoFloatingCoin(336, 232, 7.5, "coin-c")}
    </svg>
  `;
}

/** 3D Matte Grey Piggy Bank with floating neon-lime coin above slot. */
export function renderPiggyBankSVG() {
  return `
    <svg class="piggy-svg" viewBox="0 0 64 58" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="pigBody" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stop-color="#D7D8D5"/>
          <stop offset="60%" stop-color="#A6A7A4"/>
          <stop offset="100%" stop-color="#767875"/>
        </radialGradient>
        <linearGradient id="miniCoin" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#E3FF66"/>
          <stop offset="100%" stop-color="#B8F500"/>
        </linearGradient>
      </defs>
      <!-- Ambient shadow -->
      <ellipse cx="32" cy="51" rx="18" ry="4.5" fill="#202120" opacity="0.24"/>
      <!-- Floating neon-lime coin -->
      <g class="piggy-coin">
        <ellipse cx="30" cy="10" rx="7.5" ry="7.5" fill="url(#miniCoin)" stroke="#D0FF28" stroke-width="0.9"/>
        <text x="30" y="13.5" text-anchor="middle" font-family="Space Grotesk, sans-serif" font-size="9" font-weight="700" fill="#202120">₹</text>
      </g>
      <!-- Ears -->
      <ellipse cx="22" cy="24" rx="4" ry="5.5" transform="rotate(-18 22 24)" fill="#8B8D8A"/>
      <ellipse cx="39" cy="23" rx="3.8" ry="5" transform="rotate(14 39 23)" fill="#9E9F9C"/>
      <!-- Legs -->
      <rect x="19" y="42" width="6" height="8" rx="2.8" fill="#70726F"/>
      <rect x="35" y="42" width="6" height="8" rx="2.8" fill="#70726F"/>
      <!-- Body -->
      <ellipse cx="31" cy="35" rx="18" ry="13" fill="url(#pigBody)"/>
      <!-- Coin slot -->
      <rect x="25.5" y="23.5" width="9" height="2.4" rx="1.2" fill="#252625"/>
      <!-- Snout -->
      <ellipse cx="48" cy="35.5" rx="5.5" ry="6" fill="#9A9B98"/>
      <circle cx="46.6" cy="34.8" r="1.1" fill="#252625"/>
      <circle cx="49.8" cy="34.8" r="1.1" fill="#252625"/>
      <!-- Eye -->
      <circle cx="40.5" cy="30.5" r="1.6" fill="#202120"/>
    </svg>
  `;
}

/** 3D Green Tree milestone badge for Total Savings split column. */
export function renderTreeBadgeSVG() {
  return `
    <svg class="tree-badge-svg" viewBox="0 0 56 56" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="treeTopGlow" cx="35%" cy="28%" r="70%">
          <stop offset="0%" stop-color="#D0FF28"/>
          <stop offset="60%" stop-color="#B8F500"/>
          <stop offset="100%" stop-color="#76AD00"/>
        </radialGradient>
      </defs>
      <ellipse cx="28" cy="49" rx="13" ry="3.8" fill="#202120" opacity="0.25"/>
      <rect x="25.4" y="34" width="5.2" height="14" rx="2.2" fill="#252625"/>
      <circle cx="20" cy="29" r="9.5" fill="#7FB500"/>
      <circle cx="36" cy="29" r="9" fill="#689800"/>
      <circle cx="28" cy="21" r="12.5" fill="url(#treeTopGlow)"/>
      <circle cx="23.5" cy="17" r="5" fill="#E6FF78" opacity="0.72"/>
    </svg>
  `;
}

/** Dark 3D-style History icon for secondary card. */
export function renderHistoryIcon3D() {
  return `
    <svg viewBox="0 0 46 46" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="23" cy="41" rx="15" ry="3.2" fill="#202120" opacity="0.22"/>
      <rect x="7" y="7" width="32" height="32" rx="10" fill="#252625"/>
      <rect x="8.5" y="8.5" width="29" height="14" rx="8.5" fill="rgba(231,232,229,0.08)"/>
      <circle cx="23" cy="23" r="9.5" fill="none" stroke="#E7E8E5" stroke-width="2.2"/>
      <polyline points="23 17.5 23 23 27.5 25.5" fill="none" stroke="#B8F500" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `;
}

/** Dark 3D-style Groups/People icon for secondary card. */
export function renderGroupsIcon3D() {
  return `
    <svg viewBox="0 0 46 46" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="23" cy="41" rx="15" ry="3.2" fill="#202120" opacity="0.22"/>
      <rect x="7" y="7" width="32" height="32" rx="10" fill="#252625"/>
      <rect x="8.5" y="8.5" width="29" height="14" rx="8.5" fill="rgba(231,232,229,0.08)"/>
      <circle cx="19.5" cy="19.5" r="4" fill="#E7E8E5"/>
      <path d="M12.5 31c0-3.7 3.1-6.5 7-6.5s7 2.8 7 6.5" fill="#E7E8E5"/>
      <circle cx="28.5" cy="20.5" r="3" fill="#B8F500"/>
      <path d="M27.8 30.5c0.4-2.8 2.4-4.8 5.2-4.8" fill="none" stroke="#B8F500" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
  `;
}
