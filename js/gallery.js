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

  function extractChronoScore(work) {
    if (!work) return 0;
    const explicit = String(work.sortDate || '').trim();
    const isoMatch = explicit.match(/^((?:19|20)\d{2})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/);
    if (isoMatch) {
      const y = parseInt(isoMatch[1], 10);
      const m = isoMatch[2] ? parseInt(isoMatch[2], 10) : 0;
      const d = isoMatch[3] ? parseInt(isoMatch[3], 10) : 0;
      return y * 10000 + m * 100 + d;
    }
    const raw = `${work.year || ''} ${work.date || ''}`;
    const years = raw.match(/\b(?:19|20)\d{2}\b/g);
    if (years && years.length > 0) {
      const maxYear = Math.max(...years.map((yr) => parseInt(yr, 10)));
      return maxYear * 10000;
    }
    return 0;
  }

  function sortWorksChronologically(rawWorks) {
    if (!Array.isArray(rawWorks)) return [];
    return rawWorks
      .map((work, origIdx) => ({ work, origIdx, score: extractChronoScore(work) }))
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.origIdx - b.origIdx))
      .map((item) => item.work);
  }

  window.createExhibitionGallery = function createExhibitionGallery(options) {
    const {
      section,
      canvas,
      fallbackEl,
      stationLabelEls = [],
      placardsContainer,
      honoursPlacardsContainer,
      contactLabelsContainer,
      contactEnvelopeActionsEl,
      emailParts,
      mobileCounterEl,
      yearMarkerEl,
      yearValueEl,
      shelfStepEl,
      depthFillEl,
      prevBtnEl,
      nextBtnEl,
      resetViewBtnEl,
      prefersReducedMotion,
      onStationChange,
      onOpenWork,
      onOpenHonour,
      onWorkPreviewUpdate,
      onContactAction,
      onEmailEnvelopeChange,
      onStarInteract,
      onViewStateChange,
      onWebGLFallback,
    } = options || {};

    if (!section || !canvas) return null;

    const MOBILE_BREAKPOINT = 820;
    const isMobile = () => window.innerWidth < MOBILE_BREAKPOINT;
    const isReduced = () => Boolean(prefersReducedMotion && prefersReducedMotion.matches);
    const getOptimalDpr = () => {
      const raw = window.devicePixelRatio || 1;
      if (isMobile()) {
        const lowMem = navigator.deviceMemory && navigator.deviceMemory <= 3;
        const lowCores = navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4;
        return Math.min(raw, (lowMem || lowCores) ? 1.25 : 1.5);
      }
      return Math.min(raw, 2.0);
    };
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

    let currentStation = 'overview'; // 'overview' | 'works' | 'about' | 'honours' | 'contact'
    let previousStation = 'overview';
    let worksData = [];
    let researchWorksData = [];
    let funWorksData = [];
    let currentWorksMode = 'research'; // 'research' | 'fun'
    let honoursData = [];
    let mobileWorkIndex = 0;
    let hoveredKey = null; // 'station:works' | 'work:<id>' | 'honour:<id>' | 'contact:<key>' | 'star' | null
    let focusedHonourId = null;

    const worksModeTransition = {
      active: false,
      phase: 'idle', // 'idle' | 'out' | 'in'
      targetMode: 'research',
      direction: 1,
      startMs: 0,
      outDurationMs: 220,
      inDurationMs: 320,
      slideOffsetX: 0,
      fadeAlpha: 1,
      jewelMix: 0,
    };

    const VIEW_ZOOM_MIN = 1.0;
    const VIEW_ZOOM_MAX = 2.15;
    const viewInspect = {
      zoom: 1.0,
      targetZoom: 1.0,
      panX: 0,
      panY: 0,
      targetPanX: 0,
      targetPanY: 0,
      isModified: false,
    };

    const touchInspect = {
      mode: 'none', // 'none' | 'pinch' | 'pan-pending' | 'pan'
      startDist: 0,
      startZoom: 1.0,
      lastMidX: 0,
      lastMidY: 0,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moveDist: 0,
      lastTapMs: 0,
      lastTapX: 0,
      lastTapY: 0,
    };

    const desktopPan = {
      mode: 'none', // 'none' | 'pan-pending' | 'pan'
      pointerId: null,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moveDist: 0,
    };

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
    let honoursMats = null;
    let bgMeshRef = null;
    let leftWingMeshRef = null;
    let leftWingUniformsRef = null;
    let worksWingGroup = null;
    let worksShelfRoot = null;
    let shelfDecks = [];
    let floorCutoutGroup = null;
    let floorCutoutState = null;
    let floorApertureGlowMesh = null;
    let floorApertureGlowUniforms = null;
    let honoursWingGroup = null;
    let honoursShelfRoot = null;
    let honoursTrophyShelfGroup = null;
    let honoursTrophyShelfState = null;
    let previewPedestalGroup = null;
    let previewPedestalUniforms = null;
    let backdropUniforms = null;
    let backdropLoaded = false;
    let backdropShelfCleaned = false;
    let backdropRightShelfCleaned = false;
    let summitLogoLoaded = false;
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

    const ITEMS_PER_SHELF = 3;
    const MAX_SHELF_DECKS = 4;
    const MAX_POOL_SIZE = ITEMS_PER_SHELF * MAX_SHELF_DECKS;
    const SHELF_VERTICAL_PITCH = 2.55;
    const FLOOR_CUTOUT_LOCAL_Y = -1.03;
    const UPPER_ARCH_LOCAL_Y = 2.48;
    const HONOURS_WING_ANGLE_RAD = -0.275;
    const HONOURS_NX = Math.sin(HONOURS_WING_ANGLE_RAD);
    const HONOURS_NZ = Math.cos(HONOURS_WING_ANGLE_RAD);
    const EXACT_HONOURS_SHELF_TOP_Y = 0;
    const HONOURS_SHELF_DEPTH = 0.86;
    const SHELF_WALL_OFFSET = 0.62;
    const SCULPTURE_REST_Y = 0.44;
    const MOTIF_KEYS = [
      'aero-pde',
      'quantum-bifurcation',
      'qec-lattice',
      'trapped-ions',
      'entangled-photons',
      'dbr-cavity',
      'spacetime-quanta',
      'command-directive-prism',
      'wardrobe-lens-lattice',
      'finance-ledger-vault',
      'interactive-mechanism-rig',
    ];
    const HONOUR_MOTIF_KEYS = [
      'oxford-mphys-scroll',
      'ukqhack26-trophy',
      'osis-panel-crest',
      'fives-efa-trophy',
      'oxford-summit-emblem',
      'oups-president-crest',
      'fives-u18-trophy',
      'chalice-prism',
      'laurel-gimbal',
      'keynote-spire',
      'shield-monolith',
    ];
    const HONOUR_MOTIF_SCALE_MULT = {
      'oxford-mphys-scroll': 1.24,
    };
    const HONOUR_MOTIF_BASE_OFFSET = {
      'oxford-mphys-scroll': 0.4300,
      'ukqhack26-trophy': 0.3680,
      'osis-panel-crest': 0.3590,
      'fives-efa-trophy': 0.4480,
      'oxford-summit-emblem': 0.4050,
      'oups-president-crest': 0.3680,
      'fives-u18-trophy': 0.4200,
      'chalice-prism': 0.3514,
      'laurel-gimbal': 0.3606,
      'keynote-spire': 0.3606,
      'shield-monolith': 0.3606,
    };
    const HONOUR_MOTIF_GEOM_BOTTOM = {
      'oxford-mphys-scroll': 0.3150,
      'osis-panel-crest': 0.2438,
      'fives-efa-trophy': 0.3358,
      'oxford-summit-emblem': 0.2900,
      'oups-president-crest': 0.2530,
      'fives-u18-trophy': 0.3036,
    };
    const HONOUR_MOTIF_LEVITATION = {
      'oxford-mphys-scroll': { bobAmp: 0.019, bobFreq: 1.08 },
      'osis-panel-crest': { bobAmp: 0.020, bobFreq: 1.16 },
      'fives-efa-trophy': { bobAmp: 0.021, bobFreq: 1.18 },
      'oxford-summit-emblem': { bobAmp: 0.019, bobFreq: 1.12 },
      'oups-president-crest': { bobAmp: 0.020, bobFreq: 1.22 },
      'fives-u18-trophy': { bobAmp: 0.022, bobFreq: 1.15 },
    };

    const workEntries = [];
    const workSlots = [];
    const honourEntries = [];
    const honourSlots = [];
    let motifGeoCache = null;
    let honourMotifGeoCache = null;
    let sharedSlotGeos = null;
    let floorClipPlane = null;
    let upperArchClipPlane = null;
    let worksClipPlanes = [];
    let floorWorldY = -2.35;
    let upperWorldY = 1.08;
    let worksViewWeight = 0;
    let honoursViewWeight = 0;
    let activeYearDisplay = '';
    let activeShelfStepText = '1 / 1';

    const shelfFrame = {
      centerWorld: null,
      centerS: 4.25,
      spanX: 3.56,
      halfSpanX: 1.78,
      leftScale: 1.0,
      uStart: 0.160,
      uEnd: 0.302,
      mobile: false,
    };

    const shelfState = {
      current: 0,
      target: 0,
      velocity: 0,
      maxShelf: 0,
      freeScrolling: false,
      lastInputMs: 0,
      dragging: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      lastMoveMs: 0,
      moveDist: 0,
    };

    const honoursShelfFrame = {
      centerWorld: null,
      spanX: 3.30,
      halfSpanX: 1.65,
      slabWidth: 4.48,
      slopeDeltaY: 0,
      slopeAngleZ: 0,
      rightScale: 0.96,
      itemScale: 0.96,
      pitch: 1.50,
      uStart: 0.716,
      uEnd: 0.878,
      mobile: false,
    };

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

    const PREVIEW_DURATION_MS = 560;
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
      activeKind: null, // 'work' | 'honour' | null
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

    const MOTIF_DRAG_THRESHOLD_PX = 5.5;
    const motifDrag = {
      active: false,
      engaged: false,
      pendingWorksDisambig: false,
      inPreview: false,
      kind: null, // 'work' | 'honour' | 'contact'
      id: null,
      target: null,
      pointerId: null,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      lastMoveMs: 0,
      moveDist: 0,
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
      // Crisp specular highlight strips for optical glass facets & brushed champagne gold
      addStudioPanel(2.4, 14, [8, 11, 6], 0xFFF9EA, 2.35);
      addStudioPanel(2.6, 12, [-9, 9, 5], 0xE6F1FF, 2.05);

      const rt = pmrem.fromScene(envScene, 0.035);
      domeGeo.dispose();
      domeMat.dispose();
      panelGeos.forEach((g) => g.dispose());
      panelMats.forEach((m) => m.dispose());
      pmrem.dispose();
      return rt;
    }

    function createBrushedGoldTexture() {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#9e9e9e';
      g.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 1) {
        const v = 136 + Math.round(Math.sin(y * 1.7) * 18 + Math.cos(y * 4.3) * 14);
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(0, y, 128, 1);
      }
      for (let i = 0; i < 160; i += 1) {
        const y = (i * 29) % 128;
        const x = (i * 53) % 128;
        const w = 18 + (i % 44);
        const shade = i % 2 === 0 ? 'rgba(225,225,225,0.22)' : 'rgba(95,95,95,0.20)';
        g.fillStyle = shade;
        g.fillRect(x, y, w, 1);
      }
      const tex = track(new THREE.CanvasTexture(c));
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 3);
      tex.needsUpdate = true;
      return tex;
    }

    function createShelfContactShadowMat() {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
      grad.addColorStop(0.0, 'rgba(36, 30, 22, 0.34)');
      grad.addColorStop(0.42, 'rgba(48, 38, 26, 0.18)');
      grad.addColorStop(0.78, 'rgba(64, 50, 34, 0.05)');
      grad.addColorStop(1.0, 'rgba(64, 50, 34, 0.0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      const tex = track(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      return track(new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
      }));
    }

    function createShelfCausticMat(phaseOffset = 0) {
      const uniforms = {
        uTime: { value: 0 },
        uHover: { value: 0 },
        uPhase: { value: phaseOffset },
        uFade: { value: 1.0 },
        uJewelMix: { value: 0.0 },
        uFloorY: { value: floorWorldY },
        uUpperY: { value: upperWorldY },
      };
      shaderUniforms.push(uniforms);

      return track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uHover;
          uniform float uPhase;
          uniform float uFade;
          uniform float uJewelMix;
          uniform float uFloorY;
          uniform float uUpperY;
          varying vec2 vUv;
          varying vec3 vWorldPos;
          void main() {
            if (vWorldPos.y < uFloorY || vWorldPos.y > uUpperY) discard;
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float a = atan(p.y, p.x);
            float warp = sin(a * 3.0 + uTime * 0.55 + uPhase) * 0.055 + cos(a * 5.0 - uTime * 0.42) * 0.03;
            float arc1 = exp(-pow((r + warp - 0.52) * 8.5, 2.0));
            float arc2 = exp(-pow((r - warp * 0.8 - 0.28) * 11.0, 2.0));
            float core = exp(-r * r * 4.5);
            float edgeFade = smoothstep(1.0, 0.42, r);

            vec3 warmChampagne = vec3(0.96, 0.86, 0.64);
            vec3 softSapphire = vec3(0.58, 0.72, 0.90);
            vec3 mineralTeal = vec3(0.42, 0.68, 0.74);
            vec3 mineralSage = vec3(0.42, 0.66, 0.56);
            vec3 mineralRose = vec3(0.68, 0.44, 0.54);
            vec3 ivoryLight = vec3(1.0, 0.98, 0.93);

            float wave = sin(a * 2.0 - uTime * 0.5 + uPhase) * 0.5 + 0.5;
            vec3 researchCol = mix(softSapphire, warmChampagne, 0.58 + 0.28 * wave + uHover * 0.18);
            vec3 jewelMixCol = mix(mineralTeal, mix(mineralSage, mineralRose, 0.5 + 0.5 * cos(a * 2.0 + uPhase)), wave);
            vec3 col = mix(researchCol, mix(warmChampagne, jewelMixCol, 0.52), clamp(uJewelMix, 0.0, 1.0));
            col = mix(col, ivoryLight, core * 0.42);

            float intensity = (arc1 * 0.30 + arc2 * 0.22 + core * 0.24) * edgeFade * (0.24 + uHover * 0.34 + uJewelMix * 0.04) * uFade;
            gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.64));
          }
        `,
      }));
    }

    function createMaterials() {
      const brushedTex = createBrushedGoldTexture();
      const shelfShadowMat = createShelfContactShadowMat();
      shelfShadowMat.clippingPlanes = worksClipPlanes;
      return {
        contactShadow: createContactShadowMat(),
        shelfContactShadow: shelfShadowMat,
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
        opticalClearCrystal: track(new THREE.MeshPhysicalMaterial({
          color: 0xF7FBFF,
          transmission: 0.94,
          transparent: false,
          opacity: 1.0,
          ior: 1.54,
          thickness: 1.25,
          roughness: 0.03,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          specularIntensity: 1.0,
          attenuationColor: new THREE.Color(0xDDEEFF),
          attenuationDistance: 1.60,
          envMapIntensity: 2.60,
          clippingPlanes: worksClipPlanes,
        })),
        opticalSapphireCrystal: track(new THREE.MeshPhysicalMaterial({
          color: 0x285FB4,
          transmission: 0.80,
          transparent: false,
          opacity: 1.0,
          ior: 1.77,
          thickness: 1.35,
          roughness: 0.05,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          attenuationColor: new THREE.Color(0x0A2966),
          attenuationDistance: 0.72,
          envMapIntensity: 2.80,
          clippingPlanes: worksClipPlanes,
        })),
        opticalSapphireCore: track(new THREE.MeshPhysicalMaterial({
          color: 0x164494,
          metalness: 0.16,
          roughness: 0.10,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.65,
          iridescenceIOR: 1.40,
          iridescenceThicknessRange: [240, 560],
          envMapIntensity: 2.50,
          clippingPlanes: worksClipPlanes,
        })),
        opticalFrostedSatin: track(new THREE.MeshPhysicalMaterial({
          color: 0xEDF4FC,
          transmission: 0.76,
          transparent: false,
          opacity: 1.0,
          ior: 1.49,
          thickness: 0.95,
          roughness: 0.24,
          metalness: 0.0,
          clearcoat: 0.65,
          clearcoatRoughness: 0.14,
          iridescence: 0.45,
          iridescenceIOR: 1.34,
          iridescenceThicknessRange: [180, 460],
          attenuationColor: new THREE.Color(0xB8D6F5),
          attenuationDistance: 1.15,
          envMapIntensity: 2.15,
          clippingPlanes: worksClipPlanes,
        })),
        iridescentPearlCore: track(new THREE.MeshPhysicalMaterial({
          color: 0xFAF6EE,
          metalness: 0.16,
          roughness: 0.14,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          iridescence: 1.0,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [260, 620],
          sheen: 0.85,
          sheenRoughness: 0.22,
          sheenColor: new THREE.Color(0xDCEBFF),
          envMapIntensity: 2.20,
          clippingPlanes: worksClipPlanes,
        })),
        brushedChampagneGold: track(new THREE.MeshPhysicalMaterial({
          color: 0xDFBA68,
          metalness: 0.94,
          roughness: 0.22,
          roughnessMap: brushedTex,
          bumpMap: brushedTex,
          bumpScale: 0.008,
          clearcoat: 0.35,
          clearcoatRoughness: 0.18,
          envMapIntensity: 2.15,
          clippingPlanes: worksClipPlanes,
        })),
        jewelCyanGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0x3D8E9B,
          transmission: 0.74,
          transparent: false,
          opacity: 1.0,
          ior: 1.66,
          thickness: 1.05,
          roughness: 0.05,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.34,
          iridescenceIOR: 1.36,
          iridescenceThicknessRange: [200, 440],
          attenuationColor: new THREE.Color(0x22636E),
          attenuationDistance: 0.72,
          emissive: new THREE.Color(0x10333B),
          emissiveIntensity: 0.05,
          envMapIntensity: 2.35,
          clippingPlanes: worksClipPlanes,
        })),
        jewelEmeraldGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0x3B8265,
          transmission: 0.72,
          transparent: false,
          opacity: 1.0,
          ior: 1.68,
          thickness: 1.05,
          roughness: 0.05,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.32,
          iridescenceIOR: 1.36,
          iridescenceThicknessRange: [220, 460],
          attenuationColor: new THREE.Color(0x1F5740),
          attenuationDistance: 0.70,
          emissive: new THREE.Color(0x0E2B1E),
          emissiveIntensity: 0.05,
          envMapIntensity: 2.30,
          clippingPlanes: worksClipPlanes,
        })),
        jewelMagentaGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0x8B4A65,
          transmission: 0.70,
          transparent: false,
          opacity: 1.0,
          ior: 1.70,
          thickness: 1.05,
          roughness: 0.05,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.36,
          iridescenceIOR: 1.38,
          iridescenceThicknessRange: [220, 480],
          attenuationColor: new THREE.Color(0x5E2840),
          attenuationDistance: 0.68,
          emissive: new THREE.Color(0x2E111E),
          emissiveIntensity: 0.05,
          envMapIntensity: 2.35,
          clippingPlanes: worksClipPlanes,
        })),
        jewelCobaltGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0x365994,
          transmission: 0.74,
          transparent: false,
          opacity: 1.0,
          ior: 1.69,
          thickness: 1.05,
          roughness: 0.05,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.34,
          iridescenceIOR: 1.36,
          iridescenceThicknessRange: [210, 450],
          attenuationColor: new THREE.Color(0x1B366B),
          attenuationDistance: 0.70,
          emissive: new THREE.Color(0x102145),
          emissiveIntensity: 0.05,
          envMapIntensity: 2.35,
          clippingPlanes: worksClipPlanes,
        })),
        alabasterShelfDeck: track(new THREE.MeshPhysicalMaterial({
          color: 0xF7F2E8,
          roughness: 0.36,
          metalness: 0.02,
          clearcoat: 0.30,
          clearcoatRoughness: 0.28,
          envMapIntensity: 1.22,
          transparent: true,
          opacity: 1.0,
          clippingPlanes: worksClipPlanes,
        })),
        alabasterCutoutRim: track(new THREE.MeshPhysicalMaterial({
          color: 0xF2ECE0,
          roughness: 0.38,
          metalness: 0.02,
          clearcoat: 0.24,
          clearcoatRoughness: 0.30,
          envMapIntensity: 1.15,
          transparent: true,
          opacity: 1.0,
        })),
        brushedGoldCutoutTrim: track(new THREE.MeshPhysicalMaterial({
          color: 0xDFBA68,
          metalness: 0.92,
          roughness: 0.22,
          roughnessMap: brushedTex,
          clearcoat: 0.35,
          clearcoatRoughness: 0.18,
          envMapIntensity: 2.0,
          transparent: true,
          opacity: 1.0,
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

    function createSummitLogoCrestTexture() {
      const size = 512;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');

      const paintCrestGround = (targetCtx, sz) => {
        const half = sz * 0.5;
        targetCtx.clearRect(0, 0, sz, sz);
        targetCtx.save();
        targetCtx.beginPath();
        targetCtx.arc(half, half, half - 2, 0, Math.PI * 2);
        targetCtx.clip();

        const bgGrad = targetCtx.createRadialGradient(half * 0.86, half * 0.72, sz * 0.06, half, half, half);
        bgGrad.addColorStop(0.0, '#123980');
        bgGrad.addColorStop(0.56, '#092252');
        bgGrad.addColorStop(1.0, '#04112C');
        targetCtx.fillStyle = bgGrad;
        targetCtx.fillRect(0, 0, sz, sz);

        const sheenGrad = targetCtx.createLinearGradient(0, 0, sz, sz);
        sheenGrad.addColorStop(0.0, 'rgba(218, 236, 255, 0.14)');
        sheenGrad.addColorStop(0.45, 'rgba(218, 236, 255, 0.04)');
        sheenGrad.addColorStop(1.0, 'rgba(10, 24, 58, 0.18)');
        targetCtx.fillStyle = sheenGrad;
        targetCtx.fillRect(0, 0, sz, sz);
        targetCtx.restore();

        const ringGrad = targetCtx.createLinearGradient(0, 0, sz, sz);
        ringGrad.addColorStop(0.0, '#FFF1C2');
        ringGrad.addColorStop(0.48, '#E6C26E');
        ringGrad.addColorStop(1.0, '#C7953B');

        targetCtx.strokeStyle = ringGrad;
        targetCtx.lineWidth = 6;
        targetCtx.beginPath();
        targetCtx.arc(half, half, 247, 0, Math.PI * 2);
        targetCtx.stroke();

        targetCtx.strokeStyle = 'rgba(230, 194, 110, 0.82)';
        targetCtx.lineWidth = 2.2;
        targetCtx.beginPath();
        targetCtx.arc(half, half, 236, 0, Math.PI * 2);
        targetCtx.stroke();
      };

      const paintGlossOverlay = (targetCtx, sz) => {
        const half = sz * 0.5;
        targetCtx.save();
        targetCtx.beginPath();
        targetCtx.arc(half, half, 234, 0, Math.PI * 2);
        targetCtx.clip();
        const glossGrad = targetCtx.createLinearGradient(40, 20, 310, 290);
        glossGrad.addColorStop(0.0, 'rgba(255, 252, 240, 0.16)');
        glossGrad.addColorStop(0.55, 'rgba(255, 252, 240, 0.04)');
        glossGrad.addColorStop(1.0, 'rgba(255, 252, 240, 0.0)');
        targetCtx.fillStyle = glossGrad;
        targetCtx.beginPath();
        targetCtx.ellipse(half * 0.78, half * 0.52, half * 0.76, half * 0.44, -0.45, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.restore();
      };

      // Immediate procedural fallback prior to offscreen PNG decode
      paintCrestGround(ctx, size);
      ctx.save();
      ctx.strokeStyle = '#E6C26E';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(256, 256, 176, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(224, 242, 46, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(124, 336);
      ctx.lineTo(192, 268);
      ctx.lineTo(246, 314);
      ctx.lineTo(308, 264);
      ctx.lineTo(388, 336);
      ctx.stroke();
      ctx.restore();
      paintGlossOverlay(ctx, size);

      const maxAniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
      const tex = track(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (disposed) return;
        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = size;
        srcCanvas.height = size;
        const sCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
        sCtx.fillStyle = '#FFFFFF';
        sCtx.fillRect(0, 0, size, size);
        sCtx.drawImage(img, 22, 22, size - 44, size - 44);
        const srcData = sCtx.getImageData(0, 0, size, size).data;

        const goldCanvas = document.createElement('canvas');
        goldCanvas.width = size;
        goldCanvas.height = size;
        const gCtx = goldCanvas.getContext('2d');
        const gImg = gCtx.createImageData(size, size);
        const gData = gImg.data;

        const shadowCanvas = document.createElement('canvas');
        shadowCanvas.width = size;
        shadowCanvas.height = size;
        const shCtx = shadowCanvas.getContext('2d');
        const shImg = shCtx.createImageData(size, size);
        const shData = shImg.data;

        for (let y = 0; y < size; y += 1) {
          const brushGrain = Math.sin(y * 1.15) * 5;
          for (let x = 0; x < size; x += 1) {
            const idx = (y * size + x) * 4;
            const r = srcData[idx];
            const g = srcData[idx + 1];
            const alphaFactor = srcData[idx + 3] / 255;
            const rg = 0.55 * r + 0.45 * g;
            const rawInk = clamp01((246 - rg) / 192);
            const ink = rawInk > 0.04 ? clamp01(Math.pow(rawInk, 0.78) * 1.18) * alphaFactor : 0;
            if (ink <= 0.004) continue;

            const tGrad = clamp01((x * 0.58 + y * 0.42) / size);
            let gr;
            let gg;
            let gb;
            if (tGrad < 0.5) {
              const k = tGrad * 2;
              gr = 255 + (231 - 255) * k;
              gg = 241 + (192 - 241) * k;
              gb = 194 + (101 - 194) * k;
            } else {
              const k = (tGrad - 0.5) * 2;
              gr = 231 + (199 - 231) * k;
              gg = 192 + (149 - 192) * k;
              gb = 101 + (59 - 101) * k;
            }

            gData[idx] = clamp(Math.round(gr + brushGrain), 0, 255);
            gData[idx + 1] = clamp(Math.round(gg + brushGrain * 0.8), 0, 255);
            gData[idx + 2] = clamp(Math.round(gb + brushGrain * 0.4), 0, 255);
            gData[idx + 3] = clamp(Math.round(ink * 255), 0, 255);

            shData[idx] = 3;
            shData[idx + 1] = 10;
            shData[idx + 2] = 28;
            shData[idx + 3] = clamp(Math.round(ink * 185), 0, 255);
          }
        }

        gCtx.putImageData(gImg, 0, 0);
        shCtx.putImageData(shImg, 0, 0);

        paintCrestGround(ctx, size);
        ctx.save();
        ctx.beginPath();
        ctx.arc(size * 0.5, size * 0.5, 234, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(shadowCanvas, 0, 2);
        ctx.drawImage(goldCanvas, 0, 0);
        ctx.restore();
        paintGlossOverlay(ctx, size);

        tex.needsUpdate = true;
        summitLogoLoaded = true;
        if (initialized && active && !suspended) {
          renderOneFrame();
        }
      };
      img.onerror = () => {
        // Keep clean procedural crest fallback silently
      };
      img.src = './honours/oups/summit_logo_png.png';
      return tex;
    }

    function createHonoursMaterials(mats) {
      const cloneUnclipped = (mat) => {
        const cloned = mat.clone();
        cloned.clippingPlanes = [];
        track(cloned);
        return cloned;
      };
      const summitCrestTex = createSummitLogoCrestTexture();
      return {
        shelfContactShadow: cloneUnclipped(mats.shelfContactShadow),
        opticalClearCrystal: cloneUnclipped(mats.opticalClearCrystal),
        opticalSapphireCrystal: cloneUnclipped(mats.opticalSapphireCrystal),
        opticalSapphireCore: cloneUnclipped(mats.opticalSapphireCore),
        opticalFrostedSatin: cloneUnclipped(mats.opticalFrostedSatin),
        iridescentPearlCore: cloneUnclipped(mats.iridescentPearlCore),
        brushedChampagneGold: cloneUnclipped(mats.brushedChampagneGold),
        etherealIridescentCrystal: track(new THREE.MeshPhysicalMaterial({
          color: 0xF5F8FF,
          transmission: 0.86,
          transparent: false,
          opacity: 1.0,
          ior: 1.62,
          thickness: 1.40,
          roughness: 0.035,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          specularIntensity: 1.0,
          iridescence: 1.0,
          iridescenceIOR: 1.46,
          iridescenceThicknessRange: [280, 760],
          sheen: 0.65,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0xC6B8FF),
          attenuationColor: new THREE.Color(0x88C8FF),
          attenuationDistance: 1.25,
          envMapIntensity: 2.95,
        })),
        etherealPrismBevel: track(new THREE.MeshPhysicalMaterial({
          color: 0xEEF5FF,
          transmission: 0.88,
          transparent: false,
          opacity: 1.0,
          ior: 1.72,
          thickness: 1.55,
          roughness: 0.025,
          metalness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.015,
          specularIntensity: 1.0,
          iridescence: 1.0,
          iridescenceIOR: 1.56,
          iridescenceThicknessRange: [320, 860],
          sheen: 0.90,
          sheenRoughness: 0.14,
          sheenColor: new THREE.Color(0xFFE3A8),
          attenuationColor: new THREE.Color(0x6BA8FF),
          attenuationDistance: 1.05,
          envMapIntensity: 3.15,
        })),
        iridescentOpalescentGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0xDDEAFF,
          transmission: 0.72,
          transparent: false,
          opacity: 1.0,
          ior: 1.68,
          thickness: 1.15,
          roughness: 0.06,
          metalness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          iridescence: 1.0,
          iridescenceIOR: 1.52,
          iridescenceThicknessRange: [340, 820],
          emissive: new THREE.Color(0x3B5CA8),
          emissiveIntensity: 0.14,
          attenuationColor: new THREE.Color(0x7468D8),
          attenuationDistance: 0.95,
          envMapIntensity: 2.85,
        })),
        luminousPearlGlow: track(new THREE.MeshPhysicalMaterial({
          color: 0xFFFDF7,
          metalness: 0.14,
          roughness: 0.10,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 1.0,
          iridescenceIOR: 1.45,
          iridescenceThicknessRange: [300, 720],
          emissive: new THREE.Color(0xE8D8FF),
          emissiveIntensity: 0.24,
          sheen: 0.95,
          sheenRoughness: 0.16,
          sheenColor: new THREE.Color(0x9CE2FF),
          envMapIntensity: 2.45,
        })),
        etherealDegreeVellum: track(new THREE.MeshPhysicalMaterial({
          color: 0xFDF9F1,
          metalness: 0.10,
          roughness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 1.0,
          iridescenceIOR: 1.48,
          iridescenceThicknessRange: [260, 780],
          sheen: 1.0,
          sheenRoughness: 0.14,
          sheenColor: new THREE.Color(0xC8DCFF),
          emissive: new THREE.Color(0xECE2FF),
          emissiveIntensity: 0.12,
          envMapIntensity: 2.45,
        })),
        summitCrestPlaque: track(new THREE.MeshPhysicalMaterial({
          map: summitCrestTex,
          color: 0xFFFFFF,
          metalness: 0.34,
          roughness: 0.24,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          iridescence: 0.42,
          iridescenceIOR: 1.38,
          iridescenceThicknessRange: [220, 520],
          emissive: new THREE.Color(0xD8B468),
          emissiveMap: summitCrestTex,
          emissiveIntensity: 0.16,
          envMapIntensity: 1.65,
        })),
        trophyShelfAlabaster: track(new THREE.MeshPhysicalMaterial({
          color: 0xF7F2E8,
          roughness: 0.30,
          metalness: 0.02,
          clearcoat: 0.56,
          clearcoatRoughness: 0.18,
          iridescence: 0.42,
          iridescenceIOR: 1.34,
          iridescenceThicknessRange: [220, 560],
          envMapIntensity: 1.32,
        })),
        trophyShelfGoldTrim: track(new THREE.MeshPhysicalMaterial({
          color: 0xDFBA68,
          metalness: 0.92,
          roughness: 0.22,
          roughnessMap: mats.brushedChampagneGold.roughnessMap || null,
          bumpMap: mats.brushedChampagneGold.bumpMap || null,
          bumpScale: 0.006,
          clearcoat: 0.35,
          clearcoatRoughness: 0.18,
          envMapIntensity: 2.15,
        })),
      };
    }

    function createCausticDiscMat(phaseOffset = 0, mode = 'iridescent') {
      const uniforms = {
        uTime: { value: 0 },
        uHover: { value: 0 },
        uPhase: { value: phaseOffset },
        uMode: { value: mode === 'gold' ? 1.0 : 0.0 },
        uFade: { value: 1.0 },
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
          uniform float uFade;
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

            vec3 pearlCol = vec3(0.99, 0.98, 0.95);
            vec3 goldCol = vec3(0.95, 0.78, 0.42);
            vec3 sapphireCol = vec3(0.38, 0.72, 1.0);
            vec3 violetCol = vec3(0.60, 0.50, 0.96);

            float iri = sin(a * 2.0 + r * 5.0 - uTime * 0.8 + uPhase) * 0.5 + 0.5;
            vec3 iridMix = mix(mix(sapphireCol, violetCol, iri), goldCol, clamp(ring1 * 0.56 + core * 0.46, 0.0, 1.0));
            iridMix = mix(iridMix, pearlCol, 0.34);

            vec3 goldOnly = mix(goldCol, pearlCol, core * 0.65);
            vec3 col = mix(iridMix, goldOnly, uMode);

            float baseOp = mix(0.46, 0.28, uMode);
            float intensity = (ring1 * 0.52 + ring2 * 0.40 + core * 0.34) * edgeFade * (baseOp + uHover * 0.40) * uFade;
            gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.86));
          }
        `,
      }));
    }

    /* ----------------------------------------------------------------------
       1. Photorealistic Sanctuary Backdrop + Live Water Ripples, Caustics & Dust Motes
       ---------------------------------------------------------------------- */
    function evalPiecewiseLinear(u, knots) {
      if (u <= knots[0][0]) return knots[0][1];
      const last = knots[knots.length - 1];
      if (u >= last[0]) return last[1];
      for (let i = 0; i < knots.length - 1; i += 1) {
        const a = knots[i];
        const b = knots[i + 1];
        if (u >= a[0] && u <= b[0]) {
          const t = (u - a[0]) / Math.max(b[0] - a[0], 1e-6);
          return a[1] + (b[1] - a[1]) * t;
        }
      }
      return last[1];
    }

    function createCleanedBackdropTexture(img, maxAniso) {
      const cap = isMobile() ? 2048 : 4096;
      const maxTexSize = renderer && renderer.capabilities ? Math.min(cap, renderer.capabilities.maxTextureSize || cap) : cap;
      const srcW = img.naturalWidth || img.width || 4096;
      const srcH = img.naturalHeight || img.height || 2286;
      const scale = srcW > maxTexSize ? maxTexSize / srcW : 1;
      const cw = Math.max(1, Math.round(srcW * scale));
      const ch = Math.max(1, Math.round(srcH * scale));

      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, cw, ch);

      // Cleanly inpaint the baked-in static left shelf (u in [0.095, 0.344], v in [0.588, 0.694])
      // preserving Tom Tower above and the diagonal window sill below, while restoring mist and vertical mullion.
      const x0 = Math.max(0, Math.floor(0.095 * cw));
      const x1 = Math.min(cw - 1, Math.ceil(0.344 * cw));
      const y0 = Math.max(0, Math.floor(0.588 * ch));
      const y1 = Math.min(ch - 1, Math.ceil(0.694 * ch));
      const rw = x1 - x0 + 1;
      const rh = y1 - y0 + 1;

      if (rw > 4 && rh > 8) {
        const imgData = ctx.getImageData(x0, y0, rw, rh);
        const data = imgData.data;

        const topKnots = [
          [0.098, 0.646],
          [0.160, 0.634],
          [0.240, 0.618],
          [0.305, 0.606],
          [0.340, 0.600],
        ];
        const botKnots = [
          [0.098, 0.672],
          [0.132, 0.682],
          [0.215, 0.680],
          [0.265, 0.665],
          [0.310, 0.648],
          [0.340, 0.638],
        ];

        const stripSamples = 6;
        const vFeather = 0.011;

        for (let lx = 0; lx < rw; lx += 1) {
          const u = (x0 + lx) / cw;
          if (u < 0.098 || u > 0.342) continue;

          const uFadeLeft = clamp01((u - 0.098) / 0.010);
          const uFadeRight = clamp01((0.342 - u) / 0.008);
          const hFade = Math.min(uFadeLeft, uFadeRight);
          if (hFade <= 0.001) continue;

          const vSill = 0.805 - (u - 0.02) * 0.472;
          const vTop = evalPiecewiseLinear(u, topKnots);
          const vBot = Math.min(evalPiecewiseLinear(u, botKnots), vSill - 0.008);
          if (vBot <= vTop + 0.004) continue;

          const yTopCenter = vTop * ch;
          const yBotCenter = vBot * ch;
          const lyStart = Math.max(0, Math.floor((vTop - vFeather) * ch) - y0);
          const lyEnd = Math.min(rh - 1, Math.ceil((vBot + vFeather) * ch) - y0);

          // Sample 6px vertical strip immediately above yTop and immediately below yBot
          let topR = 0; let topG = 0; let topB = 0; let topCnt = 0;
          const topBase = Math.max(0, Math.floor(yTopCenter) - y0 - stripSamples);
          for (let s = 0; s < stripSamples; s += 1) {
            const sy = clamp(topBase + s, 0, rh - 1);
            const idx = (sy * rw + lx) * 4;
            topR += data[idx];
            topG += data[idx + 1];
            topB += data[idx + 2];
            topCnt += 1;
          }
          topR /= Math.max(topCnt, 1);
          topG /= Math.max(topCnt, 1);
          topB /= Math.max(topCnt, 1);

          let botR = 0; let botG = 0; let botB = 0; let botCnt = 0;
          const botBase = Math.min(rh - stripSamples, Math.ceil(yBotCenter) - y0 + 1);
          for (let s = 0; s < stripSamples; s += 1) {
            const sy = clamp(botBase + s, 0, rh - 1);
            const idx = (sy * rw + lx) * 4;
            botR += data[idx];
            botG += data[idx + 1];
            botB += data[idx + 2];
            botCnt += 1;
          }
          botR /= Math.max(botCnt, 1);
          botG /= Math.max(botCnt, 1);
          botB /= Math.max(botCnt, 1);

          const spanY = Math.max(yBotCenter - yTopCenter, 1);
          for (let ly = lyStart; ly <= lyEnd; ly += 1) {
            const v = (y0 + ly) / ch;
            const vFadeTop = clamp01((v - (vTop - vFeather)) / vFeather);
            const vFadeBot = clamp01(((vBot + vFeather) - v) / vFeather);
            const weight = hFade * Math.min(vFadeTop, vFadeBot);
            if (weight <= 0.001) continue;

            const t = clamp01(((y0 + ly) - yTopCenter) / spanY);
            const smoothT = t * t * (3 - 2 * t);
            const blendT = 0.5 * t + 0.5 * smoothT;

            // Deterministic subtle mist micro-grain (±1.2/255) to eliminate gradient banding
            const hash = Math.sin((x0 + lx) * 12.9898 + (y0 + ly) * 78.233) * 43758.5453;
            const grain = ((hash - Math.floor(hash)) * 2 - 1) * 1.2;

            const fillR = topR + (botR - topR) * blendT + grain;
            const fillG = topG + (botG - topG) * blendT + grain;
            const fillB = topB + (botB - topB) * blendT + grain;

            const idx = (ly * rw + lx) * 4;
            data[idx] = clamp(Math.round(data[idx] * (1 - weight) + fillR * weight), 0, 255);
            data[idx + 1] = clamp(Math.round(data[idx + 1] * (1 - weight) + fillG * weight), 0, 255);
            data[idx + 2] = clamp(Math.round(data[idx + 2] * (1 - weight) + fillB * weight), 0, 255);
          }
        }
        ctx.putImageData(imgData, x0, y0);
        backdropShelfCleaned = true;
      }

      // Cleanly inpaint the baked-in static right shelf (u in [0.698, 0.956], v in [0.584, 0.658])
      // while preserving the diagonal architectural wall/ramp edge and Wembley/London skyline above.
      const rx0 = Math.max(0, Math.floor(0.698 * cw));
      const rx1 = Math.min(cw - 1, Math.ceil(0.956 * cw));
      const ry0 = Math.max(0, Math.floor(0.582 * ch));
      const ry1 = Math.min(ch - 1, Math.ceil(0.662 * ch));
      const rrw = rx1 - rx0 + 1;
      const rrh = ry1 - ry0 + 1;

      if (rrw > 4 && rrh > 8) {
        const rImgData = ctx.getImageData(rx0, ry0, rrw, rrh);
        const rData = rImgData.data;

        const rightTopKnots = [
          [0.700, 0.594],
          [0.730, 0.595],
          [0.770, 0.597],
          [0.815, 0.600],
          [0.860, 0.602],
          [0.905, 0.604],
          [0.945, 0.607],
          [0.956, 0.609],
        ];
        const rightBotKnots = [
          [0.700, 0.614],
          [0.730, 0.618],
          [0.770, 0.624],
          [0.815, 0.634],
          [0.860, 0.642],
          [0.905, 0.646],
          [0.942, 0.644],
          [0.956, 0.638],
        ];
        const rightRampKnots = [
          [0.700, 0.654],
          [0.715, 0.651],
          [0.755, 0.642],
          [0.785, 0.635],
          [0.805, 0.629],
          [0.845, 0.608],
          [0.875, 0.590],
          [0.905, 0.570],
          [0.930, 0.552],
        ];

        const stripSamples = 6;
        const vFeather = 0.012;

        const sampleStripAvg = (lx, yCenterPx, isAbove) => {
          let rSum = 0; let gSum = 0; let bSum = 0; let cnt = 0;
          const base = isAbove
            ? Math.max(0, Math.floor(yCenterPx) - ry0 - stripSamples)
            : Math.min(rrh - stripSamples, Math.ceil(yCenterPx) - ry0 + 1);
          for (let s = 0; s < stripSamples; s += 1) {
            const sy = clamp(base + s, 0, rrh - 1);
            const idx = (sy * rrw + lx) * 4;
            rSum += rData[idx];
            gSum += rData[idx + 1];
            bSum += rData[idx + 2];
            cnt += 1;
          }
          const inv = 1 / Math.max(cnt, 1);
          return [rSum * inv, gSum * inv, bSum * inv];
        };

        for (let lx = 0; lx < rrw; lx += 1) {
          const u = (rx0 + lx) / cw;
          if (u < 0.700 || u > 0.954) continue;

          const uFadeLeft = clamp01((u - 0.700) / 0.008);
          const uFadeRight = clamp01((0.954 - u) / 0.008);
          const hFade = Math.min(uFadeLeft, uFadeRight);
          if (hFade <= 0.001) continue;

          const vTop = evalPiecewiseLinear(u, rightTopKnots);
          const vBot = evalPiecewiseLinear(u, rightBotKnots);
          const vRamp = evalPiecewiseLinear(u, rightRampKnots);
          if (vBot <= vTop + 0.004) continue;

          const lyStart = Math.max(0, Math.floor((vTop - vFeather) * ch) - ry0);
          const lyEnd = Math.min(rrh - 1, Math.ceil((vBot + vFeather) * ch) - ry0);

          const yTopCenter = vTop * ch;
          const yBotCenter = vBot * ch;
          const spanY = Math.max(yBotCenter - yTopCenter, 1);

          // Sample both mist and wall bands continuously so Case A/B/C never shows a seam line
          const yBotMist = Math.min(yBotCenter, (vRamp - 0.004) * ch);
          const yTopWall = Math.max(yTopCenter, (vRamp + 0.006) * ch);
          const [mistTopR, mistTopG, mistTopB] = sampleStripAvg(lx, yTopCenter, true);
          const [mistBotR, mistBotG, mistBotB] = sampleStripAvg(lx, yBotMist, false);
          const [wallTopR, wallTopG, wallTopB] = sampleStripAvg(lx, yTopWall, true);
          const [wallBotR, wallBotG, wallBotB] = sampleStripAvg(lx, yBotCenter, false);

          const mistWeightX = clamp01((vRamp - (vTop - 0.008)) / 0.014);
          const wallWeightX = clamp01(((vBot + 0.008) - vRamp) / 0.014);

          for (let ly = lyStart; ly <= lyEnd; ly += 1) {
            const v = (ry0 + ly) / ch;
            const vFadeTop = clamp01((v - (vTop - vFeather)) / vFeather);
            const vFadeBot = clamp01(((vBot + vFeather) - v) / vFeather);
            const weight = hFade * Math.min(vFadeTop, vFadeBot);
            if (weight <= 0.001) continue;

            const t = clamp01(((ry0 + ly) - yTopCenter) / spanY);
            const smoothT = t * t * (3 - 2 * t);
            const blendT = 0.5 * t + 0.5 * smoothT;

            const mistR = mistTopR + (mistBotR - mistTopR) * blendT;
            const mistG = mistTopG + (mistBotG - mistTopG) * blendT;
            const mistB = mistTopB + (mistBotB - mistTopB) * blendT;

            const wallR = wallTopR + (wallBotR - wallTopR) * blendT;
            const wallG = wallTopG + (wallBotG - wallTopG) * blendT;
            const wallB = wallTopB + (wallBotB - wallTopB) * blendT;

            const localWallMask = clamp01((v - (vRamp - 0.004)) / 0.008);
            const wallFactor = clamp01(localWallMask * wallWeightX + (1 - mistWeightX) * (1 - localWallMask));

            const hash = Math.sin((rx0 + lx) * 12.9898 + (ry0 + ly) * 78.233) * 43758.5453;
            const grain = ((hash - Math.floor(hash)) * 2 - 1) * 1.0;

            const fillR = mistR + (wallR - mistR) * wallFactor + grain;
            const fillG = mistG + (wallG - mistG) * wallFactor + grain;
            const fillB = mistB + (wallB - mistB) * wallFactor + grain;

            const idx = (ly * rrw + lx) * 4;
            rData[idx] = clamp(Math.round(rData[idx] * (1 - weight) + fillR * weight), 0, 255);
            rData[idx + 1] = clamp(Math.round(rData[idx + 1] * (1 - weight) + fillG * weight), 0, 255);
            rData[idx + 2] = clamp(Math.round(rData[idx + 2] * (1 - weight) + fillB * weight), 0, 255);
          }
        }
        ctx.putImageData(rImgData, rx0, ry0);
        backdropRightShelfCleaned = true;
      }

      const cleanTex = track(new THREE.CanvasTexture(c));
      cleanTex.colorSpace = THREE.SRGBColorSpace;
      cleanTex.anisotropy = maxAniso;
      cleanTex.minFilter = THREE.LinearMipmapLinearFilter;
      cleanTex.magFilter = THREE.LinearFilter;
      cleanTex.wrapS = THREE.ClampToEdgeWrapping;
      cleanTex.wrapT = THREE.ClampToEdgeWrapping;
      cleanTex.needsUpdate = true;
      return cleanTex;
    }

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
          const cleanTex = createCleanedBackdropTexture(tex.image, maxAniso);
          tex.dispose();
          backdropUniforms.uMap.value = cleanTex;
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

      const bgGeo = track(new THREE.PlaneGeometry(BG_W, BG_H, 8, 6));
      const bgMat = track(new THREE.ShaderMaterial({
        uniforms: backdropUniforms,
        toneMapped: false,
        transparent: false,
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
            vec3 col = sampleSanctuaryBackdrop(vUv);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }
        `,
      }));
      const bgMesh = new THREE.Mesh(bgGeo, bgMat);
      bgMesh.position.set(0, 0, Z_BACK);
      bgMesh.renderOrder = -10;
      scene.add(bgMesh);
      bgMeshRef = bgMesh;

      // Seamless 70-degree folded Left Architectural Wing (Tom Tower panoramic window + shelf)
      const leftWingGeo = track(new THREE.PlaneGeometry(WING_W, WING_H, 8, 6));
      const leftWingUniforms = {
        uMap: backdropUniforms.uMap,
        uTime: backdropUniforms.uTime,
        uReduced: backdropUniforms.uReduced,
        uLoaded: backdropUniforms.uLoaded,
        uWingAlpha: { value: 0.0 },
        uRefCam: { value: new THREE.Vector3(REF_CAM_X, REF_CAM_Y, REF_CAM_Z) },
        uZBack: { value: Z_BACK },
        uBgSize: { value: new THREE.Vector2(BG_W, BG_H) },
      };
      const leftWingMat = track(new THREE.ShaderMaterial({
        uniforms: leftWingUniforms,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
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
          uniform float uWingAlpha;
          uniform vec3 uRefCam;
          uniform float uZBack;
          uniform vec2 uBgSize;
          varying vec3 vWorldPos;
          ${backdropSampleFn}
          void main() {
            if (uWingAlpha <= 0.002) discard;
            vec3 ray = vWorldPos - uRefCam;
            float tProj = (uZBack - uRefCam.z) / min(ray.z, -0.001);
            vec2 backXY = uRefCam.xy + ray.xy * tProj;
            vec2 projUv = clamp(backXY / uBgSize + 0.5, vec2(0.001), vec2(0.999));
            vec3 col = sampleSanctuaryBackdrop(projUv);
            gl_FragColor = vec4(col, clamp(uWingAlpha, 0.0, 1.0));
            #include <colorspace_fragment>
          }
        `,
      }));
      const leftWingMesh = new THREE.Mesh(leftWingGeo, leftWingMat);
      leftWingMesh.position.copy(wingPoint(WING_W * 0.5, 0));
      leftWingMesh.rotation.y = WORKS_WING_ANGLE_RAD;
      leftWingMesh.renderOrder = -9;
      leftWingMesh.visible = false;
      scene.add(leftWingMesh);
      leftWingMeshRef = leftWingMesh;
      leftWingUniformsRef = leftWingUniforms;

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
       3. Cyclical 3-Item Rising Alabaster Shelves & Optical Glass Sculptures
       ---------------------------------------------------------------------- */
    function createTwistedPrismGeo(radius, height, sides, twistRad, segs = 24) {
      const rings = segs + 1;
      const positions = [];
      const indices = [];

      const ringPts = [];
      for (let r = 0; r < rings; r += 1) {
        const u = r / segs;
        const y = (u - 0.5) * height;
        const profile = 0.90 + 0.14 * Math.sin(u * Math.PI);
        const rad = radius * profile;
        const rot = (u - 0.5) * twistRad;
        const pts = [];
        for (let s = 0; s < sides; s += 1) {
          const ang = (s / sides) * Math.PI * 2 + rot;
          pts.push([Math.cos(ang) * rad, y, Math.sin(ang) * rad]);
        }
        ringPts.push(pts);
      }

      // Share vertices vertically along each face for silky smooth twist reflections,
      // while keeping sharp crisp edges between adjacent hexagonal faces.
      for (let s = 0; s < sides; s += 1) {
        const sn = (s + 1) % sides;
        const base = positions.length / 3;
        for (let r = 0; r < rings; r += 1) {
          const pA = ringPts[r][s];
          const pB = ringPts[r][sn];
          positions.push(pA[0], pA[1], pA[2], pB[0], pB[1], pB[2]);
        }
        for (let r = 0; r < segs; r += 1) {
          const v0 = base + r * 2;
          const v1 = v0 + 1;
          const v2 = v0 + 2;
          const v3 = v0 + 3;
          indices.push(v0, v2, v3, v0, v3, v1);
        }
      }

      // Flat bottom & top hexagonal caps
      const botRing = ringPts[0];
      const topRing = ringPts[rings - 1];
      const botBase = positions.length / 3;
      positions.push(0, -height * 0.5, 0);
      for (let s = 0; s < sides; s += 1) {
        positions.push(botRing[s][0], botRing[s][1], botRing[s][2]);
      }
      for (let s = 0; s < sides; s += 1) {
        const sn = (s + 1) % sides;
        indices.push(botBase, botBase + 1 + s, botBase + 1 + sn);
      }

      const topBase = positions.length / 3;
      positions.push(0, height * 0.5, 0);
      for (let s = 0; s < sides; s += 1) {
        positions.push(topRing[s][0], topRing[s][1], topRing[s][2]);
      }
      for (let s = 0; s < sides; s += 1) {
        const sn = (s + 1) % sides;
        indices.push(topBase, topBase + 1 + sn, topBase + 1 + s);
      }

      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function createRibbonSweepGeo(curve, pathSegs, halfW, halfThick, radialSegs = 14) {
      const frames = curve.computeFrenetFrames(pathSegs, false);
      const pts = curve.getSpacedPoints(pathSegs);
      const positions = [];
      const normals = [];
      const indices = [];
      const p = new THREE.Vector3();
      const n = new THREE.Vector3();

      for (let i = 0; i <= pathSegs; i += 1) {
        const center = pts[i];
        const normal = frames.normals[i];
        const binormal = frames.binormals[i];
        const taper = Math.sin((i / pathSegs) * Math.PI);
        const wScale = 0.42 + 0.58 * Math.pow(taper, 0.45);
        const tScale = 0.52 + 0.48 * Math.pow(taper, 0.45);

        for (let j = 0; j <= radialSegs; j += 1) {
          const theta = (j / radialSegs) * Math.PI * 2;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);

          p.copy(center)
            .addScaledVector(normal, cosT * halfW * wScale)
            .addScaledVector(binormal, sinT * halfThick * tScale);
          positions.push(p.x, p.y, p.z);

          n.set(0, 0, 0)
            .addScaledVector(normal, cosT / Math.max(halfW * wScale, 0.01))
            .addScaledVector(binormal, sinT / Math.max(halfThick * tScale, 0.01))
            .normalize();
          normals.push(n.x, n.y, n.z);
        }
      }

      const stride = radialSegs + 1;
      for (let i = 0; i < pathSegs; i += 1) {
        for (let j = 0; j < radialSegs; j += 1) {
          const a = i * stride + j;
          const b = (i + 1) * stride + j;
          const c = (i + 1) * stride + (j + 1);
          const d = i * stride + (j + 1);
          indices.push(a, b, d, b, c, d);
        }
      }

      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setIndex(indices);
      return geo;
    }

    function getMotifGeoCache() {
      if (motifGeoCache) return motifGeoCache;

      // Motif A: Twisted Optical Prism & Gold Collar
      const prismOuter = createTwistedPrismGeo(0.24, 0.70, 6, 0.92, 16);
      const prismInner = createTwistedPrismGeo(0.135, 0.60, 6, 0.92, 16);
      const prismCollar = track(new THREE.TorusGeometry(0.245, 0.036, 18, 48));
      prismCollar.scale(1.06, 0.96, 1.06);
      const prismBaseFoot = track(new THREE.CylinderGeometry(0.145, 0.195, 0.056, 28));
      const prismTopCap = track(new THREE.CylinderGeometry(0.08, 0.13, 0.044, 24));

      // Motif B: Flowing Frosted Ribbon & Iridescent Pearl Core
      const pearlCore = track(new THREE.SphereGeometry(0.185, 32, 24));
      const pearlGem = track(new THREE.OctahedronGeometry(0.068, 0)).toNonIndexed();
      pearlGem.computeVertexNormals();
      track(pearlGem);

      const ribbonPtsA = [];
      const ribbonPtsB = [];
      const goldSpinePts = [];
      for (let i = 0; i <= 32; i += 1) {
        const u = i / 32;
        const a = (u - 0.5) * Math.PI * 1.85;
        const env = Math.sin(u * Math.PI);
        ribbonPtsA.push(new THREE.Vector3(
          Math.sin(a) * 0.34,
          (u - 0.5) * 0.58 + Math.cos(a * 1.5) * 0.06,
          Math.cos(a) * 0.28 * env
        ));
        ribbonPtsB.push(new THREE.Vector3(
          -Math.sin(a + 0.55) * 0.31,
          (0.5 - u) * 0.54 + Math.sin(a * 1.4) * 0.07,
          Math.cos(a + 0.6) * 0.26 * env
        ));
        goldSpinePts.push(new THREE.Vector3(
          Math.sin(a * 0.95) * 0.36,
          (u - 0.5) * 0.62,
          -Math.cos(a * 0.95) * 0.24 * env
        ));
      }
      const ribbonGeoA = createRibbonSweepGeo(new THREE.CatmullRomCurve3(ribbonPtsA), 48, 0.082, 0.028, 14);
      const ribbonGeoB = createRibbonSweepGeo(new THREE.CatmullRomCurve3(ribbonPtsB), 48, 0.072, 0.025, 14);
      const ribbonGoldSpine = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(goldSpinePts), 44, 0.028, 12, false));
      const ribbonFerrule = track(new THREE.SphereGeometry(0.048, 18, 14));
      const ribbonBase = track(new THREE.CylinderGeometry(0.13, 0.18, 0.052, 24));

      // Motif C: Faceted Sapphire Octahedron & Precision Gold Gimbal
      const qecOuter = track(new THREE.OctahedronGeometry(0.32, 0)).toNonIndexed();
      qecOuter.computeVertexNormals();
      track(qecOuter);
      const qecInner = track(new THREE.OctahedronGeometry(0.185, 0)).toNonIndexed();
      qecInner.computeVertexNormals();
      track(qecInner);
      const qecHeart = track(new THREE.SphereGeometry(0.095, 24, 18));
      const qecGimbalOuter = track(new THREE.TorusGeometry(0.38, 0.034, 18, 56));
      const qecGimbalArch = track(new THREE.TorusGeometry(0.35, 0.026, 16, 48));
      const qecApexSphere = track(new THREE.SphereGeometry(0.050, 20, 16));
      const qecBase = track(new THREE.CylinderGeometry(0.12, 0.17, 0.050, 24));

      // Motif D: Optical Crystal Torus / Lens Assembly & Brushed-Gold Ribs
      const lensOuterTorus = track(new THREE.TorusGeometry(0.25, 0.102, 28, 56));
      lensOuterTorus.scale(1.0, 1.0, 0.86);
      const lensInnerSapphire = track(new THREE.TorusGeometry(0.15, 0.044, 20, 44));
      const lensFocalBead = track(new THREE.SphereGeometry(0.050, 20, 16));
      const lensRibs = [];
      for (let r = 0; r < 4; r += 1) {
        const phi = (r / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ribPts = [];
        for (let k = 0; k <= 16; k += 1) {
          const theta = (k / 16) * Math.PI * 2;
          const R = 0.25;
          const tubeR = 0.126;
          const radial = R + Math.cos(theta) * tubeR;
          ribPts.push(new THREE.Vector3(
            Math.cos(phi) * radial,
            Math.sin(phi) * radial,
            Math.sin(theta) * tubeR * 0.92
          ));
        }
        lensRibs.push(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ribPts, true), 28, 0.028, 12, true)));
      }
      const lensCollar = track(new THREE.CylinderGeometry(0.14, 0.18, 0.052, 24));

      // Motif E: Entangled Photon Pair — Twin Faceted Crystal Bipyramids, Pearl Interference Node & Swept Gold Phase Arcs
      const entPhotonCrystal = track(new THREE.OctahedronGeometry(0.145, 0)).toNonIndexed();
      entPhotonCrystal.scale(0.95, 1.38, 0.95);
      entPhotonCrystal.computeVertexNormals();
      track(entPhotonCrystal);
      const entPearlNode = track(new THREE.SphereGeometry(0.105, 28, 22));
      const entFerrule = track(new THREE.SphereGeometry(0.036, 16, 12));
      const entCollar = track(new THREE.CylinderGeometry(0.135, 0.18, 0.052, 24));

      const entArcPtsA = [];
      const entArcPtsB = [];
      for (let i = 0; i < 40; i += 1) {
        const theta = (i / 40) * Math.PI * 2;
        entArcPtsA.push(new THREE.Vector3(
          Math.cos(theta) * 0.34,
          Math.sin(theta) * 0.24 + Math.sin(theta * 2.0) * 0.04,
          Math.sin(theta) * 0.16
        ));
        entArcPtsB.push(new THREE.Vector3(
          Math.cos(theta + 0.55) * 0.32,
          -Math.sin(theta + 0.55) * 0.23,
          Math.cos(theta + 0.55) * 0.18
        ));
      }
      const entPhaseArcA = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(entArcPtsA, true), 52, 0.026, 12, true));
      const entPhaseArcB = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(entArcPtsB, true), 52, 0.024, 12, true));

      // Motif F: DBR Microcavity & Quantum Dot Resonator — Alternating Optical Bragg Plates, Pearl QD Core & Gold Brackets
      const dbrMirrorHex = track(new THREE.CylinderGeometry(0.24, 0.24, 0.030, 6)).toNonIndexed();
      dbrMirrorHex.computeVertexNormals();
      track(dbrMirrorHex);
      const dbrSpacerBead = track(new THREE.SphereGeometry(0.036, 16, 12));
      const dbrQuantumDot = track(new THREE.SphereGeometry(0.088, 28, 22));
      const dbrCavityShell = track(new THREE.SphereGeometry(0.132, 28, 22));
      const dbrBracketArc = track(new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.255, -0.275, 0),
          new THREE.Vector3(0.305, 0.0, 0),
          new THREE.Vector3(0.255, 0.275, 0),
        ]),
        28,
        0.025,
        12,
        false
      ));
      const dbrCrownCollar = track(new THREE.TorusGeometry(0.18, 0.022, 16, 42));
      dbrCrownCollar.rotateX(Math.PI * 0.5);
      const dbrBase = track(new THREE.CylinderGeometry(0.14, 0.185, 0.052, 24));

      // Motif G: Spacetime Funnel & Quantum Core — Hyperbolic Optical Crystal Funnel, Pearl Saddle Core & Gold Geodesic Ring
      const stOuterPts = [];
      const stInnerPts = [];
      for (let i = 0; i <= 24; i += 1) {
        const u = i / 24;
        const t = 2 * u - 1;
        stOuterPts.push(new THREE.Vector2(0.095 + 0.165 * t * t, (u - 0.5) * 0.62));
      }
      for (let i = 0; i <= 20; i += 1) {
        const u = i / 20;
        const t = 2 * u - 1;
        stInnerPts.push(new THREE.Vector2(0.068 + 0.125 * t * t, (u - 0.5) * 0.54));
      }
      const stFunnelOuter = track(new THREE.LatheGeometry(stOuterPts, 40));
      const stFunnelInner = track(new THREE.LatheGeometry(stInnerPts, 36));
      const stPearlCore = track(new THREE.SphereGeometry(0.082, 28, 22));
      const stQuantumNode = track(new THREE.OctahedronGeometry(0.044, 0)).toNonIndexed();
      stQuantumNode.computeVertexNormals();
      track(stQuantumNode);
      const stRimCollar = track(new THREE.TorusGeometry(0.255, 0.022, 16, 48));
      stRimCollar.rotateX(Math.PI * 0.5);
      const stGeodesicBand = track(new THREE.TorusGeometry(0.285, 0.024, 16, 56));
      const stBase = track(new THREE.CylinderGeometry(0.14, 0.185, 0.052, 24));

      const makeTrackedNonIndexedOcta = (radius, sx = 1, sy = 1, sz = 1) => {
        const tmp = new THREE.OctahedronGeometry(radius, 0);
        const geo = tmp.toNonIndexed();
        tmp.dispose();
        geo.scale(sx, sy, sz);
        geo.computeVertexNormals();
        return track(geo);
      };

      const makeCenteredExtrude = (shape, opts) => {
        const geo = new THREE.ExtrudeGeometry(shape, opts);
        geo.translate(0, 0, -opts.depth * 0.5);
        geo.computeVertexNormals();
        return track(geo);
      };

      // Fun Motif H: Command Directive Prism (My Command Centre) — Executive Planner / Agenda Folio
      const cdpCoverBoard = makeCenteredExtrude(createRoundedRectShape(0.36, 0.50, 0.028), {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 2,
        curveSegments: 12,
      });
      const cdpPageBlock = makeCenteredExtrude(createRoundedRectShape(0.336, 0.468, 0.018), {
        depth: 0.068,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
        curveSegments: 10,
      });
      const cdpInnerCore = track(new THREE.BoxGeometry(0.285, 0.41, 0.012));
      const cdpPageEdgeGroove = track(new THREE.BoxGeometry(0.008, 0.435, 0.006));
      const cdpSpineCylinder = track(new THREE.CylinderGeometry(0.056, 0.056, 0.506, 20));
      const cdpSpineChannel = track(new THREE.CylinderGeometry(0.016, 0.016, 0.476, 14));
      const cdpBindingRing = track(new THREE.TorusGeometry(0.064, 0.0085, 10, 28));
      cdpBindingRing.rotateX(Math.PI * 0.5);
      const cdpHeaderBar = track(new THREE.BoxGeometry(0.22, 0.022, 0.010));
      const cdpHeaderDot = track(new THREE.SphereGeometry(0.015, 14, 12));
      const cdpScheduleLine = track(new THREE.BoxGeometry(0.185, 0.009, 0.008));
      const cdpCheckPill = track(new THREE.BoxGeometry(0.032, 0.018, 0.011));
      const cdpBackFrameBarV = track(new THREE.BoxGeometry(0.010, 0.39, 0.008));
      const cdpBackFrameBarH = track(new THREE.BoxGeometry(0.25, 0.010, 0.008));
      const cdpClaspStrap = makeCenteredExtrude(createRoundedRectShape(0.11, 0.062, 0.016), {
        depth: 0.118,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
        curveSegments: 8,
      });
      const cdpClaspJewel = makeTrackedNonIndexedOcta(0.024, 1.15, 0.72, 0.45);
      const cdpIndexTab = track(new THREE.BoxGeometry(0.036, 0.056, 0.016));
      const cdpBookmarkRibbon = track(new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.035, -0.225, 0.010),
          new THREE.Vector3(0.055, -0.268, 0.032),
          new THREE.Vector3(0.032, -0.304, 0.022),
        ]),
        20,
        0.010,
        10,
        false
      ));
      const cdpRibbonTip = makeTrackedNonIndexedOcta(0.018, 0.9, 1.3, 0.35);
      const cdpCradleStem = track(new THREE.CylinderGeometry(0.052, 0.088, 0.130, 16));
      const cdpBaseRing = track(new THREE.TorusGeometry(0.152, 0.013, 12, 36));
      cdpBaseRing.rotateX(Math.PI * 0.5);
      const cdpBase = track(new THREE.CylinderGeometry(0.162, 0.202, 0.052, 24));

      // Fun Motif I: Wardrobe Lens Lattice (Wardrobe Scout) — Sculptural Couturier Hanger & Tailored Lapel Silhouette
      const wllHangerHook = track(new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.185, 0),
          new THREE.Vector3(0, 0.238, 0),
          new THREE.Vector3(-0.044, 0.285, 0),
          new THREE.Vector3(-0.028, 0.342, 0),
          new THREE.Vector3(0.032, 0.352, 0),
          new THREE.Vector3(0.066, 0.312, 0),
          new THREE.Vector3(0.052, 0.272, 0),
        ]),
        36,
        0.0135,
        12,
        false
      ));
      const wllHookFinial = track(new THREE.SphereGeometry(0.017, 16, 12));
      const wllCollarRing = track(new THREE.TorusGeometry(0.046, 0.012, 12, 28));
      wllCollarRing.rotateX(Math.PI * 0.5);
      const wllShoulderYokeGlass = track(new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.275, 0.088, 0.018),
          new THREE.Vector3(-0.175, 0.148, 0.008),
          new THREE.Vector3(-0.068, 0.176, 0),
          new THREE.Vector3(0, 0.184, 0),
          new THREE.Vector3(0.068, 0.176, 0),
          new THREE.Vector3(0.175, 0.148, 0.008),
          new THREE.Vector3(0.275, 0.088, 0.018),
        ]),
        44,
        0.031,
        14,
        false
      ));
      wllShoulderYokeGlass.scale(1.0, 0.88, 1.18);
      const wllShoulderRidgeGold = track(new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.268, 0.114, 0.018),
          new THREE.Vector3(-0.172, 0.174, 0.008),
          new THREE.Vector3(-0.066, 0.202, 0),
          new THREE.Vector3(0, 0.209, 0),
          new THREE.Vector3(0.066, 0.202, 0),
          new THREE.Vector3(0.172, 0.174, 0.008),
          new THREE.Vector3(0.268, 0.114, 0.018),
        ]),
        40,
        0.0085,
        10,
        false
      ));
      const wllShoulderEndCap = makeTrackedNonIndexedOcta(0.028, 0.85, 0.95, 0.95);

      const coatShapeR = new THREE.Shape();
      coatShapeR.moveTo(0.018, -0.205);
      coatShapeR.lineTo(0.195, -0.205);
      coatShapeR.lineTo(0.165, -0.065);
      coatShapeR.lineTo(0.245, 0.095);
      coatShapeR.lineTo(0.082, 0.155);
      coatShapeR.lineTo(0.014, -0.045);
      coatShapeR.closePath();
      const wllCoatPanelR = makeCenteredExtrude(coatShapeR, {
        depth: 0.038,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.005,
        bevelSegments: 2,
      });

      const coatShapeL = new THREE.Shape();
      coatShapeL.moveTo(-0.195, -0.205);
      coatShapeL.lineTo(-0.018, -0.205);
      coatShapeL.lineTo(-0.014, -0.045);
      coatShapeL.lineTo(-0.082, 0.155);
      coatShapeL.lineTo(-0.245, 0.095);
      coatShapeL.lineTo(-0.165, -0.065);
      coatShapeL.closePath();
      const wllCoatPanelL = makeCenteredExtrude(coatShapeL, {
        depth: 0.038,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.005,
        bevelSegments: 2,
      });

      const lapelShapeR = new THREE.Shape();
      lapelShapeR.moveTo(0.010, -0.048);
      lapelShapeR.lineTo(0.088, 0.040);
      lapelShapeR.lineTo(0.132, 0.072);
      lapelShapeR.lineTo(0.072, 0.160);
      lapelShapeR.lineTo(0.056, 0.148);
      lapelShapeR.closePath();
      const wllLapelBladeR = makeCenteredExtrude(lapelShapeR, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
      });

      const lapelShapeL = new THREE.Shape();
      lapelShapeL.moveTo(-0.088, 0.040);
      lapelShapeL.lineTo(-0.010, -0.048);
      lapelShapeL.lineTo(-0.056, 0.148);
      lapelShapeL.lineTo(-0.072, 0.160);
      lapelShapeL.lineTo(-0.132, 0.072);
      lapelShapeL.closePath();
      const wllLapelBladeL = makeCenteredExtrude(lapelShapeL, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
      });

      const wllLapelPipeR = track(new THREE.TubeGeometry(
        new THREE.LineCurve3(
          new THREE.Vector3(0.066, 0.156, 0.044),
          new THREE.Vector3(0.006, -0.048, 0.044)
        ),
        8,
        0.0055,
        8,
        false
      ));
      const wllLapelPipeL = track(new THREE.TubeGeometry(
        new THREE.LineCurve3(
          new THREE.Vector3(-0.066, 0.156, 0.044),
          new THREE.Vector3(-0.006, -0.048, 0.044)
        ),
        8,
        0.0055,
        8,
        false
      ));
      const wllLapelPipeBackR = track(new THREE.TubeGeometry(
        new THREE.LineCurve3(
          new THREE.Vector3(0.072, 0.154, -0.028),
          new THREE.Vector3(0.012, -0.038, -0.028)
        ),
        8,
        0.005,
        8,
        false
      ));
      const wllLapelPipeBackL = track(new THREE.TubeGeometry(
        new THREE.LineCurve3(
          new THREE.Vector3(-0.072, 0.154, -0.028),
          new THREE.Vector3(-0.012, -0.038, -0.028)
        ),
        8,
        0.005,
        8,
        false
      ));

      const plastronShape = new THREE.Shape();
      plastronShape.moveTo(-0.064, 0.155);
      plastronShape.lineTo(0, -0.035);
      plastronShape.lineTo(0.064, 0.155);
      plastronShape.closePath();
      const wllShirtPlastron = makeCenteredExtrude(plastronShape, {
        depth: 0.026,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
      });

      const wllBackCollar = makeCenteredExtrude(createRoundedRectShape(0.155, 0.030, 0.008), {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
      });
      const wllPocketWelt = track(new THREE.BoxGeometry(0.060, 0.010, 0.010));
      const pocketSqShape = new THREE.Shape();
      pocketSqShape.moveTo(0, 0);
      pocketSqShape.lineTo(0.048, 0);
      pocketSqShape.lineTo(0.024, 0.038);
      pocketSqShape.closePath();
      const wllPocketSquare = makeCenteredExtrude(pocketSqShape, {
        depth: 0.010,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
      });
      const wllButtonPearl = track(new THREE.SphereGeometry(0.017, 14, 12));
      const wllButtonBezel = track(new THREE.TorusGeometry(0.019, 0.0045, 10, 20));
      const wllBackVentSeam = track(new THREE.BoxGeometry(0.009, 0.28, 0.008));
      const wllCrossbarGold = track(new THREE.CylinderGeometry(0.011, 0.011, 0.41, 14));
      wllCrossbarGold.rotateZ(Math.PI * 0.5);
      const wllCrossbarSapphire = track(new THREE.CylinderGeometry(0.007, 0.007, 0.34, 12));
      wllCrossbarSapphire.rotateZ(Math.PI * 0.5);
      const wllFitHalo = track(new THREE.TorusGeometry(0.228, 0.0068, 12, 48));
      const wllValetStem = track(new THREE.CylinderGeometry(0.016, 0.028, 0.125, 14));
      const wllBaseRing = track(new THREE.TorusGeometry(0.148, 0.012, 12, 36));
      wllBaseRing.rotateX(Math.PI * 0.5);
      const wllBase = track(new THREE.CylinderGeometry(0.155, 0.195, 0.052, 24));

      // Fun Motif J: Finance Ledger Vault (Finance Hub) — Circular Reserve Ring, Capital Bars & Double-Entry Ledger Beam
      const flvReserveOuterRing = track(new THREE.TorusGeometry(0.268, 0.022, 16, 56));
      const flvReserveGlassRing = track(new THREE.TorusGeometry(0.232, 0.017, 16, 52));
      const flvMintTick = track(new THREE.BoxGeometry(0.010, 0.026, 0.028));
      const flvBarHeights = [0.125, 0.195, 0.268, 0.340];
      const flvBarGeos = flvBarHeights.map((h) => {
        const g = makeCenteredExtrude(createRoundedRectShape(0.056, h, 0.008), {
          depth: 0.056,
          bevelEnabled: true,
          bevelThickness: 0.004,
          bevelSize: 0.004,
          bevelSegments: 2,
          curveSegments: 6,
        });
        g.translate(0, h * 0.5, 0);
        return g;
      });
      const flvBarCoreGeos = flvBarHeights.map((h) => {
        const ch = Math.max(0.06, h - 0.026);
        const g = track(new THREE.BoxGeometry(0.028, ch, 0.028));
        g.translate(0, ch * 0.5 + 0.010, 0);
        return g;
      });
      const flvBarCap = track(new THREE.BoxGeometry(0.064, 0.014, 0.064));
      const flvBarCrownBead = track(new THREE.SphereGeometry(0.016, 14, 12));
      const flvTrendCurveFront = track(new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.145, -0.015, 0.044),
          new THREE.Vector3(-0.050, 0.055, 0.050),
          new THREE.Vector3(0.045, 0.132, 0.048),
          new THREE.Vector3(0.142, 0.215, 0.040),
        ]),
        32,
        0.0085,
        10,
        false
      ));
      const flvBackVaultRing = track(new THREE.TorusGeometry(0.115, 0.007, 10, 32));
      const flvTrendNode = makeTrackedNonIndexedOcta(0.024, 1, 1, 1);
      const flvLedgerBeam = makeCenteredExtrude(createRoundedRectShape(0.385, 0.026, 0.006), {
        depth: 0.088,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
      });
      const flvLedgerInlay = track(new THREE.BoxGeometry(0.32, 0.010, 0.098));
      const flvEquilibNode = makeTrackedNonIndexedOcta(0.034, 0.88, 1.25, 0.88);
      const flvCrownClasp = track(new THREE.CylinderGeometry(0.028, 0.040, 0.026, 12));
      const flvCrownPearl = track(new THREE.SphereGeometry(0.020, 16, 14));
      const flvFulcrumStem = track(new THREE.CylinderGeometry(0.036, 0.062, 0.115, 16));
      const flvBaseReserveDisc = track(new THREE.CylinderGeometry(0.148, 0.162, 0.026, 28));
      const flvBaseRing = track(new THREE.TorusGeometry(0.158, 0.013, 12, 36));
      flvBaseRing.rotateX(Math.PI * 0.5);
      const flvBase = track(new THREE.CylinderGeometry(0.165, 0.205, 0.052, 24));

      // Fun Motif K: Interactive Mechanism Rig (Interactive Mechanisms) — Articulated Gear Train & Grashof Four-Bar Linkage
      const createSpurGearShape = (teeth, outerR, rootR, holeR) => {
        const s = new THREE.Shape();
        const step = (Math.PI * 2) / teeth;
        for (let i = 0; i < teeth; i += 1) {
          const baseA = i * step;
          const a0 = baseA - step * 0.28;
          const a1 = baseA - step * 0.15;
          const a2 = baseA + step * 0.15;
          const a3 = baseA + step * 0.28;
          const x0 = Math.cos(a0) * rootR;
          const y0 = Math.sin(a0) * rootR;
          if (i === 0) s.moveTo(x0, y0);
          else s.lineTo(x0, y0);
          s.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
          s.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
          s.lineTo(Math.cos(a3) * rootR, Math.sin(a3) * rootR);
        }
        s.closePath();
        if (holeR > 0.002) {
          const bore = new THREE.Path();
          bore.absarc(0, 0, holeR, 0, Math.PI * 2, true);
          s.holes.push(bore);
        }
        return s;
      };

      const createLinkageBarShape = (length, halfW, holeR) => {
        const s = new THREE.Shape();
        s.absarc(0, 0, halfW, Math.PI * 0.5, Math.PI * 1.5, false);
        s.lineTo(length, -halfW);
        s.absarc(length, 0, halfW, -Math.PI * 0.5, Math.PI * 0.5, false);
        s.closePath();
        if (holeR > 0.001 && holeR < halfW * 0.72) {
          [0, length].forEach((hx) => {
            const hole = new THREE.Path();
            hole.absarc(hx, 0, holeR, 0, Math.PI * 2, true);
            s.holes.push(hole);
          });
        }
        return s;
      };

      const imrOuterFrameRing = track(new THREE.TorusGeometry(0.256, 0.017, 16, 56));
      const imrFrameRimGold = track(new THREE.TorusGeometry(0.274, 0.0082, 12, 56));
      const imrStanchion = track(new THREE.CylinderGeometry(0.011, 0.011, 0.044, 12));
      imrStanchion.rotateX(Math.PI * 0.5);
      const imrHarmonicRing = track(new THREE.TorusGeometry(0.214, 0.0095, 12, 48));
      const imrBalanceGem = makeTrackedNonIndexedOcta(0.023, 0.9, 1.32, 0.9);
      const imrDriveGear = makeCenteredExtrude(createSpurGearShape(12, 0.125, 0.101, 0.038), {
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
        curveSegments: 8,
      });
      const imrDriveGearRing = track(new THREE.TorusGeometry(0.068, 0.010, 12, 28));
      const imrDriveBearing = track(new THREE.TorusGeometry(0.038, 0.009, 12, 24));
      const imrPinionGear = makeCenteredExtrude(createSpurGearShape(10, 0.104, 0.080, 0.030), {
        depth: 0.020,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
        curveSegments: 8,
      });
      const imrPinionHub = track(new THREE.TorusGeometry(0.033, 0.009, 12, 24));
      const imrPinionBearing = track(new THREE.TorusGeometry(0.021, 0.007, 10, 20));
      const imrCrankBar = makeCenteredExtrude(createLinkageBarShape(0.068, 0.016, 0.007), {
        depth: 0.010,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
        curveSegments: 8,
      });
      const imrCouplerBar = makeCenteredExtrude(createLinkageBarShape(0.215, 0.018, 0.008), {
        depth: 0.011,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
        curveSegments: 8,
      });
      const imrCouplerSpine = track(new THREE.BoxGeometry(0.155, 0.007, 0.015));
      imrCouplerSpine.translate(0.1075, 0, 0);
      const imrRockerBar = makeCenteredExtrude(createLinkageBarShape(0.195, 0.017, 0.008), {
        depth: 0.010,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
        curveSegments: 8,
      });
      const imrRockerSpine = track(new THREE.BoxGeometry(0.135, 0.007, 0.014));
      imrRockerSpine.translate(0.0975, 0, 0);
      const imrPivotAxle = track(new THREE.CylinderGeometry(0.0135, 0.0135, 0.092, 14));
      imrPivotAxle.rotateX(Math.PI * 0.5);
      const imrPivotCollar = track(new THREE.TorusGeometry(0.022, 0.006, 10, 24));
      const imrPivotPearl = track(new THREE.SphereGeometry(0.017, 14, 12));
      const imrPivotJewel = makeTrackedNonIndexedOcta(0.018, 1.0, 1.0, 0.55);
      const imrLevRing = track(new THREE.TorusGeometry(0.118, 0.009, 12, 36));
      imrLevRing.rotateX(Math.PI * 0.5);
      const imrBaseRing = track(new THREE.TorusGeometry(0.154, 0.013, 12, 36));
      imrBaseRing.rotateX(Math.PI * 0.5);
      const imrBase = track(new THREE.CylinderGeometry(0.160, 0.200, 0.052, 24));

      motifGeoCache = {
        prismOuter,
        prismInner,
        prismCollar,
        prismBaseFoot,
        prismTopCap,
        pearlCore,
        pearlGem,
        ribbonGeoA,
        ribbonGeoB,
        ribbonGoldSpine,
        ribbonFerrule,
        ribbonBase,
        qecOuter,
        qecInner,
        qecHeart,
        qecGimbalOuter,
        qecGimbalArch,
        qecApexSphere,
        qecBase,
        lensOuterTorus,
        lensInnerSapphire,
        lensFocalBead,
        lensRibs,
        lensCollar,
        entPhotonCrystal,
        entPearlNode,
        entFerrule,
        entCollar,
        entPhaseArcA,
        entPhaseArcB,
        dbrMirrorHex,
        dbrSpacerBead,
        dbrQuantumDot,
        dbrCavityShell,
        dbrBracketArc,
        dbrCrownCollar,
        dbrBase,
        stFunnelOuter,
        stFunnelInner,
        stPearlCore,
        stQuantumNode,
        stRimCollar,
        stGeodesicBand,
        stBase,
        cdpCoverBoard,
        cdpPageBlock,
        cdpInnerCore,
        cdpPageEdgeGroove,
        cdpSpineCylinder,
        cdpSpineChannel,
        cdpBindingRing,
        cdpHeaderBar,
        cdpHeaderDot,
        cdpScheduleLine,
        cdpCheckPill,
        cdpBackFrameBarV,
        cdpBackFrameBarH,
        cdpClaspStrap,
        cdpClaspJewel,
        cdpIndexTab,
        cdpBookmarkRibbon,
        cdpRibbonTip,
        cdpCradleStem,
        cdpBaseRing,
        cdpBase,
        wllHangerHook,
        wllHookFinial,
        wllCollarRing,
        wllShoulderYokeGlass,
        wllShoulderRidgeGold,
        wllShoulderEndCap,
        wllCoatPanelR,
        wllCoatPanelL,
        wllLapelBladeR,
        wllLapelBladeL,
        wllLapelPipeR,
        wllLapelPipeL,
        wllLapelPipeBackR,
        wllLapelPipeBackL,
        wllShirtPlastron,
        wllBackCollar,
        wllPocketWelt,
        wllPocketSquare,
        wllButtonPearl,
        wllButtonBezel,
        wllBackVentSeam,
        wllCrossbarGold,
        wllCrossbarSapphire,
        wllFitHalo,
        wllValetStem,
        wllBaseRing,
        wllBase,
        flvReserveOuterRing,
        flvReserveGlassRing,
        flvMintTick,
        flvBarHeights,
        flvBarGeos,
        flvBarCoreGeos,
        flvBarCap,
        flvBarCrownBead,
        flvTrendCurveFront,
        flvBackVaultRing,
        flvTrendNode,
        flvLedgerBeam,
        flvLedgerInlay,
        flvEquilibNode,
        flvCrownClasp,
        flvCrownPearl,
        flvFulcrumStem,
        flvBaseReserveDisc,
        flvBaseRing,
        flvBase,
        imrOuterFrameRing,
        imrFrameRimGold,
        imrStanchion,
        imrHarmonicRing,
        imrBalanceGem,
        imrDriveGear,
        imrDriveGearRing,
        imrDriveBearing,
        imrPinionGear,
        imrPinionHub,
        imrPinionBearing,
        imrCrankBar,
        imrCouplerBar,
        imrCouplerSpine,
        imrRockerBar,
        imrRockerSpine,
        imrPivotAxle,
        imrPivotCollar,
        imrPivotPearl,
        imrPivotJewel,
        imrLevRing,
        imrBaseRing,
        imrBase,
      };
      return motifGeoCache;
    }

    function updateInteractiveMechanismRig(rig, theta) {
      if (!rig) return;
      const ax = -0.075;
      const ay = -0.025;
      const dx = 0.115;
      const dy = -0.105;
      const l1 = 0.068;
      const l2 = 0.215;
      const l3 = 0.195;

      const bx = ax + l1 * Math.cos(theta);
      const by = ay + l1 * Math.sin(theta);
      const vx = dx - bx;
      const vy = dy - by;
      const dist = Math.hypot(vx, vy) || 1e-4;
      const a = (l2 * l2 - l3 * l3 + dist * dist) / (2 * dist);
      const h = Math.sqrt(Math.max(0, l2 * l2 - a * a));
      const cx = bx + (a / dist) * vx - (h / dist) * vy;
      const cy = by + (a / dist) * vy + (h / dist) * vx;

      const couplerAngle = Math.atan2(cy - by, cx - bx);
      const rockerAngle = Math.atan2(cy - dy, cx - dx);
      const meshPhi = -0.3986; // atan2(dy - ay, dx - ax)
      const stepPinion = (Math.PI * 2) / 10;

      if (rig.driveGearGroup) {
        rig.driveGearGroup.rotation.z = theta;
      }
      if (rig.pinionGearGroup) {
        rig.pinionGearGroup.rotation.z = meshPhi + Math.PI + stepPinion * 0.5 - (theta - meshPhi) * 1.2;
      }
      rig.crankLinks.forEach((link) => {
        link.position.x = ax;
        link.position.y = ay;
        link.rotation.z = theta;
      });
      rig.couplerLinks.forEach((link) => {
        link.position.x = bx;
        link.position.y = by;
        link.rotation.z = couplerAngle;
      });
      rig.rockerLinks.forEach((link) => {
        link.position.x = dx;
        link.position.y = dy;
        link.rotation.z = rockerAngle;
      });
      if (rig.pinB) {
        rig.pinB.position.set(bx, by, 0);
      }
      if (rig.pinC) {
        rig.pinC.position.set(cx, cy, 0);
      }
      if (rig.harmonicRingGroup) {
        rig.harmonicRingGroup.rotation.y = Math.sin(theta) * 0.22;
        rig.harmonicRingGroup.rotation.z = 0.28 + Math.cos(theta) * 0.08;
      }
    }

    function buildWorkSculpture(motif, mats) {
      const cache = getMotifGeoCache();
      const root = new THREE.Group();
      root.scale.setScalar(0.92);

      if (motif === 'aero-pde') {
        // Motif A: Twisted Optical Prism & Gold Collar
        root.add(new THREE.Mesh(cache.prismOuter, mats.opticalClearCrystal));
        root.add(new THREE.Mesh(cache.prismInner, mats.opticalSapphireCore));

        const collarA = new THREE.Mesh(cache.prismCollar, mats.brushedChampagneGold);
        collarA.rotation.set(Math.PI * 0.5 + 0.44, 0.15, 0.22);
        collarA.position.y = 0.06;
        root.add(collarA);

        const collarB = new THREE.Mesh(cache.prismCollar, mats.brushedChampagneGold);
        collarB.rotation.set(Math.PI * 0.5 - 0.42, -0.18, -0.20);
        collarB.position.y = -0.07;
        collarB.scale.setScalar(0.95);
        root.add(collarB);

        const foot = new THREE.Mesh(cache.prismBaseFoot, mats.brushedChampagneGold);
        foot.position.y = -0.365;
        root.add(foot);

        const cap = new THREE.Mesh(cache.prismTopCap, mats.brushedChampagneGold);
        cap.position.y = 0.365;
        root.add(cap);
      } else if (motif === 'quantum-bifurcation') {
        // Motif B: Flowing Frosted Ribbon & Iridescent Pearl Core
        root.add(new THREE.Mesh(cache.pearlCore, mats.iridescentPearlCore));

        const gemA = new THREE.Mesh(cache.pearlGem, mats.opticalSapphireCrystal);
        gemA.position.set(-0.22, 0.14, 0.10);
        root.add(gemA);

        const gemB = new THREE.Mesh(cache.pearlGem, mats.opticalSapphireCrystal);
        gemB.position.set(0.22, -0.12, -0.10);
        root.add(gemB);

        root.add(new THREE.Mesh(cache.ribbonGeoA, mats.opticalFrostedSatin));
        root.add(new THREE.Mesh(cache.ribbonGeoB, mats.opticalSapphireCrystal));
        root.add(new THREE.Mesh(cache.ribbonGoldSpine, mats.brushedChampagneGold));

        const topFerrule = new THREE.Mesh(cache.ribbonFerrule, mats.brushedChampagneGold);
        topFerrule.position.set(0.06, 0.31, 0);
        root.add(topFerrule);

        const base = new THREE.Mesh(cache.ribbonBase, mats.brushedChampagneGold);
        base.position.y = -0.35;
        root.add(base);
      } else if (motif === 'qec-lattice') {
        // Motif C: Faceted Sapphire Octahedron & Precision Gold Gimbal
        root.add(new THREE.Mesh(cache.qecOuter, mats.opticalSapphireCrystal));
        root.add(new THREE.Mesh(cache.qecInner, mats.opticalClearCrystal));
        root.add(new THREE.Mesh(cache.qecHeart, mats.iridescentPearlCore));

        const gimbalOuter = new THREE.Mesh(cache.qecGimbalOuter, mats.brushedChampagneGold);
        gimbalOuter.rotation.set(Math.PI * 0.5 - 0.28, 0.18, 0.08);
        root.add(gimbalOuter);

        const gimbalArch = new THREE.Mesh(cache.qecGimbalArch, mats.brushedChampagneGold);
        gimbalArch.rotation.set(0.22, 0.85, 0.12);
        root.add(gimbalArch);

        [[0, 0.32, 0], [0, -0.32, 0], [0.32, 0, 0], [-0.32, 0, 0], [0, 0, 0.32], [0, 0, -0.32]].forEach((p) => {
          const s = new THREE.Mesh(cache.qecApexSphere, mats.brushedChampagneGold);
          s.position.set(p[0], p[1], p[2]);
          root.add(s);
        });

        const base = new THREE.Mesh(cache.qecBase, mats.brushedChampagneGold);
        base.position.y = -0.37;
        root.add(base);
      } else if (motif === 'entangled-photons') {
        // Motif E: Entangled Photon Pair — Paired Sapphire & Clear Crystal Bipyramids with Swept Gold Phase Arcs
        const node = new THREE.Mesh(cache.entPearlNode, mats.iridescentPearlCore);
        node.position.set(0, 0.02, 0);
        root.add(node);

        const photonA = new THREE.Mesh(cache.entPhotonCrystal, mats.opticalSapphireCrystal);
        photonA.position.set(-0.175, 0.06, 0.04);
        photonA.rotation.set(0.18, 0.25, 0.28);
        root.add(photonA);

        const photonB = new THREE.Mesh(cache.entPhotonCrystal, mats.opticalClearCrystal);
        photonB.position.set(0.175, -0.02, -0.04);
        photonB.rotation.set(-0.18, -0.25, -0.24);
        root.add(photonB);

        const arcA = new THREE.Mesh(cache.entPhaseArcA, mats.brushedChampagneGold);
        arcA.rotation.set(0.22, 0.16, 0.12);
        root.add(arcA);

        const arcB = new THREE.Mesh(cache.entPhaseArcB, mats.brushedChampagneGold);
        arcB.rotation.set(-0.26, -0.18, -0.14);
        root.add(arcB);

        [[-0.24, 0.22, 0.08], [0.24, -0.16, -0.08]].forEach((p) => {
          const f = new THREE.Mesh(cache.entFerrule, mats.brushedChampagneGold);
          f.position.set(p[0], p[1], p[2]);
          root.add(f);
        });

        const base = new THREE.Mesh(cache.entCollar, mats.brushedChampagneGold);
        base.position.y = -0.36;
        root.add(base);
      } else if (motif === 'dbr-cavity') {
        // Motif F: DBR Microcavity & Quantum Dot Resonator — Alternating Optical Bragg Stacks, Pearl QD Core & Gold Brackets
        [
          { y: -0.25, mat: mats.opticalSapphireCrystal, rotY: 0.0 },
          { y: -0.20, mat: mats.opticalClearCrystal, rotY: 0.22 },
          { y: -0.15, mat: mats.opticalSapphireCrystal, rotY: 0.0 },
          { y: 0.15, mat: mats.opticalSapphireCrystal, rotY: 0.0 },
          { y: 0.20, mat: mats.opticalClearCrystal, rotY: 0.22 },
          { y: 0.25, mat: mats.opticalSapphireCrystal, rotY: 0.0 },
        ].forEach((layer) => {
          const plate = new THREE.Mesh(cache.dbrMirrorHex, layer.mat);
          plate.position.y = layer.y;
          plate.rotation.y = layer.rotY;
          root.add(plate);
        });

        root.add(new THREE.Mesh(cache.dbrQuantumDot, mats.iridescentPearlCore));
        root.add(new THREE.Mesh(cache.dbrCavityShell, mats.opticalClearCrystal));

        for (let i = 0; i < 3; i += 1) {
          const theta = (i / 3) * Math.PI * 2 + Math.PI / 6;
          const spacer = new THREE.Mesh(
            cache.dbrSpacerBead,
            i % 2 === 0 ? mats.opticalFrostedSatin : mats.brushedChampagneGold
          );
          spacer.position.set(Math.cos(theta) * 0.185, 0.0, Math.sin(theta) * 0.185);
          root.add(spacer);
        }

        const bracketR = new THREE.Mesh(cache.dbrBracketArc, mats.brushedChampagneGold);
        root.add(bracketR);

        const bracketL = new THREE.Mesh(cache.dbrBracketArc, mats.brushedChampagneGold);
        bracketL.rotation.y = Math.PI;
        root.add(bracketL);

        const crown = new THREE.Mesh(cache.dbrCrownCollar, mats.brushedChampagneGold);
        crown.position.y = 0.315;
        root.add(crown);

        const base = new THREE.Mesh(cache.dbrBase, mats.brushedChampagneGold);
        base.position.y = -0.355;
        root.add(base);
      } else if (motif === 'spacetime-quanta') {
        // Motif G: Hyperbolic Spacetime Funnel & Quantum Core
        root.add(new THREE.Mesh(cache.stFunnelOuter, mats.opticalClearCrystal));
        root.add(new THREE.Mesh(cache.stFunnelInner, mats.opticalSapphireCrystal));
        root.add(new THREE.Mesh(cache.stPearlCore, mats.iridescentPearlCore));

        [[-0.14, 0.17, 0.07], [0.14, -0.17, -0.07]].forEach((p) => {
          const node = new THREE.Mesh(cache.stQuantumNode, mats.opticalSapphireCrystal);
          node.position.set(p[0], p[1], p[2]);
          root.add(node);
        });

        const topRim = new THREE.Mesh(cache.stRimCollar, mats.brushedChampagneGold);
        topRim.position.y = 0.305;
        root.add(topRim);

        const botRim = new THREE.Mesh(cache.stRimCollar, mats.brushedChampagneGold);
        botRim.position.y = -0.305;
        root.add(botRim);

        const geodesic = new THREE.Mesh(cache.stGeodesicBand, mats.brushedChampagneGold);
        geodesic.rotation.set(0.58, 0.25, 0.32);
        root.add(geodesic);

        const base = new THREE.Mesh(cache.stBase, mats.brushedChampagneGold);
        base.position.y = -0.355;
        root.add(base);
      } else if (motif === 'command-directive-prism') {
        // Fun Motif H: Command Directive Prism (My Command Centre) — Executive Planner / Agenda Folio
        const folio = new THREE.Group();
        folio.position.y = 0.045;
        folio.rotation.set(-0.045, 0.26, 0);

        // Bound frosted page stack + crystal front/back covers + recessed pearl inner plate
        folio.add(new THREE.Mesh(cache.cdpPageBlock, mats.opticalFrostedSatin));

        [-0.044, 0.044].forEach((zCov) => {
          const cover = new THREE.Mesh(cache.cdpCoverBoard, mats.opticalClearCrystal);
          cover.position.z = zCov;
          folio.add(cover);
        });

        const innerPlate = new THREE.Mesh(cache.cdpInnerCore, mats.iridescentPearlCore);
        innerPlate.position.z = 0.036;
        folio.add(innerPlate);

        // Sculpted champagne-gold spine, cyan inlay channel & 5 binding rings
        const spine = new THREE.Mesh(cache.cdpSpineCylinder, mats.brushedChampagneGold);
        spine.position.x = -0.182;
        folio.add(spine);

        const spineChannel = new THREE.Mesh(cache.cdpSpineChannel, mats.jewelCyanGlass);
        spineChannel.position.x = -0.228;
        folio.add(spineChannel);

        [-0.17, -0.085, 0, 0.085, 0.17].forEach((ry) => {
          const ring = new THREE.Mesh(cache.cdpBindingRing, mats.brushedChampagneGold);
          ring.position.set(-0.182, ry, 0);
          folio.add(ring);
        });

        // 3 gilt champagne-gold page-edge leaf dividers along the right fore-edge (+X)
        [-0.020, 0, 0.020].forEach((gz) => {
          const groove = new THREE.Mesh(cache.cdpPageEdgeGroove, mats.brushedChampagneGold);
          groove.position.set(0.171, 0, gz);
          folio.add(groove);
        });

        // Front agenda header bar, pearl focus dot & 4 structured schedule rows
        const headerBar = new THREE.Mesh(cache.cdpHeaderBar, mats.jewelCyanGlass);
        headerBar.position.set(0.020, 0.155, 0.056);
        folio.add(headerBar);

        const headerDot = new THREE.Mesh(cache.cdpHeaderDot, mats.iridescentPearlCore);
        headerDot.position.set(-0.115, 0.155, 0.057);
        folio.add(headerDot);

        [
          { y: 0.075, lineScale: 1.00, checkMat: mats.jewelCyanGlass },
          { y: 0.005, lineScale: 0.86, checkMat: mats.jewelCobaltGlass },
          { y: -0.065, lineScale: 0.94, checkMat: mats.jewelCyanGlass },
          { y: -0.135, lineScale: 0.72, checkMat: mats.jewelCobaltGlass },
        ].forEach((row) => {
          const check = new THREE.Mesh(cache.cdpCheckPill, row.checkMat);
          check.position.set(-0.105, row.y, 0.056);
          folio.add(check);

          const line = new THREE.Mesh(cache.cdpScheduleLine, mats.brushedChampagneGold);
          line.scale.x = row.lineScale;
          line.position.set(0.028 - (1 - row.lineScale) * 0.092, row.y, 0.056);
          folio.add(line);
        });

        // Clean minimalist rear-cover framing & vertical cyan accent rule (-Z)
        [-0.125, 0.125].forEach((bx) => {
          const barV = new THREE.Mesh(cache.cdpBackFrameBarV, mats.brushedChampagneGold);
          barV.position.set(bx, 0, -0.056);
          folio.add(barV);
        });
        [-0.195, 0.195].forEach((by) => {
          const barH = new THREE.Mesh(cache.cdpBackFrameBarH, mats.brushedChampagneGold);
          barH.position.set(0, by, -0.056);
          folio.add(barH);
        });
        const backSpineRule = new THREE.Mesh(cache.cdpBackFrameBarV, mats.jewelCyanGlass);
        backSpineRule.scale.set(1.25, 0.82, 1.15);
        backSpineRule.position.set(-0.088, 0, -0.056);
        folio.add(backSpineRule);

        // Fore-edge magnetic clasp strap & dual-sided cyan clasp jewels
        const clasp = new THREE.Mesh(cache.cdpClaspStrap, mats.brushedChampagneGold);
        clasp.position.set(0.155, 0, 0);
        folio.add(clasp);

        [-0.063, 0.063].forEach((jz) => {
          const jewel = new THREE.Mesh(cache.cdpClaspJewel, mats.jewelCyanGlass);
          jewel.position.set(0.165, 0, jz);
          folio.add(jewel);
        });

        // 3 stepped section divider tabs along the fore-edge
        [
          { y: 0.155, mat: mats.jewelCyanGlass },
          { y: 0.088, mat: mats.jewelCobaltGlass },
          { y: -0.118, mat: mats.brushedChampagneGold },
        ].forEach((tab) => {
          const t = new THREE.Mesh(cache.cdpIndexTab, tab.mat);
          t.position.set(0.182, tab.y, 0);
          folio.add(t);
        });

        // Flowing bookmark ribbon & brushed-gold swallowtail ferrule
        folio.add(new THREE.Mesh(cache.cdpBookmarkRibbon, mats.jewelCyanGlass));
        const ribbonTip = new THREE.Mesh(cache.cdpRibbonTip, mats.brushedChampagneGold);
        ribbonTip.position.set(0.032, -0.308, 0.022);
        ribbonTip.rotation.z = 0.18;
        folio.add(ribbonTip);

        root.add(folio);

        const cradleStem = new THREE.Mesh(cache.cdpCradleStem, mats.brushedChampagneGold);
        cradleStem.position.y = -0.270;
        root.add(cradleStem);

        const baseRing = new THREE.Mesh(cache.cdpBaseRing, mats.jewelCyanGlass);
        baseRing.position.y = -0.328;
        root.add(baseRing);

        const base = new THREE.Mesh(cache.cdpBase, mats.brushedChampagneGold);
        base.position.y = -0.36;
        root.add(base);
      } else if (motif === 'wardrobe-lens-lattice') {
        // Fun Motif I: Wardrobe Lens Lattice (Wardrobe Scout) — Sculptural Couturier Hanger & Tailored Lapel Silhouette
        const tailorGroup = new THREE.Group();
        tailorGroup.position.y = 0.0;
        tailorGroup.rotation.y = 0.18;

        // Designer hanger C-hook, pearl finial & emerald neck collar
        tailorGroup.add(new THREE.Mesh(cache.wllHangerHook, mats.brushedChampagneGold));

        const hookFinial = new THREE.Mesh(cache.wllHookFinial, mats.iridescentPearlCore);
        hookFinial.position.set(0.052, 0.272, 0);
        tailorGroup.add(hookFinial);

        const collarRing = new THREE.Mesh(cache.wllCollarRing, mats.jewelEmeraldGlass);
        collarRing.position.y = 0.192;
        tailorGroup.add(collarRing);

        // Contoured crystal shoulder yoke, gold tailoring ridge & emerald shoulder studs
        tailorGroup.add(new THREE.Mesh(cache.wllShoulderYokeGlass, mats.opticalClearCrystal));
        tailorGroup.add(new THREE.Mesh(cache.wllShoulderRidgeGold, mats.brushedChampagneGold));

        [-0.282, 0.282].forEach((sx) => {
          const cap = new THREE.Mesh(cache.wllShoulderEndCap, mats.jewelEmeraldGlass);
          cap.position.set(sx, 0.084, 0.018);
          tailorGroup.add(cap);
        });

        // Contoured tailored jacket panels (explicit positive-winding left/right crystal panels) & luminous pearl plastron
        tailorGroup.add(new THREE.Mesh(cache.wllCoatPanelR, mats.opticalClearCrystal));
        tailorGroup.add(new THREE.Mesh(cache.wllCoatPanelL, mats.opticalClearCrystal));
        tailorGroup.add(new THREE.Mesh(cache.wllShirtPlastron, mats.iridescentPearlCore));

        // Crisp emerald peak lapels clear in front of crystal (+Z), emerald rear collar stand (-Z) & brushed-gold piping
        const lapelR = new THREE.Mesh(cache.wllLapelBladeR, mats.jewelEmeraldGlass);
        lapelR.position.z = 0.036;
        tailorGroup.add(lapelR);

        const lapelL = new THREE.Mesh(cache.wllLapelBladeL, mats.jewelEmeraldGlass);
        lapelL.position.z = 0.036;
        tailorGroup.add(lapelL);

        const backCollar = new THREE.Mesh(cache.wllBackCollar, mats.jewelEmeraldGlass);
        backCollar.position.set(0, 0.156, -0.028);
        tailorGroup.add(backCollar);

        tailorGroup.add(new THREE.Mesh(cache.wllLapelPipeR, mats.brushedChampagneGold));
        tailorGroup.add(new THREE.Mesh(cache.wllLapelPipeL, mats.brushedChampagneGold));
        tailorGroup.add(new THREE.Mesh(cache.wllLapelPipeBackR, mats.brushedChampagneGold));
        tailorGroup.add(new THREE.Mesh(cache.wllLapelPipeBackL, mats.brushedChampagneGold));

        // Tailored chest pocket welt + emerald pocket square, twin pearl buttons & rear vent seam
        const pocketWelt = new THREE.Mesh(cache.wllPocketWelt, mats.brushedChampagneGold);
        pocketWelt.position.set(0.105, 0.016, 0.033);
        pocketWelt.rotation.z = -0.10;
        tailorGroup.add(pocketWelt);

        const pocketSquare = new THREE.Mesh(cache.wllPocketSquare, mats.jewelEmeraldGlass);
        pocketSquare.position.set(0.084, 0.020, 0.034);
        pocketSquare.rotation.z = -0.10;
        tailorGroup.add(pocketSquare);

        [-0.062, -0.128].forEach((by) => {
          const pearl = new THREE.Mesh(cache.wllButtonPearl, mats.iridescentPearlCore);
          pearl.position.set(0, by, 0.032);
          tailorGroup.add(pearl);

          const bezel = new THREE.Mesh(cache.wllButtonBezel, mats.brushedChampagneGold);
          bezel.position.set(0, by, 0.032);
          tailorGroup.add(bezel);
        });

        const backVent = new THREE.Mesh(cache.wllBackVentSeam, mats.brushedChampagneGold);
        backVent.position.set(0, -0.04, -0.026);
        tailorGroup.add(backVent);

        // Valet trouser crossbar, sapphire inset & refined cobalt fit-measurement orbit
        const crossbarGold = new THREE.Mesh(cache.wllCrossbarGold, mats.brushedChampagneGold);
        crossbarGold.position.y = -0.212;
        tailorGroup.add(crossbarGold);

        const crossbarSapphire = new THREE.Mesh(cache.wllCrossbarSapphire, mats.jewelCobaltGlass);
        crossbarSapphire.position.y = -0.228;
        tailorGroup.add(crossbarSapphire);

        const fitHalo = new THREE.Mesh(cache.wllFitHalo, mats.jewelCobaltGlass);
        fitHalo.position.y = -0.12;
        fitHalo.rotation.set(Math.PI * 0.5 - 0.22, 0.14, -0.10);
        tailorGroup.add(fitHalo);

        root.add(tailorGroup);

        const stem = new THREE.Mesh(cache.wllValetStem, mats.brushedChampagneGold);
        stem.position.y = -0.280;
        root.add(stem);

        const baseRing = new THREE.Mesh(cache.wllBaseRing, mats.jewelEmeraldGlass);
        baseRing.position.y = -0.328;
        root.add(baseRing);

        const base = new THREE.Mesh(cache.wllBase, mats.brushedChampagneGold);
        base.position.y = -0.36;
        root.add(base);
      } else if (motif === 'finance-ledger-vault') {
        // Fun Motif J: Finance Ledger Vault (Finance Hub) — Circular Reserve Ring, Capital Bars & Double-Entry Ledger Beam
        const ledgerGroup = new THREE.Group();
        ledgerGroup.position.y = 0.0;
        ledgerGroup.rotation.y = 0.20;

        // Concentric gold & optical-crystal circular reserve ring with radial mint ticks
        const reserveRingCenterY = 0.035;
        const outerReserve = new THREE.Mesh(cache.flvReserveOuterRing, mats.brushedChampagneGold);
        outerReserve.position.y = reserveRingCenterY;
        ledgerGroup.add(outerReserve);

        const innerReserve = new THREE.Mesh(cache.flvReserveGlassRing, mats.opticalClearCrystal);
        innerReserve.position.y = reserveRingCenterY;
        ledgerGroup.add(innerReserve);

        for (let k = 0; k < 12; k += 1) {
          if (k % 3 === 0) continue; // Keep cardinal joints clean for clasps, crown & fulcrum stem
          const angle = (k * Math.PI) / 6;
          const tick = new THREE.Mesh(cache.flvMintTick, mats.brushedChampagneGold);
          tick.position.set(
            Math.cos(angle) * 0.284,
            reserveRingCenterY + Math.sin(angle) * 0.284,
            0
          );
          tick.rotation.z = angle - Math.PI * 0.5;
          ledgerGroup.add(tick);
        }

        // Left cobalt & right magenta equilibrium clasps + top crown clasp & pearl
        const eqLeft = new THREE.Mesh(cache.flvEquilibNode, mats.jewelCobaltGlass);
        eqLeft.position.set(-0.268, reserveRingCenterY, 0);
        ledgerGroup.add(eqLeft);

        const eqRight = new THREE.Mesh(cache.flvEquilibNode, mats.jewelMagentaGlass);
        eqRight.position.set(0.268, reserveRingCenterY, 0);
        ledgerGroup.add(eqRight);

        const crownClasp = new THREE.Mesh(cache.flvCrownClasp, mats.brushedChampagneGold);
        crownClasp.position.set(0, 0.305, 0);
        ledgerGroup.add(crownClasp);

        const crownPearl = new THREE.Mesh(cache.flvCrownPearl, mats.iridescentPearlCore);
        crownPearl.position.set(0, 0.328, 0);
        ledgerGroup.add(crownPearl);

        // Precision double-entry ledger baseline
        const ledgerBeam = new THREE.Mesh(cache.flvLedgerBeam, mats.brushedChampagneGold);
        ledgerBeam.position.y = -0.148;
        ledgerGroup.add(ledgerBeam);

        const ledgerInlay = new THREE.Mesh(cache.flvLedgerInlay, mats.opticalClearCrystal);
        ledgerInlay.position.y = -0.148;
        ledgerGroup.add(ledgerInlay);

        // 4 rising stepped jewel-glass & crystal/pearl capital bars seated flush on the ledger beam
        const barXs = [-0.114, -0.038, 0.038, 0.114];
        const barSpecs = [
          { shellMat: mats.jewelCobaltGlass, coreMat: mats.iridescentPearlCore },
          { shellMat: mats.opticalClearCrystal, coreMat: mats.iridescentPearlCore },
          { shellMat: mats.jewelMagentaGlass, coreMat: mats.iridescentPearlCore },
          { shellMat: mats.jewelCobaltGlass, coreMat: mats.iridescentPearlCore },
        ];
        barSpecs.forEach((spec, idx) => {
          const bx = barXs[idx];
          const h = cache.flvBarHeights[idx];
          const sleeve = new THREE.Mesh(cache.flvBarGeos[idx], spec.shellMat);
          sleeve.position.set(bx, -0.135, 0);
          ledgerGroup.add(sleeve);

          const core = new THREE.Mesh(cache.flvBarCoreGeos[idx], spec.coreMat);
          core.position.set(bx, -0.135, 0);
          ledgerGroup.add(core);

          const cap = new THREE.Mesh(cache.flvBarCap, mats.brushedChampagneGold);
          cap.position.set(bx, -0.135 + h + 0.007, 0);
          ledgerGroup.add(cap);

          if (idx === barSpecs.length - 1) {
            const crownBead = new THREE.Mesh(cache.flvBarCrownBead, mats.iridescentPearlCore);
            crownBead.scale.setScalar(0.65);
            crownBead.position.set(bx, -0.135 + h + 0.022, 0);
            ledgerGroup.add(crownBead);
          }
        });

        // Sweeping front (+Z) growth trendline tipped with magenta diamond + clean rear (-Z) reserve seal ring
        ledgerGroup.add(new THREE.Mesh(cache.flvTrendCurveFront, mats.brushedChampagneGold));

        const tipNode = new THREE.Mesh(cache.flvTrendNode, mats.jewelMagentaGlass);
        tipNode.position.set(0.142, 0.215, 0.040);
        ledgerGroup.add(tipNode);

        const backVaultRing = new THREE.Mesh(cache.flvBackVaultRing, mats.brushedChampagneGold);
        backVaultRing.position.set(0, 0.035, -0.042);
        ledgerGroup.add(backVaultRing);

        root.add(ledgerGroup);

        const fulcrumStem = new THREE.Mesh(cache.flvFulcrumStem, mats.brushedChampagneGold);
        fulcrumStem.position.y = -0.278;
        root.add(fulcrumStem);

        const baseReserveDisc = new THREE.Mesh(cache.flvBaseReserveDisc, mats.opticalClearCrystal);
        baseReserveDisc.position.y = -0.320;
        root.add(baseReserveDisc);

        const baseRing = new THREE.Mesh(cache.flvBaseRing, mats.jewelMagentaGlass);
        baseRing.position.y = -0.332;
        root.add(baseRing);

        const base = new THREE.Mesh(cache.flvBase, mats.brushedChampagneGold);
        base.position.y = -0.36;
        root.add(base);
      } else if (motif === 'interactive-mechanism-rig') {
        // Fun Motif K: Interactive Mechanism Rig (Interactive Mechanisms) — Articulated Gear Train & Grashof Four-Bar Linkage
        const mechChassis = new THREE.Group();
        mechChassis.position.y = 0.048;
        mechChassis.rotation.y = 0.16;

        // Outer optical-crystal frame ring & twin brushed champagne-gold bevel rims + 4 bridge stanchions
        mechChassis.add(new THREE.Mesh(cache.imrOuterFrameRing, mats.opticalClearCrystal));
        [-0.017, 0.017].forEach((rz) => {
          const rim = new THREE.Mesh(cache.imrFrameRimGold, mats.brushedChampagneGold);
          rim.position.z = rz;
          mechChassis.add(rim);
        });
        [0.72, 2.42, 3.86, 5.56].forEach((ang) => {
          const stanchion = new THREE.Mesh(cache.imrStanchion, mats.brushedChampagneGold);
          stanchion.position.set(Math.cos(ang) * 0.258, Math.sin(ang) * 0.258, 0);
          mechChassis.add(stanchion);
        });

        // Tilted oscillating magenta-glass harmonic gimbal ring with opposing emerald jewel nodes
        const harmonicRingGroup = new THREE.Group();
        harmonicRingGroup.rotation.set(0.24, 0.0, 0.28);
        harmonicRingGroup.add(new THREE.Mesh(cache.imrHarmonicRing, mats.jewelMagentaGlass));
        [-0.214, 0.214].forEach((gx) => {
          const gem = new THREE.Mesh(cache.imrBalanceGem, mats.jewelEmeraldGlass);
          gem.position.x = gx;
          harmonicRingGroup.add(gem);
        });
        mechChassis.add(harmonicRingGroup);

        // Ground Pivot A: 12-tooth brushed-gold drive gear + crystal web + cobalt bearing
        const driveGearGroup = new THREE.Group();
        driveGearGroup.position.set(-0.075, -0.025, 0);
        driveGearGroup.add(new THREE.Mesh(cache.imrDriveGear, mats.brushedChampagneGold));
        driveGearGroup.add(new THREE.Mesh(cache.imrDriveGearRing, mats.opticalClearCrystal));
        driveGearGroup.add(new THREE.Mesh(cache.imrDriveBearing, mats.jewelCobaltGlass));
        mechChassis.add(driveGearGroup);

        const axleA = new THREE.Mesh(cache.imrPivotAxle, mats.brushedChampagneGold);
        axleA.position.set(-0.075, -0.025, 0);
        mechChassis.add(axleA);
        [-0.044, 0.044].forEach((az) => {
          const cap = new THREE.Mesh(cache.imrPivotPearl, mats.iridescentPearlCore);
          cap.position.set(-0.075, -0.025, az);
          mechChassis.add(cap);
        });

        // Ground Pivot D: 10-tooth cyan-glass pinion gear + gold hub + emerald bearing
        const pinionGearGroup = new THREE.Group();
        pinionGearGroup.position.set(0.115, -0.105, 0);
        pinionGearGroup.add(new THREE.Mesh(cache.imrPinionGear, mats.jewelCyanGlass));
        pinionGearGroup.add(new THREE.Mesh(cache.imrPinionHub, mats.brushedChampagneGold));
        pinionGearGroup.add(new THREE.Mesh(cache.imrPinionBearing, mats.jewelEmeraldGlass));
        mechChassis.add(pinionGearGroup);

        const axleD = new THREE.Mesh(cache.imrPivotAxle, mats.brushedChampagneGold);
        axleD.position.set(0.115, -0.105, 0);
        mechChassis.add(axleD);
        [-0.044, 0.044].forEach((az) => {
          const cap = new THREE.Mesh(cache.imrPivotJewel, mats.jewelCobaltGlass);
          cap.position.set(0.115, -0.105, az);
          mechChassis.add(cap);
        });

        // Dual-plane Grashof four-bar linkage (front +Z & rear -Z straddling the central gear plane)
        const crankLinks = [];
        const couplerLinks = [];
        const rockerLinks = [];
        [-0.024, 0.024].forEach((lz) => {
          const crank = new THREE.Mesh(cache.imrCrankBar, mats.brushedChampagneGold);
          crank.position.z = lz;
          mechChassis.add(crank);
          crankLinks.push(crank);

          const coupler = new THREE.Group();
          coupler.position.z = lz + (lz > 0 ? 0.011 : -0.011);
          coupler.add(new THREE.Mesh(cache.imrCouplerBar, mats.opticalClearCrystal));
          coupler.add(new THREE.Mesh(cache.imrCouplerSpine, mats.jewelEmeraldGlass));
          mechChassis.add(coupler);
          couplerLinks.push(coupler);

          const rocker = new THREE.Group();
          rocker.position.z = lz;
          rocker.add(new THREE.Mesh(cache.imrRockerBar, mats.opticalClearCrystal));
          rocker.add(new THREE.Mesh(cache.imrRockerSpine, mats.jewelMagentaGlass));
          mechChassis.add(rocker);
          rockerLinks.push(rocker);
        });

        const buildPivotPin = (jewelMat) => {
          const pin = new THREE.Group();
          pin.add(new THREE.Mesh(cache.imrPivotAxle, mats.brushedChampagneGold));
          [-0.036, 0.036].forEach((pz) => {
            const collar = new THREE.Mesh(cache.imrPivotCollar, mats.brushedChampagneGold);
            collar.position.z = pz;
            pin.add(collar);
          });
          [-0.045, 0.045].forEach((pz) => {
            const gem = new THREE.Mesh(cache.imrPivotJewel, jewelMat);
            gem.position.z = pz;
            pin.add(gem);
          });
          return pin;
        };

        const pinB = buildPivotPin(mats.jewelCyanGlass);
        mechChassis.add(pinB);
        const pinC = buildPivotPin(mats.jewelMagentaGlass);
        mechChassis.add(pinC);

        const rigParts = {
          driveGearGroup,
          pinionGearGroup,
          crankLinks,
          couplerLinks,
          rockerLinks,
          pinB,
          pinC,
          harmonicRingGroup,
        };
        updateInteractiveMechanismRig(rigParts, 0.65);
        root.userData.mechanismRig = rigParts;
        root.add(mechChassis);

        // Levitating magnetic collar + base ring seated flush with sibling sculptures (bottom -0.386)
        const levRing = new THREE.Mesh(cache.imrLevRing, mats.opticalClearCrystal);
        levRing.position.y = -0.296;
        root.add(levRing);

        const baseRing = new THREE.Mesh(cache.imrBaseRing, mats.jewelCyanGlass);
        baseRing.position.y = -0.332;
        root.add(baseRing);

        const base = new THREE.Mesh(cache.imrBase, mats.brushedChampagneGold);
        base.position.y = -0.36;
        root.add(base);
      } else {
        // Motif D: Optical Crystal Torus / Lens Assembly & Brushed-Gold Ribs
        const assembly = new THREE.Group();
        assembly.rotation.x = 0.24;
        assembly.rotation.y = 0.16;
        assembly.add(new THREE.Mesh(cache.lensOuterTorus, mats.opticalClearCrystal));
        assembly.add(new THREE.Mesh(cache.lensInnerSapphire, mats.opticalSapphireCrystal));

        [-0.085, 0, 0.085].forEach((zOff) => {
          const bead = new THREE.Mesh(cache.lensFocalBead, mats.iridescentPearlCore);
          bead.position.z = zOff;
          assembly.add(bead);
        });

        cache.lensRibs.forEach((geo) => {
          assembly.add(new THREE.Mesh(geo, mats.brushedChampagneGold));
        });
        root.add(assembly);

        const base = new THREE.Mesh(cache.lensCollar, mats.brushedChampagneGold);
        base.position.y = -0.36;
        root.add(base);
      }

      return root;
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
            float shimmer = 0.90 + 0.10 * sin(a * 3.0 + uTime * 0.8) * cos(r * 5.0 - uTime * 0.6);
            float core = exp(-r * r * 4.2);
            float halo = exp(-pow(max(r - 0.38, 0.0) * 3.0, 2.0)) * smoothstep(1.0, 0.35, r);
            vec3 pearl = vec3(1.0, 0.98, 0.95);
            vec3 champagne = vec3(0.95, 0.82, 0.50);
            vec3 sapphire = vec3(0.42, 0.72, 0.98);
            vec3 col = mix(sapphire, champagne, clamp(halo * 0.68 + 0.25, 0.0, 1.0));
            col = mix(col, pearl, core * 0.72);
            float alpha = (core * 0.42 + halo * 0.32) * shimmer * uIntensity;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.76));
          }
        `,
      }));
    }

    function cantileverFrontZ(u, depth) {
      const absU = Math.abs(u);
      const tipCurve = Math.pow(Math.max(0, (absU - 0.70) / 0.30), 2.1);
      const bow = 0.032 * (1 - u * u);
      return depth * (0.468 + bow - 0.57 * tipCurve);
    }

    function createCantileverShelfGeo(width, depth = 0.86) {
      const nx = 40;
      const nzTop = 4;
      const hw = width * 0.5;
      const zBack = -depth * 0.5;

      const positions = [];
      const indices = [];

      // 1. Flat sunlit top deck (y = 0) with crisp separate normals
      const topBase = 0;
      for (let j = 0; j <= nzTop; j += 1) {
        const vj = j / nzTop;
        for (let i = 0; i <= nx; i += 1) {
          const u = -1 + (2 * i) / nx;
          const x = u * hw;
          const zF = cantileverFrontZ(u, depth) - 0.016;
          const z = zBack + (zF - zBack) * vj;
          positions.push(x, 0, z);
        }
      }
      const topStride = nx + 1;
      for (let j = 0; j < nzTop; j += 1) {
        for (let i = 0; i < nx; i += 1) {
          const a = topBase + j * topStride + i;
          const b = a + 1;
          const c = a + topStride;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }

      // 2. Aerodynamic bevelled front nose + sculpted tapered underside belly
      // Profile stations per column i:
      // 0: top bevel lip (y = 0, z = zF - 0.016)
      // 1: upper front nose (y = -0.008, z = zF - 0.002)
      // 2: crisp aerodynamic front edge (y = -0.019, z = zF + 0.004)
      // 3..7: smooth underside belly curving back to zBack
      const bellyFracs = [0.16, 0.36, 0.58, 0.80, 1.0];
      const profileRows = 3 + bellyFracs.length;
      const bodyBase = positions.length / 3;

      for (let r = 0; r < profileRows; r += 1) {
        for (let i = 0; i <= nx; i += 1) {
          const u = -1 + (2 * i) / nx;
          const x = u * hw;
          const zF = cantileverFrontZ(u, depth);
          const tipTaper = Math.pow(Math.max(0, 1 - u * u), 0.58);
          const maxBelly = 0.032 + 0.086 * tipTaper;

          let y;
          let z;
          if (r === 0) {
            y = 0;
            z = zF - 0.016;
          } else if (r === 1) {
            y = -0.008;
            z = zF - 0.002;
          } else if (r === 2) {
            y = -0.020;
            z = zF + 0.002;
          } else {
            const w = bellyFracs[r - 3];
            z = (zF - 0.010) + (zBack - (zF - 0.010)) * w;
            y = -0.020 - (maxBelly - 0.020) * Math.sin(w * Math.PI * 0.5);
          }
          positions.push(x, y, z);
        }
      }
      for (let r = 0; r < profileRows - 1; r += 1) {
        for (let i = 0; i < nx; i += 1) {
          const a = bodyBase + r * topStride + i;
          const b = a + 1;
          const c = a + topStride;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }

      // 3. Back wall closing top edge (y = 0, z = zBack) down to belly spine (y = -maxBelly, z = zBack)
      const backBase = positions.length / 3;
      for (let i = 0; i <= nx; i += 1) {
        const u = -1 + (2 * i) / nx;
        const x = u * hw;
        const tipTaper = Math.pow(Math.max(0, 1 - u * u), 0.58);
        const ySpine = -(0.032 + 0.086 * tipTaper);
        positions.push(x, 0, zBack);
        positions.push(x, ySpine, zBack);
      }
      for (let i = 0; i < nx; i += 1) {
        const a = backBase + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }

      // 4. Left & right tip end caps
      [0, nx].forEach((colIdx) => {
        const u = colIdx === 0 ? -1 : 1;
        const x = u * hw;
        const zF = cantileverFrontZ(u, depth);
        const capBase = positions.length / 3;
        positions.push(x, 0, zBack);
        positions.push(x, -0.032, zBack);
        positions.push(x, -0.020, zF + 0.002);
        positions.push(x, 0, zF - 0.016);
        if (colIdx === 0) {
          indices.push(capBase, capBase + 1, capBase + 2, capBase, capBase + 2, capBase + 3);
        } else {
          indices.push(capBase, capBase + 2, capBase + 1, capBase, capBase + 3, capBase + 2);
        }
      });

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function createCantileverTrimGeo(width, depth = 0.86) {
      const hw = width * 0.5;
      const pts = [];
      const segs = 36;
      for (let k = 0; k <= segs; k += 1) {
        const u = -0.94 + 1.88 * (k / segs);
        const zF = cantileverFrontZ(u, depth);
        pts.push(new THREE.Vector3(u * hw, -0.015, zF - 0.004));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      return new THREE.TubeGeometry(curve, 44, 0.0055, 8, false);
    }

    function getItemsPerShelf() {
      return ITEMS_PER_SHELF;
    }

    function getShelfItemScaleMultiplier() {
      return 1.0;
    }

    function getShelfCount(total = workEntries.length) {
      return Math.max(1, Math.ceil(total / ITEMS_PER_SHELF));
    }

    function computeMaxShelf(total = workEntries.length) {
      return Math.max(0, getShelfCount(total) - 1);
    }

    function getShelfItemIndices(shelfIdx, total = workEntries.length) {
      const start = shelfIdx * ITEMS_PER_SHELF;
      const end = Math.min(total, start + ITEMS_PER_SHELF);
      const list = [];
      for (let i = start; i < end; i += 1) list.push(i);
      return list;
    }

    function getShelfSlotOffsetsX(countInShelf) {
      const half = shelfFrame.halfSpanX;
      if (countInShelf <= 1) return [0];
      if (countInShelf === 2) return [-half * 0.52, half * 0.52];
      return [-half, 0, half];
    }

    function createShelfDeck(deckIdx, mats) {
      const group = new THREE.Group();
      group.visible = false;

      const slabMat = mats.alabasterShelfDeck.clone();
      slabMat.clippingPlanes = worksClipPlanes;
      track(slabMat);
      const trimMat = mats.brushedChampagneGold.clone();
      trimMat.transparent = true;
      trimMat.opacity = 1.0;
      trimMat.clippingPlanes = worksClipPlanes;
      track(trimMat);
      const coasterMat = mats.brushedChampagneGold.clone();
      coasterMat.transparent = true;
      coasterMat.opacity = 0.32;
      coasterMat.clippingPlanes = worksClipPlanes;
      track(coasterMat);

      const initialW = 4.6;
      const slabGeo = createCantileverShelfGeo(initialW, 0.86);
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      slabMesh.renderOrder = -2;
      group.add(slabMesh);

      const trimGeo = createCantileverTrimGeo(initialW, 0.86);
      const trimMesh = new THREE.Mesh(trimGeo, trimMat);
      trimMesh.renderOrder = -1;
      group.add(trimMesh);

      const coasterGeo = track(new THREE.RingGeometry(0.24, 0.252, 44));
      coasterGeo.rotateX(-Math.PI * 0.5);
      const coasters = [];
      for (let c = 0; c < ITEMS_PER_SHELF; c += 1) {
        const cm = new THREE.Mesh(coasterGeo, coasterMat);
        cm.position.set((c - 1) * 1.5, 0.002, 0);
        cm.visible = false;
        cm.renderOrder = -1;
        group.add(cm);
        coasters.push(cm);
      }

      worksShelfRoot.add(group);
      return {
        deckIdx,
        group,
        slabMesh,
        trimMesh,
        slabMat,
        trimMat,
        coasterMat,
        coasters,
        builtWidth: initialW,
        shelfIdx: -1,
      };
    }

    function rebuildShelfDeckWidth(deck, targetWidth) {
      if (!deck || Math.abs(deck.builtWidth - targetWidth) < 0.03) return;
      deck.builtWidth = targetWidth;

      if (deck.slabMesh.geometry) deck.slabMesh.geometry.dispose();
      deck.slabMesh.geometry = createCantileverShelfGeo(targetWidth, 0.86);

      if (deck.trimMesh.geometry) deck.trimMesh.geometry.dispose();
      deck.trimMesh.geometry = createCantileverTrimGeo(targetWidth, 0.86);
    }

    function createRoundedRectShape(width, depth, radius) {
      const hw = width * 0.5;
      const hd = depth * 0.5;
      const r = Math.min(radius, hw * 0.45, hd * 0.45);
      const s = new THREE.Shape();
      s.moveTo(-hw + r, -hd);
      s.lineTo(hw - r, -hd);
      s.quadraticCurveTo(hw, -hd, hw, -hd + r);
      s.lineTo(hw, hd - r);
      s.quadraticCurveTo(hw, hd, hw - r, hd);
      s.lineTo(-hw + r, hd);
      s.quadraticCurveTo(-hw, hd, -hw, hd - r);
      s.lineTo(-hw, -hd + r);
      s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
      return s;
    }

    function createRoundedRectHole(width, depth, radius) {
      const hw = width * 0.5;
      const hd = depth * 0.5;
      const r = Math.min(radius, hw * 0.45, hd * 0.45);
      const p = new THREE.Path();
      p.moveTo(-hw + r, -hd);
      p.lineTo(-hw + r, -hd);
      p.quadraticCurveTo(-hw, -hd, -hw, -hd + r);
      p.lineTo(-hw, hd - r);
      p.quadraticCurveTo(-hw, hd, -hw + r, hd);
      p.lineTo(hw - r, hd);
      p.quadraticCurveTo(hw, hd, hw, hd - r);
      p.lineTo(hw, -hd + r);
      p.quadraticCurveTo(hw, -hd, hw - r, -hd);
      p.closePath();
      return p;
    }

    function createFloorCutoutGeos(slotW) {
      const slotD = 0.88;
      const rimPadX = 0.28;
      const rimPadZ = 0.22;
      const innerRadius = 0.14;
      const outerRadius = 0.22;

      const outerShape = createRoundedRectShape(slotW + rimPadX, slotD + rimPadZ, outerRadius);
      outerShape.holes.push(createRoundedRectHole(slotW, slotD, innerRadius));
      const rimGeo = new THREE.ExtrudeGeometry(outerShape, {
        depth: 0.024,
        bevelEnabled: true,
        bevelThickness: 0.011,
        bevelSize: 0.012,
        bevelSegments: 3,
        curveSegments: 16,
      });
      rimGeo.rotateX(-Math.PI * 0.5);
      rimGeo.translate(0, -0.024, 0);

      const cavityShape = createRoundedRectShape(slotW + 0.02, slotD + 0.02, innerRadius);
      const cavityGeo = new THREE.ShapeGeometry(cavityShape, 16);
      cavityGeo.rotateX(-Math.PI * 0.5);

      const pts = createRoundedRectShape(slotW - 0.006, slotD - 0.006, innerRadius).getSpacedPoints(88)
        .map((pt) => new THREE.Vector3(pt.x, 0.012, -pt.y));
      // Remove duplicate closing point from getSpacedPoints before closed CatmullRomCurve3
      if (pts.length > 2) pts.pop();
      const goldTrimGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.2), 88, 0.0055, 8, true);

      return { rimGeo, cavityGeo, goldTrimGeo, slotW, slotD };
    }

    function buildFloorCutoutAperture(mats) {
      if (floorCutoutGroup || !worksShelfRoot || !THREE) return;

      floorCutoutGroup = new THREE.Group();
      floorCutoutGroup.position.set(0, FLOOR_CUTOUT_LOCAL_Y, 0);
      floorCutoutGroup.visible = false;
      worksShelfRoot.add(floorCutoutGroup);

      const initialSlotW = 4.9;
      const geos = createFloorCutoutGeos(initialSlotW);

      const rimMat = mats.alabasterCutoutRim.clone();
      track(rimMat);
      const rimMesh = new THREE.Mesh(geos.rimGeo, rimMat);
      rimMesh.renderOrder = -4;
      floorCutoutGroup.add(rimMesh);

      const cavityUniforms = {
        uOpacity: { value: 1.0 },
        uActivity: { value: 0.0 },
        uHalfW: { value: geos.slotW * 0.5 },
        uHalfD: { value: geos.slotD * 0.5 },
      };
      const cavityMat = track(new THREE.ShaderMaterial({
        uniforms: cavityUniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: `
          varying vec3 vLocal;
          void main() {
            vLocal = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          uniform float uActivity;
          uniform float uHalfW;
          uniform float uHalfD;
          varying vec3 vLocal;
          void main() {
            vec2 np = vec2(abs(vLocal.x) / max(uHalfW, 0.1), abs(vLocal.z) / max(uHalfD, 0.1));
            float edge = max(np.x, np.y);
            float innerWall = smoothstep(0.54, 1.0, edge);
            float zGrad = clamp((vLocal.z / max(uHalfD, 0.1)) * 0.5 + 0.5, 0.0, 1.0);
            vec3 deepCavity = vec3(0.20, 0.185, 0.170);
            vec3 backWallLit = vec3(0.68, 0.65, 0.60);
            vec3 bevelShadow = mix(backWallLit, vec3(0.46, 0.43, 0.39), zGrad);
            vec3 warmGlow = vec3(0.92, 0.78, 0.50) * (0.26 * uActivity);
            vec3 col = mix(deepCavity, bevelShadow, innerWall * 0.78) + warmGlow * innerWall;
            gl_FragColor = vec4(col, clamp(uOpacity * (0.90 - innerWall * 0.10), 0.0, 0.92));
          }
        `,
      }));
      const cavityMesh = new THREE.Mesh(geos.cavityGeo, cavityMat);
      cavityMesh.position.y = -0.008;
      cavityMesh.renderOrder = -5;
      floorCutoutGroup.add(cavityMesh);

      const goldTrimMat = mats.brushedGoldCutoutTrim.clone();
      track(goldTrimMat);
      const goldTrimMesh = new THREE.Mesh(geos.goldTrimGeo, goldTrimMat);
      goldTrimMesh.renderOrder = -3;
      floorCutoutGroup.add(goldTrimMesh);

      floorApertureGlowUniforms = {
        uTime: { value: 0 },
        uActivity: { value: 0 },
      };
      shaderUniforms.push(floorApertureGlowUniforms);

      const glowMat = track(new THREE.ShaderMaterial({
        uniforms: floorApertureGlowUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uActivity;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float ax = exp(-pow(p.x * 1.35, 2.0));
            float az = exp(-pow(p.y * 2.6, 2.0));
            float pulse = 0.90 + 0.10 * sin(uTime * 1.4);
            vec3 champagne = vec3(0.96, 0.82, 0.52);
            vec3 ivory = vec3(1.0, 0.98, 0.94);
            vec3 col = mix(champagne, ivory, az * 0.55);
            float a = ax * az * 0.34 * pulse * uActivity;
            if (a <= 0.002) discard;
            gl_FragColor = vec4(col, clamp(a, 0.0, 0.45));
          }
        `,
      }));
      const plane = new THREE.Mesh(track(new THREE.PlaneGeometry(5.8, 1.5)), glowMat);
      plane.rotation.x = -Math.PI * 0.5;
      plane.position.set(0, 0.015, 0.04);
      plane.visible = false;
      plane.renderOrder = -3;
      floorCutoutGroup.add(plane);
      floorApertureGlowMesh = plane;

      floorCutoutState = {
        builtSlotW: initialSlotW,
        rimMesh,
        rimMat,
        cavityMesh,
        cavityMat,
        cavityUniforms,
        goldTrimMesh,
        goldTrimMat,
      };
    }

    function updateFloorCutoutWidth(slabWidth) {
      if (!floorCutoutState) return;
      const targetSlotW = slabWidth + 0.30;
      if (Math.abs(floorCutoutState.builtSlotW - targetSlotW) < 0.03) return;
      floorCutoutState.builtSlotW = targetSlotW;

      const geos = createFloorCutoutGeos(targetSlotW);
      if (floorCutoutState.rimMesh.geometry) floorCutoutState.rimMesh.geometry.dispose();
      floorCutoutState.rimMesh.geometry = geos.rimGeo;

      if (floorCutoutState.cavityMesh.geometry) floorCutoutState.cavityMesh.geometry.dispose();
      floorCutoutState.cavityMesh.geometry = geos.cavityGeo;

      if (floorCutoutState.goldTrimMesh.geometry) floorCutoutState.goldTrimMesh.geometry.dispose();
      floorCutoutState.goldTrimMesh.geometry = geos.goldTrimGeo;

      floorCutoutState.cavityUniforms.uHalfW.value = geos.slotW * 0.5;
      floorCutoutState.cavityUniforms.uHalfD.value = geos.slotD * 0.5;

      if (floorApertureGlowMesh) {
        floorApertureGlowMesh.scale.set((targetSlotW + 0.6) / 5.8, 1, 1);
      }
    }

    function buildPreviewPedestalCollar() {
      if (previewPedestalGroup || !THREE) return;
      previewPedestalGroup = new THREE.Group();
      previewPedestalGroup.visible = false;
      previewPedestalGroup.renderOrder = 1;

      previewPedestalUniforms = {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      };
      shaderUniforms.push(previewPedestalUniforms);

      const collarMat = track(new THREE.ShaderMaterial({
        uniforms: previewPedestalUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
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
            float rim = exp(-pow((r - 0.68) * 7.5, 2.0));
            float inner = exp(-r * r * 3.8);
            float pulse = 0.90 + 0.10 * sin(atan(p.y, p.x) * 4.0 + uTime * 0.9);
            vec3 gold = vec3(0.95, 0.79, 0.44);
            vec3 sapphire = vec3(0.42, 0.74, 1.00);
            vec3 pearl = vec3(1.0, 0.98, 0.95);
            vec3 col = mix(mix(gold, sapphire, 0.28), pearl, inner * 0.65);
            float a = (rim * 0.45 + inner * 0.25) * pulse * uIntensity;
            gl_FragColor = vec4(col, clamp(a, 0.0, 0.72));
          }
        `,
      }));
      const disc = new THREE.Mesh(track(new THREE.PlaneGeometry(1.75, 0.52)), collarMat);
      previewPedestalGroup.add(disc);
      scene.add(previewPedestalGroup);
    }

    function getSlotSharedGeos() {
      if (sharedSlotGeos) return sharedSlotGeos;
      sharedSlotGeos = {
        shadowPlane: track(new THREE.PlaneGeometry(0.94, 0.58)),
        causticPlane: track(new THREE.PlaneGeometry(0.96, 0.60)),
        colliderCyl: track(new THREE.CylinderGeometry(0.56, 0.56, 1.24, 12)),
      };
      return sharedSlotGeos;
    }

    function createWorkSlot(slotIdx, mats) {
      const sGeo = getSlotSharedGeos();

      const contactShadowMat = mats.shelfContactShadow.clone();
      contactShadowMat.clippingPlanes = worksClipPlanes;
      track(contactShadowMat);
      const contactShadow = new THREE.Mesh(sGeo.shadowPlane, contactShadowMat);
      contactShadow.rotation.order = 'YXZ';
      contactShadow.rotation.y = WORKS_WING_ANGLE_RAD;
      contactShadow.rotation.x = -Math.PI * 0.5;
      contactShadow.renderOrder = -1;
      worksWingGroup.add(contactShadow);

      const causticMat = createShelfCausticMat(slotIdx * 1.15);
      const causticDisc = new THREE.Mesh(sGeo.causticPlane, causticMat);
      causticDisc.rotation.order = 'YXZ';
      causticDisc.rotation.y = WORKS_WING_ANGLE_RAD;
      causticDisc.rotation.x = -Math.PI * 0.5;
      causticDisc.renderOrder = 0;
      worksWingGroup.add(causticDisc);

      const root = new THREE.Group();
      root.rotation.y = WORKS_WING_ANGLE_RAD;
      worksWingGroup.add(root);

      const tiltGroup = new THREE.Group();
      root.add(tiltGroup);

      const motifGroup = new THREE.Group();
      tiltGroup.add(motifGroup);

      const motifNodes = {};
      MOTIF_KEYS.forEach((mKey) => {
        const node = buildWorkSculpture(mKey, mats);
        node.visible = false;
        motifGroup.add(node);
        motifNodes[mKey] = node;
      });

      const col = new THREE.Mesh(
        sGeo.colliderCyl,
        track(new THREE.MeshBasicMaterial({ visible: false }))
      );
      col.userData = { kind: 'work', station: 'works', workId: '', slotIdx };
      scene.add(col);
      colliders.push(col);

      return {
        slotIdx,
        active: false,
        entry: null,
        activeMotif: 'aero-pde',
        root,
        tiltGroup,
        motifGroup,
        motifNodes,
        contactShadow,
        contactShadowMat,
        causticDisc,
        causticMat,
        collider: col,
        pos: new THREE.Vector3(),
        shelfPos: new THREE.Vector3(),
        labelAnchor: new THREE.Vector3(),
        baseScale: 1.0,
        depthFade: 1.0,
        shelfIndex: 0,
        slotInShelf: 0,
        countInShelf: 3,
        placardEl: null,
        boundWorkId: null,
      };
    }

    function createTerraceLabelElement() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'work-terrace-label';

      const title = document.createElement('span');
      title.className = 'terrace-label-title';

      const yr = document.createElement('span');
      yr.className = 'terrace-label-year';

      btn.append(title, yr);
      btn.addEventListener('click', () => {
        const wid = btn.dataset.workId;
        if (wid && typeof onOpenWork === 'function') onOpenWork(wid, btn);
      });
      btn.addEventListener('mouseenter', () => {
        const wid = btn.dataset.workId;
        if (wid) hoveredKey = `work:${wid}`;
      });
      btn.addEventListener('mouseleave', () => {
        const wid = btn.dataset.workId;
        if (wid && hoveredKey === `work:${wid}`) hoveredKey = null;
      });
      return btn;
    }

    const FUN_WORK_SLUG_MOTIFS = {
      'my-command-centre': 'command-directive-prism',
      'my_command_centre': 'command-directive-prism',
      'wardrobe-scout': 'wardrobe-lens-lattice',
      'wardrobe_scout': 'wardrobe-lens-lattice',
      'shopping_scout': 'wardrobe-lens-lattice',
      'finance-hub': 'finance-ledger-vault',
      'finance_hub': 'finance-ledger-vault',
      'interactive-mechanisms': 'interactive-mechanism-rig',
      'interactive_mechanisms': 'interactive-mechanism-rig',
    };

    function resolveWorkMotif(work, fallbackIndex) {
      if (work && MOTIF_KEYS.includes(work.motif)) {
        return work.motif;
      }
      if (work) {
        const key = String(work.slug || work.id || '').trim().toLowerCase();
        if (FUN_WORK_SLUG_MOTIFS[key]) {
          return FUN_WORK_SLUG_MOTIFS[key];
        }
      }
      return MOTIF_KEYS[fallbackIndex % MOTIF_KEYS.length];
    }

    function bindSlotToEntry(slot, entry) {
      slot.active = true;
      slot.entry = entry;
      const w = entry.work;
      const motif = resolveWorkMotif(w, entry.index);
      if (slot.activeMotif !== motif || !slot.motifNodes[motif].visible) {
        MOTIF_KEYS.forEach((k) => {
          if (slot.motifNodes[k]) slot.motifNodes[k].visible = k === motif;
        });
        slot.activeMotif = motif;
      }

      slot.collider.userData.workId = w.id;
      slot.root.visible = true;
      slot.contactShadow.visible = true;
      slot.causticDisc.visible = true;

      if (slot.placardEl && slot.boundWorkId !== w.id) {
        slot.boundWorkId = w.id;
        const el = slot.placardEl;
        el.dataset.workId = w.id;
        el.setAttribute('aria-label', `Open preview for ${w.title}`);
        const titleEl = el.querySelector('.terrace-label-title');
        const yrEl = el.querySelector('.terrace-label-year');
        if (titleEl) titleEl.textContent = w.shortTitle || w.title || '';
        if (yrEl) yrEl.textContent = formatYearOnly(w.year, w.date);
      }
    }

    function clearSlot(slot) {
      slot.active = false;
      slot.entry = null;
      slot.root.visible = false;
      slot.contactShadow.visible = false;
      slot.causticDisc.visible = false;
      slot.collider.userData.workId = '';
      if (slot.placardEl) {
        slot.placardEl.style.opacity = '0';
        slot.placardEl.style.pointerEvents = 'none';
        slot.placardEl.setAttribute('aria-hidden', 'true');
      }
    }

    function ensureWorkPool(mats) {
      if (!worksWingGroup) return;
      const needed = Math.min(Math.max(workEntries.length, getItemsPerShelf()), MAX_POOL_SIZE);
      while (workSlots.length < needed) {
        const slot = createWorkSlot(workSlots.length, mats);
        if (placardsContainer) {
          slot.placardEl = createTerraceLabelElement();
          placardsContainer.appendChild(slot.placardEl);
        }
        workSlots.push(slot);
      }
      for (let i = needed; i < workSlots.length; i += 1) {
        clearSlot(workSlots[i]);
      }
    }

    function buildWorksWing(mats) {
      if (worksWingGroup) return;
      const wingGroup = new THREE.Group();
      worksWingGroup = wingGroup;
      scene.add(wingGroup);

      worksShelfRoot = new THREE.Group();
      worksShelfRoot.position.copy(wingPoint(4.25, -1.41));
      worksShelfRoot.rotation.y = WORKS_WING_ANGLE_RAD;
      worksShelfRoot.updateMatrixWorld(true);
      scene.add(worksShelfRoot);

      shelfDecks = [];
      for (let d = 0; d < MAX_SHELF_DECKS; d += 1) {
        shelfDecks.push(createShelfDeck(d, mats));
      }
      buildFloorCutoutAperture(mats);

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
      buildPreviewPedestalCollar();

      ensureWorkPool(mats);

      const anchorPt = intersectOverviewRayWithWing(0.232, 0.475);
      stationAnchors.works = anchorPt.add(new THREE.Vector3(WING_NX * 0.54, 0, WING_NZ * 0.54));
    }

    /* ----------------------------------------------------------------------
       3B. Right Cantilevered Shelf (Honours): Single Auto-Scaling Shelf & Hover Magnification
       ---------------------------------------------------------------------- */
    function createHonourShelfCausticMat(phaseOffset = 0) {
      const uniforms = {
        uTime: { value: 0 },
        uHover: { value: 0 },
        uPhase: { value: phaseOffset },
        uFade: { value: 1.0 },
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
          uniform float uFade;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float a = atan(p.y, p.x);
            float warp = sin(a * 3.0 + uTime * 0.55 + uPhase) * 0.055 + cos(a * 5.0 - uTime * 0.42) * 0.03;
            float arc1 = exp(-pow((r + warp - 0.52) * 8.5, 2.0));
            float arc2 = exp(-pow((r - warp * 0.8 - 0.28) * 11.0, 2.0));
            float core = exp(-r * r * 4.5);
            float edgeFade = smoothstep(1.0, 0.42, r);

            vec3 warmChampagne = vec3(0.98, 0.85, 0.56);
            vec3 softCyan = vec3(0.28, 0.84, 0.98);
            vec3 richPurple = vec3(0.56, 0.34, 0.92);
            vec3 ivoryLight = vec3(1.0, 0.98, 0.93);

            float wave = sin(a * 2.0 - uTime * 0.5 + uPhase) * 0.5 + 0.5;
            vec3 glassTint = mix(softCyan, richPurple, 0.50 + 0.35 * sin(a * 3.0 + uPhase));
            vec3 col = mix(glassTint, warmChampagne, 0.60 + 0.24 * wave + uHover * 0.16);
            col = mix(col, ivoryLight, core * 0.46);

            float intensity = (arc1 * 0.34 + arc2 * 0.26 + core * 0.30) * edgeFade * (0.30 + uHover * 0.42) * uFade;
            gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.74));
          }
        `,
      }));
    }

    function createHonoursShelfCausticStreakMat() {
      const uniforms = {
        uTime: { value: 0 },
        uReduced: { value: 0 },
      };
      shaderUniforms.push(uniforms);

      return track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uReduced;
          varying vec2 vUv;
          void main() {
            float t = uReduced > 0.5 ? 0.0 : uTime;
            float u = vUv.x;
            float v = vUv.y;

            // Diagonal coordinates echoing the pavilion floor's sweeping caustic light streaks
            float diag = (u - 0.5) * 1.45 + (v - 0.5) * 0.82;
            float cross = (v - 0.5) * 1.15 - (u - 0.5) * 0.36;

            float w1 = sin(diag * 7.2 + cross * 2.4 - t * 0.16);
            float w2 = cos(diag * 11.4 - cross * 3.1 + t * 0.12 + 0.8);
            float w3 = sin(diag * 5.1 + cross * 4.2 - t * 0.10 + 2.1);

            // Subtle warm architectural dispersion across the cantilevered alabaster top deck
            float streakChampagne = smoothstep(0.18, 0.94, w1 * 0.52 + 0.48) * exp(-pow((cross - 0.08 + 0.14 * w3) * 2.3, 2.0));
            float streakSlate = smoothstep(0.22, 0.95, w2 * 0.52 + 0.48) * exp(-pow((cross + 0.09 - 0.12 * w1) * 2.2, 2.0));
            float streakPearl = smoothstep(0.32, 0.96, (w1 * 0.4 + w3 * 0.6) * 0.5 + 0.5) * exp(-pow((cross - 0.01 + 0.10 * w2) * 3.0, 2.0));

            // Organic edge feathering across the cantilevered alabaster top deck
            float edgeU = smoothstep(0.02, 0.14, u) * smoothstep(0.98, 0.86, u);
            float edgeV = smoothstep(0.04, 0.24, v) * smoothstep(0.96, 0.72, v);
            float mask = edgeU * edgeV;

            vec3 warmChampagne = vec3(0.96, 0.89, 0.72);
            vec3 softMineralMist = vec3(0.84, 0.88, 0.94);
            vec3 sunlitPearl = vec3(0.99, 0.96, 0.90);

            float weightSum = streakChampagne + streakSlate + streakPearl * 0.75 + 0.0001;
            vec3 col = (
              warmChampagne * streakChampagne +
              softMineralMist * streakSlate +
              sunlitPearl * (streakPearl * 0.75)
            ) / weightSum;

            float alpha = (streakChampagne * 0.10 + streakSlate * 0.10 + streakPearl * 0.08) * mask;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.24));
          }
        `,
      }));
    }

    function createHonourHoverAuraMat() {
      const uniforms = {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      };
      shaderUniforms.push(uniforms);

      const mat = track(new THREE.ShaderMaterial({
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
            if (uIntensity <= 0.005) discard;
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float a = atan(p.y, p.x);
            float shimmer = 0.90 + 0.10 * sin(a * 3.0 + uTime * 0.95) * cos(r * 5.0 - uTime * 0.65);
            float core = exp(-r * r * 4.4);
            float halo = exp(-pow(max(r - 0.36, 0.0) * 3.1, 2.0)) * smoothstep(1.0, 0.32, r);
            vec3 pearl = vec3(1.0, 0.98, 0.94);
            vec3 champagne = vec3(0.96, 0.84, 0.56);
            vec3 oxfordSlate = vec3(0.46, 0.58, 0.76);
            vec3 antiqueBronze = vec3(0.72, 0.56, 0.34);
            vec3 rimGlass = mix(oxfordSlate, antiqueBronze, sin(a * 2.0 + uTime * 0.7) * 0.5 + 0.5);
            vec3 col = mix(rimGlass, champagne, clamp(halo * 0.65 + 0.32, 0.0, 1.0));
            col = mix(col, pearl, core * 0.74);
            float alpha = (core * 0.32 + halo * 0.22) * shimmer * uIntensity;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.50));
          }
        `,
      }));
      return { mat, uniforms };
    }

    function getHonourMotifGeoCache() {
      if (honourMotifGeoCache) return honourMotifGeoCache;

      // Trophy 1: chalice-prism — Flared Faceted Crystal Chalice, Sapphire Goblet Core & Swept Gold Trophy Handles
      const chaliceFoot = track(new THREE.CylinderGeometry(0.145, 0.195, 0.054, 28));
      const chaliceStemPts = [
        new THREE.Vector2(0.125, -0.30),
        new THREE.Vector2(0.068, -0.24),
        new THREE.Vector2(0.044, -0.15),
        new THREE.Vector2(0.066, -0.07),
        new THREE.Vector2(0.115, -0.02),
      ];
      const chaliceStem = track(new THREE.LatheGeometry(chaliceStemPts, 28));
      const chaliceBowlPts = [
        new THREE.Vector2(0.085, -0.02),
        new THREE.Vector2(0.175, 0.07),
        new THREE.Vector2(0.235, 0.21),
        new THREE.Vector2(0.255, 0.33),
      ];
      const chaliceBowlOuter = track(new THREE.LatheGeometry(chaliceBowlPts, 8));
      chaliceBowlOuter.computeVertexNormals();
      const chaliceInnerPts = [
        new THREE.Vector2(0.055, 0.01),
        new THREE.Vector2(0.125, 0.10),
        new THREE.Vector2(0.165, 0.24),
        new THREE.Vector2(0.172, 0.31),
      ];
      const chaliceInnerCup = track(new THREE.LatheGeometry(chaliceInnerPts, 8));
      chaliceInnerCup.computeVertexNormals();
      const chaliceOrb = track(new THREE.SphereGeometry(0.092, 28, 22));
      const chaliceRim = track(new THREE.TorusGeometry(0.246, 0.025, 16, 48));
      chaliceRim.rotateX(Math.PI * 0.5);
      const chaliceHandleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.235, 0.28, 0),
        new THREE.Vector3(0.365, 0.25, 0),
        new THREE.Vector3(0.345, 0.09, 0),
        new THREE.Vector3(0.175, 0.01, 0),
      ]);
      const chaliceHandle = track(new THREE.TubeGeometry(chaliceHandleCurve, 28, 0.025, 12, false));

      // Trophy 2: laurel-gimbal — Championship Pearl Orb, Faceted Crystal Crown & Sculpted Gold Laurel Boughs
      const laurelFoot = track(new THREE.CylinderGeometry(0.140, 0.190, 0.054, 28));
      const laurelPearl = track(new THREE.SphereGeometry(0.165, 32, 24));
      const laurelCrystalShell = track(new THREE.OctahedronGeometry(0.245, 1)).toNonIndexed();
      laurelCrystalShell.computeVertexNormals();
      track(laurelCrystalShell);
      const laurelGem = track(new THREE.OctahedronGeometry(0.062, 0)).toNonIndexed();
      laurelGem.computeVertexNormals();
      track(laurelGem);
      const laurelArcPts = [];
      for (let i = 0; i <= 24; i += 1) {
        const u = i / 24;
        const theta = -0.35 * Math.PI + u * 0.92 * Math.PI;
        laurelArcPts.push(new THREE.Vector3(
          Math.cos(theta) * 0.34,
          Math.sin(theta) * 0.36 + 0.02,
          Math.sin(u * Math.PI) * 0.06
        ));
      }
      const laurelBough = createRibbonSweepGeo(new THREE.CatmullRomCurve3(laurelArcPts), 36, 0.068, 0.024, 12);
      const laurelCollar = track(new THREE.TorusGeometry(0.22, 0.024, 16, 48));
      laurelCollar.rotateX(Math.PI * 0.5);
      const laurelFinial = track(new THREE.SphereGeometry(0.056, 20, 16));

      // Trophy 3: keynote-spire — Soaring Twisted Crystal Obelisk, Sapphire Resonance Core & Ascending Gold Wave Collars
      const spireFoot = track(new THREE.CylinderGeometry(0.145, 0.195, 0.054, 6));
      const spireOuter = createTwistedPrismGeo(0.175, 0.68, 6, 0.58, 18);
      // Taper the outer spire gracefully toward the apex
      const spirePosAttr = spireOuter.getAttribute('position');
      for (let i = 0; i < spirePosAttr.count; i += 1) {
        const y = spirePosAttr.getY(i);
        const u = clamp01((y + 0.34) / 0.68);
        const taper = 1.12 - 0.62 * u;
        spirePosAttr.setX(i, spirePosAttr.getX(i) * taper);
        spirePosAttr.setZ(i, spirePosAttr.getZ(i) * taper);
      }
      spireOuter.computeVertexNormals();
      const spireInner = createTwistedPrismGeo(0.095, 0.56, 6, 0.58, 16);
      const spireInnerPos = spireInner.getAttribute('position');
      for (let i = 0; i < spireInnerPos.count; i += 1) {
        const y = spireInnerPos.getY(i);
        const u = clamp01((y + 0.28) / 0.56);
        const taper = 1.08 - 0.58 * u;
        spireInnerPos.setX(i, spireInnerPos.getX(i) * taper);
        spireInnerPos.setZ(i, spireInnerPos.getZ(i) * taper);
      }
      spireInner.computeVertexNormals();
      const spireRing = track(new THREE.TorusGeometry(0.225, 0.026, 16, 48));
      const spireBeacon = track(new THREE.SphereGeometry(0.072, 24, 18));

      // Trophy 4: shield-monolith — Bevelled Optical-Crystal Heraldic Shield, Sapphire Crest & Brushed-Gold Flank Ribs
      const shieldFoot = track(new THREE.CylinderGeometry(0.145, 0.195, 0.054, 28));
      const shieldShape = new THREE.Shape();
      shieldShape.moveTo(0, 0.32);
      shieldShape.lineTo(0.23, 0.26);
      shieldShape.quadraticCurveTo(0.25, 0.02, 0.16, -0.18);
      shieldShape.quadraticCurveTo(0.07, -0.30, 0, -0.34);
      shieldShape.quadraticCurveTo(-0.07, -0.30, -0.16, -0.18);
      shieldShape.quadraticCurveTo(-0.25, 0.02, -0.23, 0.26);
      shieldShape.closePath();
      const shieldOuter = track(new THREE.ExtrudeGeometry(shieldShape, {
        depth: 0.11,
        bevelEnabled: true,
        bevelThickness: 0.032,
        bevelSize: 0.026,
        bevelSegments: 4,
      }));
      shieldOuter.translate(0, 0, -0.055);
      const shieldInnerShape = new THREE.Shape();
      shieldInnerShape.moveTo(0, 0.21);
      shieldInnerShape.lineTo(0.14, 0.17);
      shieldInnerShape.quadraticCurveTo(0.15, 0.01, 0.095, -0.11);
      shieldInnerShape.quadraticCurveTo(0.04, -0.19, 0, -0.22);
      shieldInnerShape.quadraticCurveTo(-0.04, -0.19, -0.095, -0.11);
      shieldInnerShape.quadraticCurveTo(-0.15, 0.01, -0.14, 0.17);
      shieldInnerShape.closePath();
      const shieldInner = track(new THREE.ExtrudeGeometry(shieldInnerShape, {
        depth: 0.06,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.014,
        bevelSegments: 3,
      }));
      shieldInner.translate(0, 0, -0.03);
      const shieldBoss = track(new THREE.SphereGeometry(0.082, 24, 18));
      const shieldFlankCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.245, 0.27, 0),
        new THREE.Vector3(0.285, 0.04, 0.02),
        new THREE.Vector3(0.195, -0.20, 0),
        new THREE.Vector3(0.075, -0.33, 0),
      ]);
      const shieldFlankRib = track(new THREE.TubeGeometry(shieldFlankCurve, 26, 0.025, 12, false));
      const shieldCrownFinial = track(new THREE.OctahedronGeometry(0.056, 0)).toNonIndexed();
      shieldCrownFinial.computeVertexNormals();
      track(shieldCrownFinial);

      // Trophy 5: ukqhack26-trophy — Bespoke 2026 UK Quantum Hackathon Winner Cup (NQCC Reference)
      // 1. Rectangular bevelled obsidian-sapphire plinth (y in [-0.400, -0.295], flush bottom)
      const plinthW = 0.324;
      const plinthD = 0.234;
      const plinthR = 0.016;
      const plinthShape = new THREE.Shape();
      plinthShape.moveTo(-plinthW * 0.5 + plinthR, -plinthD * 0.5);
      plinthShape.lineTo(plinthW * 0.5 - plinthR, -plinthD * 0.5);
      plinthShape.quadraticCurveTo(plinthW * 0.5, -plinthD * 0.5, plinthW * 0.5, -plinthD * 0.5 + plinthR);
      plinthShape.lineTo(plinthW * 0.5, plinthD * 0.5 - plinthR);
      plinthShape.quadraticCurveTo(plinthW * 0.5, plinthD * 0.5, plinthW * 0.5 - plinthR, plinthD * 0.5);
      plinthShape.lineTo(-plinthW * 0.5 + plinthR, plinthD * 0.5);
      plinthShape.quadraticCurveTo(-plinthW * 0.5, plinthD * 0.5, -plinthW * 0.5, plinthD * 0.5 - plinthR);
      plinthShape.lineTo(-plinthW * 0.5, -plinthD * 0.5 + plinthR);
      plinthShape.quadraticCurveTo(-plinthW * 0.5, -plinthD * 0.5, -plinthW * 0.5 + plinthR, -plinthD * 0.5);
      plinthShape.closePath();
      const ukqhackPlinth = track(new THREE.ExtrudeGeometry(plinthShape, {
        depth: 0.093,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.008,
        bevelSegments: 3,
      }));
      ukqhackPlinth.rotateX(-Math.PI * 0.5);
      ukqhackPlinth.translate(0, -0.394, 0);
      ukqhackPlinth.computeVertexNormals();

      const ukqhackPlinthTrim = track(new THREE.BoxGeometry(0.344, 0.008, 0.254));
      const plaqueW = 0.248;
      const plaqueH = 0.062;
      const plaqueShape = new THREE.Shape();
      plaqueShape.moveTo(-plaqueW * 0.5, -plaqueH * 0.5);
      plaqueShape.lineTo(plaqueW * 0.5, -plaqueH * 0.5);
      plaqueShape.lineTo(plaqueW * 0.5, plaqueH * 0.5);
      plaqueShape.lineTo(-plaqueW * 0.5, plaqueH * 0.5);
      plaqueShape.closePath();
      const ukqhackPlaque = track(new THREE.ExtrudeGeometry(plaqueShape, {
        depth: 0.007,
        bevelEnabled: true,
        bevelThickness: 0.0025,
        bevelSize: 0.0025,
        bevelSegments: 2,
      }));
      ukqhackPlaque.computeVertexNormals();

      // 2. Circular stepped foot & bulbous diagonally-gadrooned lower base
      const ukqhackFoot = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, -0.295),
        new THREE.Vector2(0.138, -0.295),
        new THREE.Vector2(0.142, -0.288),
        new THREE.Vector2(0.128, -0.277),
        new THREE.Vector2(0.118, -0.269),
        new THREE.Vector2(0.126, -0.261),
        new THREE.Vector2(0.132, -0.254),
        new THREE.Vector2(0.001, -0.254),
      ], 36));
      ukqhackFoot.computeVertexNormals();

      const ukqhackBelly = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.130, -0.255),
        new THREE.Vector2(0.139, -0.232),
        new THREE.Vector2(0.138, -0.205),
        new THREE.Vector2(0.123, -0.175),
        new THREE.Vector2(0.094, -0.142),
      ], 36));
      ukqhackBelly.computeVertexNormals();

      const ukqhackGadroonPts = [];
      for (let i = 0; i <= 14; i += 1) {
        const t = i / 14;
        const y = -0.250 + t * 0.102;
        const r = 0.132 + Math.sin(t * Math.PI) * 0.011 - t * 0.036;
        const theta = t * 0.52;
        ukqhackGadroonPts.push(new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
      }
      const ukqhackGadroon = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ukqhackGadroonPts), 16, 0.0095, 8, false));

      // 3. Tapered concave trumpet stem + subtle vertical relief ribs
      const ukqhackStem = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.095, -0.148),
        new THREE.Vector2(0.082, -0.106),
        new THREE.Vector2(0.068, -0.052),
        new THREE.Vector2(0.056, 0.004),
        new THREE.Vector2(0.058, 0.030),
        new THREE.Vector2(0.070, 0.048),
      ], 36));
      ukqhackStem.computeVertexNormals();

      const ukqhackStemRib = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.094, -0.140, 0),
        new THREE.Vector3(0.079, -0.092, 0),
        new THREE.Vector3(0.064, -0.032, 0),
        new THREE.Vector3(0.057, 0.016, 0),
        new THREE.Vector3(0.066, 0.040, 0),
      ]), 16, 0.0045, 7, false));

      // 4. Front circular NQCC medallion assembly
      const ukqhackMedallionBezel = track(new THREE.CylinderGeometry(0.082, 0.086, 0.022, 36));
      ukqhackMedallionBezel.rotateX(Math.PI * 0.5);
      const ukqhackMedallionLip = track(new THREE.TorusGeometry(0.081, 0.008, 12, 36));
      const ukqhackMedallionFace = track(new THREE.CylinderGeometry(0.073, 0.073, 0.006, 36));
      ukqhackMedallionFace.rotateX(Math.PI * 0.5);
      const ukqhackMedallionRing = track(new THREE.TorusGeometry(0.068, 0.0032, 10, 36));
      const ukqhackMedallionEmblemBlock = track(new THREE.BoxGeometry(0.024, 0.024, 0.005));
      const ukqhackMedallionEmblemBar = track(new THREE.BoxGeometry(0.044, 0.0065, 0.005));

      // 5. Ornate beaded upper knop & scalloped calyx collar
      const ukqhackKnopRing = track(new THREE.TorusGeometry(0.072, 0.012, 14, 32));
      ukqhackKnopRing.rotateX(Math.PI * 0.5);
      const ukqhackKnopCore = track(new THREE.CylinderGeometry(0.064, 0.060, 0.036, 28));
      const ukqhackKnopBead = track(new THREE.SphereGeometry(0.014, 14, 12));
      const ukqhackCollar = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.058, 0.092),
        new THREE.Vector2(0.082, 0.102),
        new THREE.Vector2(0.074, 0.114),
        new THREE.Vector2(0.080, 0.120),
      ], 24));
      ukqhackCollar.computeVertexNormals();

      // 6. Stepped lower calyx sub-bowl & wide handleless hemispherical cup bowl
      const ukqhackBowlOuter = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.074, 0.114),
        new THREE.Vector2(0.135, 0.134),
        new THREE.Vector2(0.182, 0.170),
        new THREE.Vector2(0.168, 0.184),
        new THREE.Vector2(0.242, 0.236),
        new THREE.Vector2(0.282, 0.305),
        new THREE.Vector2(0.295, 0.375),
        new THREE.Vector2(0.296, 0.415),
        new THREE.Vector2(0.284, 0.418),
        new THREE.Vector2(0.275, 0.402),
        new THREE.Vector2(0.252, 0.320),
        new THREE.Vector2(0.195, 0.245),
        new THREE.Vector2(0.095, 0.205),
        new THREE.Vector2(0.001, 0.195),
      ], 44));
      ukqhackBowlOuter.computeVertexNormals();

      const ukqhackWaistRing = track(new THREE.TorusGeometry(0.172, 0.010, 14, 44));
      ukqhackWaistRing.rotateX(Math.PI * 0.5);

      const ukqhackInnerCup = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.198),
        new THREE.Vector2(0.095, 0.208),
        new THREE.Vector2(0.185, 0.246),
        new THREE.Vector2(0.238, 0.312),
        new THREE.Vector2(0.248, 0.355),
        new THREE.Vector2(0.236, 0.355),
        new THREE.Vector2(0.175, 0.254),
        new THREE.Vector2(0.001, 0.212),
      ], 40));
      ukqhackInnerCup.computeVertexNormals();

      const ukqhackBowlRim = track(new THREE.TorusGeometry(0.289, 0.013, 16, 48));
      ukqhackBowlRim.rotateX(Math.PI * 0.5);

      const ukqhackCoreOrb = track(new THREE.SphereGeometry(0.058, 28, 22));

      // Trophy 6: fives-u18-trophy — 2021 Eton Fives Association U18 Individuals National Champion Levitating Ceremonial Plate (stand omitted)
      // 1. Sculpted circular plate rim & stylized meander cues (outer radius 0.330, scaled by 0.92 => geom bottom 0.3036)
      const fivesRimOuter = track(new THREE.TorusGeometry(0.304, 0.026, 18, 64));
      fivesRimOuter.scale(1, 1, 0.65);
      const fivesMeanderOuter = track(new THREE.BoxGeometry(0.024, 0.008, 0.009));
      const fivesMeanderInner = track(new THREE.BoxGeometry(0.009, 0.018, 0.009));
      const fivesRimBead = track(new THREE.SphereGeometry(0.0072, 10, 8));

      // Stepped concave optical crystal lip, translucent sapphire dish & domed rear shell
      const fivesConcaveBevel = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.218, -0.010),
        new THREE.Vector2(0.226, -0.002),
        new THREE.Vector2(0.246, 0.008),
        new THREE.Vector2(0.268, 0.012),
        new THREE.Vector2(0.278, 0.014),
        new THREE.Vector2(0.278, 0.002),
        new THREE.Vector2(0.222, -0.012),
      ], 56));
      fivesConcaveBevel.rotateX(Math.PI * 0.5);
      fivesConcaveBevel.computeVertexNormals();

      const fivesInnerLipRing = track(new THREE.TorusGeometry(0.224, 0.0068, 12, 52));
      const fivesDishCore = track(new THREE.CylinderGeometry(0.222, 0.222, 0.014, 52));
      fivesDishCore.rotateX(Math.PI * 0.5);
      const fivesDishGlaze = track(new THREE.CylinderGeometry(0.220, 0.220, 0.005, 52));
      fivesDishGlaze.rotateX(Math.PI * 0.5);
      const fivesBackShell = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, -0.026),
        new THREE.Vector2(0.145, -0.023),
        new THREE.Vector2(0.235, -0.016),
        new THREE.Vector2(0.295, -0.005),
        new THREE.Vector2(0.304, 0.002),
      ], 48));
      fivesBackShell.rotateX(Math.PI * 0.5);
      fivesBackShell.computeVertexNormals();
      const fivesBackRing = track(new THREE.TorusGeometry(0.205, 0.0085, 12, 48));

      // 2. Upper-center braided medallion & Fleur-de-lis crest
      const fivesMedallionBezel = track(new THREE.TorusGeometry(0.068, 0.0095, 12, 36));
      const fivesMedallionRope = track(new THREE.BoxGeometry(0.007, 0.016, 0.009));
      const fivesMedallionDisc = track(new THREE.CylinderGeometry(0.059, 0.059, 0.008, 36));
      fivesMedallionDisc.rotateX(Math.PI * 0.5);
      const fivesMedallionRing = track(new THREE.TorusGeometry(0.050, 0.0028, 8, 36));

      const fleurCenterShape = new THREE.Shape();
      fleurCenterShape.moveTo(0, 0.036);
      fleurCenterShape.quadraticCurveTo(0.014, 0.018, 0.007, -0.012);
      fleurCenterShape.lineTo(-0.007, -0.012);
      fleurCenterShape.quadraticCurveTo(-0.014, 0.018, 0, 0.036);
      fleurCenterShape.closePath();
      const fivesFleurCenter = track(new THREE.ExtrudeGeometry(fleurCenterShape, {
        depth: 0.0045,
        bevelEnabled: true,
        bevelThickness: 0.0012,
        bevelSize: 0.0012,
        bevelSegments: 2,
      }));
      fivesFleurCenter.computeVertexNormals();

      const fleurSideShape = new THREE.Shape();
      fleurSideShape.moveTo(0.005, -0.010);
      fleurSideShape.quadraticCurveTo(0.026, 0.016, 0.034, 0.005);
      fleurSideShape.quadraticCurveTo(0.037, -0.008, 0.022, -0.014);
      fleurSideShape.quadraticCurveTo(0.013, -0.014, 0.006, -0.018);
      fleurSideShape.closePath();
      const fivesFleurSide = track(new THREE.ExtrudeGeometry(fleurSideShape, {
        depth: 0.004,
        bevelEnabled: true,
        bevelThickness: 0.001,
        bevelSize: 0.001,
        bevelSegments: 2,
      }));
      fivesFleurSide.computeVertexNormals();

      const fleurBaseShape = new THREE.Shape();
      fleurBaseShape.moveTo(-0.008, -0.014);
      fleurBaseShape.lineTo(0.008, -0.014);
      fleurBaseShape.lineTo(0.015, -0.032);
      fleurBaseShape.lineTo(0, -0.027);
      fleurBaseShape.lineTo(-0.015, -0.032);
      fleurBaseShape.closePath();
      const fivesFleurBase = track(new THREE.ExtrudeGeometry(fleurBaseShape, {
        depth: 0.004,
        bevelEnabled: true,
        bevelThickness: 0.001,
        bevelSize: 0.001,
        bevelSegments: 2,
      }));
      fivesFleurBase.computeVertexNormals();
      const fivesFleurBand = track(new THREE.BoxGeometry(0.038, 0.0055, 0.006));

      // 3. Lower-center streamlined award cartouche & subtle pearl inlay accents
      const fivesPlaqueShape = new THREE.Shape();
      const fpW = 0.184;
      const fpH = 0.052;
      fivesPlaqueShape.moveTo(-fpW * 0.5, -fpH * 0.5);
      fivesPlaqueShape.lineTo(fpW * 0.5, -fpH * 0.5);
      fivesPlaqueShape.lineTo(fpW * 0.5, fpH * 0.5);
      fivesPlaqueShape.lineTo(-fpW * 0.5, fpH * 0.5);
      fivesPlaqueShape.closePath();
      const fivesPlaque = track(new THREE.ExtrudeGeometry(fivesPlaqueShape, {
        depth: 0.0055,
        bevelEnabled: true,
        bevelThickness: 0.0018,
        bevelSize: 0.0018,
        bevelSegments: 2,
      }));
      fivesPlaque.computeVertexNormals();
      const fivesPlaqueLineWide = track(new THREE.BoxGeometry(0.132, 0.0045, 0.0022));
      const fivesPlaqueLineShort = track(new THREE.BoxGeometry(0.078, 0.0040, 0.0022));

      // Trophy 7: oxford-mphys-scroll — Modern Ethereal Degree Diploma / Folio Tablet
      const makeChamferedRectShape = (w, h, c) => {
        const hw = w * 0.5;
        const hh = h * 0.5;
        const s = new THREE.Shape();
        s.moveTo(-hw + c, -hh);
        s.lineTo(hw - c, -hh);
        s.lineTo(hw, -hh + c);
        s.lineTo(hw, hh - c);
        s.lineTo(hw - c, hh);
        s.lineTo(-hw + c, hh);
        s.lineTo(-hw, hh - c);
        s.lineTo(-hw, -hh + c);
        s.closePath();
        return s;
      };
      const makeChamferedFrameGeo = (ow, oh, oc, iw, ih, ic, depth, bevel = 0.002) => {
        const outer = makeChamferedRectShape(ow, oh, oc);
        const hw = iw * 0.5;
        const hh = ih * 0.5;
        const hole = new THREE.Path();
        hole.moveTo(-hw + ic, -hh);
        hole.lineTo(-hw, -hh + ic);
        hole.lineTo(-hw, hh - ic);
        hole.lineTo(-hw + ic, hh);
        hole.lineTo(hw - ic, hh);
        hole.lineTo(hw, hh - ic);
        hole.lineTo(hw, -hh + ic);
        hole.lineTo(hw - ic, -hh);
        hole.closePath();
        outer.holes.push(hole);
        const geo = new THREE.ExtrudeGeometry(outer, {
          depth,
          bevelEnabled: bevel > 0,
          bevelThickness: bevel,
          bevelSize: bevel,
          bevelSegments: 2,
        });
        geo.translate(0, 0, -depth * 0.5);
        geo.computeVertexNormals();
        return track(geo);
      };
      const makeNonIndexedOcta = (radius, sx, sy, sz) => {
        const tmp = new THREE.OctahedronGeometry(radius, 0);
        const geo = tmp.toNonIndexed();
        tmp.dispose();
        geo.scale(sx, sy, sz);
        geo.computeVertexNormals();
        return track(geo);
      };

      const mphysDegreeOuterSlab = makeChamferedFrameGeo(0.422, 0.546, 0.032, 0.320, 0.442, 0.014, 0.028, 0.009);
      const mphysDegreePrismHalo = makeChamferedFrameGeo(0.464, 0.588, 0.042, 0.436, 0.560, 0.034, 0.024, 0.011);
      const mphysDegreeBackCrystal = track(new THREE.ExtrudeGeometry(makeChamferedRectShape(0.382, 0.506, 0.026), {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 2,
      }));
      mphysDegreeBackCrystal.translate(0, 0, -0.006);
      mphysDegreeBackCrystal.computeVertexNormals();

      const mphysDegreeSapphireMat = makeChamferedFrameGeo(0.354, 0.478, 0.020, 0.312, 0.436, 0.012, 0.032, 0.002);
      const mphysDegreePearlSheet = track(new THREE.ExtrudeGeometry(makeChamferedRectShape(0.318, 0.440, 0.012), {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 2,
      }));
      mphysDegreePearlSheet.translate(0, 0, -0.018);
      mphysDegreePearlSheet.computeVertexNormals();

      const mphysDegreeGoldFrame = makeChamferedFrameGeo(0.444, 0.568, 0.036, 0.414, 0.538, 0.030, 0.042, 0.003);
      const mphysDegreeGoldFillet = makeChamferedFrameGeo(0.296, 0.418, 0.010, 0.286, 0.408, 0.008, 0.003, 0.001);
      const mphysSidePrismFin = makeNonIndexedOcta(0.022, 0.45, 7.6, 0.72);
      const mphysCornerPearl = track(new THREE.SphereGeometry(0.0085, 12, 10));
      const mphysCrownWingFacet = makeNonIndexedOcta(0.016, 1.35, 0.72, 0.58);
      const mphysSealHaloRing = track(new THREE.TorusGeometry(0.054, 0.0036, 10, 32));

      const mphysClaspShape = new THREE.Shape();
      mphysClaspShape.moveTo(-0.048, 0.000);
      mphysClaspShape.lineTo(0.000, 0.000);
      mphysClaspShape.lineTo(0.028, -0.028);
      mphysClaspShape.lineTo(0.028, -0.072);
      mphysClaspShape.lineTo(0.014, -0.072);
      mphysClaspShape.lineTo(0.014, -0.034);
      mphysClaspShape.lineTo(-0.008, -0.012);
      mphysClaspShape.lineTo(-0.048, -0.012);
      mphysClaspShape.closePath();
      const mphysDegreeCornerClasp = track(new THREE.ExtrudeGeometry(mphysClaspShape, {
        depth: 0.048,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 2,
      }));
      mphysDegreeCornerClasp.translate(0, 0, -0.024);
      mphysDegreeCornerClasp.computeVertexNormals();

      const mphysDegreeTopBar = track(new THREE.BoxGeometry(0.146, 0.012, 0.048));
      const mphysDegreeCrownGem = makeNonIndexedOcta(0.030, 0.86, 1.32, 0.64);
      const mphysDegreeCrownCollar = track(new THREE.TorusGeometry(0.028, 0.0055, 10, 22));
      mphysDegreeCrownCollar.rotateX(Math.PI * 0.5);

      const mphysHeaderRule = track(new THREE.BoxGeometry(0.052, 0.0042, 0.0035));
      const mphysTitleBar = track(new THREE.BoxGeometry(0.196, 0.0115, 0.0042));
      const mphysSubBar = track(new THREE.BoxGeometry(0.132, 0.0068, 0.0038));
      const mphysLineA = track(new THREE.BoxGeometry(0.228, 0.0052, 0.0035));
      const mphysLineB = track(new THREE.BoxGeometry(0.196, 0.0052, 0.0035));
      const mphysLineC = track(new THREE.BoxGeometry(0.156, 0.0052, 0.0035));
      const mphysSigRule = track(new THREE.BoxGeometry(0.104, 0.0032, 0.003));
      const mphysSignatureCurve = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.048, 0.002, 0),
        new THREE.Vector3(-0.036, 0.012, 0),
        new THREE.Vector3(-0.022, -0.003, 0),
        new THREE.Vector3(-0.006, 0.010, 0),
        new THREE.Vector3(0.010, -0.002, 0),
        new THREE.Vector3(0.028, 0.006, 0),
        new THREE.Vector3(0.046, 0.000, 0),
      ]), 28, 0.0030, 8, false));

      const mphysRosetteShape = new THREE.Shape();
      const ROSETTE_LOBES = 16;
      for (let i = 0; i <= ROSETTE_LOBES * 4; i += 1) {
        const th = (i / (ROSETTE_LOBES * 4)) * Math.PI * 2;
        const r = 0.048 + 0.0055 * Math.cos(ROSETTE_LOBES * th);
        const px = Math.cos(th) * r;
        const py = Math.sin(th) * r;
        if (i === 0) mphysRosetteShape.moveTo(px, py);
        else mphysRosetteShape.lineTo(px, py);
      }
      mphysRosetteShape.closePath();
      const mphysSealRosette = track(new THREE.ExtrudeGeometry(mphysRosetteShape, {
        depth: 0.006,
        bevelEnabled: true,
        bevelThickness: 0.0018,
        bevelSize: 0.0015,
        bevelSegments: 2,
      }));
      mphysSealRosette.translate(0, 0, -0.003);
      mphysSealRosette.computeVertexNormals();

      const mphysSealBelt = track(new THREE.TorusGeometry(0.045, 0.0052, 12, 32));
      const mphysSealDisk = track(new THREE.CylinderGeometry(0.041, 0.041, 0.006, 28));
      mphysSealDisk.rotateX(Math.PI * 0.5);
      const mphysBookLeaf = track(new THREE.BoxGeometry(0.017, 0.020, 0.0035));
      const mphysBookSpine = track(new THREE.BoxGeometry(0.004, 0.022, 0.0042));
      const mphysCrownBead = track(new THREE.SphereGeometry(0.0045, 10, 8));

      const makeRibbonTailGeo = (topX, botX, botY, halfW, notchDepth, depth) => {
        const s = new THREE.Shape();
        const dx = botX - topX;
        const dy = botY;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        s.moveTo(topX - nx * halfW, ny * halfW);
        s.lineTo(topX + nx * halfW, -ny * halfW);
        s.lineTo(botX + nx * halfW, botY - ny * halfW);
        s.lineTo(botX - (dx / len) * notchDepth, botY - (dy / len) * notchDepth);
        s.lineTo(botX - nx * halfW, botY + ny * halfW);
        s.closePath();
        const geo = new THREE.ExtrudeGeometry(s, {
          depth,
          bevelEnabled: true,
          bevelThickness: 0.0012,
          bevelSize: 0.0010,
          bevelSegments: 2,
        });
        geo.translate(0, 0, -depth * 0.5);
        geo.computeVertexNormals();
        return track(geo);
      };
      const mphysRibbonTailLeft = makeRibbonTailGeo(-0.010, -0.034, -0.176, 0.0135, 0.020, 0.0044);
      const mphysRibbonTailRight = makeRibbonTailGeo(0.010, 0.034, -0.176, 0.0135, 0.020, 0.0044);

      // Trophy 8: fives-efa-trophy — Closer Stylised 1-to-1 Eton Fives Association Cup (fives_efa_trophy_reference.png, levitating)
      const efaBasePlinth = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, -0.365),
        new THREE.Vector2(0.172, -0.365),
        new THREE.Vector2(0.172, -0.354),
        new THREE.Vector2(0.160, -0.344),
        new THREE.Vector2(0.146, -0.330),
        new THREE.Vector2(0.140, -0.316),
        new THREE.Vector2(0.001, -0.316),
      ], 44));
      efaBasePlinth.computeVertexNormals();
      const efaBaseHairline = track(new THREE.TorusGeometry(0.166, 0.0068, 12, 44));
      efaBaseHairline.rotateX(Math.PI * 0.5);

      const efaPlinthDrum = track(new THREE.CylinderGeometry(0.124, 0.124, 0.092, 44));
      const efaDrumRing = track(new THREE.TorusGeometry(0.127, 0.0075, 12, 44));
      efaDrumRing.rotateX(Math.PI * 0.5);
      const efaFootPlaque = track(new THREE.BoxGeometry(0.102, 0.040, 0.007));

      const efaStem = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.106, -0.224),
        new THREE.Vector2(0.088, -0.214),
        new THREE.Vector2(0.052, -0.190),
        new THREE.Vector2(0.032, -0.160),
        new THREE.Vector2(0.028, -0.132),
        new THREE.Vector2(0.056, -0.116),
        new THREE.Vector2(0.028, -0.100),
        new THREE.Vector2(0.030, -0.054),
        new THREE.Vector2(0.044, -0.022),
        new THREE.Vector2(0.056, -0.015),
      ], 40));
      efaStem.computeVertexNormals();
      const efaKnopPearlRing = track(new THREE.TorusGeometry(0.057, 0.0072, 12, 36));
      efaKnopPearlRing.rotateX(Math.PI * 0.5);

      const efaBowlOuter = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, -0.018),
        new THREE.Vector2(0.054, -0.016),
        new THREE.Vector2(0.102, 0.008),
        new THREE.Vector2(0.124, 0.038),
        new THREE.Vector2(0.138, 0.086),
        new THREE.Vector2(0.150, 0.165),
        new THREE.Vector2(0.162, 0.258),
        new THREE.Vector2(0.170, 0.326),
        new THREE.Vector2(0.174, 0.340),
        new THREE.Vector2(0.160, 0.340),
        new THREE.Vector2(0.152, 0.292),
        new THREE.Vector2(0.138, 0.185),
        new THREE.Vector2(0.122, 0.084),
        new THREE.Vector2(0.094, 0.030),
        new THREE.Vector2(0.044, 0.006),
        new THREE.Vector2(0.001, 0.004),
      ], 44));
      efaBowlOuter.computeVertexNormals();

      const efaInnerCup = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.012),
        new THREE.Vector2(0.054, 0.020),
        new THREE.Vector2(0.100, 0.052),
        new THREE.Vector2(0.124, 0.115),
        new THREE.Vector2(0.140, 0.220),
        new THREE.Vector2(0.146, 0.298),
        new THREE.Vector2(0.138, 0.298),
        new THREE.Vector2(0.112, 0.130),
        new THREE.Vector2(0.082, 0.054),
        new THREE.Vector2(0.001, 0.026),
      ], 40));
      efaInnerCup.computeVertexNormals();

      const efaBowlRim = track(new THREE.TorusGeometry(0.167, 0.0095, 14, 48));
      efaBowlRim.rotateX(Math.PI * 0.5);
      const efaRimCollar = track(new THREE.TorusGeometry(0.164, 0.0052, 10, 44));
      efaRimCollar.rotateX(Math.PI * 0.5);
      const efaWaistRing = track(new THREE.TorusGeometry(0.134, 0.0065, 10, 40));
      efaWaistRing.rotateX(Math.PI * 0.5);
      const efaCoreOrb = track(new THREE.SphereGeometry(0.052, 26, 20));
      const efaCrestRing = track(new THREE.TorusGeometry(0.036, 0.0052, 10, 28));
      const efaCrestPearl = track(new THREE.SphereGeometry(0.029, 18, 14));
      efaCrestPearl.scale(1, 1, 0.38);

      const efaHandleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.165, 0.312, 0),
        new THREE.Vector3(0.224, 0.374, 0),
        new THREE.Vector3(0.308, 0.380, 0),
        new THREE.Vector3(0.328, 0.342, 0),
        new THREE.Vector3(0.302, 0.192, 0),
        new THREE.Vector3(0.224, 0.070, 0),
        new THREE.Vector3(0.116, 0.008, 0),
      ]);
      const efaHandle = track(new THREE.TubeGeometry(efaHandleCurve, 40, 0.0135, 12, false));

      // Trophy 9: oxford-summit-emblem — Grand Architectural Summit Convocation Hall With Formatted Summit Logo Crest
      const createTaperedCurveGeo = (curve, pathSegs, rStart, rEnd, radialSegs = 12) => {
        const frames = curve.computeFrenetFrames(pathSegs, false);
        const pts = curve.getSpacedPoints(pathSegs);
        const positions = [];
        const normals = [];
        const indices = [];
        for (let i = 0; i <= pathSegs; i += 1) {
          const t = i / pathSegs;
          const p = pts[i];
          const N = frames.normals[i];
          const B = frames.binormals[i];
          const r = rStart + (rEnd - rStart) * Math.pow(t, 1.35);
          for (let j = 0; j <= radialSegs; j += 1) {
            const theta = (j / radialSegs) * Math.PI * 2;
            const cosT = Math.cos(theta);
            const sinT = Math.sin(theta);
            const nx = cosT * N.x + sinT * B.x;
            const ny = cosT * N.y + sinT * B.y;
            const nz = cosT * N.z + sinT * B.z;
            positions.push(p.x + r * nx, p.y + r * ny, p.z + r * nz);
            normals.push(nx, ny, nz);
          }
        }
        const stride = radialSegs + 1;
        for (let i = 0; i < pathSegs; i += 1) {
          for (let j = 0; j < radialSegs; j += 1) {
            const a = i * stride + j;
            const b = a + stride;
            const c = a + stride + 1;
            const d = a + 1;
            indices.push(a, b, d, b, c, d);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return track(geo);
      };

      // Stepped stylobate & ceremonial entry steps (y in [-0.290, -0.190])
      const summitUnderSlabShape = makeChamferedRectShape(0.606, 0.396, 0.028);
      const summitUnderSlab = track(new THREE.ExtrudeGeometry(summitUnderSlabShape, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 2,
      }));
      summitUnderSlab.translate(0, 0, -0.008);
      summitUnderSlab.rotateX(Math.PI * 0.5);
      summitUnderSlab.computeVertexNormals();

      const summitStep1 = track(new THREE.BoxGeometry(0.584, 0.022, 0.376));
      const summitStep1Trim = track(new THREE.BoxGeometry(0.592, 0.0055, 0.384));
      const summitStep2 = track(new THREE.BoxGeometry(0.544, 0.024, 0.340));
      const summitStep2Trim = track(new THREE.BoxGeometry(0.552, 0.0050, 0.348));
      const summitStep3 = track(new THREE.BoxGeometry(0.504, 0.026, 0.306));
      const summitStep3Trim = track(new THREE.BoxGeometry(0.514, 0.0065, 0.316));
      const summitStair1 = track(new THREE.BoxGeometry(0.236, 0.018, 0.052));
      const summitStair2 = track(new THREE.BoxGeometry(0.214, 0.018, 0.044));
      const summitStair3 = track(new THREE.BoxGeometry(0.192, 0.018, 0.036));

      // Luminous interior atrium & optical-crystal facade walls
      const summitInteriorGlow = track(new THREE.BoxGeometry(0.312, 0.250, 0.162));
      const summitSapphirePier = track(new THREE.BoxGeometry(0.028, 0.270, 0.028));
      const summitCrystalHall = track(new THREE.BoxGeometry(0.388, 0.278, 0.212));
      const summitHallSpandrel = track(new THREE.BoxGeometry(0.398, 0.008, 0.220));
      const summitSideMullion = track(new THREE.BoxGeometry(0.008, 0.246, 0.010));

      // Peristyle brushed champagne-gold colonnade
      const summitColBase = track(new THREE.CylinderGeometry(0.0175, 0.0205, 0.016, 12));
      const summitColShaft = track(new THREE.CylinderGeometry(0.0112, 0.0136, 0.252, 12));
      const summitColNeck = track(new THREE.TorusGeometry(0.0124, 0.0028, 8, 16));
      summitColNeck.rotateX(Math.PI * 0.5);
      const summitColEchinus = track(new THREE.CylinderGeometry(0.019, 0.012, 0.012, 12));
      const summitColCap = track(new THREE.BoxGeometry(0.036, 0.014, 0.036));

      // Entablature, classical-modern pediment & pitched roof
      const summitArchitrave = track(new THREE.BoxGeometry(0.518, 0.016, 0.310));
      const summitFrieze = track(new THREE.BoxGeometry(0.498, 0.024, 0.294));
      const summitDentil = track(new THREE.BoxGeometry(0.010, 0.016, 0.008));
      const summitCornice = track(new THREE.BoxGeometry(0.550, 0.016, 0.336));

      const summitPedShape = new THREE.Shape();
      summitPedShape.moveTo(-0.262, 0);
      summitPedShape.lineTo(0.262, 0);
      summitPedShape.lineTo(0, 0.104);
      summitPedShape.closePath();
      const summitPedimentRoof = track(new THREE.ExtrudeGeometry(summitPedShape, {
        depth: 0.308,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 2,
      }));
      summitPedimentRoof.translate(0, 0, -0.154);
      summitPedimentRoof.computeVertexNormals();

      const summitPedInnerShape = new THREE.Shape();
      summitPedInnerShape.moveTo(-0.228, 0.006);
      summitPedInnerShape.lineTo(0.228, 0.006);
      summitPedInnerShape.lineTo(0, 0.088);
      summitPedInnerShape.closePath();
      const summitPedimentInner = track(new THREE.ExtrudeGeometry(summitPedInnerShape, {
        depth: 0.316,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
      }));
      summitPedimentInner.translate(0, 0, -0.158);
      summitPedimentInner.computeVertexNormals();

      const summitRakingEave = track(new THREE.BoxGeometry(0.290, 0.011, 0.342));
      const summitRidgeBeam = track(new THREE.BoxGeometry(0.018, 0.014, 0.346));
      const summitAcroterion = makeNonIndexedOcta(0.014, 0.72, 1.35, 0.72);

      // Oxford ribbed cupola crown
      const summitCupolaBase = track(new THREE.CylinderGeometry(0.082, 0.088, 0.018, 28));
      const summitCupolaDrum = track(new THREE.CylinderGeometry(0.072, 0.074, 0.032, 24));
      const summitCupolaCol = track(new THREE.CylinderGeometry(0.0038, 0.0044, 0.032, 8));
      const summitCupolaDome = track(new THREE.SphereGeometry(0.064, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52));
      summitCupolaDome.scale(1, 0.78, 1);
      const summitCupolaVault = track(new THREE.SphereGeometry(0.048, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5));
      summitCupolaVault.scale(1, 0.74, 1);
      const summitCupolaRib = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.065, 0.0, 0),
        new THREE.Vector3(0.048, 0.034, 0),
        new THREE.Vector3(0.012, 0.051, 0),
      ]), 12, 0.0026, 8, false));
      const summitCupolaSpire = track(new THREE.ConeGeometry(0.009, 0.026, 8));
      const summitCupolaPearl = track(new THREE.SphereGeometry(0.0085, 14, 10));

      // Formatted Summit Logo architectural crest medallion (front +Z & rear -Z)
      const summitCrestBack = track(new THREE.CylinderGeometry(0.114, 0.116, 0.016, 48));
      summitCrestBack.rotateX(Math.PI * 0.5);
      const summitCrestBezel = track(new THREE.TorusGeometry(0.112, 0.0095, 14, 48));
      const summitCrestOuterRing = track(new THREE.TorusGeometry(0.122, 0.0042, 10, 48));
      const summitCrestFace = track(new THREE.CircleGeometry(0.106, 48));
      const summitCrestLug = makeNonIndexedOcta(0.011, 0.9, 1.3, 0.6);

      // Trophy 10: oups-president-crest — Modern Brushed-Gold & Sapphire Presidential Crown / Sovereign Diadem (OUPS_secondary_graphic.png & OUPS Logo.png)
      const oupsLowerCrystalCollar = track(new THREE.TorusGeometry(0.168, 0.016, 14, 48));
      oupsLowerCrystalCollar.rotateX(Math.PI * 0.5);
      const oupsLowerFillet = track(new THREE.TorusGeometry(0.154, 0.0055, 10, 44));
      oupsLowerFillet.rotateX(Math.PI * 0.5);

      const oupsCrownBand = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.158, -0.236),
        new THREE.Vector2(0.186, -0.236),
        new THREE.Vector2(0.204, -0.122),
        new THREE.Vector2(0.174, -0.122),
        new THREE.Vector2(0.158, -0.236),
      ], 40));
      oupsCrownBand.computeVertexNormals();
      const oupsBandLowerRim = track(new THREE.TorusGeometry(0.192, 0.010, 12, 48));
      oupsBandLowerRim.rotateX(Math.PI * 0.5);
      const oupsBandUpperRim = track(new THREE.TorusGeometry(0.208, 0.010, 12, 48));
      oupsBandUpperRim.rotateX(Math.PI * 0.5);
      const oupsBandPearl = track(new THREE.SphereGeometry(0.0105, 12, 10));

      const oupsPrimaryArchStrut = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.062, -0.124, 0.204),
        new THREE.Vector3(0.048, 0.045, 0.194),
        new THREE.Vector3(0.000, 0.235, 0.168),
      ]), 22, 0.0092, 8, false));
      const oupsSideArchStrut = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.056, -0.124, 0.204),
        new THREE.Vector3(0.042, 0.020, 0.196),
        new THREE.Vector3(0.000, 0.165, 0.172),
      ]), 20, 0.0084, 8, false));
      const oupsPrimaryLancet = makeNonIndexedOcta(0.052, 0.62, 1.95, 0.34);
      const oupsSideLancet = makeNonIndexedOcta(0.044, 0.58, 1.65, 0.32);
      const oupsPrimaryOrb = track(new THREE.SphereGeometry(0.015, 14, 12));
      const oupsSideOrb = track(new THREE.SphereGeometry(0.013, 14, 12));

      const oupsDiagDiamond = makeNonIndexedOcta(0.034, 0.68, 1.75, 0.42);
      const oupsDiagChevronStrut = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.036, -0.124, 0.202),
        new THREE.Vector3(0.022, -0.020, 0.198),
        new THREE.Vector3(0.000, 0.092, 0.190),
      ]), 14, 0.0068, 8, false));
      const oupsDiagBead = track(new THREE.SphereGeometry(0.010, 12, 10));

      const wavePtsOuter = [];
      const wavePtsInner = [];
      const WAVE_SAMPLES = 72;
      for (let i = 0; i < WAVE_SAMPLES; i += 1) {
        const theta = (i / WAVE_SAMPLES) * Math.PI * 2;
        const s4 = Math.sin(4 * theta);
        wavePtsOuter.push(new THREE.Vector3(Math.cos(theta) * 0.215, -0.177 + 0.027 * s4, Math.sin(theta) * 0.215));
        wavePtsInner.push(new THREE.Vector3(Math.cos(theta) * 0.210, -0.177 - 0.024 * s4, Math.sin(theta) * 0.210));
      }
      const oupsWaveOuter = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wavePtsOuter, true), 96, 0.0062, 8, true));
      const oupsWaveInner = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wavePtsInner, true), 96, 0.0046, 8, true));

      const oupsSweepArc = createTaperedCurveGeo(new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.265, -0.055, 0.095),
        new THREE.Vector3(-0.140, -0.072, 0.222),
        new THREE.Vector3(0.000, -0.068, 0.242),
        new THREE.Vector3(0.145, -0.048, 0.206),
        new THREE.Vector3(0.248, -0.024, 0.088),
      ]), 34, 0.006, 0.020, 12);
      const oupsOrb = track(new THREE.SphereGeometry(0.040, 24, 18));
      const oupsOrbHalo = track(new THREE.TorusGeometry(0.060, 0.0072, 12, 34));

      const oupsCoreCrystal = makeNonIndexedOcta(0.068, 0.92, 1.35, 0.92);
      const oupsCorePearl = track(new THREE.SphereGeometry(0.036, 20, 16));
      const oupsCoreRing = track(new THREE.TorusGeometry(0.092, 0.0068, 12, 40));

      // Trophy 11: osis-panel-crest — Levitating Liquid Glass & Brushed Champagne-Gold Panel Roundtable + OSIS Orbital Motif
      const osisTableTopSlab = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.000, -0.146),
        new THREE.Vector2(0.154, -0.146),
        new THREE.Vector2(0.162, -0.152),
        new THREE.Vector2(0.162, -0.162),
        new THREE.Vector2(0.148, -0.172),
        new THREE.Vector2(0.000, -0.172),
      ], 40));
      osisTableTopSlab.computeVertexNormals();
      const osisTableSapphireInlay = track(new THREE.CylinderGeometry(0.110, 0.106, 0.011, 36));
      const osisTablePearlRing = track(new THREE.TorusGeometry(0.113, 0.0042, 10, 44));
      osisTablePearlRing.rotateX(Math.PI * 0.5);
      const osisTableOuterBezel = track(new THREE.TorusGeometry(0.162, 0.0076, 14, 52));
      osisTableOuterBezel.rotateX(Math.PI * 0.5);
      const osisTableUnderTrim = track(new THREE.TorusGeometry(0.130, 0.0052, 10, 44));
      osisTableUnderTrim.rotateX(Math.PI * 0.5);
      const osisKeelPrism = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.128, -0.172),
        new THREE.Vector2(0.088, -0.206),
        new THREE.Vector2(0.034, -0.244),
        new THREE.Vector2(0.000, -0.265),
      ], 12));
      osisKeelPrism.computeVertexNormals();
      const osisKeelCollar = track(new THREE.TorusGeometry(0.072, 0.0046, 10, 32));
      osisKeelCollar.rotateX(Math.PI * 0.5);

      const createCurvedSeatBackGeo = (radius, arcHalf, height, thickness) => {
        const rIn = radius - thickness * 0.5;
        const rOut = radius + thickness * 0.5;
        const segs = 14;
        const shape = new THREE.Shape();
        for (let i = 0; i <= segs; i += 1) {
          const th = -arcHalf + (2 * arcHalf * i) / segs;
          const x = Math.sin(th) * rOut;
          const y = Math.cos(th) * rOut;
          if (i === 0) shape.moveTo(x, y);
          else shape.lineTo(x, y);
        }
        for (let i = segs; i >= 0; i -= 1) {
          const th = -arcHalf + (2 * arcHalf * i) / segs;
          shape.lineTo(Math.sin(th) * rIn, Math.cos(th) * rIn);
        }
        shape.closePath();
        const geo = track(new THREE.ExtrudeGeometry(shape, {
          depth: height,
          bevelEnabled: true,
          bevelThickness: 0.0020,
          bevelSize: 0.0018,
          bevelSegments: 2,
          curveSegments: 12,
        }));
        geo.rotateX(-Math.PI * 0.5);
        geo.translate(0, 0, 0.015);
        geo.computeVertexNormals();
        return geo;
      };
      const createCurvedSeatRimGeo = (radius, arcHalf, yHeight) => {
        const pts = [];
        for (let i = 0; i <= 8; i += 1) {
          const th = -arcHalf + (2 * arcHalf * i) / 8;
          pts.push(new THREE.Vector3(Math.sin(th) * radius, yHeight, -Math.cos(th) * radius + 0.015));
        }
        return track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.0040, 8, false));
      };
      const osisSeatCushion = track(new THREE.CylinderGeometry(0.027, 0.023, 0.010, 18));
      const osisSeatRim = track(new THREE.TorusGeometry(0.027, 0.0036, 10, 26));
      osisSeatRim.rotateX(Math.PI * 0.5);
      const osisSeatCantilever = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.004, 0.004),
        new THREE.Vector3(0, -0.022, 0.028),
        new THREE.Vector3(0, -0.036, 0.072),
      ]), 14, 0.0044, 8, false));
      const osisSeatBackPanel = createCurvedSeatBackGeo(0.028, 1.02, 0.056, 0.0072);
      const osisSeatBackRim = createCurvedSeatRimGeo(0.028, 1.02, 0.059);
      const osisHostBackPanel = createCurvedSeatBackGeo(0.031, 1.08, 0.074, 0.0080);
      const osisHostBackRim = createCurvedSeatRimGeo(0.031, 1.08, 0.077);
      const osisHostCrownPearl = track(new THREE.SphereGeometry(0.0085, 12, 10));

      const osisFocalOuterPrism = makeNonIndexedOcta(0.048, 0.90, 1.38, 0.90);
      const osisFocalInnerPrism = makeNonIndexedOcta(0.029, 0.88, 1.35, 0.88);
      const osisFocalHeart = track(new THREE.SphereGeometry(0.016, 18, 14));
      const osisFocalRing = track(new THREE.TorusGeometry(0.068, 0.0045, 10, 40));

      const osisMainRing = track(new THREE.TorusGeometry(0.214, 0.0130, 18, 72));
      const osisCrystalHaloRing = track(new THREE.TorusGeometry(0.224, 0.0076, 14, 72));
      const osisSapphireInnerRing = track(new THREE.TorusGeometry(0.201, 0.0056, 12, 68));

      const osisSweepArc = createTaperedCurveGeo(new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.278, 0.044, 0.004),
        new THREE.Vector3(-0.140, 0.014, 0.046),
        new THREE.Vector3(0.000, 0.004, 0.062),
        new THREE.Vector3(0.140, 0.016, 0.042),
        new THREE.Vector3(0.246, 0.040, 0.008),
      ]), 40, 0.0032, 0.0102, 12);
      const osisSweepGlassArc = createTaperedCurveGeo(new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.268, 0.034, 0.008),
        new THREE.Vector3(-0.135, 0.004, 0.050),
        new THREE.Vector3(0.000, -0.006, 0.066),
        new THREE.Vector3(0.135, 0.006, 0.046),
        new THREE.Vector3(0.238, 0.030, 0.012),
      ]), 36, 0.0022, 0.0058, 10);
      const osisRearHarmonicArc = createTaperedCurveGeo(new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.214, 0.040, 0.000),
        new THREE.Vector3(-0.110, 0.022, -0.048),
        new THREE.Vector3(0.000, 0.016, -0.062),
        new THREE.Vector3(0.110, 0.022, -0.048),
        new THREE.Vector3(0.214, 0.040, 0.000),
      ]), 32, 0.0044, 0.0044, 10);

      const osisOrbitalNode = track(new THREE.SphereGeometry(0.024, 22, 18));
      const osisOrbitalNodeRing = track(new THREE.TorusGeometry(0.036, 0.0046, 10, 32));
      const osisOrbitalNodeCore = track(new THREE.SphereGeometry(0.009, 12, 10));

      honourMotifGeoCache = {
        mphysDegreeOuterSlab,
        mphysDegreePrismHalo,
        mphysDegreeBackCrystal,
        mphysDegreeSapphireMat,
        mphysDegreePearlSheet,
        mphysDegreeGoldFrame,
        mphysDegreeGoldFillet,
        mphysSidePrismFin,
        mphysCornerPearl,
        mphysCrownWingFacet,
        mphysSealHaloRing,
        mphysDegreeCornerClasp,
        mphysDegreeTopBar,
        mphysDegreeCrownGem,
        mphysDegreeCrownCollar,
        mphysHeaderRule,
        mphysTitleBar,
        mphysSubBar,
        mphysLineA,
        mphysLineB,
        mphysLineC,
        mphysSigRule,
        mphysSignatureCurve,
        mphysSealRosette,
        mphysSealBelt,
        mphysSealDisk,
        mphysBookLeaf,
        mphysBookSpine,
        mphysCrownBead,
        mphysRibbonTailLeft,
        mphysRibbonTailRight,
        efaBasePlinth,
        efaBaseHairline,
        efaPlinthDrum,
        efaDrumRing,
        efaFootPlaque,
        efaStem,
        efaKnopPearlRing,
        efaBowlOuter,
        efaInnerCup,
        efaBowlRim,
        efaRimCollar,
        efaWaistRing,
        efaCoreOrb,
        efaCrestRing,
        efaCrestPearl,
        efaHandle,
        summitUnderSlab,
        summitStep1,
        summitStep1Trim,
        summitStep2,
        summitStep2Trim,
        summitStep3,
        summitStep3Trim,
        summitStair1,
        summitStair2,
        summitStair3,
        summitInteriorGlow,
        summitSapphirePier,
        summitCrystalHall,
        summitHallSpandrel,
        summitSideMullion,
        summitColBase,
        summitColShaft,
        summitColNeck,
        summitColEchinus,
        summitColCap,
        summitArchitrave,
        summitFrieze,
        summitDentil,
        summitCornice,
        summitPedimentRoof,
        summitPedimentInner,
        summitRakingEave,
        summitRidgeBeam,
        summitAcroterion,
        summitCupolaBase,
        summitCupolaDrum,
        summitCupolaCol,
        summitCupolaDome,
        summitCupolaVault,
        summitCupolaRib,
        summitCupolaSpire,
        summitCupolaPearl,
        summitCrestBack,
        summitCrestBezel,
        summitCrestOuterRing,
        summitCrestFace,
        summitCrestLug,
        oupsLowerCrystalCollar,
        oupsLowerFillet,
        oupsCrownBand,
        oupsBandLowerRim,
        oupsBandUpperRim,
        oupsBandPearl,
        oupsPrimaryArchStrut,
        oupsSideArchStrut,
        oupsPrimaryLancet,
        oupsSideLancet,
        oupsPrimaryOrb,
        oupsSideOrb,
        oupsDiagDiamond,
        oupsDiagChevronStrut,
        oupsDiagBead,
        oupsWaveOuter,
        oupsWaveInner,
        oupsSweepArc,
        oupsOrb,
        oupsOrbHalo,
        oupsCoreCrystal,
        oupsCorePearl,
        oupsCoreRing,
        osisTableTopSlab,
        osisTableSapphireInlay,
        osisTablePearlRing,
        osisTableOuterBezel,
        osisTableUnderTrim,
        osisKeelPrism,
        osisKeelCollar,
        osisSeatCushion,
        osisSeatRim,
        osisSeatCantilever,
        osisSeatBackPanel,
        osisSeatBackRim,
        osisHostBackPanel,
        osisHostBackRim,
        osisHostCrownPearl,
        osisFocalOuterPrism,
        osisFocalInnerPrism,
        osisFocalHeart,
        osisFocalRing,
        osisMainRing,
        osisCrystalHaloRing,
        osisSapphireInnerRing,
        osisSweepArc,
        osisSweepGlassArc,
        osisRearHarmonicArc,
        osisOrbitalNode,
        osisOrbitalNodeRing,
        osisOrbitalNodeCore,
        ukqhackPlinth,
        ukqhackPlinthTrim,
        ukqhackPlaque,
        ukqhackFoot,
        ukqhackBelly,
        ukqhackGadroon,
        ukqhackStem,
        ukqhackStemRib,
        ukqhackMedallionBezel,
        ukqhackMedallionLip,
        ukqhackMedallionFace,
        ukqhackMedallionRing,
        ukqhackMedallionEmblemBlock,
        ukqhackMedallionEmblemBar,
        ukqhackKnopRing,
        ukqhackKnopCore,
        ukqhackKnopBead,
        ukqhackCollar,
        ukqhackBowlOuter,
        ukqhackWaistRing,
        ukqhackInnerCup,
        ukqhackBowlRim,
        ukqhackCoreOrb,
        fivesRimOuter,
        fivesMeanderOuter,
        fivesMeanderInner,
        fivesRimBead,
        fivesConcaveBevel,
        fivesInnerLipRing,
        fivesDishCore,
        fivesDishGlaze,
        fivesBackShell,
        fivesBackRing,
        fivesMedallionBezel,
        fivesMedallionRope,
        fivesMedallionDisc,
        fivesMedallionRing,
        fivesFleurCenter,
        fivesFleurSide,
        fivesFleurBase,
        fivesFleurBand,
        fivesPlaque,
        fivesPlaqueLineWide,
        fivesPlaqueLineShort,
        chaliceFoot,
        chaliceStem,
        chaliceBowlOuter,
        chaliceInnerCup,
        chaliceOrb,
        chaliceRim,
        chaliceHandle,
        laurelFoot,
        laurelPearl,
        laurelCrystalShell,
        laurelGem,
        laurelBough,
        laurelCollar,
        laurelFinial,
        spireFoot,
        spireOuter,
        spireInner,
        spireRing,
        spireBeacon,
        shieldFoot,
        shieldOuter,
        shieldInner,
        shieldBoss,
        shieldFlankRib,
        shieldCrownFinial,
      };
      return honourMotifGeoCache;
    }

    function buildHonourSculpture(motif, hMats) {
      const cache = getHonourMotifGeoCache();
      const root = new THREE.Group();
      root.scale.setScalar(0.92);

      if (motif === 'ukqhack26-trophy') {
        // 1. Rectangular bevelled obsidian-sapphire plinth with front brushed-gold plaque
        root.add(new THREE.Mesh(cache.ukqhackPlinth, hMats.opticalSapphireCore));

        const plinthTrim = new THREE.Mesh(cache.ukqhackPlinthTrim, hMats.brushedChampagneGold);
        plinthTrim.position.y = -0.396;
        root.add(plinthTrim);

        const plaque = new THREE.Mesh(cache.ukqhackPlaque, hMats.brushedChampagneGold);
        plaque.position.set(0, -0.3475, 0.125);
        root.add(plaque);

        // 2. Circular stepped foot & bulbous diagonally-gadrooned lower base
        root.add(new THREE.Mesh(cache.ukqhackFoot, hMats.brushedChampagneGold));
        root.add(new THREE.Mesh(cache.ukqhackBelly, hMats.opticalFrostedSatin));

        for (let i = 0; i < 18; i += 1) {
          const gadroon = new THREE.Mesh(cache.ukqhackGadroon, hMats.brushedChampagneGold);
          gadroon.rotation.y = (i / 18) * Math.PI * 2;
          root.add(gadroon);
        }

        // 3. Tapered concave trumpet stem & vertical relief ribs
        root.add(new THREE.Mesh(cache.ukqhackStem, hMats.opticalFrostedSatin));
        for (let i = 0; i < 8; i += 1) {
          const rib = new THREE.Mesh(cache.ukqhackStemRib, hMats.brushedChampagneGold);
          rib.rotation.y = (i / 8) * Math.PI * 2;
          root.add(rib);
        }

        // 4. Signature front circular NQCC medallion
        const medallion = new THREE.Group();
        medallion.position.set(0, -0.165, 0.106);
        medallion.rotation.x = -0.18;
        medallion.add(new THREE.Mesh(cache.ukqhackMedallionBezel, hMats.brushedChampagneGold));

        const medLip = new THREE.Mesh(cache.ukqhackMedallionLip, hMats.brushedChampagneGold);
        medLip.position.z = 0.011;
        medallion.add(medLip);

        const medFace = new THREE.Mesh(cache.ukqhackMedallionFace, hMats.iridescentPearlCore);
        medFace.position.z = 0.011;
        medallion.add(medFace);

        const medRing = new THREE.Mesh(cache.ukqhackMedallionRing, hMats.opticalSapphireCrystal);
        medRing.position.z = 0.0145;
        medallion.add(medRing);

        const embBlock = new THREE.Mesh(cache.ukqhackMedallionEmblemBlock, hMats.opticalSapphireCore);
        embBlock.position.set(-0.024, 0, 0.0155);
        medallion.add(embBlock);

        const embBarTop = new THREE.Mesh(cache.ukqhackMedallionEmblemBar, hMats.opticalSapphireCore);
        embBarTop.position.set(0.016, 0.007, 0.0155);
        medallion.add(embBarTop);

        const embBarBot = new THREE.Mesh(cache.ukqhackMedallionEmblemBar, hMats.opticalSapphireCore);
        embBarBot.position.set(0.016, -0.007, 0.0155);
        medallion.add(embBarBot);

        root.add(medallion);

        // 5. Ornate beaded upper knop & scalloped collar
        const knopBot = new THREE.Mesh(cache.ukqhackKnopRing, hMats.brushedChampagneGold);
        knopBot.position.y = 0.052;
        root.add(knopBot);

        const knopTop = new THREE.Mesh(cache.ukqhackKnopRing, hMats.brushedChampagneGold);
        knopTop.position.y = 0.090;
        knopTop.scale.setScalar(0.96);
        root.add(knopTop);

        const knopCore = new THREE.Mesh(cache.ukqhackKnopCore, hMats.opticalSapphireCore);
        knopCore.position.y = 0.071;
        root.add(knopCore);

        for (let i = 0; i < 16; i += 1) {
          const theta = (i / 16) * Math.PI * 2;
          const beadMat = i % 2 === 0 ? hMats.brushedChampagneGold : hMats.iridescentPearlCore;
          const bead = new THREE.Mesh(cache.ukqhackKnopBead, beadMat);
          bead.position.set(Math.cos(theta) * 0.074, 0.071, Math.sin(theta) * 0.074);
          root.add(bead);
        }

        root.add(new THREE.Mesh(cache.ukqhackCollar, hMats.brushedChampagneGold));

        // 6. Stepped lower calyx sub-bowl & wide handleless hemispherical cup bowl
        root.add(new THREE.Mesh(cache.ukqhackBowlOuter, hMats.opticalClearCrystal));

        const waistRing = new THREE.Mesh(cache.ukqhackWaistRing, hMats.brushedChampagneGold);
        waistRing.position.y = 0.184;
        root.add(waistRing);

        root.add(new THREE.Mesh(cache.ukqhackInnerCup, hMats.opticalSapphireCrystal));

        const bowlRim = new THREE.Mesh(cache.ukqhackBowlRim, hMats.brushedChampagneGold);
        bowlRim.position.y = 0.415;
        root.add(bowlRim);

        const coreOrb = new THREE.Mesh(cache.ukqhackCoreOrb, hMats.iridescentPearlCore);
        coreOrb.position.y = 0.285;
        root.add(coreOrb);
      } else if (motif === 'fives-u18-trophy') {
        // Levitating circular ceremonial plate (stand omitted; stylized optical glass, sapphire, pearl & brushed gold)
        const plateGroup = new THREE.Group();
        plateGroup.position.set(0, 0, 0);
        plateGroup.rotation.x = -0.04;
        root.add(plateGroup);

        plateGroup.add(new THREE.Mesh(cache.fivesRimOuter, hMats.brushedChampagneGold));

        // Stylized Greek-key meander cues around the outer brushed-gold rim
        for (let i = 0; i < 28; i += 1) {
          const theta = (i / 28) * Math.PI * 2;
          const rM = 0.304;
          const fret = new THREE.Group();
          fret.position.set(Math.cos(theta) * rM, Math.sin(theta) * rM, 0.012);
          fret.rotation.z = theta;
          const outerBar = new THREE.Mesh(cache.fivesMeanderOuter, hMats.brushedChampagneGold);
          outerBar.position.x = 0.004;
          fret.add(outerBar);
          const innerBar = new THREE.Mesh(cache.fivesMeanderInner, hMats.opticalFrostedSatin);
          innerBar.position.x = -0.005;
          fret.add(innerBar);
          plateGroup.add(fret);
        }

        // Inner beaded iridescent pearl border ring
        for (let i = 0; i < 44; i += 1) {
          const theta = (i / 44) * Math.PI * 2;
          const bead = new THREE.Mesh(cache.fivesRimBead, hMats.iridescentPearlCore);
          bead.position.set(Math.cos(theta) * 0.270, Math.sin(theta) * 0.270, 0.014);
          plateGroup.add(bead);
        }

        plateGroup.add(new THREE.Mesh(cache.fivesConcaveBevel, hMats.opticalClearCrystal));

        const innerLip = new THREE.Mesh(cache.fivesInnerLipRing, hMats.opticalFrostedSatin);
        innerLip.position.z = 0.001;
        plateGroup.add(innerLip);

        const dishCore = new THREE.Mesh(cache.fivesDishCore, hMats.opticalSapphireCrystal);
        dishCore.position.z = -0.004;
        plateGroup.add(dishCore);

        const dishGlaze = new THREE.Mesh(cache.fivesDishGlaze, hMats.opticalClearCrystal);
        dishGlaze.position.z = 0.006;
        plateGroup.add(dishGlaze);

        const backShell = new THREE.Mesh(cache.fivesBackShell, hMats.opticalSapphireCrystal);
        backShell.position.z = -0.006;
        plateGroup.add(backShell);

        const backRing = new THREE.Mesh(cache.fivesBackRing, hMats.brushedChampagneGold);
        backRing.position.z = -0.024;
        plateGroup.add(backRing);

        // Upper-center braided medallion & Fleur-de-lis crest
        const medGroup = new THREE.Group();
        medGroup.position.set(0, 0.088, 0.010);
        plateGroup.add(medGroup);

        medGroup.add(new THREE.Mesh(cache.fivesMedallionBezel, hMats.opticalFrostedSatin));
        for (let i = 0; i < 24; i += 1) {
          const theta = (i / 24) * Math.PI * 2;
          const rope = new THREE.Mesh(cache.fivesMedallionRope, hMats.brushedChampagneGold);
          rope.position.set(Math.cos(theta) * 0.068, Math.sin(theta) * 0.068, 0.005);
          rope.rotation.z = theta + 0.48;
          medGroup.add(rope);
        }

        const medDisc = new THREE.Mesh(cache.fivesMedallionDisc, hMats.opticalSapphireCore);
        medDisc.position.z = 0.002;
        medGroup.add(medDisc);

        const medInnerRing = new THREE.Mesh(cache.fivesMedallionRing, hMats.iridescentPearlCore);
        medInnerRing.position.z = 0.0065;
        medGroup.add(medInnerRing);

        const fleurCenter = new THREE.Mesh(cache.fivesFleurCenter, hMats.iridescentPearlCore);
        fleurCenter.position.z = 0.006;
        medGroup.add(fleurCenter);

        const fleurRight = new THREE.Mesh(cache.fivesFleurSide, hMats.iridescentPearlCore);
        fleurRight.position.z = 0.006;
        medGroup.add(fleurRight);

        const fleurLeft = new THREE.Mesh(cache.fivesFleurSide, hMats.iridescentPearlCore);
        fleurLeft.position.z = 0.006;
        fleurLeft.scale.x = -1;
        medGroup.add(fleurLeft);

        const fleurBase = new THREE.Mesh(cache.fivesFleurBase, hMats.iridescentPearlCore);
        fleurBase.position.z = 0.006;
        medGroup.add(fleurBase);

        const fleurBand = new THREE.Mesh(cache.fivesFleurBand, hMats.brushedChampagneGold);
        fleurBand.position.set(0, -0.013, 0.008);
        medGroup.add(fleurBand);

        // Lower-center streamlined award cartouche & subtle pearl inlay accents
        const plaqueGroup = new THREE.Group();
        plaqueGroup.position.set(0, -0.078, 0.008);
        plateGroup.add(plaqueGroup);

        plaqueGroup.add(new THREE.Mesh(cache.fivesPlaque, hMats.brushedChampagneGold));

        const line1 = new THREE.Mesh(cache.fivesPlaqueLineWide, hMats.iridescentPearlCore);
        line1.position.set(0, 0.008, 0.0075);
        plaqueGroup.add(line1);

        const line2 = new THREE.Mesh(cache.fivesPlaqueLineShort, hMats.iridescentPearlCore);
        line2.position.set(0, -0.008, 0.0075);
        plaqueGroup.add(line2);
      } else if (motif === 'laurel-gimbal') {
        root.add(new THREE.Mesh(cache.laurelPearl, hMats.iridescentPearlCore));
        root.add(new THREE.Mesh(cache.laurelCrystalShell, hMats.opticalClearCrystal));

        const boughR = new THREE.Mesh(cache.laurelBough, hMats.brushedChampagneGold);
        root.add(boughR);
        const boughL = new THREE.Mesh(cache.laurelBough, hMats.brushedChampagneGold);
        boughL.scale.x = -1;
        root.add(boughL);

        [
          [-0.27, 0.19, 0.07],
          [0.27, 0.19, -0.07],
          [-0.31, -0.02, 0.06],
          [0.31, -0.02, -0.06],
          [-0.20, -0.22, 0.04],
          [0.20, -0.22, -0.04],
        ].forEach((p) => {
          const gem = new THREE.Mesh(cache.laurelGem, hMats.opticalSapphireCrystal);
          gem.position.set(p[0], p[1], p[2]);
          root.add(gem);
        });

        const collar = new THREE.Mesh(cache.laurelCollar, hMats.brushedChampagneGold);
        collar.position.y = -0.295;
        root.add(collar);

        const finial = new THREE.Mesh(cache.laurelFinial, hMats.brushedChampagneGold);
        finial.position.y = 0.36;
        root.add(finial);

        const foot = new THREE.Mesh(cache.laurelFoot, hMats.brushedChampagneGold);
        foot.position.y = -0.365;
        root.add(foot);
      } else if (motif === 'keynote-spire') {
        const spireO = new THREE.Mesh(cache.spireOuter, hMats.opticalClearCrystal);
        spireO.position.y = -0.02;
        root.add(spireO);

        const spireI = new THREE.Mesh(cache.spireInner, hMats.opticalSapphireCore);
        spireI.position.y = -0.02;
        root.add(spireI);

        [
          { y: -0.18, s: 1.06, rx: Math.PI * 0.5 + 0.34, rz: 0.16 },
          { y: 0.02, s: 0.88, rx: Math.PI * 0.5 - 0.36, rz: -0.18 },
          { y: 0.20, s: 0.70, rx: Math.PI * 0.5 + 0.32, rz: 0.14 },
        ].forEach((cfg) => {
          const ring = new THREE.Mesh(cache.spireRing, hMats.brushedChampagneGold);
          ring.position.y = cfg.y;
          ring.scale.setScalar(cfg.s);
          ring.rotation.set(cfg.rx, 0.12, cfg.rz);
          root.add(ring);
        });

        const beacon = new THREE.Mesh(cache.spireBeacon, hMats.iridescentPearlCore);
        beacon.position.y = 0.38;
        root.add(beacon);

        const foot = new THREE.Mesh(cache.spireFoot, hMats.brushedChampagneGold);
        foot.position.y = -0.365;
        root.add(foot);
      } else if (motif === 'shield-monolith') {
        const outer = new THREE.Mesh(cache.shieldOuter, hMats.opticalClearCrystal);
        outer.position.y = 0.03;
        root.add(outer);

        const inner = new THREE.Mesh(cache.shieldInner, hMats.opticalSapphireCrystal);
        inner.position.y = 0.03;
        root.add(inner);

        const boss = new THREE.Mesh(cache.shieldBoss, hMats.iridescentPearlCore);
        boss.position.set(0, 0.05, 0.068);
        root.add(boss);

        const bossBack = new THREE.Mesh(cache.shieldBoss, hMats.iridescentPearlCore);
        bossBack.position.set(0, 0.05, -0.068);
        root.add(bossBack);

        const ribR = new THREE.Mesh(cache.shieldFlankRib, hMats.brushedChampagneGold);
        ribR.position.y = 0.02;
        root.add(ribR);

        const ribL = new THREE.Mesh(cache.shieldFlankRib, hMats.brushedChampagneGold);
        ribL.position.y = 0.02;
        ribL.scale.x = -1;
        root.add(ribL);

        const crown = new THREE.Mesh(cache.shieldCrownFinial, hMats.brushedChampagneGold);
        crown.position.y = 0.40;
        root.add(crown);

        const foot = new THREE.Mesh(cache.shieldFoot, hMats.brushedChampagneGold);
        foot.position.y = -0.365;
        root.add(foot);
      } else if (motif === 'oxford-mphys-scroll') {
        // Modern Ethereal Degree Diploma / Folio Tablet (multi-layered iridescent crystal + champagne-gold frame + 100% front/back seal & twin ribbons)
        root.add(new THREE.Mesh(cache.mphysDegreePrismHalo, hMats.etherealPrismBevel));
        root.add(new THREE.Mesh(cache.mphysDegreeOuterSlab, hMats.etherealIridescentCrystal));
        root.add(new THREE.Mesh(cache.mphysDegreeBackCrystal, hMats.iridescentOpalescentGlass));
        root.add(new THREE.Mesh(cache.mphysDegreeSapphireMat, hMats.opticalSapphireCore));
        root.add(new THREE.Mesh(cache.mphysDegreePearlSheet, hMats.etherealDegreeVellum));
        root.add(new THREE.Mesh(cache.mphysDegreeGoldFrame, hMats.brushedChampagneGold));

        // Flanking iridescent crystal prism fins
        [-1, 1].forEach((sideSign) => {
          const fin = new THREE.Mesh(cache.mphysSidePrismFin, hMats.iridescentOpalescentGlass);
          fin.position.set(sideSign * 0.234, 0, 0);
          root.add(fin);
        });

        // 4 architectural champagne-gold chamfered corner clasps + luminous pearl accents
        [
          { x: -0.194, y: 0.256, sx: -1, sy: 1 },
          { x: 0.194, y: 0.256, sx: 1, sy: 1 },
          { x: 0.194, y: -0.256, sx: 1, sy: -1 },
          { x: -0.194, y: -0.256, sx: -1, sy: -1 },
        ].forEach((cCfg) => {
          const clasp = new THREE.Mesh(cache.mphysDegreeCornerClasp, hMats.brushedChampagneGold);
          clasp.position.set(cCfg.x, cCfg.y, 0);
          clasp.scale.set(cCfg.sx, cCfg.sy, 1);
          root.add(clasp);

          const cPearl = new THREE.Mesh(cache.mphysCornerPearl, hMats.luminousPearlGlow);
          cPearl.position.set(cCfg.x + cCfg.sx * 0.016, cCfg.y + cCfg.sy * 0.016, 0);
          root.add(cPearl);
        });

        // Top crown bar, flanking opalescent wing facets & luminous sapphire apex jewel
        const topBar = new THREE.Mesh(cache.mphysDegreeTopBar, hMats.brushedChampagneGold);
        topBar.position.set(0, 0.286, 0);
        root.add(topBar);

        const crownCollar = new THREE.Mesh(cache.mphysDegreeCrownCollar, hMats.brushedChampagneGold);
        crownCollar.position.set(0, 0.296, 0);
        root.add(crownCollar);

        const crownGem = new THREE.Mesh(cache.mphysDegreeCrownGem, hMats.opticalSapphireCrystal);
        crownGem.position.set(0, 0.314, 0);
        root.add(crownGem);

        [-1, 1].forEach((sideSign) => {
          const wing = new THREE.Mesh(cache.mphysCrownWingFacet, hMats.iridescentOpalescentGlass);
          wing.position.set(sideSign * 0.044, 0.298, 0);
          wing.rotation.z = -sideSign * 0.28;
          root.add(wing);
        });

        // 100% symmetrical dual-sided diploma typography layout, centered Oxford wax seal rosette & twin satin-gold & sapphire ribbons
        [1, -1].forEach((faceSign) => {
          const face = new THREE.Group();
          if (faceSign < 0) face.rotation.y = Math.PI;
          root.add(face);

          const fillet = new THREE.Mesh(cache.mphysDegreeGoldFillet, hMats.brushedChampagneGold);
          fillet.position.z = 0.021;
          face.add(fillet);

          // Top Oxford crest book + 3 crown beads + flanking rules
          const headerGroup = new THREE.Group();
          headerGroup.position.set(0, 0.168, 0.023);
          face.add(headerGroup);

          headerGroup.add(new THREE.Mesh(cache.mphysBookSpine, hMats.brushedChampagneGold));
          [-1, 1].forEach((side) => {
            const leaf = new THREE.Mesh(cache.mphysBookLeaf, hMats.opticalSapphireCore);
            leaf.position.set(side * 0.0095, 0, 0.001);
            leaf.rotation.y = -side * 0.18;
            headerGroup.add(leaf);

            const rule = new THREE.Mesh(cache.mphysHeaderRule, hMats.brushedChampagneGold);
            rule.position.set(side * 0.066, 0, 0);
            headerGroup.add(rule);
          });
          [
            [-0.011, 0.017],
            [0.011, 0.017],
            [0, -0.019],
          ].forEach(([bx, by]) => {
            const bead = new THREE.Mesh(cache.mphysCrownBead, hMats.brushedChampagneGold);
            bead.position.set(bx, by, 0.0015);
            headerGroup.add(bead);
          });

          // Refined abstract diploma heading & citation bars
          const titleBar = new THREE.Mesh(cache.mphysTitleBar, hMats.brushedChampagneGold);
          titleBar.position.set(0, 0.114, 0.023);
          face.add(titleBar);

          const subBar = new THREE.Mesh(cache.mphysSubBar, hMats.opticalSapphireCore);
          subBar.position.set(0, 0.082, 0.023);
          face.add(subBar);

          const lineA = new THREE.Mesh(cache.mphysLineA, hMats.opticalSapphireCore);
          lineA.position.set(0, 0.044, 0.023);
          face.add(lineA);

          const lineB = new THREE.Mesh(cache.mphysLineB, hMats.opticalSapphireCore);
          lineB.position.set(0, 0.016, 0.023);
          face.add(lineB);

          const lineC = new THREE.Mesh(cache.mphysLineC, hMats.brushedChampagneGold);
          lineC.position.set(0, -0.012, 0.023);
          face.add(lineC);

          // Centered calligraphic signature flourish & baseline above the centered seal
          const sigWave = new THREE.Mesh(cache.mphysSignatureCurve, hMats.opticalSapphireCore);
          sigWave.position.set(0, -0.048, 0.0235);
          face.add(sigWave);

          const sigRule = new THREE.Mesh(cache.mphysSigRule, hMats.brushedChampagneGold);
          sigRule.position.set(0, -0.064, 0.023);
          face.add(sigRule);

          // Twin notched satin-gold & sapphire ribbon tails mounted identically on BOTH front (+Z) and back (-Z) faces
          const ribbonGold = new THREE.Mesh(cache.mphysRibbonTailLeft, hMats.brushedChampagneGold);
          ribbonGold.position.set(0, -0.136, 0.0275);
          face.add(ribbonGold);

          const ribbonSapphire = new THREE.Mesh(cache.mphysRibbonTailRight, hMats.opticalSapphireCore);
          ribbonSapphire.position.set(0, -0.136, 0.0260);
          face.add(ribbonSapphire);

          // Centered circular Oxford degree wax seal rosette on BOTH faces
          const sealGroup = new THREE.Group();
          sealGroup.position.set(0, -0.132, 0.032);
          face.add(sealGroup);

          const sealHalo = new THREE.Mesh(cache.mphysSealHaloRing, hMats.luminousPearlGlow);
          sealHalo.position.z = -0.001;
          sealGroup.add(sealHalo);

          sealGroup.add(new THREE.Mesh(cache.mphysSealRosette, hMats.brushedChampagneGold));
          const sealBelt = new THREE.Mesh(cache.mphysSealBelt, hMats.brushedChampagneGold);
          sealBelt.position.z = 0.0025;
          sealGroup.add(sealBelt);

          const sealDisk = new THREE.Mesh(cache.mphysSealDisk, hMats.opticalSapphireCore);
          sealDisk.position.z = 0.0020;
          sealGroup.add(sealDisk);

          const sealBookSpine = new THREE.Mesh(cache.mphysBookSpine, hMats.brushedChampagneGold);
          sealBookSpine.position.set(0, 0, 0.0065);
          sealGroup.add(sealBookSpine);

          [-1, 1].forEach((leafSide) => {
            const leaf = new THREE.Mesh(cache.mphysBookLeaf, hMats.luminousPearlGlow);
            leaf.position.set(leafSide * 0.0095, 0, 0.0072);
            leaf.rotation.y = -leafSide * 0.22;
            sealGroup.add(leaf);
          });

          [
            [-0.011, 0.017],
            [0.011, 0.017],
            [0, -0.019],
          ].forEach(([bx, by]) => {
            const bead = new THREE.Mesh(cache.mphysCrownBead, hMats.brushedChampagneGold);
            bead.position.set(bx, by, 0.0072);
            sealGroup.add(bead);
          });
        });
      } else if (motif === 'fives-efa-trophy') {
        // Levitating two-handled Eton Fives Association Cup (closer 1-to-1 silhouette from fives_efa_trophy_reference.png)
        root.add(new THREE.Mesh(cache.efaBasePlinth, hMats.opticalSapphireCore));

        const baseHairline = new THREE.Mesh(cache.efaBaseHairline, hMats.brushedChampagneGold);
        baseHairline.position.y = -0.352;
        root.add(baseHairline);

        const drum = new THREE.Mesh(cache.efaPlinthDrum, hMats.opticalFrostedSatin);
        drum.position.y = -0.270;
        root.add(drum);

        const drumBotRing = new THREE.Mesh(cache.efaDrumRing, hMats.brushedChampagneGold);
        drumBotRing.position.y = -0.314;
        root.add(drumBotRing);

        const drumTopRing = new THREE.Mesh(cache.efaDrumRing, hMats.brushedChampagneGold);
        drumTopRing.position.y = -0.226;
        root.add(drumTopRing);

        const footPlaque = new THREE.Mesh(cache.efaFootPlaque, hMats.brushedChampagneGold);
        footPlaque.position.set(0, -0.270, 0.126);
        root.add(footPlaque);

        root.add(new THREE.Mesh(cache.efaStem, hMats.brushedChampagneGold));

        const knopPearl = new THREE.Mesh(cache.efaKnopPearlRing, hMats.iridescentPearlCore);
        knopPearl.position.y = -0.116;
        root.add(knopPearl);

        root.add(new THREE.Mesh(cache.efaBowlOuter, hMats.opticalClearCrystal));
        root.add(new THREE.Mesh(cache.efaInnerCup, hMats.opticalSapphireCrystal));

        const rim = new THREE.Mesh(cache.efaBowlRim, hMats.brushedChampagneGold);
        rim.position.y = 0.338;
        root.add(rim);

        const rimCollar = new THREE.Mesh(cache.efaRimCollar, hMats.brushedChampagneGold);
        rimCollar.position.y = 0.314;
        root.add(rimCollar);

        const waistRing = new THREE.Mesh(cache.efaWaistRing, hMats.brushedChampagneGold);
        waistRing.position.y = 0.068;
        root.add(waistRing);

        const coreOrb = new THREE.Mesh(cache.efaCoreOrb, hMats.iridescentPearlCore);
        coreOrb.position.y = 0.176;
        root.add(coreOrb);

        [1, -1].forEach((sideSign) => {
          const crestRing = new THREE.Mesh(cache.efaCrestRing, hMats.brushedChampagneGold);
          crestRing.position.set(0, 0.176, sideSign * 0.152);
          root.add(crestRing);

          const crestPearl = new THREE.Mesh(cache.efaCrestPearl, hMats.iridescentPearlCore);
          crestPearl.position.set(0, 0.176, sideSign * 0.150);
          root.add(crestPearl);

          const handle = new THREE.Mesh(cache.efaHandle, hMats.brushedChampagneGold);
          if (sideSign < 0) handle.scale.x = -1;
          root.add(handle);
        });
      } else if (motif === 'oxford-summit-emblem') {
        // Grand Modern-Futurist Architectural Summit Convocation Hall With Formatted Summit Logo Crest (levitating)
        const underSlab = new THREE.Mesh(cache.summitUnderSlab, hMats.etherealPrismBevel);
        underSlab.position.y = -0.278;
        root.add(underSlab);

        const step1 = new THREE.Mesh(cache.summitStep1, hMats.opticalSapphireCore);
        step1.position.y = -0.255;
        root.add(step1);
        const step1Trim = new THREE.Mesh(cache.summitStep1Trim, hMats.brushedChampagneGold);
        step1Trim.position.y = -0.244;
        root.add(step1Trim);

        const step2 = new THREE.Mesh(cache.summitStep2, hMats.opticalFrostedSatin);
        step2.position.y = -0.232;
        root.add(step2);
        const step2Trim = new THREE.Mesh(cache.summitStep2Trim, hMats.brushedChampagneGold);
        step2Trim.position.y = -0.220;
        root.add(step2Trim);

        const step3 = new THREE.Mesh(cache.summitStep3, hMats.etherealIridescentCrystal);
        step3.position.y = -0.207;
        root.add(step3);
        const step3Trim = new THREE.Mesh(cache.summitStep3Trim, hMats.brushedChampagneGold);
        step3Trim.position.y = -0.194;
        root.add(step3Trim);

        // Ceremonial front & rear entry steps
        [1, -1].forEach((zSign) => {
          const st1 = new THREE.Mesh(cache.summitStair1, hMats.opticalSapphireCore);
          st1.position.set(0, -0.254, zSign * 0.184);
          root.add(st1);
          const st2 = new THREE.Mesh(cache.summitStair2, hMats.opticalFrostedSatin);
          st2.position.set(0, -0.232, zSign * 0.168);
          root.add(st2);
          const st3 = new THREE.Mesh(cache.summitStair3, hMats.brushedChampagneGold);
          st3.position.set(0, -0.208, zSign * 0.152);
          root.add(st3);
        });

        // Warm interior pearl illumination + sapphire structural corner piers + optical-crystal facade shell
        const interior = new THREE.Mesh(cache.summitInteriorGlow, hMats.luminousPearlGlow);
        interior.position.y = -0.044;
        root.add(interior);

        [
          [-0.172, -0.084],
          [0.172, -0.084],
          [-0.172, 0.084],
          [0.172, 0.084],
        ].forEach(([px, pz]) => {
          const pier = new THREE.Mesh(cache.summitSapphirePier, hMats.opticalSapphireCore);
          pier.position.set(px, -0.046, pz);
          root.add(pier);
        });

        const crystalHall = new THREE.Mesh(cache.summitCrystalHall, hMats.etherealIridescentCrystal);
        crystalHall.position.y = -0.046;
        root.add(crystalHall);

        [-0.176, -0.046, 0.088].forEach((sy) => {
          const spandrel = new THREE.Mesh(cache.summitHallSpandrel, hMats.brushedChampagneGold);
          spandrel.position.y = sy;
          root.add(spandrel);
        });

        [-1, 1].forEach((xSign) => {
          [-0.068, -0.022, 0.022, 0.068].forEach((mz) => {
            const mullion = new THREE.Mesh(cache.summitSideMullion, hMats.brushedChampagneGold);
            mullion.position.set(xSign * 0.195, -0.046, mz);
            root.add(mullion);
          });
        });

        // 18-column fluted brushed champagne-gold peristyle colonnade (wide central bays clear for facade crest)
        const colPositions = [];
        [-0.228, -0.174, -0.120, 0.120, 0.174, 0.228].forEach((cx) => {
          colPositions.push([cx, 0.132]);
          colPositions.push([cx, -0.132]);
        });
        [-0.066, 0, 0.066].forEach((cz) => {
          colPositions.push([-0.228, cz]);
          colPositions.push([0.228, cz]);
        });

        colPositions.forEach(([cx, cz]) => {
          const colGroup = new THREE.Group();
          colGroup.position.set(cx, 0, cz);
          root.add(colGroup);

          const cBase = new THREE.Mesh(cache.summitColBase, hMats.brushedChampagneGold);
          cBase.position.y = -0.182;
          colGroup.add(cBase);

          const cShaft = new THREE.Mesh(cache.summitColShaft, hMats.brushedChampagneGold);
          cShaft.position.y = -0.048;
          colGroup.add(cShaft);

          const cNeck = new THREE.Mesh(cache.summitColNeck, hMats.opticalSapphireCore);
          cNeck.position.y = 0.078;
          colGroup.add(cNeck);

          const cEchinus = new THREE.Mesh(cache.summitColEchinus, hMats.brushedChampagneGold);
          cEchinus.position.y = 0.084;
          colGroup.add(cEchinus);

          const cCap = new THREE.Mesh(cache.summitColCap, hMats.brushedChampagneGold);
          cCap.position.y = 0.097;
          colGroup.add(cCap);
        });

        // Entablature (architrave, sapphire frieze with gold dentils, projecting cornice)
        const architrave = new THREE.Mesh(cache.summitArchitrave, hMats.brushedChampagneGold);
        architrave.position.y = 0.112;
        root.add(architrave);

        const frieze = new THREE.Mesh(cache.summitFrieze, hMats.opticalSapphireCore);
        frieze.position.y = 0.132;
        root.add(frieze);

        [1, -1].forEach((zSign) => {
          for (let d = -5; d <= 5; d += 1) {
            const dentil = new THREE.Mesh(cache.summitDentil, hMats.brushedChampagneGold);
            dentil.position.set(d * 0.042, 0.132, zSign * 0.149);
            root.add(dentil);
          }
        });

        const cornice = new THREE.Mesh(cache.summitCornice, hMats.brushedChampagneGold);
        cornice.position.y = 0.152;
        root.add(cornice);

        // Pitched optical-sapphire pediment roof, opalescent tympanum, raking gold eaves & corner acroteria
        const pedRoof = new THREE.Mesh(cache.summitPedimentRoof, hMats.opticalSapphireCrystal);
        pedRoof.position.y = 0.160;
        root.add(pedRoof);

        const pedInner = new THREE.Mesh(cache.summitPedimentInner, hMats.iridescentOpalescentGlass);
        pedInner.position.y = 0.160;
        root.add(pedInner);

        const eaveAngle = Math.atan2(0.104, 0.262);
        [-1, 1].forEach((xSign) => {
          const eave = new THREE.Mesh(cache.summitRakingEave, hMats.brushedChampagneGold);
          eave.position.set(xSign * 0.131, 0.216, 0);
          eave.rotation.z = -xSign * eaveAngle;
          root.add(eave);

          [1, -1].forEach((zSign) => {
            const acro = new THREE.Mesh(cache.summitAcroterion, hMats.brushedChampagneGold);
            acro.position.set(xSign * 0.260, 0.172, zSign * 0.156);
            root.add(acro);
          });
        });

        const ridgeBeam = new THREE.Mesh(cache.summitRidgeBeam, hMats.brushedChampagneGold);
        ridgeBeam.position.y = 0.266;
        root.add(ridgeBeam);

        // Central Oxford ribbed cupola lantern & golden finial
        const cupola = new THREE.Group();
        cupola.position.y = 0.264;
        root.add(cupola);

        cupola.add(new THREE.Mesh(cache.summitCupolaBase, hMats.brushedChampagneGold));

        const cupDrum = new THREE.Mesh(cache.summitCupolaDrum, hMats.etherealIridescentCrystal);
        cupDrum.position.y = 0.025;
        cupola.add(cupDrum);

        for (let c = 0; c < 8; c += 1) {
          const th = (c / 8) * Math.PI * 2;
          const cCol = new THREE.Mesh(cache.summitCupolaCol, hMats.brushedChampagneGold);
          cCol.position.set(Math.cos(th) * 0.075, 0.025, Math.sin(th) * 0.075);
          cupola.add(cCol);
        }

        const cupDome = new THREE.Mesh(cache.summitCupolaDome, hMats.opticalSapphireCrystal);
        cupDome.position.y = 0.041;
        cupola.add(cupDome);

        const cupVault = new THREE.Mesh(cache.summitCupolaVault, hMats.luminousPearlGlow);
        cupVault.position.y = 0.041;
        cupola.add(cupVault);

        for (let r = 0; r < 8; r += 1) {
          const rib = new THREE.Mesh(cache.summitCupolaRib, hMats.brushedChampagneGold);
          rib.position.y = 0.041;
          rib.rotation.y = (r / 8) * Math.PI * 2;
          cupola.add(rib);
        }

        const cupSpire = new THREE.Mesh(cache.summitCupolaSpire, hMats.brushedChampagneGold);
        cupSpire.position.y = 0.100;
        cupola.add(cupSpire);

        const cupPearl = new THREE.Mesh(cache.summitCupolaPearl, hMats.luminousPearlGlow);
        cupPearl.position.y = 0.115;
        cupola.add(cupPearl);

        // Formatted Summit Logo architectural crest plaque mounted upright on BOTH front (+Z) and rear (-Z) portico bays
        [1, -1].forEach((faceSign) => {
          const crest = new THREE.Group();
          crest.position.set(0, -0.028, faceSign * 0.126);
          if (faceSign < 0) crest.rotation.y = Math.PI;
          root.add(crest);

          crest.add(new THREE.Mesh(cache.summitCrestBack, hMats.opticalSapphireCore));

          const crestFace = new THREE.Mesh(cache.summitCrestFace, hMats.summitCrestPlaque);
          crestFace.position.z = 0.009;
          crest.add(crestFace);

          const crestBezel = new THREE.Mesh(cache.summitCrestBezel, hMats.brushedChampagneGold);
          crestBezel.position.z = 0.006;
          crest.add(crestBezel);

          const crestOuter = new THREE.Mesh(cache.summitCrestOuterRing, hMats.etherealPrismBevel);
          crestOuter.position.z = 0.004;
          crest.add(crestOuter);

          [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5].forEach((ang) => {
            const lug = new THREE.Mesh(cache.summitCrestLug, hMats.brushedChampagneGold);
            lug.position.set(Math.cos(ang) * 0.118, Math.sin(ang) * 0.118, 0.006);
            lug.rotation.z = ang - Math.PI * 0.5;
            crest.add(lug);
          });
        });
      } else if (motif === 'oups-president-crest') {
        // Modern Brushed-Gold & Sapphire Presidential Crown / Sovereign Diadem (OUPS_secondary_graphic.png & OUPS Logo.png)
        const lowerCrystalCollar = new THREE.Mesh(cache.oupsLowerCrystalCollar, hMats.opticalClearCrystal);
        lowerCrystalCollar.position.y = -0.258;
        root.add(lowerCrystalCollar);

        const lowerFillet = new THREE.Mesh(cache.oupsLowerFillet, hMats.brushedChampagneGold);
        lowerFillet.position.y = -0.256;
        root.add(lowerFillet);

        root.add(new THREE.Mesh(cache.oupsCrownBand, hMats.opticalSapphireCore));

        const lowerRim = new THREE.Mesh(cache.oupsBandLowerRim, hMats.brushedChampagneGold);
        lowerRim.position.y = -0.232;
        root.add(lowerRim);

        const upperRim = new THREE.Mesh(cache.oupsBandUpperRim, hMats.brushedChampagneGold);
        upperRim.position.y = -0.124;
        root.add(upperRim);

        for (let i = 0; i < 24; i += 1) {
          const theta = (i / 24) * Math.PI * 2;
          const pearl = new THREE.Mesh(cache.oupsBandPearl, hMats.luminousPearlGlow);
          pearl.position.set(Math.cos(theta) * 0.200, -0.178, Math.sin(theta) * 0.200);
          root.add(pearl);
        }

        // 4 Cardinal Gothic-Oxford Arched Spires (0, 90, 180, 270 deg)
        [0, 1, 2, 3].forEach((idx) => {
          const isPrimary = idx % 2 === 0;
          const spireArm = new THREE.Group();
          spireArm.rotation.y = idx * Math.PI * 0.5;
          root.add(spireArm);

          const strutGeo = isPrimary ? cache.oupsPrimaryArchStrut : cache.oupsSideArchStrut;
          [-1, 1].forEach((side) => {
            const strut = new THREE.Mesh(strutGeo, hMats.brushedChampagneGold);
            if (side < 0) strut.scale.x = -1;
            spireArm.add(strut);
          });

          const lancet = new THREE.Mesh(
            isPrimary ? cache.oupsPrimaryLancet : cache.oupsSideLancet,
            isPrimary ? hMats.etherealIridescentCrystal : hMats.iridescentOpalescentGlass
          );
          lancet.position.set(0, isPrimary ? 0.055 : 0.022, isPrimary ? 0.184 : 0.186);
          lancet.rotation.x = -0.14;
          spireArm.add(lancet);

          const sovereignOrb = new THREE.Mesh(
            isPrimary ? cache.oupsPrimaryOrb : cache.oupsSideOrb,
            hMats.luminousPearlGlow
          );
          sovereignOrb.position.set(0, isPrimary ? 0.248 : 0.178, isPrimary ? 0.168 : 0.172);
          spireArm.add(sovereignOrb);
        });

        // 4 Intermediate Diagonal Fleur-Crystal Peaks (45, 135, 225, 315 deg)
        for (let d = 0; d < 4; d += 1) {
          const diagArm = new THREE.Group();
          diagArm.rotation.y = (d + 0.5) * Math.PI * 0.5;
          root.add(diagArm);

          [-1, 1].forEach((side) => {
            const chev = new THREE.Mesh(cache.oupsDiagChevronStrut, hMats.brushedChampagneGold);
            if (side < 0) chev.scale.x = -1;
            diagArm.add(chev);
          });

          const tipCrystal = new THREE.Mesh(cache.oupsDiagDiamond, hMats.opticalSapphireCrystal);
          tipCrystal.position.set(0, -0.008, 0.194);
          tipCrystal.rotation.x = -0.10;
          diagArm.add(tipCrystal);

          const diagBead = new THREE.Mesh(cache.oupsDiagBead, hMats.brushedChampagneGold);
          diagBead.position.set(0, 0.096, 0.190);
          diagArm.add(diagBead);
        }

        // Quantum wavefunction standing-wave crown filigree (OUPS_secondary_graphic.png Psi wave motif)
        root.add(new THREE.Mesh(cache.oupsWaveOuter, hMats.brushedChampagneGold));
        root.add(new THREE.Mesh(cache.oupsWaveInner, hMats.iridescentOpalescentGlass));

        // Iconic OUPS tapered orbital trajectory sweep & pearl node (OUPS Logo.png)
        root.add(new THREE.Mesh(cache.oupsSweepArc, hMats.brushedChampagneGold));

        const orb = new THREE.Mesh(cache.oupsOrb, hMats.luminousPearlGlow);
        orb.position.set(0.250, -0.024, 0.088);
        root.add(orb);

        const orbHalo = new THREE.Mesh(cache.oupsOrbHalo, hMats.brushedChampagneGold);
        orbHalo.position.set(0.250, -0.024, 0.088);
        orbHalo.rotation.set(0.55, 0.35, 0.25);
        root.add(orbHalo);

        // Suspended sovereign crystal core inside the crown
        const coreGroup = new THREE.Group();
        coreGroup.position.set(0, -0.005, 0);
        root.add(coreGroup);

        coreGroup.add(new THREE.Mesh(cache.oupsCoreCrystal, hMats.iridescentOpalescentGlass));
        coreGroup.add(new THREE.Mesh(cache.oupsCorePearl, hMats.luminousPearlGlow));

        const coreRing = new THREE.Mesh(cache.oupsCoreRing, hMats.brushedChampagneGold);
        coreRing.rotation.set(0.95, 0.28, -0.35);
        coreGroup.add(coreRing);
      } else if (motif === 'osis-panel-crest') {
        // Ethereal Liquid Glass & Brushed Champagne-Gold Panel Roundtable + OSIS Orbital Ring & Arc/Node Motif
        root.add(new THREE.Mesh(cache.osisTableTopSlab, hMats.etherealIridescentCrystal));

        const tableInlay = new THREE.Mesh(cache.osisTableSapphireInlay, hMats.opticalSapphireCore);
        tableInlay.position.y = -0.145;
        root.add(tableInlay);

        const tablePearlRing = new THREE.Mesh(cache.osisTablePearlRing, hMats.luminousPearlGlow);
        tablePearlRing.position.y = -0.142;
        root.add(tablePearlRing);

        const tableOuterBezel = new THREE.Mesh(cache.osisTableOuterBezel, hMats.brushedChampagneGold);
        tableOuterBezel.position.y = -0.156;
        root.add(tableOuterBezel);

        const tableUnderTrim = new THREE.Mesh(cache.osisTableUnderTrim, hMats.brushedChampagneGold);
        tableUnderTrim.position.y = -0.174;
        root.add(tableUnderTrim);

        root.add(new THREE.Mesh(cache.osisKeelPrism, hMats.etherealPrismBevel));

        const keelCollar = new THREE.Mesh(cache.osisKeelCollar, hMats.brushedChampagneGold);
        keelCollar.position.y = -0.214;
        root.add(keelCollar);

        // Poised open arc of 5 sculptural panel seats arranged around the rear semi-circle (center = Panel Host)
        const seatAngles = [-1.24, -0.62, 0, 0.62, 1.24];
        const seatRadius = 0.198;
        seatAngles.forEach((ang, idx) => {
          const isHost = idx === 2;
          const seatGroup = new THREE.Group();
          seatGroup.position.set(Math.sin(ang) * seatRadius, -0.146, -Math.cos(ang) * seatRadius);
          seatGroup.rotation.y = -ang;
          root.add(seatGroup);

          seatGroup.add(new THREE.Mesh(
            cache.osisSeatCushion,
            isHost ? hMats.luminousPearlGlow : hMats.opticalFrostedSatin
          ));
          seatGroup.add(new THREE.Mesh(cache.osisSeatRim, hMats.brushedChampagneGold));
          seatGroup.add(new THREE.Mesh(cache.osisSeatCantilever, hMats.brushedChampagneGold));

          const backMesh = new THREE.Mesh(
            isHost ? cache.osisHostBackPanel : cache.osisSeatBackPanel,
            isHost ? hMats.iridescentOpalescentGlass : (idx % 2 === 0 ? hMats.etherealIridescentCrystal : hMats.opticalSapphireCrystal)
          );
          seatGroup.add(backMesh);

          seatGroup.add(new THREE.Mesh(
            isHost ? cache.osisHostBackRim : cache.osisSeatBackRim,
            hMats.brushedChampagneGold
          ));

          if (isHost) {
            const hostPearl = new THREE.Mesh(cache.osisHostCrownPearl, hMats.luminousPearlGlow);
            hostPearl.position.set(0, 0.088, -0.016);
            seatGroup.add(hostPearl);
          }
        });

        // Focal innovation prism hovering above the roundtable center
        const focalGroup = new THREE.Group();
        focalGroup.position.set(0, -0.078, 0);
        root.add(focalGroup);
        focalGroup.add(new THREE.Mesh(cache.osisFocalOuterPrism, hMats.etherealIridescentCrystal));
        focalGroup.add(new THREE.Mesh(cache.osisFocalInnerPrism, hMats.opticalSapphireCrystal));
        focalGroup.add(new THREE.Mesh(cache.osisFocalHeart, hMats.luminousPearlGlow));
        const focalRing = new THREE.Mesh(cache.osisFocalRing, hMats.brushedChampagneGold);
        focalRing.rotation.set(1.02, 0.34, -0.28);
        focalGroup.add(focalRing);

        // OSIS Circular Orbital Ring (center y = +0.064, locking cleanly into roundtable at y = -0.150)
        const ringGroup = new THREE.Group();
        ringGroup.position.set(0, 0.064, 0);
        root.add(ringGroup);
        ringGroup.add(new THREE.Mesh(cache.osisMainRing, hMats.brushedChampagneGold));
        ringGroup.add(new THREE.Mesh(cache.osisCrystalHaloRing, hMats.etherealPrismBevel));
        ringGroup.add(new THREE.Mesh(cache.osisSapphireInnerRing, hMats.opticalSapphireCrystal));

        // Sweeping OSIS curved orbital trajectory line & poised right orbital node
        root.add(new THREE.Mesh(cache.osisSweepArc, hMats.brushedChampagneGold));
        root.add(new THREE.Mesh(cache.osisSweepGlassArc, hMats.iridescentOpalescentGlass));
        root.add(new THREE.Mesh(cache.osisRearHarmonicArc, hMats.etherealIridescentCrystal));

        const nodeGroup = new THREE.Group();
        nodeGroup.position.set(0.252, 0.041, 0.008);
        root.add(nodeGroup);
        nodeGroup.add(new THREE.Mesh(cache.osisOrbitalNode, hMats.luminousPearlGlow));
        const nodeRing = new THREE.Mesh(cache.osisOrbitalNodeRing, hMats.brushedChampagneGold);
        nodeRing.rotation.set(0.64, -0.38, 0.22);
        nodeGroup.add(nodeRing);
        const nodeCore = new THREE.Mesh(cache.osisOrbitalNodeCore, hMats.opticalSapphireCrystal);
        nodeCore.position.set(0.022, 0.024, 0.008);
        nodeGroup.add(nodeCore);
      } else {
        // Default: chalice-prism
        const stem = new THREE.Mesh(cache.chaliceStem, hMats.brushedChampagneGold);
        root.add(stem);

        const bowl = new THREE.Mesh(cache.chaliceBowlOuter, hMats.opticalClearCrystal);
        root.add(bowl);

        const cup = new THREE.Mesh(cache.chaliceInnerCup, hMats.opticalSapphireCrystal);
        root.add(cup);

        const orb = new THREE.Mesh(cache.chaliceOrb, hMats.iridescentPearlCore);
        orb.position.y = 0.25;
        root.add(orb);

        const rim = new THREE.Mesh(cache.chaliceRim, hMats.brushedChampagneGold);
        rim.position.y = 0.332;
        root.add(rim);

        const handleR = new THREE.Mesh(cache.chaliceHandle, hMats.brushedChampagneGold);
        root.add(handleR);

        const handleL = new THREE.Mesh(cache.chaliceHandle, hMats.brushedChampagneGold);
        handleL.scale.x = -1;
        root.add(handleL);

        const foot = new THREE.Mesh(cache.chaliceFoot, hMats.brushedChampagneGold);
        foot.position.y = -0.355;
        root.add(foot);
      }

      return root;
    }

    function createHonourSlot(slotIdx, hMats) {
      const sGeo = getSlotSharedGeos();

      const contactShadowMat = hMats.shelfContactShadow.clone();
      contactShadowMat.clippingPlanes = [];
      track(contactShadowMat);
      const contactShadow = new THREE.Mesh(sGeo.shadowPlane, contactShadowMat);
      contactShadow.rotation.order = 'YXZ';
      contactShadow.rotation.y = HONOURS_WING_ANGLE_RAD;
      contactShadow.rotation.x = -Math.PI * 0.5;
      contactShadow.renderOrder = -1;
      honoursWingGroup.add(contactShadow);

      const causticMat = createHonourShelfCausticMat(slotIdx * 1.25 + 0.4);
      const causticDisc = new THREE.Mesh(sGeo.causticPlane, causticMat);
      causticDisc.rotation.order = 'YXZ';
      causticDisc.rotation.y = HONOURS_WING_ANGLE_RAD;
      causticDisc.rotation.x = -Math.PI * 0.5;
      causticDisc.renderOrder = 0;
      honoursWingGroup.add(causticDisc);

      const root = new THREE.Group();
      root.rotation.y = HONOURS_WING_ANGLE_RAD;
      honoursWingGroup.add(root);

      const tiltGroup = new THREE.Group();
      root.add(tiltGroup);

      const hoverAura = createHonourHoverAuraMat();
      const hoverAuraMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(1.18, 1.18)), hoverAura.mat);
      hoverAuraMesh.position.set(0, 0.04, -0.14);
      hoverAuraMesh.visible = false;
      hoverAuraMesh.renderOrder = 1;
      tiltGroup.add(hoverAuraMesh);

      const motifGroup = new THREE.Group();
      tiltGroup.add(motifGroup);

      const motifNodes = {};
      HONOUR_MOTIF_KEYS.forEach((mKey) => {
        const node = buildHonourSculpture(mKey, hMats);
        node.visible = false;
        motifGroup.add(node);
        motifNodes[mKey] = node;
      });

      const col = new THREE.Mesh(
        sGeo.colliderCyl,
        track(new THREE.MeshBasicMaterial({ visible: false }))
      );
      col.userData = { kind: 'honour', station: 'honours', honourId: '', slotIdx };
      scene.add(col);
      colliders.push(col);

      return {
        slotIdx,
        active: false,
        entry: null,
        activeMotif: 'chalice-prism',
        root,
        tiltGroup,
        motifGroup,
        motifNodes,
        hoverAuraMesh,
        hoverAuraUniforms: hoverAura.uniforms,
        contactShadow,
        contactShadowMat,
        causticDisc,
        causticMat,
        collider: col,
        pos: new THREE.Vector3(),
        shelfPos: new THREE.Vector3(),
        labelAnchor: new THREE.Vector3(),
        baseLocalX: 0,
        nudgeX: 0,
        magnifyEnergy: 0,
        baseScale: 1.0,
        depthFade: 1.0,
        shadowFade: 1.0,
        labelAlpha: 1.0,
        shelfIndex: 0,
        slotInShelf: 0,
        countInShelf: 3,
        placardEl: null,
        boundHonourId: null,
      };
    }

    function createHonourTerraceLabelElement() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'work-terrace-label honour-terrace-label honour-terrace-label--trophy';

      const title = document.createElement('span');
      title.className = 'terrace-label-title';

      const yr = document.createElement('span');
      yr.className = 'terrace-label-year';

      btn.append(title, yr);
      btn.addEventListener('click', () => {
        const hid = btn.dataset.honourId;
        if (hid && typeof onOpenHonour === 'function') onOpenHonour(hid, btn);
      });
      btn.addEventListener('mouseenter', () => {
        const hid = btn.dataset.honourId;
        if (hid) {
          hoveredKey = `honour:${hid}`;
          syncLoop();
        }
      });
      btn.addEventListener('mouseleave', () => {
        const hid = btn.dataset.honourId;
        if (hid && hoveredKey === `honour:${hid}`) hoveredKey = null;
      });
      btn.addEventListener('focus', () => {
        const hid = btn.dataset.honourId;
        if (hid) {
          focusedHonourId = hid;
          if (isReduced()) renderOneFrame();
          else syncLoop();
        }
      });
      btn.addEventListener('blur', () => {
        const hid = btn.dataset.honourId;
        if (hid && focusedHonourId === hid) {
          focusedHonourId = null;
          if (isReduced()) renderOneFrame();
        }
      });
      return btn;
    }

    function bindHonourSlotToEntry(slot, entry) {
      slot.active = true;
      slot.entry = entry;
      const h = entry.honour;
      const motif = HONOUR_MOTIF_KEYS.includes(h.motif) ? h.motif : HONOUR_MOTIF_KEYS[entry.index % HONOUR_MOTIF_KEYS.length];
      if (slot.activeMotif !== motif || !slot.motifNodes[motif].visible) {
        HONOUR_MOTIF_KEYS.forEach((k) => {
          if (slot.motifNodes[k]) slot.motifNodes[k].visible = k === motif;
        });
        slot.activeMotif = motif;
      }

      slot.collider.userData.honourId = h.id;
      slot.root.visible = true;
      slot.contactShadow.visible = true;
      slot.causticDisc.visible = true;

      if (slot.placardEl && slot.boundHonourId !== h.id) {
        slot.boundHonourId = h.id;
        const el = slot.placardEl;
        el.dataset.honourId = h.id;
        el.setAttribute('aria-label', `Open preview for ${h.title}`);
        const titleEl = el.querySelector('.terrace-label-title');
        const yrEl = el.querySelector('.terrace-label-year');
        if (titleEl) titleEl.textContent = h.shortTitle || h.title || '';
        if (yrEl) yrEl.textContent = formatYearOnly(h.year, h.date);
      }
    }

    function clearHonourSlot(slot) {
      slot.active = false;
      slot.entry = null;
      slot.nudgeX = 0;
      slot.magnifyEnergy = 0;
      if (slot.hoverAuraMesh) slot.hoverAuraMesh.visible = false;
      if (slot.hoverAuraUniforms) slot.hoverAuraUniforms.uIntensity.value = 0;
      slot.root.visible = false;
      slot.contactShadow.visible = false;
      slot.causticDisc.visible = false;
      slot.collider.userData.honourId = '';
      if (slot.placardEl) {
        slot.placardEl.style.opacity = '0';
        slot.placardEl.style.pointerEvents = 'none';
        slot.placardEl.setAttribute('aria-hidden', 'true');
      }
    }

    function ensureHonourPool(hMats) {
      if (!honoursWingGroup) return;
      const needed = honourEntries.length;
      while (honourSlots.length < needed) {
        const slot = createHonourSlot(honourSlots.length, hMats);
        if (honoursPlacardsContainer) {
          slot.placardEl = createHonourTerraceLabelElement();
          honoursPlacardsContainer.appendChild(slot.placardEl);
        }
        honourSlots.push(slot);
      }
      for (let i = needed; i < honourSlots.length; i += 1) {
        clearHonourSlot(honourSlots[i]);
      }
    }

    function createCantileverTopCausticGeo(width, depth = HONOURS_SHELF_DEPTH) {
      const nx = 40;
      const nzTop = 4;
      const hw = width * 0.5;
      const zBack = -depth * 0.5;
      const positions = [];
      const uvs = [];
      const indices = [];

      for (let j = 0; j <= nzTop; j += 1) {
        const vj = j / nzTop;
        for (let i = 0; i <= nx; i += 1) {
          const ui = i / nx;
          const u = -1 + 2 * ui;
          const x = u * hw;
          const zF = cantileverFrontZ(u, depth) - 0.016;
          const z = zBack + (zF - zBack) * vj;
          positions.push(x, EXACT_HONOURS_SHELF_TOP_Y + 0.0008, z);
          uvs.push(ui, vj);
        }
      }
      const stride = nx + 1;
      for (let j = 0; j < nzTop; j += 1) {
        for (let i = 0; i < nx; i += 1) {
          const a = j * stride + i;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function buildHonoursTrophyShelf(hMats) {
      if (!honoursShelfRoot || honoursTrophyShelfGroup) return;
      const group = new THREE.Group();
      honoursTrophyShelfGroup = group;
      honoursShelfRoot.add(group);

      const initialW = 4.4;
      const slabMesh = new THREE.Mesh(
        createCantileverShelfGeo(initialW, HONOURS_SHELF_DEPTH),
        hMats.trophyShelfAlabaster
      );
      slabMesh.renderOrder = -3;
      group.add(slabMesh);

      const causticStreakMat = createHonoursShelfCausticStreakMat();
      const causticStreakMesh = new THREE.Mesh(
        createCantileverTopCausticGeo(initialW, HONOURS_SHELF_DEPTH),
        causticStreakMat
      );
      causticStreakMesh.renderOrder = -2;
      group.add(causticStreakMesh);

      const trimMesh = new THREE.Mesh(
        createCantileverTrimGeo(initialW, HONOURS_SHELF_DEPTH),
        hMats.trophyShelfGoldTrim
      );
      trimMesh.renderOrder = -1;
      group.add(trimMesh);

      // Subtle inlaid champagne-gold circular trophy seat rings flush with y = 0
      const coasterGeo = track(new THREE.RingGeometry(0.18, 0.194, 40));
      coasterGeo.rotateX(-Math.PI * 0.5);
      const coasterMat = hMats.trophyShelfGoldTrim.clone();
      coasterMat.transparent = true;
      coasterMat.opacity = 0.34;
      track(coasterMat);
      const coasters = [];
      for (let i = 0; i < 8; i += 1) {
        const cm = new THREE.Mesh(coasterGeo, coasterMat);
        cm.position.set(0, 0.0012, 0);
        cm.visible = false;
        cm.renderOrder = -1;
        group.add(cm);
        coasters.push(cm);
      }

      // Refined shelf-local neutral skylight, warm archival stone, and champagne gold accent lights
      const cyanLight = new THREE.PointLight(0xE4ECF5, 0.42, 4.6, 1.8);
      cyanLight.position.set(-initialW * 0.34, 0.36, 0.86);
      group.add(cyanLight);

      const purpleLight = new THREE.PointLight(0xF7E6C8, 0.45, 4.6, 1.8);
      purpleLight.position.set(initialW * 0.34, 0.34, 0.86);
      group.add(purpleLight);

      const goldKeyLight = new THREE.PointLight(0xFFE9BA, 0.90, 5.2, 1.6);
      goldKeyLight.position.set(0, 1.10, 0.96);
      group.add(goldKeyLight);

      honoursTrophyShelfState = {
        group,
        slabMesh,
        causticStreakMesh,
        trimMesh,
        coasters,
        coasterGeo,
        coasterMat,
        cyanLight,
        purpleLight,
        goldKeyLight,
        builtWidth: initialW,
      };
    }

    function rebuildHonoursTrophyShelfWidth(targetWidth) {
      if (!honoursTrophyShelfState || Math.abs(honoursTrophyShelfState.builtWidth - targetWidth) < 0.03) return;
      const st = honoursTrophyShelfState;
      st.builtWidth = targetWidth;

      if (st.slabMesh.geometry) st.slabMesh.geometry.dispose();
      st.slabMesh.geometry = createCantileverShelfGeo(targetWidth, HONOURS_SHELF_DEPTH);

      if (st.causticStreakMesh.geometry) st.causticStreakMesh.geometry.dispose();
      st.causticStreakMesh.geometry = createCantileverTopCausticGeo(targetWidth, HONOURS_SHELF_DEPTH);

      if (st.trimMesh.geometry) st.trimMesh.geometry.dispose();
      st.trimMesh.geometry = createCantileverTrimGeo(targetWidth, HONOURS_SHELF_DEPTH);

      if (st.cyanLight) st.cyanLight.position.x = -targetWidth * 0.34;
      if (st.purpleLight) st.purpleLight.position.x = targetWidth * 0.34;
    }

    function buildHonoursWing(hMats) {
      if (honoursWingGroup) return;
      const wingGroup = new THREE.Group();
      honoursWingGroup = wingGroup;
      scene.add(wingGroup);

      honoursShelfRoot = new THREE.Group();
      honoursShelfRoot.position.copy(placeOnLandmarkRay(0.815, 0.612, 1.38));
      honoursShelfRoot.rotation.y = HONOURS_WING_ANGLE_RAD;
      honoursShelfRoot.updateMatrixWorld(true);
      scene.add(honoursShelfRoot);

      buildHonoursTrophyShelf(hMats);
      ensureHonourPool(hMats);
      stationAnchors.honours = placeOnLandmarkRay(0.815, 0.486, 1.24);
    }

    /* ----------------------------------------------------------------------
       4. Upper Roof-Inset Recess (Contact): Frosted-Sapphire Glass & 18k Gold Emblems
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
      ctx.fillText('Direct correspondence', w * 0.5, 165);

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
      ctx.fillText('Aaditya Deshmukh — London', w * 0.5, 675);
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

    function getSoffitLedgeV(u) {
      const du = u - 0.708;
      return 0.174 - 0.975 * du + 0.12 * du * du;
    }

    function getSoffitCurvePoint(u, clearanceV = 0.033, depth = 0.64, labelDropV = 0.056) {
      const vSoffit = getSoffitLedgeV(u) - clearanceV;
      const mountDepth = Math.max(0.24, depth - 0.26);
      return {
        vSoffit,
        floatPos: placeOnLandmarkRay(u, vSoffit, depth),
        mountPos: placeOnLandmarkRay(u, vSoffit, mountDepth),
        labelPos: placeOnLandmarkRay(u, vSoffit + labelDropV, depth),
      };
    }

    function buildContactWing(mats) {
      const wingGroup = new THREE.Group();
      scene.add(wingGroup);

      // Mounted inside the recessed upper roof/ceiling inset above the right wing
      const uniformClearanceV = 0.033;
      const uniformDepth = 0.64;
      const defs = [
        { key: 'github', label: 'GitHub', u: 0.658, buildFn: buildGitHubEmblem },
        { key: 'linkedin', label: 'LinkedIn', u: 0.708, buildFn: buildLinkedInEmblem },
        { key: 'email', label: 'Email', u: 0.758, buildFn: buildEmailEmblem },
      ];

      defs.forEach((def, idx) => {
        const frac = defs.length > 1 ? idx / (defs.length - 1) : 0.5;
        const { floatPos, mountPos, labelPos } = getSoffitCurvePoint(def.u, uniformClearanceV, uniformDepth, 0.056);
        const soffitYaw = -0.14 + frac * 0.08;
        const soffitPitch = 0.08;

        // Vertical luminous warm gold-sapphire halo disc behind each roof-inset medallion
        const causticDisc = new THREE.Mesh(
          track(new THREE.PlaneGeometry(1.18, 1.18)),
          createCausticDiscMat(idx * 1.4, 'gold')
        );
        causticDisc.position.copy(mountPos);
        causticDisc.rotation.set(soffitPitch, soffitYaw, 0);
        wingGroup.add(causticDisc);

        // Delicate full-circle golden aura bezel around each roof-inset medallion
        const goldRingMat = track(new THREE.MeshBasicMaterial({
          color: 0xE5B95C,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
        }));
        const goldRingMesh = new THREE.Mesh(track(new THREE.RingGeometry(0.46, 0.488, 48)), goldRingMat);
        goldRingMesh.position.copy(mountPos);
        goldRingMesh.position.z += 0.015;
        goldRingMesh.rotation.set(soffitPitch, soffitYaw, 0);
        wingGroup.add(goldRingMesh);

        const pulseMat = track(new THREE.MeshBasicMaterial({
          color: 0xDFB460,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
        }));
        const pulseRing = new THREE.Mesh(track(new THREE.RingGeometry(0.48, 0.54, 40)), pulseMat);
        pulseRing.position.copy(mountPos);
        pulseRing.position.z += 0.02;
        pulseRing.rotation.set(soffitPitch, soffitYaw, 0);
        wingGroup.add(pulseRing);

        const root = new THREE.Group();
        root.position.copy(floatPos);
        root.rotation.set(soffitPitch, soffitYaw, 0);
        wingGroup.add(root);

        const emblemGroup = def.buildFn(mats);
        emblemGroup.scale.setScalar(0.68);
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
          shelfPos: mountPos.clone(),
          root,
          causticDisc,
          goldRingMesh,
          goldRingMat,
          emblemGroup,
          pulseRing,
          pulseMat,
          pulseTime: -1,
          collider: col,
          baseScale: 0.68,
          labelAnchor: labelPos,
          labelEl: null,
          hoverEnergy: 0,
          spinAngle: 0,
          spinVelY: 0,
        });
      });

      stationAnchors.contact = placeOnLandmarkRay(0.708, getSoffitLedgeV(0.708) + 0.056, 0.72);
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

    function getHonoursShelfSurfaceY() {
      return EXACT_HONOURS_SHELF_TOP_Y;
    }

    function computeHonoursShelfLayout(count, mobile, shelfSpan, slabWidth = 0, entries = null) {
      const hasSlab = slabWidth > 0;
      const maxUsable = hasSlab
        ? slabWidth * (mobile ? 0.89 : 0.87)
        : Math.max(0.60, shelfSpan - 2 * (mobile ? 0.10 : 0.16));
      const edgePad = mobile ? 0.10 : 0.16;
      const baseSpan = Math.max(0.60, shelfSpan - 2 * edgePad);
      const usableSpan = count >= 5 && hasSlab ? Math.max(baseSpan, maxUsable) : baseSpan;
      const usableHalf = usableSpan * 0.5;
      const offsets = [];
      let pitch = usableSpan;

      if (count === 1) {
        offsets.push(0);
      } else if (count === 2) {
        offsets.push(-usableHalf * 0.48, usableHalf * 0.48);
        pitch = usableSpan * 0.48;
      } else if (count === 3) {
        offsets.push(-usableHalf * 0.86, 0, usableHalf * 0.86);
        pitch = usableHalf * 0.86;
      } else if (count >= 4) {
        if (Array.isArray(entries) && entries.length === count) {
          const itemWeights = entries.map((e) => {
            const mult = HONOUR_MOTIF_SCALE_MULT[e?.honour?.motif] || 1.0;
            return 1 + (mult - 1.0) * 0.48;
          });
          const segWeights = [];
          let sumSegW = 0;
          for (let i = 0; i < count - 1; i += 1) {
            const segW = (itemWeights[i] + itemWeights[i + 1]) * 0.5;
            segWeights.push(segW);
            sumSegW += segW;
          }
          let acc = 0;
          offsets.push(-usableHalf);
          for (let i = 0; i < count - 1; i += 1) {
            acc += (segWeights[i] / Math.max(sumSegW, 1e-5)) * usableSpan;
            offsets.push(-usableHalf + acc);
          }
        } else {
          for (let i = 0; i < count; i += 1) {
            offsets.push(-usableHalf + (usableSpan * i) / (count - 1));
          }
        }
        pitch = usableSpan / (count - 1);
      }

      const minScale = mobile ? 0.45 : 0.56;
      const maxScale = honoursShelfFrame.rightScale || (mobile ? 0.72 : 0.96);
      const pitchDivisor = mobile ? 0.77 : 0.84;
      const itemScale = clamp(pitch / pitchDivisor, minScale, maxScale);
      return { offsets, pitch, itemScale, usableSpan, usableHalf };
    }

    function updateShelfLayout() {
      if (!THREE || (workEntries.length === 0 && honourEntries.length === 0 && contactStations.length === 0)) return;
      const mobile = isMobile();
      const aspect = viewW / Math.max(viewH, 1);
      const fov = getBaseFov();
      const vis = getOverviewVisibleU(aspect, fov);
      const visibleSpanU = Math.max(vis.uVisMax - vis.uVisMin, 0.35);
      const edgePadU = mobile ? 0.045 : Math.max(0.052, (76 / Math.max(viewW, 1)) * visibleSpanU);

      shelfState.maxShelf = computeMaxShelf(workEntries.length);
      shelfState.current = clamp(shelfState.current, 0, shelfState.maxShelf);
      shelfState.target = clamp(shelfState.target, 0, shelfState.maxShelf);

      // Left cantilevered shelf geometry (matching intellectual-space-backdrop.png)
      const uLeftStart = mobile ? 0.168 : clamp(Math.max(0.162, vis.uVisMin + edgePadU), 0.162, 0.210);
      const uLeftEnd = mobile ? 0.292 : 0.294;
      const leftScale = mobile ? 0.66 : clamp((uLeftEnd - uLeftStart) / 0.132, 0.80, 1.0);

      const vShelfLeft = 0.642 - (uLeftStart - 0.142) * 0.1506;
      const vShelfRight = 0.642 - (uLeftEnd - 0.142) * 0.1506;
      const pLeft = intersectOverviewRayWithWing(uLeftStart, vShelfLeft)
        .add(new THREE.Vector3(WING_NX * SHELF_WALL_OFFSET, 0, WING_NZ * SHELF_WALL_OFFSET));
      const pRight = intersectOverviewRayWithWing(uLeftEnd, vShelfRight)
        .add(new THREE.Vector3(WING_NX * SHELF_WALL_OFFSET, 0, WING_NZ * SHELF_WALL_OFFSET));

      const sLeft = (WORKS_HINGE_X - pLeft.x) * WING_TX + (Z_BACK - pLeft.z) * WING_TZ;
      const sRight = (WORKS_HINGE_X - pRight.x) * WING_TX + (Z_BACK - pRight.z) * WING_TZ;
      const sMid = (sLeft + sRight) * 0.5;
      const midY = (pLeft.y + pRight.y) * 0.5;

      const desktopHalfSpan = Math.max(1.38, Math.abs(sLeft - sRight) * 0.5);
      const halfSpanX = mobile ? 0.74 : desktopHalfSpan;
      const spanX = halfSpanX * 2;

      if (!shelfFrame.centerWorld) shelfFrame.centerWorld = new THREE.Vector3();
      shelfFrame.centerWorld.copy(wingPoint(sMid, midY)).add(new THREE.Vector3(WING_NX * SHELF_WALL_OFFSET, 0, WING_NZ * SHELF_WALL_OFFSET));
      shelfFrame.centerS = sMid;
      shelfFrame.halfSpanX = halfSpanX;
      shelfFrame.spanX = spanX;
      shelfFrame.leftScale = leftScale;
      shelfFrame.uStart = uLeftStart;
      shelfFrame.uEnd = uLeftEnd;
      shelfFrame.mobile = mobile;

      if (worksShelfRoot) {
        worksShelfRoot.position.copy(shelfFrame.centerWorld);
        worksShelfRoot.rotation.y = WORKS_WING_ANGLE_RAD;
        worksShelfRoot.updateMatrixWorld(true);
        const slabWidth = mobile ? spanX + 0.72 : spanX + 1.22;
        shelfFrame.slabWidth = slabWidth;
        shelfDecks.forEach((deck) => rebuildShelfDeckWidth(deck, slabWidth));
        updateFloorCutoutWidth(slabWidth);

        floorWorldY = worksShelfRoot.position.y + FLOOR_CUTOUT_LOCAL_Y;
        upperWorldY = worksShelfRoot.position.y + UPPER_ARCH_LOCAL_Y;
        if (floorClipPlane) floorClipPlane.set(new THREE.Vector3(0, 1, 0), -floorWorldY);
        if (upperArchClipPlane) upperArchClipPlane.set(new THREE.Vector3(0, -1, 0), upperWorldY);
        workSlots.forEach((slot) => {
          if (slot.causticMat && slot.causticMat.uniforms) {
            slot.causticMat.uniforms.uFloorY.value = floorWorldY;
            slot.causticMat.uniforms.uUpperY.value = upperWorldY;
          }
        });
      }

      // Overview positions for the first 3 chronological works (flush with Shelf 1 at rest)
      const overviewCount = Math.min(ITEMS_PER_SHELF, workEntries.length);
      const overviewOffsets = getShelfSlotOffsetsX(overviewCount);
      for (let i = 0; i < overviewCount; i += 1) {
        const entry = workEntries[i];
        if (!(entry.overviewShelfPos instanceof THREE.Vector3)) {
          entry.overviewShelfPos = new THREE.Vector3();
        }
        if (!(entry.overviewFloatPos instanceof THREE.Vector3)) {
          entry.overviewFloatPos = new THREE.Vector3();
        }
        const localX = overviewOffsets[i] !== undefined ? overviewOffsets[i] : 0;
        if (worksShelfRoot) {
          entry.overviewShelfPos.set(localX, 0.008, 0);
          worksShelfRoot.localToWorld(entry.overviewShelfPos);
          entry.overviewFloatPos.set(localX, SCULPTURE_REST_Y * leftScale + 0.01, 0);
          worksShelfRoot.localToWorld(entry.overviewFloatPos);
        } else {
          const frac = overviewCount > 1 ? i / (overviewCount - 1) : 0.5;
          const u = uLeftStart + (uLeftEnd - uLeftStart) * frac;
          const vShelf = 0.642 - (u - 0.142) * 0.1506;
          const wallPt = intersectOverviewRayWithWing(u, vShelf);
          entry.overviewShelfPos.copy(wallPt).add(new THREE.Vector3(WING_NX * SHELF_WALL_OFFSET, 0.008, WING_NZ * SHELF_WALL_OFFSET));
          entry.overviewFloatPos.copy(wallPt).add(new THREE.Vector3(WING_NX * SHELF_WALL_OFFSET, SCULPTURE_REST_Y * leftScale + 0.01, WING_NZ * SHELF_WALL_OFFSET));
        }
        entry.overviewScale = leftScale;
      }

      if (stationAnchors.works) {
        const midPt = intersectOverviewRayWithWing((uLeftStart + uLeftEnd) * 0.5, 0.475);
        stationAnchors.works.copy(midPt).add(new THREE.Vector3(WING_NX * 0.54, 0, WING_NZ * 0.54));
      }

      // Right cantilevered mansion trophy shelf: level 3D shelf in front of the cleaned right wing
      const uRightStart = mobile ? 0.728 : clamp(Math.min(0.728, vis.uVisMax - 0.156), 0.714, 0.734);
      const uRightEnd = mobile ? 0.892 : clamp(Math.min(0.896, vis.uVisMax - edgePadU), uRightStart + 0.115, 0.900);
      const uRightMid = (uRightStart + uRightEnd) * 0.5;
      const rightScale = mobile ? 0.72 : clamp((uRightEnd - uRightStart) / 0.160, 0.80, 0.96);

      const pRightEdgeL = placeOnLandmarkRay(uRightStart, 0.612, 1.38);
      const pRightEdgeR = placeOnLandmarkRay(uRightEnd, 0.612, 1.38);
      const rightMid = placeOnLandmarkRay(uRightMid, mobile ? 0.614 : 0.612, mobile ? 1.24 : 1.38);
      const rightHalfSpan = mobile ? 0.84 : Math.max(1.48, pRightEdgeL.distanceTo(pRightEdgeR) * 0.5);
      const rightSpan = rightHalfSpan * 2;
      const hSlabWidth = mobile ? rightSpan + 0.72 : rightSpan + 1.22;

      if (!honoursShelfFrame.centerWorld) honoursShelfFrame.centerWorld = new THREE.Vector3();
      honoursShelfFrame.centerWorld.copy(rightMid);
      honoursShelfFrame.halfSpanX = rightHalfSpan;
      honoursShelfFrame.spanX = rightSpan;
      honoursShelfFrame.slabWidth = hSlabWidth;
      honoursShelfFrame.slopeDeltaY = 0;
      honoursShelfFrame.slopeAngleZ = 0;
      honoursShelfFrame.rightScale = rightScale;
      honoursShelfFrame.uStart = uRightStart;
      honoursShelfFrame.uEnd = uRightEnd;
      honoursShelfFrame.mobile = mobile;

      const hLayout = computeHonoursShelfLayout(honourEntries.length, mobile, rightSpan, hSlabWidth, honourEntries);
      honoursShelfFrame.itemScale = hLayout.itemScale;
      honoursShelfFrame.pitch = hLayout.pitch;

      if (honoursShelfRoot) {
        honoursShelfRoot.position.copy(honoursShelfFrame.centerWorld);
        honoursShelfRoot.rotation.y = HONOURS_WING_ANGLE_RAD;
        honoursShelfRoot.updateMatrixWorld(true);
        rebuildHonoursTrophyShelfWidth(hSlabWidth);
      }

      if (stationAnchors.honours) {
        stationAnchors.honours.copy(placeOnLandmarkRay(uRightMid, 0.486, 1.24));
      }

      // Recessed upper roof/ceiling inset above the right wing: 3 Contact medallions along uniform soffit curve
      const uSoffitStart = mobile ? 0.594 : clamp(Math.min(0.658, vis.uVisMax - 0.198), 0.646, 0.662);
      const uSoffitEnd = mobile ? 0.674 : clamp(Math.min(0.758, vis.uVisMax - edgePadU - 0.056), uSoffitStart + 0.096, 0.762);
      const soffitScale = mobile ? 0.62 : clamp((uSoffitEnd - uSoffitStart) / 0.102, 0.74, 0.90);
      const uniformClearanceV = mobile ? 0.032 : 0.033;
      const soffitDepth = 0.64;
      const labelDropV = mobile ? 0.052 : 0.056;
      const nContact = contactStations.length;

      contactStations.forEach((cs, idx) => {
        const frac = nContact > 1 ? idx / (nContact - 1) : 0.5;
        const u = uSoffitStart + (uSoffitEnd - uSoffitStart) * frac;
        const { floatPos, mountPos, labelPos } = getSoffitCurvePoint(u, uniformClearanceV, soffitDepth, labelDropV);
        const soffitYaw = -0.14 + frac * 0.08;
        const soffitPitch = 0.08;

        cs.pos.copy(floatPos);
        cs.shelfPos.copy(mountPos);
        cs.labelAnchor.copy(labelPos);
        cs.baseScale = (mobile ? 0.65 : 0.67) * soffitScale;

        cs.root.position.copy(floatPos);
        cs.root.rotation.set(soffitPitch, soffitYaw, 0);
        if (cs.causticDisc) {
          cs.causticDisc.position.copy(mountPos);
          cs.causticDisc.rotation.set(soffitPitch, soffitYaw, 0);
          cs.causticDisc.scale.setScalar(soffitScale * 0.92);
        }
        if (cs.goldRingMesh) {
          cs.goldRingMesh.position.copy(mountPos);
          cs.goldRingMesh.position.z += 0.015;
          cs.goldRingMesh.rotation.set(soffitPitch, soffitYaw, 0);
          cs.goldRingMesh.scale.setScalar(soffitScale * 0.92);
        }
        if (cs.pulseRing) {
          cs.pulseRing.position.copy(mountPos);
          cs.pulseRing.position.z += 0.02;
          cs.pulseRing.rotation.set(soffitPitch, soffitYaw, 0);
        }
        if (cs.collider) {
          cs.collider.position.copy(floatPos);
        }
        if (cs.key === 'email') {
          if (envelopeState.restQuat) envelopeState.restQuat.copy(cs.root.quaternion);
          if (envelopeState.bottomAnchor) envelopeState.bottomAnchor.copy(floatPos);
        }
      });

      if (stationAnchors.contact) {
        const uContactMid = (uSoffitStart + uSoffitEnd) * 0.5;
        stationAnchors.contact.copy(placeOnLandmarkRay(uContactMid, getSoffitLedgeV(uContactMid) + 0.056, 0.72));
      }
      syncVirtualizedWorkSlots();
      syncSingleHonourShelf();
    }
    const tmpBackdropClampVec = { worldUp: null, fwd: null, right: null, trueUp: null, ray: null };
    function clampCameraToBackdrop(pos, target, fovDeg, aspect, margin = 0.975) {
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
      const maxHalfH = BG_H * 0.5 * margin;
      const maxHalfW = BG_W * 0.5 * margin;

      if (pos.z - Z_BACK < 2.2) {
        pos.z = Z_BACK + 2.2;
      }

      if (!tmpBackdropClampVec.worldUp) {
        tmpBackdropClampVec.worldUp = new THREE.Vector3(0, 1, 0);
        tmpBackdropClampVec.fwd = new THREE.Vector3();
        tmpBackdropClampVec.right = new THREE.Vector3();
        tmpBackdropClampVec.trueUp = new THREE.Vector3();
        tmpBackdropClampVec.ray = new THREE.Vector3();
      }
      const { worldUp, fwd, right, trueUp, ray } = tmpBackdropClampVec;

      function getFrustumBackdropBounds(p, t) {
        fwd.subVectors(t, p);
        if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
        else fwd.normalize();
        right.crossVectors(fwd, worldUp);
        if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
        else right.normalize();
        trueUp.crossVectors(right, fwd);

        let minHitX = Infinity;
        let maxHitX = -Infinity;
        let minHitY = Infinity;
        let maxHitY = -Infinity;

        for (let sx = -1; sx <= 1; sx += 2) {
          for (let sy = -1; sy <= 1; sy += 2) {
            ray
              .copy(fwd)
              .addScaledVector(right, sx * tanHalfFov * aspect)
              .addScaledVector(trueUp, sy * tanHalfFov);
            const denom = Math.min(ray.z, -0.05);
            const hitT = (Z_BACK - p.z) / denom;
            const hitX = p.x + ray.x * hitT;
            const hitY = p.y + ray.y * hitT;
            if (hitX < minHitX) minHitX = hitX;
            if (hitX > maxHitX) maxHitX = hitX;
            if (hitY < minHitY) minHitY = hitY;
            if (hitY > maxHitY) maxHitY = hitY;
          }
        }
        return { minHitX, maxHitX, minHitY, maxHitY };
      }

      for (let iter = 0; iter < 3; iter += 1) {
        const b = getFrustumBackdropBounds(pos, target);
        const spanW = Math.max(b.maxHitX - b.minHitX, 0.01);
        const spanH = Math.max(b.maxHitY - b.minHitY, 0.01);
        const scale = Math.min(1, (2 * maxHalfW) / spanW, (2 * maxHalfH) / spanH);
        if (scale >= 0.999) break;
        const vx = pos.x - target.x;
        const vy = pos.y - target.y;
        const vz = pos.z - target.z;
        pos.set(target.x + vx * scale, target.y + vy * scale, target.z + vz * scale);
        if (pos.z - Z_BACK < 2.2) {
          pos.z = Z_BACK + 2.2;
          break;
        }
      }

      const finalBounds = getFrustumBackdropBounds(pos, target);
      let shiftX = 0;
      if (finalBounds.minHitX < -maxHalfW && finalBounds.maxHitX > maxHalfW) {
        shiftX = -(finalBounds.minHitX + finalBounds.maxHitX) * 0.5;
      } else if (finalBounds.minHitX < -maxHalfW) {
        shiftX = -maxHalfW - finalBounds.minHitX;
      } else if (finalBounds.maxHitX > maxHalfW) {
        shiftX = maxHalfW - finalBounds.maxHitX;
      }

      let shiftY = 0;
      if (finalBounds.minHitY < -maxHalfH && finalBounds.maxHitY > maxHalfH) {
        shiftY = -(finalBounds.minHitY + finalBounds.maxHitY) * 0.5;
      } else if (finalBounds.minHitY < -maxHalfH) {
        shiftY = -maxHalfH - finalBounds.minHitY;
      } else if (finalBounds.maxHitY > maxHalfH) {
        shiftY = maxHalfH - finalBounds.maxHitY;
      }

      pos.x += shiftX;
      target.x += shiftX;
      pos.y += shiftY;
      target.y += shiftY;
    }

    const tmpWingClampVec = { worldUp: null, fwd: null, right: null, trueUp: null, ray: null };
    function clampCameraToLeftWing(pos, target, fovDeg, aspect, margin = 0.96) {
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
      const maxHalfH = WING_H * 0.5 * margin;
      const sMinBound = 0.22;
      const sMaxBound = WING_W - 0.22;
      const allowedSpanS = Math.max(0.5, sMaxBound - sMinBound);
      const safeProjHalfW = BG_W * 0.492;
      const safeProjHalfH = BG_H * 0.486;

      if (!tmpWingClampVec.worldUp) {
        tmpWingClampVec.worldUp = new THREE.Vector3(0, 1, 0);
        tmpWingClampVec.fwd = new THREE.Vector3();
        tmpWingClampVec.right = new THREE.Vector3();
        tmpWingClampVec.trueUp = new THREE.Vector3();
        tmpWingClampVec.ray = new THREE.Vector3();
      }
      const { worldUp, fwd, right, trueUp, ray } = tmpWingClampVec;

      function getFrustumWingBounds(p, t) {
        fwd.subVectors(t, p);
        if (fwd.lengthSq() < 1e-6) fwd.set(-WING_NX, 0, -WING_NZ);
        else fwd.normalize();
        right.crossVectors(fwd, worldUp);
        if (right.lengthSq() < 1e-6) right.set(WING_TX, 0, WING_TZ);
        else right.normalize();
        trueUp.crossVectors(right, fwd);

        let minS = Infinity;
        let maxS = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let minBackX = Infinity;
        let maxBackX = -Infinity;
        let minBackY = Infinity;
        let maxBackY = -Infinity;
        let maxTProj = 1;
        const planeNum = (WORKS_HINGE_X - p.x) * WING_NX + (Z_BACK - p.z) * WING_NZ;

        for (let sx = -1; sx <= 1; sx += 2) {
          for (let sy = -1; sy <= 1; sy += 2) {
            ray
              .copy(fwd)
              .addScaledVector(right, sx * tanHalfFov * aspect)
              .addScaledVector(trueUp, sy * tanHalfFov);
            const denom = Math.min(ray.x * WING_NX + ray.z * WING_NZ, -0.05);
            const hitT = planeNum / denom;
            const hx = p.x + ray.x * hitT;
            const hy = p.y + ray.y * hitT;
            const hz = p.z + ray.z * hitT;
            const s = (WORKS_HINGE_X - hx) * WING_TX + (Z_BACK - hz) * WING_TZ;
            if (s < minS) minS = s;
            if (s > maxS) maxS = s;
            if (hy < minY) minY = hy;
            if (hy > maxY) maxY = hy;

            const projRayZ = Math.min(hz - REF_CAM_Z, -0.05);
            const tProj = (Z_BACK - REF_CAM_Z) / projRayZ;
            if (tProj > maxTProj) maxTProj = tProj;
            const bx = REF_CAM_X + (hx - REF_CAM_X) * tProj;
            const by = REF_CAM_Y + (hy - REF_CAM_Y) * tProj;
            if (bx < minBackX) minBackX = bx;
            if (bx > maxBackX) maxBackX = bx;
            if (by < minBackY) minBackY = by;
            if (by > maxBackY) maxBackY = by;
          }
        }
        return { minS, maxS, minY, maxY, minBackX, maxBackX, minBackY, maxBackY, maxTProj };
      }

      for (let iter = 0; iter < 3; iter += 1) {
        const b = getFrustumWingBounds(pos, target);
        const spanS = Math.max(b.maxS - b.minS, 0.01);
        const spanH = Math.max(b.maxY - b.minY, 0.01);
        const spanBackW = Math.max(b.maxBackX - b.minBackX, 0.01);
        const spanBackH = Math.max(b.maxBackY - b.minBackY, 0.01);
        const scale = Math.min(
          1,
          allowedSpanS / spanS,
          (2 * maxHalfH) / spanH,
          (2 * safeProjHalfW) / spanBackW,
          (2 * safeProjHalfH) / spanBackH
        );
        if (scale >= 0.999) break;
        const vx = pos.x - target.x;
        const vy = pos.y - target.y;
        const vz = pos.z - target.z;
        const dist = Math.hypot(vx, vy, vz);
        if (dist * scale < 2.2) break;
        pos.set(target.x + vx * scale, target.y + vy * scale, target.z + vz * scale);
      }

      const finalBounds = getFrustumWingBounds(pos, target);
      let shiftS = 0;
      if (finalBounds.minS < sMinBound && finalBounds.maxS > sMaxBound) {
        shiftS = (sMinBound + sMaxBound) * 0.5 - (finalBounds.minS + finalBounds.maxS) * 0.5;
      } else if (finalBounds.minS < sMinBound) {
        shiftS = sMinBound - finalBounds.minS;
      } else if (finalBounds.maxS > sMaxBound) {
        shiftS = sMaxBound - finalBounds.maxS;
      }

      let shiftY = 0;
      if (finalBounds.minY < -maxHalfH && finalBounds.maxY > maxHalfH) {
        shiftY = -(finalBounds.minY + finalBounds.maxY) * 0.5;
      } else if (finalBounds.minY < -maxHalfH) {
        shiftY = -maxHalfH - finalBounds.minY;
      } else if (finalBounds.maxY > maxHalfH) {
        shiftY = maxHalfH - finalBounds.maxY;
      }

      // Also prevent leftWingMat projected backdrop UVs from saturating along top/bottom edge during vertical pan
      const invT = 1 / Math.max(finalBounds.maxTProj, 1);
      if (finalBounds.maxBackY > safeProjHalfH && finalBounds.minBackY < -safeProjHalfH) {
        shiftY = -((finalBounds.minBackY + finalBounds.maxBackY) * 0.5) * invT;
      } else if (finalBounds.minBackY + shiftY * finalBounds.maxTProj < -safeProjHalfH) {
        shiftY = (-safeProjHalfH - finalBounds.minBackY) * invT;
      } else if (finalBounds.maxBackY + shiftY * finalBounds.maxTProj > safeProjHalfH) {
        shiftY = (safeProjHalfH - finalBounds.maxBackY) * invT;
      }

      pos.x -= shiftS * WING_TX;
      target.x -= shiftS * WING_TX;
      pos.z -= shiftS * WING_TZ;
      target.z -= shiftS * WING_TZ;
      pos.y += shiftY;
      target.y += shiftY;
    }

    function syncResetViewButton() {
      const canShow =
        viewInspect.isModified &&
        active &&
        !suspended &&
        !modalPaused &&
        !isPreviewBlocking() &&
        !(currentStation === 'contact' && envelopeState.targetOpen) &&
        camState.flightT >= 0.85;
      if (resetViewBtnEl) {
        if (canShow) {
          resetViewBtnEl.hidden = false;
          resetViewBtnEl.classList.add('is-visible');
        } else {
          resetViewBtnEl.classList.remove('is-visible');
          resetViewBtnEl.hidden = true;
        }
      }
    }

    function resetView(instant = false) {
      const wasModified =
        viewInspect.isModified ||
        viewInspect.zoom > 1.005 ||
        viewInspect.targetZoom > 1.005 ||
        Math.hypot(viewInspect.panX, viewInspect.panY) > 0.005 ||
        Math.hypot(viewInspect.targetPanX, viewInspect.targetPanY) > 0.005;
      viewInspect.targetZoom = 1.0;
      viewInspect.targetPanX = 0;
      viewInspect.targetPanY = 0;
      if (instant || isReduced()) {
        viewInspect.zoom = 1.0;
        viewInspect.panX = 0;
        viewInspect.panY = 0;
        viewInspect.isModified = false;
        syncResetViewButton();
        if (typeof onViewStateChange === 'function' && wasModified) {
          onViewStateChange(getViewState());
        }
        if (initialized && active && !suspended && !instant) {
          renderOneFrame();
        }
      } else if (wasModified) {
        syncLoop();
      }
    }

    function getViewState() {
      return {
        zoomFactor: Number(viewInspect.zoom.toFixed(3)),
        targetZoom: Number(viewInspect.targetZoom.toFixed(3)),
        panX: Number(viewInspect.panX.toFixed(3)),
        panY: Number(viewInspect.panY.toFixed(3)),
        isViewModified: viewInspect.isModified,
      };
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
        const center = shelfFrame.centerWorld
          ? shelfFrame.centerWorld
          : wingPoint(4.25, -1.41).add(new THREE.Vector3(WING_NX * SHELF_WALL_OFFSET, 0, WING_NZ * SHELF_WALL_OFFSET));
        const centerS = shelfFrame.centerS || 4.25;
        const spanX = shelfFrame.spanX || (mobile ? 1.56 : 3.56);

        if (mobile) {
          let worksDist = clamp((spanX + 0.92) / (2 * tanHalfFov * Math.max(aspect, 0.36)) + 0.25, 4.75, 5.85);
          const maxWingDist = Math.max(4.4, (Math.min(centerS, 10.1 - centerS)) / Math.max(tanHalfFov * aspect, 0.18));
          worksDist = Math.min(worksDist, maxWingDist);
          target = new THREE.Vector3(center.x, center.y + 0.16, center.z);
          pos = new THREE.Vector3(
            center.x + WING_NX * worksDist,
            center.y + 0.36,
            center.z + WING_NZ * worksDist
          );
        } else {
          let worksDist = clamp((spanX + 2.55) / (2 * tanHalfFov * Math.max(aspect, 0.85)) + 0.50, 5.4, 6.4);
          const maxDistForWing = Math.max(4.4, Math.min(9.10 - centerS, centerS - 0.15) / Math.max(tanHalfFov * aspect, 0.2));
          worksDist = Math.min(worksDist, maxDistForWing);
          target = new THREE.Vector3(center.x, center.y + 0.46, center.z);
          pos = new THREE.Vector3(
            center.x + WING_NX * worksDist,
            center.y + 0.72,
            center.z + WING_NZ * worksDist
          );
        }
        return { pos, target };
      } else if (station === 'about') {
        const starAnchor = starGroup ? starGroup.position : placeOnLandmarkRay(0.630, 0.546, 1.55);
        if (mobile) {
          pos = new THREE.Vector3(starAnchor.x, starAnchor.y - 0.80, -2.55);
          target = new THREE.Vector3(starAnchor.x, starAnchor.y - 1.32, starAnchor.z);
        } else {
          // Offset target right of star so the star sits crisply on the left half over the circular dais
          pos = new THREE.Vector3(starAnchor.x + 0.72, starAnchor.y + 0.04, -4.75);
          target = new THREE.Vector3(starAnchor.x + 1.38, starAnchor.y - 0.06, starAnchor.z);
        }
      } else if (station === 'honours') {
        const center = honoursShelfFrame.centerWorld
          ? honoursShelfFrame.centerWorld
          : placeOnLandmarkRay(0.810, 0.612, 1.38);
        const spanX = honoursShelfFrame.spanX || (mobile ? 1.68 : 3.40);
        if (mobile) {
          const camYaw = -0.30;
          const camNx = Math.sin(camYaw);
          const camNz = Math.cos(camYaw);
          const honoursDist = clamp((spanX + 1.40) / (2 * tanHalfFov * Math.max(aspect, 0.36)) + 0.45, 7.0, 8.2);
          target = new THREE.Vector3(center.x + 0.04, center.y + 0.14, center.z);
          pos = new THREE.Vector3(
            target.x + camNx * honoursDist,
            target.y + 0.92,
            target.z + camNz * honoursDist
          );
        } else {
          const camYaw = -0.275;
          const camNx = Math.sin(camYaw);
          const camNz = Math.cos(camYaw);
          const honoursDist = clamp((spanX + 2.45) / (2 * tanHalfFov * Math.max(aspect, 0.85)) + 0.45, 5.45, 6.35);
          target = new THREE.Vector3(center.x + 0.16, center.y + 0.24, center.z);
          pos = new THREE.Vector3(
            target.x + camNx * honoursDist,
            target.y + 0.66,
            target.z + camNz * honoursDist
          );
        }
      } else if (station === 'contact') {
        let centerX = 4.45;
        let centerY = 4.65;
        let spanX = 2.55;
        if (contactStations.length > 0) {
          let minX = Infinity;
          let maxX = -Infinity;
          let sumY = 0;
          contactStations.forEach((cs) => {
            minX = Math.min(minX, cs.pos.x);
            maxX = Math.max(maxX, cs.pos.x);
            sumY += cs.pos.y;
          });
          centerX = (minX + maxX) * 0.5;
          centerY = sumY / contactStations.length;
          spanX = Math.max(2.3, maxX - minX);
        }
        if (mobile) {
          const contactDz = clamp((spanX + 1.15) / (2 * tanHalfFov * Math.max(aspect, 0.35)) + 0.95, 8.6, 10.4);
          pos = new THREE.Vector3(centerX, centerY - 0.42, Z_BACK + contactDz);
          target = new THREE.Vector3(centerX, centerY - 0.48, -11.2);
        } else {
          const contactDz = clamp((spanX + 2.25) / (2 * tanHalfFov * Math.max(aspect, 0.75)) + 1.05, 5.9, 7.3);
          pos = new THREE.Vector3(centerX, centerY - 0.36, Z_BACK + contactDz);
          target = new THREE.Vector3(centerX + 0.02, centerY - 0.40, -11.2);
        }
      } else {
        // Overview
        if (mobile) {
          const dOv = (BG_H * 0.96) / (2 * tanHalfFov);
          const cx = (0.578 - 0.5) * BG_W;
          const cy = (0.5 - 0.535) * BG_H;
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
        if (next) {
          emailCs.spinAngle = Math.atan2(Math.sin(emailCs.spinAngle || 0), Math.cos(emailCs.spinAngle || 0));
          emailCs.spinVelY = 0;
          emailCs.pulseTime = 0;
        }
        if (emailCs.labelEl) emailCs.labelEl.classList.toggle('is-active', next);
      }
      if (next) {
        resetView(true);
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
      const valid = ['overview', 'works', 'about', 'honours', 'contact'].includes(station) ? station : 'overview';
      const changed = valid !== currentStation;
      const prevStation = currentStation;
      previousStation = prevStation;
      currentStation = valid;
      if (changed) {
        hoveredKey = null;
        focusedHonourId = null;
        if (motifDrag.active) {
          finishMotifDrag(null, true);
        }
        resetView(instant);
      }

      if (valid !== 'contact' && envelopeState.targetOpen) {
        setEmailEnvelopeOpen(false);
      }
      if (valid !== 'works' && valid !== 'honours' && (workPreviewState.targetOpen || workPreviewState.activeWorkId)) {
        closeWorkPreview(true);
      } else if (
        (valid === 'works' && workPreviewState.activeKind === 'honour') ||
        (valid === 'honours' && workPreviewState.activeKind === 'work')
      ) {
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

      if (valid === 'works') {
        if (instant || isReduced()) worksViewWeight = 1;
      } else {
        if (valid === 'overview') {
          shelfState.target = 0;
          if (instant || isReduced()) shelfState.current = 0;
        }
        if (instant || isReduced()) worksViewWeight = 0;
      }

      if (valid === 'honours') {
        if (instant || isReduced()) honoursViewWeight = 1;
      } else {
        if (instant || isReduced()) honoursViewWeight = 0;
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
          } else if (valid !== 'works' && (camState.fromPos.x < -2.6 && camState.fromPos.z < -4.5) && changed) {
            // Safely un-turn out into central sanctuary before turning toward non-Works stations
            camState.useKnightMove = true;
            camState.flightDuration = 1.25;
            camState.cp1Pos.set(
              THREE.MathUtils.lerp(camState.fromPos.x, 0, 0.45),
              THREE.MathUtils.lerp(camState.fromPos.y, 0.1, 0.45),
              THREE.MathUtils.lerp(camState.fromPos.z, 2.0, 0.55)
            );
            camState.cp2Pos.set(
              THREE.MathUtils.lerp(0, preset.pos.x, 0.55),
              preset.pos.y + 0.1,
              THREE.MathUtils.lerp(2.0, preset.pos.z, 0.65)
            );
            camState.cp1Target.set(THREE.MathUtils.lerp(camState.fromTarget.x, 0, 0.45), 0, Z_BACK);
            camState.cp2Target.set(THREE.MathUtils.lerp(0, preset.target.x, 0.65), preset.target.y, preset.target.z);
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
      updateYearMarkerUI();
    }

    function updateYearMarkerUI() {
      const total = workEntries.length;
      if (total === 0) {
        activeYearDisplay = '';
        activeShelfStepText = '0 / 0';
        if (yearValueEl) yearValueEl.textContent = '';
        if (shelfStepEl) shelfStepEl.textContent = activeShelfStepText;
        if (depthFillEl) depthFillEl.style.transform = 'scaleX(0)';
        if (prevBtnEl) prevBtnEl.disabled = true;
        if (nextBtnEl) nextBtnEl.disabled = true;
        if (mobileCounterEl) mobileCounterEl.textContent = activeShelfStepText;
        return;
      }

      const totalShelves = getShelfCount(total);
      const activeShelf = clamp(Math.round(shelfState.current), 0, totalShelves - 1);
      const itemIndices = getShelfItemIndices(activeShelf, total);
      const years = [];
      itemIndices.forEach((idx) => {
        const y = formatYearOnly(workEntries[idx].work.year, workEntries[idx].work.date);
        if (y && !years.includes(y)) years.push(y);
      });

      let labelText = '2026';
      if (years.length === 1) {
        labelText = years[0];
      } else if (years.length > 1) {
        labelText = `${years[0]} – ${years[years.length - 1]}`;
      }

      const stepText = `${activeShelf + 1} / ${totalShelves}`;
      activeYearDisplay = labelText;
      activeShelfStepText = stepText;

      if (yearValueEl && yearValueEl.textContent !== labelText) {
        yearValueEl.textContent = labelText;
      }
      if (shelfStepEl && shelfStepEl.textContent !== stepText) {
        shelfStepEl.textContent = stepText;
      }
      if (depthFillEl) {
        const pct = totalShelves > 1
          ? clamp01((shelfState.current + 1) / totalShelves)
          : 1;
        depthFillEl.style.transform = `scaleX(${Math.max(0.08, pct).toFixed(3)})`;
      }
      if (prevBtnEl) prevBtnEl.disabled = shelfState.target <= 0.05;
      if (nextBtnEl) nextBtnEl.disabled = shelfState.target >= shelfState.maxShelf - 0.05;
      if (mobileCounterEl) {
        mobileCounterEl.textContent = stepText;
      }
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

    let tmpOverlayVec = null;
    function setOverlayStyles(el, op, pe, tf) {
      if (el._cachedOp !== op) {
        el.style.opacity = op;
        el._cachedOp = op;
      }
      if (el._cachedPe !== pe) {
        el.style.pointerEvents = pe;
        el._cachedPe = pe;
      }
      if (tf !== undefined && el._cachedTf !== tf) {
        el.style.transform = tf;
        el._cachedTf = tf;
      }
    }

    function updateProjectedOverlays() {
      if (!initialized || !camera) return;
      if (!tmpOverlayVec) tmpOverlayVec = new THREE.Vector3();
      const tmp = tmpOverlayVec;
      const mobile = isMobile();

      // Overview floating station pills
      const inspectBlend = clamp01(Math.max(
        (viewInspect.zoom - 1.01) / 0.14,
        Math.hypot(viewInspect.panX, viewInspect.panY) / 0.25
      ));
      const showStations = currentStation === 'overview' && active && !modalPaused;
      const mobileSlots = {
        works: { x: viewW * 0.21, y: viewH * 0.46 },
        about: { x: viewW * 0.52, y: viewH * 0.35 },
        honours: { x: viewW * 0.78, y: viewH * 0.56 },
        contact: { x: viewW * 0.74, y: viewH * 0.255 },
      };

      ['works', 'about', 'honours', 'contact'].forEach((stKey) => {
        const btn = stationBtnMap.get(stKey);
        const anchor = stationAnchors[stKey];
        if (!btn || !anchor) return;
        if (!showStations) {
          setOverlayStyles(btn, '0', 'none');
          return;
        }
        const pt = projectToScreen(anchor, tmp);
        if (!pt.inFront) {
          setOverlayStyles(btn, '0', 'none');
          return;
        }
        let px = clamp(pt.x, 56, viewW - 56);
        let py = clamp(pt.y, 70, viewH - 40);
        if (mobile && mobileSlots[stKey]) {
          if (stKey === 'about') {
            const basePx = clamp(pt.x, viewW * 0.36, viewW * 0.60);
            const basePy = clamp(pt.y, 92, viewH * 0.37);
            px = inspectBlend > 0.001 ? THREE.MathUtils.lerp(basePx, px, inspectBlend) : basePx;
            py = inspectBlend > 0.001 ? THREE.MathUtils.lerp(basePy, py, inspectBlend) : basePy;
          } else {
            px = inspectBlend > 0.001 ? THREE.MathUtils.lerp(mobileSlots[stKey].x, px, inspectBlend) : mobileSlots[stKey].x;
            py = inspectBlend > 0.001 ? THREE.MathUtils.lerp(mobileSlots[stKey].y, py, inspectBlend) : mobileSlots[stKey].y;
          }
        }
        setOverlayStyles(btn, '1', 'auto', `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`);
        btn.classList.toggle('is-hovered', hoveredKey === `station:${stKey}`);
      });

      // Works projected shelf labels (decluttered Title + Year aligned below each shelf slot)
      const labelFade = clamp01(1 - workPreviewState.progress * 2.4);
      const showWorks = currentStation === 'works' && active && !modalPaused && labelFade > 0.01 && worksViewWeight > 0.45;
      const labelsInteractive = showWorks && !workPreviewState.targetOpen && workPreviewState.progress < 0.05 && !worksModeTransition.active;
      const labelBlend = showWorks ? clamp01((worksViewWeight - 0.45) / 0.35) : 0;

      workSlots.forEach((slot) => {
        const el = slot.placardEl;
        if (!el) return;
        if (!showWorks || !slot.active || !slot.entry) {
          setOverlayStyles(el, '0', 'none');
          if (el.getAttribute('aria-hidden') !== 'true') el.setAttribute('aria-hidden', 'true');
          return;
        }

        const pt = projectToScreen(slot.labelAnchor, tmp);
        if (!pt.inFront) {
          setOverlayStyles(el, '0', 'none');
          if (el.getAttribute('aria-hidden') !== 'true') el.setAttribute('aria-hidden', 'true');
          return;
        }

        const rawY = pt.y + (mobile ? 8 : 10);
        const hudClearTop = clamp01((rawY - 72) / 40);
        const hudClearBot = clamp01(((viewH - 64) - rawY) / 40);
        const slotAlpha = slot.labelAlpha !== undefined ? slot.labelAlpha : slot.depthFade;
        const finalOp = labelFade * labelBlend * slotAlpha * hudClearTop * hudClearBot;
        if (finalOp <= 0.02) {
          setOverlayStyles(el, '0', 'none');
          if (el.getAttribute('aria-hidden') !== 'true') el.setAttribute('aria-hidden', 'true');
          return;
        }

        el.classList.toggle('work-terrace-label--single', slot.countInShelf === 1);
        el.classList.toggle('work-terrace-label--pair', slot.countInShelf === 2);

        let padX;
        if (mobile) {
          let basePadX;
          if (slot.countInShelf === 1) {
            basePadX = viewW * 0.5;
          } else if (slot.countInShelf === 2) {
            basePadX = viewW * (slot.slotInShelf === 0 ? 0.27 : 0.73);
          } else {
            const cols = [0.175, 0.50, 0.825];
            basePadX = viewW * (cols[slot.slotInShelf] || 0.5);
          }
          const follow = worksModeTransition.active ? 1.0 : inspectBlend;
          padX = follow > 0.001
            ? THREE.MathUtils.lerp(basePadX, clamp(pt.x, -viewW * 0.35, viewW * 1.35), follow)
            : basePadX;
        } else {
          padX = worksModeTransition.active ? pt.x : clamp(pt.x, 128, viewW - 128);
        }
        const padY = rawY;

        const riseScale = 0.94 + 0.06 * slotAlpha;
        setOverlayStyles(
          el,
          finalOp.toFixed(3),
          labelsInteractive ? 'auto' : 'none',
          `translate3d(${padX.toFixed(1)}px, ${padY.toFixed(1)}px, 0) translate(-50%, 0) scale(${riseScale.toFixed(3)})`
        );
        if (labelsInteractive) {
          if (el.hasAttribute('aria-hidden')) el.removeAttribute('aria-hidden');
        } else if (el.getAttribute('aria-hidden') !== 'true') {
          el.setAttribute('aria-hidden', 'true');
        }
        el.classList.toggle('is-hovered', hoveredKey === `work:${slot.entry.work.id}`);
      });

      // Honours projected shelf labels (trophy-first on desktop, staggered year chips for mobile touch discoverability)
      const showHonours = currentStation === 'honours' && active && !modalPaused && labelFade > 0.01 && honoursViewWeight > 0.45;
      const honoursLabelsInteractive = showHonours && !workPreviewState.targetOpen && workPreviewState.progress < 0.05;
      const honoursLabelBlend = showHonours ? clamp01((honoursViewWeight - 0.45) / 0.35) : 0;

      const activeHonourSlots = [];
      let activeHighlightHonourId = null;
      if (showHonours && !workPreviewState.targetOpen && workPreviewState.progress < 0.05) {
        if (hoveredKey && hoveredKey.startsWith('honour:')) {
          activeHighlightHonourId = hoveredKey.slice(7);
        } else if (focusedHonourId) {
          activeHighlightHonourId = focusedHonourId;
        }
      }

      honourSlots.forEach((slot) => {
        const el = slot.placardEl;
        if (!el) return;
        if (!showHonours || !slot.active || !slot.entry) {
          setOverlayStyles(el, '0', 'none');
          el.style.zIndex = '';
          el.classList.remove('is-revealed', 'is-hovered', 'is-mobile-chip');
          if (el.getAttribute('aria-hidden') !== 'true') el.setAttribute('aria-hidden', 'true');
          return;
        }
        const pt = projectToScreen(slot.labelAnchor, tmp);
        if (!pt.inFront) {
          setOverlayStyles(el, '0', 'none');
          el.style.zIndex = '';
          el.classList.remove('is-revealed', 'is-hovered', 'is-mobile-chip');
          if (el.getAttribute('aria-hidden') !== 'true') el.setAttribute('aria-hidden', 'true');
          return;
        }
        activeHonourSlots.push({ slot, el, pt });
      });

      activeHonourSlots.forEach(({ slot, el, pt }, activeIdx) => {
        const hId = slot.entry.honour.id;
        const isActive = activeHighlightHonourId === hId;
        const hasAnyHighlight = Boolean(activeHighlightHonourId);
        const rawY = pt.y + (mobile ? 8 : 10);
        const hudClearTop = clamp01((rawY - 72) / 40);
        const hudClearBot = clamp01(((viewH - 36) - rawY) / 36);
        const slotAlpha = slot.labelAlpha !== undefined ? slot.labelAlpha : 1.0;
        const finalOp = labelFade * honoursLabelBlend * slotAlpha * hudClearTop * hudClearBot;
        if (finalOp <= 0.02) {
          setOverlayStyles(el, '0', 'none');
          el.style.zIndex = '';
          el.classList.remove('is-revealed', 'is-hovered', 'is-mobile-chip');
          if (el.getAttribute('aria-hidden') !== 'true') el.setAttribute('aria-hidden', 'true');
          return;
        }

        const isMobileChip = mobile && !isActive;
        el.classList.remove('honour-terrace-label--compact', 'honour-terrace-label--dense', 'work-terrace-label--single', 'work-terrace-label--pair');
        el.classList.add('honour-terrace-label--trophy');
        el.classList.toggle('is-revealed', isActive);
        el.classList.toggle('is-hovered', isActive);
        el.classList.toggle('is-mobile-chip', isMobileChip);
        el.classList.toggle('is-dimmed', hasAnyHighlight && !isActive);

        const edgeMargin = isActive
          ? (mobile ? Math.min(136, viewW * 0.36) : 148)
          : (mobile ? 28 : 48);
        const padX = clamp(pt.x, edgeMargin, viewW - edgeMargin);
        const staggerY = isMobileChip ? (activeIdx % 2 === 0 ? 4 : 52) : 0;
        const padY = clamp(rawY + staggerY, 76, viewH - 54);

        const riseScale = isActive ? 1.02 : 1.0;
        setOverlayStyles(
          el,
          finalOp.toFixed(3),
          honoursLabelsInteractive ? 'auto' : 'none',
          `translate3d(${padX.toFixed(1)}px, ${padY.toFixed(1)}px, 0) translate(-50%, 0) scale(${riseScale.toFixed(3)})`
        );
        el.style.zIndex = isActive ? '25' : '';
        if (honoursLabelsInteractive) {
          if (el.hasAttribute('aria-hidden')) el.removeAttribute('aria-hidden');
        } else if (el.getAttribute('aria-hidden') !== 'true') {
          el.setAttribute('aria-hidden', 'true');
        }
      });

      // Contact floating emblem labels (under upper roof-inset medallions)
      const showContact = currentStation === 'contact' && active && !modalPaused;
      const hideShelfPillsForOpenEnvelope = showContact && (envelopeState.targetOpen || envelopeState.progress > 0.02);
      contactStations.forEach((cs) => {
        const el = cs.labelEl;
        if (!el) return;
        if (!showContact || hideShelfPillsForOpenEnvelope) {
          setOverlayStyles(el, '0', 'none');
          return;
        }
        const pt = projectToScreen(cs.labelAnchor, tmp);
        if (!pt.inFront) {
          setOverlayStyles(el, '0', 'none');
          return;
        }
        const lx = clamp(pt.x, mobile ? 52 : 64, viewW - (mobile ? 52 : 64));
        const ly = clamp(pt.y + (mobile ? 12 : 16), mobile ? 140 : 155, viewH - (mobile ? 155 : 54));
        setOverlayStyles(el, '1', 'auto', `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translate(-50%, 0)`);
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
        placardsContainer.replaceChildren();
        workSlots.forEach((slot) => {
          if (!slot.placardEl) {
            slot.placardEl = createTerraceLabelElement();
          }
          placardsContainer.appendChild(slot.placardEl);
        });
      }

      if (honoursPlacardsContainer) {
        honoursPlacardsContainer.replaceChildren();
        honourSlots.forEach((slot) => {
          if (!slot.placardEl) {
            slot.placardEl = createHonourTerraceLabelElement();
          }
          honoursPlacardsContainer.appendChild(slot.placardEl);
        });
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
          renderer.localClippingEnabled = true;
          if ('transmissionResolutionScale' in renderer) {
            renderer.transmissionResolutionScale = 0.5;
          }

          floorClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorWorldY);
          upperArchClipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), upperWorldY);
          worksClipPlanes = [floorClipPlane, upperArchClipPlane];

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
          honoursMats = createHonoursMaterials(mats);
          buildSanctuaryBackdrop();
          buildAboutDais(mats);
          buildWorksWing(mats);
          buildHonoursWing(honoursMats);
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
      const dpr = getOptimalDpr();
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

    const tmpWorkVec = { fwd: null, right: null, up: null, tFloor: null, tFloat: null, tLabel: null, toCam: null };

    function getHonoursMagnifyBoost(count) {
      return count >= 6 ? 0.22 : (0.25 + clamp01((count - 3) / 4) * 0.04);
    }

    function resetHonourSlotRest(slot) {
      if (!slot) return;
      const count = honourEntries.length;
      const magBoost = getHonoursMagnifyBoost(count);
      const magScale = slot.baseScale * (1 + (slot.magnifyEnergy || 0) * magBoost);
      slot.root.position.copy(slot.pos);
      slot.root.rotation.set(0, HONOURS_WING_ANGLE_RAD, 0);
      if (slot.tiltGroup) {
        slot.tiltGroup.rotation.set(0, 0, 0);
      }
      slot.root.scale.setScalar(Math.max(0.001, magScale));
    }

    function findHonourIndex(honourIdOrSlug) {
      if (!honourIdOrSlug) return -1;
      return honourEntries.findIndex(
        (e) => e.honour && (e.honour.id === honourIdOrSlug || e.honour.slug === honourIdOrSlug)
      );
    }

    function findHonourSlotById(honourIdOrSlug) {
      if (!honourIdOrSlug) return null;
      return honourSlots.find(
        (s) => s.active && s.entry && (s.entry.honour.id === honourIdOrSlug || s.entry.honour.slug === honourIdOrSlug)
      ) || null;
    }

    function focusHonourById(honourIdOrSlug) {
      const idx = findHonourIndex(honourIdOrSlug);
      if (idx >= 0) {
        syncSingleHonourShelf();
      }
      return idx;
    }

    function syncSingleHonourShelf() {
      if (!THREE || !honoursWingGroup || honourSlots.length === 0) return;
      const total = honourEntries.length;
      if (total === 0) {
        honourSlots.forEach(clearHonourSlot);
        return;
      }

      if (!tmpWorkVec.tFloor) {
        tmpWorkVec.tFloor = new THREE.Vector3();
        tmpWorkVec.tFloat = new THREE.Vector3();
        tmpWorkVec.tLabel = new THREE.Vector3();
        tmpWorkVec.toCam = new THREE.Vector3();
      }

      if (honoursShelfRoot) {
        honoursShelfRoot.updateMatrixWorld(true);
      }

      const mobile = isMobile();
      const shelfSpan = honoursShelfFrame.spanX || (mobile ? 1.64 : 3.30);
      const slabWidth = honoursShelfFrame.slabWidth || (shelfSpan + (mobile ? 0.72 : 1.22));
      const layout = computeHonoursShelfLayout(total, mobile, shelfSpan, slabWidth, honourEntries);
      honoursShelfFrame.itemScale = layout.itemScale;
      honoursShelfFrame.pitch = layout.pitch;

      const desiredIds = new Set(honourEntries.map((e) => e.honour.id));
      const usedSlots = new Set();
      const assignedByHonourId = new Map();
      honourSlots.forEach((slot) => {
        if (slot.active && slot.entry && desiredIds.has(slot.entry.honour.id)) {
          usedSlots.add(slot);
          assignedByHonourId.set(slot.entry.honour.id, slot);
        } else if (slot.active) {
          clearHonourSlot(slot);
        }
      });

      const freeSlots = honourSlots.filter((s) => !usedSlots.has(s));
      honourEntries.forEach((entry) => {
        if (!assignedByHonourId.has(entry.honour.id) && freeSlots.length > 0) {
          const slot = freeSlots.shift();
          bindHonourSlotToEntry(slot, entry);
          assignedByHonourId.set(entry.honour.id, slot);
        }
      });

      const scRest = layout.itemScale;

      if (honoursTrophyShelfState && Array.isArray(honoursTrophyShelfState.coasters)) {
        honoursTrophyShelfState.coasters.forEach((cm, cIdx) => {
          if (cIdx < total && layout.offsets[cIdx] !== undefined) {
            const cMult = Math.min(HONOUR_MOTIF_SCALE_MULT[honourEntries[cIdx]?.honour?.motif] || 1.0, 1.15);
            cm.position.set(layout.offsets[cIdx], EXACT_HONOURS_SHELF_TOP_Y + 0.0012, 0);
            cm.scale.setScalar(clamp(scRest * cMult * 0.92, 0.42, 1.12));
            cm.visible = true;
          } else {
            cm.visible = false;
          }
        });
      }

      honourEntries.forEach((entry, idx) => {
        const slot = assignedByHonourId.get(entry.honour.id);
        if (!slot) return;

        const baseLocalX = layout.offsets[idx] !== undefined ? layout.offsets[idx] : 0;
        const localX = baseLocalX + (slot.nudgeX || 0);
        const surfaceY = getHonoursShelfSurfaceY(localX);
        const baseOffset = HONOUR_MOTIF_BASE_OFFSET[slot.activeMotif] || 0.3606;
        const motifScaleMult = HONOUR_MOTIF_SCALE_MULT[slot.activeMotif] || 1.0;
        const slotScale = scRest * motifScaleMult;

        slot.shelfIndex = 0;
        slot.slotInShelf = idx;
        slot.countInShelf = total;
        slot.baseLocalX = baseLocalX;
        slot.baseScale = slotScale;
        slot.baseOffset = baseOffset;
        slot.depthFade = 1.0;
        slot.shadowFade = 1.0;
        slot.labelAlpha = honoursViewWeight;

        tmpWorkVec.tFloor.set(localX, surfaceY + 0.0018, 0);
        tmpWorkVec.tFloat.set(localX, surfaceY + baseOffset * slotScale, 0);
        tmpWorkVec.tLabel.set(localX, surfaceY - 0.25, 0.54);

        if (honoursShelfRoot) {
          honoursShelfRoot.localToWorld(tmpWorkVec.tFloor);
          honoursShelfRoot.localToWorld(tmpWorkVec.tFloat);
          honoursShelfRoot.localToWorld(tmpWorkVec.tLabel);
        }

        slot.shelfPos.copy(tmpWorkVec.tFloor);
        slot.pos.copy(tmpWorkVec.tFloat);
        slot.labelAnchor.copy(tmpWorkVec.tLabel);

        slot.contactShadow.position.copy(slot.shelfPos);
        slot.contactShadow.rotation.z = 0;
        slot.contactShadow.scale.setScalar(slotScale * 0.90 * (1 + (slot.magnifyEnergy || 0) * 0.12));
        slot.contactShadow.visible = true;

        slot.causticDisc.position.copy(slot.shelfPos);
        slot.causticDisc.position.y += 0.0017;
        slot.causticDisc.rotation.z = 0;
        slot.causticDisc.scale.setScalar(slotScale * 0.90 * (1 + (slot.magnifyEnergy || 0) * 0.12));
        slot.causticDisc.visible = true;

        if (slot.collider) {
          slot.collider.position.copy(slot.pos);
          slot.collider.scale.setScalar(clamp(slotScale * 0.86 * (1 + (slot.magnifyEnergy || 0) * 0.10), 0.38, 1.38));
        }

        const isActivePreview =
          workPreviewState.activeKind === 'honour' &&
          workPreviewState.activeWorkId === entry.honour.id &&
          workPreviewState.progress > 0.001;
        if (!isActivePreview) {
          resetHonourSlotRest(slot);
        }
        slot.root.visible = true;
      });
    }

    function resetSlotRest(slot) {
      if (!slot) return;
      slot.root.position.copy(slot.pos);
      slot.root.rotation.set(0, WORKS_WING_ANGLE_RAD, 0);
      if (slot.tiltGroup) {
        slot.tiltGroup.rotation.set(0, 0, 0);
      }
      const visScale = slot.baseScale * (slot.depthFade < 0.08 ? clamp01(slot.depthFade / 0.08) : 1);
      const hoverMag = 1 + ((slot.entry && slot.entry.hoverEnergy) ? slot.entry.hoverEnergy * 0.14 : 0);
      slot.root.scale.setScalar(Math.max(0.001, visScale * hoverMag));
    }

    function findWorkIndex(workIdOrSlug) {
      if (!workIdOrSlug) return -1;
      return workEntries.findIndex(
        (e) => e.work && (e.work.id === workIdOrSlug || e.work.slug === workIdOrSlug)
      );
    }

    function findSlotByWorkId(workIdOrSlug) {
      if (!workIdOrSlug) return null;
      return workSlots.find(
        (s) => s.active && s.entry && (s.entry.work.id === workIdOrSlug || s.entry.work.slug === workIdOrSlug)
      ) || null;
    }

    function goToShelf(shelfIdx, instant = false) {
      shelfState.maxShelf = computeMaxShelf(workEntries.length);
      shelfState.target = clamp(Math.round(shelfIdx), 0, shelfState.maxShelf);
      shelfState.freeScrolling = false;
      if (instant || isReduced()) {
        shelfState.current = shelfState.target;
        shelfState.velocity = 0;
        syncVirtualizedWorkSlots();
        updateYearMarkerUI();
        if (initialized && active && !suspended) {
          renderOneFrame();
        }
      } else {
        syncLoop();
      }
    }

    function focusWorkById(workIdOrSlug) {
      const idx = findWorkIndex(workIdOrSlug);
      if (idx >= 0) {
        mobileWorkIndex = idx;
        shelfState.maxShelf = computeMaxShelf(workEntries.length);
        const perShelf = getItemsPerShelf();
        const targetShelf = clamp(Math.floor(idx / perShelf), 0, shelfState.maxShelf);
        shelfState.current = targetShelf;
        shelfState.target = targetShelf;
        shelfState.velocity = 0;
        syncVirtualizedWorkSlots();
        updateYearMarkerUI();
      }
      return idx;
    }

    function syncVirtualizedWorkSlots() {
      if (!THREE || !worksWingGroup || workSlots.length === 0) return;
      if (workEntries.length === 0) {
        workSlots.forEach(clearSlot);
        shelfDecks.forEach((d) => { d.group.visible = false; });
        if (floorCutoutGroup) floorCutoutGroup.visible = false;
        if (floorApertureGlowMesh) floorApertureGlowMesh.visible = false;
        return;
      }

      if (!tmpWorkVec.tFloor) {
        tmpWorkVec.tFloor = new THREE.Vector3();
        tmpWorkVec.tFloat = new THREE.Vector3();
        tmpWorkVec.tLabel = new THREE.Vector3();
        tmpWorkVec.toCam = new THREE.Vector3();
      }

      const total = workEntries.length;
      const totalShelves = getShelfCount(total);
      shelfState.maxShelf = Math.max(0, totalShelves - 1);
      const shelfPos = clamp(shelfState.current, 0, shelfState.maxShelf);

      if (worksShelfRoot) {
        worksShelfRoot.updateMatrixWorld(true);
      }

      const baseShelf = Math.floor(shelfPos);
      const visibleShelfSet = [];
      if (worksViewWeight <= 0.01) {
        visibleShelfSet.push(0);
      } else {
        for (let offset = -1; offset <= 2; offset += 1) {
          const sIdx = baseShelf + offset;
          if (sIdx >= 0 && sIdx <= shelfState.maxShelf) {
            visibleShelfSet.push(sIdx);
          }
        }
      }

      // Unified upward vertical conveyor kinematics:
      // Increasing shelfPos (scrolling down) moves EVERY shelf UPWARD together:
      // outgoing shelf glides up toward the upper arch while incoming shelf rises out of the floor cutout slot.
      const shelfMeta = new Map();
      visibleShelfSet.forEach((sIdx) => {
        const yOffset = worksViewWeight <= 0.01 ? 0 : (shelfPos - sIdx) * SHELF_VERTICAL_PITCH;
        if (yOffset < FLOOR_CUTOUT_LOCAL_Y - 0.96 || yOffset > UPPER_ARCH_LOCAL_Y + 0.02) {
          return;
        }
        const upperFade = yOffset <= 1.65 ? 1.0 : clamp01(1 - (yOffset - 1.65) / 0.78);
        const deckFloorFade = clamp01((yOffset - (FLOOR_CUTOUT_LOCAL_Y - 0.06)) / 0.18);
        const labelFloorFade = clamp01((yOffset - (FLOOR_CUTOUT_LOCAL_Y + 0.48)) / 0.34);
        const labelUpperFade = yOffset <= 1.32 ? 1.0 : clamp01(1 - (yOffset - 1.32) / 0.56);
        const labelAlpha = labelFloorFade * labelUpperFade;
        const slotFade = upperFade * clamp01((yOffset - (FLOOR_CUTOUT_LOCAL_Y - 0.78)) / 0.35);

        shelfMeta.set(sIdx, {
          yOffset,
          deckAlpha: upperFade,
          shadowAlpha: deckFloorFade * upperFade,
          labelAlpha,
          slotFade,
        });
      });

      // Floor cutout aperture & soft emergence glow when a shelf passes through the slot
      let apertureActivity = 0;
      shelfMeta.forEach((meta) => {
        const proximity = Math.exp(-Math.pow((meta.yOffset - FLOOR_CUTOUT_LOCAL_Y) / 0.55, 2));
        if (proximity > apertureActivity) apertureActivity = proximity;
      });
      apertureActivity *= worksViewWeight;

      if (floorCutoutGroup && floorCutoutState) {
        floorCutoutGroup.visible = worksViewWeight > 0.02;
        floorCutoutState.rimMat.opacity = worksViewWeight;
        floorCutoutState.goldTrimMat.opacity = worksViewWeight;
        floorCutoutState.cavityUniforms.uOpacity.value = worksViewWeight;
        floorCutoutState.cavityUniforms.uActivity.value = apertureActivity;
      }
      if (floorApertureGlowMesh && floorApertureGlowUniforms) {
        floorApertureGlowUniforms.uActivity.value = apertureActivity;
        floorApertureGlowMesh.visible = apertureActivity > 0.01 && worksViewWeight > 0.02;
      }

      // Update tapered cantilevered alabaster-and-gold shelf decks (up to 4 simultaneous decks)
      const deckOrder = Array.from(shelfMeta.keys());
      shelfDecks.forEach((deck, dIdx) => {
        if (dIdx >= deckOrder.length) {
          deck.group.visible = false;
          deck.shelfIdx = -1;
          return;
        }
        const sIdx = deckOrder[dIdx];
        const meta = shelfMeta.get(sIdx);
        const deckOpacity = sIdx === 0 ? meta.deckAlpha : meta.deckAlpha * worksViewWeight;
        deck.shelfIdx = sIdx;

        if (meta.yOffset < FLOOR_CUTOUT_LOCAL_Y - 0.14 || deckOpacity <= 0.015) {
          deck.group.visible = false;
          return;
        }

        deck.group.visible = true;
        deck.group.position.set(0, meta.yOffset, 0);
        deck.group.scale.setScalar(1.0);
        deck.slabMat.opacity = deckOpacity;
        deck.trimMat.opacity = deckOpacity;
        deck.coasterMat.opacity = deckOpacity * 0.32;

        const items = getShelfItemIndices(sIdx, total);
        const offsets = getShelfSlotOffsetsX(items.length);
        for (let c = 0; c < deck.coasters.length; c += 1) {
          const cm = deck.coasters[c];
          if (c < items.length) {
            cm.visible = true;
            cm.position.set(offsets[c], 0.002, 0);
            cm.scale.setScalar(1.0);
          } else {
            cm.visible = false;
          }
        }
      });

      // Gather candidate work entries for the 12-slot virtualized pool
      const candidates = [];
      shelfMeta.forEach((meta, sIdx) => {
        const items = getShelfItemIndices(sIdx, total);
        const offsets = getShelfSlotOffsetsX(items.length);
        items.forEach((workIdx, k) => {
          candidates.push({
            entry: workEntries[workIdx],
            shelfIndex: sIdx,
            slotInShelf: k,
            countInShelf: items.length,
            localX: offsets[k],
            meta,
          });
        });
      });

      if (workPreviewState.activeWorkId) {
        const activeIdx = findWorkIndex(workPreviewState.activeWorkId);
        if (activeIdx >= 0 && !candidates.some((c) => c.entry.index === activeIdx)) {
          const perShelf = getItemsPerShelf();
          const sIdx = Math.floor(activeIdx / perShelf);
          const items = getShelfItemIndices(sIdx, total);
          const k = items.indexOf(activeIdx);
          const offsets = getShelfSlotOffsetsX(items.length);
          candidates.push({
            entry: workEntries[activeIdx],
            shelfIndex: sIdx,
            slotInShelf: Math.max(0, k),
            countInShelf: items.length,
            localX: offsets[Math.max(0, k)] || 0,
            meta: {
              yOffset: FLOOR_CUTOUT_LOCAL_Y - 0.8,
              deckAlpha: 0,
              shadowAlpha: 0,
              labelAlpha: 0,
              slotFade: 0,
            },
          });
        }
      }

      const selected = candidates.slice(0, workSlots.length);
      const selectedIds = new Set(selected.map((c) => c.entry.work.id));

      const usedSlots = new Set();
      const assignedByWorkId = new Map();
      workSlots.forEach((slot) => {
        if (slot.active && slot.entry && selectedIds.has(slot.entry.work.id)) {
          usedSlots.add(slot);
          assignedByWorkId.set(slot.entry.work.id, slot);
        } else if (slot.active) {
          clearSlot(slot);
        }
      });

      const freeSlots = workSlots.filter((s) => !usedSlots.has(s));
      selected.forEach(({ entry }) => {
        if (!assignedByWorkId.has(entry.work.id) && freeSlots.length > 0) {
          const slot = freeSlots.shift();
          bindSlotToEntry(slot, entry);
          assignedByWorkId.set(entry.work.id, slot);
        }
      });

      const shelfScale = shelfFrame.leftScale || 1.0;

      selected.forEach(({ entry, shelfIndex, slotInShelf, countInShelf, localX, meta }) => {
        const slot = assignedByWorkId.get(entry.work.id);
        if (!slot) return;

        slot.shelfIndex = shelfIndex;
        slot.slotInShelf = slotInShelf;
        slot.countInShelf = countInShelf;

        const scRest = shelfScale;
        const staggerFactor = worksModeTransition.active
          ? (1 + (worksModeTransition.phase === 'out' ? slotInShelf : Math.max(0, countInShelf - 1 - slotInShelf)) * 0.08)
          : 1;
        const slideX = worksModeTransition.active ? worksModeTransition.slideOffsetX * staggerFactor : 0;
        const slideFade = worksModeTransition.active ? worksModeTransition.fadeAlpha : 1;
        const shiftedX = localX + slideX;

        tmpWorkVec.tFloor.set(shiftedX, meta.yOffset + 0.008, 0);
        tmpWorkVec.tFloat.set(shiftedX, meta.yOffset + SCULPTURE_REST_Y * scRest + 0.01, 0);
        tmpWorkVec.tLabel.set(shiftedX, meta.yOffset - 0.17, 0.45);

        if (worksShelfRoot) {
          worksShelfRoot.localToWorld(tmpWorkVec.tFloor);
          worksShelfRoot.localToWorld(tmpWorkVec.tFloat);
          worksShelfRoot.localToWorld(tmpWorkVec.tLabel);
        }

        if (shelfIndex === 0 && worksViewWeight < 0.999) {
          slot.shelfPos.lerpVectors(entry.overviewShelfPos, tmpWorkVec.tFloor, worksViewWeight);
          slot.pos.lerpVectors(entry.overviewFloatPos, tmpWorkVec.tFloat, worksViewWeight);
          slot.baseScale = THREE.MathUtils.lerp(entry.overviewScale, scRest, worksViewWeight);
          slot.depthFade = THREE.MathUtils.lerp(1.0, meta.slotFade, worksViewWeight) * slideFade;
          slot.shadowFade = THREE.MathUtils.lerp(1.0, meta.shadowAlpha, worksViewWeight) * slideFade;
          slot.labelAlpha = worksViewWeight * meta.labelAlpha * slideFade;
        } else {
          slot.shelfPos.copy(tmpWorkVec.tFloor);
          slot.pos.copy(tmpWorkVec.tFloat);
          slot.baseScale = scRest;
          slot.depthFade = clamp01(worksViewWeight * meta.slotFade) * slideFade;
          slot.shadowFade = clamp01(worksViewWeight * meta.shadowAlpha) * slideFade;
          slot.labelAlpha = meta.labelAlpha * slideFade;
        }

        slot.labelAnchor.copy(tmpWorkVec.tLabel);

        const discVisible = slot.shadowFade > 0.02;
        slot.contactShadow.position.copy(slot.shelfPos);
        slot.contactShadow.position.y += 0.005;
        slot.contactShadow.scale.setScalar(slot.baseScale);
        slot.contactShadow.visible = discVisible;

        slot.causticDisc.position.copy(slot.shelfPos);
        slot.causticDisc.position.y += 0.009;
        slot.causticDisc.scale.setScalar(slot.baseScale);
        slot.causticDisc.visible = discVisible;

        if (slot.collider) {
          slot.collider.position.copy(slot.pos);
          slot.collider.scale.setScalar(1.0);
        }

        const isActivePreview = workPreviewState.activeWorkId === entry.work.id && workPreviewState.progress > 0.001;
        if (!isActivePreview) {
          resetSlotRest(slot);
        }
        slot.root.visible = isActivePreview || slot.depthFade > 0.02;
      });
    }

    function applyWorkPreviewTransform(eased) {
      if (!THREE || !camera || (workSlots.length === 0 && honourSlots.length === 0)) return;
      const e = clamp01(eased);
      const isHonour = workPreviewState.activeKind === 'honour';
      const activeSlot = workPreviewState.activeWorkId
        ? (isHonour ? findHonourSlotById(workPreviewState.activeWorkId) : findSlotByWorkId(workPreviewState.activeWorkId))
        : null;

      if (!activeSlot || e <= 0.001) {
        if (workPreviewState.auraMesh) {
          workPreviewState.auraMesh.visible = false;
        }
        if (workPreviewState.auraUniforms) {
          workPreviewState.auraUniforms.uIntensity.value = 0;
        }
        if (previewPedestalGroup) {
          previewPedestalGroup.visible = false;
        }
        if (previewPedestalUniforms) {
          previewPedestalUniforms.uIntensity.value = 0;
        }
        workSlots.forEach((slot) => {
          if (slot.active) resetSlotRest(slot);
        });
        honourSlots.forEach((slot) => {
          if (slot.active) resetHonourSlotRest(slot);
        });
        if (!workPreviewState.targetOpen && e <= 0.001) {
          workPreviewState.activeWorkId = null;
          workPreviewState.activeKind = null;
        }
        return;
      }

      if (!tmpWorkVec.fwd) {
        tmpWorkVec.fwd = new THREE.Vector3();
        tmpWorkVec.right = new THREE.Vector3();
        tmpWorkVec.up = new THREE.Vector3();
      }
      const camFwd = tmpWorkVec.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      const camUp = tmpWorkVec.up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

      const mobile = isMobile();
      const focusDist = mobile ? 3.65 : 3.45;
      const visH = 2 * focusDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));

      if (!workPreviewState.focusPos) workPreviewState.focusPos = new THREE.Vector3();
      workPreviewState.focusPos
        .copy(camera.position)
        .addScaledVector(camFwd, focusDist)
        .addScaledVector(camUp, (mobile ? 0.22 : 0.195) * visH);

      if (!workPreviewState.restQuat) workPreviewState.restQuat = new THREE.Quaternion();
      workPreviewState.restQuat.setFromEuler(
        new THREE.Euler(0, isHonour ? HONOURS_WING_ANGLE_RAD : WORKS_WING_ANGLE_RAD, 0)
      );
      if (!workPreviewState.focusQuat) workPreviewState.focusQuat = new THREE.Quaternion();
      workPreviewState.focusQuat.copy(camera.quaternion);

      workSlots.forEach((slot) => {
        if (!slot.active) return;
        if (slot !== activeSlot) {
          resetSlotRest(slot);
          return;
        }
        slot.root.visible = true;
        slot.root.position.lerpVectors(slot.pos, workPreviewState.focusPos, e);
        slot.root.quaternion.slerpQuaternions(workPreviewState.restQuat, workPreviewState.focusQuat, e);
        if (slot.tiltGroup) {
          slot.tiltGroup.rotation.x *= (1 - e);
          slot.tiltGroup.rotation.y *= (1 - e);
        }
        const restSc = slot.baseScale || 1.0;
        const targetSc = mobile ? restSc * 1.24 : restSc * 1.48;
        slot.root.scale.setScalar(THREE.MathUtils.lerp(restSc, targetSc, e));
      });

      honourSlots.forEach((slot) => {
        if (!slot.active) return;
        if (slot !== activeSlot) {
          resetHonourSlotRest(slot);
          return;
        }
        slot.root.visible = true;
        slot.root.position.lerpVectors(slot.pos, workPreviewState.focusPos, e);
        slot.root.quaternion.slerpQuaternions(workPreviewState.restQuat, workPreviewState.focusQuat, e);
        if (slot.tiltGroup) {
          slot.tiltGroup.position.x *= (1 - e);
          slot.tiltGroup.position.z *= (1 - e);
          slot.tiltGroup.rotation.x *= (1 - e);
          slot.tiltGroup.rotation.y *= (1 - e);
        }
        if (slot.hoverAuraMesh) slot.hoverAuraMesh.visible = false;
        if (slot.hoverAuraUniforms) slot.hoverAuraUniforms.uIntensity.value = 0;
        const restSc = slot.baseScale || 0.96;
        const motifScaleMult = HONOUR_MOTIF_SCALE_MULT[slot.activeMotif] || 1.0;
        const previewMult = Math.min(motifScaleMult, 1.24);
        const targetSc = mobile
          ? Math.max(0.88 * previewMult, restSc * 1.28)
          : Math.max(1.22 * previewMult, restSc * 1.48);
        slot.root.scale.setScalar(THREE.MathUtils.lerp(restSc, targetSc, e));
      });

      if (workPreviewState.auraMesh && workPreviewState.auraUniforms) {
        const aura = workPreviewState.auraMesh;
        aura.visible = true;
        aura.position.copy(activeSlot.root.position).addScaledVector(camFwd, 0.48);
        aura.quaternion.copy(camera.quaternion);
        const auraSize = mobile ? 2.15 : 2.75;
        aura.scale.set(auraSize, auraSize, 1);
        workPreviewState.auraUniforms.uIntensity.value = e;
      }

      if (previewPedestalGroup && previewPedestalUniforms) {
        previewPedestalGroup.visible = true;
        previewPedestalGroup.position
          .copy(camera.position)
          .addScaledVector(camFwd, focusDist + 0.15)
          .addScaledVector(camUp, (-0.42 + e * 0.455) * visH);
        previewPedestalGroup.quaternion.copy(camera.quaternion);
        const pScale = mobile ? 0.92 : 1.18;
        previewPedestalGroup.scale.set(pScale, pScale, 1);
        previewPedestalUniforms.uIntensity.value = e;
      }
    }

    function openWorkPreview(workId, instant = false) {
      if (!workId) return;
      const matchedIdx = findWorkIndex(workId);
      const matchedEntry = matchedIdx >= 0 ? workEntries[matchedIdx] : null;
      const canonicalId = matchedEntry ? matchedEntry.work.id : workId;
      const targetShelf = matchedIdx >= 0 ? Math.floor(matchedIdx / getItemsPerShelf()) : 0;
      if (matchedIdx >= 0 && (instant || Math.round(shelfState.target) !== targetShelf || !findSlotByWorkId(canonicalId))) {
        focusWorkById(canonicalId);
      }
      if (workPreviewState.activeWorkId && workPreviewState.activeWorkId !== canonicalId) {
        const prevSlot = workPreviewState.activeKind === 'honour'
          ? findHonourSlotById(workPreviewState.activeWorkId)
          : findSlotByWorkId(workPreviewState.activeWorkId);
        if (workPreviewState.activeKind === 'honour') resetHonourSlotRest(prevSlot);
        else resetSlotRest(prevSlot);
      }
      workPreviewState.activeKind = 'work';
      workPreviewState.activeWorkId = canonicalId;
      workPreviewState.targetOpen = true;
      resetView(true);
      syncVirtualizedWorkSlots();
      if (instant || isReduced() || !initialized || !active || suspended) {
        if (initialized && currentStation === 'works' && camState.pos && camState.target) {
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
        worksViewWeight = currentStation === 'works' ? 1 : worksViewWeight;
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

    function openHonourPreview(honourId, instant = false) {
      if (!honourId) return;
      const matchedIdx = findHonourIndex(honourId);
      const matchedEntry = matchedIdx >= 0 ? honourEntries[matchedIdx] : null;
      const canonicalId = matchedEntry ? matchedEntry.honour.id : honourId;
      if (matchedIdx >= 0 && !findHonourSlotById(canonicalId)) {
        focusHonourById(canonicalId);
      }
      if (workPreviewState.activeWorkId && workPreviewState.activeWorkId !== canonicalId) {
        const prevSlot = workPreviewState.activeKind === 'honour'
          ? findHonourSlotById(workPreviewState.activeWorkId)
          : findSlotByWorkId(workPreviewState.activeWorkId);
        if (workPreviewState.activeKind === 'honour') resetHonourSlotRest(prevSlot);
        else resetSlotRest(prevSlot);
      }
      workPreviewState.activeKind = 'honour';
      workPreviewState.activeWorkId = canonicalId;
      workPreviewState.targetOpen = true;
      resetView(true);
      syncSingleHonourShelf();
      if (instant || isReduced() || !initialized || !active || suspended) {
        if (initialized && currentStation === 'honours' && camState.pos && camState.target) {
          const preset = getCameraPreset('honours');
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
        honoursViewWeight = currentStation === 'honours' ? 1 : honoursViewWeight;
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
      if (motifDrag.active && motifDrag.inPreview) {
        finishMotifDrag(null, true);
      }
      if (!workPreviewState.targetOpen && workPreviewState.progress <= 0.001 && !workPreviewState.animating) return;
      workPreviewState.targetOpen = false;
      if (instant || isReduced() || !initialized || !active || suspended) {
        workPreviewState.progress = 0;
        workPreviewState.fromVal = 0;
        workPreviewState.toVal = 0;
        workPreviewState.animating = false;
        applyWorkPreviewTransform(0);
        workPreviewState.activeWorkId = null;
        workPreviewState.activeKind = null;
        syncVirtualizedWorkSlots();
        syncSingleHonourShelf();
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

      // Smoothly activate physical alabaster-and-gold shelf deck in Works while staying flush with Overview
      const targetWorksWeight = currentStation === 'works' ? 1.0 : 0.0;
      if (isReduced()) {
        worksViewWeight = targetWorksWeight;
      } else if (currentStation === 'works' && camState.flightT < 1) {
        const t = clamp01((camState.flightT - 0.16) / 0.78);
        worksViewWeight = t * t * (3 - 2 * t);
      } else if (previousStation === 'works' && currentStation === 'overview' && camState.flightT < 1) {
        const t = clamp01((camState.flightT - 0.06) / 0.78);
        worksViewWeight = 1 - t * t * (3 - 2 * t);
      } else if (dt > 0) {
        worksViewWeight += (targetWorksWeight - worksViewWeight) * Math.min(1, dt * 4.5);
        if (Math.abs(targetWorksWeight - worksViewWeight) < 0.002) worksViewWeight = targetWorksWeight;
      }

      if (leftWingUniformsRef && leftWingUniformsRef.uWingAlpha) {
        const wingAlpha = (currentStation === 'works' || previousStation === 'works' || worksViewWeight > 0.002)
          ? clamp01((worksViewWeight - 0.03) / 0.22)
          : 0.0;
        leftWingUniformsRef.uWingAlpha.value = wingAlpha;
        if (leftWingMeshRef) {
          leftWingMeshRef.visible = wingAlpha > 0.002;
        }
      }

      // Unified upward vertical conveyor with gentle idle magnetic detent & spring-inertia damping
      const nowMs = typeof frameNow === 'number' ? frameNow : performance.now();
      const targetJewelMix = currentWorksMode === 'fun' ? 1.0 : 0.0;
      if (isReduced() || dt === 0) {
        worksModeTransition.jewelMix = targetJewelMix;
      } else {
        worksModeTransition.jewelMix += (targetJewelMix - worksModeTransition.jewelMix) * Math.min(1, dt * 7.5);
        if (Math.abs(targetJewelMix - worksModeTransition.jewelMix) < 0.002) {
          worksModeTransition.jewelMix = targetJewelMix;
        }
      }

      if (worksModeTransition.active) {
        const shiftDist = isMobile() ? 2.15 : 2.85;
        if (isReduced()) {
          applyWorksDatasetForMode(worksModeTransition.targetMode);
          worksModeTransition.active = false;
          worksModeTransition.phase = 'idle';
          worksModeTransition.slideOffsetX = 0;
          worksModeTransition.fadeAlpha = 1;
        } else if (worksModeTransition.phase === 'out') {
          const pOut = clamp01((nowMs - worksModeTransition.startMs) / worksModeTransition.outDurationMs);
          const easeIn = pOut * pOut * pOut;
          worksModeTransition.slideOffsetX = -worksModeTransition.direction * shiftDist * easeIn;
          worksModeTransition.fadeAlpha = clamp01(1 - pOut * 1.15);
          if (pOut >= 1) {
            applyWorksDatasetForMode(worksModeTransition.targetMode);
            worksModeTransition.phase = 'in';
            worksModeTransition.startMs = nowMs;
            worksModeTransition.slideOffsetX = worksModeTransition.direction * shiftDist;
            worksModeTransition.fadeAlpha = 0;
          }
        } else if (worksModeTransition.phase === 'in') {
          const pIn = clamp01((nowMs - worksModeTransition.startMs) / worksModeTransition.inDurationMs);
          const easeOut = 1 - Math.pow(1 - pIn, 3);
          worksModeTransition.slideOffsetX = worksModeTransition.direction * shiftDist * (1 - easeOut);
          worksModeTransition.fadeAlpha = clamp01(pIn * 1.25);
          if (pIn >= 1) {
            worksModeTransition.active = false;
            worksModeTransition.phase = 'idle';
            worksModeTransition.slideOffsetX = 0;
            worksModeTransition.fadeAlpha = 1;
          }
        }
      }

      if (
        currentStation === 'works' &&
        shelfState.freeScrolling &&
        !shelfState.dragging &&
        shelfState.maxShelf > 0 &&
        (nowMs - shelfState.lastInputMs) > 260
      ) {
        shelfState.target = clamp(Math.round(shelfState.target), 0, shelfState.maxShelf);
        shelfState.freeScrolling = false;
        updateYearMarkerUI();
      }

      const shelfDiff = shelfState.target - shelfState.current;
      if (Math.abs(shelfDiff) > 0.0008 || Math.abs(shelfState.velocity) > 0.005) {
        if (isReduced() || dt === 0) {
          shelfState.current = shelfState.target;
          shelfState.velocity = 0;
        } else {
          const stepDt = Math.min(dt, 0.033);
          const omega = 9.5;
          const accel = shelfDiff * omega * omega - shelfState.velocity * 2 * omega;
          shelfState.velocity += accel * stepDt;
          shelfState.current = clamp(shelfState.current + shelfState.velocity * stepDt, 0, shelfState.maxShelf);
          if (Math.abs(shelfState.target - shelfState.current) < 0.001 && Math.abs(shelfState.velocity) < 0.005) {
            shelfState.current = shelfState.target;
            shelfState.velocity = 0;
          }
        }
        if (currentStation === 'works') updateYearMarkerUI();
      } else {
        shelfState.current = clamp(shelfState.target, 0, shelfState.maxShelf);
        shelfState.velocity = 0;
      }

      syncVirtualizedWorkSlots();

      // Smoothly activate physical alabaster-and-gold shelf deck in Honours while staying flush with Overview
      const targetHonoursWeight = currentStation === 'honours' ? 1.0 : 0.0;
      if (isReduced()) {
        honoursViewWeight = targetHonoursWeight;
      } else if (currentStation === 'honours' && camState.flightT < 1) {
        const t = clamp01((camState.flightT - 0.16) / 0.78);
        honoursViewWeight = t * t * (3 - 2 * t);
      } else if (previousStation === 'honours' && currentStation === 'overview' && camState.flightT < 1) {
        const t = clamp01((camState.flightT - 0.06) / 0.78);
        honoursViewWeight = 1 - t * t * (3 - 2 * t);
      } else if (dt > 0) {
        honoursViewWeight += (targetHonoursWeight - honoursViewWeight) * Math.min(1, dt * 4.5);
        if (Math.abs(targetHonoursWeight - honoursViewWeight) < 0.002) honoursViewWeight = targetHonoursWeight;
      }

      // Compute hover/focus magnification and outward neighbor-spacing nudge on the single Honours shelf
      const activeHonourCount = honourEntries.length;
      const canMagnifyHonours =
        currentStation === 'honours' &&
        !workPreviewState.targetOpen &&
        workPreviewState.progress < 0.05;
      let activeHonourId = null;
      if (canMagnifyHonours) {
        if (motifDrag.active && motifDrag.kind === 'honour' && motifDrag.id) {
          activeHonourId = motifDrag.id;
        } else if (hoveredKey && hoveredKey.startsWith('honour:')) {
          activeHonourId = hoveredKey.slice(7);
        } else if (focusedHonourId) {
          activeHonourId = focusedHonourId;
        }
      }
      let focusedHonourIdx = -1;
      if (activeHonourId) {
        focusedHonourIdx = honourEntries.findIndex((e) => e.honour && e.honour.id === activeHonourId);
      }

      const magBoost = getHonoursMagnifyBoost(activeHonourCount);
      const slabW = honoursShelfFrame.slabWidth || ((honoursShelfFrame.halfSpanX || 1.65) * 2 + (isMobile() ? 0.72 : 1.22));
      const slabHalfLimit = slabW * 0.5 * (isMobile() ? 0.92 : 0.90);
      const shelfPitch = honoursShelfFrame.pitch || (isMobile() ? 0.35 : 0.64);

      for (let i = 0; i < honourSlots.length; i += 1) {
        const slot = honourSlots[i];
        if (!slot.active || !slot.entry) continue;
        const idx = slot.slotInShelf;
        const targetMag = (focusedHonourIdx >= 0 && idx === focusedHonourIdx) ? 1 : 0;
        let targetNudgeX = 0;
        if (focusedHonourIdx >= 0 && idx !== focusedHonourIdx && activeHonourCount > 1) {
          const dir = idx < focusedHonourIdx ? -1 : 1;
          const distIdx = Math.abs(idx - focusedHonourIdx);
          const basePush = Math.min(shelfPitch * 0.22, Math.max(0.06, (slot.baseScale || 0.72) * 0.16)) * (1 + Math.max(0, magBoost - 0.20) * 0.6);
          const rawNudge = dir * basePush * Math.exp(-(distIdx - 1) * 0.78);
          const clampedLocalX = clamp(slot.baseLocalX + rawNudge, -slabHalfLimit, slabHalfLimit);
          targetNudgeX = clampedLocalX - slot.baseLocalX;
        }
        if (isReduced() || dt === 0) {
          slot.magnifyEnergy = targetMag;
          slot.nudgeX = targetNudgeX;
        } else {
          const blend = Math.min(1, dt * 9.5);
          slot.magnifyEnergy += (targetMag - slot.magnifyEnergy) * blend;
          if (Math.abs(targetMag - slot.magnifyEnergy) < 0.002) slot.magnifyEnergy = targetMag;
          slot.nudgeX += (targetNudgeX - slot.nudgeX) * blend;
          if (Math.abs(targetNudgeX - slot.nudgeX) < 0.001) slot.nudgeX = targetNudgeX;
        }
      }

      syncSingleHonourShelf();

      // Animate optical glass & brushed-gold sculptures, shelf contact shadows & optical caustics
      for (let i = 0; i < workSlots.length; i += 1) {
        const slot = workSlots[i];
        if (!slot.active || !slot.entry) continue;
        const entry = slot.entry;
        const isHovered = hoveredKey === `work:${entry.work.id}` || (currentStation === 'overview' && hoveredKey === 'station:works');
        entry.hoverEnergy += ((isHovered ? 1 : 0) - entry.hoverEnergy) * Math.min(1, dt * 8);

        const isFocusedPreview = workPreviewState.activeKind !== 'honour' && workPreviewState.activeWorkId === entry.work.id && workPreviewState.progress > 0.01;
        const previewDim = (workPreviewState.progress > 0.001 && !isFocusedPreview) ? (1 - workPreviewState.progress * 0.72) : 1;
        const shadowFadeAlpha = (slot.shadowFade !== undefined ? slot.shadowFade : slot.depthFade) * previewDim;

        const isDraggingThis = motifDrag.active && motifDrag.kind === 'work' && motifDrag.id === entry.work.id && motifDrag.engaged;
        const spinSpeed = isFocusedPreview ? 0.52 : (0.24 + entry.hoverEnergy * 0.38);
        if (!isReduced() && dt > 0 && !isDraggingThis) {
          entry.spinAngle += dt * (spinSpeed + (entry.spinVelY || 0));
          entry.spinVelY = (entry.spinVelY || 0) * Math.exp(-dt * 2.6);
          if (Math.abs(entry.spinVelY) < 0.002) entry.spinVelY = 0;
        }
        slot.motifGroup.rotation.set(0, entry.spinAngle, 0);

        if (slot.activeMotif === 'interactive-mechanism-rig' && !isReduced() && dt > 0) {
          const mechNode = slot.motifNodes['interactive-mechanism-rig'];
          if (mechNode && mechNode.userData && mechNode.userData.mechanismRig) {
            updateInteractiveMechanismRig(mechNode.userData.mechanismRig, 0.65 + elapsedTime * 0.85);
          }
        }

        const bobY = isReduced() ? 0 : Math.sin(elapsedTime * 1.1 + entry.index * 1.15) * 0.024;
        const hoverLift = entry.hoverEnergy * 0.095;
        if (slot.tiltGroup) {
          slot.tiltGroup.position.y = bobY + hoverLift;
          if (!isFocusedPreview) {
            slot.tiltGroup.rotation.set(0, 0, 0);
          }
        }

        if (slot.contactShadowMat) {
          const liftDamp = clamp01(1 - (bobY + hoverLift) * 1.8);
          slot.contactShadowMat.opacity = clamp01(0.86 * shadowFadeAlpha * liftDamp);
        }

        slot.causticMat.uniforms.uHover.value = entry.hoverEnergy;
        slot.causticMat.uniforms.uFade.value = shadowFadeAlpha;
        if (slot.causticMat.uniforms.uJewelMix) {
          slot.causticMat.uniforms.uJewelMix.value = worksModeTransition.jewelMix;
        }
      }

      // Animate Honours trophy sculptures, magnification, shelf contact shadows & optical caustics
      for (let i = 0; i < honourSlots.length; i += 1) {
        const slot = honourSlots[i];
        if (!slot.active || !slot.entry) continue;
        const entry = slot.entry;
        const isOverviewStationHover = currentStation === 'overview' && hoveredKey === 'station:honours';
        const isSlotHover = canMagnifyHonours && entry.honour.id === activeHonourId;
        const isHovered = isSlotHover || isOverviewStationHover;
        entry.hoverEnergy += ((isHovered ? 1 : 0) - entry.hoverEnergy) * Math.min(1, dt * 8);

        const isFocusedPreview = workPreviewState.activeKind === 'honour' && workPreviewState.activeWorkId === entry.honour.id && workPreviewState.progress > 0.01;
        const previewDim = (workPreviewState.progress > 0.001 && !isFocusedPreview) ? (1 - workPreviewState.progress * 0.72) : 1;
        const shadowFadeAlpha = (slot.shadowFade !== undefined ? slot.shadowFade : slot.depthFade) * previewDim;

        const isDraggingThis = motifDrag.active && motifDrag.kind === 'honour' && motifDrag.id === entry.honour.id && motifDrag.engaged;
        const spinSpeed = isFocusedPreview ? 0.52 : (0.22 + Math.max(entry.hoverEnergy, slot.magnifyEnergy) * 0.38);
        if (!isReduced() && dt > 0 && !isDraggingThis) {
          entry.spinAngle += dt * (spinSpeed + (entry.spinVelY || 0));
          entry.spinVelY = (entry.spinVelY || 0) * Math.exp(-dt * 2.6);
          if (Math.abs(entry.spinVelY) < 0.002) entry.spinVelY = 0;
        }
        slot.motifGroup.rotation.set(0, entry.spinAngle, 0);

        if (slot.activeMotif === 'interactive-mechanism-rig' && !isReduced() && dt > 0) {
          const mechNode = slot.motifNodes['interactive-mechanism-rig'];
          if (mechNode && mechNode.userData && mechNode.userData.mechanismRig) {
            updateInteractiveMechanismRig(mechNode.userData.mechanismRig, 0.65 + elapsedTime * 0.85);
          }
        }

        const magBoost = getHonoursMagnifyBoost(activeHonourCount);
        const baseOffset = slot.baseOffset || HONOUR_MOTIF_BASE_OFFSET[slot.activeMotif] || 0.3606;
        const levSpec = HONOUR_MOTIF_LEVITATION[slot.activeMotif] || null;
        const levBob = (levSpec && !isReduced())
          ? Math.sin(elapsedTime * levSpec.bobFreq + entry.index * 1.35) * levSpec.bobAmp
          : 0;
        const magFactor = 1 + slot.magnifyEnergy * magBoost;
        const hoverBounce = isReduced() ? 0 : Math.sin(slot.magnifyEnergy * Math.PI) * 0.032;
        const overviewHoverLift = isOverviewStationHover ? entry.hoverEnergy * 0.045 : 0;
        const restLift = levBob + slot.magnifyEnergy * 0.048 + hoverBounce + overviewHoverLift;
        const hoverLiftLocal = restLift / Math.max(slot.baseScale || 0.8, 0.35);
        const magLift = (baseOffset * slot.magnifyEnergy * magBoost + hoverLiftLocal) / magFactor;
        const forwardZ = (slot.magnifyEnergy * 0.16) / magFactor;
        if (slot.tiltGroup) {
          if (!isFocusedPreview) {
            slot.tiltGroup.position.set(0, magLift, forwardZ);
            slot.tiltGroup.rotation.set(0, 0, 0);
          } else {
            slot.tiltGroup.position.y = 0;
          }
        }

        if (slot.hoverAuraMesh && slot.hoverAuraUniforms) {
          slot.hoverAuraUniforms.uIntensity.value = isFocusedPreview ? 0 : slot.magnifyEnergy;
          slot.hoverAuraMesh.visible = !isFocusedPreview && slot.magnifyEnergy > 0.01;
        }

        if (slot.contactShadowMat) {
          const baseShadowOp = levSpec ? 0.74 : 0.92;
          const liftDamp = clamp01(1 - (levBob + slot.magnifyEnergy * 0.055 + hoverBounce + overviewHoverLift) * 2.2);
          slot.contactShadowMat.opacity = clamp01(baseShadowOp * shadowFadeAlpha * liftDamp);
        }

        slot.causticMat.uniforms.uHover.value = Math.max(entry.hoverEnergy, slot.magnifyEnergy * 1.25);
        slot.causticMat.uniforms.uFade.value = shadowFadeAlpha;
      }

      // Unified Tier 1 Work Preview timeline (560ms cubic-bezier(0.22, 1, 0.36, 1))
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

        const isDraggingThis = motifDrag.active && motifDrag.kind === 'contact' && motifDrag.id === cs.key && motifDrag.engaged;
        const tLoc = elapsedTime + i * 1.4;
        const rotDamp = cs.key === 'email' ? (1 - envelopeState.progress) : 1;
        if (!isReduced() && dt > 0 && !isDraggingThis && !(cs.key === 'email' && envelopeState.targetOpen)) {
          cs.spinAngle = (cs.spinAngle || 0) + dt * (cs.spinVelY || 0);
          cs.spinVelY = (cs.spinVelY || 0) * Math.exp(-dt * 2.6);
          if (Math.abs(cs.spinVelY) < 0.002) cs.spinVelY = 0;
        }
        const idleOsc = isReduced() ? 0 : Math.sin(tLoc * 0.55) * 0.24;
        cs.emblemGroup.position.y = (isReduced() ? 0 : Math.sin(tLoc * 1.25) * 0.038 * rotDamp) + cs.hoverEnergy * 0.035 * rotDamp;
        cs.emblemGroup.rotation.set(0, (idleOsc + (cs.spinAngle || 0)) * rotDamp, 0);
        if (cs.key !== 'email') {
          const baseSc = cs.baseScale || 0.86;
          const sc = baseSc * (1 + cs.hoverEnergy * 0.06);
          cs.emblemGroup.scale.set(sc, sc, sc);
        }

        const ringScale = (cs.baseScale || 0.68) / 0.68;
        if (cs.goldRingMat) {
          cs.goldRingMat.opacity = 0.24 + cs.hoverEnergy * 0.34;
        }
        if (cs.pulseTime >= 0) {
          cs.pulseTime += dt * 1.45;
          if (cs.pulseTime >= 1) {
            cs.pulseTime = -1;
            cs.pulseMat.opacity = 0;
            cs.pulseRing.scale.set(ringScale, ringScale, 1);
          } else {
            const rScale = (1 + cs.pulseTime * 1.25) * ringScale;
            cs.pulseRing.scale.set(rScale, rScale, 1);
            cs.pulseMat.opacity = (1 - cs.pulseTime) * 0.85;
          }
        } else {
          cs.pulseRing.scale.set(ringScale, ringScale, 1);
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
    const tmpCamVec = { fwd: null, right: null, up: null, worldUp: null, preClamp: null, delta: null };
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

      const inspectDamp = (isReduced() || dt <= 0) ? 1 : Math.min(1, dt * 12);
      viewInspect.zoom += (viewInspect.targetZoom - viewInspect.zoom) * inspectDamp;
      viewInspect.panX += (viewInspect.targetPanX - viewInspect.panX) * inspectDamp;
      viewInspect.panY += (viewInspect.targetPanY - viewInspect.panY) * inspectDamp;
      if (Math.abs(viewInspect.targetZoom - viewInspect.zoom) < 0.0005) viewInspect.zoom = viewInspect.targetZoom;
      if (Math.abs(viewInspect.targetPanX - viewInspect.panX) < 0.0005) viewInspect.panX = viewInspect.targetPanX;
      if (Math.abs(viewInspect.targetPanY - viewInspect.panY) < 0.0005) viewInspect.panY = viewInspect.targetPanY;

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

      const activeZoom = clamp(viewInspect.zoom, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
      const zoomedFov = activeZoom > 1.0005
        ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(targetFov * 0.5)) / activeZoom))
        : targetFov;

      if (!tmpCamPos[0]) {
        tmpCamPos[0] = new THREE.Vector3();
        tmpCamPos[1] = new THREE.Vector3();
      }
      if (!tmpCamVec.fwd) {
        tmpCamVec.fwd = new THREE.Vector3();
        tmpCamVec.right = new THREE.Vector3();
        tmpCamVec.up = new THREE.Vector3();
        tmpCamVec.worldUp = new THREE.Vector3(0, 1, 0);
        tmpCamVec.preClamp = new THREE.Vector3();
        tmpCamVec.delta = new THREE.Vector3();
      }
      const isWorksTurn = currentStation === 'works' || (camState.flightT < 1 && camState.useKnightMove);

      const finalPos = tmpCamPos[0].set(
        camState.pos.x,
        camState.pos.y,
        camState.pos.z + transitZ
      );
      const finalTarget = tmpCamPos[1].copy(camState.target);

      const hasInspectOffset = Math.abs(viewInspect.panX) > 0.0005 || Math.abs(viewInspect.panY) > 0.0005;
      if (hasInspectOffset) {
        tmpCamVec.fwd.subVectors(finalTarget, finalPos);
        if (tmpCamVec.fwd.lengthSq() < 1e-6) tmpCamVec.fwd.set(0, 0, -1);
        else tmpCamVec.fwd.normalize();
        tmpCamVec.right.crossVectors(tmpCamVec.fwd, tmpCamVec.worldUp).normalize();
        tmpCamVec.up.crossVectors(tmpCamVec.right, tmpCamVec.fwd).normalize();
        finalPos.addScaledVector(tmpCamVec.right, viewInspect.panX).addScaledVector(tmpCamVec.up, viewInspect.panY);
        finalTarget.addScaledVector(tmpCamVec.right, viewInspect.panX).addScaledVector(tmpCamVec.up, viewInspect.panY);
      }

      tmpCamVec.preClamp.copy(finalPos);
      const aspect = viewW / Math.max(viewH, 1);
      if (!isWorksTurn) {
        clampCameraToBackdrop(finalPos, finalTarget, zoomedFov, aspect, isMobile() ? 0.975 : OVERVIEW_MARGIN);
      } else if (currentStation === 'works' && camState.flightT >= 0.99) {
        clampCameraToLeftWing(finalPos, finalTarget, zoomedFov, aspect, 0.97);
      }

      if (hasInspectOffset) {
        tmpCamVec.delta.subVectors(finalPos, tmpCamVec.preClamp);
        if (tmpCamVec.delta.lengthSq() > 1e-6) {
          const corrX = tmpCamVec.delta.dot(tmpCamVec.right);
          const corrY = tmpCamVec.delta.dot(tmpCamVec.up);
          viewInspect.panX += corrX;
          viewInspect.panY += corrY;
          viewInspect.targetPanX = viewInspect.panX;
          viewInspect.targetPanY = viewInspect.panY;
        }
      }

      const nextModified =
        viewInspect.zoom > 1.03 ||
        viewInspect.targetZoom > 1.03 ||
        Math.hypot(viewInspect.panX, viewInspect.panY) > 0.06 ||
        Math.hypot(viewInspect.targetPanX, viewInspect.targetPanY) > 0.06;
      if (nextModified !== viewInspect.isModified) {
        viewInspect.isModified = nextModified;
        syncResetViewButton();
        if (typeof onViewStateChange === 'function') {
          onViewStateChange(getViewState());
        }
      } else {
        syncResetViewButton();
      }

      if (Math.abs(camera.fov - zoomedFov) > 0.02) {
        camera.fov = zoomedFov;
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
      const isCyclingShelf =
        currentStation === 'works' && (
          Math.abs(shelfState.target - shelfState.current) > 0.001 ||
          Math.abs(shelfState.velocity) > 0.005 ||
          shelfState.freeScrolling
        );
      const isMagnifyingHonour =
        currentStation === 'honours' &&
        honourSlots.some((s) => s.active && ((s.magnifyEnergy > 0.005 && s.magnifyEnergy < 0.995) || Math.abs(s.nudgeX) > 0.002));
      const isBlendingWorks =
        Math.abs((currentStation === 'works' ? 1 : 0) - worksViewWeight) > 0.005 ||
        Math.abs((currentStation === 'honours' ? 1 : 0) - honoursViewWeight) > 0.005;
      const isInspectingView =
        touchInspect.mode === 'pinch' ||
        touchInspect.mode === 'pan' ||
        desktopPan.mode === 'pan' ||
        Math.abs(viewInspect.targetZoom - viewInspect.zoom) > 0.002 ||
        Math.abs(viewInspect.targetPanX - viewInspect.panX) > 0.002 ||
        Math.abs(viewInspect.targetPanY - viewInspect.panY) > 0.002;
      const isSpinningMotif = motifDrag.active ||
        starPhysics.dragging ||
        workEntries.some((e) => Math.abs(e.spinVelY || 0) > 0.01) ||
        honourEntries.some((e) => Math.abs(e.spinVelY || 0) > 0.01) ||
        contactStations.some((c) => Math.abs(c.spinVelY || 0) > 0.01);
      const isEnvelopeMoving = Math.abs((envelopeState.targetOpen ? 1 : 0) - envelopeState.progress) > 0.002;
      const minInterval = (
        workPreviewState.animating ||
        worksModeTransition.active ||
        isInspectingView ||
        isCyclingShelf ||
        isMagnifyingHonour ||
        isBlendingWorks ||
        isSpinningMotif ||
        isEnvelopeMoving ||
        camState.flightT < 1 ||
        portalTransit.active
      )
        ? 0
        : 32;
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
        const obj = hits[i].object;
        const ud = obj.userData;
        if (!ud) continue;
        if (ud.kind === 'work') {
          const slot = workSlots[ud.slotIdx];
          if (!slot || !slot.active || !slot.entry || !slot.root.visible || !ud.workId) continue;
          if (slot.pos.y < floorWorldY + 0.08 || slot.depthFade < 0.15) continue;
          if (currentStation === 'overview' && slot.entry.index >= getItemsPerShelf()) continue;
        }
        if (ud.kind === 'honour') {
          const slot = honourSlots[ud.slotIdx];
          if (!slot || !slot.active || !slot.entry || !slot.root.visible || !ud.honourId) continue;
        }
        if (currentStation === 'overview') return ud;
        if (currentStation === 'works' && ud.kind === 'work') return ud;
        if (currentStation === 'honours' && ud.kind === 'honour') return ud;
        if (currentStation === 'contact' && ud.kind === 'contact') return ud;
      }
      return null;
    }

    function isPreviewBlocking() {
      return Boolean(workPreviewState.targetOpen || workPreviewState.progress > 0.05);
    }

    function getActivePreviewSlot() {
      if (!workPreviewState.activeWorkId) return null;
      return workPreviewState.activeKind === 'honour'
        ? findHonourSlotById(workPreviewState.activeWorkId)
        : findSlotByWorkId(workPreviewState.activeWorkId);
    }

    function hitTestPreviewSculpture(clientX, clientY) {
      if (!initialized || !raycaster || !camera || !active || suspended) return false;
      if (!workPreviewState.targetOpen || workPreviewState.progress <= 0.25) return false;
      const slot = getActivePreviewSlot();
      if (!slot || !slot.active || !slot.motifGroup) return false;

      const ndc = new THREE.Vector2(
        (clientX / Math.max(viewW, 1)) * 2 - 1,
        -(clientY / Math.max(viewH, 1)) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.intersectObject(slot.motifGroup, true).length > 0) {
        return true;
      }
      if (workPreviewState.focusPos) {
        const radius = isMobile() ? 0.62 : 0.72;
        return raycaster.ray.distanceToPoint(workPreviewState.focusPos) <= radius;
      }
      return false;
    }

    function startMotifDrag(kind, id, target, e, { inPreview = false, pendingWorksDisambig = false } = {}) {
      if (!target) return false;
      motifDrag.active = true;
      motifDrag.engaged = false;
      motifDrag.pendingWorksDisambig = Boolean(pendingWorksDisambig);
      motifDrag.inPreview = Boolean(inPreview);
      motifDrag.kind = kind;
      motifDrag.id = id;
      motifDrag.target = target;
      motifDrag.pointerId = e && e.pointerId !== undefined ? e.pointerId : null;
      motifDrag.startX = e ? e.clientX : 0;
      motifDrag.startY = e ? e.clientY : 0;
      motifDrag.lastX = motifDrag.startX;
      motifDrag.lastY = motifDrag.startY;
      motifDrag.lastMoveMs = performance.now();
      motifDrag.moveDist = 0;
      target.spinVelY = (target.spinVelY || 0) * 0.2;
      if (!inPreview && typeof canvas.setPointerCapture === 'function' && e && e.pointerId !== undefined) {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch (_) {
          // Synthetic CDP/non-captured events may omit active pointer ids
        }
      }
      return true;
    }

    function beginPreviewSculptureDrag(e) {
      if (!e || !hitTestPreviewSculpture(e.clientX, e.clientY)) return false;
      const slot = getActivePreviewSlot();
      if (!slot || !slot.entry) return false;
      const kind = workPreviewState.activeKind === 'honour' ? 'honour' : 'work';
      const id = kind === 'honour' ? slot.entry.honour.id : slot.entry.work.id;
      return startMotifDrag(kind, id, slot.entry, e, { inPreview: true, pendingWorksDisambig: false });
    }

    function finishMotifDrag(e, cancelled = false) {
      if (!motifDrag.active) return;
      const wasEngaged = motifDrag.engaged;
      const wasInPreview = motifDrag.inPreview;
      const target = motifDrag.target;
      const lastMoveMs = motifDrag.lastMoveMs;
      const pointerId = motifDrag.pointerId;

      if (!wasInPreview && typeof canvas.releasePointerCapture === 'function' && pointerId !== null) {
        try {
          if (!canvas.hasPointerCapture || canvas.hasPointerCapture(pointerId)) {
            canvas.releasePointerCapture(pointerId);
          }
        } catch (_) {
          // Ignore release mismatch
        }
      }

      motifDrag.active = false;
      motifDrag.engaged = false;
      motifDrag.pendingWorksDisambig = false;
      motifDrag.inPreview = false;
      motifDrag.kind = null;
      motifDrag.id = null;
      motifDrag.target = null;
      motifDrag.pointerId = null;
      document.body.style.cursor = '';

      if (target) {
        if (cancelled || isReduced()) {
          target.spinVelY = 0;
        } else if (wasEngaged) {
          swipeState.suppressClickUntil = performance.now() + 280;
          if (performance.now() - lastMoveMs > 95) {
            target.spinVelY = (target.spinVelY || 0) * 0.35;
          }
        }
      }

      if (!wasInPreview) {
        if (e && typeof e.clientX === 'number') {
          updateHoverFromPointer(e.clientX, e.clientY);
        } else {
          canvas.style.cursor = 'default';
        }
      }
    }

    function updateHoverFromPointer(clientX, clientY) {
      if (starPhysics.dragging || motifDrag.engaged) {
        canvas.style.cursor = 'grabbing';
        return;
      }
      if (shelfState.dragging) {
        canvas.style.cursor = 'grabbing';
        return;
      }
      const hit = pickHit(clientX, clientY);
      if (!hit) {
        starPhysics.hovering = false;
        hoveredKey = null;
        const canGrabShelf =
          currentStation === 'works' && !isPreviewBlocking() && shelfState.maxShelf > 0;
        canvas.style.cursor = canGrabShelf ? 'grab' : 'default';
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
        canvas.style.cursor = 'grab';
      } else if (hit.kind === 'honour') {
        hoveredKey = `honour:${hit.honourId}`;
        canvas.style.cursor = 'grab';
      } else if (hit.kind === 'contact') {
        hoveredKey = `contact:${hit.contactKey}`;
        canvas.style.cursor = (hit.contactKey === 'email' && envelopeState.targetOpen) ? 'pointer' : 'grab';
      } else {
        hoveredKey = null;
        canvas.style.cursor = 'default';
      }
    }

    function onWindowPointerMove(e) {
      if (!active || suspended) return;
      if (desktopPan.mode === 'pan-pending' || desktopPan.mode === 'pan') {
        if (desktopPan.pointerId !== null && e.pointerId !== undefined && e.pointerId !== desktopPan.pointerId) {
          return;
        }
        const totalDx = e.clientX - desktopPan.startX;
        const totalDy = e.clientY - desktopPan.startY;
        desktopPan.moveDist = Math.hypot(totalDx, totalDy);
        if (desktopPan.mode === 'pan-pending') {
          if (desktopPan.moveDist < 5) {
            desktopPan.lastX = e.clientX;
            desktopPan.lastY = e.clientY;
            return;
          }
          desktopPan.mode = 'pan';
          canvas.style.cursor = 'grabbing';
          document.body.style.cursor = 'grabbing';
        }
        const dx = e.clientX - desktopPan.lastX;
        const dy = e.clientY - desktopPan.lastY;
        const worldPerPx = getWorldPanScale();
        viewInspect.targetPanX -= dx * worldPerPx;
        viewInspect.targetPanY += dy * worldPerPx;
        desktopPan.lastX = e.clientX;
        desktopPan.lastY = e.clientY;
        swipeState.suppressClickUntil = performance.now() + 260;
        if (isReduced()) renderOneFrame();
        else syncLoop();
        return;
      }
      if (motifDrag.active) {
        if (motifDrag.pointerId !== null && e.pointerId !== undefined && e.pointerId !== motifDrag.pointerId) {
          return;
        }
        const dx = e.clientX - motifDrag.lastX;
        const dy = e.clientY - motifDrag.lastY;
        const totalDx = e.clientX - motifDrag.startX;
        const totalDy = e.clientY - motifDrag.startY;
        motifDrag.moveDist = Math.hypot(totalDx, totalDy);

        if (!motifDrag.engaged) {
          if (motifDrag.moveDist < MOTIF_DRAG_THRESHOLD_PX) {
            motifDrag.lastX = e.clientX;
            motifDrag.lastY = e.clientY;
            return;
          }
          if (motifDrag.pendingWorksDisambig && Math.abs(totalDy) > Math.abs(totalDx) * 1.18) {
            const pId = motifDrag.pointerId;
            const sX = motifDrag.startX;
            const sY = motifDrag.startY;
            if (typeof canvas.releasePointerCapture === 'function' && pId !== null) {
              try {
                if (!canvas.hasPointerCapture || canvas.hasPointerCapture(pId)) {
                  canvas.releasePointerCapture(pId);
                }
              } catch (_) {}
            }
            motifDrag.active = false;
            motifDrag.engaged = false;
            motifDrag.pendingWorksDisambig = false;
            motifDrag.kind = null;
            motifDrag.id = null;
            motifDrag.target = null;
            motifDrag.pointerId = null;

            shelfState.dragging = true;
            shelfState.pointerId = pId;
            shelfState.startX = sX;
            shelfState.startY = sY;
            shelfState.lastX = sX;
            shelfState.lastY = sY;
            shelfState.lastMoveMs = performance.now();
            shelfState.moveDist = 0;
            shelfState.velocity = 0;
            canvas.style.cursor = 'grabbing';
          } else {
            motifDrag.engaged = true;
            motifDrag.pendingWorksDisambig = false;
            motifDrag.lastMoveMs = performance.now();
            if (!motifDrag.inPreview) canvas.style.cursor = 'grabbing';
            document.body.style.cursor = 'grabbing';
          }
        }

        if (motifDrag.active && motifDrag.engaged && motifDrag.target) {
          const sens = isMobile() ? 0.0145 : 0.0125;
          const dY = dx * sens;
          motifDrag.target.spinAngle = (motifDrag.target.spinAngle || 0) + dY;
          const nowMs = performance.now();
          const segDt = Math.max((nowMs - motifDrag.lastMoveMs) / 1000, 0.008);
          const instVelY = clamp(dY / segDt, -16, 16);
          motifDrag.target.spinVelY = (motifDrag.target.spinVelY || 0) * 0.52 + instVelY * 0.48;
          motifDrag.lastX = e.clientX;
          motifDrag.lastY = e.clientY;
          motifDrag.lastMoveMs = nowMs;
          if (isReduced()) {
            renderOneFrame();
          } else {
            syncLoop();
          }
          return;
        }
      }
      if (shelfState.dragging && currentStation === 'works') {
        if (shelfState.pointerId !== null && e.pointerId !== undefined && e.pointerId !== shelfState.pointerId) {
          return;
        }
        const dx = e.clientX - shelfState.lastX;
        const dy = e.clientY - shelfState.lastY;
        shelfState.moveDist += Math.hypot(dx, dy);
        if (shelfState.moveDist > 8 && shelfState.maxShelf > 0) {
          const dragSens = isMobile() ? 0.0052 : 0.0044;
          const deltaShelf = -dy * dragSens;
          shelfState.target = clamp(shelfState.target + deltaShelf, 0, shelfState.maxShelf);
          shelfState.freeScrolling = false;
          const nowMs = performance.now();
          const segDt = Math.max((nowMs - shelfState.lastMoveMs) / 1000, 0.008);
          const instVel = clamp(deltaShelf / segDt, -6, 6);
          shelfState.velocity = shelfState.velocity * 0.5 + instVel * 0.5;
          shelfState.lastMoveMs = nowMs;
          if (isReduced()) {
            shelfState.current = shelfState.target;
            shelfState.velocity = 0;
            renderOneFrame();
          }
        }
        shelfState.lastX = e.clientX;
        shelfState.lastY = e.clientY;
        return;
      }
      if (!starPhysics.dragging) return;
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
      if (!active || suspended || starPhysics.dragging || shelfState.dragging || motifDrag.active || desktopPan.mode !== 'none') return;
      if (swipeState.down && Math.abs(e.clientX - swipeState.startX) > 14) {
        swipeState.moved = true;
      }
      updateHoverFromPointer(e.clientX, e.clientY);
    }

    function onCanvasPointerDown(e) {
      if (!active || suspended) return;
      if (touchInspect.mode === 'pinch' || touchInspect.mode === 'pan') return;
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
      if (currentStation === 'works' && !isPreviewBlocking()) {
        const hit = pickHit(e.clientX, e.clientY);
        if (hit && hit.kind === 'work') {
          const idx = findWorkIndex(hit.workId);
          const entry = idx >= 0 ? workEntries[idx] : null;
          if (entry) {
            startMotifDrag('work', entry.work.id, entry, e, {
              inPreview: false,
              pendingWorksDisambig: shelfState.maxShelf > 0,
            });
            swipeState.down = true;
            swipeState.startX = e.clientX;
            swipeState.startY = e.clientY;
            swipeState.moved = false;
            return;
          }
        }
        if (e.pointerType !== 'touch' && e.button === 0 && viewInspect.zoom > 1.03 && camState.flightT >= 0.90) {
          desktopPan.mode = 'pan-pending';
          desktopPan.pointerId = e.pointerId !== undefined ? e.pointerId : null;
          desktopPan.startX = e.clientX;
          desktopPan.startY = e.clientY;
          desktopPan.lastX = e.clientX;
          desktopPan.lastY = e.clientY;
          desktopPan.moveDist = 0;
          return;
        }
        shelfState.dragging = true;
        shelfState.pointerId = e.pointerId !== undefined ? e.pointerId : null;
        shelfState.startX = e.clientX;
        shelfState.startY = e.clientY;
        shelfState.lastX = e.clientX;
        shelfState.lastY = e.clientY;
        shelfState.lastMoveMs = performance.now();
        shelfState.moveDist = 0;
        shelfState.velocity = 0;
        if (shelfState.maxShelf > 0) {
          canvas.style.cursor = 'grabbing';
        }
      }
      if (currentStation === 'honours' && !isPreviewBlocking()) {
        const hit = pickHit(e.clientX, e.clientY);
        if (hit && hit.kind === 'honour') {
          const idx = findHonourIndex(hit.honourId);
          const entry = idx >= 0 ? honourEntries[idx] : null;
          if (entry) {
            e.preventDefault();
            startMotifDrag('honour', entry.honour.id, entry, e, { inPreview: false });
            return;
          }
        }
      }
      if (currentStation === 'contact') {
        const hit = pickHit(e.clientX, e.clientY);
        if (hit && hit.kind === 'contact' && !(hit.contactKey === 'email' && envelopeState.targetOpen)) {
          const cs = contactStations.find((c) => c.key === hit.contactKey);
          if (cs) {
            e.preventDefault();
            startMotifDrag('contact', cs.key, cs, e, { inPreview: false });
            return;
          }
        }
      }
      if (
        e.pointerType !== 'touch' &&
        e.button === 0 &&
        currentStation !== 'works' &&
        !isPreviewBlocking() &&
        !(currentStation === 'contact' && envelopeState.targetOpen) &&
        camState.flightT >= 0.90
      ) {
        const hitBgCheck = pickHit(e.clientX, e.clientY);
        if (!hitBgCheck) {
          desktopPan.mode = 'pan-pending';
          desktopPan.pointerId = e.pointerId !== undefined ? e.pointerId : null;
          desktopPan.startX = e.clientX;
          desktopPan.startY = e.clientY;
          desktopPan.lastX = e.clientX;
          desktopPan.lastY = e.clientY;
          desktopPan.moveDist = 0;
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
      if (desktopPan.mode !== 'none') {
        const wasPan = desktopPan.mode === 'pan';
        desktopPan.mode = 'none';
        desktopPan.pointerId = null;
        document.body.style.cursor = '';
        if (wasPan) {
          swipeState.suppressClickUntil = performance.now() + 260;
        }
        if (e && typeof e.clientX === 'number') {
          updateHoverFromPointer(e.clientX, e.clientY);
        } else {
          canvas.style.cursor = 'default';
        }
        return;
      }
      if (starPhysics.dragging) {
        finishStarDrag(e, false);
        return;
      }
      if (motifDrag.active) {
        const wasEngaged = motifDrag.engaged;
        const dx = e.clientX - motifDrag.startX;
        const dy = e.clientY - motifDrag.startY;
        finishMotifDrag(e, false);
        if (!wasEngaged && isMobile() && currentStation === 'works' && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          swipeState.suppressClickUntil = performance.now() + 260;
          stepShelf(dx < 0 ? 1 : -1);
        }
        swipeState.down = false;
        return;
      }
      if (shelfState.dragging) {
        const dx = e.clientX - shelfState.startX;
        const dy = e.clientY - shelfState.startY;
        const wasDrag = shelfState.moveDist >= 8;
        shelfState.dragging = false;
        shelfState.pointerId = null;
        if (wasDrag) {
          swipeState.suppressClickUntil = performance.now() + 260;
          if (shelfState.maxShelf > 0) {
            const flickBias = (performance.now() - shelfState.lastMoveMs < 110)
              ? clamp(shelfState.velocity * 0.22, -0.45, 0.45)
              : 0;
            const snapped = clamp(Math.round(shelfState.target + flickBias), 0, shelfState.maxShelf);
            goToShelf(snapped, false);
          }
        } else if (isMobile() && currentStation === 'works' && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          swipeState.suppressClickUntil = performance.now() + 260;
          stepShelf(dx < 0 ? 1 : -1);
        }
        swipeState.down = false;
        updateHoverFromPointer(e.clientX, e.clientY);
        return;
      }
      if (!swipeState.down) return;
      const dx = e.clientX - swipeState.startX;
      swipeState.down = false;

      if (isMobile() && currentStation === 'works' && Math.abs(dx) > 42) {
        swipeState.suppressClickUntil = performance.now() + 260;
        stepShelf(dx < 0 ? 1 : -1);
      }
    }

    function onCanvasPointerCancel(e) {
      if (desktopPan.mode !== 'none') {
        desktopPan.mode = 'none';
        desktopPan.pointerId = null;
        document.body.style.cursor = '';
      }
      if (starPhysics.dragging) {
        finishStarDrag(e, true);
      }
      if (motifDrag.active) {
        finishMotifDrag(e, true);
      }
      if (shelfState.dragging && shelfState.maxShelf > 0) {
        goToShelf(Math.round(shelfState.target), false);
      }
      shelfState.dragging = false;
      shelfState.pointerId = null;
      swipeState.down = false;
    }

    function onWorksWheel(e) {
      if (!active || suspended || !initialized) return;
      if (isPreviewBlocking() || modalPaused || (currentStation === 'contact' && envelopeState.targetOpen)) return;
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('.about-panel')) return;

      let dy = e.deltaY || 0;
      if (Math.abs(dy) < 0.01 && Math.abs(e.deltaX || 0) > 0.01) {
        dy = e.deltaX;
      }
      if (Math.abs(dy) < 0.01) return;
      if (e.deltaMode === 1) dy *= 32;
      else if (e.deltaMode === 2) dy *= 240;

      const isZoomGesture = e.ctrlKey || e.metaKey || e.altKey;
      if (currentStation === 'works' && !isZoomGesture) {
        e.preventDefault();
        if (shelfState.maxShelf <= 0) return;

        const WHEEL_TO_SHELF = 0.0046;
        shelfState.target = clamp(shelfState.target + dy * WHEEL_TO_SHELF, 0, shelfState.maxShelf);
        shelfState.freeScrolling = true;
        shelfState.lastInputMs = performance.now();
        if (isReduced()) {
          shelfState.current = shelfState.target;
          shelfState.velocity = 0;
          renderOneFrame();
          updateYearMarkerUI();
        } else {
          syncLoop();
        }
        return;
      }

      if (camState.flightT < 0.88) return;
      e.preventDefault();
      const nextZoom = clamp(viewInspect.targetZoom * Math.exp(-dy * 0.0022), VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
      viewInspect.targetZoom = nextZoom;
      if (nextZoom <= 1.02 && dy > 0) {
        viewInspect.targetPanX *= 0.6;
        viewInspect.targetPanY *= 0.6;
      }
      if (isReduced()) renderOneFrame();
      else syncLoop();
    }

    function onWorksKeyDown(e) {
      if (!active || suspended || !initialized) return;
      if (isPreviewBlocking() || modalPaused) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (document.activeElement && document.activeElement.isContentEditable)) {
        return;
      }

      if (e.key === '0' && viewInspect.isModified) {
        e.preventDefault();
        resetView(false);
        return;
      }
      if ((e.key === '=' || e.key === '+') && !(currentStation === 'contact' && envelopeState.targetOpen)) {
        e.preventDefault();
        viewInspect.targetZoom = clamp(viewInspect.targetZoom + 0.18, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
        if (isReduced()) renderOneFrame();
        else syncLoop();
        return;
      }
      if ((e.key === '-' || e.key === '_') && viewInspect.targetZoom > VIEW_ZOOM_MIN + 0.01) {
        e.preventDefault();
        const nextZoom = clamp(viewInspect.targetZoom - 0.18, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
        viewInspect.targetZoom = nextZoom;
        if (nextZoom <= 1.02) {
          viewInspect.targetPanX = 0;
          viewInspect.targetPanY = 0;
        }
        if (isReduced()) renderOneFrame();
        else syncLoop();
        return;
      }

      if (currentStation !== 'works') return;

      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        stepShelf(1);
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        stepShelf(-1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        stepShelf(1);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        stepShelf(-1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToShelf(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        goToShelf(shelfState.maxShelf);
      }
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
      } else if (currentStation === 'honours' && hit.kind === 'honour') {
        if (typeof onOpenHonour === 'function') onOpenHonour(hit.honourId);
      } else if (currentStation === 'contact' && hit.kind === 'contact') {
        if (typeof onContactAction === 'function') onContactAction(hit.contactKey);
      }
    }

    function getWorldPanScale() {
      if (!camera || !camState.pos || !camState.target) return 0.01;
      const dist = Math.max(camera.position.distanceTo(camState.target), 2.0);
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad((camera.fov || getBaseFov()) * 0.5));
      return (2 * dist * tanHalfFov) / Math.max(viewH, 1);
    }

    function cancelActivePointerDragsForTouch() {
      if (starPhysics.dragging) finishStarDrag(null, true);
      if (motifDrag.active) finishMotifDrag(null, true);
      shelfState.dragging = false;
      shelfState.pointerId = null;
      swipeState.down = false;
    }

    function onCanvasTouchStart(e) {
      if (!active || suspended || !initialized || modalPaused) return;
      if (isPreviewBlocking() || (currentStation === 'contact' && envelopeState.targetOpen)) return;
      if (camState.flightT < 0.92) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        cancelActivePointerDragsForTouch();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        touchInspect.mode = 'pinch';
        touchInspect.startDist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        touchInspect.startZoom = viewInspect.targetZoom;
        touchInspect.lastMidX = (t0.clientX + t1.clientX) * 0.5;
        touchInspect.lastMidY = (t0.clientY + t1.clientY) * 0.5;
        touchInspect.moveDist = 99;
        swipeState.suppressClickUntil = performance.now() + 340;
        syncLoop();
        return;
      }

      if (e.touches.length === 1) {
        if (starPhysics.dragging || motifDrag.active) {
          touchInspect.mode = 'none';
          return;
        }
        const t = e.touches[0];
        const hit = pickHit(t.clientX, t.clientY);
        if (hit) {
          if ((currentStation === 'overview' || currentStation === 'about') && hit.kind === 'star') {
            touchInspect.mode = 'none';
            return;
          }
          if (currentStation === 'works' && hit.kind === 'work') {
            touchInspect.mode = 'none';
            return;
          }
          if (currentStation === 'honours' && hit.kind === 'honour') {
            touchInspect.mode = 'none';
            return;
          }
          if (currentStation === 'contact' && hit.kind === 'contact') {
            touchInspect.mode = 'none';
            return;
          }
        }
        if (currentStation === 'works' && shelfState.maxShelf > 0 && viewInspect.zoom <= 1.03) {
          touchInspect.mode = 'none';
          return;
        }

        touchInspect.mode = 'pan-pending';
        touchInspect.startX = t.clientX;
        touchInspect.startY = t.clientY;
        touchInspect.lastX = t.clientX;
        touchInspect.lastY = t.clientY;
        touchInspect.moveDist = 0;
      }
    }

    function onCanvasTouchMove(e) {
      if (!active || suspended || !initialized || modalPaused) return;
      if (isPreviewBlocking() || (currentStation === 'contact' && envelopeState.targetOpen)) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const midX = (t0.clientX + t1.clientX) * 0.5;
        const midY = (t0.clientY + t1.clientY) * 0.5;
        if (touchInspect.mode !== 'pinch') {
          cancelActivePointerDragsForTouch();
          touchInspect.mode = 'pinch';
          touchInspect.startDist = dist;
          touchInspect.startZoom = viewInspect.targetZoom;
          touchInspect.lastMidX = midX;
          touchInspect.lastMidY = midY;
        } else {
          const ratio = dist / Math.max(touchInspect.startDist, 12);
          viewInspect.targetZoom = clamp(touchInspect.startZoom * ratio, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
          const worldPerPx = getWorldPanScale();
          const dx = midX - touchInspect.lastMidX;
          const dy = midY - touchInspect.lastMidY;
          viewInspect.targetPanX -= dx * worldPerPx;
          viewInspect.targetPanY += dy * worldPerPx;
          touchInspect.lastMidX = midX;
          touchInspect.lastMidY = midY;
        }
        swipeState.suppressClickUntil = performance.now() + 340;
        if (isReduced()) renderOneFrame();
        else syncLoop();
        return;
      }

      if (e.touches.length === 1 && (touchInspect.mode === 'pan-pending' || touchInspect.mode === 'pan')) {
        if (starPhysics.dragging || motifDrag.active) {
          touchInspect.mode = 'none';
          return;
        }
        const t = e.touches[0];
        const totalDx = t.clientX - touchInspect.startX;
        const totalDy = t.clientY - touchInspect.startY;
        touchInspect.moveDist = Math.hypot(totalDx, totalDy);

        if (touchInspect.mode === 'pan-pending') {
          if (touchInspect.moveDist < 8) {
            touchInspect.lastX = t.clientX;
            touchInspect.lastY = t.clientY;
            return;
          }
          if (currentStation === 'works' && shelfState.maxShelf > 0 && Math.abs(totalDy) > Math.abs(totalDx) * 1.15) {
            touchInspect.mode = 'none';
            return;
          }
          shelfState.dragging = false;
          shelfState.pointerId = null;
          swipeState.down = false;
          touchInspect.mode = 'pan';
        }

        e.preventDefault();
        const dx = t.clientX - touchInspect.lastX;
        const dy = t.clientY - touchInspect.lastY;
        const worldPerPx = getWorldPanScale();
        viewInspect.targetPanX -= dx * worldPerPx;
        viewInspect.targetPanY += dy * worldPerPx;
        touchInspect.lastX = t.clientX;
        touchInspect.lastY = t.clientY;
        swipeState.suppressClickUntil = performance.now() + 280;
        if (isReduced()) renderOneFrame();
        else syncLoop();
      }
    }

    function onCanvasTouchEnd(e) {
      if (e.touches.length >= 2) {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        touchInspect.mode = 'pinch';
        touchInspect.startDist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        touchInspect.startZoom = viewInspect.targetZoom;
        touchInspect.lastMidX = (t0.clientX + t1.clientX) * 0.5;
        touchInspect.lastMidY = (t0.clientY + t1.clientY) * 0.5;
        return;
      }

      if (e.touches.length === 1 && touchInspect.mode === 'pinch') {
        const t = e.touches[0];
        touchInspect.mode = 'pan';
        touchInspect.startX = t.clientX;
        touchInspect.startY = t.clientY;
        touchInspect.lastX = t.clientX;
        touchInspect.lastY = t.clientY;
        touchInspect.moveDist = 12;
        swipeState.suppressClickUntil = performance.now() + 280;
        return;
      }

      if (e.touches.length === 0) {
        const prevMode = touchInspect.mode;
        const prevMove = touchInspect.moveDist;
        const changedTouch = e.changedTouches && e.changedTouches[0];
        touchInspect.mode = 'none';
        touchInspect.startDist = 0;

        if (prevMode === 'pan' || prevMode === 'pinch') {
          swipeState.suppressClickUntil = performance.now() + 280;
          return;
        }

        if (prevMode === 'pan-pending' && prevMove < 10 && changedTouch && viewInspect.isModified) {
          const nowMs = performance.now();
          const dtTap = nowMs - touchInspect.lastTapMs;
          const distTap = Math.hypot(changedTouch.clientX - touchInspect.lastTapX, changedTouch.clientY - touchInspect.lastTapY);
          if (dtTap > 0 && dtTap < 320 && distTap < 36) {
            touchInspect.lastTapMs = 0;
            swipeState.suppressClickUntil = nowMs + 300;
            resetView(false);
            return;
          }
          touchInspect.lastTapMs = nowMs;
          touchInspect.lastTapX = changedTouch.clientX;
          touchInspect.lastTapY = changedTouch.clientY;
        }
      }
    }

    function onCanvasTouchCancel() {
      touchInspect.mode = 'none';
      touchInspect.startDist = 0;
    }

    function onCanvasDblClick(e) {
      if (!active || suspended || !initialized || !viewInspect.isModified) return;
      const hit = pickHit(e.clientX, e.clientY);
      if (!hit) {
        resetView(false);
      }
    }

    canvas.addEventListener('pointermove', onCanvasPointerMove, { passive: true });
    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    canvas.addEventListener('pointerdown', onCanvasPointerDown, { passive: false });
    window.addEventListener('pointerup', onCanvasPointerUp, { passive: true });
    window.addEventListener('pointercancel', onCanvasPointerCancel, { passive: true });
    canvas.addEventListener('touchstart', onCanvasTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onCanvasTouchMove, { passive: false });
    canvas.addEventListener('touchend', onCanvasTouchEnd, { passive: true });
    canvas.addEventListener('touchcancel', onCanvasTouchCancel, { passive: true });
    section.addEventListener('wheel', onWorksWheel, { passive: false });
    window.addEventListener('keydown', onWorksKeyDown);
    canvas.addEventListener('click', onCanvasClick);
    canvas.addEventListener('dblclick', onCanvasDblClick);
    canvas.addEventListener('pointerleave', () => {
      if (!starPhysics.dragging && !shelfState.dragging && !motifDrag.active && desktopPan.mode === 'none') {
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
        resetView(true);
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
        updateYearMarkerUI();
      }, 110);
    }

    window.addEventListener('resize', onResize, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onResize, { passive: true });
    }
    document.addEventListener('visibilitychange', syncLoop);
    if (prefersReducedMotion && typeof prefersReducedMotion.addEventListener === 'function') {
      prefersReducedMotion.addEventListener('change', syncLoop);
    }

    /* ----------------------------------------------------------------------
       10. Public API
       ---------------------------------------------------------------------- */
    function applyWorksDatasetForMode(mode) {
      const normalizedMode = mode === 'fun' ? 'fun' : 'research';
      currentWorksMode = normalizedMode;
      const sourceList = normalizedMode === 'fun' ? funWorksData : researchWorksData;
      worksData = sourceList;

      workEntries.length = 0;
      sourceList.forEach((work, idx) => {
        workEntries.push({
          work,
          index: idx,
          overviewShelfPos: THREE ? new THREE.Vector3() : { x: 0, y: 0, z: 0 },
          overviewFloatPos: THREE ? new THREE.Vector3() : { x: 0, y: 0, z: 0 },
          overviewScale: 1.0,
          hoverEnergy: 0,
          spinAngle: idx * 1.15,
          spinVelY: 0,
        });
      });

      shelfState.current = 0;
      shelfState.target = 0;
      shelfState.velocity = 0;
      shelfState.maxShelf = computeMaxShelf(workEntries.length);

      if (initialized && scene && sceneMats) {
        if (!worksWingGroup) {
          buildWorksWing(sceneMats);
        } else {
          workSlots.forEach((s) => {
            s.boundWorkId = null;
            clearSlot(s);
          });
          ensureWorkPool(sceneMats);
        }
        updateShelfLayout();
        buildProjectedDomItems();
        syncVirtualizedWorkSlots();
        updateYearMarkerUI();
      } else {
        updateYearMarkerUI();
      }
    }

    function setWorksData(works) {
      researchWorksData = sortWorksChronologically(Array.isArray(works) ? works : []);
      if (currentWorksMode === 'research') {
        applyWorksDatasetForMode('research');
        if (initialized && scene && sceneMats) {
          if (currentStation === 'works') {
            flyToStation('works', true);
          }
          if (active && !suspended) {
            renderOneFrame();
          }
        }
      }
    }

    function setFunWorksData(funWorks) {
      funWorksData = sortWorksChronologically(Array.isArray(funWorks) ? funWorks : []);
      if (currentWorksMode === 'fun') {
        applyWorksDatasetForMode('fun');
        if (initialized && scene && sceneMats) {
          if (currentStation === 'works') {
            flyToStation('works', true);
          }
          if (active && !suspended) {
            renderOneFrame();
          }
        }
      }
    }

    function setWorksMode(mode, { instant = false } = {}) {
      const nextMode = mode === 'fun' ? 'fun' : 'research';
      if (
        nextMode === currentWorksMode &&
        (!worksModeTransition.active || worksModeTransition.targetMode === nextMode)
      ) {
        return currentWorksMode;
      }

      hoveredKey = null;
      if (motifDrag.active && motifDrag.kind === 'work') {
        finishMotifDrag(null, true);
      }

      const canAnimate =
        !instant &&
        !isReduced() &&
        initialized &&
        active &&
        !suspended &&
        currentStation === 'works' &&
        !isPreviewBlocking();

      if (!canAnimate) {
        worksModeTransition.active = false;
        worksModeTransition.phase = 'idle';
        worksModeTransition.targetMode = nextMode;
        worksModeTransition.slideOffsetX = 0;
        worksModeTransition.fadeAlpha = 1;
        worksModeTransition.jewelMix = nextMode === 'fun' ? 1.0 : 0.0;
        applyWorksDatasetForMode(nextMode);
        if (initialized && active && !suspended) {
          renderOneFrame();
        }
        return currentWorksMode;
      }

      worksModeTransition.active = true;
      worksModeTransition.phase = 'out';
      worksModeTransition.targetMode = nextMode;
      worksModeTransition.direction = nextMode === 'fun' ? 1 : -1;
      worksModeTransition.startMs = performance.now();
      worksModeTransition.slideOffsetX = 0;
      worksModeTransition.fadeAlpha = 1;
      syncLoop();
      return nextMode;
    }

    function stepShelf(delta) {
      if (workEntries.length <= getItemsPerShelf() || shelfState.maxShelf <= 0) return;
      const curIdx = Math.round(shelfState.target);
      const nextIdx = clamp(curIdx + delta, 0, shelfState.maxShelf);
      goToShelf(nextIdx, false);
    }

    function setHonoursData(honours) {
      const sorted = sortWorksChronologically(Array.isArray(honours) ? honours : []);
      honoursData = sorted;

      honourEntries.length = 0;
      sorted.forEach((honour, idx) => {
        honourEntries.push({
          honour,
          index: idx,
          overviewShelfPos: THREE ? new THREE.Vector3() : { x: 0, y: 0, z: 0 },
          overviewFloatPos: THREE ? new THREE.Vector3() : { x: 0, y: 0, z: 0 },
          overviewScale: 0.96,
          hoverEnergy: 0,
          spinAngle: idx % 2 === 0 ? 0.08 : -0.18,
          spinVelY: 0,
        });
      });

      if (initialized && scene && honoursMats) {
        if (!honoursWingGroup) {
          buildHonoursWing(honoursMats);
        } else {
          honourSlots.forEach((s) => {
            s.boundHonourId = null;
            clearHonourSlot(s);
          });
          ensureHonourPool(honoursMats);
        }
        updateShelfLayout();
        buildProjectedDomItems();
        syncSingleHonourShelf();
        if (currentStation === 'honours') {
          flyToStation('honours', true);
        }
        if (active && !suspended) {
          renderOneFrame();
        }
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
      currentStation = ['overview', 'works', 'about', 'honours', 'contact'].includes(station) ? station : 'overview';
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
      focusedHonourId = null;
      touchInspect.mode = 'none';
      touchInspect.startDist = 0;
      resetView(true);
      starPhysics.dragging = false;
      starPhysics.hovering = false;
      starPhysics.pointerId = null;
      if (motifDrag.active) {
        finishMotifDrag(null, true);
      }
      shelfState.dragging = false;
      shelfState.pointerId = null;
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
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onCanvasPointerUp);
      window.removeEventListener('pointercancel', onCanvasPointerCancel);
      canvas.removeEventListener('touchstart', onCanvasTouchStart);
      canvas.removeEventListener('touchmove', onCanvasTouchMove);
      canvas.removeEventListener('touchend', onCanvasTouchEnd);
      canvas.removeEventListener('touchcancel', onCanvasTouchCancel);
      window.removeEventListener('keydown', onWorksKeyDown);
      section.removeEventListener('wheel', onWorksWheel);
      canvas.removeEventListener('dblclick', onCanvasDblClick);
      window.removeEventListener('resize', onResize);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', onResize);
      }
      document.removeEventListener('visibilitychange', syncLoop);
      shelfDecks.forEach((d) => {
        if (d.slabMesh && d.slabMesh.geometry) d.slabMesh.geometry.dispose();
        if (d.trimMesh && d.trimMesh.geometry) d.trimMesh.geometry.dispose();
      });
      if (floorCutoutState) {
        if (floorCutoutState.rimMesh && floorCutoutState.rimMesh.geometry) floorCutoutState.rimMesh.geometry.dispose();
        if (floorCutoutState.cavityMesh && floorCutoutState.cavityMesh.geometry) floorCutoutState.cavityMesh.geometry.dispose();
        if (floorCutoutState.goldTrimMesh && floorCutoutState.goldTrimMesh.geometry) floorCutoutState.goldTrimMesh.geometry.dispose();
      }
      if (honoursTrophyShelfState) {
        ['slabMesh', 'causticStreakMesh', 'trimMesh'].forEach((k) => {
          if (honoursTrophyShelfState[k] && honoursTrophyShelfState[k].geometry) {
            honoursTrophyShelfState[k].geometry.dispose();
          }
        });
      }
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

    function onPageHide(e) {
      if (e && e.persisted) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        return;
      }
      dispose();
    }

    function onPageShow(e) {
      if (e && e.persisted && !disposed && active && !suspended) {
        syncLoop();
        renderOneFrame();
      }
    }

    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);

    return {
      setWorksData,
      setFunWorksData,
      setWorksMode,
      getWorksMode: () => currentWorksMode,
      resetView,
      getViewState,
      setHonoursData,
      prepare,
      activate,
      suspend,
      setPortalTransit,
      setModalPaused,
      goToStation: (st, instant = false) => flyToStation(st, instant),
      getCurrentStation: () => currentStation,
      getCurrentShelf: () => clamp(Math.round(shelfState.target), 0, Math.max(0, getShelfCount(workEntries.length) - 1)),
      getCurrentHonoursShelf: () => 0,
      focusWorkById,
      focusHonourById,
      whenBackdropReady,
      stepShelf,
      stepWorkGlide: stepShelf,
      stepMobileWork: stepShelf,
      goToShelf,
      glideToDepth: goToShelf,
      highlightStation,
      pulseContactEmblem,
      toggleEmailEnvelope,
      setEmailEnvelopeOpen,
      isEmailEnvelopeOpen: () => envelopeState.targetOpen,
      openWorkPreview,
      openHonourPreview,
      closeWorkPreview,
      getPreviewWorkId: () => (workPreviewState.targetOpen ? workPreviewState.activeWorkId : null),
      hitTestPreviewSculpture,
      beginPreviewSculptureDrag,
      wasRecentMotifDrag: () => performance.now() < swipeState.suppressClickUntil,
      isMotifDragging: () => Boolean(motifDrag.engaged),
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
      getDebugStats: () => {
        let activeMeshCount = 0;
        let activeLabelCount = 0;
        for (let i = 0; i < workSlots.length; i += 1) {
          const s = workSlots[i];
          if (s.active && s.root.visible) activeMeshCount += 1;
          if (s.placardEl && parseFloat(s.placardEl.style.opacity || '0') > 0.02) activeLabelCount += 1;
        }
        let honoursActiveMeshCount = 0;
        let honoursActiveLabelCount = 0;
        let honoursRevealedTitleCount = 0;
        for (let i = 0; i < honourSlots.length; i += 1) {
          const s = honourSlots[i];
          if (s.active && s.root.visible) honoursActiveMeshCount += 1;
          if (s.placardEl && parseFloat(s.placardEl.style.opacity || '0') > 0.02) {
            honoursActiveLabelCount += 1;
            if (s.placardEl.classList.contains('is-revealed')) honoursRevealedTitleCount += 1;
          }
        }
        const shelfTopWorldY = honoursShelfRoot ? honoursShelfRoot.position.y + EXACT_HONOURS_SHELF_TOP_Y : 0;
        const totalShelves = getShelfCount(workEntries.length);
        const currentShelfIdx = clamp(Math.round(shelfState.current), 0, Math.max(0, totalShelves - 1));
        const visibleShelfOffsets = shelfDecks
          .filter((d) => d.group && d.group.visible && d.shelfIdx >= 0)
          .map((d) => ({
            shelfIdx: d.shelfIdx,
            localY: Number(d.group.position.y.toFixed(3)),
            opacity: Number(d.slabMat.opacity.toFixed(3)),
          }));
        const contactScreenPositions = (camera && contactStations.length > 0)
          ? contactStations.map((cs) => {
            const proj = cs.pos.clone().project(camera);
            const sx = (proj.x * 0.5 + 0.5) * viewW;
            const sy = (-proj.y * 0.5 + 0.5) * viewH;
            return {
              key: cs.key,
              screenX: Number(sx.toFixed(1)),
              screenY: Number(sy.toFixed(1)),
              normY: Number((sy / Math.max(viewH, 1)).toFixed(3)),
              worldY: Number(cs.pos.y.toFixed(3)),
              spinAngle: Number((cs.spinAngle || 0).toFixed(4)),
              spinVelY: Number((cs.spinVelY || 0).toFixed(4)),
              rotX: Number(cs.emblemGroup.rotation.x.toFixed(4)),
              rotZ: Number(cs.emblemGroup.rotation.z.toFixed(4)),
            };
          })
          : [];
        const worksScreenPositions = (camera && workSlots.length > 0)
          ? workSlots
            .filter((s) => s.active && s.root.visible && s.depthFade > 0.15)
            .map((s) => {
              const proj = s.root.position.clone().project(camera);
              return {
                id: s.entry ? s.entry.work.id : '',
                screenX: Number(((proj.x * 0.5 + 0.5) * viewW).toFixed(1)),
                screenY: Number(((-proj.y * 0.5 + 0.5) * viewH).toFixed(1)),
                spinAngle: Number((s.entry ? s.entry.spinAngle : 0).toFixed(4)),
                spinVelY: Number((s.entry ? (s.entry.spinVelY || 0) : 0).toFixed(4)),
                rotX: Number(s.motifGroup.rotation.x.toFixed(4)),
                rotZ: Number(s.motifGroup.rotation.z.toFixed(4)),
                tiltRotX: Number((s.tiltGroup ? s.tiltGroup.rotation.x : 0).toFixed(4)),
                tiltRotZ: Number((s.tiltGroup ? s.tiltGroup.rotation.z : 0).toFixed(4)),
              };
            })
          : [];
        const honoursScreenPositions = (camera && honourSlots.length > 0)
          ? honourSlots
            .filter((s) => s.active && s.root.visible)
            .map((s) => {
              const proj = s.root.position.clone().project(camera);
              const baseOffset = s.baseOffset || HONOUR_MOTIF_BASE_OFFSET[s.activeMotif] || 0.3606;
              const geomBottom = HONOUR_MOTIF_GEOM_BOTTOM[s.activeMotif] || baseOffset;
              const rootSc = s.root.scale.x || s.baseScale || 0.8;
              const tiltY = s.tiltGroup ? s.tiltGroup.position.y * rootSc : 0;
              const footBottomY = s.root.position.y + tiltY - geomBottom * rootSc;
              return {
                id: s.entry ? s.entry.honour.id : '',
                screenX: Number(((proj.x * 0.5 + 0.5) * viewW).toFixed(1)),
                screenY: Number(((-proj.y * 0.5 + 0.5) * viewH).toFixed(1)),
                worldX: Number(s.pos.x.toFixed(3)),
                worldY: Number(s.pos.y.toFixed(3)),
                surfaceGap: Number((footBottomY - shelfTopWorldY).toFixed(4)),
                levitating: Boolean(HONOUR_MOTIF_LEVITATION[s.activeMotif]),
                scale: Number(rootSc.toFixed(3)),
                magnifyEnergy: Number((s.magnifyEnergy || 0).toFixed(3)),
                nudgeX: Number((s.nudgeX || 0).toFixed(3)),
                spinAngle: Number((s.entry ? s.entry.spinAngle : 0).toFixed(4)),
                spinVelY: Number((s.entry ? (s.entry.spinVelY || 0) : 0).toFixed(4)),
                rotX: Number(s.motifGroup.rotation.x.toFixed(4)),
                rotZ: Number(s.motifGroup.rotation.z.toFixed(4)),
                tiltRotX: Number((s.tiltGroup ? s.tiltGroup.rotation.x : 0).toFixed(4)),
                tiltRotZ: Number((s.tiltGroup ? s.tiltGroup.rotation.z : 0).toFixed(4)),
              };
            })
          : [];
        const activeHonourHoverId = (currentStation === 'honours' && hoveredKey && hoveredKey.startsWith('honour:'))
          ? hoveredKey.slice(7)
          : (currentStation === 'honours' ? focusedHonourId : null);
        return {
          initialized,
          webglFailed,
          active,
          suspended,
          currentStation,
          backdropLoaded,
          backdropShelfCleaned,
          backdropRightShelfCleaned,
          summitLogoLoaded,
          floorCutoutVisible: Boolean(floorCutoutGroup && floorCutoutGroup.visible),
          floorCutoutWorldY: Number(floorWorldY.toFixed(3)),
          honoursSingleShelf: true,
          honoursTrophyShelfBuilt: Boolean(honoursTrophyShelfGroup),
          honoursShelfMatchesWorksGeometry: true,
          honoursShelfCausticStreaksBuilt: Boolean(honoursTrophyShelfState && honoursTrophyShelfState.causticStreakMesh),
          honoursShelfTopWorldY: Number(shelfTopWorldY.toFixed(4)),
          honoursFloorCutoutVisible: false,
          conveyorPitch: SHELF_VERTICAL_PITCH,
          activeDeckCount: visibleShelfOffsets.length,
          visibleShelfOffsets,
          starLoaded,
          starTriangleCount,
          worksCount: workEntries.length,
          worksTotalCount: workEntries.length,
          worksActiveMeshCount: activeMeshCount,
          worksActiveLabelCount: activeLabelCount,
          worksPoolSize: workSlots.length,
          honoursCount: honourEntries.length,
          honoursTotalCount: honourEntries.length,
          honoursActiveMeshCount,
          honoursActiveLabelCount,
          honoursRevealedTitleCount,
          honoursPoolSize: honourSlots.length,
          honoursTotalShelves: honourEntries.length > 0 ? 1 : 0,
          honoursItemBaseScale: Number((honoursShelfFrame.itemScale || 0).toFixed(3)),
          honoursHoveredId: activeHonourHoverId || null,
          honoursViewWeight: Number(honoursViewWeight.toFixed(3)),
          contactScreenPositions,
          worksScreenPositions,
          honoursScreenPositions,
          motifDragging: Boolean(motifDrag.engaged),
          featuredCount: workEntries.filter((e) => Boolean(e.work && e.work.featured)).length,
          pavilionContinuous: Boolean(bgMeshRef && bgMeshRef.visible && (currentStation !== 'works' || (leftWingMeshRef && leftWingMeshRef.visible))),
          hasRibbonArtifacts: false,
          hasWireRings: false,
          hasFeaturedCrowns: false,
          itemsPerShelf: getItemsPerShelf(),
          totalShelves,
          currentShelf: currentShelfIdx,
          currentShelfDisplay: currentShelfIdx + 1,
          shelfPosition: Number(shelfState.current.toFixed(3)),
          shelfTarget: Number(shelfState.target.toFixed(3)),
          worksViewWeight: Number(worksViewWeight.toFixed(3)),
          worksMode: currentWorksMode,
          worksModeTransitioning: Boolean(worksModeTransition.active),
          worksSlideOffsetX: Number(worksModeTransition.slideOffsetX.toFixed(3)),
          zoomFactor: Number(viewInspect.zoom.toFixed(3)),
          targetZoom: Number(viewInspect.targetZoom.toFixed(3)),
          panX: Number(viewInspect.panX.toFixed(3)),
          panY: Number(viewInspect.panY.toFixed(3)),
          isViewModified: Boolean(viewInspect.isModified),
          activeYear: activeYearDisplay,
          activeShelfStepText,
          plinthProgress: Number(workPreviewState.progress.toFixed(3)),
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
          workPreviewKind: workPreviewState.activeKind,
          workPreviewProgress: Number(workPreviewState.progress.toFixed(3)),
          workPreviewAnimating: workPreviewState.animating,
          canvasWidth: canvas.width,
          canvasHeight: canvas.height,
          dpr: renderer ? renderer.getPixelRatio() : 0,
        };
      },
    };
  };
})();
