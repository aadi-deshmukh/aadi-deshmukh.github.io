'use strict';

(() => {
  /**
   * Stage 2 — Photorealistic Interactive Spatial Sanctuary (Three.js ESM)
   *
   * Anchored on assets/intellectual-space-backdrop.png with:
   * - Single WebGL context created lazily when Stage 2 prepares or activates
   * - DPR <= 1.5, low-power preference, 1x1 suspension when in Stage 1
   * - Subtle perspective-matched water waves/shimmer, sunlit floor caustics, and drifting dust motes
   * - True 3D sculpted 18k champagne-gold 8-pointed star with non-mirrored AD relief on both sides
   * - Responsive shelf placement, knight's-move sweep into Works, and direct sweeps to About & Contact
   * - Full GPU resource disposal on pagehide
   */
  const THREE_CDNS = [
    'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js',
    'https://unpkg.com/three@0.170.0/build/three.module.js',
  ];

  let threePromise = null;
  function loadThree() {
    if (!threePromise) {
      threePromise = import(THREE_CDNS[0]).catch(() => import(THREE_CDNS[1]));
    }
    return threePromise;
  }

  function formatYearOnly(rawDate, fallbackYear = '') {
    const raw = String(rawDate || fallbackYear || '').trim();
    if (!raw) return '';
    const matches = raw.match(/\b(?:19|20)\d{2}\b/g);
    if (!matches || matches.length === 0) {
      const fbMatches = String(fallbackYear || '').match(/\b(?:19|20)\d{2}\b/g);
      return fbMatches && fbMatches.length > 0 ? fbMatches[0] : raw;
    }
    const unique = [];
    matches.forEach((yr) => {
      if (!unique.includes(yr)) unique.push(yr);
    });
    return unique.length === 1 ? unique[0] : `${unique[0]} – ${unique[unique.length - 1]}`;
  }

  window.createExhibitionGallery = function createExhibitionGallery(options) {
    const {
      section,
      canvas,
      fallbackEl,
      stationLabelEls = [],
      placardsContainer,
      contactLabelsContainer,
      contactEnvelopeActionsEl,
      emailParts,
      mobileCounterEl,
      prefersReducedMotion,
      onStationChange,
      onOpenWork,
      onWorkPreviewUpdate,
      onContactAction,
      onEmailEnvelopeChange,
      onStarInteract,
      onWebGLFallback,
    } = options || {};

    if (!section || !canvas) return null;

    const MOBILE_BREAKPOINT = 820;
    const isMobile = () => window.innerWidth < MOBILE_BREAKPOINT;
    const isReduced = () => Boolean(prefersReducedMotion && prefersReducedMotion.matches);
    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const clamp01 = (v) => clamp(v, 0, 1);

    // Stage geometry constants matching Intellectual_space_backdrop.png (4096x2286)
    const IMG_ASPECT = 4096 / 2286;
    const Z_BACK = -12.0;
    const BG_H = 14.0;
    const BG_W = BG_H * IMG_ASPECT;
    const REF_CAM_X = -0.45;
    const REF_CAM_Y = 0.0;
    const REF_CAM_Z = 7.08;
    const OVERVIEW_MARGIN = 0.992;

    // Angled left architectural wing plane (70-degree turn for front-on Works view)
    const WORKS_HINGE_U = 0.346;
    const WORKS_HINGE_X = (WORKS_HINGE_U - 0.5) * BG_W;
    const WORKS_WING_ANGLE_RAD = (70 * Math.PI) / 180;
    const WING_NX = Math.sin(WORKS_WING_ANGLE_RAD);
    const WING_NZ = Math.cos(WORKS_WING_ANGLE_RAD);
    const WING_TX = Math.cos(WORKS_WING_ANGLE_RAD);
    const WING_TZ = -Math.sin(WORKS_WING_ANGLE_RAD);
    const WING_W = 10.4;
    const WING_H = 14.4;

    // State
    let THREE = null;
    let initPromise = null;
    let initialized = false;
    let webglFailed = false;
    let active = false;
    let suspended = true;
    let modalPaused = false;
    let disposed = false;

    let currentStation = 'overview'; // 'overview' | 'works' | 'about' | 'contact'
    let previousStation = 'overview';
    let worksData = [];
    let mobileWorkIndex = 0;
    let hoveredKey = null; // 'station:works' | 'work:<id>' | 'contact:<key>' | 'star' | null

    let renderer = null;
    let scene = null;
    let camera = null;
    let envRT = null;
    let raycaster = null;
    let rafId = null;
    let lastDrawMs = 0;
    let elapsedTime = 0;
    let viewW = Math.max(window.innerWidth, 1);
    let viewH = Math.max(window.innerHeight, 1);

    // Tracked disposables for clean shutdown
    const disposables = [];
    const shaderUniforms = [];

    // Scene object references
    let sceneMats = null;
    let worksWingGroup = null;
    let backdropUniforms = null;
    let backdropLoaded = false;
    let backdropReadyResolve = null;
    const backdropReadyPromise = new Promise((resolve) => {
      backdropReadyResolve = resolve;
    });
    function resolveBackdropReady(ok) {
      if (backdropReadyResolve) {
        backdropReadyResolve(Boolean(ok));
        backdropReadyResolve = null;
      }
    }
    function whenBackdropReady(timeoutMs = 1500) {
      if (backdropLoaded || webglFailed || disposed) return Promise.resolve(backdropLoaded);
      return Promise.race([
        backdropReadyPromise,
        new Promise((resolve) => setTimeout(() => resolve(backdropLoaded), timeoutMs)),
      ]);
    }
    let starGroup = null;
    let starMeshRef = null;
    let starShadowMesh = null;
    let starCausticMesh = null;
    let starLoaded = false;
    let starTriangleCount = 0;
    let starCollider = null;

    let starAxisX = null;
    let starAxisY = null;
    let starDeltaQuat = null;

    const starPhysics = {
      rotY: -0.04,
      rotX: 0.03,
      quat: null,
      velY: 0,
      velX: 0,
      idleSpinSpeed: 0.20,
      dragging: false,
      pointerId: null,
      downX: 0,
      downY: 0,
      lastX: 0,
      lastY: 0,
      lastMoveMs: 0,
      moveDist: 0,
      hovering: false,
      hoverEnergy: 0,
      baseY: -0.64,
    };

    const workStations = [];
    const contactStations = [];
    const stationAnchors = {};
    const colliders = [];

    let activeEmailParts = Array.isArray(emailParts) && emailParts.length === 4
      ? emailParts.slice()
      : ['aadityak', 'deshmukh', 'googlemail', 'com'];

    const envelopeState = {
      targetOpen: false,
      progress: 0,
      flapPivot: null,
      letterGroup: null,
      letterTexture: null,
      letterCanvas: null,
      letterText: '',
      bottomAnchor: null,
      restQuat: null,
      focusPos: null,
      focusQuat: null,
      openScale: 1.68,
    };

    const PREVIEW_DURATION_MS = 520;
    function evalPreviewBezier(t) {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      const cx = 3 * 0.22;
      const bx = 3 * (0.36 - 0.22) - cx;
      const ax = 1 - cx - bx;
      let u = t;
      for (let i = 0; i < 6; i += 1) {
        const x = ((ax * u + bx) * u + cx) * u - t;
        if (Math.abs(x) < 1e-6) break;
        const dx = (3 * ax * u + 2 * bx) * u + cx;
        if (Math.abs(dx) < 1e-5) break;
        u = clamp01(u - x / dx);
      }
      if (Math.abs(((ax * u + bx) * u + cx) * u - t) > 1e-4) {
        let lo = 0;
        let hi = 1;
        u = t;
        for (let i = 0; i < 10; i += 1) {
          const x = ((ax * u + bx) * u + cx) * u;
          if (x < t) lo = u;
          else hi = u;
          u = (lo + hi) * 0.5;
        }
      }
      const omt = 1 - u;
      return 1 - omt * omt * omt;
    }

    const workPreviewState = {
      activeWorkId: null,
      targetOpen: false,
      progress: 0,
      fromVal: 0,
      toVal: 0,
      startMs: 0,
      durationMs: PREVIEW_DURATION_MS,
      animating: false,
      lastNotifiedVal: -1,
      lastNotifiedOpen: false,
      lastNotifiedSettled: true,
      auraMesh: null,
      auraUniforms: null,
      restQuat: null,
      focusPos: null,
      focusQuat: null,
    };

    function notifyWorkPreview(settled) {
      if (typeof onWorkPreviewUpdate !== 'function') return;
      const val = workPreviewState.progress;
      const isOpen = workPreviewState.targetOpen;
      const isSettled = Boolean(settled);
      if (
        Math.abs(val - workPreviewState.lastNotifiedVal) < 1e-4 &&
        isOpen === workPreviewState.lastNotifiedOpen &&
        isSettled === workPreviewState.lastNotifiedSettled
      ) {
        return;
      }
      workPreviewState.lastNotifiedVal = val;
      workPreviewState.lastNotifiedOpen = isOpen;
      workPreviewState.lastNotifiedSettled = isSettled;
      onWorkPreviewUpdate(val, isOpen, isSettled);
    }

    // DOM label references
    const stationBtnMap = new Map();
    stationLabelEls.forEach((btn) => {
      if (btn && btn.dataset.station) {
        stationBtnMap.set(btn.dataset.station, btn);
      }
    });

    // Camera flight state (stationary at station view; zero cursor parallax)
    const camState = {
      pos: null,
      target: null,
      fromPos: null,
      fromTarget: null,
      toPos: null,
      toTarget: null,
      useKnightMove: false,
      cp1Pos: null,
      cp2Pos: null,
      cp1Target: null,
      cp2Target: null,
      flightT: 1,
      flightDuration: 1.05,
    };

    const portalTransit = {
      active: false,
      progress: 0,
      direction: 'idle', // 'idle' | 'entering' | 'leaving'
    };

    const swipeState = {
      down: false,
      startX: 0,
      startY: 0,
      moved: false,
      suppressClickUntil: 0,
    };

    function track(resource) {
      if (resource) disposables.push(resource);
      return resource;
    }

    function placeOnLandmarkRay(u, vImg, depthInFrontOfBackdrop) {
      const bx = (u - 0.5) * BG_W;
      const by = (0.5 - vImg) * BG_H;
      const totalDz = REF_CAM_Z - Z_BACK;
      const t = depthInFrontOfBackdrop / totalDz;
      return new THREE.Vector3(
        bx + (REF_CAM_X - bx) * t,
        by + (REF_CAM_Y - by) * t,
        Z_BACK + depthInFrontOfBackdrop
      );
    }

    function wingPoint(s, y = 0) {
      return new THREE.Vector3(
        WORKS_HINGE_X - s * WING_TX,
        y,
        Z_BACK - s * WING_TZ
      );
    }

    function intersectOverviewRayWithWing(u, vImg) {
      const bx = (u - 0.5) * BG_W;
      const by = (0.5 - vImg) * BG_H;
      const dx = bx - REF_CAM_X;
      const dy = by - REF_CAM_Y;
      const dz = Z_BACK - REF_CAM_Z;
      const denom = dx * WING_NX + dz * WING_NZ;
      const num = (WORKS_HINGE_X - REF_CAM_X) * WING_NX + (Z_BACK - REF_CAM_Z) * WING_NZ;
      const t = Math.abs(denom) > 1e-5 ? num / denom : 1;
      return new THREE.Vector3(
        REF_CAM_X + dx * t,
        REF_CAM_Y + dy * t,
        REF_CAM_Z + dz * t
      );
    }

    function createContactShadowMat() {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
      grad.addColorStop(0.0, 'rgba(138, 98, 42, 0.34)');
      grad.addColorStop(0.38, 'rgba(92, 68, 36, 0.20)');
      grad.addColorStop(0.75, 'rgba(54, 42, 28, 0.06)');
      grad.addColorStop(1.0, 'rgba(54, 42, 28, 0.0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      const tex = track(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      return track(new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      }));
    }

    function bakeSunlitEnvironment(matRenderer) {
      const pmrem = new THREE.PMREMGenerator(matRenderer);
      pmrem.compileEquirectangularShader();

      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0xFAF6EE);

      const domeGeo = new THREE.SphereGeometry(22, 28, 18);
      const domeMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `
          varying vec3 vPos;
          void main() {
            vPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vPos;
          void main() {
            vec3 d = normalize(vPos);
            vec3 sapphirePool = vec3(0.08, 0.18, 0.34);
            vec3 warmHorizon = vec3(0.985, 0.962, 0.918);
            vec3 champagneMid = vec3(0.955, 0.906, 0.818);
            vec3 skyCool = vec3(0.825, 0.885, 0.955);
            vec3 col = d.y < 0.0
              ? mix(warmHorizon, sapphirePool, clamp(-d.y * 2.0, 0.0, 0.80))
              : mix(warmHorizon, champagneMid, smoothstep(0.0, 0.42, d.y));
            if (d.y >= 0.0) {
              col = mix(col, skyCool, smoothstep(0.42, 1.0, d.y));
            }
            vec3 sunDir = normalize(vec3(0.45, 0.48, 0.72));
            float sun = pow(max(dot(d, sunDir), 0.0), 10.0);
            col += vec3(1.55, 1.38, 1.04) * sun;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));

      const panelGeos = [];
      const panelMats = [];
      const addStudioPanel = (w, h, pos, colorHex, intensity = 1.0) => {
        const g = new THREE.PlaneGeometry(w, h);
        const col = new THREE.Color(colorHex).multiplyScalar(intensity);
        const m = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set(pos[0], pos[1], pos[2]);
        mesh.lookAt(0, 0, 0);
        envScene.add(mesh);
        panelGeos.push(g);
        panelMats.push(m);
      };

      // Tuned to Intellectual_space_backdrop.png: warm golden ceiling cove & right sun, cool Oxford sky left
      addStudioPanel(14, 12, [10, 9, 10], 0xFFF2D2, 1.75);
      addStudioPanel(12, 10, [-11, 8, 11], 0xDCEAF8, 1.40);
      addStudioPanel(11, 9, [10, 6, -11], 0xF5D99B, 1.30);
      addStudioPanel(12, 9, [-13, 3, -4], 0xD6E4F4, 1.10);
      addStudioPanel(14, 9, [0, -10, 8], 0x16325C, 0.90);
      addStudioPanel(10, 7, [4, 12, 2], 0xFFEBC2, 1.25);
      addStudioPanel(9, 7, [-4, 11, -4], 0xDDE6F6, 1.0);
      addStudioPanel(16, 16, [0, -11, -4], 0x9C8156, 0.85);

      const rt = pmrem.fromScene(envScene, 0.035);
      domeGeo.dispose();
      domeMat.dispose();
      panelGeos.forEach((g) => g.dispose());
      panelMats.forEach((m) => m.dispose());
      pmrem.dispose();
      return rt;
    }

    function createMaterials() {
      return {
        contactShadow: createContactShadowMat(),
        gold: track(new THREE.MeshPhysicalMaterial({
          color: 0xE5B95C,
          metalness: 0.92,
          roughness: 0.21,
          clearcoat: 0.44,
          clearcoatRoughness: 0.14,
          envMapIntensity: 1.75,
        })),
        goldStarCardinal: track(new THREE.MeshPhysicalMaterial({
          color: 0xECD072,
          metalness: 0.88,
          roughness: 0.22,
          clearcoat: 0.42,
          clearcoatRoughness: 0.16,
          envMapIntensity: 1.85,
          flatShading: false,
        })),
        goldStarSideWall: track(new THREE.MeshPhysicalMaterial({
          color: 0xD6AE4A,
          metalness: 0.90,
          roughness: 0.26,
          clearcoat: 0.35,
          clearcoatRoughness: 0.18,
          envMapIntensity: 1.65,
          flatShading: false,
        })),
        goldStarDiagonal: track(new THREE.MeshPhysicalMaterial({
          color: 0xE2BC58,
          metalness: 0.89,
          roughness: 0.24,
          clearcoat: 0.40,
          clearcoatRoughness: 0.16,
          envMapIntensity: 1.75,
          flatShading: true,
        })),
        goldPocketWall: track(new THREE.MeshPhysicalMaterial({
          color: 0x6E4B17,
          metalness: 0.82,
          roughness: 0.38,
          clearcoat: 0.22,
          clearcoatRoughness: 0.24,
          envMapIntensity: 1.10,
          flatShading: false,
        })),
        goldPocketFloor: track(new THREE.MeshPhysicalMaterial({
          color: 0xC89B3C,
          metalness: 0.88,
          roughness: 0.28,
          clearcoat: 0.30,
          clearcoatRoughness: 0.20,
          envMapIntensity: 1.40,
        })),
        liquidGlassPearl: track(new THREE.MeshPhysicalMaterial({
          color: 0xEEF6FF,
          transmission: 0.88,
          transparent: false,
          opacity: 1.0,
          ior: 1.48,
          thickness: 0.90,
          roughness: 0.04,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 1.0,
          iridescenceIOR: 1.35,
          iridescenceThicknessRange: [200, 660],
          attenuationColor: new THREE.Color(0xBFE2FF),
          attenuationDistance: 0.95,
          envMapIntensity: 2.55,
        })),
        liquidGlassChampagne: track(new THREE.MeshPhysicalMaterial({
          color: 0xFFF2D6,
          transmission: 0.85,
          transparent: false,
          opacity: 1.0,
          ior: 1.48,
          thickness: 0.82,
          roughness: 0.05,
          metalness: 0.03,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 1.0,
          iridescenceIOR: 1.36,
          iridescenceThicknessRange: [260, 740],
          attenuationColor: new THREE.Color(0xF2C26B),
          attenuationDistance: 0.92,
          envMapIntensity: 2.45,
        })),
        liquidGlassSapphire: track(new THREE.MeshPhysicalMaterial({
          color: 0xCCE8FF,
          transmission: 0.85,
          transparent: false,
          opacity: 1.0,
          ior: 1.50,
          thickness: 0.88,
          roughness: 0.04,
          metalness: 0.03,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 1.0,
          iridescenceIOR: 1.38,
          iridescenceThicknessRange: [340, 820],
          attenuationColor: new THREE.Color(0x3E7ED2),
          attenuationDistance: 0.88,
          envMapIntensity: 2.55,
        })),
        contactFrostedSapphire: track(new THREE.MeshPhysicalMaterial({
          color: 0xCFE6FF,
          transmission: 0.84,
          transparent: false,
          opacity: 1.0,
          ior: 1.49,
          thickness: 0.62,
          roughness: 0.14,
          metalness: 0.02,
          clearcoat: 0.95,
          clearcoatRoughness: 0.05,
          iridescence: 0.95,
          iridescenceIOR: 1.37,
          iridescenceThicknessRange: [260, 760],
          attenuationColor: new THREE.Color(0x5A96E3),
          attenuationDistance: 0.90,
          envMapIntensity: 2.45,
        })),
        contactOpticalGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0xEDF6FF,
          transmission: 0.90,
          transparent: false,
          opacity: 1.0,
          ior: 1.50,
          thickness: 0.55,
          roughness: 0.04,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 1.0,
          iridescenceIOR: 1.36,
          iridescenceThicknessRange: [220, 680],
          attenuationColor: new THREE.Color(0x9BCBFF),
          attenuationDistance: 1.05,
          envMapIntensity: 2.55,
        })),
        goldWire: track(new THREE.MeshPhysicalMaterial({
          color: 0xE8C266,
          metalness: 0.93,
          roughness: 0.18,
          clearcoat: 0.50,
          clearcoatRoughness: 0.12,
          envMapIntensity: 1.90,
        })),
        letterPaper: track(new THREE.MeshStandardMaterial({
          color: 0xFAF6EC,
          roughness: 0.86,
          metalness: 0.02,
          envMapIntensity: 0.65,
        })),
      };
    }

    function createCausticDiscMat(phaseOffset = 0, mode = 'iridescent') {
      const uniforms = {
        uTime: { value: 0 },
        uHover: { value: 0 },
        uPhase: { value: phaseOffset },
        uMode: { value: mode === 'gold' ? 1.0 : 0.0 },
      };
      shaderUniforms.push(uniforms);

      return track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uHover;
          uniform float uPhase;
          uniform float uMode;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float a = atan(p.y, p.x);
            float warp = sin(a * 4.0 + uTime * 0.95 + uPhase) * 0.065 + cos(a * 7.0 - uTime * 0.72) * 0.035;
            float ring1 = exp(-pow((r + warp - 0.58) * 10.5, 2.0));
            float ring2 = exp(-pow((r - warp * 0.85 - 0.34) * 12.5, 2.0));
            float core = exp(-r * r * 5.2);
            float edgeFade = smoothstep(1.0, 0.54, r);

            vec3 pearlCol = vec3(0.99, 0.97, 0.92);
            vec3 goldCol = vec3(0.90, 0.72, 0.36);
            vec3 cyanCol = vec3(0.45, 0.82, 0.98);
            vec3 amethystCol = vec3(0.76, 0.68, 0.95);

            float iri = sin(a * 2.0 + r * 5.0 - uTime * 0.8 + uPhase) * 0.5 + 0.5;
            vec3 iridMix = mix(mix(cyanCol, amethystCol, iri), goldCol, clamp(ring1 * 0.55 + core * 0.5, 0.0, 1.0));
            iridMix = mix(iridMix, pearlCol, 0.32);

            vec3 goldOnly = mix(goldCol, pearlCol, core * 0.65);
            vec3 col = mix(iridMix, goldOnly, uMode);

            float baseOp = mix(0.42, 0.28, uMode);
            float intensity = (ring1 * 0.52 + ring2 * 0.40 + core * 0.32) * edgeFade * (baseOp + uHover * 0.34);
            gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.74));
          }
        `,
      }));
    }

    /* ----------------------------------------------------------------------
       1. Photorealistic Sanctuary Backdrop + Live Water Ripples, Caustics & Dust Motes
       ---------------------------------------------------------------------- */
    function buildSanctuaryBackdrop() {
      const dummyTex = track(new THREE.DataTexture(new Uint8Array([244, 239, 229, 255]), 1, 1));
      dummyTex.colorSpace = THREE.SRGBColorSpace;
      dummyTex.needsUpdate = true;

      backdropUniforms = {
        uMap: { value: dummyTex },
        uTime: { value: 0 },
        uReduced: { value: isReduced() ? 1.0 : 0.0 },
        uLoaded: { value: 0.0 },
      };
      shaderUniforms.push(backdropUniforms);

      const maxAniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
      const loader = new THREE.TextureLoader();
      loader.load(
        './assets/intellectual-space-backdrop.png',
        (tex) => {
          if (disposed) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = maxAniso;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.needsUpdate = true;
          track(tex);
          backdropUniforms.uMap.value = tex;
          backdropUniforms.uLoaded.value = 1.0;
          backdropLoaded = true;
          if (initialized && active && !suspended) {
            renderOneFrame();
          }
          resolveBackdropReady(true);
        },
        undefined,
        (err) => {
          console.error('Failed to load intellectual-space-backdrop.png:', err);
          resolveBackdropReady(false);
        }
      );

      const backdropSampleFn = `
        vec3 sampleSanctuaryBackdrop(vec2 baseUv) {
          if (uLoaded < 0.5) {
            return mix(vec3(0.957, 0.937, 0.898), vec3(0.898, 0.922, 0.957), smoothstep(0.15, 0.85, baseUv.y));
          }

          float u = baseUv.x;
          float vImg = 1.0 - baseUv.y;

          // Perspective-matched coping rim curve for foreground reflecting pool
          float poolRimV = 0.748 + 0.390 * pow(max(0.0, 0.85 - u), 2.0) + 0.280 * pow(max(0.0, u - 0.85), 2.0);
          float waterMask = smoothstep(poolRimV - 0.002, poolRimV + 0.016, vImg);
          float depthInPool = clamp((vImg - poolRimV) / 0.25, 0.0, 1.0);

          vec2 sampleUv = baseUv;
          float rippleCrest = 0.0;
          float swellBand = 0.0;

          if (uReduced < 0.5 && waterMask > 0.001) {
            float perspY = pow(max(depthInPool, 0.01), 0.72);
            float swell = sin(u * 22.0 + uTime * 0.58 + perspY * 11.0) * 0.62
                        + cos(u * 35.0 - uTime * 0.44 + perspY * 18.0) * 0.38;
            float capillary = sin(u * 68.0 - uTime * 0.92 + perspY * 42.0) * 0.55
                            + cos(u * 108.0 + uTime * 1.12 - perspY * 64.0) * 0.45;
            float waveY = cos(perspY * 26.0 - uTime * 0.76 + u * 14.0) * 0.60
                        + sin(perspY * 48.0 + uTime * 0.98 - u * 21.0) * 0.40;

            float amp = waterMask * (0.28 + 0.72 * depthInPool);
            float dx = (swell * 0.55 + capillary * 0.45) * 0.0015 * amp;
            float dy = (waveY * 0.65 + swell * 0.35) * 0.0024 * amp;
            sampleUv += vec2(dx, dy);
            float maxWaterUvY = 1.0 - poolRimV - 0.003;
            sampleUv.y = min(sampleUv.y, mix(sampleUv.y, maxWaterUvY, smoothstep(0.25, 0.9, waterMask)));
            sampleUv = clamp(sampleUv, vec2(0.001), vec2(0.999));

            rippleCrest = clamp((swell * 0.45 + capillary * 0.35 + waveY * 0.20) * 0.5 + 0.5, 0.0, 1.0);
            swellBand = smoothstep(0.35, 0.95, swell * 0.5 + 0.5);
          }

          vec3 col = texture2D(uMap, sampleUv).rgb;

          if (uReduced < 0.5) {
            float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
            float glintZone = smoothstep(0.42, 0.94, u) * waterMask * smoothstep(0.48, 0.88, lum);
            col += vec3(1.0, 0.95, 0.84) * pow(rippleCrest, 3.4) * glintZone * 0.115;

            float skySheen = waterMask * smoothstep(0.32, 0.75, lum) * swellBand;
            col += vec3(0.86, 0.93, 1.0) * skySheen * 0.042;

            float floorMask = smoothstep(0.08, 0.20, u)
                            * (1.0 - smoothstep(0.50, 0.66, u))
                            * smoothstep(0.65, 0.70, vImg)
                            * (1.0 - smoothstep(poolRimV - 0.025, poolRimV - 0.004, vImg));
            float causticWave = (sin(u * 26.0 - uTime * 0.75 + vImg * 18.0) * 0.5 + 0.5)
                              * (cos(u * 19.0 + uTime * 0.52 - vImg * 22.0) * 0.5 + 0.5);
            col += vec3(1.0, 0.95, 0.86) * causticWave * floorMask * 0.038;
          }

          return col;
        }
      `;

      const bgGeo = track(new THREE.PlaneGeometry(BG_W, BG_H, 1, 1));
      const bgMat = track(new THREE.ShaderMaterial({
        uniforms: backdropUniforms,
        toneMapped: false,
        depthWrite: true,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          uniform float uTime;
          uniform float uReduced;
          uniform float uLoaded;
          varying vec2 vUv;
          ${backdropSampleFn}
          void main() {
            gl_FragColor = vec4(sampleSanctuaryBackdrop(vUv), 1.0);
            #include <colorspace_fragment>
          }
        `,
      }));
      const bgMesh = new THREE.Mesh(bgGeo, bgMat);
      bgMesh.position.set(0, 0, Z_BACK);
      bgMesh.renderOrder = -10;
      scene.add(bgMesh);

      // Seamless 70-degree folded Left Architectural Wing (Tom Tower panoramic window + shelf)
      const leftWingGeo = track(new THREE.PlaneGeometry(WING_W, WING_H, 1, 1));
      const leftWingUniforms = {
        uMap: backdropUniforms.uMap,
        uTime: backdropUniforms.uTime,
        uReduced: backdropUniforms.uReduced,
        uLoaded: backdropUniforms.uLoaded,
        uRefCam: { value: new THREE.Vector3(REF_CAM_X, REF_CAM_Y, REF_CAM_Z) },
        uZBack: { value: Z_BACK },
        uBgSize: { value: new THREE.Vector2(BG_W, BG_H) },
      };
      const leftWingMat = track(new THREE.ShaderMaterial({
        uniforms: leftWingUniforms,
        toneMapped: false,
        depthWrite: true,
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          uniform float uTime;
          uniform float uReduced;
          uniform float uLoaded;
          uniform vec3 uRefCam;
          uniform float uZBack;
          uniform vec2 uBgSize;
          varying vec3 vWorldPos;
          ${backdropSampleFn}
          void main() {
            vec3 ray = vWorldPos - uRefCam;
            float tProj = (uZBack - uRefCam.z) / min(ray.z, -0.001);
            vec2 backXY = uRefCam.xy + ray.xy * tProj;
            vec2 projUv = clamp(backXY / uBgSize + 0.5, vec2(0.001), vec2(0.999));
            gl_FragColor = vec4(sampleSanctuaryBackdrop(projUv), 1.0);
            #include <colorspace_fragment>
          }
        `,
      }));
      const leftWingMesh = new THREE.Mesh(leftWingGeo, leftWingMat);
      leftWingMesh.position.copy(wingPoint(WING_W * 0.5, 0));
      leftWingMesh.rotation.y = WORKS_WING_ANGLE_RAD;
      leftWingMesh.renderOrder = -9;
      scene.add(leftWingMesh);

      // ~52 slow-drifting sunlit golden dust motes in 3D space in front of the backdrop
      const moteCount = 52;
      const motePos = new Float32Array(moteCount * 3);
      const moteSeed = new Float32Array(moteCount);
      for (let i = 0; i < moteCount; i += 1) {
        const u1 = ((i * 0.6180339887) % 1);
        const u2 = ((i * 0.3819660113 + 0.17) % 1);
        const u3 = ((i * 0.7548776662 + 0.41) % 1);
        motePos[i * 3] = -10.5 + u1 * 21.0;
        motePos[i * 3 + 1] = -3.2 + u2 * 8.0;
        motePos[i * 3 + 2] = -11.2 + u3 * 5.7;
        moteSeed[i] = i * 1.37;
      }
      const moteGeo = track(new THREE.BufferGeometry());
      moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
      moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeed, 1));

      const moteUniforms = { uTime: { value: 0 }, uReduced: { value: isReduced() ? 1.0 : 0.0 } };
      shaderUniforms.push(moteUniforms);

      const moteMat = track(new THREE.ShaderMaterial({
        uniforms: moteUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          attribute float aSeed;
          uniform float uTime;
          uniform float uReduced;
          varying float vAlpha;
          void main() {
            vec3 p = position;
            float t = uReduced > 0.5 ? 0.0 : uTime;
            p.x += sin(t * 0.24 + aSeed) * 0.32;
            p.y += sin(t * 0.31 + aSeed * 1.7) * 0.20;
            p.z += cos(t * 0.20 + aSeed * 1.3) * 0.26;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = clamp(24.0 / max(-mv.z, 1.0), 1.8, 4.8);
            vAlpha = 0.20 + 0.26 * (sin(t * 0.85 + aSeed * 2.1) * 0.5 + 0.5);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          varying float vAlpha;
          void main() {
            vec2 c = gl_PointCoord - 0.5;
            float r = length(c);
            if (r > 0.5) discard;
            float soft = smoothstep(0.5, 0.05, r);
            gl_FragColor = vec4(1.0, 0.92, 0.72, soft * vAlpha);
          }
        `,
      }));
      const motes = new THREE.Points(moteGeo, moteMat);
      motes.renderOrder = 2;
      scene.add(motes);
    }

    /* ----------------------------------------------------------------------
       2. Center Circular Dais (About): Seamless 3D 8-Pointed Star & Carved AD Pocket
       ---------------------------------------------------------------------- */
    function createCardinalStarShape(R_V, R_H, IN_C) {
      // Exact CCW 8-vertex cardinal star silhouette from AD GS7 Logo .stl (zero top hole, zero prism creases)
      const star = new THREE.Shape();
      star.moveTo(0, R_V);
      star.lineTo(-IN_C, IN_C);
      star.lineTo(-R_H, 0);
      star.lineTo(-IN_C, -IN_C);
      star.lineTo(0, -R_V);
      star.lineTo(IN_C, -IN_C);
      star.lineTo(R_H, 0);
      star.lineTo(IN_C, IN_C);
      star.closePath();
      return star;
    }

    function createUnifiedCardinalSideWall(mats, R_V, R_H, IN_C, Z_FACE) {
      // Monolithic outer side walls spanning z in [-Z_FACE, +Z_FACE] with zero horizontal layer seams
      const verts = [
        [0, R_V],
        [-IN_C, IN_C],
        [-R_H, 0],
        [-IN_C, -IN_C],
        [0, -R_V],
        [IN_C, -IN_C],
        [R_H, 0],
        [IN_C, IN_C],
      ];
      const positions = new Float32Array(verts.length * 6 * 3);
      const normals = new Float32Array(verts.length * 6 * 3);
      let ptr = 0;

      for (let i = 0; i < verts.length; i += 1) {
        const p0 = verts[i];
        const p1 = verts[(i + 1) % verts.length];
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = dy / len;
        const ny = -dx / len;

        const quadVerts = [
          p0[0], p0[1], Z_FACE,
          p0[0], p0[1], -Z_FACE,
          p1[0], p1[1], -Z_FACE,
          p0[0], p0[1], Z_FACE,
          p1[0], p1[1], -Z_FACE,
          p1[0], p1[1], Z_FACE,
        ];

        for (let k = 0; k < 6; k += 1) {
          positions[ptr] = quadVerts[k * 3];
          positions[ptr + 1] = quadVerts[k * 3 + 1];
          positions[ptr + 2] = quadVerts[k * 3 + 2];
          normals[ptr] = nx;
          normals[ptr + 1] = ny;
          normals[ptr + 2] = 0;
          ptr += 3;
        }
      }

      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      return new THREE.Mesh(geo, mats.goldStarSideWall);
    }

    function assignCardinalFaceplateGroups(geo) {
      // Filter ExtrudeGeometry into 2 clean contiguous groups, discarding hidden back caps & outer perimeter walls:
      // 0: flat front cap (+Z), 1: inner carved AD/slot pocket walls
      const posAttr = geo.getAttribute('position');
      const normAttr = geo.getAttribute('normal');
      const uvAttr = geo.getAttribute('uv');
      if (!posAttr || !normAttr) return;

      const buckets = [[], []];
      const triCount = Math.floor(posAttr.count / 3);
      for (let t = 0; t < triCount; t += 1) {
        const i0 = t * 3;
        const nz = normAttr.getZ(i0);
        if (nz > 0.5) {
          buckets[0].push(t);
        } else if (Math.abs(nz) <= 0.5) {
          const mx = (posAttr.getX(i0) + posAttr.getX(i0 + 1) + posAttr.getX(i0 + 2)) / 3;
          const my = (posAttr.getY(i0) + posAttr.getY(i0 + 1) + posAttr.getY(i0 + 2)) / 3;
          if (Math.max(Math.abs(mx), Math.abs(my)) < 0.34) {
            buckets[1].push(t);
          }
        }
      }

      const totalKeptVerts = (buckets[0].length + buckets[1].length) * 3;
      const newPos = new Float32Array(totalKeptVerts * 3);
      const newNorm = new Float32Array(totalKeptVerts * 3);
      const newUv = uvAttr ? new Float32Array(totalKeptVerts * 2) : null;

      geo.clearGroups();
      let writeVert = 0;
      buckets.forEach((tris, matIdx) => {
        if (tris.length === 0) return;
        const start = writeVert;
        for (let k = 0; k < tris.length; k += 1) {
          const srcBase = tris[k] * 3;
          for (let v = 0; v < 3; v += 1) {
            const si = srcBase + v;
            const di = writeVert + v;
            newPos[di * 3] = posAttr.getX(si);
            newPos[di * 3 + 1] = posAttr.getY(si);
            newPos[di * 3 + 2] = posAttr.getZ(si);
            newNorm[di * 3] = normAttr.getX(si);
            newNorm[di * 3 + 1] = normAttr.getY(si);
            newNorm[di * 3 + 2] = normAttr.getZ(si);
            if (newUv && uvAttr) {
              newUv[di * 2] = uvAttr.getX(si);
              newUv[di * 2 + 1] = uvAttr.getY(si);
            }
          }
          writeVert += 3;
        }
        geo.addGroup(start, writeVert - start, matIdx);
      });

      geo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
      if (newUv) geo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
    }

    function createCarvedCardinalFaceplate(mats, R_V, R_H, IN_C, D_POCKET) {
      const group = new THREE.Group();
      const outerStar = createCardinalStarShape(R_V, R_H, IN_C);

      // Hole 1 — Carved "A" silhouette (STL front-face proportions)
      const aHole = new THREE.Path();
      aHole.moveTo(-0.282, -0.132);
      aHole.lineTo(-0.164, -0.132);
      aHole.lineTo(-0.164, -0.004);
      aHole.lineTo(-0.060, -0.004);
      aHole.lineTo(-0.060, -0.132);
      aHole.lineTo(0.048, -0.132);
      aHole.lineTo(-0.104, 0.250);
      aHole.lineTo(-0.120, 0.250);
      aHole.closePath();
      outerStar.holes.push(aHole);

      // Hole 2 — Carved "D" silhouette (STL front-face smooth arc)
      const dHole = new THREE.Path();
      dHole.moveTo(0.076, -0.132);
      dHole.lineTo(0.102, -0.132);
      dHole.absarc(0.102, 0.059, 0.191, -Math.PI * 0.5, Math.PI * 0.5, false);
      dHole.lineTo(0.076, 0.250);
      dHole.closePath();
      outerStar.holes.push(dHole);

      // Hole 3 — Clean minimal horizontal underline pocket slot
      const barHole = new THREE.Path();
      barHole.moveTo(-0.305, -0.208);
      barHole.lineTo(0.305, -0.208);
      barHole.lineTo(0.305, -0.158);
      barHole.lineTo(-0.305, -0.158);
      barHole.closePath();
      outerStar.holes.push(barHole);

      const faceGeo = track(new THREE.ExtrudeGeometry(outerStar, {
        depth: D_POCKET,
        bevelEnabled: false,
        curveSegments: 32,
      }));
      assignCardinalFaceplateGroups(faceGeo);
      group.add(new THREE.Mesh(faceGeo, [mats.goldStarCardinal, mats.goldPocketWall]));

      // Recessed pocket floors inside A, D, and clean minimal underline slot at z = 0
      const aFloorShape = new THREE.Shape();
      aFloorShape.moveTo(-0.282, -0.132);
      aFloorShape.lineTo(-0.164, -0.132);
      aFloorShape.lineTo(-0.164, -0.004);
      aFloorShape.lineTo(-0.060, -0.004);
      aFloorShape.lineTo(-0.060, -0.132);
      aFloorShape.lineTo(0.048, -0.132);
      aFloorShape.lineTo(-0.104, 0.250);
      aFloorShape.lineTo(-0.120, 0.250);
      aFloorShape.closePath();
      group.add(new THREE.Mesh(track(new THREE.ShapeGeometry(aFloorShape, 12)), mats.goldPocketFloor));

      const dFloorShape = new THREE.Shape();
      dFloorShape.moveTo(0.076, -0.132);
      dFloorShape.lineTo(0.102, -0.132);
      dFloorShape.absarc(0.102, 0.059, 0.191, -Math.PI * 0.5, Math.PI * 0.5, false);
      dFloorShape.lineTo(0.076, 0.250);
      dFloorShape.closePath();
      group.add(new THREE.Mesh(track(new THREE.ShapeGeometry(dFloorShape, 32)), mats.goldPocketFloor));

      const barFloorMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(0.610, 0.050)), mats.goldPocketFloor);
      barFloorMesh.position.set(0, -0.183, 0);
      group.add(barFloorMesh);

      const islandOpts = {
        depth: D_POCKET - 0.001,
        bevelEnabled: false,
        curveSegments: 28,
      };
      const islandMats = [mats.goldStarCardinal, mats.goldPocketWall];

      // Flush counter island inside "A"
      const aIsland = new THREE.Shape();
      aIsland.moveTo(-0.158, 0.052);
      aIsland.lineTo(-0.066, 0.052);
      aIsland.lineTo(-0.112, 0.152);
      aIsland.closePath();
      const aIslandGeo = track(new THREE.ExtrudeGeometry(aIsland, islandOpts));
      aIslandGeo.translate(0, 0, 0.001);
      group.add(new THREE.Mesh(aIslandGeo, islandMats));

      // Flush counter island inside "D"
      const dIsland = new THREE.Shape();
      dIsland.moveTo(0.130, -0.052);
      dIsland.absarc(0.130, 0.063, 0.115, -Math.PI * 0.5, Math.PI * 0.5, false);
      dIsland.closePath();
      const dIslandGeo = track(new THREE.ExtrudeGeometry(dIsland, islandOpts));
      dIslandGeo.translate(0, 0, 0.001);
      group.add(new THREE.Mesh(dIslandGeo, islandMats));

      return group;
    }

    function buildDiagonalRays(mats, Z_STEP) {
      const group = new THREE.Group();
      const diagDepth = Z_STEP * 2;
      const quadrants = [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ];

      quadrants.forEach(([sx, sy]) => {
        const inner = [sx * 0.22, sy * 0.22];
        const horiz = [sx * 0.548, sy * 0.187];
        const tip = [sx * 0.942, sy * 0.928];
        const vert = [sx * 0.197, sy * 0.532];
        const pts = (sx * sy > 0) ? [inner, horiz, tip, vert] : [inner, vert, tip, horiz];

        const rayShape = new THREE.Shape();
        rayShape.moveTo(pts[0][0], pts[0][1]);
        rayShape.lineTo(pts[1][0], pts[1][1]);
        rayShape.lineTo(pts[2][0], pts[2][1]);
        rayShape.lineTo(pts[3][0], pts[3][1]);
        rayShape.closePath();

        const rayGeo = track(new THREE.ExtrudeGeometry(rayShape, {
          depth: diagDepth,
          bevelEnabled: false,
        }));
        rayGeo.translate(0, 0, -diagDepth * 0.5);
        group.add(new THREE.Mesh(rayGeo, [mats.goldStarDiagonal, mats.goldStarSideWall]));
      });

      return group;
    }

    function buildSculptedGoldStar(mats) {
      const starRoot = new THREE.Group();

      // Normalized exact front-STL proportions (R_V = 1.32, zero top hole, zero prism ridge creases)
      const R_V = 1.320;
      const R_H = 1.236;
      const IN_C = 0.264;
      const Z_FACE = 0.218;
      const Z_STEP = 0.074;
      const D_POCKET = Z_FACE - Z_STEP;

      // 1. Unified seamless outer side walls spanning full star thickness [-Z_FACE, +Z_FACE]
      starRoot.add(createUnifiedCardinalSideWall(mats, R_V, R_H, IN_C, Z_FACE));

      // 2. Identical true front-STL carved cardinal faceplates on BOTH front (+Z) and back (-Z, non-mirrored)
      const frontFace = createCarvedCardinalFaceplate(mats, R_V, R_H, IN_C, D_POCKET);
      frontFace.position.z = Z_STEP;
      starRoot.add(frontFace);

      const backFace = createCarvedCardinalFaceplate(mats, R_V, R_H, IN_C, D_POCKET);
      backFace.position.z = -Z_STEP;
      backFace.rotation.y = Math.PI;
      starRoot.add(backFace);

      // 3. Four stepped diagonal rays emerging between the cardinal points at the middle Z layer
      starRoot.add(buildDiagonalRays(mats, Z_STEP));

      let totalTris = 0;
      starRoot.traverse((obj) => {
        if (obj.isMesh && obj.geometry) {
          const g = obj.geometry;
          const pos = g.getAttribute('position');
          totalTris += g.index
            ? Math.floor(g.index.count / 3)
            : (pos ? Math.floor(pos.count / 3) : 0);
        }
      });

      starLoaded = true;
      return { starRoot, totalTris };
    }

    function buildAboutDais(mats) {
      // Soft golden contact shadow & subtle caustic projected onto the central circular dais in the backdrop
      const daisSpotPos = placeOnLandmarkRay(0.630, 0.674, 0.14);

      starShadowMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(2.50, 0.56)), mats.contactShadow);
      starShadowMesh.position.copy(daisSpotPos);
      starShadowMesh.position.z += 0.02;
      scene.add(starShadowMesh);

      starCausticMesh = new THREE.Mesh(
        track(new THREE.PlaneGeometry(2.60, 0.58)),
        createCausticDiscMat(0.2, 'gold')
      );
      starCausticMesh.position.copy(daisSpotPos);
      starCausticMesh.position.z += 0.04;
      scene.add(starCausticMesh);

      // True 3D 18k gold 8-pointed CAD star with carved non-mirrored AD pocket on both sides
      const starPos = placeOnLandmarkRay(0.630, 0.546, 1.55);
      starPhysics.baseY = starPos.y;

      starAxisX = new THREE.Vector3(1, 0, 0);
      starAxisY = new THREE.Vector3(0, 1, 0);
      starDeltaQuat = new THREE.Quaternion();
      starPhysics.quat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(starPhysics.rotX, starPhysics.rotY, 0, 'YXZ')
      );

      starGroup = new THREE.Group();
      starGroup.position.copy(starPos);
      starGroup.quaternion.copy(starPhysics.quat);
      scene.add(starGroup);

      // Offset directional studio lights so left/right & top/bottom creased halves catch distinct planar gold shades
      const starKey = new THREE.PointLight(0xFFF4D6, 1.85, 11, 1.5);
      starKey.position.set(starPos.x - 2.6, starPos.y + 2.2, starPos.z + 3.4);
      scene.add(starKey);

      const starFill = new THREE.PointLight(0xE6ECF8, 1.15, 11, 1.5);
      starFill.position.set(starPos.x + 2.8, starPos.y - 0.4, starPos.z + 2.8);
      scene.add(starFill);

      const starRim = new THREE.PointLight(0xFFF6DF, 1.45, 10, 1.5);
      starRim.position.set(starPos.x - 1.5, starPos.y + 1.6, starPos.z - 2.2);
      scene.add(starRim);

      const { starRoot, totalTris } = buildSculptedGoldStar(mats);
      starGroup.add(starRoot);
      starMeshRef = starRoot;
      starTriangleCount = totalTris;

      stationAnchors.about = placeOnLandmarkRay(0.630, 0.415, 1.55);

      starCollider = new THREE.Mesh(
        track(new THREE.SphereGeometry(1.42, 16, 12)),
        track(new THREE.MeshBasicMaterial({ visible: false }))
      );
      starCollider.position.copy(starPos);
      starCollider.userData = { kind: 'star', station: 'about' };
      scene.add(starCollider);
      colliders.push(starCollider);
    }

    /* ----------------------------------------------------------------------
       3. Left Cantilevered Shelf (Works): 4 Iridescent Liquid-Glass Sculptures
       ---------------------------------------------------------------------- */
    function buildUnifiedWorkSculpture(motif, mats) {
      const holo = new THREE.Group();
      holo.scale.setScalar(0.78);

      if (motif === 'aero-pde') {
        for (let r = 0; r < 2; r += 1) {
          const pts = [];
          for (let i = 0; i <= 32; i += 1) {
            const u = i / 32;
            const x = (u - 0.5) * 0.98;
            const env = Math.sin(u * Math.PI);
            const y = Math.sin(u * Math.PI * 2.4 + r * Math.PI) * 0.23 * env;
            const z = Math.cos(u * Math.PI * 2.0 + r * 1.2) * 0.17 * env;
            pts.push(new THREE.Vector3(x, y, z));
          }
          const c = new THREE.CatmullRomCurve3(pts);
          const tube = new THREE.Mesh(
            track(new THREE.TubeGeometry(c, 48, 0.068 - r * 0.014, 18, false)),
            r === 0 ? mats.liquidGlassPearl : mats.liquidGlassChampagne
          );
          holo.add(tube);
        }

        const prismGeo = track(new THREE.OctahedronGeometry(0.19, 1));
        prismGeo.scale(0.84, 1.48, 0.72);
        holo.add(new THREE.Mesh(prismGeo, mats.liquidGlassSapphire));

        const nodeGeo = track(new THREE.SphereGeometry(0.052, 18, 14));
        for (let n = 0; n < 3; n += 1) {
          const orb = new THREE.Mesh(nodeGeo, mats.gold);
          orb.position.set((n - 1) * 0.31, (n === 1 ? 0.17 : -0.11), 0.09 * (n - 1));
          holo.add(orb);
        }
      } else if (motif === 'quantum-bifurcation') {
        for (let b = 0; b < 2; b += 1) {
          const sign = b === 0 ? 1 : -1;
          const pts = [];
          for (let i = 0; i <= 30; i += 1) {
            const u = i / 30;
            const x = (u - 0.5) * 0.94;
            const split = Math.pow(Math.max(0, u - 0.14) / 0.86, 0.9) * 0.29 * sign;
            const y = split + Math.sin(u * 7.5 + b * 2.0) * 0.06;
            const z = Math.cos(u * 6.0 + b) * 0.15 * Math.sin(u * Math.PI);
            pts.push(new THREE.Vector3(x, y, z));
          }
          const c = new THREE.CatmullRomCurve3(pts);
          holo.add(new THREE.Mesh(
            track(new THREE.TubeGeometry(c, 44, 0.058, 18, false)),
            b === 0 ? mats.liquidGlassPearl : mats.liquidGlassChampagne
          ));
        }

        const r1 = new THREE.Mesh(track(new THREE.TorusGeometry(0.35, 0.012, 12, 56)), mats.gold);
        r1.rotation.x = 1.05;
        r1.rotation.y = 0.35;
        holo.add(r1);

        const r2 = new THREE.Mesh(track(new THREE.TorusGeometry(0.25, 0.010, 12, 48)), mats.gold);
        r2.rotation.x = -1.15;
        r2.rotation.y = -0.45;
        r2.position.x = 0.08;
        holo.add(r2);

        const saddleGeo = track(new THREE.SphereGeometry(0.135, 24, 18));
        saddleGeo.scale(1.15, 0.92, 0.92);
        const saddle = new THREE.Mesh(saddleGeo, mats.liquidGlassSapphire);
        saddle.position.x = -0.17;
        holo.add(saddle);
      } else if (motif === 'qec-lattice') {
        holo.add(new THREE.Mesh(track(new THREE.OctahedronGeometry(0.36, 0)), mats.liquidGlassSapphire));
        holo.add(new THREE.Mesh(track(new THREE.OctahedronGeometry(0.22, 0)), mats.liquidGlassPearl));
        holo.add(new THREE.Mesh(track(new THREE.OctahedronGeometry(0.10, 0)), mats.gold));

        const gyro = new THREE.Mesh(track(new THREE.TorusGeometry(0.47, 0.013, 12, 56)), mats.gold);
        gyro.rotation.x = 1.18;
        holo.add(gyro);

        const nodeGeo = track(new THREE.SphereGeometry(0.042, 16, 12));
        [[0, 0.36, 0], [0, -0.36, 0], [0.36, 0, 0], [-0.36, 0, 0], [0, 0, 0.36], [0, 0, -0.36]].forEach((p, k) => {
          const s = new THREE.Mesh(nodeGeo, k % 2 === 0 ? mats.gold : mats.liquidGlassPearl);
          s.position.set(p[0], p[1], p[2]);
          holo.add(s);
        });
      } else {
        for (let e = 0; e < 4; e += 1) {
          const ang = (e / 4) * Math.PI * 2 + Math.PI / 4;
          const pts = [
            new THREE.Vector3(-0.41, Math.cos(ang) * 0.29, Math.sin(ang) * 0.29),
            new THREE.Vector3(0, Math.cos(ang) * 0.16, Math.sin(ang) * 0.16),
            new THREE.Vector3(0.41, Math.cos(ang) * 0.29, Math.sin(ang) * 0.29),
          ];
          const c = new THREE.CatmullRomCurve3(pts);
          holo.add(new THREE.Mesh(track(new THREE.TubeGeometry(c, 28, 0.014, 10, false)), mats.gold));
        }

        const envGeo = track(new THREE.SphereGeometry(0.28, 28, 20));
        envGeo.scale(1.62, 0.56, 0.56);
        holo.add(new THREE.Mesh(envGeo, mats.liquidGlassPearl));

        const ionGeo = track(new THREE.SphereGeometry(0.046, 16, 12));
        [-0.27, -0.135, 0, 0.135, 0.27].forEach((ix) => {
          const ion = new THREE.Mesh(ionGeo, mats.gold);
          ion.position.x = ix;
          holo.add(ion);
        });
      }

      return holo;
    }

    function createWorkAuraMat() {
      const uniforms = {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      };
      shaderUniforms.push(uniforms);
      workPreviewState.auraUniforms = uniforms;

      return track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uIntensity;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float a = atan(p.y, p.x);
            float shimmer = 0.88 + 0.12 * sin(a * 3.0 + uTime * 0.9) * cos(r * 5.0 - uTime * 0.7);
            float core = exp(-r * r * 4.0);
            float halo = exp(-pow(max(r - 0.36, 0.0) * 2.8, 2.0)) * smoothstep(1.0, 0.35, r);
            vec3 pearl = vec3(1.0, 0.98, 0.94);
            vec3 champagne = vec3(0.92, 0.76, 0.44);
            vec3 cyan = vec3(0.48, 0.78, 0.96);
            float mixWave = sin(a * 2.0 - uTime * 0.65) * 0.5 + 0.5;
            vec3 col = mix(champagne, cyan, mixWave * 0.62);
            col = mix(col, pearl, core * 0.72);
            float alpha = (core * 0.46 + halo * 0.34) * shimmer * uIntensity;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
          }
        `,
      }));
    }

    function buildWorksWing(mats) {
      if (worksWingGroup) return;
      const wingGroup = new THREE.Group();
      worksWingGroup = wingGroup;
      scene.add(wingGroup);

      if (!workPreviewState.auraMesh) {
        const auraMesh = new THREE.Mesh(
          track(new THREE.PlaneGeometry(1.0, 1.0)),
          createWorkAuraMat()
        );
        auraMesh.visible = false;
        auraMesh.renderOrder = 1;
        scene.add(auraMesh);
        workPreviewState.auraMesh = auraMesh;
      }

      // Calibrated along the angled left architectural wing in Intellectual_space_backdrop.png
      const specs = [
        { u: 0.148, vShelf: 0.641 },
        { u: 0.201, vShelf: 0.633 },
        { u: 0.255, vShelf: 0.625 },
        { u: 0.308, vShelf: 0.617 },
      ];

      const items = worksData.slice(0, 4);
      items.forEach((work, idx) => {
        const sp = specs[idx] || specs[specs.length - 1];
        const wallPt = intersectOverviewRayWithWing(sp.u, sp.vShelf);
        const shelfPos = wallPt.clone().add(new THREE.Vector3(WING_NX * 0.34, 0, WING_NZ * 0.34));
        const floatPos = wallPt.clone().add(new THREE.Vector3(WING_NX * 0.54, 0.62, WING_NZ * 0.54));
        const labelPos = wallPt.clone().add(new THREE.Vector3(WING_NX * 0.54, -0.16, WING_NZ * 0.54));

        // Luminous iridescent caustic disc resting flat on the angled cantilevered shelf
        const causticDisc = new THREE.Mesh(
          track(new THREE.PlaneGeometry(1.08, 0.72)),
          createCausticDiscMat(idx * 1.25, 'iridescent')
        );
        causticDisc.rotation.order = 'YXZ';
        causticDisc.rotation.y = WORKS_WING_ANGLE_RAD;
        causticDisc.rotation.x = -1.18;
        causticDisc.position.copy(shelfPos);
        causticDisc.position.y += 0.02;
        wingGroup.add(causticDisc);

        const ringMat = track(new THREE.MeshBasicMaterial({
          color: 0xDFB460,
          transparent: true,
          opacity: 0.18,
          side: THREE.DoubleSide,
        }));
        const ringMesh = new THREE.Mesh(track(new THREE.RingGeometry(0.40, 0.46, 36)), ringMat);
        ringMesh.rotation.order = 'YXZ';
        ringMesh.rotation.y = WORKS_WING_ANGLE_RAD;
        ringMesh.rotation.x = -1.18;
        ringMesh.position.copy(shelfPos);
        ringMesh.position.y += 0.03;
        ringMesh.scale.set(1.0, 0.78, 1.0);
        wingGroup.add(ringMesh);

        // Floating iridescent liquid-glass sculpture facing perpendicular out from the left wing
        const root = new THREE.Group();
        root.position.copy(floatPos);
        root.rotation.y = WORKS_WING_ANGLE_RAD;
        wingGroup.add(root);

        const holo = buildUnifiedWorkSculpture(work.motif || 'aero-pde', mats);
        root.add(holo);

        const col = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.56, 0.56, 1.45, 10)),
          track(new THREE.MeshBasicMaterial({ visible: false }))
        );
        col.position.copy(floatPos);
        col.userData = { kind: 'work', station: 'works', workId: work.id };
        scene.add(col);
        colliders.push(col);

        workStations.push({
          work,
          index: idx,
          visible: true,
          pos: floatPos.clone(),
          shelfPos: shelfPos.clone(),
          root,
          causticDisc,
          ringMesh,
          ringMat,
          collider: col,
          baseScale: 1.0,
          animTargets: [{ node: holo, baseY: 0, spinSpeed: 0.34, bobAmp: 0.042 }],
          labelAnchor: labelPos,
          placardEl: null,
          hoverEnergy: 0,
        });
      });

      const anchorPt = intersectOverviewRayWithWing(0.232, 0.475);
      stationAnchors.works = anchorPt.add(new THREE.Vector3(WING_NX * 0.54, 0, WING_NZ * 0.54));
    }

    /* ----------------------------------------------------------------------
       4. Right Cantilevered Shelf (Contact): Frosted-Sapphire Glass & 18k Gold Emblems
       ---------------------------------------------------------------------- */
    function buildGitHubEmblem(mats) {
      const g = new THREE.Group();

      // Curved lenticular frosted-sapphire optical glass lens + delicate gold wire halo bezels
      const lensGeo = track(new THREE.SphereGeometry(0.47, 36, 24));
      lensGeo.scale(1, 1, 0.24);
      g.add(new THREE.Mesh(lensGeo, mats.contactFrostedSapphire));

      g.add(new THREE.Mesh(track(new THREE.TorusGeometry(0.495, 0.015, 14, 64)), mats.goldWire));
      g.add(new THREE.Mesh(track(new THREE.TorusGeometry(0.425, 0.008, 12, 56)), mats.goldWire));

      const cat = new THREE.Shape();
      cat.moveTo(-0.14, -0.24);
      cat.lineTo(-0.14, -0.09);
      cat.bezierCurveTo(-0.27, -0.04, -0.28, 0.11, -0.21, 0.18);
      cat.lineTo(-0.22, 0.29);
      cat.lineTo(-0.11, 0.23);
      cat.bezierCurveTo(-0.04, 0.25, 0.04, 0.25, 0.11, 0.23);
      cat.lineTo(0.22, 0.29);
      cat.lineTo(0.21, 0.18);
      cat.bezierCurveTo(0.28, 0.11, 0.27, -0.04, 0.14, -0.09);
      cat.lineTo(0.14, -0.24);
      cat.closePath();

      const catGeo = track(new THREE.ExtrudeGeometry(cat, {
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 2,
      }));
      const frontCat = new THREE.Mesh(catGeo, mats.goldWire);
      frontCat.position.z = 0.088;
      const backCat = new THREE.Mesh(catGeo, mats.goldWire);
      backCat.rotation.y = Math.PI;
      backCat.position.z = -0.088;
      g.add(frontCat, backCat);

      [1, -1].forEach((side) => {
        const tailCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * -0.13, -0.17, side * 0.098),
          new THREE.Vector3(side * -0.24, -0.15, side * 0.098),
          new THREE.Vector3(side * -0.29, -0.08, side * 0.098),
        ]);
        g.add(new THREE.Mesh(track(new THREE.TubeGeometry(tailCurve, 14, 0.014, 8, false)), mats.goldWire));
      });

      return g;
    }

    function buildLinkedInEmblem(mats) {
      const g = new THREE.Group();

      const sq = new THREE.Shape();
      const s = 0.43;
      const r = 0.11;
      sq.moveTo(-s + r, -s);
      sq.lineTo(s - r, -s);
      sq.quadraticCurveTo(s, -s, s, -s + r);
      sq.lineTo(s, s - r);
      sq.quadraticCurveTo(s, s, s - r, s);
      sq.lineTo(-s + r, s);
      sq.quadraticCurveTo(-s, s, -s, s - r);
      sq.lineTo(-s, -s + r);
      sq.quadraticCurveTo(-s, -s, -s + r, -s);

      // Softly pillowed/beveled frosted-sapphire glass prism
      const tileGeo = track(new THREE.ExtrudeGeometry(sq, {
        depth: 0.044,
        bevelEnabled: true,
        bevelThickness: 0.024,
        bevelSize: 0.022,
        bevelSegments: 4,
      }));
      tileGeo.translate(0, 0, -0.022);
      g.add(new THREE.Mesh(tileGeo, mats.contactFrostedSapphire));

      // Sleek outer & delicate inner brushed 18k champagne-gold wire contours
      const pts = sq.getPoints(48).map((p) => new THREE.Vector3(p.x, p.y, 0));
      const frameCurve = new THREE.CatmullRomCurve3(pts, true);
      g.add(new THREE.Mesh(track(new THREE.TubeGeometry(frameCurve, 64, 0.013, 8, true)), mats.goldWire));

      const innerPts = sq.getPoints(48).map((p) => new THREE.Vector3(p.x * 0.88, p.y * 0.88, 0));
      const innerCurve = new THREE.CatmullRomCurve3(innerPts, true);
      const innerFront = new THREE.Mesh(track(new THREE.TubeGeometry(innerCurve, 56, 0.007, 8, true)), mats.goldWire);
      innerFront.position.z = 0.045;
      const innerBack = new THREE.Mesh(track(new THREE.TubeGeometry(innerCurve, 56, 0.007, 8, true)), mats.goldWire);
      innerBack.position.z = -0.045;
      g.add(innerFront, innerBack);

      const stemGeo = track(new THREE.BoxGeometry(0.088, 0.32, 0.022));
      const dotGeo = track(new THREE.SphereGeometry(0.050, 14, 12));

      const nShape = new THREE.Shape();
      nShape.moveTo(-0.02, -0.16);
      nShape.lineTo(-0.02, 0.16);
      nShape.lineTo(0.075, 0.16);
      nShape.lineTo(0.075, 0.105);
      nShape.bezierCurveTo(0.125, 0.17, 0.28, 0.17, 0.28, 0.01);
      nShape.lineTo(0.28, -0.16);
      nShape.lineTo(0.185, -0.16);
      nShape.lineTo(0.185, -0.01);
      nShape.bezierCurveTo(0.185, 0.075, 0.075, 0.075, 0.075, -0.01);
      nShape.lineTo(0.075, -0.16);
      nShape.closePath();

      const nGeo = track(new THREE.ExtrudeGeometry(nShape, {
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.005,
        bevelSegments: 2,
      }));

      [1, -1].forEach((side) => {
        const zOff = side * 0.054;
        const stem = new THREE.Mesh(stemGeo, mats.goldWire);
        stem.position.set(side * -0.175, -0.02, zOff);
        const dot = new THREE.Mesh(dotGeo, mats.goldWire);
        dot.position.set(side * -0.175, 0.22, zOff);
        const nMesh = new THREE.Mesh(nGeo, mats.goldWire);
        if (side < 0) nMesh.rotation.y = Math.PI;
        nMesh.position.set(0, 0, side > 0 ? 0.044 : -0.044);
        g.add(stem, dot, nMesh);
      });

      return g;
    }

    function drawLetterCanvas(c) {
      if (!c) return;
      const w = c.width;
      const h = c.height;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, w, h);

      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, '#FCF9F2');
      bgGrad.addColorStop(0.55, '#FAF5EA');
      bgGrad.addColorStop(1, '#F4EDE0');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle double champagne-gold archival border
      ctx.strokeStyle = 'rgba(192, 142, 59, 0.55)';
      ctx.lineWidth = 5;
      ctx.strokeRect(28, 28, w - 56, h - 56);
      ctx.strokeStyle = 'rgba(192, 142, 59, 0.24)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(46, 46, w - 92, h - 92);

      // Keep typography in upper ~70% of the sheet so 100% clears the envelope front rim when emerged
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.fillStyle = '#845B1C';
      ctx.font = '500 30px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText('DIRECT CORRESPONDENCE', w * 0.5, 165);

      ctx.strokeStyle = 'rgba(192, 142, 59, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - 110, 224);
      ctx.lineTo(w * 0.5 + 110, 224);
      ctx.stroke();

      const p = Array.isArray(activeEmailParts) && activeEmailParts.length === 4
        ? activeEmailParts
        : ['aadityak', 'deshmukh', 'googlemail', 'com'];
      const line1 = `${p[0]} (dot) ${p[1]}`;
      const line2 = `(at) ${p[2]} (dot) ${p[3]}`;
      envelopeState.letterText = `${line1} ${line2}`;

      ctx.fillStyle = '#081B36';
      let fontSize = 80;
      ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
      while (
        fontSize > 44 &&
        Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) > 1420
      ) {
        fontSize -= 2;
        ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
      }
      ctx.fillText(line1, w * 0.5, 395);
      ctx.fillText(line2, w * 0.5, 505);

      ctx.fillStyle = '#4B5565';
      ctx.font = 'italic 44px "Newsreader", Georgia, serif';
      ctx.fillText('Aaditya Deshmukh · London', w * 0.5, 675);
    }

    function createLetterFaceTexture() {
      const c = document.createElement('canvas');
      c.width = 1600;
      c.height = 1120;
      drawLetterCanvas(c);

      const tex = track(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      const maxAniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
      tex.anisotropy = maxAniso;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;

      envelopeState.letterCanvas = c;
      envelopeState.letterTexture = tex;

      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
          if (disposed || !envelopeState.letterCanvas || !envelopeState.letterTexture) return;
          drawLetterCanvas(envelopeState.letterCanvas);
          envelopeState.letterTexture.needsUpdate = true;
          if (initialized && active && !suspended) renderOneFrame();
        }).catch(() => {});
      }

      return tex;
    }

    function buildEmailEmblem(mats) {
      const g = new THREE.Group();

      // Back wall in frosted-sapphire, front pocket in clearer optical iridescent glass
      const backWall = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.95, 0.59, 0.016)),
        mats.contactFrostedSapphire
      );
      backWall.position.z = -0.042;
      g.add(backWall);

      const frontWall = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.95, 0.55, 0.014)),
        mats.contactOpticalGlass
      );
      frontWall.position.set(0, -0.02, 0.042);
      g.add(frontWall);

      // Sleek brushed 18k champagne-gold wire perimeter frames (front & back) + corner connectors
      const buildWireRect = (w, h, zPos, radius) => {
        const hw = w * 0.5;
        const hh = h * 0.5;
        const corners = [
          new THREE.Vector3(-hw, -hh, zPos),
          new THREE.Vector3(hw, -hh, zPos),
          new THREE.Vector3(hw, hh, zPos),
          new THREE.Vector3(-hw, hh, zPos),
        ];
        const curve = new THREE.CatmullRomCurve3(corners, true, 'catmullrom', 0.06);
        return new THREE.Mesh(track(new THREE.TubeGeometry(curve, 48, radius, 8, true)), mats.goldWire);
      };

      g.add(buildWireRect(0.96, 0.60, -0.042, 0.013));
      const frontWireFrame = buildWireRect(0.96, 0.56, 0.042, 0.013);
      frontWireFrame.position.y = -0.02;
      g.add(frontWireFrame);

      // Subtle side & bottom gold wire struts uniting front and back optical panes
      const cornerPairs = [
        [new THREE.Vector3(-0.48, -0.30, -0.042), new THREE.Vector3(-0.48, -0.30, 0.042)],
        [new THREE.Vector3(0.48, -0.30, -0.042), new THREE.Vector3(0.48, -0.30, 0.042)],
        [new THREE.Vector3(-0.48, 0.26, -0.042), new THREE.Vector3(-0.48, 0.26, 0.042)],
        [new THREE.Vector3(0.48, 0.26, -0.042), new THREE.Vector3(0.48, 0.26, 0.042)],
      ];
      cornerPairs.forEach((pair) => {
        g.add(new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pair), 4, 0.011, 6, false)), mats.goldWire));
      });

      const diagPts = [
        new THREE.Vector3(-0.46, -0.28, 0.052),
        new THREE.Vector3(-0.08, 0.0, 0.052),
      ];
      const diagPtsR = [
        new THREE.Vector3(0.46, -0.28, 0.052),
        new THREE.Vector3(0.08, 0.0, 0.052),
      ];
      g.add(new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(diagPts), 8, 0.0085, 6, false)), mats.goldWire));
      g.add(new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(diagPtsR), 8, 0.0085, 6, false)), mats.goldWire));

      // Internal 3D Warm-Ivory & 18k Gold-Trimmed Letter Card with High-DPI Address Face
      const letterGroup = new THREE.Group();
      letterGroup.position.set(0, -0.02, 0.008);
      g.add(letterGroup);

      letterGroup.add(new THREE.Mesh(track(new THREE.BoxGeometry(0.88, 0.56, 0.016)), mats.letterPaper));

      const cardTopTrim = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.88, 0.022, 0.020)),
        mats.goldWire
      );
      cardTopTrim.position.y = 0.270;
      letterGroup.add(cardTopTrim);

      const letterTex = createLetterFaceTexture();
      const letterFrontMat = track(new THREE.MeshStandardMaterial({
        map: letterTex,
        emissive: new THREE.Color(0xFFFDF8),
        emissiveMap: letterTex,
        emissiveIntensity: 0.48,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.35,
      }));
      const letterFaceMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(0.86, 0.535)), letterFrontMat);
      letterFaceMesh.position.set(0, -0.005, 0.0095);
      letterGroup.add(letterFaceMesh);

      // Articulated Top Triangular Flap in frosted sapphire + sleek gold wire contour & seal
      const flapPivot = new THREE.Group();
      flapPivot.position.set(0, 0.295, 0.046);
      g.add(flapPivot);

      const flapShape = new THREE.Shape();
      flapShape.moveTo(-0.47, 0);
      flapShape.lineTo(0.47, 0);
      flapShape.lineTo(0, -0.34);
      flapShape.closePath();

      const flapGeo = track(new THREE.ExtrudeGeometry(flapShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.005,
        bevelSegments: 2,
      }));
      flapPivot.add(new THREE.Mesh(flapGeo, mats.contactFrostedSapphire));

      const vPts = [
        new THREE.Vector3(-0.46, 0, 0.018),
        new THREE.Vector3(0, -0.33, 0.020),
        new THREE.Vector3(0.46, 0, 0.018),
      ];
      flapPivot.add(new THREE.Mesh(
        track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vPts), 16, 0.012, 8, false)),
        mats.goldWire
      ));

      const sealGeo = track(new THREE.CylinderGeometry(0.084, 0.084, 0.022, 28));
      sealGeo.rotateX(Math.PI / 2);
      const sealMesh = new THREE.Mesh(sealGeo, mats.goldWire);
      sealMesh.position.set(0, -0.305, 0.018);
      flapPivot.add(sealMesh);

      envelopeState.flapPivot = flapPivot;
      envelopeState.letterGroup = letterGroup;

      return g;
    }

    function buildContactWing(mats) {
      const wingGroup = new THREE.Group();
      scene.add(wingGroup);

      // Calibrated along the right cantilevered architectural ledge in Intellectual_space_backdrop.png
      const defs = [
        { key: 'github', label: 'GitHub', u: 0.752, vShelf: 0.603, depth: 0.88, buildFn: buildGitHubEmblem },
        { key: 'linkedin', label: 'LinkedIn', u: 0.822, vShelf: 0.608, depth: 1.00, buildFn: buildLinkedInEmblem },
        { key: 'email', label: 'Email', u: 0.892, vShelf: 0.614, depth: 1.12, buildFn: buildEmailEmblem },
      ];

      defs.forEach((def, idx) => {
        const shelfPos = placeOnLandmarkRay(def.u, def.vShelf, 0.18);
        const floatPos = placeOnLandmarkRay(def.u, def.vShelf - 0.064, def.depth);
        const labelPos = placeOnLandmarkRay(def.u, def.vShelf + 0.034, def.depth);

        // Luminous warm gold-sapphire caustic disc resting on the right cantilevered shelf
        const causticDisc = new THREE.Mesh(
          track(new THREE.PlaneGeometry(1.12, 0.26)),
          createCausticDiscMat(idx * 1.4, 'gold')
        );
        causticDisc.position.copy(shelfPos);
        causticDisc.position.z += 0.02;
        wingGroup.add(causticDisc);

        // Delicate resting golden caustic ring beneath each floating liquid-glass emblem
        const goldRingMat = track(new THREE.MeshBasicMaterial({
          color: 0xE5B95C,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
        }));
        const goldRingMesh = new THREE.Mesh(track(new THREE.RingGeometry(0.40, 0.435, 44)), goldRingMat);
        goldRingMesh.position.copy(shelfPos);
        goldRingMesh.position.z += 0.026;
        goldRingMesh.scale.set(1.0, 0.24, 1.0);
        wingGroup.add(goldRingMesh);

        const pulseMat = track(new THREE.MeshBasicMaterial({
          color: 0xDFB460,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
        }));
        const pulseRing = new THREE.Mesh(track(new THREE.RingGeometry(0.44, 0.50, 36)), pulseMat);
        pulseRing.position.copy(shelfPos);
        pulseRing.position.z += 0.03;
        pulseRing.scale.set(1.0, 0.24, 1.0);
        wingGroup.add(pulseRing);

        const root = new THREE.Group();
        root.position.copy(floatPos);
        root.rotation.y = -0.18;
        wingGroup.add(root);

        const emblemGroup = def.buildFn(mats);
        emblemGroup.scale.setScalar(0.86);
        root.add(emblemGroup);

        if (def.key === 'email') {
          envelopeState.restQuat = root.quaternion.clone();
          envelopeState.focusPos = floatPos.clone();
          envelopeState.focusQuat = root.quaternion.clone();
          envelopeState.bottomAnchor = floatPos.clone();
        }

        const col = new THREE.Mesh(
          track(new THREE.SphereGeometry(0.62, 10, 8)),
          track(new THREE.MeshBasicMaterial({ visible: false }))
        );
        col.position.copy(floatPos);
        col.userData = { kind: 'contact', station: 'contact', contactKey: def.key };
        scene.add(col);
        colliders.push(col);

        contactStations.push({
          key: def.key,
          label: def.label,
          index: idx,
          pos: floatPos.clone(),
          shelfPos: shelfPos.clone(),
          root,
          causticDisc,
          goldRingMesh,
          goldRingMat,
          emblemGroup,
          pulseRing,
          pulseMat,
          pulseTime: -1,
          collider: col,
          baseScale: 0.86,
          labelAnchor: labelPos,
          labelEl: null,
          hoverEnergy: 0,
        });
      });

      stationAnchors.contact = placeOnLandmarkRay(0.797, 0.468, 0.98);
    }

    /* ----------------------------------------------------------------------
       5. Responsive Shelf Layout, Backdrop Bounds & Knight's-Move Camera
       ---------------------------------------------------------------------- */
    function getOverviewVisibleU(aspect, fovDeg) {
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
      const dOv = Math.min(
        (BG_H * OVERVIEW_MARGIN) / (2 * tanHalfFov),
        (BG_W * OVERVIEW_MARGIN) / (2 * tanHalfFov * Math.max(aspect, 0.5))
      );
      const halfW = dOv * tanHalfFov * aspect;
      const maxCenter = Math.max(0, BG_W * (OVERVIEW_MARGIN * 0.5) - halfW);
      const visibleSpanU = (2 * halfW) / BG_W;
      // Keep Tom Tower (u ~ 0.095-0.148) neatly inside the left window across desktop & tablet widths
      // while preserving the central Radcliffe Camera, Wembley/London skyline, and both shelves.
      const narrowT = clamp01((0.92 - visibleSpanU) / 0.19);
      const targetLeftU = 0.018 + narrowT * 0.060;
      const desiredCamX = (targetLeftU - 0.5) * BG_W + halfW;
      const camX = clamp(desiredCamX, -maxCenter, maxCenter);
      return {
        dOv,
        camX,
        uVisMin: 0.5 + (camX - halfW) / BG_W,
        uVisMax: 0.5 + (camX + halfW) / BG_W,
      };
    }

    function updateShelfLayout() {
      if (!THREE || (workStations.length === 0 && contactStations.length === 0)) return;
      const mobile = isMobile();
      const aspect = viewW / Math.max(viewH, 1);
      const fov = getBaseFov();
      const vis = getOverviewVisibleU(aspect, fov);
      const visibleSpanU = Math.max(vis.uVisMax - vis.uVisMin, 0.35);
      const edgePadU = mobile ? 0.045 : Math.max(0.052, (76 / Math.max(viewW, 1)) * visibleSpanU);

      // Left cantilevered shelf: fit all 4 Works sculptures cleanly along the 70-degree angled wing
      const uLeftStart = mobile ? 0.155 : clamp(Math.max(0.148, vis.uVisMin + edgePadU), 0.148, 0.215);
      const uLeftEnd = 0.312;
      const leftScale = mobile ? 1.0 : clamp((uLeftEnd - uLeftStart) / 0.160, 0.74, 1.0);
      const nWorks = workStations.length;

      workStations.forEach((ws, idx) => {
        const frac = nWorks > 1 ? idx / (nWorks - 1) : 0.5;
        const u = uLeftStart + (uLeftEnd - uLeftStart) * frac;
        const vShelf = 0.642 - (u - 0.142) * 0.1506;

        const wallPt = intersectOverviewRayWithWing(u, vShelf);
        const shelfPos = wallPt.clone().add(new THREE.Vector3(WING_NX * 0.34, 0, WING_NZ * 0.34));
        const floatPos = wallPt.clone().add(new THREE.Vector3(WING_NX * 0.54, 0.62, WING_NZ * 0.54));
        const labelPos = wallPt.clone().add(new THREE.Vector3(WING_NX * 0.54, -0.16, WING_NZ * 0.54));

        ws.pos.copy(floatPos);
        ws.shelfPos.copy(shelfPos);
        ws.labelAnchor.copy(labelPos);
        ws.baseScale = leftScale;

        ws.root.position.copy(floatPos);
        ws.root.rotation.y = WORKS_WING_ANGLE_RAD;
        ws.root.scale.setScalar(leftScale);

        if (ws.causticDisc) {
          ws.causticDisc.position.copy(shelfPos);
          ws.causticDisc.position.y += 0.02;
          ws.causticDisc.scale.setScalar(leftScale);
        }
        if (ws.ringMesh) {
          ws.ringMesh.position.copy(shelfPos);
          ws.ringMesh.position.y += 0.03;
          ws.ringMesh.scale.set(leftScale, 0.78 * leftScale, 1.0);
        }
        if (ws.collider) {
          ws.collider.position.copy(floatPos);
        }
      });

      if (stationAnchors.works) {
        const midPt = intersectOverviewRayWithWing((uLeftStart + uLeftEnd) * 0.5, 0.475);
        stationAnchors.works.copy(midPt).add(new THREE.Vector3(WING_NX * 0.54, 0, WING_NZ * 0.54));
      }

      // Right cantilevered shelf: fit all 3 Contact emblems cleanly inside visible bounds & ledge
      const uRightStart = mobile ? 0.726 : clamp(Math.min(0.726, vis.uVisMax - 0.125), 0.695, 0.726);
      const uRightEnd = mobile ? 0.868 : clamp(Math.min(0.868, vis.uVisMax - edgePadU), uRightStart + 0.068, 0.868);
      const rightScale = mobile ? 1.0 : clamp((uRightEnd - uRightStart) / 0.140, 0.74, 1.0);
      const nContact = contactStations.length;

      contactStations.forEach((cs, idx) => {
        const frac = nContact > 1 ? idx / (nContact - 1) : 0.5;
        const u = uRightStart + (uRightEnd - uRightStart) * frac;
        const vShelf = 0.601 + (u - 0.726) * 0.088;
        const depth = 0.88 + frac * 0.20;

        const shelfPos = placeOnLandmarkRay(u, vShelf, 0.18);
        const floatPos = placeOnLandmarkRay(u, vShelf - 0.064, depth);
        const labelPos = placeOnLandmarkRay(u, vShelf + 0.034, depth);

        cs.pos.copy(floatPos);
        cs.shelfPos.copy(shelfPos);
        cs.labelAnchor.copy(labelPos);
        cs.baseScale = 0.86 * rightScale;

        cs.root.position.copy(floatPos);
        if (cs.causticDisc) {
          cs.causticDisc.position.copy(shelfPos);
          cs.causticDisc.position.z += 0.02;
          cs.causticDisc.scale.setScalar(rightScale);
        }
        if (cs.goldRingMesh) {
          cs.goldRingMesh.position.copy(shelfPos);
          cs.goldRingMesh.position.z += 0.026;
          cs.goldRingMesh.scale.set(rightScale, 0.24 * rightScale, 1.0);
        }
        if (cs.pulseRing) {
          cs.pulseRing.position.copy(shelfPos);
          cs.pulseRing.position.z += 0.03;
        }
        if (cs.collider) {
          cs.collider.position.copy(floatPos);
        }
        if (cs.key === 'email' && envelopeState.bottomAnchor) {
          envelopeState.bottomAnchor.copy(floatPos);
        }
      });

      if (stationAnchors.contact) {
        stationAnchors.contact.copy(placeOnLandmarkRay((uRightStart + uRightEnd) * 0.5, 0.468, 0.98));
      }
    }
    function clampCameraToBackdrop(pos, target, fovDeg, aspect, margin = 0.975) {
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
      const maxHalfH = BG_H * 0.5 * margin;
      const maxHalfW = BG_W * 0.5 * margin;

      const maxDzH = maxHalfH / Math.max(tanHalfFov, 0.05);
      const maxDzW = maxHalfW / Math.max(tanHalfFov * Math.max(aspect, 0.25), 0.05);
      const maxDz = Math.max(2.0, Math.min(maxDzH, maxDzW));

      let dz = pos.z - Z_BACK;
      if (dz > maxDz) {
        const vx = pos.x - target.x;
        const vy = pos.y - target.y;
        const vz = pos.z - target.z;
        const scale = Math.abs(vz) > 0.01 ? (maxDz - (target.z - Z_BACK)) / vz : 1;
        pos.z = Z_BACK + maxDz;
        if (scale > 0 && scale < 1) {
          pos.x = target.x + vx * scale;
          pos.y = target.y + vy * scale;
        }
        dz = pos.z - Z_BACK;
      }
      if (dz < 2.2) {
        pos.z = Z_BACK + 2.2;
        dz = 2.2;
      }

      const halfH = dz * tanHalfFov;
      const halfW = halfH * aspect;

      // Project view ray center onto Z_BACK plane
      const rayDz = pos.z - target.z;
      const rayT = Math.abs(rayDz) > 0.05 ? (pos.z - Z_BACK) / rayDz : 1;
      const centerX = pos.x + (target.x - pos.x) * rayT;
      const centerY = pos.y + (target.y - pos.y) * rayT;

      const minX = -maxHalfW + halfW;
      const maxX = maxHalfW - halfW;
      const minY = -maxHalfH + halfH;
      const maxY = maxHalfH - halfH;

      let shiftX = 0;
      if (minX <= maxX) {
        if (centerX < minX) shiftX = minX - centerX;
        else if (centerX > maxX) shiftX = maxX - centerX;
      } else {
        shiftX = -centerX;
      }

      let shiftY = 0;
      if (minY <= maxY) {
        if (centerY < minY) shiftY = minY - centerY;
        else if (centerY > maxY) shiftY = maxY - centerY;
      } else {
        shiftY = -centerY;
      }

      pos.x += shiftX;
      target.x += shiftX;
      pos.y += shiftY;
      target.y += shiftY;
    }

    function getBaseFov() {
      return isMobile() ? 46 : 40;
    }

    function getCameraPreset(station) {
      const mobile = isMobile();
      const fov = getBaseFov();
      const aspect = viewW / Math.max(viewH, 1);
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fov * 0.5));

      let pos;
      let target;

      if (station === 'works') {
        if (mobile && workStations.length > 0) {
          const item = workStations[clamp(mobileWorkIndex, 0, workStations.length - 1)] || workStations[0];
          const wp = item.pos;
          pos = new THREE.Vector3(
            wp.x + WING_NX * 3.85,
            wp.y + 0.12,
            wp.z + WING_NZ * 3.85
          );
          target = new THREE.Vector3(wp.x, wp.y - 0.28, wp.z);
        } else {
          const center = new THREE.Vector3(-4.95, -0.96, -8.10);
          let minS = Infinity;
          let maxS = -Infinity;
          if (workStations.length > 0) {
            center.set(0, 0, 0);
            workStations.forEach((ws) => {
              center.add(ws.pos);
              const sVal = (WORKS_HINGE_X - ws.pos.x) * WING_TX + (Z_BACK - ws.pos.z) * WING_TZ;
              minS = Math.min(minS, sVal);
              maxS = Math.max(maxS, sVal);
            });
            center.divideScalar(workStations.length);
          } else {
            minS = 1.4;
            maxS = 5.8;
          }
          const centerS = (minS + maxS) * 0.5;
          const spanS = Math.max(2.4, maxS - minS);
          let worksDist = clamp((spanS + 2.35) / (2 * tanHalfFov * Math.max(aspect, 0.85)) + 0.55, 5.2, 6.9);
          const maxDistForLeftEdge = Math.max(4.4, (9.10 - centerS) / Math.max(tanHalfFov * aspect, 0.2));
          worksDist = Math.min(worksDist, maxDistForLeftEdge);

          target = new THREE.Vector3(center.x, center.y - 0.18, center.z);
          pos = new THREE.Vector3(
            center.x + WING_NX * worksDist,
            center.y + 0.08,
            center.z + WING_NZ * worksDist
          );
        }
        return { pos, target };
      } else if (station === 'about') {
        const starAnchor = starGroup ? starGroup.position : placeOnLandmarkRay(0.630, 0.546, 1.55);
        if (mobile) {
          pos = new THREE.Vector3(starAnchor.x, starAnchor.y - 0.58, -2.20);
          target = new THREE.Vector3(starAnchor.x, starAnchor.y - 1.05, starAnchor.z);
        } else {
          // Offset target right of star so the star sits crisply on the left half over the circular dais
          pos = new THREE.Vector3(starAnchor.x + 0.72, starAnchor.y + 0.04, -4.75);
          target = new THREE.Vector3(starAnchor.x + 1.38, starAnchor.y - 0.06, starAnchor.z);
        }
      } else if (station === 'contact') {
        let centerX = 7.55;
        let spanX = 3.6;
        if (contactStations.length > 0) {
          let minX = Infinity;
          let maxX = -Infinity;
          contactStations.forEach((cs) => {
            minX = Math.min(minX, cs.pos.x);
            maxX = Math.max(maxX, cs.pos.x);
          });
          centerX = (minX + maxX) * 0.5;
          spanX = Math.max(2.4, maxX - minX);
        }
        if (mobile) {
          const contactDz = clamp((spanX + 1.55) / (2 * tanHalfFov * Math.max(aspect, 0.35)) + 0.9, 11.8, 15.8);
          pos = new THREE.Vector3(centerX, -0.46, Z_BACK + contactDz);
          target = new THREE.Vector3(centerX, -0.70, -11.0);
        } else {
          const contactDz = clamp((spanX + 2.4) / (2 * tanHalfFov * Math.max(aspect, 0.75)) + 1.05, 7.4, 10.2);
          pos = new THREE.Vector3(centerX + 0.14, -0.44, Z_BACK + contactDz);
          target = new THREE.Vector3(centerX + 0.24, -0.68, -11.0);
        }
      } else {
        // Overview
        if (mobile) {
          const dOv = (BG_H * 0.96) / (2 * tanHalfFov);
          const cx = (0.60 - 0.5) * BG_W;
          const cy = (0.5 - 0.56) * BG_H;
          pos = new THREE.Vector3(cx, cy, Z_BACK + dOv);
          target = new THREE.Vector3(cx, cy, Z_BACK);
        } else {
          const vis = getOverviewVisibleU(aspect, fov);
          pos = new THREE.Vector3(vis.camX, REF_CAM_Y, Z_BACK + vis.dOv);
          target = new THREE.Vector3(vis.camX, REF_CAM_Y, Z_BACK);
        }
      }

      clampCameraToBackdrop(pos, target, fov, aspect, mobile ? 0.975 : 0.992);
      return { pos, target };
    }

    function setEmailEnvelopeOpen(open) {
      const next = Boolean(open);
      if (envelopeState.targetOpen === next) return;
      envelopeState.targetOpen = next;
      if (isReduced()) {
        envelopeState.progress = next ? 1 : 0;
        applyEnvelopeTransform(envelopeState.progress);
      }
      const emailCs = contactStations.find((c) => c.key === 'email');
      if (emailCs) {
        if (next) emailCs.pulseTime = 0;
        if (emailCs.labelEl) emailCs.labelEl.classList.toggle('is-active', next);
      }
      if (typeof onEmailEnvelopeChange === 'function') {
        onEmailEnvelopeChange(next);
      }
      if (initialized && active && !suspended) {
        renderOneFrame();
      }
    }

    function toggleEmailEnvelope() {
      setEmailEnvelopeOpen(!envelopeState.targetOpen);
    }

    function flyToStation(station, instant = false) {
      const valid = ['overview', 'works', 'about', 'contact'].includes(station) ? station : 'overview';
      const changed = valid !== currentStation;
      const prevStation = currentStation;
      previousStation = prevStation;
      currentStation = valid;

      if (valid !== 'contact' && envelopeState.targetOpen) {
        setEmailEnvelopeOpen(false);
      }
      if (valid !== 'works' && (workPreviewState.targetOpen || workPreviewState.activeWorkId)) {
        closeWorkPreview(true);
      }

      if (valid === 'about' && !instant && !isReduced()) {
        // Gentle celebratory spin impulse; if currently facing backward, add enough impulse to come front-facing
        if (Math.cos(starPhysics.rotY) < 0.25) {
          starPhysics.velY = 2.95;
        } else if (Math.abs(starPhysics.velY) < 0.8) {
          starPhysics.velY = 0.45;
        }
      }

      if (initialized) {
        const preset = getCameraPreset(valid);
        if (instant || isReduced()) {
          camState.pos.copy(preset.pos);
          camState.target.copy(preset.target);
          camState.fromPos.copy(preset.pos);
          camState.fromTarget.copy(preset.target);
          camState.toPos.copy(preset.pos);
          camState.toTarget.copy(preset.target);
          camState.useKnightMove = false;
          camState.flightT = 1;
        } else {
          camState.fromPos.copy(camState.pos);
          camState.fromTarget.copy(camState.target);
          camState.toPos.copy(preset.pos);
          camState.toTarget.copy(preset.target);

          if (valid === 'works' && !isMobile() && changed) {
            // Two-stage knight's-move curve: advance into sanctuary center, then turn ~70deg left front-on
            camState.useKnightMove = true;
            camState.flightDuration = 1.38;
            camState.cp1Pos.set(
              THREE.MathUtils.lerp(camState.fromPos.x, preset.pos.x, 0.25),
              THREE.MathUtils.lerp(camState.fromPos.y, preset.pos.y, 0.35) + 0.14,
              THREE.MathUtils.lerp(camState.fromPos.z, preset.pos.z, 0.78)
            );
            camState.cp2Pos.set(
              THREE.MathUtils.lerp(camState.fromPos.x, preset.pos.x, 0.82),
              THREE.MathUtils.lerp(camState.fromPos.y, preset.pos.y, 0.85) + 0.06,
              THREE.MathUtils.lerp(camState.fromPos.z, preset.pos.z, 0.96)
            );
            camState.cp1Target.set(
              THREE.MathUtils.lerp(camState.fromTarget.x, preset.target.x, 0.14),
              THREE.MathUtils.lerp(camState.fromTarget.y, preset.target.y, 0.30),
              THREE.MathUtils.lerp(camState.fromTarget.z, preset.target.z, 0.22)
            );
            camState.cp2Target.set(
              THREE.MathUtils.lerp(camState.fromTarget.x, preset.target.x, 0.86),
              THREE.MathUtils.lerp(camState.fromTarget.y, preset.target.y, 0.82),
              THREE.MathUtils.lerp(camState.fromTarget.z, preset.target.z, 0.84)
            );
          } else if (prevStation === 'works' && valid === 'overview' && !isMobile() && changed) {
            // Smooth reverse knight's-move un-turn out of the left wing back to Overview
            camState.useKnightMove = true;
            camState.flightDuration = 1.25;
            camState.cp1Pos.set(
              THREE.MathUtils.lerp(camState.fromPos.x, preset.pos.x, 0.18),
              THREE.MathUtils.lerp(camState.fromPos.y, preset.pos.y, 0.20) + 0.06,
              THREE.MathUtils.lerp(camState.fromPos.z, preset.pos.z, 0.04)
            );
            camState.cp2Pos.set(
              THREE.MathUtils.lerp(camState.fromPos.x, preset.pos.x, 0.75),
              THREE.MathUtils.lerp(camState.fromPos.y, preset.pos.y, 0.65) + 0.14,
              THREE.MathUtils.lerp(camState.fromPos.z, preset.pos.z, 0.22)
            );
            camState.cp1Target.set(
              THREE.MathUtils.lerp(camState.fromTarget.x, preset.target.x, 0.14),
              THREE.MathUtils.lerp(camState.fromTarget.y, preset.target.y, 0.18),
              THREE.MathUtils.lerp(camState.fromTarget.z, preset.target.z, 0.16)
            );
            camState.cp2Target.set(
              THREE.MathUtils.lerp(camState.fromTarget.x, preset.target.x, 0.86),
              THREE.MathUtils.lerp(camState.fromTarget.y, preset.target.y, 0.70),
              THREE.MathUtils.lerp(camState.fromTarget.z, preset.target.z, 0.78)
            );
          } else {
            camState.useKnightMove = false;
            camState.flightDuration = changed ? 1.05 : 0.45;
          }
          camState.flightT = 0;
        }
      }

      syncHudState();
      if (typeof onStationChange === 'function') {
        onStationChange(valid);
      }
      if (initialized && active && !suspended) {
        renderOneFrame();
      }
    }

    function syncHudState() {
      updateMobileStepperUI();
    }

    function updateMobileStepperUI() {
      if (!mobileCounterEl) return;
      if (workStations.length === 0) {
        mobileCounterEl.textContent = '0 / 0';
        return;
      }
      mobileWorkIndex = clamp(mobileWorkIndex, 0, workStations.length - 1);
      mobileCounterEl.textContent = `${mobileWorkIndex + 1} / ${workStations.length}`;
    }

    /* ----------------------------------------------------------------------
       6. Projected HTML Overlay Labels, Placards & Open Envelope Letter
       ---------------------------------------------------------------------- */
    function projectToScreen(vec3, out) {
      out.copy(vec3).project(camera);
      return {
        x: (out.x * 0.5 + 0.5) * viewW,
        y: (-out.y * 0.5 + 0.5) * viewH,
        inFront: out.z >= -1 && out.z <= 1,
      };
    }

    function updateProjectedOverlays() {
      if (!initialized || !camera) return;
      const tmp = new THREE.Vector3();
      const mobile = isMobile();

      // Overview floating station pills
      const showStations = currentStation === 'overview' && active && !modalPaused;
      const mobileSlots = {
        works: { x: viewW * 0.19, y: viewH * 0.34 },
        about: { x: viewW * 0.50, y: viewH * 0.31 },
        contact: { x: viewW * 0.81, y: viewH * 0.34 },
      };

      ['works', 'about', 'contact'].forEach((stKey) => {
        const btn = stationBtnMap.get(stKey);
        const anchor = stationAnchors[stKey];
        if (!btn || !anchor) return;
        if (!showStations) {
          btn.style.opacity = '0';
          btn.style.pointerEvents = 'none';
          return;
        }
        const pt = projectToScreen(anchor, tmp);
        if (!pt.inFront) {
          btn.style.opacity = '0';
          btn.style.pointerEvents = 'none';
          return;
        }
        let px = clamp(pt.x, 56, viewW - 56);
        let py = clamp(pt.y, 70, viewH - 40);
        if (mobile && mobileSlots[stKey]) {
          if (stKey === 'about') {
            px = clamp(pt.x, viewW * 0.36, viewW * 0.64);
            py = clamp(pt.y, 76, viewH * 0.42);
          } else {
            px = mobileSlots[stKey].x;
            py = mobileSlots[stKey].y;
          }
        }
        btn.style.opacity = '1';
        btn.style.pointerEvents = 'auto';
        btn.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
        btn.classList.toggle('is-hovered', hoveredKey === `station:${stKey}`);
      });

      // Works projected placards (dissolve cleanly in sync with Tier 1 Preview)
      const placardFade = clamp01(1 - workPreviewState.progress * 2.2);
      const showWorks = currentStation === 'works' && active && !modalPaused && placardFade > 0.01;
      const placardsInteractive = showWorks && !workPreviewState.targetOpen && workPreviewState.progress < 0.05;
      workStations.forEach((ws, idx) => {
        const el = ws.placardEl;
        if (!el) return;
        const isCurrentMobile = !mobile || idx === mobileWorkIndex;
        if (!showWorks || !isCurrentMobile) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          el.setAttribute('aria-hidden', 'true');
          return;
        }
        const pt = projectToScreen(ws.labelAnchor, tmp);
        if (!pt.inFront) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
        const padX = mobile
          ? viewW * 0.5
          : clamp(pt.x, 120, viewW - 120);
        const padY = mobile
          ? clamp(pt.y + 16, viewH * 0.50, viewH - 220)
          : clamp(pt.y + 12, 200, viewH - 138);
        el.style.opacity = placardFade.toFixed(3);
        el.style.pointerEvents = placardsInteractive ? 'auto' : 'none';
        if (placardsInteractive) {
          el.removeAttribute('aria-hidden');
        } else {
          el.setAttribute('aria-hidden', 'true');
        }
        el.style.transform = `translate3d(${padX.toFixed(1)}px, ${padY.toFixed(1)}px, 0) translate(-50%, 0)`;
        el.classList.toggle('is-hovered', hoveredKey === `work:${ws.work.id}`);
      });

      // Contact floating emblem labels
      const showContact = currentStation === 'contact' && active && !modalPaused;
      const hideShelfPillsForOpenEnvelope = showContact && envelopeState.targetOpen;
      contactStations.forEach((cs) => {
        const el = cs.labelEl;
        if (!el) return;
        if (!showContact || hideShelfPillsForOpenEnvelope) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
        const pt = projectToScreen(cs.labelAnchor, tmp);
        if (!pt.inFront) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
        const lx = clamp(pt.x, 56, viewW - 56);
        const ly = clamp(pt.y + 18, 170, viewH - 54);
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
        el.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translate(-50%, 0)`;
        el.classList.toggle('is-hovered', hoveredKey === `contact:${cs.key}`);
      });

      // Action bar anchored cleanly beneath the magnified opened 3D Envelope
      if (contactEnvelopeActionsEl) {
        const showActions = showContact && envelopeState.targetOpen && envelopeState.progress > 0.35;
        if (!showActions || !envelopeState.bottomAnchor) {
          contactEnvelopeActionsEl.classList.remove('is-open');
          if (!envelopeState.targetOpen) contactEnvelopeActionsEl.hidden = true;
        } else {
          contactEnvelopeActionsEl.hidden = false;
          const pt = projectToScreen(envelopeState.bottomAnchor, tmp);
          const lx = mobile ? viewW * 0.5 : clamp(pt.x, 120, viewW - 120);
          const ly = clamp(pt.y + 14, viewH * 0.56, viewH - 54);
          contactEnvelopeActionsEl.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translate(-50%, 0)`;
          contactEnvelopeActionsEl.classList.add('is-open');
        }
      }
    }

    function buildProjectedDomItems() {
      if (placardsContainer) {
        const nodes = workStations.map((ws) => {
          const w = ws.work;
          const btn = document.createElement('button');
          btn.type = 'button';
          const isAwardWork = Boolean(w.award || (w.sublabel && /1st\s*place|winner/i.test(w.sublabel)));
          const isPreviewOnly = Boolean(
            w.previewOnly === true ||
            w.hasFullArticle === false ||
            ((!w.articleDataUrl || !String(w.articleDataUrl).trim()) && (!Array.isArray(w.body) || w.body.length === 0))
          );
          btn.className = isAwardWork ? 'work-spatial-placard work-spatial-placard--award' : 'work-spatial-placard';
          btn.dataset.workId = w.id;
          btn.setAttribute(
            'aria-label',
            isPreviewOnly ? `Open preview for ${w.title}` : `Open editorial folio for ${w.title}`
          );

          const meta = document.createElement('div');
          meta.className = 'placard-meta';
          const cat = document.createElement('span');
          cat.className = 'placard-cat';
          cat.textContent = (w.placardLabel && String(w.placardLabel).trim())
            || (w.sublabel ? `${w.category} · ${w.sublabel}` : (w.category || 'Technical Work'));
          const yr = document.createElement('span');
          yr.className = 'placard-year';
          yr.textContent = formatYearOnly(w.year, w.date);
          meta.append(cat, yr);

          const title = document.createElement('h3');
          title.className = 'placard-title';
          title.textContent = w.title || '';

          const cta = document.createElement('span');
          cta.className = 'placard-cta';
          cta.textContent = 'Preview →';

          btn.append(meta, title, cta);
          btn.addEventListener('click', () => {
            if (typeof onOpenWork === 'function') onOpenWork(w.id, btn);
          });
          btn.addEventListener('mouseenter', () => { hoveredKey = `work:${w.id}`; });
          btn.addEventListener('mouseleave', () => {
            if (hoveredKey === `work:${w.id}`) hoveredKey = null;
          });
          ws.placardEl = btn;
          return btn;
        });
        placardsContainer.replaceChildren(...nodes);
      }

      if (contactLabelsContainer) {
        const nodes = contactStations.map((cs) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'contact-emblem-pill';
          btn.dataset.contactKey = cs.key;
          const arrow = cs.key === 'email' ? '' : ' ↗';
          btn.textContent = `${cs.label}${arrow}`;
          btn.addEventListener('click', () => {
            if (typeof onContactAction === 'function') onContactAction(cs.key);
          });
          btn.addEventListener('mouseenter', () => { hoveredKey = `contact:${cs.key}`; });
          btn.addEventListener('mouseleave', () => {
            if (hoveredKey === `contact:${cs.key}`) hoveredKey = null;
          });
          cs.labelEl = btn;
          return btn;
        });
        contactLabelsContainer.replaceChildren(...nodes);
      }
    }

    /* ----------------------------------------------------------------------
       7. Three.js Initialization & Scene Assembly
       ---------------------------------------------------------------------- */
    async function initThreeScene() {
      if (initialized || webglFailed) return initialized;
      if (initPromise) return initPromise;

      initPromise = (async () => {
        try {
          THREE = await loadThree();
          if (disposed) return false;

          viewW = Math.max(window.innerWidth, 1);
          viewH = Math.max(window.innerHeight, 1);

          renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: false,
            powerPreference: 'low-power',
            stencil: false,
            depth: true,
          });
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.toneMappingExposure = 1.08;
          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.shadowMap.enabled = false;
          if ('transmissionResolutionScale' in renderer) {
            renderer.transmissionResolutionScale = 0.5;
          }

          scene = new THREE.Scene();
          scene.background = new THREE.Color(0xF4EFE5);
          envRT = bakeSunlitEnvironment(renderer);
          scene.environment = envRT.texture;

          camera = new THREE.PerspectiveCamera(getBaseFov(), viewW / viewH, 0.25, 80);
          raycaster = new THREE.Raycaster();

          // Warm sunlit vs cool sky bounce lighting rig for the foreground 3D sculptures & medallions
          const hemi = new THREE.HemisphereLight(0xDCE8F6, 0xE2CFA8, 0.85);
          scene.add(hemi);

          const keyLight = new THREE.DirectionalLight(0xFFF3D6, 2.2);
          keyLight.position.set(-10, 12, 10);
          scene.add(keyLight);

          const coolFill = new THREE.DirectionalLight(0xD2E4F8, 0.75);
          coolFill.position.set(-12, 6, 8);
          scene.add(coolFill);

          const warmRim = new THREE.DirectionalLight(0xFFE5B2, 0.95);
          warmRim.position.set(12, 8, -4);
          scene.add(warmRim);

          const mats = createMaterials();
          sceneMats = mats;
          buildSanctuaryBackdrop();
          buildAboutDais(mats);
          if (worksData.length > 0) {
            buildWorksWing(mats);
          }
          buildContactWing(mats);
          updateShelfLayout();
          buildProjectedDomItems();

          const preset = getCameraPreset(currentStation);
          camState.pos = preset.pos.clone();
          camState.target = preset.target.clone();
          camState.fromPos = preset.pos.clone();
          camState.fromTarget = preset.target.clone();
          camState.toPos = preset.pos.clone();
          camState.toTarget = preset.target.clone();
          camState.cp1Pos = preset.pos.clone();
          camState.cp2Pos = preset.pos.clone();
          camState.cp1Target = preset.target.clone();
          camState.cp2Target = preset.target.clone();
          camera.position.copy(camState.pos);
          camera.lookAt(camState.target);

          if (suspended) {
            renderer.setPixelRatio(1);
            renderer.setSize(1, 1, false);
          } else {
            resizeRenderer();
          }

          initialized = true;
          syncHudState();
          return true;
        } catch (err) {
          webglFailed = true;
          console.error('3D Sanctuary WebGL initialization error:', err);
          if (fallbackEl) fallbackEl.hidden = false;
          if (typeof onWebGLFallback === 'function') onWebGLFallback();
          resolveBackdropReady(false);
          return false;
        }
      })();

      return initPromise;
    }

    function resizeRenderer() {
      if (!renderer || !camera) return;
      viewW = Math.max(window.innerWidth, 1);
      viewH = Math.max(window.innerHeight, 1);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      renderer.setPixelRatio(dpr);
      renderer.setSize(viewW, viewH, false);
      camera.fov = getBaseFov();
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
    }

    /* ----------------------------------------------------------------------
       8. Animation & Render Frame
       ---------------------------------------------------------------------- */
    const tmpEnvFwd = { vec: null, up: null };
    function applyEnvelopeTransform(p) {
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      if (envelopeState.flapPivot) {
        envelopeState.flapPivot.rotation.x = -e * 3.12;
        envelopeState.flapPivot.position.z = 0.046 - e * 0.088;
      }
      if (envelopeState.letterGroup) {
        const letterT = clamp01((e - 0.14) / 0.86);
        envelopeState.letterGroup.position.y = -0.02 + letterT * 0.50;
        envelopeState.letterGroup.position.z = 0.008 + letterT * 0.018;
        envelopeState.letterGroup.scale.set(1, 1 + letterT * 0.10, 1);
      }

      const emailCs = contactStations.find((c) => c.key === 'email');
      if (emailCs && camera && THREE) {
        if (!tmpEnvFwd.vec) {
          tmpEnvFwd.vec = new THREE.Vector3();
          tmpEnvFwd.up = new THREE.Vector3();
        }
        const camFwd = tmpEnvFwd.vec.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
        const camUp = tmpEnvFwd.up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

        const mobile = isMobile();
        const focusDist = 3.55;
        const visH = 2 * focusDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
        const visW = visH * camera.aspect;
        const targetW = mobile ? visW * 0.92 : Math.min(visW * 0.56, 2.25);
        const targetH = mobile ? visH * 0.56 : visH * 0.705;
        const rawScale = Math.min(targetW / 0.96, targetH / 1.12);
        const openScale = mobile ? rawScale : clamp(rawScale, 1.62, 1.75);
        const yBias = (mobile ? -0.26 : -0.445) * (visH * 0.5);

        if (!envelopeState.focusPos) envelopeState.focusPos = new THREE.Vector3();
        envelopeState.focusPos
          .copy(camera.position)
          .addScaledVector(camFwd, focusDist)
          .addScaledVector(camUp, yBias);
        if (!envelopeState.focusQuat) envelopeState.focusQuat = new THREE.Quaternion();
        envelopeState.focusQuat.copy(camera.quaternion);
        if (!envelopeState.restQuat) envelopeState.restQuat = emailCs.root.quaternion.clone();
        if (!envelopeState.bottomAnchor) envelopeState.bottomAnchor = new THREE.Vector3();

        envelopeState.openScale = openScale;
        envelopeState.bottomAnchor
          .copy(envelopeState.focusPos)
          .addScaledVector(camUp, -0.31 * openScale);

        emailCs.root.position.lerpVectors(emailCs.pos, envelopeState.focusPos, e);
        emailCs.root.quaternion.slerpQuaternions(envelopeState.restQuat, envelopeState.focusQuat, e);

        const baseSc = emailCs.baseScale || 0.86;
        const restSc = baseSc * (1 + emailCs.hoverEnergy * 0.06);
        const curSc = THREE.MathUtils.lerp(restSc, openScale, e);
        emailCs.emblemGroup.scale.set(curSc, curSc, curSc);

        if (e > 0.001) {
          emailCs.emblemGroup.position.y *= (1 - e);
          emailCs.emblemGroup.rotation.y *= (1 - e);
        }

        if (emailCs.collider) {
          emailCs.collider.position
            .copy(emailCs.root.position)
            .addScaledVector(camUp, e * openScale * 0.20);
          const colScale = 1 + e * ((openScale / Math.max(baseSc, 0.5)) - 1) * 1.35;
          emailCs.collider.scale.setScalar(colScale);
        }
      }
    }

    const tmpWorkVec = { fwd: null, right: null, up: null };
    function resetWorkStationRest(ws) {
      if (!ws) return;
      ws.root.position.copy(ws.pos);
      ws.root.rotation.set(0, WORKS_WING_ANGLE_RAD, 0);
      ws.root.scale.setScalar(ws.baseScale || 1.0);
    }

    function findWorkIndex(workIdOrSlug) {
      if (!workIdOrSlug) return -1;
      if (workStations.length > 0) {
        return workStations.findIndex(
          (w) => w.work && (w.work.id === workIdOrSlug || w.work.slug === workIdOrSlug)
        );
      }
      return worksData.findIndex((w) => w && (w.id === workIdOrSlug || w.slug === workIdOrSlug));
    }

    function focusWorkById(workIdOrSlug) {
      const idx = findWorkIndex(workIdOrSlug);
      if (idx >= 0) {
        mobileWorkIndex = idx;
        updateMobileStepperUI();
      }
      return idx;
    }

    function applyWorkPreviewTransform(eased) {
      if (!THREE || !camera || workStations.length === 0) return;
      const e = clamp01(eased);
      const activeWs = workPreviewState.activeWorkId
        ? workStations.find(
            (w) =>
              w.work.id === workPreviewState.activeWorkId ||
              w.work.slug === workPreviewState.activeWorkId
          )
        : null;

      if (!activeWs || e <= 0.001) {
        if (workPreviewState.auraMesh) {
          workPreviewState.auraMesh.visible = false;
        }
        if (workPreviewState.auraUniforms) {
          workPreviewState.auraUniforms.uIntensity.value = 0;
        }
        workStations.forEach((ws) => resetWorkStationRest(ws));
        if (!workPreviewState.targetOpen && e <= 0.001) {
          workPreviewState.activeWorkId = null;
        }
        return;
      }

      if (!tmpWorkVec.fwd) {
        tmpWorkVec.fwd = new THREE.Vector3();
        tmpWorkVec.right = new THREE.Vector3();
        tmpWorkVec.up = new THREE.Vector3();
      }
      const camFwd = tmpWorkVec.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      const camRight = tmpWorkVec.right.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
      const camUp = tmpWorkVec.up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

      const mobile = isMobile();
      const focusDist = mobile ? 3.55 : 3.22;
      const visH = 2 * focusDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const visW = visH * camera.aspect;

      if (!workPreviewState.focusPos) workPreviewState.focusPos = new THREE.Vector3();
      if (mobile) {
        workPreviewState.focusPos
          .copy(camera.position)
          .addScaledVector(camFwd, focusDist)
          .addScaledVector(camUp, 0.24 * visH);
      } else {
        workPreviewState.focusPos
          .copy(camera.position)
          .addScaledVector(camFwd, focusDist)
          .addScaledVector(camRight, -0.215 * visW)
          .addScaledVector(camUp, 0.015 * visH);
      }

      if (!workPreviewState.restQuat) workPreviewState.restQuat = new THREE.Quaternion();
      workPreviewState.restQuat.setFromEuler(new THREE.Euler(0, WORKS_WING_ANGLE_RAD, 0));
      if (!workPreviewState.focusQuat) workPreviewState.focusQuat = new THREE.Quaternion();
      workPreviewState.focusQuat.copy(camera.quaternion);

      workStations.forEach((ws) => {
        if (ws !== activeWs) {
          resetWorkStationRest(ws);
          if (ws.ringMat) ws.ringMat.opacity *= (1 - e * 0.65);
          return;
        }
        ws.root.position.lerpVectors(ws.pos, workPreviewState.focusPos, e);
        ws.root.quaternion.slerpQuaternions(workPreviewState.restQuat, workPreviewState.focusQuat, e);
        const restSc = ws.baseScale || 1.0;
        const targetSc = mobile ? restSc * 1.32 : restSc * 1.72;
        ws.root.scale.setScalar(THREE.MathUtils.lerp(restSc, targetSc, e));
      });

      if (workPreviewState.auraMesh && workPreviewState.auraUniforms) {
        const aura = workPreviewState.auraMesh;
        aura.visible = true;
        aura.position.copy(activeWs.root.position).addScaledVector(camFwd, 0.48);
        aura.quaternion.copy(camera.quaternion);
        const auraSize = mobile ? 2.15 : 2.78;
        aura.scale.set(auraSize, auraSize, 1);
        workPreviewState.auraUniforms.uIntensity.value = e;
      }
    }

    function openWorkPreview(workId, instant = false) {
      if (!workId) return;
      const matchedIdx = findWorkIndex(workId);
      const matchedWs = matchedIdx >= 0 ? workStations[matchedIdx] : null;
      const canonicalId = matchedWs ? matchedWs.work.id : workId;
      if (matchedIdx >= 0) {
        mobileWorkIndex = matchedIdx;
        updateMobileStepperUI();
      }
      if (workPreviewState.activeWorkId && workPreviewState.activeWorkId !== canonicalId) {
        const prevWs = workStations.find(
          (w) =>
            w.work.id === workPreviewState.activeWorkId ||
            w.work.slug === workPreviewState.activeWorkId
        );
        resetWorkStationRest(prevWs);
      }
      workPreviewState.activeWorkId = canonicalId;
      workPreviewState.targetOpen = true;
      if (instant || isReduced() || !initialized || !active || suspended) {
        if (isMobile() && initialized && currentStation === 'works' && camState.pos && camState.target) {
          const preset = getCameraPreset('works');
          camState.pos.copy(preset.pos);
          camState.target.copy(preset.target);
          camState.fromPos.copy(preset.pos);
          camState.fromTarget.copy(preset.target);
          camState.toPos.copy(preset.pos);
          camState.toTarget.copy(preset.target);
          camState.useKnightMove = false;
          camState.flightT = 1;
          camera.position.copy(preset.pos);
          camera.lookAt(preset.target);
          camera.updateMatrixWorld();
        }
        workPreviewState.progress = 1;
        workPreviewState.fromVal = 1;
        workPreviewState.toVal = 1;
        workPreviewState.animating = false;
        applyWorkPreviewTransform(1);
        notifyWorkPreview(true);
        updateProjectedOverlays();
        if (initialized && active && !suspended) {
          renderOneFrame();
        }
        return;
      }
      workPreviewState.fromVal = workPreviewState.progress;
      workPreviewState.toVal = 1;
      workPreviewState.startMs = performance.now();
      workPreviewState.durationMs = PREVIEW_DURATION_MS;
      workPreviewState.animating = true;
      notifyWorkPreview(false);
      updateProjectedOverlays();
      syncLoop();
    }

    function closeWorkPreview(instant = false) {
      if (!workPreviewState.targetOpen && workPreviewState.progress <= 0.001 && !workPreviewState.animating) return;
      workPreviewState.targetOpen = false;
      if (instant || isReduced() || !initialized || !active || suspended) {
        workPreviewState.progress = 0;
        workPreviewState.fromVal = 0;
        workPreviewState.toVal = 0;
        workPreviewState.animating = false;
        applyWorkPreviewTransform(0);
        workPreviewState.activeWorkId = null;
        notifyWorkPreview(true);
        updateProjectedOverlays();
        if (initialized && active && !suspended) {
          renderOneFrame();
        }
        return;
      }
      workPreviewState.fromVal = workPreviewState.progress;
      workPreviewState.toVal = 0;
      workPreviewState.startMs = performance.now();
      workPreviewState.durationMs = PREVIEW_DURATION_MS;
      workPreviewState.animating = true;
      notifyWorkPreview(false);
      updateProjectedOverlays();
      syncLoop();
    }

    function animateScene(dt, frameNow) {
      elapsedTime += dt;
      const reducedVal = isReduced() ? 1.0 : 0.0;

      for (let i = 0; i < shaderUniforms.length; i += 1) {
        shaderUniforms[i].uTime.value = elapsedTime;
        if (shaderUniforms[i].uReduced) {
          shaderUniforms[i].uReduced.value = reducedVal;
        }
      }

      if (starGroup) {
        const hoverTarget = (starPhysics.hovering || starPhysics.dragging) ? 1 : 0;
        starPhysics.hoverEnergy += (hoverTarget - starPhysics.hoverEnergy) * Math.min(1, dt * 8);

        let breathOffset = 0;
        if (!isReduced()) {
          breathOffset = Math.sin(elapsedTime * 1.15) * 0.045 + starPhysics.hoverEnergy * 0.022;
          starGroup.position.y = starPhysics.baseY + breathOffset;

          if (!starPhysics.dragging) {
            const stepY = (starPhysics.idleSpinSpeed + starPhysics.velY) * dt;
            const stepX = starPhysics.velX * dt;
            starPhysics.rotY += stepY;
            starPhysics.rotX += stepX;

            if (starPhysics.quat && starDeltaQuat && starAxisY && starAxisX) {
              starDeltaQuat.setFromAxisAngle(starAxisY, stepY);
              starPhysics.quat.premultiply(starDeltaQuat);
              starDeltaQuat.setFromAxisAngle(starAxisX, stepX);
              starPhysics.quat.premultiply(starDeltaQuat);
              starPhysics.quat.normalize();
            }

            starPhysics.velY *= Math.exp(-dt * 2.15);
            starPhysics.velX *= Math.exp(-dt * 2.15);
            if (Math.abs(starPhysics.velY) < 0.001) starPhysics.velY = 0;
            if (Math.abs(starPhysics.velX) < 0.001) starPhysics.velX = 0;
          }
        }

        if (starPhysics.quat) {
          starGroup.quaternion.copy(starPhysics.quat);
        }

        if (starShadowMesh) {
          const shadowScale = 1.0 - breathOffset * 1.4;
          starShadowMesh.scale.set(shadowScale, shadowScale, 1);
        }
      }

      // Floating iridescent liquid-glass sculptures over the left shelf
      for (let i = 0; i < workStations.length; i += 1) {
        const ws = workStations[i];
        const isHovered = hoveredKey === `work:${ws.work.id}` || (currentStation === 'overview' && hoveredKey === 'station:works');
        ws.hoverEnergy += ((isHovered ? 1 : 0) - ws.hoverEnergy) * Math.min(1, dt * 8);
        ws.ringMat.opacity = 0.18 + ws.hoverEnergy * 0.56;

        const isFocusedPreview = workPreviewState.activeWorkId === ws.work.id && workPreviewState.progress > 0.01;
        const tLoc = elapsedTime + i * 1.25;
        for (let j = 0; j < ws.animTargets.length; j += 1) {
          const item = ws.animTargets[j];
          if (item.node) {
            const spinMult = isFocusedPreview ? 0.55 : (item.spinSpeed || 0.34);
            item.node.rotation.y = tLoc * spinMult + ws.hoverEnergy * 0.35;
            item.node.position.y = item.baseY + Math.sin(tLoc * 1.35) * (item.bobAmp || 0.042) + ws.hoverEnergy * 0.035;
          }
        }
      }

      // Unified Tier 1 Work Preview timeline (520ms cubic-bezier(0.22, 1, 0.36, 1))
      if (workPreviewState.animating) {
        const nowMs = typeof frameNow === 'number' ? frameNow : performance.now();
        const raw = clamp01((nowMs - workPreviewState.startMs) / workPreviewState.durationMs);
        const curve = evalPreviewBezier(raw);
        const val = workPreviewState.fromVal + (workPreviewState.toVal - workPreviewState.fromVal) * curve;
        workPreviewState.progress = raw >= 1 ? workPreviewState.toVal : val;
        if (raw >= 1) {
          workPreviewState.animating = false;
        }
        applyWorkPreviewTransform(workPreviewState.progress);
        notifyWorkPreview(!workPreviewState.animating);
      } else {
        applyWorkPreviewTransform(workPreviewState.progress);
      }

      // Envelope open/close progress (~0.60s)
      const targetP = envelopeState.targetOpen ? 1 : 0;
      if (Math.abs(envelopeState.progress - targetP) > 0.001) {
        const step = dt / 0.60;
        if (envelopeState.progress < targetP) {
          envelopeState.progress = Math.min(targetP, envelopeState.progress + step);
        } else {
          envelopeState.progress = Math.max(targetP, envelopeState.progress - step);
        }
      } else {
        envelopeState.progress = targetP;
      }

      // Contact Floating Emblems animation over the right shelf
      for (let i = 0; i < contactStations.length; i += 1) {
        const cs = contactStations[i];
        const isHovered = hoveredKey === `contact:${cs.key}` || (currentStation === 'overview' && hoveredKey === 'station:contact');
        cs.hoverEnergy += ((isHovered ? 1 : 0) - cs.hoverEnergy) * Math.min(1, dt * 8);

        const tLoc = elapsedTime + i * 1.4;
        const rotDamp = cs.key === 'email' ? (1 - envelopeState.progress) : 1;
        cs.emblemGroup.position.y = Math.sin(tLoc * 1.25) * 0.038 * rotDamp + cs.hoverEnergy * 0.035 * rotDamp;
        cs.emblemGroup.rotation.y = Math.sin(tLoc * 0.55) * 0.24 * rotDamp;
        if (cs.key !== 'email') {
          const baseSc = cs.baseScale || 0.86;
          const sc = baseSc * (1 + cs.hoverEnergy * 0.06);
          cs.emblemGroup.scale.set(sc, sc, sc);
        }

        const ringScale = (cs.baseScale || 0.86) / 0.86;
        if (cs.goldRingMat) {
          cs.goldRingMat.opacity = 0.24 + cs.hoverEnergy * 0.34;
        }
        if (cs.pulseTime >= 0) {
          cs.pulseTime += dt * 1.45;
          if (cs.pulseTime >= 1) {
            cs.pulseTime = -1;
            cs.pulseMat.opacity = 0;
            cs.pulseRing.scale.set(ringScale, 0.24 * ringScale, 1);
          } else {
            const rScale = (1 + cs.pulseTime * 1.25) * ringScale;
            cs.pulseRing.scale.set(rScale, rScale * 0.24, 1);
            cs.pulseMat.opacity = (1 - cs.pulseTime) * 0.85;
          }
        } else {
          cs.pulseRing.scale.set(ringScale, 0.24 * ringScale, 1);
          cs.pulseMat.opacity = cs.hoverEnergy * 0.38;
        }
      }

      applyEnvelopeTransform(envelopeState.progress);
    }

    function evalCubicBezier(out, p0, p1, p2, p3, t) {
      const omt = 1 - t;
      const omt2 = omt * omt;
      const t2 = t * t;
      const w0 = omt2 * omt;
      const w1 = 3 * omt2 * t;
      const w2 = 3 * omt * t2;
      const w3 = t2 * t;
      out.set(
        w0 * p0.x + w1 * p1.x + w2 * p2.x + w3 * p3.x,
        w0 * p0.y + w1 * p1.y + w2 * p2.y + w3 * p3.y,
        w0 * p0.z + w1 * p1.z + w2 * p2.z + w3 * p3.z
      );
    }

    const tmpCamPos = new Array(2);
    function updateCamera(dt) {
      if (!camera || !camState.pos) return;

      if (camState.flightT < 1) {
        camState.flightT = Math.min(1, camState.flightT + dt / Math.max(camState.flightDuration, 0.1));
        const t = camState.flightT;
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        if (camState.useKnightMove && camState.cp1Pos && camState.cp2Pos) {
          evalCubicBezier(camState.pos, camState.fromPos, camState.cp1Pos, camState.cp2Pos, camState.toPos, eased);
          evalCubicBezier(camState.target, camState.fromTarget, camState.cp1Target, camState.cp2Target, camState.toTarget, eased);
        } else {
          camState.pos.lerpVectors(camState.fromPos, camState.toPos, eased);
          camState.target.lerpVectors(camState.fromTarget, camState.toTarget, eased);
          camState.pos.y += Math.sin(t * Math.PI) * 0.18;
        }
      }

      let transitZ = 0;
      let targetFov = getBaseFov();

      if (portalTransit.active) {
        if (portalTransit.direction === 'entering') {
          const t = clamp01((portalTransit.progress - 0.32) / 0.68);
          const easeOut = 1 - Math.pow(1 - t, 3);
          const rem = 1 - easeOut;
          targetFov = getBaseFov() - rem * 6.0;
          transitZ = -rem * 2.2;
        } else if (portalTransit.direction === 'leaving') {
          const leaveT = clamp01(1 - portalTransit.progress);
          const easeIn = leaveT * leaveT;
          targetFov = getBaseFov() + easeIn * 4.5;
          transitZ = easeIn * 1.4;
        }
      }

      if (!tmpCamPos[0]) {
        tmpCamPos[0] = new THREE.Vector3();
        tmpCamPos[1] = new THREE.Vector3();
      }
      const isWorksTurn = currentStation === 'works' || (camState.flightT < 1 && camState.useKnightMove);

      const finalPos = tmpCamPos[0].set(
        camState.pos.x,
        camState.pos.y,
        camState.pos.z + transitZ
      );
      const finalTarget = tmpCamPos[1].copy(camState.target);

      const aspect = viewW / Math.max(viewH, 1);
      if (!isWorksTurn) {
        clampCameraToBackdrop(finalPos, finalTarget, targetFov, aspect, isMobile() ? 0.975 : OVERVIEW_MARGIN);
      }

      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }

      camera.position.copy(finalPos);
      camera.lookAt(finalTarget);
      camera.updateMatrixWorld();
    }

    function renderOneFrame() {
      if (!initialized || suspended || !renderer || !scene || !camera) return;
      updateCamera(0.016);
      animateScene(0);
      renderer.render(scene, camera);
      updateProjectedOverlays();
    }

    function tick(now) {
      if (!active || suspended || modalPaused || document.hidden || isReduced()) {
        rafId = null;
        return;
      }

      const frameNow = now || performance.now();
      const minInterval = workPreviewState.animating
        ? 0
        : ((camState.flightT < 1 || portalTransit.active) ? 16 : 24);
      if (lastDrawMs === 0 || frameNow - lastDrawMs >= minInterval) {
        const dt = lastDrawMs === 0 ? 0.016 : clamp((frameNow - lastDrawMs) / 1000, 0.004, 0.05);
        lastDrawMs = frameNow;
        updateCamera(dt);
        animateScene(dt, frameNow);
        renderer.render(scene, camera);
        updateProjectedOverlays();
      }
      rafId = requestAnimationFrame(tick);
    }

    function syncLoop() {
      if (!active || suspended || modalPaused || document.hidden || !initialized) {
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
        renderOneFrame();
        return;
      }
      if (rafId === null) {
        lastDrawMs = 0;
        rafId = requestAnimationFrame(tick);
      }
    }

    /* ----------------------------------------------------------------------
       9. Raycasting & Pointer/Touch Interaction
       ---------------------------------------------------------------------- */
    function pickHit(clientX, clientY) {
      if (!initialized || !raycaster || !camera) return null;
      const ndc = new THREE.Vector2(
        (clientX / Math.max(viewW, 1)) * 2 - 1,
        -(clientY / Math.max(viewH, 1)) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);

      if (currentStation === 'overview' || currentStation === 'about') {
        if (starMeshRef && raycaster.intersectObject(starMeshRef, true).length > 0) {
          return { kind: 'star', station: 'about' };
        }
        if (starCollider && raycaster.intersectObject(starCollider, false).length > 0) {
          return { kind: 'star', station: 'about' };
        }
      }

      if (currentStation === 'contact' && envelopeState.targetOpen) {
        const emailCs = contactStations.find((c) => c.key === 'email');
        if (emailCs && emailCs.root && raycaster.intersectObject(emailCs.root, true).length > 0) {
          return { kind: 'contact', station: 'contact', contactKey: 'email' };
        }
      }

      if (colliders.length === 0) return null;
      const hits = raycaster.intersectObjects(colliders, false);
      for (let i = 0; i < hits.length; i += 1) {
        const ud = hits[i].object.userData;
        if (!ud) continue;
        if (currentStation === 'overview') return ud;
        if (currentStation === 'works' && ud.kind === 'work') return ud;
        if (currentStation === 'contact' && ud.kind === 'contact') return ud;
      }
      return null;
    }

    function updateHoverFromPointer(clientX, clientY) {
      if (starPhysics.dragging) {
        canvas.style.cursor = 'grabbing';
        return;
      }
      const hit = pickHit(clientX, clientY);
      if (!hit) {
        starPhysics.hovering = false;
        hoveredKey = null;
        canvas.style.cursor = 'default';
        return;
      }
      if (hit.kind === 'star') {
        starPhysics.hovering = true;
        hoveredKey = currentStation === 'overview' ? 'station:about' : 'star';
        canvas.style.cursor = 'grab';
        return;
      }
      starPhysics.hovering = false;
      if (currentStation === 'overview') {
        hoveredKey = `station:${hit.station}`;
        canvas.style.cursor = 'pointer';
      } else if (hit.kind === 'work') {
        hoveredKey = `work:${hit.workId}`;
        canvas.style.cursor = 'pointer';
      } else if (hit.kind === 'contact') {
        hoveredKey = `contact:${hit.contactKey}`;
        canvas.style.cursor = 'pointer';
      } else {
        hoveredKey = null;
        canvas.style.cursor = 'default';
      }
    }

    function onWindowPointerMove(e) {
      if (!active || suspended || !starPhysics.dragging) return;
      if (starPhysics.pointerId !== null && e.pointerId !== undefined && e.pointerId !== starPhysics.pointerId) {
        return;
      }
      const dx = e.clientX - starPhysics.lastX;
      const dy = e.clientY - starPhysics.lastY;
      starPhysics.moveDist += Math.hypot(dx, dy);

      const sens = currentStation === 'about' ? 0.011 : 0.0125;
      const dY = dx * sens;
      const dX = dy * sens;
      starPhysics.rotY += dY;
      starPhysics.rotX += dX;

      if (starPhysics.quat && starDeltaQuat && starAxisY && starAxisX) {
        starDeltaQuat.setFromAxisAngle(starAxisY, dY);
        starPhysics.quat.premultiply(starDeltaQuat);
        starDeltaQuat.setFromAxisAngle(starAxisX, dX);
        starPhysics.quat.premultiply(starDeltaQuat);
        starPhysics.quat.normalize();
      }

      const nowMs = performance.now();
      const segDt = Math.max((nowMs - starPhysics.lastMoveMs) / 1000, 0.008);
      const instVelY = clamp(dY / segDt, -14, 14);
      const instVelX = clamp(dX / segDt, -14, 14);
      starPhysics.velY = starPhysics.velY * 0.55 + instVelY * 0.45;
      starPhysics.velX = starPhysics.velX * 0.55 + instVelX * 0.45;

      starPhysics.lastX = e.clientX;
      starPhysics.lastY = e.clientY;
      starPhysics.lastMoveMs = nowMs;

      if (isReduced()) {
        renderOneFrame();
      }
    }

    function onCanvasPointerMove(e) {
      if (!active || suspended || starPhysics.dragging) return;
      if (swipeState.down && Math.abs(e.clientX - swipeState.startX) > 14) {
        swipeState.moved = true;
      }
      updateHoverFromPointer(e.clientX, e.clientY);
    }

    function onCanvasPointerDown(e) {
      if (!active || suspended) return;
      if (currentStation === 'overview' || currentStation === 'about') {
        const hit = pickHit(e.clientX, e.clientY);
        if (hit && hit.kind === 'star') {
          e.preventDefault();
          starPhysics.dragging = true;
          starPhysics.hovering = true;
          starPhysics.pointerId = e.pointerId !== undefined ? e.pointerId : null;
          starPhysics.downX = e.clientX;
          starPhysics.downY = e.clientY;
          starPhysics.lastX = e.clientX;
          starPhysics.lastY = e.clientY;
          starPhysics.lastMoveMs = performance.now();
          starPhysics.moveDist = 0;
          starPhysics.velY *= 0.2;
          starPhysics.velX *= 0.2;
          if (typeof canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
            try {
              canvas.setPointerCapture(e.pointerId);
            } catch (_) {
              // Synthetic CDP/non-captured events may omit active pointer ids
            }
          }
          canvas.style.cursor = 'grabbing';
          document.body.style.cursor = 'grabbing';
          return;
        }
      }
      swipeState.down = true;
      swipeState.startX = e.clientX;
      swipeState.startY = e.clientY;
      swipeState.moved = false;
    }

    function finishStarDrag(e, cancelled = false) {
      if (!starPhysics.dragging) return;
      if (typeof canvas.releasePointerCapture === 'function' && starPhysics.pointerId !== null) {
        try {
          if (!canvas.hasPointerCapture || canvas.hasPointerCapture(starPhysics.pointerId)) {
            canvas.releasePointerCapture(starPhysics.pointerId);
          }
        } catch (_) {
          // Ignore release mismatch
        }
      }
      starPhysics.dragging = false;
      starPhysics.pointerId = null;
      document.body.style.cursor = '';

      if (!cancelled) {
        swipeState.suppressClickUntil = performance.now() + 260;
        if (starPhysics.moveDist < 6) {
          starPhysics.velY = Math.max(starPhysics.velY + 4.4, 4.8);
          starPhysics.velX = 0.35;
          if (currentStation === 'overview') {
            flyToStation('about');
          } else {
            if (typeof onStarInteract === 'function') onStarInteract('spin');
          }
          if (isReduced()) {
            starPhysics.rotY += 0.55;
            if (starPhysics.quat && starDeltaQuat && starAxisY) {
              starDeltaQuat.setFromAxisAngle(starAxisY, 0.55);
              starPhysics.quat.premultiply(starDeltaQuat).normalize();
            }
            renderOneFrame();
          }
        } else {
          if (performance.now() - starPhysics.lastMoveMs > 90) {
            starPhysics.velY *= 0.3;
            starPhysics.velX *= 0.3;
          }
          if (typeof onStarInteract === 'function') onStarInteract('drag');
        }
      }

      if (e && typeof e.clientX === 'number') {
        updateHoverFromPointer(e.clientX, e.clientY);
      } else {
        starPhysics.hovering = false;
        canvas.style.cursor = 'default';
      }
    }

    function onCanvasPointerUp(e) {
      if (starPhysics.dragging) {
        finishStarDrag(e, false);
        return;
      }
      if (!swipeState.down) return;
      const dx = e.clientX - swipeState.startX;
      swipeState.down = false;

      if (isMobile() && currentStation === 'works' && Math.abs(dx) > 42) {
        swipeState.suppressClickUntil = performance.now() + 260;
        stepMobileWork(dx < 0 ? 1 : -1);
      }
    }

    function onCanvasPointerCancel(e) {
      if (starPhysics.dragging) {
        finishStarDrag(e, true);
      }
      swipeState.down = false;
    }

    function onCanvasClick(e) {
      if (!active || suspended || !initialized) return;
      if (performance.now() < swipeState.suppressClickUntil) return;
      const hit = pickHit(e.clientX, e.clientY);
      if (!hit) return;

      if (hit.kind === 'star') {
        starPhysics.velY = Math.max(starPhysics.velY + 4.4, 4.8);
        starPhysics.velX = 0.35;
        if (currentStation === 'overview') {
          flyToStation('about');
        } else if (typeof onStarInteract === 'function') {
          onStarInteract('spin');
        }
        return;
      }

      if (currentStation === 'overview') {
        flyToStation(hit.station);
      } else if (currentStation === 'works' && hit.kind === 'work') {
        if (typeof onOpenWork === 'function') onOpenWork(hit.workId);
      } else if (currentStation === 'contact' && hit.kind === 'contact') {
        if (typeof onContactAction === 'function') onContactAction(hit.contactKey);
      }
    }

    canvas.addEventListener('pointermove', onCanvasPointerMove, { passive: true });
    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    canvas.addEventListener('pointerdown', onCanvasPointerDown, { passive: false });
    window.addEventListener('pointerup', onCanvasPointerUp, { passive: true });
    window.addEventListener('pointercancel', onCanvasPointerCancel, { passive: true });
    canvas.addEventListener('click', onCanvasClick);
    canvas.addEventListener('pointerleave', () => {
      if (!starPhysics.dragging) {
        starPhysics.hovering = false;
        hoveredKey = null;
        canvas.style.cursor = 'default';
      }
    }, { passive: true });

    let resizeTimer = null;
    function onResize() {
      if (!active || suspended || !initialized) return;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        resizeRenderer();
        updateShelfLayout();
        const preset = getCameraPreset(currentStation);
        camState.pos.copy(preset.pos);
        camState.target.copy(preset.target);
        camState.toPos.copy(preset.pos);
        camState.toTarget.copy(preset.target);
        camState.useKnightMove = false;
        camState.flightT = 1;
        renderOneFrame();
        updateMobileStepperUI();
      }, 110);
    }

    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', syncLoop);
    if (prefersReducedMotion && typeof prefersReducedMotion.addEventListener === 'function') {
      prefersReducedMotion.addEventListener('change', syncLoop);
    }

    /* ----------------------------------------------------------------------
       10. Public API
       ---------------------------------------------------------------------- */
    function setWorksData(works) {
      worksData = Array.isArray(works) ? works.slice(0, 4) : [];
      if (initialized && scene && sceneMats && workStations.length === 0 && worksData.length > 0) {
        buildWorksWing(sceneMats);
        updateShelfLayout();
        buildProjectedDomItems();
        updateMobileStepperUI();
        if (currentStation === 'works') {
          flyToStation('works', true);
        }
        if (active && !suspended) {
          renderOneFrame();
        }
      }
    }

    function stepMobileWork(delta) {
      if (workStations.length <= 1) return;
      mobileWorkIndex = (mobileWorkIndex + delta + workStations.length) % workStations.length;
      updateMobileStepperUI();
      if (initialized && currentStation === 'works' && isMobile()) {
        flyToStation('works', false);
      }
    }

    function highlightStation(station) {
      hoveredKey = station ? `station:${station}` : null;
    }

    function pulseContactEmblem(key) {
      const cs = contactStations.find((c) => c.key === key);
      if (cs) cs.pulseTime = 0;
    }

    async function prepare(station = 'overview') {
      currentStation = ['overview', 'works', 'about', 'contact'].includes(station) ? station : 'overview';
      const ok = await initThreeScene();
      if (!ok || disposed) return false;
      suspended = false;
      resizeRenderer();
      updateShelfLayout();
      flyToStation(currentStation, true);
      renderOneFrame();
      return true;
    }

    async function activate(station = 'overview') {
      active = true;
      suspended = false;
      const ok = await initThreeScene();
      if (!ok || disposed) return;
      resizeRenderer();
      updateShelfLayout();
      flyToStation(station, true);
      syncLoop();
      renderOneFrame();
    }

    function setPortalTransit(progress, direction = 'idle') {
      portalTransit.direction = direction;
      portalTransit.progress = clamp01(progress);
      portalTransit.active = direction === 'entering' || direction === 'leaving';

      if (!portalTransit.active) {
        if (camera) {
          const baseFov = getBaseFov();
          if (Math.abs(camera.fov - baseFov) > 0.05) {
            camera.fov = baseFov;
            camera.updateProjectionMatrix();
          }
        }
        return;
      }

      if (initialized && !suspended && rafId === null) {
        if (
          (direction === 'entering' && portalTransit.progress >= 0.35) ||
          (direction === 'leaving' && portalTransit.progress >= 0.32)
        ) {
          renderOneFrame();
        }
      }
    }

    function suspend() {
      active = false;
      suspended = true;
      hoveredKey = null;
      starPhysics.dragging = false;
      starPhysics.hovering = false;
      starPhysics.pointerId = null;
      document.body.style.cursor = '';
      portalTransit.active = false;
      portalTransit.direction = 'idle';
      if (envelopeState.targetOpen) {
        setEmailEnvelopeOpen(false);
      }
      if (workPreviewState.targetOpen || workPreviewState.activeWorkId) {
        closeWorkPreview(true);
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (renderer) {
        renderer.setPixelRatio(1);
        renderer.setSize(1, 1, false);
      }
    }

    function setModalPaused(paused) {
      modalPaused = Boolean(paused);
      updateProjectedOverlays();
      syncLoop();
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      suspend();
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onCanvasPointerUp);
      window.removeEventListener('pointercancel', onCanvasPointerCancel);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', syncLoop);
      disposables.forEach((res) => {
        if (res && typeof res.dispose === 'function') res.dispose();
      });
      disposables.length = 0;
      if (envRT) {
        envRT.dispose();
        envRT = null;
      }
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
    }

    window.addEventListener('pagehide', dispose, { once: true });

    return {
      setWorksData,
      prepare,
      activate,
      suspend,
      setPortalTransit,
      setModalPaused,
      goToStation: (st, instant = false) => flyToStation(st, instant),
      getCurrentStation: () => currentStation,
      focusWorkById,
      whenBackdropReady,
      stepMobileWork,
      highlightStation,
      pulseContactEmblem,
      toggleEmailEnvelope,
      setEmailEnvelopeOpen,
      isEmailEnvelopeOpen: () => envelopeState.targetOpen,
      openWorkPreview,
      closeWorkPreview,
      getPreviewWorkId: () => (workPreviewState.targetOpen ? workPreviewState.activeWorkId : null),
      setEmailParts: (parts) => {
        if (!Array.isArray(parts) || parts.length !== 4) return;
        activeEmailParts = parts.slice();
        if (envelopeState.letterCanvas && envelopeState.letterTexture) {
          drawLetterCanvas(envelopeState.letterCanvas);
          envelopeState.letterTexture.needsUpdate = true;
          if (initialized && active && !suspended) renderOneFrame();
        }
      },
      setStarRotation: (rotY, rotX = 0.03) => {
        starPhysics.rotY = rotY;
        starPhysics.rotX = rotX;
        starPhysics.velY = 0;
        starPhysics.velX = 0;
        if (starPhysics.quat && THREE) {
          starPhysics.quat.setFromEuler(new THREE.Euler(rotX, rotY, 0, 'YXZ'));
        }
        if (starGroup && starPhysics.quat) {
          starGroup.quaternion.copy(starPhysics.quat);
        }
        if (initialized && active && !suspended) renderOneFrame();
      },
      dispose,
      getDebugStats: () => ({
        initialized,
        webglFailed,
        active,
        suspended,
        currentStation,
        backdropLoaded,
        starLoaded,
        starTriangleCount,
        worksCount: workStations.length,
        contactCount: contactStations.length,
        starRotX: Number(starPhysics.rotX.toFixed(3)),
        starRotY: Number(starPhysics.rotY.toFixed(3)),
        starVelX: Number(starPhysics.velX.toFixed(3)),
        starVelY: Number(starPhysics.velY.toFixed(3)),
        camX: camera ? Number(camera.position.x.toFixed(3)) : (camState.pos ? Number(camState.pos.x.toFixed(3)) : 0),
        camY: camera ? Number(camera.position.y.toFixed(3)) : (camState.pos ? Number(camState.pos.y.toFixed(3)) : 0),
        camZ: camera ? Number(camera.position.z.toFixed(3)) : (camState.pos ? Number(camState.pos.z.toFixed(3)) : 0),
        camYawDeg: (camera && camState.target)
          ? Number((Math.atan2(camState.target.x - camera.position.x, -(camState.target.z - camera.position.z)) * 180 / Math.PI).toFixed(2))
          : 0,
        camPitchDeg: (camera && camState.target)
          ? Number((Math.atan2(camState.target.y - camera.position.y, Math.hypot(camState.target.x - camera.position.x, camState.target.z - camera.position.z)) * 180 / Math.PI).toFixed(2))
          : 0,
        flightT: Number(camState.flightT.toFixed(3)),
        useKnightMove: camState.useKnightMove,
        emailEnvelopeOpen: envelopeState.targetOpen,
        emailEnvelopeProgress: envelopeState.progress,
        emailEnvelopeScale: Number((envelopeState.openScale || 0).toFixed(3)),
        emailLetterText: envelopeState.letterText || '',
        emailEnvelopeCenterX: envelopeState.focusPos ? Number(envelopeState.focusPos.x.toFixed(3)) : 0,
        emailEnvelopeCenterY: envelopeState.focusPos ? Number(envelopeState.focusPos.y.toFixed(3)) : 0,
        emailEnvelopeCenterZ: envelopeState.focusPos ? Number(envelopeState.focusPos.z.toFixed(3)) : 0,
        workPreviewOpen: workPreviewState.targetOpen,
        workPreviewId: workPreviewState.activeWorkId,
        workPreviewProgress: Number(workPreviewState.progress.toFixed(3)),
        workPreviewAnimating: workPreviewState.animating,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        dpr: renderer ? renderer.getPixelRatio() : 0,
      }),
    };
  };
})();
