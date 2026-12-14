'use strict';

(() => {
  /**
   * Two-Register Sculptural Continuum & WebGL 3D Liquid-Glass Engine (Phase 2.0)
   *
   * Renders a coordinated three-layer luminous visual architecture:
   *  1. Back continuum canvas (`#continuum-canvas`, Canvas 2D): warm hero atmosphere,
   *     graceful 2D hero fallback if WebGL is unavailable, and—once scrolled past the
   *     hero—a subtle, interactive ethereal crystal-glass ribbon field with damped
   *     pointer-attractor & wave-interference physics weaving down to About.
   *  2. Hero WebGL 3D high-lustre jewel-toned glass engine (`#hero-webgl-canvas`):
   *     - Luminous sunlit azure sky & cumulus wisps in the upper-right + warm
   *       champagne-gold mist behind shoulders, keeping the left copy margin pure ivory.
   *     - Open-ended, boundless sweeping 3D Möbius / figure-eight crystal-glass
   *       ribbons with Beer-Lambert jewel-toned fold depth (#0A2A66 royal sapphire,
   *       #1EA7FD electric cyan, #5CE1E6 aqua, #6D4AFF iridescent violet, #FFD97D
   *       molten gold, #FFF8DC/#FFFDF5 incandescent white-gold), crisp internal
   *       caustic threads, and embedded golden stardust glints.
   *     - 3 crisp gold orbital trajectories (x > 46% desktop) paired with analytic
   *       3D-shaded metallic gold spheres and diffraction star/stardust glints.
   *  3. Hero foreground depth-of-field glass wave (`#hero-foreground-canvas`):
   *     a jewel-toned sapphire/cyan/violet/gold glass crest along the bottom edge with
   *     a bright white-gold caustic rim, crest glints, and suspended bokeh orbs.
   */
  window.createContinuumCanvas = function createContinuumCanvas(options) {
    const {
      canvas,
      webglBackCanvas = document.getElementById('hero-webgl-canvas'),
      foregroundCanvas = document.getElementById('hero-foreground-canvas'),
      heroSection = null,
      prefersReducedMotion,
    } = options || {};
    if (!canvas) return null;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return null;

    const portraitImg =
      (heroSection && heroSection.querySelector('#hero-portrait-img')) ||
      document.getElementById('hero-portrait-img');

    let width = 0;
    let height = 0;
    let dpr2d = 1;
    let dprWebGL = 1;
    let rafId = null;
    let time = 0;
    let lastDrawMs = 0;
    let lastActivityMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    let resizeTimer = null;
    let targetScroll = 0;
    let currentScroll = 0;
    let targetScrollY = 0;
    let currentScrollY = 0;
    let lastMeasuredScrollY = 0;
    let scrollVel = 0;
    let heroHeight = 900;
    let maxScroll = 1;
    let heroW = 1440;
    let heroH = 900;
    let fgBandH = 216;
    let heroVisible = true;
    let heroNearView = true;
    let heroBackDrawn = false;
    let heroFgDrawn = false;
    let last2dHeroAlpha = -1;
    let portraitBox = null;
    let portalProgress = 0;
    let portalHover = 0;
    let targetPortalHover = 0;
    let stageSuspended = false;
    const FG_BAND_FRAC = 0.24;

    const pointer = {
      tx: 0.68,
      ty: 0.44,
      x: 0.68,
      y: 0.44,
      vx: 0,
      vy: 0,
      speed: 0,
      active: false,
      energy: 0,
    };

    const isReduced = () => Boolean(prefersReducedMotion && prefersReducedMotion.matches);

    function clamp(v, min, max) {
      return Math.max(min, Math.min(max, v));
    }

    function clamp01(v) {
      return clamp(v, 0, 1);
    }

    function lerp(a, b, t) {
      return a + (b - a) * t;
    }

    function smoothstep(edge0, edge1, x) {
      const t = clamp01((x - edge0) / (edge1 - edge0));
      return t * t * (3 - 2 * t);
    }

    /* ----------------------------------------------------------------------
       Per-Load Seeded PRNG & Continuous Stochastic Session Profile
       ---------------------------------------------------------------------- */
    function mulberry32(seed) {
      let a = seed >>> 0;
      return function nextRand() {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function createSessionSeed() {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        const arr = new Uint32Array(1);
        window.crypto.getRandomValues(arr);
        return arr[0] >>> 0;
      }
      return Math.floor(Math.random() * 0xffffffff) >>> 0;
    }

    const sessionSeed = createSessionSeed();
    canvas.dataset.seed = String(sessionSeed);
    if (webglBackCanvas) webglBackCanvas.dataset.seed = String(sessionSeed);
    if (foregroundCanvas) foregroundCanvas.dataset.seed = String(sessionSeed);

    const rng = mulberry32(sessionSeed);
    const randRange = (min, max) => min + (max - min) * rng();

    const sessionProfile = {
      // Primary & secondary monumental loop twist, billowing width, and tightly bounded organic drift
      priTwistPhase: randRange(0, Math.PI * 2),
      priTwistTurns: 1.0,
      priTwistMod: randRange(0.14, 0.26),
      priTwistModPhase: randRange(0, Math.PI * 2),
      priWidthPhase: randRange(0, Math.PI * 2),
      priDriftX: randRange(-0.010, 0.012),
      priDriftY: randRange(-0.014, 0.014),
      priTiltOffset: randRange(-0.045, 0.045),
      priScaleX: randRange(0.96, 1.04),
      priScaleY: randRange(0.95, 1.04),
      priHarm2X: randRange(-0.025, 0.025),
      priHarm2Y: randRange(-0.036, 0.036),
      priHarm2Phase: randRange(0, Math.PI * 2),
      secTwistPhase: randRange(0, Math.PI * 2),
      secTwistTurns: 1.0,
      secTwistMod: randRange(0.12, 0.24),
      secTwistModPhase: randRange(0, Math.PI * 2),
      secWidthPhase: randRange(0, Math.PI * 2),
      secDriftX: randRange(-0.012, 0.012),
      secDriftY: randRange(-0.014, 0.014),
      secTiltOffset: randRange(-0.055, 0.055),
      secScaleX: randRange(0.95, 1.04),
      secScaleY: randRange(0.94, 1.05),
      swellPhase: randRange(0, Math.PI * 2),
      causticFlowOffset: randRange(0, Math.PI * 2),

      // Iridescent chromatic hue balance
      hueCyanWeight: randRange(0.86, 1.20),
      hueVioletWeight: randRange(0.82, 1.22),
      hueAmberWeight: randRange(0.86, 1.16),
      causticSeed: randRange(0, Math.PI * 2),

      // Procedural sunlit sky & cumulus cloud wisps
      cloudOffsetX: randRange(-3.5, 3.5),
      cloudOffsetY: randRange(-3.5, 3.5),
      cloudAngle: randRange(-0.35, 0.35),
      cloudDensity: randRange(0.94, 1.16),

      // Gold orbital wires & 3D metallic spheres
      orbitTiltOffset: randRange(-0.045, 0.045),
      orbitNodeOffsets: [
        randRange(-0.22, 0.22),
        randRange(-0.22, 0.22),
        randRange(-0.22, 0.22),
        randRange(-0.22, 0.22),
        randRange(-0.22, 0.22),
      ],

      // Foreground low glass wave
      fgCrestShift: randRange(-0.024, 0.024),
      fgHeightScale: randRange(0.97, 1.02),
      fgWavePhase: randRange(0, Math.PI * 2),
    };

    /* ----------------------------------------------------------------------
       Minimal Vec3 Math Helpers
       ---------------------------------------------------------------------- */
    function v3Cross(ax, ay, az, bx, by, bz) {
      return [
        ay * bz - az * by,
        az * bx - ax * bz,
        ax * by - ay * bx,
      ];
    }

    function v3Norm(x, y, z) {
      const l = Math.hypot(x, y, z) || 1;
      return [x / l, y / l, z / l];
    }

    /* ----------------------------------------------------------------------
       Shared GLSL Sunlit Sky & Cumulus Cloud Environment (GLSL ES 1.00)
       ---------------------------------------------------------------------- */
    const SKY_ENV_GLSL = `
      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float val = 0.0;
        float amp = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          val += amp * vNoise(p);
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          amp *= 0.5;
        }
        return val;
      }

      vec2 rot2d(vec2 p, float a) {
        float c = cos(a);
        float s = sin(a);
        return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
      }

      vec3 sampleEnv(vec3 dir, vec2 screenUv, vec3 cloudSeed, float cloudDensity, float timeVal) {
        vec3 d = normalize(dir);
        float up = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);

        // Painterly slate-cobalt sky dome to sunlit warm-ivory & burnished-amber ground bounce
        vec3 slateZenith  = vec3(0.345, 0.471, 0.659); // #5878A8
        vec3 slateMid     = vec3(0.561, 0.667, 0.816); // #8FAAD0
        vec3 paleHorizon  = vec3(0.710, 0.788, 0.886); // #B5C9E2
        vec3 ivoryGround  = vec3(0.980, 0.973, 0.953); // #FAF8F3
        vec3 amberMist    = vec3(0.895, 0.705, 0.405); // warm burnished champagne-amber

        vec3 skyCol = mix(paleHorizon, slateMid, smoothstep(0.28, 0.68, up));
        skyCol = mix(skyCol, slateZenith, smoothstep(0.64, 1.0, up));

        // Domain-warped cumulus cloud wisps aligned with direction + screen space
        vec2 cUv = rot2d(d.xy * 1.45 + screenUv * 0.85, cloudSeed.z) + cloudSeed.xy * 0.35;
        cUv += vec2(timeVal * 0.008, -timeVal * 0.004);
        float warp = fbm(cUv * 1.25);
        float cloudRaw = fbm(cUv * 2.05 + vec2(warp * 1.15, -warp * 0.85));
        float cloudMask = smoothstep(0.42, 0.76, cloudRaw * cloudDensity);

        vec3 cloudCrest = vec3(0.969, 0.957, 0.925);     // #F7F4EC warm sunlit cloud ivory
        vec3 cloudShade = vec3(0.518, 0.624, 0.769);     // #849FC4 painterly slate-cobalt underside
        float sunLit = smoothstep(-0.35, 0.65, -d.x * 0.6 + d.y * 0.75 + (warp - 0.5) * 0.6);
        vec3 cloudCol = mix(cloudShade, cloudCrest, sunLit);

        skyCol = mix(skyCol, cloudCol, cloudMask * 0.86);

        // Warm sunlit burnished-amber bounce below & sunward
        vec3 Lsun = normalize(vec3(-0.55, 0.65, 0.72));
        float sunGlow = pow(max(dot(d, Lsun), 0.0), 4.2);
        vec3 baseEnv = mix(ivoryGround, skyCol, smoothstep(0.20, 0.62, up));
        baseEnv = mix(baseEnv, amberMist, smoothstep(0.15, 0.55, 1.0 - up) * 0.52);
        baseEnv += vec3(1.0, 0.91, 0.72) * sunGlow * 0.48;
        return baseEnv;
      }
    `;

    /* ----------------------------------------------------------------------
       WebGL Shader Programs (GLSL ES 1.00 — WebGL2 & WebGL1 Compatible)
       ---------------------------------------------------------------------- */
    const SKY_VERT = `
      precision highp float;
      attribute vec2 aPos;
      varying vec2 vScreenUv;
      void main() {
        gl_Position = vec4(aPos, 0.0, 1.0);
        vScreenUv = aPos * 0.5 + 0.5;
      }
    `;

    const SKY_FRAG = `
      precision highp float;
      varying vec2 vScreenUv;

      uniform vec3 uCloudSeed;
      uniform float uCloudDensity;
      uniform float uTime;
      uniform float uAlpha;
      uniform float uCompact;
      uniform float uAspect;
      uniform float uPortalZoom;
      uniform float uPortalHover;
      uniform vec2 uVortexUv;

      ${SKY_ENV_GLSL}

      void main() {
        // vScreenUv.y: 1.0 = top, 0.0 = bottom
        float sx = vScreenUv.x;
        float syTop = 1.0 - vScreenUv.y; // 0.0 = top, 1.0 = bottom

        // Keep left editorial column completely pure warm ivory (#FAF8F3, x < 46%); on compact mobile keep top headline pure ivory
        float leftFade = uCompact > 0.5
          ? smoothstep(0.08, 0.40, sx)
          : smoothstep(0.45, 0.66, sx);
        leftFade = mix(leftFade, 1.0, smoothstep(0.15, 0.72, uPortalZoom));

        // Rich painterly slate-cobalt upper-right sky + sunlit warm-ivory cumulus cloudscape
        float skyRegionX = uCompact > 0.5
          ? smoothstep(0.32, 0.78, sx)
          : smoothstep(0.46, 0.78, sx);
        float skyRegionY = uCompact > 0.5
          ? smoothstep(0.34, 0.52, syTop) * (1.0 - smoothstep(0.68, 0.90, syTop))
          : 1.0 - smoothstep(0.42, 0.90, syTop);
        float skyMask = skyRegionX * skyRegionY;

        vec3 cobaltZenith = vec3(0.510, 0.635, 0.800); // #82A2CC rich painterly cobalt zenith
        vec3 cobaltMid    = vec3(0.588, 0.690, 0.820); // #96B0D1 slate-cobalt mid sky
        vec3 cobaltLight  = vec3(0.710, 0.788, 0.886); // #B5C9E2 sunlit horizon mist

        float skyGradT = clamp(1.0 - syTop * 1.25, 0.0, 1.0);
        vec3 skyCol = mix(cobaltLight, cobaltMid, smoothstep(0.0, 0.50, skyGradT));
        skyCol = mix(skyCol, cobaltZenith, smoothstep(0.45, 1.0, skyGradT));

        // Domain-warped sculpted sunlit cumulus clouds
        vec2 p = vec2((sx - 0.58) * uAspect, syTop);
        p = rot2d(p * 1.95, uCloudSeed.z) + uCloudSeed.xy + vec2(uTime * 0.008, -uTime * 0.004);
        float w1 = fbm(p * 1.05);
        float w2 = fbm(p * 1.90 + vec2(w1 * 1.30, -w1 * 0.90));
        float wisps = smoothstep(0.38, 0.74, w2 * uCloudDensity);
        float detailWisps = smoothstep(0.45, 0.80, fbm(p * 3.4 - vec2(w2 * 0.85, w1 * 0.65)));

        vec3 cloudCrest = vec3(0.969, 0.957, 0.925); // #F7F4EC warm sunlit cumulus ivory
        vec3 cloudUnder = vec3(0.533, 0.635, 0.776); // #88A2C6 painterly cool cloud shadow
        float ridgeLight = smoothstep(-0.24, 0.54, (1.0 - syTop) * 0.55 + (w1 - 0.44) * 0.98);
        vec3 cloudColor = mix(cloudUnder, cloudCrest, ridgeLight);

        vec3 skyWithClouds = mix(skyCol, cloudColor, clamp(wisps * 0.80 + detailWisps * 0.24, 0.0, 0.92));
        float skyAlpha = skyMask * (0.76 + 0.16 * wisps);

        // Warm champagne-amber mist behind shoulders (elevated to frame raised portrait & vortex)
        vec2 mistCenter = uCompact > 0.5 ? vec2(0.50, 0.52) : vec2(0.58, 0.47);
        vec2 md = vec2((sx - mistCenter.x) / 0.22, (syTop - mistCenter.y) / 0.26);
        float mistGlow = exp(-dot(md, md) * 1.35) * leftFade;
        vec3 mistCol = mix(vec3(0.992, 0.955, 0.875), vec3(0.898, 0.698, 0.388), 0.52);

        // Lower-right warm burnished-amber horizon glow (x ~ 0.64..1.0, y ~ 0.74..1.0)
        vec2 horCenter = vec2(0.92, 0.90);
        vec2 hd = vec2((sx - horCenter.x) / 0.28, (syTop - horCenter.y) / 0.24);
        float horGlow = exp(-dot(hd, hd) * 1.35) * leftFade;
        vec3 horCol = vec3(0.918, 0.725, 0.405); // warm champagne-amber

        // Composite atmosphere layers cleanly in premultiplied alpha
        vec3 outRgb = skyWithClouds * skyAlpha;
        float outAlpha = skyAlpha;

        float mA = mistGlow * 0.46;
        outRgb = outRgb * (1.0 - mA) + mistCol * mA;
        outAlpha = outAlpha * (1.0 - mA) + mA;

        float hA = horGlow * 0.42;
        outRgb = outRgb * (1.0 - hA) + horCol * hA;
        outAlpha = outAlpha * (1.0 - hA) + hA;

        // Subtle hover luminance and portal fly-through sunlit champagne-ivory aperture bloom
        float hoverBoost = uPortalHover * 0.14;
        outRgb += vec3(1.0, 0.94, 0.80) * hoverBoost * outAlpha;

        vec2 vd = vec2((sx - uVortexUv.x) * uAspect, syTop - uVortexUv.y);
        float aperture = exp(-dot(vd, vd) * mix(16.0, 2.2, smoothstep(0.18, 0.92, uPortalZoom)));
        float apertureStrength = smoothstep(0.22, 0.94, uPortalZoom) * aperture;
        float bloom = smoothstep(0.40, 0.96, uPortalZoom);
        vec3 bloomCol = mix(vec3(1.0, 0.956, 0.855), vec3(0.980, 0.965, 0.933), smoothstep(0.55, 1.0, uPortalZoom));
        float totalBloom = clamp(max(bloom * 0.84, apertureStrength * 0.96), 0.0, 1.0);
        outRgb = mix(outRgb, bloomCol * max(outAlpha, totalBloom), totalBloom);
        outAlpha = mix(outAlpha, 1.0, totalBloom * 0.78);

        outRgb *= uAlpha;
        outAlpha *= uAlpha;
        if (outAlpha <= 0.002) discard;
        gl_FragColor = vec4(clamp(outRgb, 0.0, 1.0), clamp(outAlpha, 0.0, 1.0));
      }
    `;

    const GLASS_VERT = `
      precision highp float;
      attribute vec3 aPos;
      attribute vec3 aNorm;
      attribute vec3 aTang;
      attribute vec2 aUv;
      attribute float aMask;

      uniform mat4 uProj;
      uniform float uTime;
      uniform float uMode;
      uniform vec2 uPointer;
      uniform float uPortalZoom;
      uniform vec2 uVortexCenter;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec3 vTangent;
      varying vec2 vUv;
      varying float vMask;
      varying vec2 vScreenUv;

      void main() {
        vec3 pos = aPos;
        float breathe = sin(aUv.x * 6.2831853 * 2.0 - uTime * 0.48 + uMode * 1.3) * 0.008;
        float sway = cos(aUv.x * 6.2831853 * 3.0 + uTime * 0.32) * 0.006;
        pos.y += breathe * aMask;
        pos.z += sway * aMask;

        vec2 pOff = uPointer - vec2(0.68, 0.44);
        pos.x += pOff.x * 0.028 * (pos.z + 0.35);
        pos.y -= pOff.y * 0.022 * (pos.z + 0.35);

        if (uPortalZoom > 0.0001) {
          float openFactor = pow(uPortalZoom, 1.42);
          vec2 rel = pos.xy - uVortexCenter;
          pos.xy = uVortexCenter + rel * (1.0 + openFactor * 2.60);
          pos.z += openFactor * 1.45;
        }

        vec4 clip = uProj * vec4(pos, 1.0);
        gl_Position = clip;
        vWorldPos = pos;
        vNormal = normalize(aNorm);
        vTangent = normalize(aTang);
        vUv = aUv;
        vMask = aMask;
        vScreenUv = (clip.xy / max(clip.w, 0.001)) * 0.5 + 0.5;
      }
    `;

    const GLASS_FRAG = `
      precision highp float;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec3 vTangent;
      varying vec2 vUv;
      varying float vMask;
      varying vec2 vScreenUv;

      uniform vec3 uCamPos;
      uniform float uTime;
      uniform float uAlpha;
      uniform float uMode;      // 0=primary torus, 1=secondary torus, 3=horizon swell, 4=foreground wave
      uniform float uSeed;
      uniform float uPassMode;  // 0=back interior wall, 1=front outer wall
      uniform float uCompact;
      uniform vec3 uHueBalance; // x=cyanWeight, y=violetWeight, z=amberWeight
      uniform vec3 uCloudSeed;
      uniform float uCloudDensity;
      uniform float uPortalZoom;
      uniform float uPortalHover;

      ${SKY_ENV_GLSL}

      void main() {
        vec3 N = normalize(vNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(uCamPos - vWorldPos);
        vec3 T = normalize(vTangent);

        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.5);
        float rimSharp = pow(1.0 - ndotv, 4.4);

        // Cross-section coordinate across the razor-thin twisted glass blade
        float uWrap = vUv.x * 6.2831853;
        float phi = vUv.y * 6.2831853;
        float s = cos(phi); // -1..1 across blade breadth (razor edges at |s| -> 1)
        float edgeFactor = pow(abs(s), 4.6);
        float lowFreq = sin(uWrap * 1.5 + sin(phi) * 1.2 + uSeed - uTime * 0.22) * 0.5 + 0.5;

        // Dual key lights: warm golden sun left-top, cool sky rim right-top
        vec3 L1 = normalize(vec3(-0.58, 0.72, 0.68));
        vec3 L2 = normalize(vec3(0.74, 0.48, 0.56));
        vec3 H1 = normalize(L1 + V);
        vec3 H2 = normalize(L2 + V);

        float ndoth1 = max(dot(N, H1), 0.0);
        float ndoth2 = max(dot(N, H2), 0.0);
        float spec1Broad = pow(ndoth1, 88.0);
        float spec1Sharp = pow(ndoth1, 260.0);
        float spec2Broad = pow(ndoth2, 64.0);
        float spec2Sharp = pow(ndoth2, 190.0);

        // Anisotropic sheen along the aerodynamic blade tangent
        float tdotH1 = dot(T, H1);
        float aniso = pow(sqrt(max(1.0 - tdotH1 * tdotH1, 0.0)), 22.0) * 0.30;

        // True RGB Chromatic Refraction through crystal-glass IOR dispersion
        vec3 Rr = refract(-V, N, 1.0 / 1.44);
        vec3 Rg = refract(-V, N, 1.0 / 1.51);
        vec3 Rb = refract(-V, N, 1.0 / 1.60);
        if (dot(Rr, Rr) < 0.001) Rr = reflect(-V, N);
        if (dot(Rg, Rg) < 0.001) Rg = reflect(-V, N);
        if (dot(Rb, Rb) < 0.001) Rb = reflect(-V, N);

        vec3 envRefl = sampleEnv(reflect(-V, N), vScreenUv, uCloudSeed, uCloudDensity, uTime);
        float refrR = sampleEnv(Rr, vScreenUv, uCloudSeed, uCloudDensity, uTime).r;
        float refrG = sampleEnv(Rg, vScreenUv, uCloudSeed, uCloudDensity, uTime).g;
        float refrB = sampleEnv(Rb, vScreenUv, uCloudSeed, uCloudDensity, uTime).b;
        vec3 chromaticRefr = vec3(refrR, refrG, refrB);

        // Spatial composition palette & safe left margin
        float sx = vScreenUv.x;
        float leftSafe = uCompact > 0.5
          ? smoothstep(0.01, 0.10, sx)
          : smoothstep(0.43, 0.51, sx);
        float colorZone = uCompact > 0.5
          ? smoothstep(0.20, 0.72, sx)
          : smoothstep(0.49, 0.76, sx);

        // Deep Midnight Ultramarine & Cosmic Indigo + Rich Burnished Amber-Gold Palette
        vec3 midnightUltramarine = vec3(0.020, 0.068, 0.225); // #051139 deep velvety ultramarine
        vec3 oxfordIndigo        = vec3(0.045, 0.145, 0.415); // #0B256A deep Oxford indigo
        vec3 royalCobalt         = vec3(0.105, 0.295, 0.695); // #1B4BB1 luminous royal cobalt window
        vec3 twilightViolet      = vec3(0.220, 0.200, 0.580); // #383394 cosmic twilight violet
        vec3 iceSpecular         = vec3(0.620, 0.773, 0.973); // #9EC5F8 razor-thin cool edge glint only
        vec3 burnishedBronze     = vec3(0.678, 0.408, 0.106); // #AD681B burnished amber-bronze
        vec3 warmGold            = vec3(0.875, 0.624, 0.243); // #DF9F3E rich warm amber-gold
        vec3 champagneGold       = vec3(0.953, 0.808, 0.510); // warm sunlit champagne
        vec3 incandWhiteGold     = vec3(1.000, 0.969, 0.863); // #FFF7DC incandescent white-gold fire
        vec3 stardustWhite       = vec3(1.000, 0.992, 0.961); // #FFFDF5 crisp stardust glint

        vec3 col = vec3(0.0);
        float alpha = 0.0;

        if (uMode < 2.5) {
          // Thin-film spectral interference concentrated along twisted curves & razor edges
          float filmPhase = (1.0 - ndotv) * 6.0 + vUv.x * 5.2 + sin(phi) * 1.55 + uSeed;
          float cobaltMix = clamp((0.5 + 0.5 * sin(filmPhase)) * uHueBalance.x, 0.0, 1.0);
          float violetMix = clamp((0.5 + 0.5 * cos(filmPhase * 1.18 + 0.85)) * uHueBalance.y, 0.0, 1.0);
          float amberMix  = clamp((0.5 + 0.5 * sin(filmPhase * 0.90 + 2.15)) * uHueBalance.z, 0.0, 1.0);

          float thickness = pow(clamp(1.0 - ndotv * 0.85, 0.0, 1.0), 1.35);
          float foldConcentration = clamp(fresnel * 1.35 + edgeFactor * 0.72 + thickness * 0.30, 0.0, 1.0);

          // Left-shoulder warm glass: sheer burnished amber-gold & bronze
          vec3 warmCenter = mix(chromaticRefr * vec3(1.03, 0.94, 0.78), mix(champagneGold, warmGold, 0.60 + 0.30 * amberMix), 0.68);
          vec3 warmBody   = mix(warmCenter, burnishedBronze, clamp(thickness * 0.70 + edgeFactor * 0.42, 0.0, 0.90));

          // Right-hand sweep: Beer-Lambert jewel cobalt-sapphire optical absorption grading to deep midnight ultramarine
          float bellyCurve = smoothstep(-0.30, 0.85, -s * 0.55 + (1.0 - ndotv) * 1.05 + sin(vUv.x * 6.2831853 + uSeed) * 0.24);
          vec3 absorption = exp(-vec3(2.8, 1.45, 0.28) * (0.45 + 1.45 * thickness + 0.75 * bellyCurve));
          vec3 coolCenter = mix(chromaticRefr * absorption * vec3(0.75, 0.92, 1.15), royalCobalt, 0.66);
          vec3 coolFold   = mix(oxfordIndigo, midnightUltramarine, clamp(thickness * 0.94 + bellyCurve * 0.62, 0.0, 1.0));
          float sapphireDepth = clamp(smoothstep(0.0, 0.58, thickness * 0.90 + bellyCurve * 0.62 + edgeFactor * 0.36) * (0.76 + 0.24 * colorZone), 0.0, 0.98);
          vec3 coolBody   = mix(coolCenter, coolFold, sapphireDepth);

          vec3 glassBody = mix(warmBody, coolBody, colorZone);

          // Thin-film twilight-violet & royal-cobalt bands across twisted folds
          vec3 iridHue = mix(royalCobalt, twilightViolet, violetMix * (0.55 + 0.45 * colorZone));
          iridHue = mix(iridHue, warmGold, (1.0 - colorZone) * 0.80 + amberMix * 0.14);
          glassBody = mix(glassBody, iridHue, foldConcentration * (0.38 + 0.24 * cobaltMix));

          // Deep midnight ultramarine edge/fold refraction along curved right-hand sweep
          float sapphireBand = smoothstep(0.05, 0.55, fresnel + bellyCurve * 0.36) * colorZone;
          glassBody = mix(glassBody, midnightUltramarine, sapphireBand * 0.74);

          // Smooth internal longitudinal optical flow striations along the twisted glass sheet
          float flowGrain = pow(0.5 + 0.5 * sin(s * 24.0 + sin(uWrap * 2.0 + uSeed) * 1.4), 3.0) * 0.55
                          + pow(0.5 + 0.5 * cos(s * 12.0 - uWrap * 1.0 + uSeed), 2.0) * 0.45;
          glassBody += mix(warmGold, iceSpecular, colorZone) * flowGrain * (0.05 + 0.12 * fresnel);

          // 4 ultra-fine longitudinal caustic threads — burnished amber & incandescent white-gold fire woven smoothly along outer/inner lanes
          float flow1 = sin(uWrap * 2.0 + uSeed - uTime * 0.24);
          float flow2 = cos(uWrap * 3.0 - uSeed * 1.3 + uTime * 0.20);
          float flow3 = sin(uWrap * 1.0 + uSeed * 0.7 - uTime * 0.16);
          float flow4 = cos(uWrap * 2.0 + uSeed * 1.9 + uTime * 0.22);

          float threadGold1 = exp(-pow((s - 0.76 - 0.08 * flow1) / 0.011, 2.0));
          float threadGold2 = exp(-pow((s + 0.74 + 0.08 * flow4) / 0.011, 2.0));
          float threadAmber = exp(-pow((s - 0.30 - 0.10 * flow2) / 0.015, 2.0));
          float threadViol  = exp(-pow((s + 0.32 + 0.12 * flow3) / 0.016, 2.0));

          float pulse1 = 0.66 + 0.34 * sin(uWrap * 3.0 + uSeed * 1.7 - uTime * 0.30);
          float pulse2 = 0.66 + 0.34 * cos(uWrap * 4.0 - uSeed * 1.1 + uTime * 0.25);
          float causticGold  = (threadGold1 * pulse1 + threadGold2 * 0.90 * pulse2);
          float causticAmber = threadAmber * pulse2;
          float causticViol  = threadViol * (0.50 + 0.50 * (0.5 + 0.5 * flow1));

          // Embedded warm golden-white cosmic stardust glints inside the dark ultramarine folds
          vec2 dustGrid = vec2(vUv.x * 58.0 + uSeed * 2.3, s * 12.0);
          vec2 dustCell = floor(dustGrid);
          vec2 dustLocal = fract(dustGrid) - 0.5;
          float dustRnd = hash21(dustCell + vec2(uSeed * 3.1, uMode * 7.7));
          float dustMask = step(0.81, dustRnd);
          float dustDist = length(dustLocal * vec2(1.35, 1.0));
          float dustSparkle = exp(-dustDist * dustDist * 44.0) * dustMask * (0.62 + 0.38 * sin(uTime * 1.8 + dustRnd * 24.0));

          // Restrained sky Fresnel reflection (preserves deep sapphire saturation without chalky wash)
          glassBody = mix(glassBody, envRefl * mix(vec3(0.95, 0.92, 0.86), vec3(0.58, 0.76, 1.0), colorZone), fresnel * 0.09);

          // Gold-in-Sapphire interplay: incandescent white-gold & burnished amber fire inside glass sheet
          float hoverLuma = 1.0 + 0.20 * uPortalHover;
          glassBody += mix(warmGold, incandWhiteGold, 0.68) * causticGold * (1.42 + 0.45 * lowFreq) * hoverLuma;
          glassBody += mix(burnishedBronze, warmGold, 0.72) * causticAmber * (0.94 + 0.52 * colorZone) * hoverLuma;
          glassBody += mix(twilightViolet, warmGold, 1.0 - colorZone) * causticViol * 0.46;
          glassBody += mix(warmGold, stardustWhite, 0.74) * dustSparkle * (1.12 + 0.70 * foldConcentration) * leftSafe;

          // Razor-sharp aerodynamic white-gold blade edges + restrained ice-blue grazing catchlight
          float causticCrest = pow(clamp(0.5 + 0.5 * sin(uWrap * 2.0 + uSeed * 1.3), 0.0, 1.0), 2.0);
          float edgeMask = clamp(fresnel * 0.85 + edgeFactor * 0.95, 0.0, 1.0);
          glassBody += mix(burnishedBronze, warmGold, 0.72) * edgeFactor * (0.60 + 0.40 * fresnel) * 0.96;
          glassBody += incandWhiteGold * (
            spec1Broad * 0.12 +
            spec1Sharp * 1.90 * edgeMask +
            rimSharp * (1.40 + 0.62 * causticCrest) * (1.0 + 0.16 * uPortalHover) +
            edgeFactor * (0.44 + 0.95 * rimSharp) +
            aniso * 0.48
          );
          glassBody += iceSpecular * (spec2Sharp * 0.78 * edgeMask + pow(1.0 - ndotv, 6.5) * 0.38) * colorZone;

          if (uPortalZoom > 0.001) {
            float portalFade = smoothstep(0.45, 0.96, uPortalZoom);
            glassBody = mix(glassBody, vec3(0.992, 0.973, 0.914), portalFade * 0.85);
            leftSafe = mix(leftSafe, 1.0, smoothstep(0.08, 0.55, uPortalZoom));
          }

          // Translucent broadside optical windows letting sunlit clouds through; rich jewel cobalt/ultramarine density on folds & blade edges
          float baseOpacity = mix(0.24, 0.68, colorZone * (0.40 + 0.60 * sapphireDepth)) * (0.76 + 0.24 * (1.0 - ndotv));
          float edgeOpacity = 0.56 * fresnel + 0.44 * edgeFactor * (0.52 + 0.48 * fresnel) + 0.42 * rimSharp;
          float causticAlpha = causticGold * 0.28 + causticAmber * 0.20 + causticViol * 0.12 + spec1Sharp * 0.32 * edgeMask + dustSparkle * 0.26;
          alpha = clamp(baseOpacity + edgeOpacity + causticAlpha, 0.0, 0.95);

          if (uMode > 0.5) {
            // Secondary counter-weaving twisted glass blade: warm amber-gold into deep Oxford indigo
            alpha *= 0.88;
            glassBody = mix(glassBody, mix(warmGold, oxfordIndigo, colorZone * 0.82), 0.18);
          }

          if (uPassMode < 0.5) {
            // Back interior face: translucent double-wall refractive transmission
            alpha *= 0.36;
            glassBody = mix(glassBody, chromaticRefr * mix(vec3(0.98, 0.86, 0.62), vec3(0.30, 0.50, 0.92), colorZone), 0.24);
          }

          alpha *= leftSafe;
          col = glassBody;
        } else if (uMode < 3.5) {
          // Mode 3: Subtle warm amber-to-indigo horizon glass shimmer
          vec3 swellTint = mix(warmGold, oxfordIndigo, smoothstep(0.25, 0.88, vUv.x) * 0.56);
          vec3 body = mix(chromaticRefr, swellTint, 0.54);
          body = mix(body, envRefl, fresnel * 0.25);
          body += incandWhiteGold * (spec1Broad * 0.20 + spec1Sharp * 1.15 + rimSharp * 0.95);
          alpha = clamp((0.08 + 0.36 * fresnel + 0.28 * rimSharp) * leftSafe, 0.0, 0.54);
          col = body;
        } else {
          // Mode 4: Crisp, Low-Profile Foreground Glass Wave (#hero-foreground-canvas)
          // Sleek midnight-indigo (#07153B) & burnished-amber (#D99436) refraction crowned by a razor-sharp #FFF9E6 white-gold rim
          vec3 fgMidnight     = vec3(0.027, 0.082, 0.231); // #07153B
          vec3 fgAmber        = vec3(0.851, 0.580, 0.212); // #D99436
          vec3 fgRimWhiteGold = vec3(1.000, 0.976, 0.902); // #FFF9E6

          float yFromTop = clamp((vUv.y + 1.0) * 0.5, 0.0, 1.0); // 0 = top crest edge, 1 = bottom edge
          float topFeather = smoothstep(0.0, 0.042, yFromTop);
          float rimCore = exp(-pow((yFromTop - 0.052) / 0.010, 2.0));
          float rimGold = exp(-pow((yFromTop - 0.088) / 0.034, 2.0));
          float innerGlow = exp(-pow((yFromTop - 0.28) / 0.16, 2.0));
          float horizMask = smoothstep(0.0, 0.11, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
          float crestPeak = smoothstep(0.18, 0.50, vUv.x) * (1.0 - smoothstep(0.62, 0.92, vUv.x));

          float flowWave = 0.5 + 0.5 * sin(vUv.x * 6.8 - uTime * 0.22 + uSeed);
          float streakFg1 = exp(-pow((yFromTop - 0.30 - 0.04 * sin(vUv.x * 7.5 + uSeed)) / 0.011, 2.0));
          float streakFg2 = exp(-pow((yFromTop - 0.48 - 0.035 * cos(vUv.x * 5.8 - uSeed)) / 0.014, 2.0));

          vec3 fgCore = mix(oxfordIndigo, fgMidnight, smoothstep(0.10, 0.72, yFromTop));
          fgCore = mix(fgCore, royalCobalt, innerGlow * 0.34);
          fgCore = mix(fgCore, twilightViolet, smoothstep(0.42, 0.90, vUv.x) * 0.34 * (0.55 + 0.45 * flowWave));
          fgCore = mix(fgCore, fgAmber, crestPeak * innerGlow * 0.85);

          fgCore += mix(fgAmber, fgRimWhiteGold, 0.58) * streakFg1 * 0.78;
          fgCore += mix(burnishedBronze, fgAmber, 0.68) * streakFg2 * 0.48;
          fgCore += fgAmber * rimGold * (0.72 + 0.45 * crestPeak);
          fgCore += fgRimWhiteGold * (rimCore * (1.45 + 0.65 * crestPeak) + spec1Sharp * 0.22);
          fgCore += iceSpecular * (rimCore * (1.0 - crestPeak * 0.68) * 0.22);

          float bodyAlpha = mix(0.50, 0.90, smoothstep(0.06, 0.78, yFromTop)) * topFeather;
          bodyAlpha += (rimCore * 0.45 + rimGold * 0.18 + streakFg1 * 0.14 + streakFg2 * 0.08) * topFeather;
          alpha = clamp(bodyAlpha * horizMask, 0.0, 0.94);
          col = fgCore;
        }

        float finalAlpha = clamp(alpha * vMask * uAlpha * (1.0 - smoothstep(0.68, 0.98, uPortalZoom)), 0.0, 1.0);
        if (finalAlpha <= 0.002) discard;

        gl_FragColor = vec4(clamp(col, 0.0, 1.0) * finalAlpha, finalAlpha);
      }
    `;

    const FILAMENT_VERT = `
      precision highp float;
      attribute vec3 aPos;
      attribute vec3 aColor;
      attribute float aSide;
      attribute float aAlpha;

      uniform mat4 uProj;
      uniform vec2 uPointer;
      uniform float uPortalZoom;
      uniform vec2 uVortexCenter;

      varying float vSide;
      varying float vAlpha;
      varying vec3 vColor;
      varying float vScreenX;

      void main() {
        vec3 pos = aPos;
        vec2 pOff = uPointer - vec2(0.68, 0.44);
        pos.x += pOff.x * 0.028 * (pos.z + 0.35);
        pos.y -= pOff.y * 0.022 * (pos.z + 0.35);

        if (uPortalZoom > 0.0001) {
          float openFactor = pow(uPortalZoom, 1.42);
          vec2 rel = pos.xy - uVortexCenter;
          pos.xy = uVortexCenter + rel * (1.0 + openFactor * 2.60);
          pos.z += openFactor * 1.45;
        }

        vec4 clip = uProj * vec4(pos, 1.0);
        gl_Position = clip;
        vSide = aSide;
        vAlpha = aAlpha;
        vColor = aColor;
        vScreenX = (clip.x / max(clip.w, 0.001)) * 0.5 + 0.5;
      }
    `;

    const FILAMENT_FRAG = `
      precision highp float;
      varying float vSide;
      varying float vAlpha;
      varying vec3 vColor;
      varying float vScreenX;

      uniform float uAlpha;
      uniform float uCompact;

      void main() {
        float dist = abs(vSide);
        float profile = exp(-dist * dist * 4.2);
        float core = exp(-dist * dist * 16.0);
        float safe = uCompact > 0.5
          ? smoothstep(0.02, 0.12, vScreenX)
          : smoothstep(0.45, 0.51, vScreenX);

        float a = clamp(vAlpha * profile * safe * uAlpha, 0.0, 1.0);
        if (a <= 0.002) discard;

        vec3 col = mix(vColor, vec3(1.0, 0.96, 0.86), core * 0.42);
        gl_FragColor = vec4(col * a, a);
      }
    `;

    const SPHERE_VERT = `
      precision highp float;
      attribute vec3 aCenter;
      attribute vec2 aQuad;
      attribute float aRadiusPx;
      attribute float aAlpha;

      uniform mat4 uProj;
      uniform vec2 uViewport;
      uniform vec2 uPointer;
      uniform float uPortalZoom;
      uniform vec2 uVortexCenter;

      varying vec2 vQuad;
      varying float vAlpha;
      varying float vScreenX;
      varying vec2 vScreenUv;

      void main() {
        vec3 pos = aCenter;
        vec2 pOff = uPointer - vec2(0.68, 0.44);
        pos.x += pOff.x * 0.028 * (pos.z + 0.35);
        pos.y -= pOff.y * 0.022 * (pos.z + 0.35);

        if (uPortalZoom > 0.0001) {
          float openFactor = pow(uPortalZoom, 1.42);
          vec2 rel = pos.xy - uVortexCenter;
          pos.xy = uVortexCenter + rel * (1.0 + openFactor * 2.60);
          pos.z += openFactor * 1.45;
        }

        vec4 clip = uProj * vec4(pos, 1.0);
        vec2 ndcOffset = aQuad * vec2(aRadiusPx * 2.0 / max(uViewport.x, 1.0), aRadiusPx * 2.0 / max(uViewport.y, 1.0));
        clip.xy += ndcOffset * clip.w;
        gl_Position = clip;

        vQuad = aQuad;
        vAlpha = aAlpha;
        vScreenUv = (clip.xy / max(clip.w, 0.001)) * 0.5 + 0.5;
        vScreenX = vScreenUv.x;
      }
    `;

    const SPHERE_FRAG = `
      precision highp float;
      varying vec2 vQuad;
      varying float vAlpha;
      varying float vScreenX;
      varying vec2 vScreenUv;

      uniform float uAlpha;
      uniform float uCompact;
      uniform float uTime;
      uniform vec3 uCloudSeed;
      uniform float uCloudDensity;

      ${SKY_ENV_GLSL}

      void main() {
        float r = length(vQuad);
        if (r > 1.35) discard;

        float safe = uCompact > 0.5
          ? smoothstep(0.02, 0.12, vScreenX)
          : smoothstep(0.45, 0.50, vScreenX);

        // Subtle warm golden ambient halo around the solid metallic sphere
        if (r > 1.0) {
          float halo = exp(-pow((r - 0.98) / 0.20, 2.0)) * 0.24;
          float ha = clamp(halo * vAlpha * safe * uAlpha, 0.0, 1.0);
          if (ha <= 0.002) discard;
          vec3 haloCol = vec3(0.95, 0.78, 0.42);
          gl_FragColor = vec4(haloCol * ha, ha);
          return;
        }

        // Exact analytic 3D sphere surface normal
        float edge = 1.0 - smoothstep(0.91, 1.0, r);
        float nz = sqrt(max(0.0, 1.0 - r * r));
        vec3 N = normalize(vec3(vQuad.x, vQuad.y, nz));
        vec3 V = vec3(0.0, 0.0, 1.0);

        vec3 L1 = normalize(vec3(-0.48, 0.64, 0.72));
        vec3 L2 = normalize(vec3(0.70, 0.35, 0.42));
        vec3 H1 = normalize(L1 + V);

        float ndotl = dot(N, L1);
        float diff = clamp(ndotl * 0.5 + 0.5, 0.0, 1.0);
        float ndotv = clamp(N.z, 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.4);

        // Brushed/burnished metallic gold shading: dark bronze shadow -> rich gold -> warm amber bounce
        vec3 darkBronze = vec3(0.24, 0.14, 0.03);
        vec3 richGold   = vec3(0.84, 0.61, 0.22);
        vec3 brightGold = vec3(0.96, 0.80, 0.45);
        vec3 baseMetal = mix(darkBronze, richGold, smoothstep(0.08, 0.66, diff));
        baseMetal = mix(baseMetal, brightGold, smoothstep(0.62, 0.98, diff));

        // Sky reflection tint on upper-right grazing rim + warm amber bounce on lower-left
        vec3 envRef = sampleEnv(reflect(-V, N), vScreenUv, uCloudSeed, uCloudDensity, uTime);
        float skyRim = smoothstep(-0.1, 0.7, N.x * 0.6 + N.y * 0.7) * fresnel;
        float amberBounce = smoothstep(-0.2, 0.7, -N.x * 0.5 - N.y * 0.8) * (0.35 + 0.45 * fresnel);

        baseMetal = mix(baseMetal, envRef * vec3(0.75, 0.90, 1.05), skyRim * 0.46);
        baseMetal += vec3(0.92, 0.70, 0.30) * amberBounce * 0.36;

        // Broad warm-gold specular + crisp white-gold pinpoint highlight
        float specBroad = pow(max(dot(N, H1), 0.0), 20.0);
        float specPin   = pow(max(dot(N, H1), 0.0), 110.0);
        float rimCatch  = pow(max(dot(N, L2), 0.0), 4.0) * fresnel * 0.35;

        vec3 col = baseMetal
          + vec3(0.98, 0.86, 0.52) * specBroad * 0.55
          + vec3(1.00, 0.99, 0.95) * specPin * 1.15
          + vec3(0.70, 0.88, 1.00) * rimCatch;

        float a = clamp(edge * vAlpha * safe * uAlpha, 0.0, 1.0);
        if (a <= 0.002) discard;
        gl_FragColor = vec4(clamp(col * a, 0.0, 1.0), a);
      }
    `;

    const PARTICLE_VERT = `
      precision highp float;
      attribute vec3 aPos;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      attribute float aKind; // 0=soft bokeh orb, 1=4-point diffraction star glint

      uniform mat4 uProj;
      uniform float uDpr;
      uniform vec2 uPointer;
      uniform float uPortalZoom;
      uniform vec2 uVortexCenter;

      varying vec3 vColor;
      varying float vAlpha;
      varying float vKind;
      varying float vPhase;
      varying float vScreenX;

      void main() {
        vec3 pos = aPos;
        vec2 pOff = uPointer - vec2(0.68, 0.44);
        pos.x += pOff.x * 0.028 * (pos.z + 0.35);
        pos.y -= pOff.y * 0.022 * (pos.z + 0.35);

        if (uPortalZoom > 0.0001) {
          float openFactor = pow(uPortalZoom, 1.42);
          vec2 rel = pos.xy - uVortexCenter;
          pos.xy = uVortexCenter + rel * (1.0 + openFactor * 2.60);
          pos.z += openFactor * 1.45;
        }

        vec4 clip = uProj * vec4(pos, 1.0);
        gl_Position = clip;
        gl_PointSize = clamp(aSize * uDpr, 1.0, 96.0);

        vColor = aColor;
        vAlpha = aAlpha;
        vKind = aKind;
        vPhase = aPos.x * 13.7 + aPos.y * 9.3;
        vScreenX = (clip.x / max(clip.w, 0.001)) * 0.5 + 0.5;
      }
    `;

    const PARTICLE_FRAG = `
      precision highp float;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vKind;
      varying float vPhase;
      varying float vScreenX;

      uniform float uTime;
      uniform float uAlpha;
      uniform float uSafeLeft;
      uniform float uCompact;

      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r = length(uv);
        if (r > 1.0) discard;

        float safe = uSafeLeft > 0.5
          ? (uCompact > 0.5 ? smoothstep(0.02, 0.12, vScreenX) : smoothstep(0.45, 0.52, vScreenX))
          : 1.0;

        float twinkle = 0.80 + 0.20 * sin(uTime * 1.25 + vPhase);

        if (vKind > 1.5) {
          // Crisp golden stardust sparkle
          float radialMask = 1.0 - smoothstep(0.55, 1.0, r);
          float core = exp(-r * r * 30.0);
          float halo = exp(-r * r * 6.5) * 0.45;
          float intensity = (core + halo) * radialMask;
          vec3 col = mix(vColor, vec3(1.0, 0.992, 0.961), clamp(core * 1.15, 0.0, 1.0));
          float a = intensity * vAlpha * twinkle * safe * uAlpha;
          gl_FragColor = vec4(col * a, 0.0);
          return;
        }

        if (vKind > 0.5) {
          // 4-point diffraction star glint on glass fold crest with smooth circular envelope
          float radialMask = 1.0 - smoothstep(0.62, 1.0, r);
          float core = exp(-r * r * 38.0);
          float halo = exp(-r * r * 9.0) * 0.38;
          float spikeH = exp(-abs(uv.y) * 20.0) * exp(-abs(uv.x) * 4.2);
          float spikeV = exp(-abs(uv.x) * 20.0) * exp(-abs(uv.y) * 4.2);
          float star = clamp((core + halo + (spikeH + spikeV) * 0.88) * radialMask, 0.0, 1.45);
          vec3 col = mix(vColor, vec3(1.0, 0.992, 0.961), clamp(core + (spikeH + spikeV) * 0.55, 0.0, 1.0));
          float a = star * vAlpha * twinkle * safe * uAlpha;
          gl_FragColor = vec4(col * a, 0.0);
          return;
        }

        // Soft out-of-focus bokeh orb (foreground lens blur)
        float disc = 1.0 - smoothstep(0.50, 1.0, r);
        float apertureRim = exp(-pow((r - 0.78) / 0.16, 2.0)) * 0.35;
        float glow = exp(-r * r * 2.2) * 0.42;
        float intensity = disc * 0.52 + apertureRim + glow;
        float a = intensity * vAlpha * twinkle * safe * uAlpha;
        gl_FragColor = vec4(vColor * a, 0.0);
      }
    `;

    /* ----------------------------------------------------------------------
       WebGL Shader Compilation & Geometry Builders
       ---------------------------------------------------------------------- */
    function compileShader(gl, type, source) {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
        console.error('WebGL shader compilation error:', log);
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    }

    function createProgram(gl, vsSrc, fsSrc) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return null;
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(prog) || 'Unknown program link error';
        console.error('WebGL program link error:', log);
        gl.deleteProgram(prog);
        return null;
      }
      return prog;
    }

    function buildPerspectiveMatrix(fovYRad, aspect, near, far) {
      const f = 1 / Math.tan(fovYRad * 0.5);
      const nf = 1 / (near - far);
      return new Float32Array([
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, 2 * far * near * nf, 0,
      ]);
    }

    function translateMat4(proj, tx, ty, tz) {
      const out = new Float32Array(proj);
      out[12] = proj[0] * tx + proj[4] * ty + proj[8] * tz + proj[12];
      out[13] = proj[1] * tx + proj[5] * ty + proj[9] * tz + proj[13];
      out[14] = proj[2] * tx + proj[6] * ty + proj[10] * tz + proj[14];
      out[15] = proj[3] * tx + proj[7] * ty + proj[11] * tz + proj[15];
      return out;
    }

    function evalTorusCenter(theta, cfg) {
      const {
        cx,
        cy,
        rx,
        ry,
        tilt,
        harm2X,
        harm2Y,
        harm2Phase,
        harm3Amp,
        harm3Phase,
        zDepth = 0.34,
        zOffset = 0,
      } = cfg;

      const x3 =
        Math.cos(theta) * rx +
        Math.sin(theta * 2) * (rx * harm2X) +
        Math.cos(theta * 3 + harm3Phase) * (rx * harm3Amp * 0.65);
      const y3 =
        Math.sin(theta) * ry +
        Math.cos(theta * 2 + harm2Phase) * (ry * harm2Y) +
        Math.sin(theta * 3 + harm3Phase) * (ry * harm3Amp);
      const z3 = (Math.sin(theta + 0.55) * 0.78 + Math.cos(theta * 2) * 0.24) * zDepth + zOffset;

      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      return [
        cx + x3 * cosT - y3 * sinT,
        cy + x3 * sinT + y3 * cosT,
        z3,
      ];
    }

    /**
     * Evaluates a smooth cubic Catmull-Rom 3D spline over control points `ctrlPts`
     * for parameter `t` in [0, 1], using phantom endpoint extrapolation for C1 tangents.
     */
    function evalCatmullRom3(ctrlPts, t) {
      const n = ctrlPts.length;
      if (n < 2) return ctrlPts[0] ? ctrlPts[0].slice() : [0, 0, 0];
      const clampedT = clamp01(t);
      const segs = n - 1;
      const scaled = clampedT * segs;
      const idx = Math.min(Math.floor(scaled), segs - 1);
      const s = scaled - idx;
      const s2 = s * s;
      const s3 = s2 * s;

      const p1 = ctrlPts[idx];
      const p2 = ctrlPts[idx + 1];
      const p0 = idx > 0
        ? ctrlPts[idx - 1]
        : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1], 2 * p1[2] - p2[2]];
      const p3 = idx + 2 < n
        ? ctrlPts[idx + 2]
        : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1], 2 * p2[2] - p1[2]];

      return [
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * s + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * s2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * s3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * s + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * s2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * s3),
        0.5 * ((2 * p1[2]) + (-p0[2] + p2[2]) * s + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * s2 + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * s3),
      ];
    }

    /**
     * Evaluates an asymmetric, strictly convex tilted vortex loop in normalized screen space
     * mapped into 3D world space — guaranteeing monumental, kink-free arcs.
     */
    function evalMonumentalLoop(theta, cfg, toWorldX, toWorldY) {
      const {
        cx,
        cy,
        rx,
        ry,
        asymY = 0.22,
        tilt = 0.0,
        harm2X = 0.0,
        harm2Y = 0.0,
        harm2Phase = 0.0,
        zDepth = 0.34,
        zPhase = 0.55,
        zOffset = 0.0,
      } = cfg;

      const scaleY = 1.0 + asymY * Math.cos(theta);
      const lx = rx * Math.cos(theta) + rx * harm2X * Math.sin(theta * 2 + harm2Phase);
      const ly = ry * Math.sin(theta) * scaleY + ry * harm2Y * Math.cos(theta * 2 + harm2Phase);

      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      const nx = cx + lx * cosT - ly * sinT;
      const ny = cy + lx * sinT + ly * cosT;
      const wz = (Math.sin(theta + zPhase) * 0.78 + Math.cos(theta * 2 + zPhase) * 0.22) * zDepth + zOffset;

      return [toWorldX(nx), toWorldY(ny), wz];
    }

    /**
     * Builds a true closed or boundless-open volumetric 3D sculpted crystal-glass
     * aerodynamic blade mesh using a torsion-free parallel-transport (Bishop) frame
     * with smooth Möbius roll, billowing breadth, and razor-edged cambered foil profile.
     */
    function buildVolumetricRibbonMesh(gl, cfg) {
      const {
        uSteps = 180,
        vSteps = 28,
        closed = true,
        openBoundless = false,
        uStart = 0,
        uEnd = 1,
        halfWidth = 0.24,
        halfThick = 0.005,
        camberRatio = 0.055,
        twistTurns = 2.0,
        twistPhase = 0.4,
        twistMod = 0.36,
        twistModPhase = 0.0,
        widthPhase = 0.0,
        widthModFn = null,
        sampleFn,
        maskFn = null,
      } = cfg;

      const uCount = uSteps + 1;
      const ringStride = vSteps + 1;

      const spinePts = new Array(uCount);
      const tangents = new Array(uCount);
      const masks = new Float32Array(uCount);
      const uVals = new Float32Array(uCount);
      const bishopN = new Array(uCount);
      const bishopB = new Array(uCount);

      const eps = 0.0025;
      for (let i = 0; i < uCount; i += 1) {
        const frac = i / uSteps;
        const u = closed ? frac : lerp(uStart, uEnd, frac);
        const theta = u * Math.PI * 2;
        const p = sampleFn(u, theta);
        const uNext = closed ? u + eps : Math.min(uEnd, u + eps);
        const uPrev = closed ? u - eps : Math.max(uStart, u - eps);
        const pNext = sampleFn(uNext, uNext * Math.PI * 2);
        const pPrev = sampleFn(uPrev, uPrev * Math.PI * 2);
        const [tx, ty, tz] = v3Norm(
          pNext[0] - pPrev[0],
          pNext[1] - pPrev[1],
          pNext[2] - pPrev[2]
        );
        spinePts[i] = p;
        tangents[i] = [tx, ty, tz];
        uVals[i] = u;
        const endFade = closed
          ? 1.0
          : openBoundless
            ? smoothstep(0.0, 0.045, frac) * smoothstep(0.0, 0.045, 1.0 - frac)
            : Math.pow(Math.sin(frac * Math.PI), 0.58);
        masks[i] = maskFn ? maskFn(u, frac) : (closed ? 1.0 : endFade);
      }

      // Parallel-transport frame (Bishop frame) along tangents
      const t0 = tangents[0];
      let [b0x, b0y, b0z] = v3Cross(t0[0], t0[1], t0[2], 0, 0, 1);
      if (Math.hypot(b0x, b0y, b0z) < 0.05) {
        [b0x, b0y, b0z] = v3Cross(t0[0], t0[1], t0[2], 0, 1, 0);
      }
      [b0x, b0y, b0z] = v3Norm(b0x, b0y, b0z);
      const [n0x, n0y, n0z] = v3Norm(...v3Cross(b0x, b0y, b0z, t0[0], t0[1], t0[2]));
      bishopB[0] = [b0x, b0y, b0z];
      bishopN[0] = [n0x, n0y, n0z];

      for (let i = 1; i < uCount; i += 1) {
        const prevT = tangents[i - 1];
        const curT = tangents[i];
        const prevN = bishopN[i - 1];
        const [ax, ay, az] = v3Cross(prevT[0], prevT[1], prevT[2], curT[0], curT[1], curT[2]);
        const sinA = Math.hypot(ax, ay, az);
        let nx;
        let ny;
        let nz;
        if (sinA < 1e-6) {
          [nx, ny, nz] = prevN;
        } else {
          const [kx, ky, kz] = [ax / sinA, ay / sinA, az / sinA];
          const cosA = clamp(prevT[0] * curT[0] + prevT[1] * curT[1] + prevT[2] * curT[2], -1, 1);
          const kDotV = kx * prevN[0] + ky * prevN[1] + kz * prevN[2];
          const [cx, cy, cz] = v3Cross(kx, ky, kz, prevN[0], prevN[1], prevN[2]);
          nx = prevN[0] * cosA + cx * sinA + kx * kDotV * (1 - cosA);
          ny = prevN[1] * cosA + cy * sinA + ky * kDotV * (1 - cosA);
          nz = prevN[2] * cosA + cz * sinA + kz * kDotV * (1 - cosA);
        }
        // Re-orthogonalize against curT
        const dotNT = nx * curT[0] + ny * curT[1] + nz * curT[2];
        [nx, ny, nz] = v3Norm(nx - curT[0] * dotNT, ny - curT[1] * dotNT, nz - curT[2] * dotNT);
        const [bx, by, bz] = v3Norm(...v3Cross(curT[0], curT[1], curT[2], nx, ny, nz));
        bishopN[i] = [nx, ny, nz];
        bishopB[i] = [bx, by, bz];
      }

      // Close loop holonomy smoothly if closed
      let holonomy = 0;
      if (closed) {
        const nEnd = bishopN[uSteps];
        const nStart = bishopN[0];
        const bStart = bishopB[0];
        const cosH = nEnd[0] * nStart[0] + nEnd[1] * nStart[1] + nEnd[2] * nStart[2];
        const sinH = nEnd[0] * bStart[0] + nEnd[1] * bStart[1] + nEnd[2] * bStart[2];
        holonomy = Math.atan2(sinH, cosH);
      }

      const positions = new Array(uCount);
      const centerPts = new Array(uCount);

      for (let i = 0; i < uCount; i += 1) {
        const frac = i / uSteps;
        const u = uVals[i];
        const theta = u * Math.PI * 2;
        const p = spinePts[i];
        const [tx, ty, tz] = tangents[i];
        const [bx0, by0, bz0] = bishopB[i];
        const [nx0, ny0, nz0] = bishopN[i];

        // Distribute holonomy + strictly periodic axial roll/twist along closed loops
        const twist = closed
          ? holonomy * frac +
            theta * twistTurns +
            twistPhase +
            twistMod * Math.sin(theta * 2 + twistModPhase)
          : holonomy * frac +
            frac * Math.PI * twistTurns +
            twistPhase +
            twistMod * Math.sin(frac * Math.PI * 2.0 + twistModPhase);
        const cosTw = Math.cos(twist);
        const sinTw = Math.sin(twist);

        const rx = bx0 * cosTw + nx0 * sinTw;
        const ry = by0 * cosTw + ny0 * sinTw;
        const rz = bz0 * cosTw + nz0 * sinTw;

        const mx = nx0 * cosTw - bx0 * sinTw;
        const my = ny0 * cosTw - by0 * sinTw;
        const mz = nz0 * cosTw - bz0 * sinTw;

        // Sweeping aerodynamic sheet breadth
        const widthMod = widthModFn
          ? widthModFn(u, frac)
          : closed
            ? 0.82 + 0.22 * Math.sin(theta * 2 + widthPhase) + 0.08 * Math.cos(theta + widthPhase * 0.7)
            : 0.78 + 0.28 * (0.5 + 0.5 * Math.sin(u * Math.PI * 2.0 + widthPhase));
        const endFade = (closed || openBoundless) ? 1.0 : Math.pow(Math.sin(frac * Math.PI), 0.58);
        const hw = halfWidth * widthMod * ((closed || openBoundless) ? 1.0 : 0.30 + 0.70 * endFade);
        const ht = halfThick * (0.78 + 0.22 * widthMod) * ((closed || openBoundless) ? 1.0 : 0.25 + 0.75 * endFade);

        centerPts[i] = {
          p,
          t: [tx, ty, tz],
          r: [rx, ry, rz],
          m: [mx, my, mz],
          hw,
          ht,
          u,
        };

        const ring = new Array(ringStride);
        for (let j = 0; j < ringStride; j += 1) {
          const phi = (j / vSteps) * Math.PI * 2;
          const cosP = Math.cos(phi);
          const sinP = Math.sin(phi);
          // Razor-thin cambered aerodynamic foil cross-section
          const rxOffset = cosP * hw;
          const camber = (1 - cosP * cosP) * hw * camberRatio;
          const mxOffset = sinP * (0.45 + 0.55 * sinP * sinP) * ht + camber;

          ring[j] = [
            p[0] + rx * rxOffset + mx * mxOffset,
            p[1] + ry * rxOffset + my * mxOffset,
            p[2] + rz * rxOffset + mz * mxOffset,
          ];
        }
        positions[i] = ring;
      }

      const verts = new Float32Array(uCount * ringStride * 12);
      for (let i = 0; i < uCount; i += 1) {
        const iPrev = closed ? (i - 1 + uSteps) % uSteps : Math.max(0, i - 1);
        const iNext = closed ? (i + 1) % uSteps : Math.min(uSteps, i + 1);
        const cp = centerPts[i];
        const t = tangents[i];
        const u = uVals[i];
        const msk = masks[i];

        for (let j = 0; j < ringStride; j += 1) {
          const jPrev = (j - 1 + vSteps) % vSteps;
          const jNext = (j + 1) % vSteps;
          const p = positions[i][j];
          const puPrev = positions[iPrev][j];
          const puNext = positions[iNext][j];
          const pvPrev = positions[i][jPrev];
          const pvNext = positions[i][jNext];

          const dPduX = puNext[0] - puPrev[0];
          const dPduY = puNext[1] - puPrev[1];
          const dPduZ = puNext[2] - puPrev[2];

          const dPdvX = pvNext[0] - pvPrev[0];
          const dPdvY = pvNext[1] - pvPrev[1];
          const dPdvZ = pvNext[2] - pvPrev[2];

          let [nx, ny, nz] = v3Norm(...v3Cross(dPduX, dPduY, dPduZ, dPdvX, dPdvY, dPdvZ));
          // Exact outward normal test independent of blade camber offset
          const phi = (j / vSteps) * Math.PI * 2;
          const cosP = Math.cos(phi);
          const sinP = Math.sin(phi);
          const outX = cp.r[0] * cosP * cp.ht + cp.m[0] * sinP * cp.hw;
          const outY = cp.r[1] * cosP * cp.ht + cp.m[1] * sinP * cp.hw;
          const outZ = cp.r[2] * cosP * cp.ht + cp.m[2] * sinP * cp.hw;
          if (nx * outX + ny * outY + nz * outZ < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }

          const off = (i * ringStride + j) * 12;
          verts[off] = p[0];
          verts[off + 1] = p[1];
          verts[off + 2] = p[2];
          verts[off + 3] = nx;
          verts[off + 4] = ny;
          verts[off + 5] = nz;
          verts[off + 6] = t[0];
          verts[off + 7] = t[1];
          verts[off + 8] = t[2];
          verts[off + 9] = u;
          verts[off + 10] = j / vSteps;
          verts[off + 11] = msk;
        }
      }

      const indices = new Uint16Array(uSteps * vSteps * 6);
      let ptr = 0;
      for (let i = 0; i < uSteps; i += 1) {
        for (let j = 0; j < vSteps; j += 1) {
          const a = i * ringStride + j;
          const b = (i + 1) * ringStride + j;
          const c = a + 1;
          const d = b + 1;
          indices[ptr++] = a;
          indices[ptr++] = b;
          indices[ptr++] = c;
          indices[ptr++] = c;
          indices[ptr++] = b;
          indices[ptr++] = d;
        }
      }

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

      return {
        vbo,
        ibo,
        indexCount: indices.length,
        centerPts,
      };
    }

    function buildFilamentStripBuffer(gl, strands) {
      let totalVerts = 0;
      for (let s = 0; s < strands.length; s += 1) {
        totalVerts += strands[s].pts.length * 2;
      }
      const data = new Float32Array(totalVerts * 8);
      const ranges = [];
      let vCursor = 0;

      for (let s = 0; s < strands.length; s += 1) {
        const strand = strands[s];
        const pts = strand.pts;
        const n = pts.length;
        if (n < 2) continue;
        const startVert = vCursor;

        for (let i = 0; i < n; i += 1) {
          const prev = pts[Math.max(0, i - 1)];
          const next = pts[Math.min(n - 1, i + 1)];
          let tx = next[0] - prev[0];
          let ty = next[1] - prev[1];
          const len = Math.hypot(tx, ty) || 1;
          tx /= len;
          ty /= len;

          const nx = -ty * strand.width;
          const ny = tx * strand.width;
          const p = pts[i];
          const endFade = strand.closed
            ? 1.0
            : Math.pow(Math.sin((i / (n - 1)) * Math.PI), 0.45);
          const a = strand.alpha * endFade;

          for (let side = -1; side <= 1; side += 2) {
            const off = vCursor * 8;
            data[off] = p[0] + nx * side;
            data[off + 1] = p[1] + ny * side;
            data[off + 2] = p[2];
            data[off + 3] = strand.color[0];
            data[off + 4] = strand.color[1];
            data[off + 5] = strand.color[2];
            data[off + 6] = side;
            data[off + 7] = a;
            vCursor += 1;
          }
        }
        ranges.push({ first: startVert, count: vCursor - startVert });
      }

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return { vbo, ranges };
    }

    function buildSphereQuadBuffer(gl, spheres) {
      // 6 vertices per sphere (2 triangles), each: center(3), quad(2), radiusPx(1), alpha(1) => 7 floats
      const quadCoords = [
        [-1.35, -1.35],
        [1.35, -1.35],
        [-1.35, 1.35],
        [-1.35, 1.35],
        [1.35, -1.35],
        [1.35, 1.35],
      ];
      const data = new Float32Array(spheres.length * 6 * 7);
      let cursor = 0;

      for (let i = 0; i < spheres.length; i += 1) {
        const sp = spheres[i];
        for (let k = 0; k < 6; k += 1) {
          const off = cursor * 7;
          data[off] = sp.pos[0];
          data[off + 1] = sp.pos[1];
          data[off + 2] = sp.pos[2];
          data[off + 3] = quadCoords[k][0];
          data[off + 4] = quadCoords[k][1];
          data[off + 5] = sp.radiusPx;
          data[off + 6] = sp.alpha;
          cursor += 1;
        }
      }

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return { vbo, vertCount: cursor };
    }

    function buildParticleBuffer(gl, particles) {
      const data = new Float32Array(particles.length * 9);
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const off = i * 9;
        data[off] = p.pos[0];
        data[off + 1] = p.pos[1];
        data[off + 2] = p.pos[2];
        data[off + 3] = p.color[0];
        data[off + 4] = p.color[1];
        data[off + 5] = p.color[2];
        data[off + 6] = p.size;
        data[off + 7] = p.alpha;
        data[off + 8] = p.kind;
      }
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return { vbo, count: particles.length };
    }

    /* ----------------------------------------------------------------------
       WebGL Back Sculpture Renderer (#hero-webgl-canvas)
       ---------------------------------------------------------------------- */
    function createWebGLBackEngine(targetCanvas) {
      if (!targetCanvas) return null;
      const glOpts = {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: 'low-power',
      };
      let gl = targetCanvas.getContext('webgl2', glOpts);
      let rendererTag = 'webgl2';
      if (!gl) {
        gl = targetCanvas.getContext('webgl', glOpts) || targetCanvas.getContext('experimental-webgl', glOpts);
        rendererTag = 'webgl';
      }
      if (!gl) return null;

      const skyProg = createProgram(gl, SKY_VERT, SKY_FRAG);
      const glassProg = createProgram(gl, GLASS_VERT, GLASS_FRAG);
      const filProg = createProgram(gl, FILAMENT_VERT, FILAMENT_FRAG);
      const sphereProg = createProgram(gl, SPHERE_VERT, SPHERE_FRAG);
      const partProg = createProgram(gl, PARTICLE_VERT, PARTICLE_FRAG);
      if (!skyProg || !glassProg || !filProg || !sphereProg || !partProg) return null;

      targetCanvas.dataset.renderer = rendererTag;

      targetCanvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
      });

      const skyQuadVbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, skyQuadVbo);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );

      const skyLoc = {
        aPos: gl.getAttribLocation(skyProg, 'aPos'),
        uCloudSeed: gl.getUniformLocation(skyProg, 'uCloudSeed'),
        uCloudDensity: gl.getUniformLocation(skyProg, 'uCloudDensity'),
        uTime: gl.getUniformLocation(skyProg, 'uTime'),
        uAlpha: gl.getUniformLocation(skyProg, 'uAlpha'),
        uCompact: gl.getUniformLocation(skyProg, 'uCompact'),
        uAspect: gl.getUniformLocation(skyProg, 'uAspect'),
        uPortalZoom: gl.getUniformLocation(skyProg, 'uPortalZoom'),
        uPortalHover: gl.getUniformLocation(skyProg, 'uPortalHover'),
        uVortexUv: gl.getUniformLocation(skyProg, 'uVortexUv'),
      };

      const glassLoc = {
        aPos: gl.getAttribLocation(glassProg, 'aPos'),
        aNorm: gl.getAttribLocation(glassProg, 'aNorm'),
        aTang: gl.getAttribLocation(glassProg, 'aTang'),
        aUv: gl.getAttribLocation(glassProg, 'aUv'),
        aMask: gl.getAttribLocation(glassProg, 'aMask'),
        uProj: gl.getUniformLocation(glassProg, 'uProj'),
        uTime: gl.getUniformLocation(glassProg, 'uTime'),
        uMode: gl.getUniformLocation(glassProg, 'uMode'),
        uPointer: gl.getUniformLocation(glassProg, 'uPointer'),
        uCamPos: gl.getUniformLocation(glassProg, 'uCamPos'),
        uAlpha: gl.getUniformLocation(glassProg, 'uAlpha'),
        uSeed: gl.getUniformLocation(glassProg, 'uSeed'),
        uPassMode: gl.getUniformLocation(glassProg, 'uPassMode'),
        uCompact: gl.getUniformLocation(glassProg, 'uCompact'),
        uHueBalance: gl.getUniformLocation(glassProg, 'uHueBalance'),
        uCloudSeed: gl.getUniformLocation(glassProg, 'uCloudSeed'),
        uCloudDensity: gl.getUniformLocation(glassProg, 'uCloudDensity'),
        uPortalZoom: gl.getUniformLocation(glassProg, 'uPortalZoom'),
        uPortalHover: gl.getUniformLocation(glassProg, 'uPortalHover'),
        uVortexCenter: gl.getUniformLocation(glassProg, 'uVortexCenter'),
      };

      const filLoc = {
        aPos: gl.getAttribLocation(filProg, 'aPos'),
        aColor: gl.getAttribLocation(filProg, 'aColor'),
        aSide: gl.getAttribLocation(filProg, 'aSide'),
        aAlpha: gl.getAttribLocation(filProg, 'aAlpha'),
        uProj: gl.getUniformLocation(filProg, 'uProj'),
        uPointer: gl.getUniformLocation(filProg, 'uPointer'),
        uAlpha: gl.getUniformLocation(filProg, 'uAlpha'),
        uCompact: gl.getUniformLocation(filProg, 'uCompact'),
        uPortalZoom: gl.getUniformLocation(filProg, 'uPortalZoom'),
        uVortexCenter: gl.getUniformLocation(filProg, 'uVortexCenter'),
      };

      const sphereLoc = {
        aCenter: gl.getAttribLocation(sphereProg, 'aCenter'),
        aQuad: gl.getAttribLocation(sphereProg, 'aQuad'),
        aRadiusPx: gl.getAttribLocation(sphereProg, 'aRadiusPx'),
        aAlpha: gl.getAttribLocation(sphereProg, 'aAlpha'),
        uProj: gl.getUniformLocation(sphereProg, 'uProj'),
        uViewport: gl.getUniformLocation(sphereProg, 'uViewport'),
        uPointer: gl.getUniformLocation(sphereProg, 'uPointer'),
        uAlpha: gl.getUniformLocation(sphereProg, 'uAlpha'),
        uCompact: gl.getUniformLocation(sphereProg, 'uCompact'),
        uTime: gl.getUniformLocation(sphereProg, 'uTime'),
        uCloudSeed: gl.getUniformLocation(sphereProg, 'uCloudSeed'),
        uCloudDensity: gl.getUniformLocation(sphereProg, 'uCloudDensity'),
        uPortalZoom: gl.getUniformLocation(sphereProg, 'uPortalZoom'),
        uVortexCenter: gl.getUniformLocation(sphereProg, 'uVortexCenter'),
      };

      const partLoc = {
        aPos: gl.getAttribLocation(partProg, 'aPos'),
        aColor: gl.getAttribLocation(partProg, 'aColor'),
        aSize: gl.getAttribLocation(partProg, 'aSize'),
        aAlpha: gl.getAttribLocation(partProg, 'aAlpha'),
        aKind: gl.getAttribLocation(partProg, 'aKind'),
        uProj: gl.getUniformLocation(partProg, 'uProj'),
        uTime: gl.getUniformLocation(partProg, 'uTime'),
        uDpr: gl.getUniformLocation(partProg, 'uDpr'),
        uPointer: gl.getUniformLocation(partProg, 'uPointer'),
        uAlpha: gl.getUniformLocation(partProg, 'uAlpha'),
        uSafeLeft: gl.getUniformLocation(partProg, 'uSafeLeft'),
        uCompact: gl.getUniformLocation(partProg, 'uCompact'),
        uPortalZoom: gl.getUniformLocation(partProg, 'uPortalZoom'),
        uVortexCenter: gl.getUniformLocation(partProg, 'uVortexCenter'),
      };

      const FOV = (34 * Math.PI) / 180;
      const CAM_Z = 3.8;
      const HALF_H = Math.tan(FOV * 0.5) * CAM_Z;

      let cssW = 1440;
      let cssH = 900;
      let suspended = false;
      let projMat = new Float32Array(16);
      let scene = null;

      function disposeScene() {
        if (!scene) return;
        [scene.priMesh, scene.secMesh].forEach((m) => {
          if (m) {
            gl.deleteBuffer(m.vbo);
            gl.deleteBuffer(m.ibo);
          }
        });
        if (scene.orbits) gl.deleteBuffer(scene.orbits.vbo);
        if (scene.spheres) gl.deleteBuffer(scene.spheres.vbo);
        if (scene.glints) gl.deleteBuffer(scene.glints.vbo);
        scene = null;
      }

      function buildScene(viewW, viewH) {
        disposeScene();
        cssW = Math.max(viewW, 1);
        cssH = Math.max(viewH, 1);
        const aspect = cssW / cssH;
        const halfW = HALF_H * aspect;
        const isCompact = cssW < 900;

        const toWorldX = (nx) => (nx * 2 - 1) * halfW;
        const toWorldY = (ny) => (1 - ny * 2) * HALF_H;
        const toScreenNorm = (wx, wy, wz) => {
          const zCam = CAM_Z - wz;
          const xNorm = (wx / (zCam * Math.tan(FOV * 0.5) * aspect)) * 0.5 + 0.5;
          const yNorm = 0.5 - (wy / (zCam * Math.tan(FOV * 0.5))) * 0.5;
          return [xNorm, yNorm];
        };

        const baseProj = buildPerspectiveMatrix(FOV, aspect, 0.2, 20);
        projMat = translateMat4(baseProj, 0, 0, -CAM_Z);

        // Ribbon 1: Primary Monumental Twisted Aerodynamic Glass Blade (elevated to frame portrait shoulders & upper-right sky)
        const priCfg = isCompact
          ? {
              cx: 0.52 + sessionProfile.priDriftX,
              cy: 0.65 + sessionProfile.priDriftY,
              rx: 0.40 * sessionProfile.priScaleX,
              ry: 0.148 * sessionProfile.priScaleY,
              asymY: 0.12,
              tilt: -0.14 + sessionProfile.priTiltOffset,
              harm2X: sessionProfile.priHarm2X * 0.7,
              harm2Y: sessionProfile.priHarm2Y * 0.7,
              harm2Phase: sessionProfile.priHarm2Phase,
              zDepth: 0.28,
              zPhase: 0.55,
            }
          : {
              cx: 0.725 + sessionProfile.priDriftX,
              cy: 0.485 + sessionProfile.priDriftY,
              rx: 0.244 * sessionProfile.priScaleX,
              ry: 0.235 * sessionProfile.priScaleY,
              asymY: 0.18,
              tilt: -0.18 + sessionProfile.priTiltOffset,
              harm2X: sessionProfile.priHarm2X,
              harm2Y: sessionProfile.priHarm2Y,
              harm2Phase: sessionProfile.priHarm2Phase,
              zDepth: 0.36,
              zPhase: 0.55,
            };

        const priMesh = buildVolumetricRibbonMesh(gl, {
          uSteps: isCompact ? 180 : 260,
          vSteps: isCompact ? 22 : 28,
          closed: true,
          halfWidth: isCompact ? 0.165 : 0.252,
          halfThick: isCompact ? 0.0042 : 0.0048,
          camberRatio: 0.055,
          twistTurns: sessionProfile.priTwistTurns,
          twistPhase: sessionProfile.priTwistPhase,
          twistMod: sessionProfile.priTwistMod,
          twistModPhase: sessionProfile.priTwistModPhase,
          widthPhase: sessionProfile.priWidthPhase,
          sampleFn: (_u, theta) => evalMonumentalLoop(theta, priCfg, toWorldX, toWorldY),
        });

        // Ribbon 2: Secondary Counter-Weaving Twisted Aerodynamic Glass Blade
        const secCfg = isCompact
          ? {
              cx: 0.50 + sessionProfile.secDriftX,
              cy: 0.67 + sessionProfile.secDriftY,
              rx: 0.35 * sessionProfile.secScaleX,
              ry: 0.124 * sessionProfile.secScaleY,
              asymY: 0.10,
              tilt: 0.16 + sessionProfile.secTiltOffset,
              harm2X: -sessionProfile.priHarm2X * 0.5,
              harm2Y: sessionProfile.priHarm2Y * 0.5,
              harm2Phase: sessionProfile.priHarm2Phase + 1.2,
              zDepth: -0.24,
              zPhase: 0.85,
            }
          : {
              cx: 0.730 + sessionProfile.secDriftX,
              cy: 0.495 + sessionProfile.secDriftY,
              rx: 0.222 * sessionProfile.secScaleX,
              ry: 0.194 * sessionProfile.secScaleY,
              asymY: 0.15,
              tilt: 0.20 + sessionProfile.secTiltOffset,
              harm2X: -sessionProfile.priHarm2X * 0.7,
              harm2Y: sessionProfile.priHarm2Y * 0.7,
              harm2Phase: sessionProfile.priHarm2Phase + 1.2,
              zDepth: -0.32,
              zPhase: 0.85,
            };

        const secMesh = buildVolumetricRibbonMesh(gl, {
          uSteps: isCompact ? 150 : 220,
          vSteps: isCompact ? 20 : 24,
          closed: true,
          halfWidth: isCompact ? 0.128 : 0.192,
          halfThick: isCompact ? 0.0034 : 0.0038,
          camberRatio: 0.045,
          twistTurns: sessionProfile.secTwistTurns,
          twistPhase: sessionProfile.secTwistPhase,
          twistMod: sessionProfile.secTwistMod,
          twistModPhase: sessionProfile.secTwistModPhase,
          widthPhase: sessionProfile.secWidthPhase,
          sampleFn: (_u, theta) => evalMonumentalLoop(theta, secCfg, toWorldX, toWorldY),
        });

        // 3 Sweeping Elliptical Gold Orbital Trajectories (x > 46% desktop) + 3D Metallic Gold Spheres
        const orbCx = toWorldX(isCompact ? 0.54 : 0.745);
        const orbCy = toWorldY(isCompact ? 0.63 : 0.405);
        const orbSpecs = [
          {
            rx: isCompact ? halfW * 0.74 : Math.min(halfW * 0.46, 0.85),
            ry: isCompact ? HALF_H * 0.24 : Math.min(HALF_H * 0.54, 0.64),
            rot: 0.25 - sessionProfile.orbitTiltOffset,
            color: [0.77, 0.58, 0.24], // #C5943E
            alpha: 0.62,
            width: 0.0023,
            nodes: [
              { angle: 1.38 + sessionProfile.orbitNodeOffsets[0], radiusPx: isCompact ? 6.5 : 8.5 },
              { angle: 3.45 + sessionProfile.orbitNodeOffsets[1], radiusPx: isCompact ? 6.0 : 7.5 },
            ],
          },
          {
            rx: isCompact ? halfW * 0.62 : Math.min(halfW * 0.39, 0.72),
            ry: isCompact ? HALF_H * 0.19 : Math.min(HALF_H * 0.43, 0.50),
            rot: -0.28 + sessionProfile.orbitTiltOffset * 0.8,
            color: [0.87, 0.72, 0.42], // #DFB86B
            alpha: 0.56,
            width: 0.0020,
            nodes: [
              { angle: 0.42 + sessionProfile.orbitNodeOffsets[2], radiusPx: isCompact ? 5.8 : 7.0 },
              { angle: 5.52 + sessionProfile.orbitNodeOffsets[3], radiusPx: isCompact ? 5.6 : 6.2 },
            ],
          },
          {
            rx: isCompact ? halfW * 0.80 : Math.min(halfW * 0.51, 0.92),
            ry: isCompact ? HALF_H * 0.27 : Math.min(HALF_H * 0.38, 0.45),
            rot: 0.44 - sessionProfile.orbitTiltOffset * 0.6,
            color: [0.78, 0.59, 0.26],
            alpha: 0.56,
            width: 0.0019,
            nodes: [
              { angle: 2.38 + sessionProfile.orbitNodeOffsets[4], radiusPx: isCompact ? 5.6 : 6.0 },
            ],
          },
        ];

        const orbitStrands = [];
        const sphereList = [];
        const headScreen = isCompact ? [0.50, 0.40] : [0.67, 0.29];

        orbSpecs.forEach((orb, orbIdx) => {
          const pts = [];
          const steps = 150;
          const cosR = Math.cos(orb.rot);
          const sinR = Math.sin(orb.rot);
          for (let i = 0; i <= steps; i += 1) {
            const th = (i / steps) * Math.PI * 2;
            const lx = Math.cos(th) * orb.rx;
            const ly = Math.sin(th) * orb.ry;
            pts.push([orbCx + lx * cosR - ly * sinR, orbCy + lx * sinR + ly * cosR, -0.04]);
          }
          orbitStrands.push({
            pts,
            closed: true,
            width: orb.width,
            color: orb.color,
            alpha: orb.alpha,
          });

          const maxNodes = isCompact ? 1 : orb.nodes.length;
          for (let ni = 0; ni < maxNodes; ni += 1) {
            const n = orb.nodes[ni];
            let angle = n.angle;
            // Ensure sphere stays strictly on right visual field (x > 0.48 desktop) & clear of portrait head/face
            for (let attempt = 0; attempt < 16; attempt += 1) {
              const lx = Math.cos(angle) * orb.rx;
              const ly = Math.sin(angle) * orb.ry;
              const wx = orbCx + lx * cosR - ly * sinR;
              const wy = orbCy + lx * sinR + ly * cosR;
              const wz = 0.08 + (orbIdx === 1 ? 0.04 : 0.0);
              const [snx, sny] = toScreenNorm(wx, wy, wz);
              const dxHead = (snx - headScreen[0]) / 0.11;
              const dyHead = (sny - headScreen[1]) / 0.18;
              const clearX = isCompact ? (snx > 0.08 && snx < 0.94) : (snx > 0.48 && snx < 0.96);
              const clearY = sny > 0.14 && sny < 0.86;
              if (clearX && clearY && (dxHead * dxHead + dyHead * dyHead) > 1.05) {
                sphereList.push({
                  pos: [wx, wy, wz],
                  radiusPx: n.radiusPx,
                  alpha: 0.98,
                });
                break;
              }
              angle += 0.34;
            }
          }
        });

        const orbits = buildFilamentStripBuffer(gl, orbitStrands);
        const spheres = buildSphereQuadBuffer(gl, sphereList);

        // Crisp 4-point caustic diffraction star glints + fine golden stardust sparkles
        const glintCandidates = [
          { mesh: priMesh, frac: 0.18, side: 0.92 },
          { mesh: priMesh, frac: 0.33, side: -0.86 },
          { mesh: priMesh, frac: 0.46, side: 0.90 },
          { mesh: priMesh, frac: 0.60, side: -0.88 },
          { mesh: priMesh, frac: 0.74, side: 0.92 },
          { mesh: priMesh, frac: 0.86, side: -0.84 },
          { mesh: secMesh, frac: 0.38, side: 0.88 },
          { mesh: secMesh, frac: 0.54, side: -0.90 },
          { mesh: secMesh, frac: 0.76, side: 0.88 },
        ];
        const glintList = [];
        glintCandidates.forEach((cand, idx) => {
          const pts = cand.mesh.centerPts;
          const baseIdx = Math.min(pts.length - 1, Math.floor(cand.frac * (pts.length - 1)));
          for (let step = 0; step < 12; step += 1) {
            const cIdx = Math.min(pts.length - 1, baseIdx + step * 3);
            const cp = pts[cIdx];
            const gx = cp.p[0] + cp.r[0] * cp.hw * cand.side;
            const gy = cp.p[1] + cp.r[1] * cp.hw * cand.side;
            const gz = cp.p[2] + cp.r[2] * cp.hw * cand.side + 0.05;
            const [snx, sny] = toScreenNorm(gx, gy, gz);
            const dxHead = (snx - headScreen[0]) / 0.115;
            const dyHead = (sny - headScreen[1]) / 0.185;
            const clearX = isCompact ? (snx > 0.08 && snx < 0.94) : (snx > 0.48 && snx < 0.96);
            const clearY = sny > 0.12 && sny < 0.88;
            if (clearX && clearY && (dxHead * dxHead + dyHead * dyHead) > 1.12) {
              glintList.push({
                pos: [gx, gy, gz],
                color: idx % 4 === 1 ? [0.74, 0.84, 0.99] : [1.0, 0.96, 0.82],
                size: isCompact ? 18 : (idx % 2 === 0 ? 28 : 22),
                alpha: 0.92,
                kind: 1,
              });
              break;
            }
          }
        });

        // Fine seeded golden stardust glints along twisting ribbon bodies
        const dustRng = mulberry32(sessionSeed ^ 0x9e3779b9);
        const dRand = (min, max) => min + (max - min) * dustRng();
        const dustMeshes = [priMesh, secMesh];
        const dustCount = isCompact ? 24 : 42;
        for (let i = 0; i < dustCount; i += 1) {
          const mesh = dustMeshes[i % 2];
          const pts = mesh.centerPts;
          const idx = Math.floor(dRand(0.08, 0.92) * (pts.length - 1));
          const cp = pts[idx];
          const side = dRand(-0.92, 0.92);
          const gx = cp.p[0] + cp.r[0] * cp.hw * side;
          const gy = cp.p[1] + cp.r[1] * cp.hw * side;
          const gz = cp.p[2] + cp.r[2] * cp.hw * side + 0.05;
          const [snx, sny] = toScreenNorm(gx, gy, gz);
          const dxHead = (snx - headScreen[0]) / 0.115;
          const dyHead = (sny - headScreen[1]) / 0.185;
          const clearX = isCompact ? (snx > 0.06 && snx < 0.96) : (snx > 0.47 && snx < 0.97);
          const clearY = sny > 0.08 && sny < 0.92;
          if (clearX && clearY && (dxHead * dxHead + dyHead * dyHead) > 1.12) {
            const isWarmAmber = dustRng() > 0.45;
            glintList.push({
              pos: [gx, gy, gz],
              color: isWarmAmber ? [0.95, 0.74, 0.36] : [1.0, 0.96, 0.82],
              size: dRand(4.5, 10.0),
              alpha: dRand(0.72, 0.98),
              kind: 2,
            });
          }
        }
        const glints = buildParticleBuffer(gl, glintList);

        scene = {
          aspect,
          isCompact,
          baseProj,
          vortexNormX: priCfg.cx,
          vortexNormY: priCfg.cy,
          vortexWorldX: toWorldX(priCfg.cx),
          vortexWorldY: toWorldY(priCfg.cy),
          priMesh,
          secMesh,
          orbits,
          spheres,
          glints,
        };
      }

      function disableAllAttrs() {
        for (let i = 0; i < 6; i += 1) {
          gl.disableVertexAttribArray(i);
        }
      }

      function drawSkyPass(heroAlpha) {
        gl.useProgram(skyProg);
        gl.uniform3f(
          skyLoc.uCloudSeed,
          sessionProfile.cloudOffsetX,
          sessionProfile.cloudOffsetY,
          sessionProfile.cloudAngle
        );
        gl.uniform1f(skyLoc.uCloudDensity, sessionProfile.cloudDensity);
        gl.uniform1f(skyLoc.uTime, time);
        gl.uniform1f(skyLoc.uAlpha, heroAlpha);
        gl.uniform1f(skyLoc.uCompact, scene.isCompact ? 1 : 0);
        gl.uniform1f(skyLoc.uAspect, scene.aspect);
        gl.uniform1f(skyLoc.uPortalZoom, portalProgress);
        gl.uniform1f(skyLoc.uPortalHover, portalHover);
        gl.uniform2f(skyLoc.uVortexUv, scene.vortexNormX, scene.vortexNormY);

        gl.bindBuffer(gl.ARRAY_BUFFER, skyQuadVbo);
        disableAllAttrs();
        if (skyLoc.aPos >= 0) {
          gl.enableVertexAttribArray(skyLoc.aPos);
          gl.vertexAttribPointer(skyLoc.aPos, 2, gl.FLOAT, false, 0, 0);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      function bindGlassAttrs(mesh) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
        const stride = 12 * 4;
        disableAllAttrs();
        if (glassLoc.aPos >= 0) {
          gl.enableVertexAttribArray(glassLoc.aPos);
          gl.vertexAttribPointer(glassLoc.aPos, 3, gl.FLOAT, false, stride, 0);
        }
        if (glassLoc.aNorm >= 0) {
          gl.enableVertexAttribArray(glassLoc.aNorm);
          gl.vertexAttribPointer(glassLoc.aNorm, 3, gl.FLOAT, false, stride, 12);
        }
        if (glassLoc.aTang >= 0) {
          gl.enableVertexAttribArray(glassLoc.aTang);
          gl.vertexAttribPointer(glassLoc.aTang, 3, gl.FLOAT, false, stride, 24);
        }
        if (glassLoc.aUv >= 0) {
          gl.enableVertexAttribArray(glassLoc.aUv);
          gl.vertexAttribPointer(glassLoc.aUv, 2, gl.FLOAT, false, stride, 36);
        }
        if (glassLoc.aMask >= 0) {
          gl.enableVertexAttribArray(glassLoc.aMask);
          gl.vertexAttribPointer(glassLoc.aMask, 1, gl.FLOAT, false, stride, 44);
        }
      }

      function drawGlassMesh(mesh, mode, passMode, alpha) {
        bindGlassAttrs(mesh);
        gl.uniform1f(glassLoc.uMode, mode);
        gl.uniform1f(glassLoc.uPassMode, passMode);
        gl.uniform1f(glassLoc.uAlpha, alpha);
        gl.drawElements(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_SHORT, 0);
      }

      function drawOrbits(orbitSet, activeProj, alpha) {
        gl.useProgram(filProg);
        gl.uniformMatrix4fv(filLoc.uProj, false, activeProj);
        gl.uniform2f(filLoc.uPointer, pointer.x, pointer.y);
        gl.uniform1f(filLoc.uAlpha, alpha);
        gl.uniform1f(filLoc.uCompact, scene.isCompact ? 1 : 0);
        gl.uniform1f(filLoc.uPortalZoom, portalProgress);
        gl.uniform2f(filLoc.uVortexCenter, scene.vortexWorldX, scene.vortexWorldY);

        gl.bindBuffer(gl.ARRAY_BUFFER, orbitSet.vbo);
        const stride = 8 * 4;
        disableAllAttrs();
        if (filLoc.aPos >= 0) {
          gl.enableVertexAttribArray(filLoc.aPos);
          gl.vertexAttribPointer(filLoc.aPos, 3, gl.FLOAT, false, stride, 0);
        }
        if (filLoc.aColor >= 0) {
          gl.enableVertexAttribArray(filLoc.aColor);
          gl.vertexAttribPointer(filLoc.aColor, 3, gl.FLOAT, false, stride, 12);
        }
        if (filLoc.aSide >= 0) {
          gl.enableVertexAttribArray(filLoc.aSide);
          gl.vertexAttribPointer(filLoc.aSide, 1, gl.FLOAT, false, stride, 24);
        }
        if (filLoc.aAlpha >= 0) {
          gl.enableVertexAttribArray(filLoc.aAlpha);
          gl.vertexAttribPointer(filLoc.aAlpha, 1, gl.FLOAT, false, stride, 28);
        }

        for (let i = 0; i < orbitSet.ranges.length; i += 1) {
          const r = orbitSet.ranges[i];
          gl.drawArrays(gl.TRIANGLE_STRIP, r.first, r.count);
        }
      }

      function drawSpheres(sphereSet, activeProj, alpha) {
        if (!sphereSet || !sphereSet.vertCount) return;
        gl.useProgram(sphereProg);
        gl.uniformMatrix4fv(sphereLoc.uProj, false, activeProj);
        gl.uniform2f(sphereLoc.uViewport, cssW, cssH);
        gl.uniform2f(sphereLoc.uPointer, pointer.x, pointer.y);
        gl.uniform1f(sphereLoc.uAlpha, alpha);
        gl.uniform1f(sphereLoc.uCompact, scene.isCompact ? 1 : 0);
        gl.uniform1f(sphereLoc.uTime, time);
        gl.uniform3f(
          sphereLoc.uCloudSeed,
          sessionProfile.cloudOffsetX,
          sessionProfile.cloudOffsetY,
          sessionProfile.cloudAngle
        );
        gl.uniform1f(sphereLoc.uCloudDensity, sessionProfile.cloudDensity);
        gl.uniform1f(sphereLoc.uPortalZoom, portalProgress);
        gl.uniform2f(sphereLoc.uVortexCenter, scene.vortexWorldX, scene.vortexWorldY);

        gl.bindBuffer(gl.ARRAY_BUFFER, sphereSet.vbo);
        const stride = 7 * 4;
        disableAllAttrs();
        if (sphereLoc.aCenter >= 0) {
          gl.enableVertexAttribArray(sphereLoc.aCenter);
          gl.vertexAttribPointer(sphereLoc.aCenter, 3, gl.FLOAT, false, stride, 0);
        }
        if (sphereLoc.aQuad >= 0) {
          gl.enableVertexAttribArray(sphereLoc.aQuad);
          gl.vertexAttribPointer(sphereLoc.aQuad, 2, gl.FLOAT, false, stride, 12);
        }
        if (sphereLoc.aRadiusPx >= 0) {
          gl.enableVertexAttribArray(sphereLoc.aRadiusPx);
          gl.vertexAttribPointer(sphereLoc.aRadiusPx, 1, gl.FLOAT, false, stride, 20);
        }
        if (sphereLoc.aAlpha >= 0) {
          gl.enableVertexAttribArray(sphereLoc.aAlpha);
          gl.vertexAttribPointer(sphereLoc.aAlpha, 1, gl.FLOAT, false, stride, 24);
        }

        gl.drawArrays(gl.TRIANGLES, 0, sphereSet.vertCount);
      }

      function drawGlints(partSet, activeProj, alpha) {
        if (!partSet || !partSet.count) return;
        gl.useProgram(partProg);
        gl.uniformMatrix4fv(partLoc.uProj, false, activeProj);
        gl.uniform1f(partLoc.uTime, time);
        gl.uniform1f(partLoc.uDpr, dprWebGL);
        gl.uniform2f(partLoc.uPointer, pointer.x, pointer.y);
        gl.uniform1f(partLoc.uAlpha, alpha);
        gl.uniform1f(partLoc.uSafeLeft, 1.0);
        gl.uniform1f(partLoc.uCompact, scene.isCompact ? 1 : 0);
        gl.uniform1f(partLoc.uPortalZoom, portalProgress);
        gl.uniform2f(partLoc.uVortexCenter, scene.vortexWorldX, scene.vortexWorldY);

        gl.bindBuffer(gl.ARRAY_BUFFER, partSet.vbo);
        const stride = 9 * 4;
        disableAllAttrs();
        if (partLoc.aPos >= 0) {
          gl.enableVertexAttribArray(partLoc.aPos);
          gl.vertexAttribPointer(partLoc.aPos, 3, gl.FLOAT, false, stride, 0);
        }
        if (partLoc.aColor >= 0) {
          gl.enableVertexAttribArray(partLoc.aColor);
          gl.vertexAttribPointer(partLoc.aColor, 3, gl.FLOAT, false, stride, 12);
        }
        if (partLoc.aSize >= 0) {
          gl.enableVertexAttribArray(partLoc.aSize);
          gl.vertexAttribPointer(partLoc.aSize, 1, gl.FLOAT, false, stride, 24);
        }
        if (partLoc.aAlpha >= 0) {
          gl.enableVertexAttribArray(partLoc.aAlpha);
          gl.vertexAttribPointer(partLoc.aAlpha, 1, gl.FLOAT, false, stride, 28);
        }
        if (partLoc.aKind >= 0) {
          gl.enableVertexAttribArray(partLoc.aKind);
          gl.vertexAttribPointer(partLoc.aKind, 1, gl.FLOAT, false, stride, 32);
        }

        gl.drawArrays(gl.POINTS, 0, partSet.count);
      }

      function resize(viewW, viewH, pixelRatio) {
        const wPx = Math.max(Math.round(viewW * pixelRatio), 1);
        const hPx = Math.max(Math.round(viewH * pixelRatio), 1);
        targetCanvas.width = wPx;
        targetCanvas.height = hPx;
        gl.viewport(0, 0, wPx, hPx);
        suspended = false;
        buildScene(viewW, viewH);
      }

      function suspend() {
        if (suspended) return;
        suspended = true;
        clear();
        targetCanvas.width = 1;
        targetCanvas.height = 1;
        gl.viewport(0, 0, 1, 1);
      }

      function resume(viewW, viewH, pixelRatio) {
        if (!suspended) return;
        suspended = false;
        const wPx = Math.max(Math.round(viewW * pixelRatio), 1);
        const hPx = Math.max(Math.round(viewH * pixelRatio), 1);
        if (targetCanvas.width !== wPx || targetCanvas.height !== hPx) {
          targetCanvas.width = wPx;
          targetCanvas.height = hPx;
        }
        gl.viewport(0, 0, wPx, hPx);
        if (!scene || Math.abs(cssW - viewW) > 1 || Math.abs(cssH - viewH) > 1) {
          buildScene(viewW, viewH);
        }
      }

      function clear() {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }

      function render(heroAlpha) {
        if (!scene || suspended) return;
        clear();
        if (heroAlpha <= 0.005) return;

        let activeProj = projMat;
        let camX = 0;
        let camY = 0;
        let camZ = CAM_Z;
        if (portalProgress > 0.0005) {
          const p = clamp01(portalProgress);
          const pXY = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          const pZoom = Math.pow(p, 2.4);
          camX = lerp(0, scene.vortexWorldX, pXY);
          camY = lerp(0, scene.vortexWorldY, pXY);
          camZ = lerp(CAM_Z, 0.24, pZoom);
          activeProj = translateMat4(scene.baseProj, -camX, -camY, -camZ);
        }

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

        // Pass 0: Procedural sunlit azure sky, cumulus wisps & champagne mist
        drawSkyPass(heroAlpha);

        // Pass 1: Crisp gold orbital trajectories
        drawOrbits(scene.orbits, activeProj, heroAlpha * 0.94 * (1 - smoothstep(0.65, 0.98, portalProgress)));

        // Pass 2: Volumetric 3D liquid-glass ribbons (two-pass back/front culling)
        gl.useProgram(glassProg);
        gl.uniformMatrix4fv(glassLoc.uProj, false, activeProj);
        gl.uniform1f(glassLoc.uTime, time);
        gl.uniform2f(glassLoc.uPointer, pointer.x, pointer.y);
        gl.uniform3f(glassLoc.uCamPos, camX, camY, camZ);
        gl.uniform1f(glassLoc.uSeed, sessionProfile.causticSeed);
        gl.uniform1f(glassLoc.uCompact, scene.isCompact ? 1 : 0);
        gl.uniform3f(
          glassLoc.uHueBalance,
          sessionProfile.hueCyanWeight,
          sessionProfile.hueVioletWeight,
          sessionProfile.hueAmberWeight
        );
        gl.uniform3f(
          glassLoc.uCloudSeed,
          sessionProfile.cloudOffsetX,
          sessionProfile.cloudOffsetY,
          sessionProfile.cloudAngle
        );
        gl.uniform1f(glassLoc.uCloudDensity, sessionProfile.cloudDensity);
        gl.uniform1f(glassLoc.uPortalZoom, portalProgress);
        gl.uniform1f(glassLoc.uPortalHover, portalHover);
        gl.uniform2f(glassLoc.uVortexCenter, scene.vortexWorldX, scene.vortexWorldY);

        // Secondary interwoven glass blade
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.FRONT);
        drawGlassMesh(scene.secMesh, 1.0, 0.0, heroAlpha * 0.85);
        gl.cullFace(gl.BACK);
        drawGlassMesh(scene.secMesh, 1.0, 1.0, heroAlpha * 0.92);

        // Primary sculpted 3D glass torus
        gl.cullFace(gl.FRONT);
        drawGlassMesh(scene.priMesh, 0.0, 0.0, heroAlpha);
        gl.cullFace(gl.BACK);
        drawGlassMesh(scene.priMesh, 0.0, 1.0, heroAlpha);
        gl.disable(gl.CULL_FACE);

        // Pass 3: Solid glossy 3D metallic gold spheres & subtle caustic star glints
        const particleFade = 1 - smoothstep(0.62, 0.96, portalProgress);
        drawSpheres(scene.spheres, activeProj, heroAlpha * particleFade);
        drawGlints(scene.glints, activeProj, heroAlpha * particleFade);
      }

      function dispose() {
        disposeScene();
        gl.deleteBuffer(skyQuadVbo);
        gl.deleteProgram(skyProg);
        gl.deleteProgram(glassProg);
        gl.deleteProgram(filProg);
        gl.deleteProgram(sphereProg);
        gl.deleteProgram(partProg);
      }

      return {
        resize,
        render,
        clear,
        suspend,
        resume,
        dispose,
      };
    }

    /* ----------------------------------------------------------------------
       Canvas 2D Foreground Low-Profile Glass Wave (#hero-foreground-canvas)
       Replaces second WebGL2 context while matching WebGL optical profile
       ---------------------------------------------------------------------- */
    function create2DForegroundEngine(targetCanvas) {
      if (!targetCanvas) return null;
      const fgCtx = targetCanvas.getContext('2d', { alpha: true });
      if (!fgCtx) return null;

      targetCanvas.dataset.renderer = '2d';

      const waveCache = document.createElement('canvas');
      const waveCtx = waveCache.getContext('2d', { alpha: true });
      let viewW = 1440;
      let bandH = 216;
      let fullHeroH = 900;
      let pixelRatio = 1.5;
      let suspended = false;
      let sparks = [];
      let glints = [];

      function heroYToBandY(nyHero) {
        const bandTopNorm = 1 - FG_BAND_FRAC;
        return ((nyHero - bandTopNorm) / FG_BAND_FRAC) * bandH;
      }

      function buildForegroundAssets(w, bh, pr, fh) {
        viewW = Math.max(w, 1);
        bandH = Math.max(bh, 1);
        fullHeroH = Math.max(fh || Math.round(bandH / FG_BAND_FRAC), 1);
        pixelRatio = pr;
        const isCompact = viewW < 900;

        const wPx = Math.max(Math.round(viewW * pixelRatio), 1);
        const hPx = Math.max(Math.round(bandH * pixelRatio), 1);
        targetCanvas.width = wPx;
        targetCanvas.height = hPx;
        fgCtx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

        waveCache.width = wPx;
        waveCache.height = hPx;
        waveCtx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        waveCtx.clearRect(0, 0, viewW, bandH);

        const uSteps = 120;
        const xStart = isCompact ? -0.02 : 0.03;
        const xEnd = isCompact ? 1.02 : 0.73;
        const peakU = (isCompact ? 0.45 : 0.49) + sessionProfile.fgCrestShift;
        const peakYNorm = isCompact
          ? 0.915
          : clamp(0.885 * sessionProfile.fgHeightScale, 0.870, 0.905);

        const crestPts = new Array(uSteps + 1);
        for (let i = 0; i <= uSteps; i += 1) {
          const u = i / uSteps;
          const sx = lerp(xStart, xEnd, u);
          let arch;
          if (u <= peakU) {
            const s = u / Math.max(peakU, 0.01);
            arch = Math.pow(Math.sin(s * Math.PI * 0.5), isCompact ? 1.30 : 1.45);
          } else {
            const s = (u - peakU) / Math.max(1 - peakU, 0.01);
            arch = Math.pow(Math.cos(s * Math.PI * 0.5), isCompact ? 1.30 : 1.35);
          }
          const ripple = Math.sin(u * Math.PI * 2.0 + sessionProfile.fgWavePhase) * 0.0028 * arch;
          const crestYNorm = lerp(1.015, peakYNorm, arch) + ripple;
          crestPts[i] = {
            u,
            sx,
            x: sx * viewW,
            y: heroYToBandY(crestYNorm),
            crestYNorm,
            arch,
          };
        }

        const x0 = xStart * viewW;
        const x1 = xEnd * viewW;
        const peakX = lerp(xStart, xEnd, peakU) * viewW;
        const peakY = heroYToBandY(peakYNorm);
        const spanW = x1 - x0;

        // 1. Filled midnight-indigo -> Oxford-indigo glass body with vertical refraction gradient
        waveCtx.save();
        waveCtx.beginPath();
        waveCtx.moveTo(crestPts[0].x, bandH + 12);
        for (let i = 0; i <= uSteps; i += 1) {
          waveCtx.lineTo(crestPts[i].x, crestPts[i].y);
        }
        waveCtx.lineTo(crestPts[uSteps].x, bandH + 12);
        waveCtx.closePath();

        const bodyVert = waveCtx.createLinearGradient(0, peakY, 0, bandH);
        bodyVert.addColorStop(0.0, 'rgba(15, 41, 102, 0.68)');   // #0F2966 Oxford indigo crest
        bodyVert.addColorStop(0.28, 'rgba(10, 29, 78, 0.84)');
        bodyVert.addColorStop(0.75, 'rgba(7, 21, 59, 0.92)');   // #07153B midnight indigo
        bodyVert.addColorStop(1.0, 'rgba(7, 21, 59, 0.95)');
        waveCtx.fillStyle = bodyVert;
        waveCtx.fill();

        // Clip interior optical glows & caustic threads to the wave silhouette
        waveCtx.clip();

        // Royal cobalt upper crest optical sheen
        const cobaltSheen = waveCtx.createRadialGradient(
          peakX - spanW * 0.14, peakY + bandH * 0.22, 4,
          peakX - spanW * 0.10, peakY + bandH * 0.25, spanW * 0.42
        );
        cobaltSheen.addColorStop(0, 'rgba(35, 79, 163, 0.42)');
        cobaltSheen.addColorStop(0.55, 'rgba(35, 79, 163, 0.18)');
        cobaltSheen.addColorStop(1, 'rgba(35, 79, 163, 0)');
        waveCtx.fillStyle = cobaltSheen;
        waveCtx.fillRect(x0, 0, spanW, bandH + 12);

        // Subtle twilight violet tint on the descending right wing
        const violetSheen = waveCtx.createRadialGradient(
          x0 + spanW * 0.72, peakY + bandH * 0.40, 4,
          x0 + spanW * 0.72, peakY + bandH * 0.40, spanW * 0.34
        );
        violetSheen.addColorStop(0, 'rgba(61, 52, 139, 0.34)');
        violetSheen.addColorStop(1, 'rgba(61, 52, 139, 0)');
        waveCtx.fillStyle = violetSheen;
        waveCtx.fillRect(x0, 0, spanW, bandH + 12);

        // Warm burnished-amber radiant core beneath the crest peak
        const amberCore = waveCtx.createRadialGradient(
          peakX, peakY + (bandH - peakY) * 0.26, 2,
          peakX, peakY + (bandH - peakY) * 0.30, spanW * 0.32
        );
        amberCore.addColorStop(0, 'rgba(217, 148, 54, 0.80)');   // #D99436
        amberCore.addColorStop(0.45, 'rgba(217, 148, 54, 0.38)');
        amberCore.addColorStop(1, 'rgba(217, 148, 54, 0)');
        waveCtx.fillStyle = amberCore;
        waveCtx.fillRect(x0, 0, spanW, bandH + 12);

        // 2 fine curved internal longitudinal caustic threads (streakFg1, streakFg2)
        const drawInternalStreak = (depthFrac, amp, freq, phaseMul, color1, color2, lineW) => {
          waveCtx.beginPath();
          for (let i = 0; i <= uSteps; i += 1) {
            const cp = crestPts[i];
            const spanDown = Math.max(bandH - cp.y, 12);
            const waveOff = Math.sin(cp.u * freq + sessionProfile.causticSeed * phaseMul) * amp;
            const sy = cp.y + spanDown * (depthFrac + waveOff);
            if (i === 0) waveCtx.moveTo(cp.x, sy);
            else waveCtx.lineTo(cp.x, sy);
          }
          const sg = waveCtx.createLinearGradient(x0, peakY, x1, bandH);
          sg.addColorStop(0.0, 'rgba(255, 249, 230, 0)');
          sg.addColorStop(0.22, color1);
          sg.addColorStop(0.50, color2);
          sg.addColorStop(0.78, color1);
          sg.addColorStop(1.0, 'rgba(255, 249, 230, 0)');
          waveCtx.strokeStyle = sg;
          waveCtx.lineWidth = lineW;
          waveCtx.stroke();
        };

        drawInternalStreak(
          0.26, 0.045, 7.5, 1.0,
          'rgba(217, 148, 54, 0.62)', 'rgba(255, 249, 230, 0.82)', 1.5
        );
        drawInternalStreak(
          0.46, 0.038, 5.8, -1.0,
          'rgba(173, 104, 27, 0.38)', 'rgba(217, 148, 54, 0.54)', 1.3
        );
        waveCtx.restore();

        // 2. Crisp warm amber-gold sub-rim + razor-sharp #FFF9E6 white-gold upper rim
        waveCtx.save();
        waveCtx.beginPath();
        for (let i = 0; i <= uSteps; i += 1) {
          const cp = crestPts[i];
          if (i === 0) waveCtx.moveTo(cp.x, cp.y + 1.5);
          else waveCtx.lineTo(cp.x, cp.y + 1.5);
        }
        const subRimGrad = waveCtx.createLinearGradient(x0, 0, x1, 0);
        subRimGrad.addColorStop(0.0, 'rgba(217, 148, 54, 0)');
        subRimGrad.addColorStop(0.20, 'rgba(217, 148, 54, 0.45)');
        subRimGrad.addColorStop(0.50, 'rgba(223, 159, 62, 0.78)');
        subRimGrad.addColorStop(0.80, 'rgba(217, 148, 54, 0.42)');
        subRimGrad.addColorStop(1.0, 'rgba(217, 148, 54, 0)');
        waveCtx.strokeStyle = subRimGrad;
        waveCtx.lineWidth = 4.2;
        waveCtx.stroke();

        waveCtx.beginPath();
        for (let i = 0; i <= uSteps; i += 1) {
          const cp = crestPts[i];
          if (i === 0) waveCtx.moveTo(cp.x, cp.y + 0.6);
          else waveCtx.lineTo(cp.x, cp.y + 0.6);
        }
        const rimGrad = waveCtx.createLinearGradient(x0, 0, x1, 0);
        rimGrad.addColorStop(0.0, 'rgba(158, 197, 248, 0)');
        rimGrad.addColorStop(0.14, 'rgba(205, 224, 250, 0.85)');
        rimGrad.addColorStop(0.42, 'rgba(255, 249, 230, 0.98)'); // #FFF9E6
        rimGrad.addColorStop(0.60, 'rgba(255, 249, 230, 0.96)');
        rimGrad.addColorStop(0.86, 'rgba(205, 224, 250, 0.80)');
        rimGrad.addColorStop(1.0, 'rgba(158, 197, 248, 0)');
        waveCtx.strokeStyle = rimGrad;
        waveCtx.lineWidth = 1.9;
        waveCtx.stroke();

        // 3. Smooth horizontal end-fade mask (replicates GLSL horizMask = smoothstep(0..0.11) * (1-smoothstep(0.86..1.0)))
        waveCtx.globalCompositeOperation = 'destination-in';
        const hMask = waveCtx.createLinearGradient(x0, 0, x1, 0);
        hMask.addColorStop(0.0, 'rgba(0,0,0,0)');
        hMask.addColorStop(0.11, 'rgba(0,0,0,1)');
        hMask.addColorStop(0.86, 'rgba(0,0,0,1)');
        hMask.addColorStop(1.0, 'rgba(0,0,0,0)');
        waveCtx.fillStyle = hMask;
        waveCtx.fillRect(0, 0, viewW, bandH);
        waveCtx.restore();

        // 4. Crisp pinpoint golden-white star sparks + tight 4-point diffraction glints
        const fgRng = mulberry32(sessionSeed ^ 0xc2b2ae35);
        const fRand = (min, max) => min + (max - min) * fgRng();
        sparks = [];
        glints = [];

        const sparkCount = isCompact ? 10 : 14;
        for (let i = 0; i < sparkCount; i += 1) {
          const u = fRand(0.16, 0.86);
          const idx = Math.min(crestPts.length - 1, Math.floor(u * (crestPts.length - 1)));
          const cp = crestPts[idx];
          const v = fRand(0.03, 0.45);
          const sy = lerp(cp.crestYNorm, 0.985, v);
          sparks.push({
            x: cp.x,
            y: heroYToBandY(sy),
            r: fRand(1.4, 2.8),
            alpha: fRand(0.76, 0.96),
            warm: fgRng() > 0.42,
            phase: cp.sx * 13.7 + sy * 9.3,
          });
        }
        const fgGlintCount = isCompact ? 3 : 4;
        for (let i = 0; i < fgGlintCount; i += 1) {
          const u = fRand(0.24, 0.78);
          const idx = Math.min(crestPts.length - 1, Math.floor(u * (crestPts.length - 1)));
          const cp = crestPts[idx];
          glints.push({
            x: cp.x,
            y: heroYToBandY(cp.crestYNorm + 0.003),
            size: fRand(5.0, 7.5),
            alpha: fRand(0.86, 1.0),
            phase: cp.sx * 13.7 + cp.crestYNorm * 9.3,
          });
        }
      }

      function resize(w, bh, pr, fh) {
        suspended = false;
        buildForegroundAssets(w, bh, pr, fh);
      }

      function clear() {
        fgCtx.clearRect(0, 0, viewW, bandH);
      }

      function suspend() {
        if (suspended) return;
        suspended = true;
        clear();
        targetCanvas.width = 1;
        targetCanvas.height = 1;
        waveCache.width = 1;
        waveCache.height = 1;
      }

      function resume(w, bh, pr, fh) {
        if (!suspended) return;
        suspended = false;
        buildForegroundAssets(w, bh, pr, fh);
      }

      function render(heroAlpha) {
        if (suspended || heroAlpha <= 0.01 || !heroVisible) return;
        fgCtx.clearRect(0, 0, viewW, bandH);
        fgCtx.save();
        fgCtx.globalAlpha = heroAlpha;
        fgCtx.drawImage(waveCache, 0, 0, viewW, bandH);

        // Pinpoint sparks & 4-point diffraction star glints
        fgCtx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < sparks.length; i += 1) {
          const sp = sparks[i];
          const tw = 0.80 + 0.20 * Math.sin(time * 1.25 + sp.phase);
          fgCtx.globalAlpha = heroAlpha * sp.alpha * tw;
          fgCtx.fillStyle = sp.warm ? 'rgba(255, 224, 136, 0.85)' : 'rgba(255, 249, 230, 0.92)';
          fgCtx.beginPath();
          fgCtx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
          fgCtx.fill();
        }

        for (let i = 0; i < glints.length; i += 1) {
          const gln = glints[i];
          const tw = 0.82 + 0.18 * Math.sin(time * 1.25 + gln.phase);
          const s = gln.size;
          fgCtx.globalAlpha = heroAlpha * gln.alpha * tw;
          fgCtx.fillStyle = '#FFF9E6';
          fgCtx.beginPath();
          fgCtx.arc(gln.x, gln.y, 1.6, 0, Math.PI * 2);
          fgCtx.fill();

          fgCtx.strokeStyle = 'rgba(255, 249, 230, 0.82)';
          fgCtx.lineWidth = 1.0;
          fgCtx.beginPath();
          fgCtx.moveTo(gln.x - s, gln.y);
          fgCtx.lineTo(gln.x + s, gln.y);
          fgCtx.moveTo(gln.x, gln.y - s);
          fgCtx.lineTo(gln.x, gln.y + s);
          fgCtx.stroke();
        }
        fgCtx.restore();
      }

      function dispose() {
        clear();
        targetCanvas.width = 1;
        targetCanvas.height = 1;
        waveCache.width = 1;
        waveCache.height = 1;
        sparks = [];
        glints = [];
      }

      return {
        resize,
        render,
        clear,
        suspend,
        resume,
        dispose,
      };
    }

    const webglBack = createWebGLBackEngine(webglBackCanvas);
    const fgEngine = create2DForegroundEngine(foregroundCanvas);

    if (!webglBack && webglBackCanvas) {
      webglBackCanvas.dataset.renderer = '2d';
    }

    /* ----------------------------------------------------------------------
       Canvas 2D Atmosphere, Graceful Fallback & Scroll-Morphing Continuum
       (Zero per-frame allocations & cached gradients)
       ---------------------------------------------------------------------- */
    const MAX_ETHEREAL_SAMPLES = 85;
    const spineX = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const spineY = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const ptX = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const ptY = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const ptNx = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const ptNy = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const ptHw = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const ptForeshorten = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const ptKernel = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const ptWave = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const primaryMidX = new Float32Array(MAX_ETHEREAL_SAMPLES);
    const primaryMidY = new Float32Array(MAX_ETHEREAL_SAMPLES);
    let primaryMidCount = 0;

    const spineOut = { x: 0, y: 0 };
    const physOut = { x: 0, y: 0, kernel: 0, wave: 0 };

    const etherealSpecs = [
      {
        phase: sessionProfile.priTwistPhase,
        widthPhase: sessionProfile.priWidthPhase,
        ampScale: 1.0,
        twistFreq: 2.1,
        bodyColor: [116, 198, 246],   // airy ice-cyan
        goldColor: [246, 215, 139],   // pastel champagne-gold
        violetColor: [155, 132, 240], // whisper amethyst
        opacityScale: 1.0,
      },
      {
        phase: sessionProfile.secTwistPhase,
        widthPhase: sessionProfile.secWidthPhase,
        ampScale: 0.84,
        twistFreq: 2.6,
        bodyColor: [246, 215, 139],
        goldColor: [255, 248, 224],
        violetColor: [121, 182, 222],
        opacityScale: 0.86,
      },
      {
        phase: sessionProfile.swellPhase,
        widthPhase: sessionProfile.causticFlowOffset,
        ampScale: 0.68,
        twistFreq: 1.75,
        bodyColor: [155, 132, 240],
        goldColor: [246, 215, 139],
        violetColor: [116, 198, 246],
        opacityScale: 0.72,
      },
    ];

    let cachedHeroSkyGrad = null;
    let cachedHeroGoldGrad = null;
    let cachedAuraGrad = null;
    let cachedAuraR = 1;
    let cachedNodeGoldGrad = null;
    let cachedNodeBlueGrad = null;

    function rebuildCachedGradients() {
      const isCompact = width < 820;

      const skyX = isCompact ? width * 0.72 : width * 0.86;
      const skyY = height * 0.20;
      const skyR = Math.max(width, height) * 0.50;
      cachedHeroSkyGrad = ctx.createRadialGradient(skyX, skyY, 0, skyX, skyY, skyR);
      cachedHeroSkyGrad.addColorStop(0, 'rgba(148, 174, 212, 0.20)');
      cachedHeroSkyGrad.addColorStop(0.45, 'rgba(182, 202, 228, 0.11)');
      cachedHeroSkyGrad.addColorStop(1, 'rgba(250, 248, 243, 0)');

      const goldX = isCompact ? width * 0.50 : width * 0.62;
      const goldY = isCompact ? height * 0.54 : height * 0.55;
      const goldR = Math.max(width, height) * 0.34;
      cachedHeroGoldGrad = ctx.createRadialGradient(goldX, goldY, 0, goldX, goldY, goldR);
      cachedHeroGoldGrad.addColorStop(0, 'rgba(232, 184, 108, 0.30)');
      cachedHeroGoldGrad.addColorStop(0.5, 'rgba(216, 162, 82, 0.12)');
      cachedHeroGoldGrad.addColorStop(1, 'rgba(250, 248, 243, 0)');

      cachedAuraR = Math.max(width, height) * 0.46;
      cachedAuraGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, cachedAuraR);
      cachedAuraGrad.addColorStop(0, 'rgba(246, 215, 139, 0.095)');
      cachedAuraGrad.addColorStop(0.48, 'rgba(116, 198, 246, 0.065)');
      cachedAuraGrad.addColorStop(1, 'rgba(250, 248, 243, 0)');

      if (!cachedNodeGoldGrad) {
        cachedNodeGoldGrad = ctx.createRadialGradient(-0.3, -0.3, 0.1, 0, 0, 1);
        cachedNodeGoldGrad.addColorStop(0, 'rgba(255, 250, 236, 0.56)');
        cachedNodeGoldGrad.addColorStop(0.5, 'rgba(218, 166, 72, 0.48)');
        cachedNodeGoldGrad.addColorStop(1, 'rgba(110, 74, 22, 0.32)');

        cachedNodeBlueGrad = ctx.createRadialGradient(-0.3, -0.3, 0.1, 0, 0, 1);
        cachedNodeBlueGrad.addColorStop(0, 'rgba(242, 250, 255, 0.52)');
        cachedNodeBlueGrad.addColorStop(0.55, 'rgba(116, 198, 246, 0.44)');
        cachedNodeBlueGrad.addColorStop(1, 'rgba(20, 56, 118, 0.30)');
      }
    }

    function drawHeroAtmosphere(heroAlpha) {
      if (heroAlpha <= 0.01 || !cachedHeroSkyGrad || !cachedHeroGoldGrad) return;
      ctx.save();
      ctx.globalAlpha = heroAlpha;
      ctx.fillStyle = cachedHeroSkyGrad;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = cachedHeroGoldGrad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    function draw2DFallbackHero(heroAlpha) {
      if (heroAlpha <= 0.01) return;
      const isCompact = width < 900;
      const startX = isCompact ? width * 1.08 : width * 1.06;
      const startY = isCompact ? height * 0.34 : height * -0.02;
      const midX = isCompact ? width * 0.22 : width * 0.50;
      const midY = isCompact ? height * 0.64 : height * 0.54;
      const endX = isCompact ? width * 1.08 : width * 1.08;
      const endY = isCompact ? height * 0.86 : height * 0.88;

      ctx.save();
      const g = ctx.createLinearGradient(midX, startY, endX, endY);
      g.addColorStop(0, `rgba(223, 159, 62, ${(0.62 * heroAlpha).toFixed(3)})`);
      g.addColorStop(0.42, `rgba(173, 104, 27, ${(0.58 * heroAlpha).toFixed(3)})`);
      g.addColorStop(0.74, `rgba(61, 52, 139, ${(0.64 * heroAlpha).toFixed(3)})`);
      g.addColorStop(1, `rgba(6, 18, 51, ${(0.82 * heroAlpha).toFixed(3)})`);

      ctx.strokeStyle = g;
      ctx.lineWidth = isCompact ? 28 : 48;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.bezierCurveTo(width * 0.65, height * 0.28, midX, midY - 60, midX, midY);
      ctx.bezierCurveTo(midX, midY + 90, width * 0.85, height * 0.42, endX, endY);
      ctx.stroke();

      // 3D-shaded gold spheres along an orbital ellipse
      const cx = isCompact ? width * 0.54 : width * 0.74;
      const cy = isCompact ? height * 0.62 : height * 0.48;
      const rx = isCompact ? width * 0.40 : Math.min(width * 0.26, 390);
      const ry = isCompact ? height * 0.16 : Math.min(height * 0.22, 220);

      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(197, 148, 62, ${(0.45 * heroAlpha).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 1.12, ry * 1.18, 0.22, 0, Math.PI * 2);
      ctx.stroke();

      const sphereAngles = [1.2, 3.2, 5.2];
      sphereAngles.forEach((a) => {
        const sx = Math.cos(a) * rx * 1.12;
        const sy = Math.sin(a) * ry * 1.18;
        const sr = 7.5;
        const sg = ctx.createRadialGradient(sx - 2.5, sy - 2.5, 1, sx, sy, sr);
        sg.addColorStop(0, `rgba(255, 250, 236, ${heroAlpha.toFixed(3)})`);
        sg.addColorStop(0.45, `rgba(214, 158, 56, ${heroAlpha.toFixed(3)})`);
        sg.addColorStop(1, `rgba(64, 38, 8, ${heroAlpha.toFixed(3)})`);
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.restore();
    }

    function sampleEtherealSpine(u, rIdx, p, t, phaseShift, ampScale) {
      const isCompact = width < 820;
      const diagSlope = lerp(-0.24, 0.14, smoothstep(0.18, 0.72, p));
      const lemWeight = smoothstep(0.56, 0.96, p);
      const midWaveWeight = 1 - lemWeight * 0.55;

      // Open flowing diagonal S-wave across Transition, Landscape, Research & Projects
      const spanX = (u - 0.5) * width * (isCompact ? 1.32 : 1.24);
      const cx = lerp(width * 0.52, isCompact ? width * 0.52 : width * 0.60, smoothstep(0.25, 0.75, p));
      const cy = lerp(height * 0.46, height * 0.54, p) + (rIdx - 1) * (isCompact ? 42 : 76);

      const waveAmp = (isCompact ? 54 : 88) * ampScale * midWaveWeight;
      const scrollDrift = scrollVel * 0.18;
      const waveY =
        Math.sin(u * Math.PI * (2.1 + rIdx * 0.35) - t * 0.42 + phaseShift + p * 3.1 + scrollDrift) * waveAmp +
        Math.cos(u * Math.PI * 3.8 + t * 0.28 - phaseShift * 0.7) * (waveAmp * 0.34);

      const openX = cx + spanX;
      const openY = cy + spanX * diagSlope + waveY;

      // Infinity lemniscate trajectory converging gently around Writing & About
      const theta = u * Math.PI * 2 + phaseShift * 0.12 + rIdx * 0.18;
      const lemScale = isCompact ? width * 0.40 : Math.min(width * 0.34, 480);
      const denom = 1 + 0.36 * Math.sin(theta) * Math.sin(theta);
      const lx = (lemScale * Math.cos(theta)) / denom;
      const ly = lemScale * 0.48 * Math.sin(theta) * Math.cos(theta) + (rIdx - 1) * 34;
      const rot = lerp(-0.22, 0.10, p) + (rIdx - 1) * 0.08;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      const lemCx = width * 0.50;
      const lemCy = lerp(height * 0.50, height * 0.54, p);
      const ringX = lemCx + lx * cosR - ly * sinR;
      const ringY = lemCy + lx * sinR + ly * cosR;

      spineOut.x = lerp(openX, ringX, lemWeight * 0.78);
      spineOut.y = lerp(openY, ringY, lemWeight * 0.78);
    }

    function applyPointerPhysics(x, y, tx, ty, rIdx, t) {
      if (pointer.energy <= 0.002) {
        physOut.x = x;
        physOut.y = y;
        physOut.kernel = 0;
        physOut.wave = 0;
        return;
      }
      const px = pointer.x * width;
      const py = pointer.y * height;
      const dx = px - x;
      const dy = py - y;
      const distSq = dx * dx + dy * dy;
      const radius = Math.max(width, height) * 0.24;
      const kernel = Math.exp(-distSq / (2 * radius * radius)) * pointer.energy;
      if (kernel <= 0.003) {
        physOut.x = x;
        physOut.y = y;
        physOut.kernel = 0;
        physOut.wave = 0;
        return;
      }

      const dist = Math.sqrt(distSq) || 1;
      const nx = -ty;
      const ny = tx;
      // Gentle Hamiltonian attraction + velocity inertia + travelling wave-interference ripple
      const attractScale = 26 * kernel;
      const pullX = (dx / Math.max(dist, 40)) * attractScale + pointer.vx * width * 1.15 * kernel;
      const pullY = (dy / Math.max(dist, 40)) * attractScale + pointer.vy * height * 1.15 * kernel;
      const ripplePhase = dist * 0.022 - t * 2.1 + rIdx * 1.35;
      const wave = Math.sin(ripplePhase);
      const rippleDisp = wave * kernel * (9 + 11 * pointer.speed);

      physOut.x = x + pullX + nx * rippleDisp;
      physOut.y = y + pullY + ny * rippleDisp;
      physOut.kernel = kernel;
      physOut.wave = wave;
    }

    function drawEtherealGlassContinuum(p, etherealAlpha) {
      if (etherealAlpha <= 0.01) return;
      const isCompact = width < 820;

      // Subtle atmospheric champagne-gold & ice-blue radial aura behind lower sections (cached gradient)
      if (cachedAuraGrad) {
        const auraX = lerp(width * 0.54, width * 0.50, smoothstep(0.18, 0.92, p));
        const auraY = lerp(height * 0.46, height * 0.54, p);
        ctx.save();
        ctx.globalAlpha = etherealAlpha;
        ctx.translate(auraX, auraY);
        ctx.fillStyle = cachedAuraGrad;
        ctx.fillRect(-auraX, -auraY, width, height);
        ctx.restore();
      }

      const samples = isCompact ? 40 : 56;
      primaryMidCount = 0;

      for (let rIdx = 0; rIdx < etherealSpecs.length; rIdx += 1) {
        const spec = etherealSpecs[rIdx];
        const baseWidth = rIdx === 0
          ? (isCompact ? 54 : 98)
          : rIdx === 1
            ? (isCompact ? 42 : 74)
            : (isCompact ? 28 : 48);

        for (let i = 0; i <= samples; i += 1) {
          const u = i / samples;
          sampleEtherealSpine(u, rIdx, p, time, spec.phase, spec.ampScale);
          spineX[i] = spineOut.x;
          spineY[i] = spineOut.y;
        }

        for (let i = 0; i <= samples; i += 1) {
          const u = i / samples;
          const prevIdx = i > 0 ? i - 1 : 0;
          const nextIdx = i < samples ? i + 1 : samples;
          let tx = spineX[nextIdx] - spineX[prevIdx];
          let ty = spineY[nextIdx] - spineY[prevIdx];
          const len = Math.hypot(tx, ty) || 1;
          tx /= len;
          ty /= len;

          applyPointerPhysics(spineX[i], spineY[i], tx, ty, rIdx, time);
          const nx = -ty;
          const ny = tx;

          // Möbius twist foreshortening creates graceful optical pinch waists
          const twist = u * Math.PI * spec.twistFreq + spec.phase + time * 0.08 + p * 1.8;
          const twistForeshorten = 0.18 + 0.82 * Math.abs(Math.cos(twist));
          const billow = 0.68 + 0.36 * (0.5 + 0.5 * Math.sin(u * Math.PI * 2.4 + spec.widthPhase));
          const endTaper = 0.45 + 0.55 * Math.sin(u * Math.PI);
          const hw = baseWidth * 0.5 * twistForeshorten * billow * endTaper;

          ptX[i] = physOut.x;
          ptY[i] = physOut.y;
          ptNx[i] = nx;
          ptNy[i] = ny;
          ptHw[i] = hw;
          ptForeshorten[i] = twistForeshorten;
          ptKernel[i] = physOut.kernel;
          ptWave[i] = physOut.wave;
          if (rIdx === 0) {
            primaryMidX[i] = physOut.x;
            primaryMidY[i] = physOut.y;
            primaryMidCount = i + 1;
          }
        }

        // Translucent crystal-glass body segments (kept ~18-30% subtle behind editorial text)
        for (let i = 0; i < samples; i += 1) {
          const uMid = (i + 0.5) / samples;
          const foreshortenAvg = (ptForeshorten[i] + ptForeshorten[i + 1]) * 0.5;
          const kernelAvg = (ptKernel[i] + ptKernel[i + 1]) * 0.5;

          const bodyAlpha =
            (0.085 + 0.075 * (1 - foreshortenAvg) + 0.045 * kernelAvg) *
            spec.opacityScale *
            etherealAlpha;

          const mixGold = 0.5 + 0.5 * Math.sin(uMid * Math.PI * 2.4 + spec.phase);
          const mixViol = 0.5 + 0.5 * Math.cos(uMid * Math.PI * 1.9 - spec.phase);
          const rCol = Math.round(
            lerp(lerp(spec.bodyColor[0], spec.goldColor[0], mixGold * 0.55), spec.violetColor[0], mixViol * 0.30)
          );
          const gCol = Math.round(
            lerp(lerp(spec.bodyColor[1], spec.goldColor[1], mixGold * 0.55), spec.violetColor[1], mixViol * 0.30)
          );
          const bCol = Math.round(
            lerp(lerp(spec.bodyColor[2], spec.goldColor[2], mixGold * 0.55), spec.violetColor[2], mixViol * 0.30)
          );

          const ax = ptX[i];
          const ay = ptY[i];
          const anx = ptNx[i] * ptHw[i];
          const any = ptNy[i] * ptHw[i];
          const bx = ptX[i + 1];
          const by = ptY[i + 1];
          const bnx = ptNx[i + 1] * ptHw[i + 1];
          const bny = ptNy[i + 1] * ptHw[i + 1];

          ctx.beginPath();
          ctx.moveTo(ax + anx, ay + any);
          ctx.lineTo(bx + bnx, by + bny);
          ctx.lineTo(bx - bnx, by - bny);
          ctx.lineTo(ax - anx, ay - any);
          ctx.closePath();
          ctx.fillStyle = `rgba(${rCol},${gCol},${bCol},${bodyAlpha.toFixed(3)})`;
          ctx.fill();
        }

        // Dual Fresnel edge rims (soft chromatic outer halo + crisp specular thread)
        for (let side = -1; side <= 1; side += 2) {
          ctx.beginPath();
          for (let i = 0; i <= samples; i += 1) {
            const ex = ptX[i] + ptNx[i] * ptHw[i] * side;
            const ey = ptY[i] + ptNy[i] * ptHw[i] * side;
            if (i === 0) ctx.moveTo(ex, ey);
            else ctx.lineTo(ex, ey);
          }

          const haloAlpha = (side > 0 ? 0.13 : 0.11) * spec.opacityScale * etherealAlpha;
          ctx.strokeStyle = side > 0
            ? `rgba(246,215,139,${haloAlpha.toFixed(3)})`
            : `rgba(116,198,246,${haloAlpha.toFixed(3)})`;
          ctx.lineWidth = 4.2;
          ctx.stroke();

          const rimAlpha = (0.25 + 0.08 * pointer.energy) * spec.opacityScale * etherealAlpha;
          ctx.strokeStyle = side > 0
            ? `rgba(255,248,224,${rimAlpha.toFixed(3)})`
            : `rgba(194,234,255,${rimAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.15;
          ctx.stroke();
        }

        // 2 delicate internal longitudinal caustic filaments per ribbon
        for (let cIdx = 0; cIdx < 2; cIdx += 1) {
          const sBase = cIdx === 0 ? 0.42 : -0.36;
          ctx.beginPath();
          for (let i = 0; i <= samples; i += 1) {
            const u = i / samples;
            const flow = Math.sin(u * 7.5 + spec.phase - time * 0.35 + scrollVel * 0.4 + cIdx * 1.4);
            const sOff = (sBase + 0.16 * flow + 0.08 * ptWave[i] * ptKernel[i]) * ptHw[i];
            const cxPt = ptX[i] + ptNx[i] * sOff;
            const cyPt = ptY[i] + ptNy[i] * sOff;
            if (i === 0) ctx.moveTo(cxPt, cyPt);
            else ctx.lineTo(cxPt, cyPt);
          }
          const cAlpha = (cIdx === 0 ? 0.24 : 0.20) * spec.opacityScale * etherealAlpha;
          ctx.strokeStyle = cIdx === 0
            ? `rgba(246,215,139,${cAlpha.toFixed(3)})`
            : `rgba(121,182,222,${cAlpha.toFixed(3)})`;
          ctx.lineWidth = 0.95;
          ctx.stroke();
        }
      }

      // Whisper-fine gold orbital lemniscate hairline + 4 subtle 3D-shaded orbital nodes
      const orbCx = width * 0.50;
      const orbCy = lerp(height * 0.48, height * 0.54, p);
      const orbRx = isCompact ? width * 0.38 : Math.min(width * 0.31, 430);
      const orbRy = isCompact ? height * 0.14 : Math.min(height * 0.21, 210);
      const orbRot = lerp(-0.18, 0.14, p) - sessionProfile.orbitTiltOffset;
      const cosO = Math.cos(orbRot);
      const sinO = Math.sin(orbRot);

      ctx.save();
      ctx.beginPath();
      const orbSteps = 72;
      for (let i = 0; i <= orbSteps; i += 1) {
        const th = (i / orbSteps) * Math.PI * 2;
        const lx = Math.cos(th) * orbRx;
        const ly = Math.sin(th) * orbRy;
        const baseX = orbCx + lx * cosO - ly * sinO;
        const baseY = orbCy + lx * sinO + ly * cosO;
        applyPointerPhysics(baseX, baseY, -Math.sin(th), Math.cos(th), 3, time);
        if (i === 0) ctx.moveTo(physOut.x, physOut.y);
        else ctx.lineTo(physOut.x, physOut.y);
      }
      ctx.strokeStyle = `rgba(197,148,62,${(0.16 * etherealAlpha).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // 4 subtle orbital nodes drifting calmly along the primary ribbon & orbital ellipse (cached unit gradients)
      for (let k = 0; k < 4; k += 1) {
        let nx;
        let ny;
        if (k < 2 && primaryMidCount > 0) {
          const uNode = (0.24 + k * 0.52 + time * 0.012 + sessionProfile.orbitNodeOffsets[k] * 0.25) % 1;
          const idx = Math.min(primaryMidCount - 1, Math.floor(clamp01(uNode) * (primaryMidCount - 1)));
          nx = primaryMidX[idx];
          ny = primaryMidY[idx];
        } else {
          const th = k * 1.9 + time * 0.08 + sessionProfile.orbitNodeOffsets[k];
          const lx = Math.cos(th) * orbRx;
          const ly = Math.sin(th) * orbRy;
          applyPointerPhysics(orbCx + lx * cosO - ly * sinO, orbCy + lx * sinO + ly * cosO, 0, 1, k, time);
          nx = physOut.x;
          ny = physOut.y;
        }
        const nr = isCompact ? 3.5 : (k % 2 === 0 ? 5.0 : 4.0);
        ctx.save();
        ctx.globalAlpha = etherealAlpha;
        ctx.translate(nx, ny);
        ctx.scale(nr, nr);
        ctx.fillStyle = k % 2 === 0 ? cachedNodeGoldGrad : cachedNodeBlueGrad;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    function measurePortraitBox() {
      if (!portraitImg) {
        portraitBox = null;
        return;
      }
      const imgRect = portraitImg.getBoundingClientRect();
      const baseRect = heroSection
        ? heroSection.getBoundingClientRect()
        : { left: 0, top: 0, width, height };
      if (imgRect.width > 40 && imgRect.height > 40) {
        portraitBox = {
          x: imgRect.left - baseRect.left,
          y: imgRect.top - baseRect.top,
          w: imgRect.width,
          h: imgRect.height,
        };
      }
    }

    function measureScrollBounds() {
      const docEl = document.documentElement;
      maxScroll = Math.max(docEl.scrollHeight - window.innerHeight, 1);
      heroHeight = Math.max((heroSection && heroSection.offsetHeight) || window.innerHeight, 1);
      const sy = window.scrollY;
      scrollVel = clamp(scrollVel + (sy - lastMeasuredScrollY) * 0.012, -1.5, 1.5);
      lastMeasuredScrollY = sy;
      targetScrollY = sy;
      targetScroll = clamp01(sy / maxScroll);
    }

    function resize() {
      if (stageSuspended) return;
      width = window.innerWidth;
      height = window.innerHeight;
      const rawDpr = window.devicePixelRatio || 1;
      const isMobileVw = width < 820;
      const lowMem = navigator.deviceMemory && navigator.deviceMemory <= 3;
      const lowCores = navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4;
      dpr2d = Math.min(rawDpr, isMobileVw ? 1.15 : 1.25);
      dprWebGL = Math.min(rawDpr, isMobileVw ? ((lowMem || lowCores) ? 1.25 : 1.5) : 2.0);

      canvas.width = Math.round(width * dpr2d);
      canvas.height = Math.round(height * dpr2d);
      ctx.setTransform(dpr2d, 0, 0, dpr2d, 0, 0);
      rebuildCachedGradients();
      last2dHeroAlpha = -1;

      const heroRect = heroSection ? heroSection.getBoundingClientRect() : { width, height };
      heroW = Math.max(Math.round(heroRect.width), width);
      heroH = Math.max(Math.round(heroRect.height), height);
      fgBandH = Math.max(Math.round(heroH * FG_BAND_FRAC), 1);

      if (webglBack) {
        webglBack.resize(heroW, heroH, dprWebGL);
      }
      if (fgEngine) {
        fgEngine.resize(heroW, fgBandH, dprWebGL, heroH);
      }

      measurePortraitBox();
      drawAll();
    }

    function drawAll() {
      if (stageSuspended || !width || !height) return;

      const heroAlpha = clamp01(1 - smoothstep(0.74, 1.0, portalProgress));
      const fgAlpha = heroAlpha * (1 - smoothstep(0.0, 0.52, portalProgress));
      const renderHero = heroVisible && heroAlpha > 0.005;

      if (heroAlpha > 0.005) {
        if (Math.abs(heroAlpha - last2dHeroAlpha) > 0.002) {
          ctx.clearRect(0, 0, width, height);
          drawHeroAtmosphere(heroAlpha);
          if (!webglBack) draw2DFallbackHero(heroAlpha);
          last2dHeroAlpha = heroAlpha;
        }
      } else if (last2dHeroAlpha > 0) {
        ctx.clearRect(0, 0, width, height);
        last2dHeroAlpha = -1;
      }

      if (renderHero) {
        if (webglBack) {
          webglBack.resume(heroW, heroH, dprWebGL);
          webglBack.render(heroAlpha);
          heroBackDrawn = true;
        }
        if (fgEngine) {
          if (fgAlpha > 0.01) {
            fgEngine.resume(heroW, fgBandH, dprWebGL, heroH);
            fgEngine.render(fgAlpha);
            heroFgDrawn = true;
          } else if (heroFgDrawn) {
            fgEngine.clear();
            heroFgDrawn = false;
          }
          if (foregroundCanvas) {
            foregroundCanvas.style.transform = portalProgress > 0.001
              ? `translate3d(0, ${(portalProgress * 56).toFixed(1)}px, 0)`
              : '';
          }
        }
      } else {
        if (heroBackDrawn && webglBack) {
          webglBack.clear();
          heroBackDrawn = false;
        }
        if (heroFgDrawn && fgEngine) {
          fgEngine.clear();
          heroFgDrawn = false;
        }
      }
    }

    function tick(now) {
      if (stageSuspended || document.hidden || isReduced()) {
        rafId = null;
        return;
      }
      const frameNow = now || Date.now();
      const isActive =
        (frameNow - lastActivityMs < 1500) ||
        portalProgress > 0.001 ||
        Math.abs(targetPortalHover - portalHover) > 0.01 ||
        pointer.energy > 0.04;
      const minInterval = portalProgress > 0.001 ? 0 : (isActive ? 16 : 48); // Full refresh during portal fly-through, ~60fps interactive, ~21fps idle shimmer

      if (lastDrawMs === 0 || frameNow - lastDrawMs >= minInterval) {
        const dtScale = lastDrawMs === 0 ? 1 : clamp((frameNow - lastDrawMs) / 16.667, 0.5, 4.0);
        lastDrawMs = frameNow;
        time += 0.01 * dtScale;

        portalHover += (targetPortalHover - portalHover) * Math.min(0.3, 0.14 * dtScale);

        const ax = (pointer.tx - pointer.x) * 0.045;
        const ay = (pointer.ty - pointer.y) * 0.045;
        pointer.vx = (pointer.vx + ax) * 0.78;
        pointer.vy = (pointer.vy + ay) * 0.78;
        pointer.x += pointer.vx;
        pointer.y += pointer.vy;
        pointer.speed = Math.min(1, Math.hypot(pointer.vx, pointer.vy) * 42);
        pointer.energy += ((pointer.active ? 1 : 0) - pointer.energy) * (pointer.active ? 0.12 : 0.04);

        drawAll();
      }
      rafId = requestAnimationFrame(tick);
    }

    function syncLoop() {
      if (stageSuspended) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        return;
      }
      if (isReduced()) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        portalHover = 0;
        pointer.energy = 0;
        pointer.vx = 0;
        pointer.vy = 0;
        pointer.speed = 0;
        time = 0;
        drawAll();
        return;
      }
      if (!document.hidden && rafId === null) {
        lastDrawMs = 0;
        rafId = requestAnimationFrame(tick);
      } else if (document.hidden && rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    if (heroSection && 'IntersectionObserver' in window) {
      const heroObserver = new IntersectionObserver(
        (entries) => {
          heroVisible = Boolean(entries[0] && entries[0].isIntersecting);
          drawAll();
        },
        { threshold: 0 }
      );
      heroObserver.observe(heroSection);

      const nearObserver = new IntersectionObserver(
        (entries) => {
          heroNearView = Boolean(entries[0] && entries[0].isIntersecting);
          drawAll();
        },
        { rootMargin: '250px 0px', threshold: 0 }
      );
      nearObserver.observe(heroSection);
    }

    if (portraitImg) {
      portraitImg.addEventListener('load', () => {
        measurePortraitBox();
        drawAll();
      });
    }

    window.addEventListener(
      'scroll',
      () => {
        lastActivityMs = performance.now();
        measureScrollBounds();
        if (isReduced()) {
          currentScroll = targetScroll;
          currentScrollY = targetScrollY;
          scrollVel = 0;
          drawAll();
        }
      },
      { passive: true }
    );

    window.addEventListener(
      'pointermove',
      (e) => {
        lastActivityMs = performance.now();
        pointer.tx = clamp01(e.clientX / Math.max(width, 1));
        pointer.ty = clamp01(e.clientY / Math.max(height, 1));
        pointer.active = !isReduced();
      },
      { passive: true }
    );

    document.addEventListener(
      'pointerleave',
      () => {
        pointer.active = false;
      },
      { passive: true }
    );

    window.addEventListener(
      'resize',
      () => {
        lastActivityMs = performance.now();
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          resize();
        }, 120);
      },
      { passive: true }
    );
    document.addEventListener('visibilitychange', syncLoop);
    function onPageHide(e) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (e && e.persisted) return;
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      if (webglBack) webglBack.dispose();
      if (fgEngine) fgEngine.dispose();
    }

    function onPageShow(e) {
      if (e && e.persisted && !stageSuspended) {
        syncLoop();
      }
    }

    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);

    if (prefersReducedMotion && typeof prefersReducedMotion.addEventListener === 'function') {
      prefersReducedMotion.addEventListener('change', syncLoop);
    }

    function setPortalProgress(p) {
      portalProgress = clamp01(p);
      lastActivityMs = performance.now();
      if (!stageSuspended) {
        drawAll();
      }
    }

    function setPortalHover(hovered) {
      targetPortalHover = hovered && !isReduced() ? 1 : 0;
      lastActivityMs = performance.now();
    }

    function suspendStage() {
      if (stageSuspended) return;
      stageSuspended = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (webglBack) webglBack.suspend();
      if (fgEngine) fgEngine.suspend();
      ctx.clearRect(0, 0, width, height);
      canvas.width = 1;
      canvas.height = 1;
      last2dHeroAlpha = -1;
      heroBackDrawn = false;
      heroFgDrawn = false;
    }

    function resumeStage() {
      if (!stageSuspended) return;
      stageSuspended = false;
      lastActivityMs = performance.now();
      resize();
      syncLoop();
    }

    resize();
    syncLoop();

    return {
      refreshBounds: () => {},
      setPortalProgress,
      setPortalHover,
      suspendStage,
      resumeStage,
    };
  };
})();
