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
    const RESEARCH_SEAT_OFFSET_Y = -0.080;
    const MOTIF_KEYS = [
      'aero-pde',
      'quantum-bifurcation',
      'qec-lattice',
      'trapped-ions',
      'entangled-photons',
      'dbr-cavity',
      'spacetime-quanta',
      'collusion-audit-prism',
      'compliance-gate-prism',
      'command-directive-prism',
      'wardrobe-lens-lattice',
      'finance-ledger-vault',
      'interactive-mechanism-rig',
    ];
    const RESEARCH_MOTIF_SET = new Set([
      'collusion-audit-prism',
      'compliance-gate-prism',
      'aero-pde',
      'quantum-bifurcation',
      'qec-lattice',
      'dbr-cavity',
      'entangled-photons',
      'trapped-ions',
      'spacetime-quanta',
    ]);
    const FUN_MOTIF_SET = new Set([
      'command-directive-prism',
      'wardrobe-lens-lattice',
      'finance-ledger-vault',
      'interactive-mechanism-rig',
    ]);
    const isNormalizedWorkMotif = (motif) => RESEARCH_MOTIF_SET.has(motif) || FUN_MOTIF_SET.has(motif);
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
    const HONOUR_TARGET_HEIGHT = 0.680;
    const HONOUR_MAX_SPAN_XZ = 0.665;
    const HONOUR_BASE_OFFSET = 0.3312;
    const HONOUR_MOTIF_SCALE_MULT = {};
    const HONOUR_MOTIF_BASE_OFFSET = {};
    const HONOUR_MOTIF_GEOM_BOTTOM = {};
    const HONOUR_MOTIF_LEVITATION = {};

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
            vec3 researchCyan = vec3(0.32, 0.82, 0.95);
            vec3 researchViolet = vec3(0.54, 0.38, 0.90);
            vec3 mineralTeal = vec3(0.42, 0.68, 0.74);
            vec3 mineralSage = vec3(0.42, 0.66, 0.56);
            vec3 mineralRose = vec3(0.68, 0.44, 0.54);
            vec3 ivoryLight = vec3(1.0, 0.98, 0.93);

            float wave = sin(a * 2.0 - uTime * 0.5 + uPhase) * 0.5 + 0.5;
            vec3 researchSpectrum = mix(researchCyan, mix(softSapphire, researchViolet, wave), 0.55 + 0.25 * cos(a + uTime * 0.35));
            vec3 researchCol = mix(researchSpectrum, warmChampagne, 0.42 + 0.24 * wave + uHover * 0.16);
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
        // Dedicated Hybrid Signature PBR materials for the 9 Professional Research sculptures
        resClearGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0xCFE2F8,
          transmission: 0.78,
          transparent: false,
          opacity: 1.0,
          ior: 1.62,
          thickness: 1.35,
          roughness: 0.025,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.015,
          specularIntensity: 1.0,
          iridescence: 0.82,
          iridescenceIOR: 1.44,
          iridescenceThicknessRange: [240, 580],
          attenuationColor: new THREE.Color(0x1E4B8A),
          attenuationDistance: 0.85,
          sheen: 0.48,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0x3B6FD8),
          envMapIntensity: 2.95,
          clippingPlanes: worksClipPlanes,
        })),
        resFrostAlabaster: track(new THREE.MeshPhysicalMaterial({
          color: 0xD2E0F2,
          transmission: 0.46,
          transparent: false,
          opacity: 1.0,
          ior: 1.52,
          thickness: 0.95,
          roughness: 0.20,
          metalness: 0.0,
          clearcoat: 0.78,
          clearcoatRoughness: 0.10,
          iridescence: 0.36,
          iridescenceIOR: 1.35,
          iridescenceThicknessRange: [190, 440],
          attenuationColor: new THREE.Color(0x284E8A),
          attenuationDistance: 0.82,
          sheen: 0.42,
          sheenRoughness: 0.24,
          sheenColor: new THREE.Color(0x2B53A8),
          envMapIntensity: 2.30,
          clippingPlanes: worksClipPlanes,
        })),
        resOxfordNavy: track(new THREE.MeshPhysicalMaterial({
          color: 0x071A38,
          metalness: 0.30,
          roughness: 0.15,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          iridescence: 0.36,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [240, 520],
          envMapIntensity: 2.35,
          clippingPlanes: worksClipPlanes,
        })),
        resBrushedGold: track(new THREE.MeshPhysicalMaterial({
          color: 0xD8B05C,
          metalness: 0.95,
          roughness: 0.18,
          roughnessMap: brushedTex,
          bumpMap: brushedTex,
          bumpScale: 0.006,
          clearcoat: 0.45,
          clearcoatRoughness: 0.14,
          envMapIntensity: 2.35,
          clippingPlanes: worksClipPlanes,
        })),
        resCyanGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0x1FB6DE,
          transmission: 0.62,
          transparent: false,
          opacity: 1.0,
          ior: 1.64,
          thickness: 1.05,
          roughness: 0.03,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 0.85,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [220, 540],
          attenuationColor: new THREE.Color(0x085A8A),
          attenuationDistance: 0.56,
          emissive: new THREE.Color(0x0A4F73),
          emissiveIntensity: 0.24,
          sheen: 0.45,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0x7CE8FF),
          envMapIntensity: 2.80,
          side: THREE.DoubleSide,
          clippingPlanes: worksClipPlanes,
        })),
        resIndigoGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0x183D96,
          transmission: 0.58,
          transparent: false,
          opacity: 1.0,
          ior: 1.74,
          thickness: 1.20,
          roughness: 0.035,
          metalness: 0.03,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 0.80,
          iridescenceIOR: 1.44,
          iridescenceThicknessRange: [240, 580],
          attenuationColor: new THREE.Color(0x071546),
          attenuationDistance: 0.52,
          emissive: new THREE.Color(0x11256B),
          emissiveIntensity: 0.24,
          sheen: 0.45,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0x4E7BFF),
          envMapIntensity: 2.85,
          side: THREE.DoubleSide,
          clippingPlanes: worksClipPlanes,
        })),
        resVioletGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0x5B35C6,
          transmission: 0.60,
          transparent: false,
          opacity: 1.0,
          ior: 1.70,
          thickness: 1.10,
          roughness: 0.035,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 0.88,
          iridescenceIOR: 1.45,
          iridescenceThicknessRange: [260, 600],
          attenuationColor: new THREE.Color(0x260F6B),
          attenuationDistance: 0.54,
          emissive: new THREE.Color(0x2C1678),
          emissiveIntensity: 0.26,
          sheen: 0.48,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0x9C7CFF),
          envMapIntensity: 2.85,
          clippingPlanes: worksClipPlanes,
        })),
        resCrystalWindow: track(new THREE.MeshPhysicalMaterial({
          color: 0x9BD8FF,
          transparent: true,
          opacity: 0.30,
          roughness: 0.03,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 0.88,
          iridescenceIOR: 1.40,
          iridescenceThicknessRange: [240, 580],
          emissive: new THREE.Color(0x103B6B),
          emissiveIntensity: 0.18,
          envMapIntensity: 2.90,
          depthWrite: false,
          side: THREE.DoubleSide,
          clippingPlanes: worksClipPlanes,
        })),
        // Dedicated jewel-toned translucent PBR materials for the 4 Fun Projects sculptures
        funEmeraldGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0x16A68C,
          transmission: 0.62,
          transparent: false,
          opacity: 1.0,
          ior: 1.66,
          thickness: 1.05,
          roughness: 0.03,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 0.85,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [210, 520],
          attenuationColor: new THREE.Color(0x065A4C),
          attenuationDistance: 0.56,
          emissive: new THREE.Color(0x08483E),
          emissiveIntensity: 0.24,
          sheen: 0.48,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0x62F0D2),
          envMapIntensity: 2.85,
          side: THREE.DoubleSide,
          clippingPlanes: worksClipPlanes,
        })),
        funAmberGoldGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0xE6A14A,
          transmission: 0.60,
          transparent: false,
          opacity: 1.0,
          ior: 1.64,
          thickness: 1.02,
          roughness: 0.032,
          metalness: 0.03,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 0.84,
          iridescenceIOR: 1.44,
          iridescenceThicknessRange: [240, 560],
          attenuationColor: new THREE.Color(0x8F4D12),
          attenuationDistance: 0.55,
          emissive: new THREE.Color(0x6B3A0E),
          emissiveIntensity: 0.24,
          sheen: 0.48,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0xFFD699),
          envMapIntensity: 2.85,
          side: THREE.DoubleSide,
          clippingPlanes: worksClipPlanes,
        })),
        funRoseAmberGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0xD98478,
          transmission: 0.60,
          transparent: false,
          opacity: 1.0,
          ior: 1.64,
          thickness: 1.00,
          roughness: 0.032,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 0.88,
          iridescenceIOR: 1.44,
          iridescenceThicknessRange: [230, 580],
          attenuationColor: new THREE.Color(0x7A2F38),
          attenuationDistance: 0.58,
          emissive: new THREE.Color(0x52212A),
          emissiveIntensity: 0.22,
          sheen: 0.50,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0xF7B8A8),
          envMapIntensity: 2.80,
          side: THREE.DoubleSide,
          clippingPlanes: worksClipPlanes,
        })),
      };
    }

    function createSlotResearchMaterials(slotIdx) {
      const uniforms = {
        uTime: { value: 0 },
        uPhase: { value: slotIdx * 0.78 },
        uHoverGlow: { value: 0 },
        uHoverPulse: { value: 0 },
        uReduced: { value: 0 },
      };

      const spectralVert = `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        #include <clipping_planes_pars_vertex>
        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mvPosition.xyz);
          gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
        }
      `;

      const makeSpectralFrag = (isDouble) => `
        uniform float uTime;
        uniform float uPhase;
        uniform float uHoverGlow;
        uniform float uHoverPulse;
        uniform float uReduced;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        #include <clipping_planes_pars_fragment>

        vec3 evalSpectrum(float t) {
          vec3 cCyan = vec3(0.05, 0.68, 0.90);
          vec3 cOxford = vec3(0.03, 0.13, 0.38);
          vec3 cIndigo = vec3(0.16, 0.22, 0.78);
          vec3 cViolet = vec3(0.42, 0.18, 0.84);
          float w = fract(t) * 4.0;
          if (w < 1.0) return mix(cCyan, cOxford, smoothstep(0.0, 1.0, w));
          if (w < 2.0) return mix(cOxford, cIndigo, smoothstep(0.0, 1.0, w - 1.0));
          if (w < 3.0) return mix(cIndigo, cViolet, smoothstep(0.0, 1.0, w - 2.0));
          return mix(cViolet, cCyan, smoothstep(0.0, 1.0, w - 3.0));
        }

        void main() {
          #include <clipping_planes_fragment>
          vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
          vec3 V = normalize(vViewDir);
          float ndv = abs(dot(N, V));
          float fresnel = pow(1.0 - ndv, 2.1);

          float drift = (1.0 - uReduced) * uTime * 0.085 + uPhase * 0.14;
          float t = vUv.x * 1.15 + vUv.y * 0.25 + drift;
          vec3 specCol = evalSpectrum(t);
          vec3 rimCol = evalSpectrum(t + 0.32);

          vec3 L1 = normalize(vec3(0.55, 0.78, 0.62));
          vec3 L2 = normalize(vec3(-0.68, 0.45, 0.56));
          vec3 R1 = reflect(-L1, N);
          vec3 R2 = reflect(-L2, N);
          float spec = pow(max(dot(R1, V), 0.0), 54.0) * 1.15 + pow(max(dot(R2, V), 0.0), 36.0) * 0.62;

          vec3 edgeContour = mix(vec3(0.03, 0.11, 0.34), rimCol * 1.05, 0.58);
          vec3 col = mix(specCol, edgeContour, fresnel * 0.62);
          col += vec3(1.0, 0.98, 0.94) * spec * 0.74;
          col += mix(vec3(0.18, 0.80, 0.96), vec3(0.56, 0.34, 0.94), 0.5 + 0.5 * sin(t * 6.28318))
            * (0.08 + uHoverGlow * (0.18 + 0.20 * uHoverPulse));

          float baseA = ${isDouble ? '0.62' : '0.74'};
          float fresA = ${isDouble ? '0.34' : '0.24'};
          float minA = ${isDouble ? '0.54' : '0.68'};
          float maxA = ${isDouble ? '0.96' : '0.98'};
          float alpha = clamp(baseA + fresnel * fresA + spec * 0.20 + uHoverGlow * 0.06, minA, maxA);

          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `;

      const spectralSolid = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: true,
        side: THREE.FrontSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: makeSpectralFrag(false),
      }));

      const spectralDouble = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: makeSpectralFrag(true),
      }));

      const luminousCore = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: false,
        depthWrite: true,
        side: THREE.FrontSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_fragment>

          void main() {
            #include <clipping_planes_fragment>
            vec3 N = normalize(vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 2.2);
            float rimDark = pow(1.0 - ndv, 2.8);

            float ph = (1.0 - uReduced) * uTime * 0.48 + uPhase;
            float w = 0.5 + 0.5 * sin(ph + vUv.y * 2.2);
            vec3 cCyan = vec3(0.10, 0.82, 0.98);
            vec3 cIndigo = vec3(0.18, 0.26, 0.88);
            vec3 cViolet = vec3(0.50, 0.22, 0.94);
            vec3 cCenter = vec3(0.86, 0.98, 1.00);
            vec3 cRimEdge = vec3(0.06, 0.14, 0.48);

            vec3 tint = w < 0.5
              ? mix(cCyan, cIndigo, w * 2.0)
              : mix(cIndigo, cViolet, (w - 0.5) * 2.0);
            vec3 L = normalize(vec3(0.45, 0.78, 0.65));
            float spec = pow(max(dot(reflect(-L, N), V), 0.0), 44.0);

            float pulseGain = uHoverGlow * (0.24 + 0.26 * uHoverPulse);
            vec3 col = mix(cCenter, tint, 0.42 + 0.48 * fresnel);
            col += tint * (0.20 + pulseGain);
            col = mix(col, cRimEdge, rimDark * 0.65);
            col += vec3(1.0, 0.99, 0.96) * spec * 0.86;

            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const luminousIonChain = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: false,
        depthWrite: true,
        side: THREE.FrontSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: `
          attribute float aParam;
          varying float vParam;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_vertex>
          void main() {
            vParam = aParam;
            vNormal = normalize(normalMatrix * normal);
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vViewDir = normalize(-mvPosition.xyz);
            gl_Position = projectionMatrix * mvPosition;
            #include <clipping_planes_vertex>
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying float vParam;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_fragment>

          void main() {
            #include <clipping_planes_fragment>
            vec3 N = normalize(vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 1.9);
            float rimDark = pow(1.0 - ndv, 2.4);

            float waveArg = (1.0 - uReduced) * uTime * 1.65 - vParam * 4.4 + uPhase * 0.5;
            float wave = 0.5 + 0.5 * sin(waveArg);
            float travel = mix(vParam, wave, 1.0 - uReduced * 0.65);

            vec3 cCyan = vec3(0.06, 0.86, 0.98);
            vec3 cIndigo = vec3(0.18, 0.28, 0.92);
            vec3 cViolet = vec3(0.54, 0.22, 0.96);
            vec3 cCore = vec3(0.88, 0.99, 1.00);
            vec3 cRim = vec3(0.05, 0.12, 0.44);

            vec3 ionCol = travel < 0.5
              ? mix(cCyan, cIndigo, travel * 2.0)
              : mix(cIndigo, cViolet, (travel - 0.5) * 2.0);

            vec3 L = normalize(vec3(0.42, 0.80, 0.62));
            float spec = pow(max(dot(reflect(-L, N), V), 0.0), 46.0);

            float beadLum = 0.28 + 0.30 * wave + uHoverGlow * (0.22 + 0.24 * uHoverPulse);
            vec3 col = mix(cCore, ionCol, 0.46 + 0.46 * fresnel);
            col += ionCol * beadLum;
            col = mix(col, cRim, rimDark * 0.52);
            col += vec3(1.0) * spec * 0.88;

            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const fresnelGlass = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_fragment>

          void main() {
            #include <clipping_planes_fragment>
            vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 1.85);

            float drift = (1.0 - uReduced) * uTime * 0.12 + uPhase * 0.2;
            float hueMix = 0.5 + 0.5 * sin(vUv.x * 3.14159 + drift);
            vec3 cOxford = vec3(0.03, 0.14, 0.42);
            vec3 cCyan = vec3(0.08, 0.72, 0.94);
            vec3 cViolet = vec3(0.40, 0.20, 0.84);
            vec3 rimCol = mix(cOxford, mix(cCyan, cViolet, hueMix), 0.55);

            vec3 L1 = normalize(vec3(0.55, 0.78, 0.62));
            vec3 L2 = normalize(vec3(-0.68, 0.45, 0.56));
            float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 64.0) * 1.20
              + pow(max(dot(reflect(-L2, N), V), 0.0), 40.0) * 0.68;

            vec3 col = mix(vec3(0.55, 0.82, 0.98), rimCol, clamp(0.28 + fresnel * 0.72, 0.0, 1.0));
            col += vec3(1.0, 0.99, 0.96) * spec * 0.82;
            col += mix(cCyan, cViolet, hueMix) * (uHoverGlow * (0.14 + 0.14 * uHoverPulse));

            float alpha = clamp(0.13 + fresnel * 0.73 + spec * 0.18 + uHoverGlow * 0.05, 0.12, 0.88);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      // Dedicated Fun Projects translucent jewel-toned & silk-glass shaders (sharing slot uniforms)
      const makeFunSpectralShader = (cA, cB, cC, cRim, cGlow, { minA = 0.68, maxA = 0.96, baseA = 0.70, fresA = 0.26, depthWrite = true } = {}) => track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite,
        side: THREE.DoubleSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_fragment>

          vec3 evalFunGrad(float t) {
            vec3 a = vec3(${cA});
            vec3 b = vec3(${cB});
            vec3 c = vec3(${cC});
            float w = fract(t) * 3.0;
            if (w < 1.0) return mix(a, b, smoothstep(0.0, 1.0, w));
            if (w < 2.0) return mix(b, c, smoothstep(0.0, 1.0, w - 1.0));
            return mix(c, a, smoothstep(0.0, 1.0, w - 2.0));
          }

          void main() {
            #include <clipping_planes_fragment>
            vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 2.0);

            float drift = (1.0 - uReduced) * uTime * 0.095 + uPhase * 0.16;
            float t = vUv.x * 1.1 + vUv.y * 0.35 + drift;
            vec3 bodyCol = evalFunGrad(t);
            vec3 rimCol = mix(vec3(${cRim}), bodyCol * 1.05, 0.42);

            vec3 L1 = normalize(vec3(0.55, 0.78, 0.62));
            vec3 L2 = normalize(vec3(-0.68, 0.45, 0.56));
            float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 56.0) * 1.18
              + pow(max(dot(reflect(-L2, N), V), 0.0), 38.0) * 0.64;

            vec3 col = mix(bodyCol, rimCol, fresnel * 0.64);
            col += vec3(1.0, 0.99, 0.95) * spec * 0.76;
            col += vec3(${cGlow}) * (0.09 + uHoverGlow * (0.20 + 0.22 * uHoverPulse));

            float alpha = clamp(${baseA.toFixed(2)} + fresnel * ${fresA.toFixed(2)} + spec * 0.18 + uHoverGlow * 0.05, ${minA.toFixed(2)}, ${maxA.toFixed(2)});
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const funEmeraldCyanShader = makeFunSpectralShader(
        '0.05, 0.72, 0.58',
        '0.08, 0.78, 0.94',
        '0.05, 0.22, 0.56',
        '0.02, 0.22, 0.30',
        '0.22, 0.92, 0.80'
      );

      const funAmberGoldShader = makeFunSpectralShader(
        '0.88, 0.70, 0.32',
        '0.88, 0.54, 0.18',
        '0.82, 0.45, 0.42',
        '0.42, 0.20, 0.06',
        '1.00, 0.78, 0.36'
      );

      const funSilkRibbonShader = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_fragment>

          void main() {
            #include <clipping_planes_fragment>
            vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 1.72);

            float drift = (1.0 - uReduced) * uTime * 0.10 + uPhase * 0.18;
            float w = 0.5 + 0.5 * sin(vUv.x * 3.1 + vUv.y * 2.2 + drift);
            vec3 cPearl = vec3(0.86, 0.84, 0.90);
            vec3 cChampagne = vec3(0.86, 0.56, 0.52);
            vec3 cIris = vec3(0.42, 0.32, 0.80);
            vec3 cRimEdge = vec3(0.08, 0.13, 0.38);

            float borderDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
            float bevelEdge = 1.0 - smoothstep(0.0, 0.11, borderDist);

            vec3 sheenTint = mix(cChampagne, cIris, w);
            vec3 L1 = normalize(vec3(0.55, 0.78, 0.62));
            vec3 L2 = normalize(vec3(-0.68, 0.45, 0.56));
            float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 64.0) * 1.18
              + pow(max(dot(reflect(-L2, N), V), 0.0), 38.0) * 0.66;

            vec3 col = mix(cPearl, sheenTint, clamp(0.32 + fresnel * 0.56 + bevelEdge * 0.36, 0.0, 1.0));
            col = mix(col, cRimEdge, clamp(pow(1.0 - ndv, 2.35) * 0.68 + bevelEdge * 0.26, 0.0, 0.88));
            col += vec3(1.0, 0.99, 0.97) * spec * 0.82;
            col += sheenTint * (uHoverGlow * (0.18 + 0.18 * uHoverPulse));

            float alpha = clamp(0.34 + fresnel * 0.48 + bevelEdge * 0.24 + spec * 0.14 + uHoverGlow * 0.06, 0.32, 0.92);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const makeFunCoreShader = (cCenter, cA, cB, cRimEdge) => track(new THREE.ShaderMaterial({
        uniforms,
        transparent: false,
        depthWrite: true,
        side: THREE.FrontSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_fragment>

          void main() {
            #include <clipping_planes_fragment>
            vec3 N = normalize(vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 2.1);
            float rimDark = pow(1.0 - ndv, 2.8);

            float ph = (1.0 - uReduced) * uTime * 0.46 + uPhase;
            float w = 0.5 + 0.5 * sin(ph + vUv.y * 2.2);
            vec3 cAVal = vec3(${cA});
            vec3 cBVal = vec3(${cB});
            vec3 cCent = vec3(${cCenter});
            vec3 cRim = vec3(${cRimEdge});
            vec3 tint = mix(cAVal, cBVal, w);

            vec3 L = normalize(vec3(0.45, 0.78, 0.65));
            float spec = pow(max(dot(reflect(-L, N), V), 0.0), 46.0);
            float pulseGain = uHoverGlow * (0.24 + 0.26 * uHoverPulse);
            vec3 col = mix(cCent, tint, 0.42 + 0.48 * fresnel);
            col += tint * (0.18 + pulseGain);
            col = mix(col, cRim, rimDark * 0.62);
            col += vec3(1.0, 0.99, 0.96) * spec * 0.88;

            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const funPearlMintCore = makeFunCoreShader(
        '0.92, 0.99, 0.96',
        '0.16, 0.88, 0.72',
        '0.14, 0.84, 0.96',
        '0.04, 0.24, 0.30'
      );

      const funAmberCore = makeFunCoreShader(
        '1.00, 0.94, 0.76',
        '0.96, 0.64, 0.16',
        '0.88, 0.44, 0.30',
        '0.38, 0.18, 0.06'
      );

      const funWarmFresnelGlass = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_fragment>

          void main() {
            #include <clipping_planes_fragment>
            vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 1.85);

            float drift = (1.0 - uReduced) * uTime * 0.12 + uPhase * 0.2;
            float hueMix = 0.5 + 0.5 * sin(vUv.x * 3.14159 + drift);
            vec3 cBronze = vec3(0.42, 0.22, 0.08);
            vec3 cAmber = vec3(0.92, 0.64, 0.22);
            vec3 cRose = vec3(0.84, 0.44, 0.42);
            vec3 rimCol = mix(cBronze, mix(cAmber, cRose, hueMix), 0.60);

            vec3 L1 = normalize(vec3(0.55, 0.78, 0.62));
            vec3 L2 = normalize(vec3(-0.68, 0.45, 0.56));
            float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 64.0) * 1.15
              + pow(max(dot(reflect(-L2, N), V), 0.0), 40.0) * 0.65;

            vec3 col = mix(vec3(1.00, 0.92, 0.72), rimCol, clamp(0.24 + fresnel * 0.76, 0.0, 1.0));
            col += vec3(1.0, 0.98, 0.92) * spec * 0.80;
            col += mix(cAmber, cRose, hueMix) * (uHoverGlow * (0.14 + 0.14 * uHoverPulse));

            float alpha = clamp(0.11 + fresnel * 0.68 + spec * 0.16 + uHoverGlow * 0.05, 0.10, 0.84);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const makeFunFolioShader = (cInner, cTintA, cTintB, cRimDark) => track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        clipping: true,
        clippingPlanes: worksClipPlanes,
        vertexShader: spectralVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          #include <clipping_planes_pars_fragment>

          void main() {
            #include <clipping_planes_fragment>
            vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 1.65);

            float drift = (1.0 - uReduced) * uTime * 0.11 + uPhase * 0.20;
            float w = 0.5 + 0.5 * sin(vUv.x * 2.8 + vUv.y * 1.4 + drift);
            vec3 edgeTint = mix(vec3(${cTintA}), vec3(${cTintB}), w);
            vec3 rimCol = mix(vec3(${cRimDark}), edgeTint, 0.52);

            float borderDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
            float bevelEdge = 1.0 - smoothstep(0.0, 0.12, borderDist);

            vec3 L1 = normalize(vec3(0.55, 0.78, 0.62));
            vec3 L2 = normalize(vec3(-0.68, 0.45, 0.56));
            float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 62.0) * 1.16
              + pow(max(dot(reflect(-L2, N), V), 0.0), 40.0) * 0.66;

            vec3 col = mix(vec3(${cInner}), rimCol, clamp(0.28 + fresnel * 0.62 + bevelEdge * 0.48, 0.0, 1.0));
            col += vec3(1.0, 0.99, 0.96) * spec * 0.84;
            col += edgeTint * (uHoverGlow * (0.16 + 0.16 * uHoverPulse));

            float alpha = clamp(0.24 + fresnel * 0.54 + bevelEdge * 0.26 + spec * 0.16 + uHoverGlow * 0.06, 0.22, 0.88);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const funFolioCyan = makeFunFolioShader(
        '0.74, 0.91, 0.98',
        '0.08, 0.72, 0.94',
        '0.04, 0.24, 0.62',
        '0.02, 0.14, 0.38'
      );
      const funFolioIndigo = makeFunFolioShader(
        '0.76, 0.82, 0.98',
        '0.16, 0.26, 0.86',
        '0.06, 0.48, 0.84',
        '0.04, 0.10, 0.40'
      );
      const funFolioViolet = makeFunFolioShader(
        '0.84, 0.80, 0.97',
        '0.46, 0.24, 0.88',
        '0.68, 0.34, 0.74',
        '0.18, 0.08, 0.42'
      );
      const funBlazerLapel = makeFunFolioShader(
        '0.92, 0.78, 0.73',
        '0.90, 0.52, 0.38',
        '0.68, 0.36, 0.66',
        '0.20, 0.10, 0.32'
      );

      return {
        uniforms,
        spectralSolid,
        spectralDouble,
        luminousCore,
        luminousIonChain,
        fresnelGlass,
        funEmeraldCyanShader,
        funAmberGoldShader,
        funSilkRibbonShader,
        funPearlMintCore,
        funAmberCore,
        funWarmFresnelGlass,
        funFolioCyan,
        funFolioIndigo,
        funFolioViolet,
        funBlazerLapel,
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
      const cloneUnclipped = (mat, overrides = null) => {
        const cloned = mat.clone();
        cloned.clippingPlanes = [];
        if (overrides) Object.assign(cloned, overrides);
        track(cloned);
        return cloned;
      };
      const summitCrestTex = createSummitLogoCrestTexture();
      return {
        shelfContactShadow: cloneUnclipped(mats.shelfContactShadow),
        opticalClearCrystal: cloneUnclipped(mats.opticalClearCrystal, {
          color: new THREE.Color(0xFAFDFE),
          transmission: 0.93,
          ior: 1.54,
          thickness: 1.15,
          roughness: 0.022,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.015,
          iridescence: 0.65,
          iridescenceIOR: 1.38,
          iridescenceThicknessRange: [220, 520],
          attenuationColor: new THREE.Color(0xE2F1FF),
          attenuationDistance: 2.40,
          sheen: 0.35,
          sheenRoughness: 0.16,
          sheenColor: new THREE.Color(0xFFF4DC),
          envMapIntensity: 2.65,
        }),
        luminousOpalGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0xF2F7FF,
          transmission: 0.84,
          transparent: false,
          opacity: 1.0,
          ior: 1.58,
          thickness: 1.05,
          roughness: 0.032,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.018,
          specularIntensity: 1.0,
          iridescence: 0.88,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [260, 620],
          attenuationColor: new THREE.Color(0xCBE4FF),
          attenuationDistance: 1.85,
          sheen: 0.68,
          sheenRoughness: 0.16,
          sheenColor: new THREE.Color(0xE8F4FF),
          emissive: new THREE.Color(0xEEF6FF),
          emissiveIntensity: 0.14,
          envMapIntensity: 2.75,
        })),
        opticalSapphireCrystal: cloneUnclipped(mats.opticalSapphireCrystal, {
          color: new THREE.Color(0x9AC4F8),
          transmission: 0.84,
          ior: 1.62,
          thickness: 1.10,
          roughness: 0.032,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 0.72,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [240, 560],
          attenuationColor: new THREE.Color(0x84B6F5),
          attenuationDistance: 1.55,
          emissive: new THREE.Color(0xC8E0FF),
          emissiveIntensity: 0.12,
          envMapIntensity: 2.70,
        }),
        opticalSapphireCore: cloneUnclipped(mats.opticalSapphireCore, {
          color: new THREE.Color(0x163D86),
          metalness: 0.22,
          roughness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.50,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [240, 540],
          envMapIntensity: 2.35,
        }),
        opticalFrostedSatin: cloneUnclipped(mats.opticalFrostedSatin, {
          color: new THREE.Color(0xF6F9FD),
          transmission: 0.72,
          ior: 1.48,
          thickness: 0.85,
          roughness: 0.20,
          metalness: 0.04,
          clearcoat: 0.80,
          clearcoatRoughness: 0.10,
          iridescence: 0.48,
          iridescenceIOR: 1.36,
          iridescenceThicknessRange: [190, 480],
          attenuationColor: new THREE.Color(0xDCEBFF),
          attenuationDistance: 1.85,
          sheen: 0.55,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0xFFFFFF),
          envMapIntensity: 2.30,
        }),
        iridescentPearlCore: cloneUnclipped(mats.iridescentPearlCore, {
          color: new THREE.Color(0xFCF9F2),
          metalness: 0.14,
          roughness: 0.11,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.96,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [260, 620],
          sheen: 0.90,
          sheenRoughness: 0.16,
          sheenColor: new THREE.Color(0xE2F2FF),
          emissive: new THREE.Color(0xFFF9EE),
          emissiveIntensity: 0.10,
          envMapIntensity: 2.35,
        }),
        brushedChampagneGold: cloneUnclipped(mats.brushedChampagneGold, {
          color: new THREE.Color(0xDAB35E),
          metalness: 0.95,
          roughness: 0.17,
          bumpScale: 0.007,
          clearcoat: 0.52,
          clearcoatRoughness: 0.11,
          envMapIntensity: 2.55,
        }),
        honourOxfordNavy: track(new THREE.MeshPhysicalMaterial({
          color: 0x06193B,
          metalness: 0.28,
          roughness: 0.14,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.40,
          iridescenceIOR: 1.44,
          iridescenceThicknessRange: [240, 540],
          envMapIntensity: 2.35,
        })),
        brushedSilverPearl: track(new THREE.MeshPhysicalMaterial({
          color: 0xF0F4FA,
          metalness: 0.84,
          roughness: 0.16,
          roughnessMap: mats.brushedChampagneGold.roughnessMap || null,
          bumpMap: mats.brushedChampagneGold.bumpMap || null,
          bumpScale: 0.005,
          clearcoat: 0.78,
          clearcoatRoughness: 0.09,
          iridescence: 0.36,
          iridescenceIOR: 1.38,
          iridescenceThicknessRange: [200, 480],
          envMapIntensity: 2.45,
        })),
        etherealIridescentCrystal: track(new THREE.MeshPhysicalMaterial({
          color: 0xF9FCFF,
          transmission: 0.90,
          transparent: false,
          opacity: 1.0,
          ior: 1.56,
          thickness: 1.15,
          roughness: 0.025,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.015,
          specularIntensity: 1.0,
          iridescence: 0.95,
          iridescenceIOR: 1.42,
          iridescenceThicknessRange: [260, 680],
          sheen: 0.65,
          sheenRoughness: 0.16,
          sheenColor: new THREE.Color(0xE6F2FF),
          attenuationColor: new THREE.Color(0xD8ECFF),
          attenuationDistance: 2.10,
          envMapIntensity: 2.85,
        })),
        etherealPrismBevel: track(new THREE.MeshPhysicalMaterial({
          color: 0xF6FAFF,
          transmission: 0.90,
          transparent: false,
          opacity: 1.0,
          ior: 1.64,
          thickness: 1.25,
          roughness: 0.022,
          metalness: 0.03,
          clearcoat: 1.0,
          clearcoatRoughness: 0.015,
          specularIntensity: 1.0,
          iridescence: 1.0,
          iridescenceIOR: 1.48,
          iridescenceThicknessRange: [300, 760],
          sheen: 0.88,
          sheenRoughness: 0.14,
          sheenColor: new THREE.Color(0xFFF0CC),
          attenuationColor: new THREE.Color(0xCEE6FF),
          attenuationDistance: 1.95,
          envMapIntensity: 2.95,
        })),
        iridescentOpalescentGlass: track(new THREE.MeshPhysicalMaterial({
          color: 0xEDF4FF,
          transmission: 0.80,
          transparent: false,
          opacity: 1.0,
          ior: 1.60,
          thickness: 1.00,
          roughness: 0.042,
          metalness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          iridescence: 1.0,
          iridescenceIOR: 1.48,
          iridescenceThicknessRange: [300, 760],
          emissive: new THREE.Color(0xDCEBFF),
          emissiveIntensity: 0.14,
          attenuationColor: new THREE.Color(0xC6DCFF),
          attenuationDistance: 1.75,
          envMapIntensity: 2.85,
        })),
        luminousPearlGlow: track(new THREE.MeshPhysicalMaterial({
          color: 0xFFFDF8,
          metalness: 0.12,
          roughness: 0.09,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 1.0,
          iridescenceIOR: 1.44,
          iridescenceThicknessRange: [300, 720],
          emissive: new THREE.Color(0xF4ECFF),
          emissiveIntensity: 0.16,
          sheen: 0.95,
          sheenRoughness: 0.16,
          sheenColor: new THREE.Color(0xA6E0FF),
          envMapIntensity: 2.45,
        })),
        etherealDegreeVellum: track(new THREE.MeshPhysicalMaterial({
          color: 0xFDF9F1,
          metalness: 0.06,
          roughness: 0.10,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          iridescence: 1.0,
          iridescenceIOR: 1.46,
          iridescenceThicknessRange: [260, 760],
          sheen: 0.95,
          sheenRoughness: 0.14,
          sheenColor: new THREE.Color(0xC6DEFF),
          emissive: new THREE.Color(0xF6F0FF),
          emissiveIntensity: 0.10,
          envMapIntensity: 2.35,
        })),
        summitCrestPlaque: track(new THREE.MeshPhysicalMaterial({
          map: summitCrestTex,
          color: 0xFFFFFF,
          metalness: 0.24,
          roughness: 0.22,
          clearcoat: 0.92,
          clearcoatRoughness: 0.05,
          iridescence: 0.36,
          iridescenceIOR: 1.38,
          iridescenceThicknessRange: [220, 520],
          emissive: new THREE.Color(0xD8B468),
          emissiveMap: summitCrestTex,
          emissiveIntensity: 0.16,
          envMapIntensity: 1.40,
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

    function createHonoursSlotShaders(slotIdx) {
      const uniforms = {
        uTime: { value: 0 },
        uPhase: { value: slotIdx * 0.91 },
        uHoverGlow: { value: 0 },
        uHoverPulse: { value: 0 },
        uReduced: { value: 0 },
      };

      const baseVert = `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mvPosition.xyz);
          gl_Position = projectionMatrix * mvPosition;
        }
      `;

      const medallionHaloSheen = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: true,
        side: THREE.DoubleSide,
        vertexShader: baseVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;

          void main() {
            vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 1.75);

            float drift = (1.0 - uReduced) * uTime * 0.16 + uPhase * 0.22;
            float w = 0.5 + 0.5 * sin(vUv.x * 6.28318 * 2.0 - drift * 2.0);
            float glint = exp(-pow(sin(vUv.x * 6.28318 - drift * 1.4) * 3.0, 2.0));

            vec3 cPearl = vec3(0.96, 0.97, 1.00);
            vec3 cIceCyan = vec3(0.76, 0.92, 0.99);
            vec3 cChampagne = vec3(0.97, 0.87, 0.62);
            vec3 cSkyRim = vec3(0.46, 0.68, 0.90);

            vec3 L1 = normalize(vec3(0.55, 0.78, 0.62));
            vec3 L2 = normalize(vec3(-0.66, 0.44, 0.58));
            float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 64.0) * 1.15
              + pow(max(dot(reflect(-L2, N), V), 0.0), 40.0) * 0.62;

            vec3 sheenCol = mix(mix(cPearl, cIceCyan, w), cChampagne, 0.22 + 0.46 * glint);
            vec3 col = mix(cPearl, sheenCol, 0.72);
            col = mix(col, cSkyRim, fresnel * 0.34);
            col += vec3(1.0, 0.99, 0.96) * spec * 0.85;
            col += mix(cIceCyan, cChampagne, 0.5) * (uHoverGlow * (0.14 + 0.16 * uHoverPulse));

            float alpha = clamp(0.62 + fresnel * 0.26 + spec * 0.14 + uHoverGlow * 0.06, 0.58, 0.92);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const medallionCrystalSheen = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        vertexShader: baseVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;

          void main() {
            vec3 N = normalize(vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 2.2);

            float drift = (1.0 - uReduced) * uTime * 0.11 + uPhase * 0.14;
            float diag = vUv.x * 0.76 + vUv.y * 0.62 - fract(drift) * 1.5 + 0.28;
            float sweep = exp(-pow(diag * 4.8, 2.0));

            vec3 L = normalize(vec3(0.55, 0.78, 0.62));
            float spec = pow(max(dot(reflect(-L, N), V), 0.0), 70.0) * 0.86;

            vec3 col = mix(vec3(0.90, 0.96, 1.0), vec3(1.0, 0.95, 0.84), 0.42);
            col += vec3(1.0) * spec;

            float alpha = clamp(0.03 + fresnel * 0.14 + sweep * (0.08 + 0.07 * uHoverGlow) + spec * 0.12 + uHoverGlow * 0.03 * uHoverPulse, 0.03, 0.20);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const armillaryIndigoGlass = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: true,
        side: THREE.DoubleSide,
        vertexShader: baseVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;

          void main() {
            vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 1.95);

            float drift = (1.0 - uReduced) * uTime * 0.10 + uPhase * 0.15;
            float bandMix = 0.5 + 0.5 * sin(vUv.x * 6.28318 * 2.0 + drift * 2.2);

            vec3 cIndigo = vec3(0.14, 0.20, 0.72);
            vec3 cViolet = vec3(0.42, 0.18, 0.82);
            vec3 cOxford = vec3(0.03, 0.09, 0.30);
            vec3 cCyan = vec3(0.14, 0.74, 0.94);

            vec3 L1 = normalize(vec3(0.55, 0.78, 0.62));
            vec3 L2 = normalize(vec3(-0.68, 0.45, 0.56));
            float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 58.0) * 1.18
              + pow(max(dot(reflect(-L2, N), V), 0.0), 38.0) * 0.64;

            vec3 bodyCol = mix(cIndigo, cViolet, bandMix);
            vec3 col = mix(bodyCol, cOxford, fresnel * 0.66);
            col += vec3(1.0, 0.98, 0.95) * spec * 0.78;
            col += mix(cCyan, cViolet, bandMix) * (0.08 + uHoverGlow * (0.18 + 0.16 * uHoverPulse));

            float alpha = clamp(0.66 + fresnel * 0.28 + spec * 0.16 + uHoverGlow * 0.05, 0.62, 0.96);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const armillaryCoreSphere = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: false,
        depthWrite: true,
        side: THREE.FrontSide,
        vertexShader: baseVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;

          void main() {
            vec3 N = normalize(vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 2.0);
            float rimDark = pow(1.0 - ndv, 2.8);

            float ph = (1.0 - uReduced) * uTime * 0.44 + uPhase;
            float w = 0.5 + 0.5 * sin(ph + vUv.y * 3.14159 + vUv.x * 1.4);

            vec3 cCyan = vec3(0.06, 0.84, 0.98);
            vec3 cSapphire = vec3(0.08, 0.22, 0.84);
            vec3 cViolet = vec3(0.46, 0.16, 0.92);
            vec3 cCenter = vec3(0.24, 0.88, 1.00);
            vec3 cRimEdge = vec3(0.03, 0.10, 0.36);

            vec3 tint = w < 0.5
              ? mix(cCyan, cSapphire, w * 2.0)
              : mix(cSapphire, cViolet, (w - 0.5) * 2.0);

            vec3 L1 = normalize(vec3(0.48, 0.80, 0.64));
            vec3 L2 = normalize(vec3(-0.62, 0.42, 0.54));
            float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 48.0) * 1.05
              + pow(max(dot(reflect(-L2, N), V), 0.0), 32.0) * 0.48;

            vec3 col = mix(cCenter, tint, 0.56 + 0.40 * fresnel);
            col += tint * (0.22 + uHoverGlow * (0.24 + 0.22 * uHoverPulse));
            col = mix(col, cRimEdge, rimDark * 0.78);
            col += vec3(1.0, 0.99, 0.96) * spec * 0.88;

            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const armillaryCoreGlassShell = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        vertexShader: baseVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;

          void main() {
            vec3 N = normalize(vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 1.75);

            float drift = (1.0 - uReduced) * uTime * 0.16 + uPhase;
            float hue = 0.5 + 0.5 * sin(vUv.x * 3.14159 + drift);
            vec3 cCyan = vec3(0.14, 0.80, 0.98);
            vec3 cViolet = vec3(0.46, 0.24, 0.92);
            vec3 cOxford = vec3(0.04, 0.14, 0.44);

            vec3 L = normalize(vec3(0.52, 0.78, 0.62));
            float spec = pow(max(dot(reflect(-L, N), V), 0.0), 66.0) * 1.25;

            vec3 rimCol = mix(cOxford, mix(cCyan, cViolet, hue), 0.60);
            vec3 col = mix(vec3(0.66, 0.90, 1.0), rimCol, clamp(0.26 + fresnel * 0.74, 0.0, 1.0));
            col += vec3(1.0, 0.99, 0.97) * spec * 0.84;
            col += mix(cCyan, cViolet, hue) * (uHoverGlow * (0.14 + 0.14 * uHoverPulse));

            float alpha = clamp(0.05 + fresnel * 0.68 + spec * 0.22 + uHoverGlow * 0.05, 0.04, 0.82);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      const certFrontSheen = track(new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        vertexShader: baseVert,
        fragmentShader: `
          uniform float uTime;
          uniform float uPhase;
          uniform float uHoverGlow;
          uniform float uHoverPulse;
          uniform float uReduced;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;

          void main() {
            vec3 N = normalize(vNormal);
            vec3 V = normalize(vViewDir);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 2.2);

            float drift = (1.0 - uReduced) * uTime * 0.10 + uPhase * 0.12;
            float diag = vUv.x * 0.72 + vUv.y * 0.58 - fract(drift) * 1.6 + 0.35;
            float sweep = exp(-pow(diag * 4.5, 2.0));

            vec3 L = normalize(vec3(0.55, 0.78, 0.62));
            float spec = pow(max(dot(reflect(-L, N), V), 0.0), 68.0) * 0.90;

            vec3 col = mix(vec3(0.86, 0.93, 1.0), vec3(1.0, 0.95, 0.82), 0.45);
            col += vec3(1.0) * spec;

            float alpha = clamp(0.04 + fresnel * 0.18 + sweep * (0.09 + 0.08 * uHoverGlow) + spec * 0.14 + uHoverGlow * 0.03 * uHoverPulse, 0.04, 0.24);
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }));

      return {
        uniforms,
        medallionHaloSheen,
        medallionCrystalSheen,
        armillaryIndigoGlass,
        armillaryCoreSphere,
        armillaryCoreGlassShell,
        certFrontSheen,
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
      const uvs = [];
      const indices = [];
      const p = new THREE.Vector3();
      const n = new THREE.Vector3();

      for (let i = 0; i <= pathSegs; i += 1) {
        const uFrac = i / pathSegs;
        const center = pts[i];
        const normal = frames.normals[i];
        const binormal = frames.binormals[i];
        const taper = Math.sin(uFrac * Math.PI);
        const wScale = 0.42 + 0.58 * Math.pow(taper, 0.45);
        const tScale = 0.52 + 0.48 * Math.pow(taper, 0.45);

        for (let j = 0; j <= radialSegs; j += 1) {
          const vFrac = j / radialSegs;
          const theta = vFrac * Math.PI * 2;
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
          uvs.push(uFrac, vFrac);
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
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      return geo;
    }

    function createShieldArcGeo(radius, polarHalfAng, azimHalfAng, thickness, uSegs = 12, vSegs = 10) {
      const positions = [];
      const uvs = [];
      const indices = [];
      const rOut = radius + thickness * 0.5;
      const rIn = Math.max(0.01, radius - thickness * 0.5);

      const pushShell = (r, flip) => {
        const base = positions.length / 3;
        for (let iu = 0; iu <= uSegs; iu += 1) {
          const u = iu / uSegs;
          const phi = (u * 2 - 1) * azimHalfAng;
          const sinP = Math.sin(phi);
          const cosP = Math.cos(phi);
          for (let iv = 0; iv <= vSegs; iv += 1) {
            const v = iv / vSegs;
            const theta = (v * 2 - 1) * polarHalfAng;
            const cosT = Math.cos(theta);
            const sinT = Math.sin(theta);
            positions.push(r * cosT * sinP, r * sinT, r * cosT * cosP);
            uvs.push(u, v);
          }
        }
        const stride = vSegs + 1;
        for (let iu = 0; iu < uSegs; iu += 1) {
          for (let iv = 0; iv < vSegs; iv += 1) {
            const a = base + iu * stride + iv;
            const b = base + (iu + 1) * stride + iv;
            const c = base + (iu + 1) * stride + (iv + 1);
            const d = base + iu * stride + (iv + 1);
            if (flip) indices.push(a, b, d, b, c, d);
            else indices.push(a, d, b, b, d, c);
          }
        }
        return base;
      };

      const outBase = pushShell(rOut, false);
      const inBase = pushShell(rIn, true);
      const stride = vSegs + 1;

      const stitchEdge = (getIdxA, getIdxB, steps) => {
        for (let k = 0; k < steps; k += 1) {
          const o0 = outBase + getIdxA(k);
          const o1 = outBase + getIdxA(k + 1);
          const i0 = inBase + getIdxB(k);
          const i1 = inBase + getIdxB(k + 1);
          indices.push(o0, i0, o1, o1, i0, i1);
        }
      };

      // Left, right, bottom, top perimeter thickness walls
      stitchEdge((iv) => iv, (iv) => iv, vSegs);
      stitchEdge((iv) => uSegs * stride + (vSegs - iv), (iv) => uSegs * stride + (vSegs - iv), vSegs);
      stitchEdge((iu) => (uSegs - iu) * stride, (iu) => (uSegs - iu) * stride, uSegs);
      stitchEdge((iu) => iu * stride + vSegs, (iu) => iu * stride + vSegs, uSegs);

      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function createMergedBufferGeo(geoList) {
      const nonIndexed = [];
      let totalVerts = 0;
      let hasAParam = false;
      for (let i = 0; i < geoList.length; i += 1) {
        const src = geoList[i];
        const g = src.index ? src.toNonIndexed() : src;
        if (!g.attributes.normal) g.computeVertexNormals();
        if (g.attributes.aParam) hasAParam = true;
        totalVerts += g.attributes.position.count;
        nonIndexed.push(g);
        if (g !== src) src.dispose();
      }
      const posArr = new Float32Array(totalVerts * 3);
      const normArr = new Float32Array(totalVerts * 3);
      const uvArr = new Float32Array(totalVerts * 2);
      const paramArr = hasAParam ? new Float32Array(totalVerts) : null;
      let offset = 0;
      for (let i = 0; i < nonIndexed.length; i += 1) {
        const g = nonIndexed[i];
        const count = g.attributes.position.count;
        posArr.set(g.attributes.position.array, offset * 3);
        normArr.set(g.attributes.normal.array, offset * 3);
        if (g.attributes.uv) {
          uvArr.set(g.attributes.uv.array, offset * 2);
        }
        if (paramArr) {
          if (g.attributes.aParam) {
            paramArr.set(g.attributes.aParam.array, offset);
          }
        }
        offset += count;
        g.dispose();
      }
      const merged = track(new THREE.BufferGeometry());
      merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      if (paramArr) {
        merged.setAttribute('aParam', new THREE.BufferAttribute(paramArr, 1));
      }
      return merged;
    }

    function createBeveledCrystalBladeGeo(width, depth, height, taperTop = 0.44, skewTopX = 0.04) {
      // Chamfered 6-sided architectural monolith blade tapering to a slanted crystal tip
      const hw = width * 0.5;
      const hd = depth * 0.5;
      const botPts = [
        [-hw * 0.82, -height * 0.5, hd * 0.62],
        [0, -height * 0.5, hd],
        [hw * 0.82, -height * 0.5, hd * 0.62],
        [hw * 0.82, -height * 0.5, -hd * 0.62],
        [0, -height * 0.5, -hd],
        [-hw * 0.82, -height * 0.5, -hd * 0.62],
      ];
      const topPts = botPts.map((p, idx) => [
        p[0] * taperTop + skewTopX,
        height * 0.5 + (idx === 1 || idx === 2 ? 0.028 : idx === 0 || idx === 3 ? 0.01 : -0.018),
        p[2] * taperTop,
      ]);
      const positions = [];
      const uvs = [];
      const pushTri = (a, b, c, ua, ub, uc) => {
        positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
      };
      const n = botPts.length;
      for (let i = 0; i < n; i += 1) {
        const j = (i + 1) % n;
        const u0 = i / n;
        const u1 = (i + 1) / n;
        pushTri(botPts[i], botPts[j], topPts[j], [u0, 0], [u1, 0], [u1, 1]);
        pushTri(botPts[i], topPts[j], topPts[i], [u0, 0], [u1, 1], [u0, 1]);
      }
      const botCenter = [0, -height * 0.5, 0];
      const topCenter = [skewTopX, height * 0.5 + 0.012, 0];
      for (let i = 0; i < n; i += 1) {
        const j = (i + 1) % n;
        pushTri(botCenter, botPts[j], botPts[i], [0.5, 0], [(j / n), 0], [(i / n), 0]);
        pushTri(topCenter, topPts[i], topPts[j], [0.5, 1], [(i / n), 1], [(j / n), 1]);
      }
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      return geo;
    }

    function createParametricWaveSheetGeo(uSegs, vSegs, spanX, spanZ, phaseOff = 0, ampScale = 1.0) {
      const positions = [];
      const uvs = [];
      const indices = [];
      for (let iu = 0; iu <= uSegs; iu += 1) {
        const u = iu / uSegs;
        const x = (u - 0.5) * spanX;
        const env = Math.pow(Math.sin(u * Math.PI), 0.55);
        for (let iv = 0; iv <= vSegs; iv += 1) {
          const v = iv / vSegs;
          const z = (v - 0.5) * spanZ;
          const y =
            (Math.sin(u * Math.PI * 2.4 + phaseOff) * 0.11 +
              Math.cos(v * Math.PI * 1.4 - u * Math.PI * 1.2 + phaseOff * 0.7) * 0.055) *
            ampScale *
            (0.35 + 0.65 * env);
          positions.push(x, y, z);
          uvs.push(u, v);
        }
      }
      const stride = vSegs + 1;
      for (let iu = 0; iu < uSegs; iu += 1) {
        for (let iv = 0; iv < vSegs; iv += 1) {
          const a = iu * stride + iv;
          const b = (iu + 1) * stride + iv;
          const c = (iu + 1) * stride + (iv + 1);
          const d = iu * stride + (iv + 1);
          indices.push(a, c, b, a, d, c);
        }
      }
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function createSweptArchGeo(spanHalf, apexY, baseY, halfW, halfThick, pathSegs = 28, radialSegs = 10) {
      const pts = [];
      for (let i = 0; i <= pathSegs; i += 1) {
        const u = i / pathSegs;
        const s = u * 2 - 1;
        const x = s * spanHalf;
        const y = baseY + (apexY - baseY) * (1 - s * s);
        pts.push(new THREE.Vector3(x, y, 0));
      }
      const positions = [];
      const normals = [];
      const uvs = [];
      const indices = [];
      const tang = new THREE.Vector3();
      const inPlaneN = new THREE.Vector3();
      const zAxis = new THREE.Vector3(0, 0, 1);
      const p = new THREE.Vector3();
      const n = new THREE.Vector3();

      for (let i = 0; i <= pathSegs; i += 1) {
        const u = i / pathSegs;
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(pathSegs, i + 1)];
        tang.subVectors(next, prev).normalize();
        inPlaneN.crossVectors(zAxis, tang).normalize();
        const taper = 0.86 + 0.14 * Math.sin(u * Math.PI);
        for (let j = 0; j <= radialSegs; j += 1) {
          const v = j / radialSegs;
          const th = v * Math.PI * 2;
          const cosT = Math.cos(th);
          const sinT = Math.sin(th);
          p.copy(pts[i])
            .addScaledVector(inPlaneN, cosT * halfW * taper)
            .addScaledVector(zAxis, sinT * halfThick * taper);
          positions.push(p.x, p.y, p.z);
          n.set(0, 0, 0)
            .addScaledVector(inPlaneN, cosT / Math.max(halfW * taper, 0.005))
            .addScaledVector(zAxis, sinT / Math.max(halfThick * taper, 0.005))
            .normalize();
          normals.push(n.x, n.y, n.z);
          uvs.push(u, v);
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
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      return geo;
    }

    function createShieldArcGeo(radius, polarHalfAng, azimHalfAng, thickness, uSegs = 12, vSegs = 10) {
      const positions = [];
      const uvs = [];
      const indices = [];
      const rOut = radius + thickness * 0.5;
      const rIn = Math.max(0.01, radius - thickness * 0.5);

      const pushShell = (r, flip) => {
        const base = positions.length / 3;
        for (let iu = 0; iu <= uSegs; iu += 1) {
          const u = iu / uSegs;
          const phi = (u * 2 - 1) * azimHalfAng;
          const sinP = Math.sin(phi);
          const cosP = Math.cos(phi);
          for (let iv = 0; iv <= vSegs; iv += 1) {
            const v = iv / vSegs;
            const theta = (v * 2 - 1) * polarHalfAng;
            const cosT = Math.cos(theta);
            const sinT = Math.sin(theta);
            positions.push(r * cosT * sinP, r * sinT, r * cosT * cosP);
            uvs.push(u, v);
          }
        }
        const stride = vSegs + 1;
        for (let iu = 0; iu < uSegs; iu += 1) {
          for (let iv = 0; iv < vSegs; iv += 1) {
            const a = base + iu * stride + iv;
            const b = base + (iu + 1) * stride + iv;
            const c = base + (iu + 1) * stride + (iv + 1);
            const d = base + iu * stride + (iv + 1);
            if (flip) indices.push(a, b, d, b, c, d);
            else indices.push(a, d, b, b, d, c);
          }
        }
        return base;
      };

      const outBase = pushShell(rOut, false);
      const inBase = pushShell(rIn, true);
      const stride = vSegs + 1;

      const stitchEdge = (getIdxA, getIdxB, steps) => {
        for (let k = 0; k < steps; k += 1) {
          const o0 = outBase + getIdxA(k);
          const o1 = outBase + getIdxA(k + 1);
          const i0 = inBase + getIdxB(k);
          const i1 = inBase + getIdxB(k + 1);
          indices.push(o0, i0, o1, o1, i0, i1);
        }
      };

      // Left, right, bottom, top perimeter thickness walls
      stitchEdge((iv) => iv, (iv) => iv, vSegs);
      stitchEdge((iv) => uSegs * stride + (vSegs - iv), (iv) => uSegs * stride + (vSegs - iv), vSegs);
      stitchEdge((iu) => (uSegs - iu) * stride, (iu) => (uSegs - iu) * stride, uSegs);
      stitchEdge((iu) => iu * stride + vSegs, (iu) => iu * stride + vSegs, uSegs);

      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function createMobiusInfinityGeo(uSegs = 72, vSegs = 8, halfW = 0.052, halfThick = 0.014) {
      // Smooth 3D lemniscate/infinity ribbon with twist-free parallel reference framing + 1 full twist
      const evalPos = (t, out) => {
        const x = 0.285 * Math.sin(t);
        const y = 0.148 * Math.sin(t) * Math.cos(t) * 2.0;
        const z = 0.068 * Math.cos(t);
        return out.set(x, y, z);
      };
      const positions = [];
      const normals = [];
      const uvs = [];
      const indices = [];
      const cPos = new THREE.Vector3();
      const pPrev = new THREE.Vector3();
      const pNext = new THREE.Vector3();
      const tang = new THREE.Vector3();
      const refUp = new THREE.Vector3(0, 0, 1);
      const binorm = new THREE.Vector3();
      const norm = new THREE.Vector3();
      const rotN = new THREE.Vector3();
      const rotB = new THREE.Vector3();
      const p = new THREE.Vector3();
      const n = new THREE.Vector3();

      for (let i = 0; i <= uSegs; i += 1) {
        const u = i / uSegs;
        const t = u * Math.PI * 2;
        evalPos(t, cPos);
        evalPos(t - 0.002, pPrev);
        evalPos(t + 0.002, pNext);
        tang.subVectors(pNext, pPrev).normalize();
        binorm.crossVectors(tang, refUp).normalize();
        norm.crossVectors(binorm, tang).normalize();

        const twist = t; // 1 full twist around closed loop ensures seamless stitch at u=0 and u=1
        const cosTw = Math.cos(twist);
        const sinTw = Math.sin(twist);
        rotN.copy(norm).multiplyScalar(cosTw).addScaledVector(binorm, sinTw);
        rotB.copy(binorm).multiplyScalar(cosTw).addScaledVector(norm, -sinTw);

        for (let j = 0; j <= vSegs; j += 1) {
          const v = j / vSegs;
          const th = v * Math.PI * 2;
          const cosT = Math.cos(th);
          const sinT = Math.sin(th);
          p.copy(cPos)
            .addScaledVector(rotN, cosT * halfW)
            .addScaledVector(rotB, sinT * halfThick);
          positions.push(p.x, p.y, p.z);
          n.set(0, 0, 0)
            .addScaledVector(rotN, cosT / halfW)
            .addScaledVector(rotB, sinT / halfThick)
            .normalize();
          normals.push(n.x, n.y, n.z);
          uvs.push(u, v);
        }
      }
      const stride = vSegs + 1;
      for (let i = 0; i < uSegs; i += 1) {
        for (let j = 0; j < vSegs; j += 1) {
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
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      return geo;
    }

    function createShieldArcGeo(radius, polarHalfAng, azimHalfAng, thickness, uSegs = 12, vSegs = 10) {
      const positions = [];
      const uvs = [];
      const indices = [];
      const rOut = radius + thickness * 0.5;
      const rIn = Math.max(0.01, radius - thickness * 0.5);

      const pushShell = (r, flip) => {
        const base = positions.length / 3;
        for (let iu = 0; iu <= uSegs; iu += 1) {
          const u = iu / uSegs;
          const phi = (u * 2 - 1) * azimHalfAng;
          const sinP = Math.sin(phi);
          const cosP = Math.cos(phi);
          for (let iv = 0; iv <= vSegs; iv += 1) {
            const v = iv / vSegs;
            const theta = (v * 2 - 1) * polarHalfAng;
            const cosT = Math.cos(theta);
            const sinT = Math.sin(theta);
            positions.push(r * cosT * sinP, r * sinT, r * cosT * cosP);
            uvs.push(u, v);
          }
        }
        const stride = vSegs + 1;
        for (let iu = 0; iu < uSegs; iu += 1) {
          for (let iv = 0; iv < vSegs; iv += 1) {
            const a = base + iu * stride + iv;
            const b = base + (iu + 1) * stride + iv;
            const c = base + (iu + 1) * stride + (iv + 1);
            const d = base + iu * stride + (iv + 1);
            if (flip) indices.push(a, b, d, b, c, d);
            else indices.push(a, d, b, b, d, c);
          }
        }
        return base;
      };

      const outBase = pushShell(rOut, false);
      const inBase = pushShell(rIn, true);
      const stride = vSegs + 1;

      const stitchEdge = (getIdxA, getIdxB, steps) => {
        for (let k = 0; k < steps; k += 1) {
          const o0 = outBase + getIdxA(k);
          const o1 = outBase + getIdxA(k + 1);
          const i0 = inBase + getIdxB(k);
          const i1 = inBase + getIdxB(k + 1);
          indices.push(o0, i0, o1, o1, i0, i1);
        }
      };

      // Left, right, bottom, top perimeter thickness walls
      stitchEdge((iv) => iv, (iv) => iv, vSegs);
      stitchEdge((iv) => uSegs * stride + (vSegs - iv), (iv) => uSegs * stride + (vSegs - iv), vSegs);
      stitchEdge((iu) => (uSegs - iu) * stride, (iu) => (uSegs - iu) * stride, uSegs);
      stitchEdge((iu) => iu * stride + vSegs, (iu) => iu * stride + vSegs, uSegs);

      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function createRibbonStripGeo(curve, halfWidthFn, halfThick, uSegs = 40, vSegs = 10) {
      const positions = [];
      const uvs = [];
      const indices = [];
      const pts = curve.getSpacedPoints(uSegs);
      const tangs = [];
      for (let i = 0; i <= uSegs; i += 1) {
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(uSegs, i + 1)];
        tangs.push(new THREE.Vector3().subVectors(next, prev).normalize());
      }
      // Parallel-transport frame to avoid twist pinches along flowing silk curves
      const refHint = new THREE.Vector3(0, 0, 1);
      let prevN = new THREE.Vector3().crossVectors(tangs[0], refHint);
      if (prevN.lengthSq() < 1e-4) prevN.set(1, 0, 0);
      prevN.normalize();
      const rotAxis = new THREE.Vector3();
      const rotQ = new THREE.Quaternion();
      const bVec = new THREE.Vector3();
      const vPos = new THREE.Vector3();

      for (let i = 0; i <= uSegs; i += 1) {
        const u = i / uSegs;
        const T = tangs[i];
        if (i > 0) {
          const Tprev = tangs[i - 1];
          rotAxis.crossVectors(Tprev, T);
          const len = rotAxis.length();
          if (len > 1e-5) {
            rotAxis.divideScalar(len);
            const ang = Math.acos(clamp(Tprev.dot(T), -1, 1));
            rotQ.setFromAxisAngle(rotAxis, ang);
            prevN.applyQuaternion(rotQ).normalize();
          }
        }
        bVec.crossVectors(T, prevN).normalize();
        const hw = typeof halfWidthFn === 'function' ? halfWidthFn(u) : halfWidthFn;
        const cPos = pts[i];
        for (let j = 0; j <= vSegs; j += 1) {
          const v = j / vSegs;
          const th = v * Math.PI * 2;
          const cosT = Math.cos(th);
          const sinT = Math.sin(th);
          vPos.copy(cPos)
            .addScaledVector(prevN, cosT * hw)
            .addScaledVector(bVec, sinT * halfThick);
          positions.push(vPos.x, vPos.y, vPos.z);
          uvs.push(u, v);
        }
      }
      const stride = vSegs + 1;
      for (let i = 0; i < uSegs; i += 1) {
        for (let j = 0; j < vSegs; j += 1) {
          const a = i * stride + j;
          const b = (i + 1) * stride + j;
          const c = (i + 1) * stride + (j + 1);
          const d = i * stride + (j + 1);
          indices.push(a, b, d, b, c, d);
        }
      }
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function createCurvedFolioGeo(width, height, archDepth, thickness, uSegs = 14, vSegs = 10) {
      const positions = [];
      const uvs = [];
      const indices = [];
      const halfW = width * 0.5;
      const halfH = height * 0.5;
      const halfT = thickness * 0.5;
      const evalArchZ = (u) => {
        const s = u * 2 - 1;
        return archDepth * (1 - s * s);
      };
      const pushFace = (zOffset, flip) => {
        const base = positions.length / 3;
        for (let iu = 0; iu <= uSegs; iu += 1) {
          const u = iu / uSegs;
          const x = (u - 0.5) * width;
          const zArch = evalArchZ(u);
          for (let iv = 0; iv <= vSegs; iv += 1) {
            const v = iv / vSegs;
            const y = (v - 0.5) * height;
            positions.push(x, y, zArch + zOffset);
            uvs.push(u, v);
          }
        }
        const stride = vSegs + 1;
        for (let iu = 0; iu < uSegs; iu += 1) {
          for (let iv = 0; iv < vSegs; iv += 1) {
            const a = base + iu * stride + iv;
            const b = base + (iu + 1) * stride + iv;
            const c = base + (iu + 1) * stride + (iv + 1);
            const d = base + iu * stride + (iv + 1);
            if (flip) indices.push(a, d, b, b, d, c);
            else indices.push(a, b, d, b, c, d);
          }
        }
        return base;
      };
      const frontBase = pushFace(halfT, false);
      const backBase = pushFace(-halfT, true);
      const stride = vSegs + 1;
      const stitchRim = (getIdx, steps) => {
        for (let k = 0; k < steps; k += 1) {
          const f0 = frontBase + getIdx(k);
          const f1 = frontBase + getIdx(k + 1);
          const b0 = backBase + getIdx(k);
          const b1 = backBase + getIdx(k + 1);
          indices.push(f0, b0, f1, f1, b0, b1);
        }
      };
      // Left, right, bottom, top edge bevel walls
      stitchRim((iv) => iv, vSegs);
      stitchRim((iv) => uSegs * stride + (vSegs - iv), vSegs);
      stitchRim((iu) => (uSegs - iu) * stride, uSegs);
      stitchRim((iu) => iu * stride + vSegs, uSegs);

      // Keep subtle corner bevel feel via vertex-normal smoothing
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      // Prevent unused-var lint concern on halfW/halfH
      void halfW;
      void halfH;
      return geo;
    }

    function createCurvedFolioRimGeo(width, height, archDepth, tubeRadius = 0.0046) {
      const pts = [];
      const halfW = width * 0.5;
      const halfH = height * 0.5;
      const evalArchZ = (u) => {
        const s = u * 2 - 1;
        return archDepth * (1 - s * s);
      };
      const xSteps = 10;
      for (let i = 0; i <= xSteps; i += 1) {
        const u = i / xSteps;
        pts.push(new THREE.Vector3((u - 0.5) * width, halfH, evalArchZ(u)));
      }
      pts.push(new THREE.Vector3(halfW, 0, evalArchZ(1)));
      for (let i = xSteps; i >= 0; i -= 1) {
        const u = i / xSteps;
        pts.push(new THREE.Vector3((u - 0.5) * width, -halfH, evalArchZ(u)));
      }
      pts.push(new THREE.Vector3(-halfW, 0, evalArchZ(0)));
      return track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 52, tubeRadius, 8, true));
    }

    function createParametricShellGeo(evalPt, thickness, uSegs = 12, vSegs = 16) {
      const cols = uSegs + 1;
      const rows = vSegs + 1;
      const grid = new Array(cols * rows);
      for (let iu = 0; iu <= uSegs; iu += 1) {
        const u = iu / uSegs;
        for (let iv = 0; iv <= vSegs; iv += 1) {
          const v = iv / vSegs;
          grid[iu * rows + iv] = evalPt(u, v);
        }
      }

      const normals = new Array(cols * rows);
      const duVec = new THREE.Vector3();
      const dvVec = new THREE.Vector3();
      for (let iu = 0; iu <= uSegs; iu += 1) {
        const iu0 = Math.max(0, iu - 1);
        const iu1 = Math.min(uSegs, iu + 1);
        for (let iv = 0; iv <= vSegs; iv += 1) {
          const iv0 = Math.max(0, iv - 1);
          const iv1 = Math.min(vSegs, iv + 1);
          duVec.subVectors(grid[iu1 * rows + iv], grid[iu0 * rows + iv]);
          dvVec.subVectors(grid[iu * rows + iv1], grid[iu * rows + iv0]);
          const n = new THREE.Vector3().crossVectors(duVec, dvVec);
          if (n.lengthSq() < 1e-10) n.set(0, 0, 1);
          else n.normalize();
          normals[iu * rows + iv] = n;
        }
      }

      const positions = [];
      const uvs = [];
      const indices = [];
      const halfT = thickness * 0.5;
      const pushShell = (sign, flip) => {
        const base = positions.length / 3;
        for (let iu = 0; iu <= uSegs; iu += 1) {
          const u = iu / uSegs;
          for (let iv = 0; iv <= vSegs; iv += 1) {
            const v = iv / vSegs;
            const p = grid[iu * rows + iv];
            const n = normals[iu * rows + iv];
            positions.push(
              p.x + n.x * sign * halfT,
              p.y + n.y * sign * halfT,
              p.z + n.z * sign * halfT
            );
            uvs.push(u, v);
          }
        }
        for (let iu = 0; iu < uSegs; iu += 1) {
          for (let iv = 0; iv < vSegs; iv += 1) {
            const a = base + iu * rows + iv;
            const b = base + (iu + 1) * rows + iv;
            const c = base + (iu + 1) * rows + (iv + 1);
            const d = base + iu * rows + (iv + 1);
            if (flip) indices.push(a, d, b, b, d, c);
            else indices.push(a, b, d, b, c, d);
          }
        }
        return base;
      };

      const outerBase = pushShell(1, false);
      const innerBase = pushShell(-1, true);
      const stitchRim = (getIdx, steps) => {
        for (let k = 0; k < steps; k += 1) {
          const i0 = getIdx(k);
          const i1 = getIdx(k + 1);
          const f0 = outerBase + i0;
          const f1 = outerBase + i1;
          const b0 = innerBase + i0;
          const b1 = innerBase + i1;
          indices.push(f0, f1, b0, f1, b1, b0);
        }
      };

      stitchRim((iv) => iv, vSegs);
      stitchRim((iu) => iu * rows + vSegs, uSegs);
      stitchRim((iv) => uSegs * rows + (vSegs - iv), vSegs);
      stitchRim((iu) => (uSegs - iu) * rows, uSegs);

      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function getMotifGeoCache() {
      if (motifGeoCache) return motifGeoCache;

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

      // Shared Hybrid Signature Research Plinths (flush bottom at y = -0.386, matching y = -0.36 anchor)
      const resPlinthDiscGold = track(new THREE.CylinderGeometry(0.188, 0.200, 0.014, 32));
      const resPlinthDiscNavy = track(new THREE.CylinderGeometry(0.172, 0.186, 0.022, 32));
      const resPlinthDiscInlay = track(new THREE.TorusGeometry(0.158, 0.0046, 8, 36));
      resPlinthDiscInlay.rotateX(Math.PI * 0.5);
      const resPlinthDiscPad = track(new THREE.CylinderGeometry(0.144, 0.148, 0.006, 28));

      const resPlinthBarGold = makeCenteredExtrude(createRoundedRectShape(0.46, 0.185, 0.086), {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
        curveSegments: 10,
      });
      resPlinthBarGold.rotateX(-Math.PI * 0.5);
      const resPlinthBarNavy = makeCenteredExtrude(createRoundedRectShape(0.43, 0.160, 0.074), {
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
        curveSegments: 10,
      });
      resPlinthBarNavy.rotateX(-Math.PI * 0.5);
      const resPlinthBarRail = track(new THREE.BoxGeometry(0.31, 0.0055, 0.0065));

      // 1. tacit_collusion_control ('collusion-audit-prism'): Twin Architectural Crystal Blades + Orbiting Audit Ring
      const tacBladeTallOuter = createBeveledCrystalBladeGeo(0.156, 0.088, 0.58, 0.40, 0.048);
      const tacBladeTallCore = createBeveledCrystalBladeGeo(0.084, 0.048, 0.50, 0.42, 0.040);
      const tacBladeShortOuter = createBeveledCrystalBladeGeo(0.132, 0.078, 0.44, 0.46, -0.036);
      const tacBladeShortCore = createBeveledCrystalBladeGeo(0.072, 0.044, 0.37, 0.46, -0.030);
      const tacBladeSeat = track(new THREE.CylinderGeometry(0.072, 0.086, 0.022, 6));
      const tacEdgeStripTall = track(new THREE.BoxGeometry(0.008, 0.54, 0.008));
      const tacEdgeStripShort = track(new THREE.BoxGeometry(0.007, 0.40, 0.007));
      const tacHighlightFacet = track(new THREE.BoxGeometry(0.012, 0.32, 0.036));
      const tacSignalNode = track(new THREE.SphereGeometry(0.034, 16, 12));
      const tacAuditRingPts = [];
      for (let i = 0; i < 40; i += 1) {
        const a = (i / 40) * Math.PI * 2;
        tacAuditRingPts.push(new THREE.Vector3(Math.cos(a) * 0.285, Math.sin(a) * 0.205, 0));
      }
      const tacAuditRingCurve = new THREE.CatmullRomCurve3(tacAuditRingPts, true);
      const tacAuditRingGold = track(new THREE.TubeGeometry(tacAuditRingCurve, 44, 0.0075, 8, true));
      const tacAuditRingGlass = track(new THREE.TubeGeometry(tacAuditRingCurve, 40, 0.0135, 8, true));
      const tacAuditBead = track(new THREE.SphereGeometry(0.020, 14, 10));

      // 2. multi_agent_compliance ('compliance-gate-prism'): Luminous Architectural Arch Portal
      const cgpOuterArch = createSweptArchGeo(0.242, 0.285, -0.348, 0.036, 0.034, 28, 10);
      const cgpNavyArch = createSweptArchGeo(0.194, 0.226, -0.348, 0.019, 0.024, 24, 10);
      const cgpSpectralArch = createSweptArchGeo(0.168, 0.192, -0.348, 0.015, 0.018, 24, 10);
      const cgpGoldArchPts = [];
      for (let i = 0; i <= 24; i += 1) {
        const s = (i / 24) * 2 - 1;
        cgpGoldArchPts.push(new THREE.Vector3(s * 0.142, -0.348 + 0.462 * (1 - s * s), 0));
      }
      const cgpGoldArch = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cgpGoldArchPts), 28, 0.0062, 8, false));
      const cgpCrestHalo = createSweptArchGeo(0.118, 0.314, 0.232, 0.014, 0.014, 16, 8);
      const cgpBaseShoe = track(new THREE.CylinderGeometry(0.044, 0.052, 0.024, 16));
      const cgpPortalCore = track(new THREE.SphereGeometry(0.080, 20, 14));
      const cgpPortalShell = track(new THREE.SphereGeometry(0.105, 22, 16));
      const cgpPortalHalo = track(new THREE.TorusGeometry(0.126, 0.0055, 8, 32));

      // 3. mphys_thesis ('aero-pde'): Flowing Spectral Wave Ribbon (no mechanical legs)
      const pdeWaveMain = createParametricWaveSheetGeo(32, 8, 0.58, 0.25, 0.0, 1.08);
      const pdeWaveUpper = createParametricWaveSheetGeo(28, 6, 0.52, 0.19, 1.15, 0.90);
      const pdeWaveLower = createParametricWaveSheetGeo(26, 6, 0.48, 0.17, -1.05, 0.78);
      const pdeRimFrontPts = [];
      const pdeRimBackPts = [];
      for (let i = 0; i <= 28; i += 1) {
        const u = i / 28;
        const x = (u - 0.5) * 0.58;
        const env = Math.pow(Math.sin(u * Math.PI), 0.55);
        const yF = (Math.sin(u * Math.PI * 2.4) * 0.11 + Math.cos(Math.PI * 1.4 - u * Math.PI * 1.2) * 0.055) * 1.08 * (0.35 + 0.65 * env);
        const yB = (Math.sin(u * Math.PI * 2.4) * 0.11 + Math.cos(-u * Math.PI * 1.2) * 0.055) * 1.08 * (0.35 + 0.65 * env);
        pdeRimFrontPts.push(new THREE.Vector3(x, yF, 0.125));
        pdeRimBackPts.push(new THREE.Vector3(x, yB, -0.125));
      }
      const pdeGoldRimFront = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pdeRimFrontPts), 30, 0.0062, 7, false));
      const pdeGoldRimBack = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pdeRimBackPts), 30, 0.0062, 7, false));
      const pdeFocalNode = track(new THREE.SphereGeometry(0.036, 16, 12));

      // 4. ukqhack26 ('quantum-bifurcation'): Swirling Orbital Glass & Gold Ribbon Core
      const ranCoreTmp = new THREE.IcosahedronGeometry(0.112, 1);
      const ranCoreFaceted = ranCoreTmp.toNonIndexed();
      ranCoreTmp.dispose();
      ranCoreFaceted.computeVertexNormals();
      track(ranCoreFaceted);
      const ranCoreShell = track(new THREE.SphereGeometry(0.142, 22, 16));
      const ranStemCollar = track(new THREE.CylinderGeometry(0.044, 0.088, 0.11, 24));
      const makeRanOrbitCurve = (rx, rz, tiltWave, phase) => {
        const pts = [];
        for (let i = 0; i <= 28; i += 1) {
          const u = i / 28;
          const a = (u - 0.5) * Math.PI * 1.92 + phase;
          const env = 0.30 + 0.70 * Math.sin(u * Math.PI);
          pts.push(new THREE.Vector3(
            Math.cos(a) * rx,
            Math.sin(a * 1.25) * tiltWave * env,
            Math.sin(a) * rz
          ));
        }
        return new THREE.CatmullRomCurve3(pts);
      };
      const ranRibbonA = createRibbonSweepGeo(makeRanOrbitCurve(0.285, 0.225, 0.21, 0.0), 34, 0.044, 0.012, 10);
      const ranRibbonB = createRibbonSweepGeo(makeRanOrbitCurve(0.265, 0.245, 0.23, 1.45), 34, 0.038, 0.011, 10);
      const ranRibbonC = createRibbonSweepGeo(makeRanOrbitCurve(0.248, 0.210, 0.19, 2.75), 32, 0.034, 0.010, 10);
      const ranGoldOrbitA = track(new THREE.TorusGeometry(0.282, 0.0062, 8, 40));
      const ranGoldOrbitB = track(new THREE.TorusGeometry(0.242, 0.0052, 8, 36));
      const ranOrbitalBead = track(new THREE.SphereGeometry(0.021, 14, 10));

      // 5. universal-quantum ('qec-lattice'): Concentric Protective Stabilizer Shell around Luminous Logical Core
      const qecLogicalCore = track(new THREE.SphereGeometry(0.096, 22, 16));
      const qecCoreMeridian = track(new THREE.TorusGeometry(0.122, 0.0046, 8, 36));
      const qecInnerShieldArc = createShieldArcGeo(0.178, 0.88, 0.30, 0.014, 12, 10);
      const qecOuterShieldArc = createShieldArcGeo(0.244, 0.96, 0.22, 0.012, 14, 8);
      const qecInnerGoldGeos = [];
      for (let k = 0; k < 4; k += 1) {
        const yaw = k * Math.PI * 0.5;
        [-0.30, 0.30].forEach((az) => {
          const pts = [];
          for (let s = 0; s <= 12; s += 1) {
            const th = ((s / 12) * 2 - 1) * 0.88;
            const r = 0.178;
            const lx = r * Math.cos(th) * Math.sin(az);
            const ly = r * Math.sin(th);
            const lz = r * Math.cos(th) * Math.cos(az);
            pts.push(new THREE.Vector3(
              lx * Math.cos(yaw) + lz * Math.sin(yaw),
              ly,
              -lx * Math.sin(yaw) + lz * Math.cos(yaw)
            ));
          }
          qecInnerGoldGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.0046, 6, false));
        });
      }
      const qecInnerGoldFrame = createMergedBufferGeo(qecInnerGoldGeos);
      const qecOuterRingGeos = [];
      const qecOuterRingA = new THREE.TorusGeometry(0.252, 0.0058, 8, 44);
      qecOuterRingGeos.push(qecOuterRingA);
      const qecOuterRingB = new THREE.TorusGeometry(0.252, 0.0058, 8, 44);
      qecOuterRingB.rotateY(Math.PI * 0.5);
      qecOuterRingGeos.push(qecOuterRingB);
      const qecEquatorialRing = new THREE.TorusGeometry(0.246, 0.0062, 8, 44);
      qecEquatorialRing.rotateX(Math.PI * 0.5);
      qecOuterRingGeos.push(qecEquatorialRing);
      const qecOuterGoldArches = createMergedBufferGeo(qecOuterRingGeos);
      const qecAncillaGeos = [];
      for (let k = 0; k < 4; k += 1) {
        const ang = k * Math.PI * 0.5 + Math.PI * 0.25;
        const n = new THREE.OctahedronGeometry(0.022, 0);
        n.translate(Math.cos(ang) * 0.246, 0, Math.sin(ang) * 0.246);
        qecAncillaGeos.push(n);
      }
      [-0.254, 0.254].forEach((py) => {
        const p = new THREE.OctahedronGeometry(0.020, 0);
        p.translate(0, py, 0);
        qecAncillaGeos.push(p);
      });
      const qecAncillaNodes = createMergedBufferGeo(qecAncillaGeos);
      const qecBaseCup = track(new THREE.CylinderGeometry(0.078, 0.106, 0.044, 24));

      // 6. tmms_quantum_dots_DBR ('dbr-cavity'): Faceted Crystal Prism & Gold-Edged Cavity
      const dbrPrismOuter = makeTrackedNonIndexedOcta(0.258, 0.90, 1.24, 0.90);
      const dbrPrismInner = makeTrackedNonIndexedOcta(0.172, 0.90, 1.18, 0.90);
      const dbrQdCore = track(new THREE.SphereGeometry(0.092, 20, 14));
      const dbrMicroRing = track(new THREE.TorusGeometry(0.104, 0.0050, 8, 28));
      const dbrApexCollar = track(new THREE.CylinderGeometry(0.042, 0.086, 0.056, 8));
      // Merge 12 fine gold crystal edge struts + 6 vertex beads into a single crisp draw call
      const dbrEdgeGeos = [];
      const rx = 0.258 * 0.90;
      const ry = 0.258 * 1.24;
      const rz = 0.258 * 0.90;
      const octVerts = [
        new THREE.Vector3(0, ry, 0),
        new THREE.Vector3(0, -ry, 0),
        new THREE.Vector3(rx, 0, 0),
        new THREE.Vector3(0, 0, rz),
        new THREE.Vector3(-rx, 0, 0),
        new THREE.Vector3(0, 0, -rz),
      ];
      const octEdges = [
        [0, 2], [0, 3], [0, 4], [0, 5],
        [1, 2], [1, 3], [1, 4], [1, 5],
        [2, 3], [3, 4], [4, 5], [5, 2],
      ];
      octEdges.forEach(([ia, ib]) => {
        dbrEdgeGeos.push(new THREE.TubeGeometry(new THREE.LineCurve3(octVerts[ia], octVerts[ib]), 1, 0.0052, 6, false));
      });
      octVerts.forEach((v) => {
        const b = new THREE.SphereGeometry(0.0125, 8, 6);
        b.translate(v.x, v.y, v.z);
        dbrEdgeGeos.push(b);
      });
      const dbrGoldFrame = createMergedBufferGeo(dbrEdgeGeos);

      // 7. quantum_entanglement ('entangled-photons'): Floating Mobius / Infinity Ribbon
      const entMobiusSpectral = createMobiusInfinityGeo(72, 8, 0.058, 0.015);
      const entMobiusClear = createMobiusInfinityGeo(64, 6, 0.030, 0.020);
      const entLoopPts = [];
      for (let i = 0; i < 64; i += 1) {
        const t = (i / 64) * Math.PI * 2;
        entLoopPts.push(new THREE.Vector3(
          0.285 * Math.sin(t),
          0.148 * Math.sin(t) * Math.cos(t) * 2.0,
          0.068 * Math.cos(t)
        ));
      }
      const entGoldArc = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(entLoopPts, true), 64, 0.0062, 7, true));
      const entPhotonNode = track(new THREE.SphereGeometry(0.040, 16, 12));
      const entWhisperRing = track(new THREE.TorusGeometry(0.118, 0.0060, 8, 32));
      entWhisperRing.rotateX(Math.PI * 0.5);

      // 8. nqcc ('trapped-ions'): Sweeping Fluid Open-Rail Hyperbolic Optical Conduit with Glowing Ion Beads
      const ionFlarePts = [];
      for (let i = 0; i <= 14; i += 1) {
        const s = i / 14;
        const r = 0.092 + 0.068 * s * s;
        const x = 0.135 + 0.125 * s;
        ionFlarePts.push(new THREE.Vector2(r, x));
      }
      const ionEndFlare = track(new THREE.LatheGeometry(ionFlarePts, 28));
      ionEndFlare.rotateZ(-Math.PI * 0.5);

      const ionFlareRimGeos = [];
      [-1, 1].forEach((sx) => {
        const outerLip = new THREE.TorusGeometry(0.160, 0.0068, 10, 32);
        outerLip.rotateY(Math.PI * 0.5);
        outerLip.translate(sx * 0.260, 0, 0);
        ionFlareRimGeos.push(outerLip);

        const waistCollar = new THREE.TorusGeometry(0.094, 0.0054, 8, 28);
        waistCollar.rotateY(Math.PI * 0.5);
        waistCollar.translate(sx * 0.135, 0, 0);
        ionFlareRimGeos.push(waistCollar);
      });
      const ionFlareGoldRims = createMergedBufferGeo(ionFlareRimGeos);

      const makeHyperRailCurve = (ang) => {
        const pts = [];
        for (let i = 0; i <= 20; i += 1) {
          const u = i / 20;
          const x = (u - 0.5) * 0.504;
          const norm = x / 0.252;
          const r = 0.088 + 0.064 * norm * norm;
          pts.push(new THREE.Vector3(x, Math.sin(ang) * r, Math.cos(ang) * r));
        }
        return new THREE.CatmullRomCurve3(pts);
      };

      const ionGoldRailGeos = [0, 2].map((k) => {
        const ang = (k * Math.PI) / 2 + Math.PI * 0.25;
        return new THREE.TubeGeometry(makeHyperRailCurve(ang), 24, 0.0066, 8, false);
      });
      // Sweeping S-curved cradle arcs joining the bar plinth cleanly to the flared collars
      [-1, 1].forEach((sx) => {
        const cradleCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(sx * 0.125, -0.354, 0),
          new THREE.Vector3(sx * 0.185, -0.245, 0),
          new THREE.Vector3(sx * 0.212, -0.155, 0),
          new THREE.Vector3(sx * 0.195, -0.100, 0),
        ]);
        ionGoldRailGeos.push(new THREE.TubeGeometry(cradleCurve, 16, 0.0082, 8, false));
      });
      const ionHyperRailsGold = createMergedBufferGeo(ionGoldRailGeos);

      const ionGlassRailGeos = [1, 3].map((k) => {
        const ang = (k * Math.PI) / 2 + Math.PI * 0.25;
        return new THREE.TubeGeometry(makeHyperRailCurve(ang), 24, 0.0085, 8, false);
      });
      [1, -1].forEach((sy) => {
        const arcPts = [];
        for (let i = 0; i <= 22; i += 1) {
          const u = i / 22;
          const x = (u - 0.5) * 0.510;
          const y = sy * (0.125 + 0.078 * Math.cos((u - 0.5) * Math.PI));
          arcPts.push(new THREE.Vector3(x, y, 0));
        }
        ionGlassRailGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPts), 24, 0.0092, 8, false));
      });
      const ionHyperRailsGlass = createMergedBufferGeo(ionGlassRailGeos);

      const ionUpperHaloPts = [];
      for (let i = 0; i <= 22; i += 1) {
        const u = i / 22;
        const x = (u - 0.5) * 0.510;
        const y = 0.132 + 0.082 * Math.cos((u - 0.5) * Math.PI);
        ionUpperHaloPts.push(new THREE.Vector3(x, y, 0));
      }
      const ionUpperHaloGold = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ionUpperHaloPts), 24, 0.0052, 7, false));

      const ionAxisFilament = track(new THREE.CylinderGeometry(0.0055, 0.0055, 0.36, 8));
      ionAxisFilament.rotateZ(Math.PI * 0.5);
      // Merge 5 evenly spaced ion beads into 1 draw call carrying aParam ∈ [0..1]
      const ionBeadGeos = [];
      for (let i = 0; i < 5; i += 1) {
        const param = i / 4;
        const xPos = (param - 0.5) * 0.312;
        const raw = new THREE.SphereGeometry(0.046, 14, 10);
        const g = raw.toNonIndexed();
        raw.dispose();
        g.translate(xPos, 0, 0);
        const count = g.attributes.position.count;
        const arr = new Float32Array(count);
        arr.fill(param);
        g.setAttribute('aParam', new THREE.BufferAttribute(arr, 1));
        ionBeadGeos.push(g);
      }
      const ionBeadsMerged = createMergedBufferGeo(ionBeadGeos);

      // 9. epq ('spacetime-quanta'): Curved Spacetime Well + Suspended Dual Spheres
      const stWellPts = [];
      for (let i = 0; i <= 18; i += 1) {
        const s = i / 18;
        const r = 0.055 + 0.241 * s;
        const y = -0.295 + 0.350 * s * s;
        stWellPts.push(new THREE.Vector2(r, y));
      }
      const stWellSurface = track(new THREE.LatheGeometry(stWellPts, 34));
      const stWellRimGlass = track(new THREE.TorusGeometry(0.296, 0.010, 10, 36));
      stWellRimGlass.rotateX(Math.PI * 0.5);
      const stWellRimGold = track(new THREE.TorusGeometry(0.305, 0.0052, 8, 36));
      stWellRimGold.rotateX(Math.PI * 0.5);
      const stThroatPedestal = track(new THREE.CylinderGeometry(0.052, 0.072, 0.068, 24));
      const stGridGeos = [];
      for (let m = 0; m < 8; m += 1) {
        const phi = (m / 8) * Math.PI * 2;
        const mPts = [];
        for (let i = 0; i <= 12; i += 1) {
          const s = i / 12;
          const r = 0.056 + 0.241 * s;
          const y = -0.292 + 0.350 * s * s;
          mPts.push(new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r));
        }
        stGridGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mPts), 14, 0.0036, 6, false));
      }
      [0.36, 0.64, 0.86].forEach((s) => {
        const r = 0.056 + 0.241 * s;
        const y = -0.292 + 0.350 * s * s;
        const ring = new THREE.TorusGeometry(r, 0.0036, 6, 32);
        ring.rotateX(Math.PI * 0.5);
        ring.translate(0, y, 0);
        stGridGeos.push(ring);
      });
      const stGoldMeridianGrid = createMergedBufferGeo(stGridGeos);
      const stMacroCore = track(new THREE.SphereGeometry(0.052, 18, 12));
      const stMacroShell = track(new THREE.SphereGeometry(0.076, 20, 14));
      const stMacroRing = track(new THREE.TorusGeometry(0.096, 0.0048, 8, 28));
      const stQuantumOuter = track(new THREE.SphereGeometry(0.052, 18, 14));
      const stQuantumCore = track(new THREE.SphereGeometry(0.034, 14, 10));
      const stQuantumCollar = track(new THREE.TorusGeometry(0.070, 0.0045, 8, 24));

      // Fun Motif H: Command Directive Prism (Command Centre) — Fanned Translucent Glass Folios
      const cdpFolioCenter = createCurvedFolioGeo(0.275, 0.500, 0.036, 0.011, 14, 10);
      const cdpFolioCenterRim = createCurvedFolioRimGeo(0.275, 0.500, 0.036, 0.0046);
      const cdpFolioWing = createCurvedFolioGeo(0.252, 0.440, 0.032, 0.010, 12, 10);
      const cdpFolioWingRim = createCurvedFolioRimGeo(0.252, 0.440, 0.032, 0.0044);
      const cdpFolioRule = track(new THREE.BoxGeometry(0.145, 0.0055, 0.0055));
      const cdpDirectiveOrb = track(new THREE.SphereGeometry(0.056, 18, 14));
      const cdpDirectiveShell = track(new THREE.SphereGeometry(0.074, 16, 12));
      const cdpDirectiveGimbal = track(new THREE.TorusGeometry(0.096, 0.0046, 8, 36));
      const cdpCradleCollar = track(new THREE.CylinderGeometry(0.062, 0.084, 0.036, 20));

      // Fun Motif I: Wardrobe Lens Lattice (Wardrobe Scout) — Abstract Tailored Blazer / Sculpted Glass Lapel Shell
      const wllLerpKnots = (t, knots) => {
        if (t <= knots[0][0]) return knots[0][1];
        for (let i = 0; i < knots.length - 1; i += 1) {
          const [t0, y0] = knots[i];
          const [t1, y1] = knots[i + 1];
          if (t <= t1) {
            const k = (t - t0) / Math.max(t1 - t0, 1e-6);
            const s = k * k * (3 - 2 * k);
            return y0 + (y1 - y0) * s;
          }
        }
        return knots[knots.length - 1][1];
      };
      const wllSampleLinear = (t, knots) => {
        if (t <= knots[0][0]) return knots[0][1];
        for (let i = 0; i < knots.length - 1; i += 1) {
          const [t0, y0] = knots[i];
          const [t1, y1] = knots[i + 1];
          if (t <= t1) {
            const k = (t - t0) / Math.max(t1 - t0, 1e-6);
            return y0 + (y1 - y0) * k;
          }
        }
        return knots[knots.length - 1][1];
      };
      const wllOuterContourKnots = [
        [0.00, 0.178],
        [0.18, 0.156],
        [0.36, 0.138],
        [0.56, 0.158],
        [0.74, 0.175],
        [0.90, 0.212],
        [1.00, 0.215],
      ];
      const wllInnerOpeningX = (v) => {
        if (v >= 0.36) {
          const t = (v - 0.36) / 0.64;
          return 0.016 + 0.052 * Math.pow(t, 0.90);
        }
        const t = (0.36 - v) / 0.36;
        return 0.016 + 0.064 * Math.pow(t, 1.32);
      };
      const wllEvalFrontCoord = (side, xAbs, v) => {
        const xIn = wllInnerOpeningX(v);
        const xOut = wllLerpKnots(v, wllOuterContourKnots);
        const uNorm = clamp((xAbs - xIn) / Math.max(xOut - xIn, 0.02), 0, 1);
        const yBot = -0.246 + 0.040 * Math.pow(1 - uNorm, 1.55);
        const yTop = 0.228 - 0.056 * Math.pow(uNorm, 1.15);
        const y = yBot + (yTop - yBot) * v;
        const zFront = 0.092 + 0.018 * Math.sin(v * Math.PI);
        const zSide = 0.010 - 0.016 * v;
        const z = zSide + (zFront - zSide) * Math.pow(Math.cos(uNorm * Math.PI * 0.5), 0.78);
        return new THREE.Vector3(side * xAbs, y, z);
      };
      const makeWllFrontPanel = (side) => createParametricShellGeo(
        (u, v) => {
          const xIn = wllInnerOpeningX(v);
          const xOut = wllLerpKnots(v, wllOuterContourKnots);
          const xAbs = xIn + (xOut - xIn) * u;
          return wllEvalFrontCoord(side, xAbs, v);
        },
        0.011,
        12,
        18
      );
      const wllFrontPanelL = makeWllFrontPanel(-1);
      const wllFrontPanelR = makeWllFrontPanel(1);

      const wllLapelWidthKnots = [
        [0.00, 0.008],
        [0.34, 0.044],
        [0.54, 0.068],
        [0.61, 0.032],
        [0.65, 0.034],
        [0.76, 0.052],
        [1.00, 0.022],
      ];
      const wllEvalLapelPt = (side, u, t) => {
        const v = 0.36 + 0.64 * t;
        const xIn = wllInnerOpeningX(v);
        const w = wllSampleLinear(t, wllLapelWidthKnots);
        const xAbs = xIn + u * w;
        const p = wllEvalFrontCoord(side, xAbs, v);
        const lift = 0.011 + 0.007 * Math.sin(u * Math.PI * 0.65) + 0.004 * (1 - u);
        p.z += lift;
        p.y += 0.004 * Math.sin(u * Math.PI);
        return p;
      };
      const makeWllLapel = (side) => createParametricShellGeo(
        (u, t) => wllEvalLapelPt(side, u, t),
        0.009,
        6,
        28
      );
      const wllLapelL = makeWllLapel(-1);
      const wllLapelR = makeWllLapel(1);

      const wllEvalBackPt = (u, v) => {
        const s = u * 2 - 1;
        const xHalf = wllLerpKnots(v, [
          [0.00, 0.175],
          [0.18, 0.154],
          [0.36, 0.136],
          [0.58, 0.158],
          [0.76, 0.174],
          [0.90, 0.212],
          [1.00, 0.212],
        ]);
        const x = s * xHalf;
        const shoulderProfile = 1 - Math.abs(s);
        const yBot = -0.246 + 0.010 * s * s;
        const yTop = 0.172 + 0.088 * Math.pow(shoulderProfile, 0.72);
        const y = yBot + (yTop - yBot) * v;
        const zCenter = -0.078 - 0.014 * Math.sin(v * Math.PI);
        const zEdge = -0.016 - 0.006 * v;
        let z = zEdge + (zCenter - zEdge) * Math.pow(Math.cos(s * Math.PI * 0.5), 0.72);
        if (v > 0.86) {
          const collarRoll = Math.sin(((v - 0.86) / 0.14) * Math.PI * 0.5);
          z += collarRoll * 0.012 * (0.35 + 0.65 * shoulderProfile);
        }
        return new THREE.Vector3(x, y, z);
      };
      const wllBackShell = createParametricShellGeo(wllEvalBackPt, 0.011, 16, 16);

      const wllGoldPiping = (() => {
        const parts = [];
        const addTube = (pts, radius = 0.0032, radialSegs = 6) => {
          const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.22);
          parts.push(new THREE.TubeGeometry(curve, Math.max(18, pts.length * 2), radius, radialSegs, false));
        };
        [-1, 1].forEach((side) => {
          // Outer notched lapel silhouette piping
          const lapelTs = [0.0, 0.14, 0.28, 0.42, 0.54, 0.575, 0.61, 0.65, 0.76, 0.88, 1.0];
          addTube(lapelTs.map((t) => wllEvalLapelPt(side, 1, t).add(new THREE.Vector3(0, 0, 0.003))), 0.0034);
          // Inner V-opening lapel crease
          const innerTs = [0.0, 0.25, 0.5, 0.75, 1.0];
          addTube(innerTs.map((t) => wllEvalLapelPt(side, 0, t).add(new THREE.Vector3(0, 0, 0.003))), 0.0029);
          // Lower front V-cutaway opening contour (below button stance)
          const cutVs = [0.0, 0.12, 0.24, 0.36];
          addTube(cutVs.map((v) => wllEvalFrontCoord(side, wllInnerOpeningX(v), v)), 0.0029);
          // Shoulder slope contour seam
          const shoulderUs = [0.0, 0.33, 0.66, 1.0];
          addTube(shoulderUs.map((u) => wllEvalFrontCoord(side, wllInnerOpeningX(1) + (wllOuterContourKnots[6][1] - wllInnerOpeningX(1)) * u, 1.0)), 0.0031);
          // Subtle cutaway front hem piping
          addTube(shoulderUs.map((u) => wllEvalFrontCoord(side, wllInnerOpeningX(0) + (wllOuterContourKnots[0][1] - wllInnerOpeningX(0)) * u, 0.0)), 0.0028);
          // Outer tailored front armscye & waist silhouette piping (so side/3-4 angles read continuously)
          const sideVs = [0.0, 0.18, 0.36, 0.56, 0.74, 0.90, 1.0];
          addTube(sideVs.map((v) => wllEvalFrontCoord(side, wllLerpKnots(v, wllOuterContourKnots), v)), 0.0026);
          // Rear shell side contour seam
          const backSideU = side < 0 ? 0.0 : 1.0;
          addTube(sideVs.map((v) => wllEvalBackPt(backSideU, v)), 0.0025);
        });
        // Curved rear collar top crest rim & rear bottom hem rim
        const collarPts = [];
        const backHemPts = [];
        for (let i = 0; i <= 14; i += 1) {
          collarPts.push(wllEvalBackPt(i / 14, 1.0));
          backHemPts.push(wllEvalBackPt(i / 14, 0.0));
        }
        addTube(collarPts, 0.0034);
        addTube(backHemPts, 0.0026);
        return createMergedBufferGeo(parts);
      })();

      const wllPlinthHalo = track(new THREE.TorusGeometry(0.146, 0.0035, 8, 40));
      wllPlinthHalo.rotateX(Math.PI * 0.5);
      const wllClaspOrb = track(new THREE.SphereGeometry(0.020, 16, 12));
      const wllClaspBezel = track(new THREE.TorusGeometry(0.029, 0.0032, 8, 32));
      const wllClaspAura = track(new THREE.TorusGeometry(0.041, 0.0022, 8, 32));

      // Fun Motif J: Finance Ledger Vault (Finance Hub) — Ascending Crystal Prism Cascade
      const flvColumnHeights = [0.22, 0.32, 0.43, 0.56];
      const flvColumnGeos = flvColumnHeights.map((h) => {
        const g = makeCenteredExtrude(createRoundedRectShape(0.060, h, 0.010), {
          depth: 0.052,
          bevelEnabled: true,
          bevelThickness: 0.006,
          bevelSize: 0.006,
          bevelSegments: 2,
          curveSegments: 6,
        });
        g.translate(0, h * 0.5, 0);
        return g;
      });
      const flvColumnCoreGeos = flvColumnHeights.map((h) => {
        const ch = Math.max(0.10, h - 0.036);
        const g = track(new THREE.BoxGeometry(0.026, ch, 0.026));
        g.translate(0, ch * 0.5 + 0.014, 0);
        return g;
      });
      const flvColumnCap = track(new THREE.BoxGeometry(0.068, 0.009, 0.068));
      const flvColumnCapLip = track(new THREE.BoxGeometry(0.050, 0.006, 0.050));
      const flvDatumRing = track(new THREE.TorusGeometry(0.168, 0.0052, 8, 40));
      flvDatumRing.rotateX(Math.PI * 0.5);
      const flvBalanceRingGold = track(new THREE.TorusGeometry(0.278, 0.0072, 12, 56));
      const flvBalanceRingGlass = track(new THREE.TorusGeometry(0.262, 0.0085, 10, 48));
      const flvPoiseNode = track(new THREE.SphereGeometry(0.046, 18, 14));
      const flvPoiseShell = track(new THREE.SphereGeometry(0.062, 16, 12));
      const flvCounterBead = track(new THREE.SphereGeometry(0.018, 14, 10));

      // Fun Motif K: Interactive Mechanism Rig (Interactive Mechanisms) — Exploded Holographic Mechatronic Core
      const createSegmentedPlateGeo = (innerR, outerR, startAng, endAng, depth) => {
        const s = new THREE.Shape();
        s.absarc(0, 0, outerR, startAng, endAng, false);
        s.absarc(0, 0, innerR, endAng, startAng, true);
        s.closePath();
        return makeCenteredExtrude(s, {
          depth,
          bevelEnabled: true,
          bevelThickness: 0.0038,
          bevelSize: 0.0035,
          bevelSegments: 2,
          curveSegments: 16,
        });
      };

      const imrEmitterBase = track(new THREE.CylinderGeometry(0.088, 0.112, 0.022, 28));
      const imrEmitterRim = track(new THREE.TorusGeometry(0.092, 0.0042, 8, 36));
      imrEmitterRim.rotateX(Math.PI * 0.5);
      const imrCoreOrb = track(new THREE.SphereGeometry(0.072, 22, 16));
      const imrCoreShell = track(new THREE.SphereGeometry(0.088, 20, 14));
      const imrCoreMeridian = track(new THREE.TorusGeometry(0.096, 0.0044, 8, 36));
      const imrLayerBackArc = createSegmentedPlateGeo(0.120, 0.212, -1.13, 1.13, 0.012);
      const imrLayerBackRing = track(new THREE.TorusGeometry(0.166, 0.0038, 8, 44));
      const imrLayerMidArc = createSegmentedPlateGeo(0.138, 0.246, -0.78, 0.78, 0.014);
      const imrLayerMidTicks = (() => {
        const parts = [];
        for (let k = 0; k < 3; k += 1) {
          const ang = (k * Math.PI * 2) / 3;
          const g = new THREE.BoxGeometry(0.042, 0.0055, 0.0065);
          g.translate(0.258, 0, 0);
          g.rotateZ(ang);
          parts.push(g);
        }
        return createMergedBufferGeo(parts);
      })();
      const imrLayerFrontArc = createSegmentedPlateGeo(0.104, 0.194, -1.03, 1.03, 0.011);
      const imrLayerFrontReticle = track(new THREE.TorusGeometry(0.112, 0.0040, 8, 36));
      const imrCalibHairlines = (() => {
        const parts = [];
        [
          [0.145, 0],
          [-0.145, 0],
          [0, 0.145],
          [0, -0.145],
        ].forEach(([rx, ry]) => {
          const r = new THREE.CylinderGeometry(0.0026, 0.0026, 0.34, 8);
          r.rotateX(Math.PI * 0.5);
          r.translate(rx, ry, 0);
          parts.push(r);
        });
        const hBar = new THREE.CylinderGeometry(0.0024, 0.0024, 0.44, 8);
        hBar.rotateZ(Math.PI * 0.5);
        parts.push(hBar);
        const vBar = new THREE.CylinderGeometry(0.0024, 0.0024, 0.44, 8);
        parts.push(vBar);
        return createMergedBufferGeo(parts);
      })();
      const imrAxisNode = track(new THREE.SphereGeometry(0.011, 10, 8));

      motifGeoCache = {
        resPlinthDiscGold,
        resPlinthDiscNavy,
        resPlinthDiscInlay,
        resPlinthDiscPad,
        resPlinthBarGold,
        resPlinthBarNavy,
        resPlinthBarRail,
        tacBladeTallOuter,
        tacBladeTallCore,
        tacBladeShortOuter,
        tacBladeShortCore,
        tacBladeSeat,
        tacEdgeStripTall,
        tacEdgeStripShort,
        tacHighlightFacet,
        tacSignalNode,
        tacAuditRingGold,
        tacAuditRingGlass,
        tacAuditBead,
        cgpOuterArch,
        cgpNavyArch,
        cgpSpectralArch,
        cgpGoldArch,
        cgpCrestHalo,
        cgpBaseShoe,
        cgpPortalCore,
        cgpPortalShell,
        cgpPortalHalo,
        pdeWaveMain,
        pdeWaveUpper,
        pdeWaveLower,
        pdeGoldRimFront,
        pdeGoldRimBack,
        pdeFocalNode,
        ranCoreFaceted,
        ranCoreShell,
        ranStemCollar,
        ranRibbonA,
        ranRibbonB,
        ranRibbonC,
        ranGoldOrbitA,
        ranGoldOrbitB,
        ranOrbitalBead,
        qecLogicalCore,
        qecCoreMeridian,
        qecInnerShieldArc,
        qecOuterShieldArc,
        qecInnerGoldFrame,
        qecOuterGoldArches,
        qecAncillaNodes,
        qecBaseCup,
        dbrPrismOuter,
        dbrPrismInner,
        dbrQdCore,
        dbrMicroRing,
        dbrApexCollar,
        dbrGoldFrame,
        entMobiusSpectral,
        entMobiusClear,
        entGoldArc,
        entPhotonNode,
        entWhisperRing,
        ionEndFlare,
        ionFlareGoldRims,
        ionHyperRailsGold,
        ionHyperRailsGlass,
        ionUpperHaloGold,
        ionAxisFilament,
        ionBeadsMerged,
        stWellSurface,
        stWellRimGlass,
        stWellRimGold,
        stThroatPedestal,
        stGoldMeridianGrid,
        stMacroCore,
        stMacroShell,
        stMacroRing,
        stQuantumOuter,
        stQuantumCore,
        stQuantumCollar,
        cdpFolioCenter,
        cdpFolioCenterRim,
        cdpFolioWing,
        cdpFolioWingRim,
        cdpFolioRule,
        cdpDirectiveOrb,
        cdpDirectiveShell,
        cdpDirectiveGimbal,
        cdpCradleCollar,
        wllFrontPanelL,
        wllFrontPanelR,
        wllLapelL,
        wllLapelR,
        wllBackShell,
        wllGoldPiping,
        wllPlinthHalo,
        wllClaspOrb,
        wllClaspBezel,
        wllClaspAura,
        flvColumnHeights,
        flvColumnGeos,
        flvColumnCoreGeos,
        flvColumnCap,
        flvColumnCapLip,
        flvDatumRing,
        flvBalanceRingGold,
        flvBalanceRingGlass,
        flvPoiseNode,
        flvPoiseShell,
        flvCounterBead,
        imrEmitterBase,
        imrEmitterRim,
        imrCoreOrb,
        imrCoreShell,
        imrCoreMeridian,
        imrLayerBackArc,
        imrLayerBackRing,
        imrLayerMidArc,
        imrLayerMidTicks,
        imrLayerFrontArc,
        imrLayerFrontReticle,
        imrCalibHairlines,
        imrAxisNode,
      };
      return motifGeoCache;
    }

    function updateInteractiveMechanismRig(rig, theta) {
      if (!rig) return;
      const breath = Math.sin(theta * 0.85) * 0.015;
      if (rig.layerBackGroup) {
        rig.layerBackGroup.rotation.z = -theta * 0.42;
        rig.layerBackGroup.position.z = -0.150 - breath;
      }
      if (rig.layerMidGroup) {
        rig.layerMidGroup.rotation.z = theta * 0.30;
      }
      if (rig.layerFrontGroup) {
        rig.layerFrontGroup.rotation.z = -theta * 0.56;
        rig.layerFrontGroup.position.z = 0.150 + breath;
      }
      if (rig.coreMeridian) {
        rig.coreMeridian.rotation.z = theta * 0.38;
      }
    }

    function addResearchDiscPlinth(root, cache, mats) {
      const goldBase = new THREE.Mesh(cache.resPlinthDiscGold, mats.resBrushedGold);
      goldBase.position.y = -0.379;
      root.add(goldBase);

      const navyTier = new THREE.Mesh(cache.resPlinthDiscNavy, mats.resOxfordNavy);
      navyTier.position.y = -0.361;
      root.add(navyTier);

      const goldInlay = new THREE.Mesh(cache.resPlinthDiscInlay, mats.resBrushedGold);
      goldInlay.position.y = -0.349;
      root.add(goldInlay);

      const pad = new THREE.Mesh(cache.resPlinthDiscPad, mats.resFrostAlabaster);
      pad.position.y = -0.349;
      root.add(pad);
    }

    function addResearchBarPlinth(root, cache, mats) {
      const goldBase = new THREE.Mesh(cache.resPlinthBarGold, mats.resBrushedGold);
      goldBase.position.y = -0.379;
      root.add(goldBase);

      const navyTier = new THREE.Mesh(cache.resPlinthBarNavy, mats.resOxfordNavy);
      navyTier.position.y = -0.361;
      root.add(navyTier);

      [-0.064, 0.064].forEach((rz) => {
        const rail = new THREE.Mesh(cache.resPlinthBarRail, mats.resBrushedGold);
        rail.position.set(0, -0.349, rz);
        root.add(rail);
      });
    }

    function buildWorkSculpture(motif, mats, slotResMats) {
      const cache = getMotifGeoCache();
      const root = new THREE.Group();
      root.scale.setScalar(0.92);
      const specSolid = slotResMats ? slotResMats.spectralSolid : mats.resCyanGlass;
      const specDouble = slotResMats ? slotResMats.spectralDouble : mats.resCyanGlass;
      const lumCore = slotResMats ? slotResMats.luminousCore : mats.resFrostAlabaster;
      const lumIonChain = slotResMats ? slotResMats.luminousIonChain : mats.resCyanGlass;
      const fresGlass = slotResMats ? slotResMats.fresnelGlass : mats.resCrystalWindow;
      const funEmCyan = slotResMats ? slotResMats.funEmeraldCyanShader : mats.funEmeraldGlass;
      const funAmbGold = slotResMats ? slotResMats.funAmberGoldShader : mats.funAmberGoldGlass;
      const funSilk = slotResMats ? slotResMats.funSilkRibbonShader : mats.funRoseAmberGlass;
      const funLapel = slotResMats ? slotResMats.funBlazerLapel : mats.funRoseAmberGlass;
      const funMintCore = slotResMats ? slotResMats.funPearlMintCore : mats.resFrostAlabaster;
      const funAmbCore = slotResMats ? slotResMats.funAmberCore : mats.funAmberGoldGlass;
      const funWarmGlass = slotResMats ? slotResMats.funWarmFresnelGlass : fresGlass;
      const funFolioC = slotResMats ? slotResMats.funFolioCyan : fresGlass;
      const funFolioI = slotResMats ? slotResMats.funFolioIndigo : fresGlass;
      const funFolioV = slotResMats ? slotResMats.funFolioViolet : fresGlass;

      if (motif === 'collusion-audit-prism') {
        // 1. Tacit Collusion & Auditing — Twin Architectural Crystal Blades + Orbiting Audit Ring
        addResearchDiscPlinth(root, cache, mats);

        const tallGroup = new THREE.Group();
        tallGroup.position.set(-0.082, -0.056, 0.022);
        tallGroup.rotation.set(0.03, 0.22, -0.055);
        tallGroup.add(new THREE.Mesh(cache.tacBladeTallOuter, mats.resClearGlass));
        tallGroup.add(new THREE.Mesh(cache.tacBladeTallCore, specSolid));
        const tallEdgeF = new THREE.Mesh(cache.tacEdgeStripTall, mats.resBrushedGold);
        tallEdgeF.position.set(0.036, 0, 0.034);
        tallGroup.add(tallEdgeF);
        const tallEdgeB = new THREE.Mesh(cache.tacEdgeStripTall, mats.resBrushedGold);
        tallEdgeB.position.set(-0.036, 0, -0.034);
        tallGroup.add(tallEdgeB);
        const tallSeat = new THREE.Mesh(cache.tacBladeSeat, mats.resOxfordNavy);
        tallSeat.position.y = -0.282;
        tallGroup.add(tallSeat);
        root.add(tallGroup);

        const shortGroup = new THREE.Group();
        shortGroup.position.set(0.095, -0.125, -0.026);
        shortGroup.rotation.set(-0.03, -0.28, 0.068);
        shortGroup.add(new THREE.Mesh(cache.tacBladeShortOuter, mats.resIndigoGlass));
        shortGroup.add(new THREE.Mesh(cache.tacBladeShortCore, mats.resVioletGlass));
        const facetHi = new THREE.Mesh(cache.tacHighlightFacet, mats.resFrostAlabaster);
        facetHi.position.set(0.032, 0.02, 0.024);
        shortGroup.add(facetHi);
        const shortEdge = new THREE.Mesh(cache.tacEdgeStripShort, mats.resBrushedGold);
        shortEdge.position.set(-0.030, 0, 0.028);
        shortGroup.add(shortEdge);
        const shortSeat = new THREE.Mesh(cache.tacBladeSeat, mats.resOxfordNavy);
        shortSeat.scale.setScalar(0.86);
        shortSeat.position.y = -0.212;
        shortGroup.add(shortSeat);
        root.add(shortGroup);

        const signalNode = new THREE.Mesh(cache.tacSignalNode, lumCore);
        signalNode.position.set(0.008, -0.032, 0.0);
        root.add(signalNode);

        const ringGroup = new THREE.Group();
        ringGroup.position.set(0.0, 0.015, 0.0);
        ringGroup.rotation.set(0.46, 0.24, -0.38);
        ringGroup.add(new THREE.Mesh(cache.tacAuditRingGold, mats.resBrushedGold));
        const ringSheen = new THREE.Mesh(cache.tacAuditRingGlass, specSolid);
        ringSheen.scale.set(0.95, 0.95, 1.0);
        ringGroup.add(ringSheen);
        [[0.285, 0, 0], [-0.285, 0, 0]].forEach(([bx, by, bz], idx) => {
          const bead = new THREE.Mesh(cache.tacAuditBead, idx === 0 ? lumCore : mats.resBrushedGold);
          bead.position.set(bx, by, bz);
          ringGroup.add(bead);
        });
        root.add(ringGroup);
      } else if (motif === 'compliance-gate-prism') {
        // 2. Algorithmic Trading Compliance — Luminous Architectural Arch Portal
        addResearchDiscPlinth(root, cache, mats);

        root.add(new THREE.Mesh(cache.cgpOuterArch, mats.resClearGlass));
        root.add(new THREE.Mesh(cache.cgpNavyArch, mats.resOxfordNavy));
        root.add(new THREE.Mesh(cache.cgpSpectralArch, specSolid));
        root.add(new THREE.Mesh(cache.cgpGoldArch, mats.resBrushedGold));

        // Secondary splayed optical glass transverse rib arch so portal reads cleanly at all rotation angles
        const crossArch = new THREE.Mesh(cache.cgpSpectralArch, fresGlass);
        crossArch.rotation.y = Math.PI * 0.36;
        root.add(crossArch);

        const crestHalo = new THREE.Mesh(cache.cgpCrestHalo, mats.resFrostAlabaster);
        crestHalo.position.y = 0.012;
        root.add(crestHalo);

        [-0.194, 0.194].forEach((sx) => {
          const shoe = new THREE.Mesh(cache.cgpBaseShoe, mats.resOxfordNavy);
          shoe.position.set(sx, -0.336, 0);
          root.add(shoe);
        });

        const orbGroup = new THREE.Group();
        orbGroup.position.set(0, -0.158, 0);
        const portalCoreMesh = new THREE.Mesh(cache.cgpPortalCore, lumCore);
        portalCoreMesh.renderOrder = 2;
        orbGroup.add(portalCoreMesh);
        orbGroup.add(new THREE.Mesh(cache.cgpPortalShell, fresGlass));
        const orbRing = new THREE.Mesh(cache.cgpPortalHalo, mats.resBrushedGold);
        orbRing.rotation.set(0.62, 0.25, -0.30);
        orbGroup.add(orbRing);
        root.add(orbGroup);
      } else if (motif === 'aero-pde') {
        // 3. Neural Operators for Micromagnetics — Floating Layered Spectral Wave Ribbon (no mechanical legs)
        addResearchBarPlinth(root, cache, mats);

        const waveGroup = new THREE.Group();
        waveGroup.position.y = 0.005;
        waveGroup.rotation.set(0.20, 0.14, 0.04);

        waveGroup.add(new THREE.Mesh(cache.pdeWaveMain, specDouble));

        const upperWave = new THREE.Mesh(cache.pdeWaveUpper, mats.resCyanGlass);
        upperWave.position.y = 0.122;
        waveGroup.add(upperWave);

        const lowerWave = new THREE.Mesh(cache.pdeWaveLower, mats.resIndigoGlass);
        lowerWave.position.y = -0.105;
        waveGroup.add(lowerWave);

        waveGroup.add(new THREE.Mesh(cache.pdeGoldRimFront, mats.resBrushedGold));
        waveGroup.add(new THREE.Mesh(cache.pdeGoldRimBack, mats.resBrushedGold));

        const focal = new THREE.Mesh(cache.pdeFocalNode, lumCore);
        focal.position.set(-0.04, 0.185, 0.015);
        focal.renderOrder = 2;
        waveGroup.add(focal);

        root.add(waveGroup);
      } else if (motif === 'quantum-bifurcation') {
        // 4. Quantum RAN Topology Optimisation — Swirling Orbital Glass & Gold Ribbon Core
        addResearchDiscPlinth(root, cache, mats);

        const collar = new THREE.Mesh(cache.ranStemCollar, mats.resOxfordNavy);
        collar.position.y = -0.295;
        root.add(collar);

        const coreGroup = new THREE.Group();
        coreGroup.position.y = 0.02;
        coreGroup.add(new THREE.Mesh(cache.ranCoreFaceted, lumCore));
        coreGroup.add(new THREE.Mesh(cache.ranCoreShell, mats.resClearGlass));

        const ribA = new THREE.Mesh(cache.ranRibbonA, specSolid);
        ribA.rotation.set(0.32, 0.18, 0.24);
        coreGroup.add(ribA);

        const ribB = new THREE.Mesh(cache.ranRibbonB, mats.resClearGlass);
        ribB.rotation.set(-0.44, 0.85, -0.28);
        coreGroup.add(ribB);

        const ribC = new THREE.Mesh(cache.ranRibbonC, mats.resFrostAlabaster);
        ribC.rotation.set(0.55, -0.92, 0.42);
        coreGroup.add(ribC);

        const orbA = new THREE.Mesh(cache.ranGoldOrbitA, mats.resBrushedGold);
        orbA.rotation.set(Math.PI * 0.5 - 0.48, 0.24, 0.18);
        coreGroup.add(orbA);

        const orbB = new THREE.Mesh(cache.ranGoldOrbitB, mats.resBrushedGold);
        orbB.rotation.set(0.42, -0.36, 0.65);
        coreGroup.add(orbB);

        [
          [0.245, 0.095, 0.085],
          [-0.235, -0.075, 0.115],
          [0.045, 0.215, -0.115],
        ].forEach(([bx, by, bz], idx) => {
          const bead = new THREE.Mesh(cache.ranOrbitalBead, idx === 0 ? lumCore : mats.resBrushedGold);
          bead.position.set(bx, by, bz);
          coreGroup.add(bead);
        });

        root.add(coreGroup);
      } else if (motif === 'qec-lattice') {
        // 5. Fault-Tolerant Quantum Error Correction — Concentric Protective Stabilizer Shell around Logical Core
        addResearchDiscPlinth(root, cache, mats);

        const baseCup = new THREE.Mesh(cache.qecBaseCup, mats.resOxfordNavy);
        baseCup.position.y = -0.326;
        root.add(baseCup);

        const shellGroup = new THREE.Group();
        shellGroup.position.y = -0.025;
        shellGroup.rotation.set(0.10, 0.24, 0);

        const coreMesh = new THREE.Mesh(cache.qecLogicalCore, lumCore);
        coreMesh.renderOrder = 2;
        shellGroup.add(coreMesh);

        const coreMeridian = new THREE.Mesh(cache.qecCoreMeridian, mats.resBrushedGold);
        coreMeridian.rotation.set(0.42, 0.35, 0);
        shellGroup.add(coreMeridian);

        for (let k = 0; k < 4; k += 1) {
          const innerArc = new THREE.Mesh(
            cache.qecInnerShieldArc,
            k % 2 === 0 ? fresGlass : mats.resVioletGlass
          );
          innerArc.rotation.y = k * Math.PI * 0.5;
          shellGroup.add(innerArc);
        }
        shellGroup.add(new THREE.Mesh(cache.qecInnerGoldFrame, mats.resBrushedGold));

        [0, Math.PI].forEach((yaw) => {
          const outerArc = new THREE.Mesh(cache.qecOuterShieldArc, fresGlass);
          outerArc.rotation.y = yaw + Math.PI * 0.25;
          shellGroup.add(outerArc);
        });
        shellGroup.add(new THREE.Mesh(cache.qecOuterGoldArches, mats.resBrushedGold));
        shellGroup.add(new THREE.Mesh(cache.qecAncillaNodes, mats.resOxfordNavy));

        root.add(shellGroup);
      } else if (motif === 'dbr-cavity') {
        // 6. Quantum Dots in DBR Microcavities — Faceted Crystal Prism & Gold-Edged Cavity
        addResearchDiscPlinth(root, cache, mats);

        const apexCollar = new THREE.Mesh(cache.dbrApexCollar, mats.resOxfordNavy);
        apexCollar.position.y = -0.320;
        root.add(apexCollar);

        const cavityGroup = new THREE.Group();
        cavityGroup.position.y = 0.025;
        cavityGroup.rotation.y = 0.24;

        cavityGroup.add(new THREE.Mesh(cache.dbrPrismOuter, fresGlass));
        cavityGroup.add(new THREE.Mesh(cache.dbrGoldFrame, mats.resBrushedGold));

        const innerCavity = new THREE.Mesh(cache.dbrPrismInner, fresGlass);
        innerCavity.rotation.y = Math.PI * 0.25;
        cavityGroup.add(innerCavity);

        const qdCoreMesh = new THREE.Mesh(cache.dbrQdCore, lumCore);
        qdCoreMesh.renderOrder = 2;
        cavityGroup.add(qdCoreMesh);

        const ringA = new THREE.Mesh(cache.dbrMicroRing, mats.resBrushedGold);
        ringA.rotation.set(Math.PI * 0.5 - 0.25, 0.2, 0);
        cavityGroup.add(ringA);

        const ringB = new THREE.Mesh(cache.dbrMicroRing, mats.resBrushedGold);
        ringB.rotation.set(0.28, 0.65, Math.PI * 0.35);
        cavityGroup.add(ringB);

        root.add(cavityGroup);
      } else if (motif === 'entangled-photons') {
        // 7. Quantum Entanglement & Single-Photon Interference — Floating Mobius / Infinity Ribbon
        addResearchDiscPlinth(root, cache, mats);

        const whisperRing = new THREE.Mesh(cache.entWhisperRing, mats.resClearGlass);
        whisperRing.position.y = -0.305;
        root.add(whisperRing);

        const mobiusGroup = new THREE.Group();
        mobiusGroup.position.y = 0.035;
        mobiusGroup.rotation.set(0.32, 0.14, 0.08);

        mobiusGroup.add(new THREE.Mesh(cache.entMobiusSpectral, specSolid));
        mobiusGroup.add(new THREE.Mesh(cache.entMobiusClear, mats.resClearGlass));
        mobiusGroup.add(new THREE.Mesh(cache.entGoldArc, mats.resBrushedGold));

        [-0.175, 0.175].forEach((px, idx) => {
          const photon = new THREE.Mesh(cache.entPhotonNode, lumCore);
          photon.position.set(px, idx === 0 ? 0.038 : -0.038, 0);
          mobiusGroup.add(photon);
        });

        root.add(mobiusGroup);
      } else if (motif === 'trapped-ions') {
        // 8. Trapped-Ion Chain Shuttling — Sweeping Fluid Open-Rail Hyperbolic Conduit with Glowing Ion Beads
        addResearchBarPlinth(root, cache, mats);

        const trapGroup = new THREE.Group();
        trapGroup.position.y = 0.0;

        const flareR = new THREE.Mesh(cache.ionEndFlare, fresGlass);
        trapGroup.add(flareR);
        const flareL = new THREE.Mesh(cache.ionEndFlare, fresGlass);
        flareL.rotation.y = Math.PI;
        trapGroup.add(flareL);

        trapGroup.add(new THREE.Mesh(cache.ionFlareGoldRims, mats.resBrushedGold));
        trapGroup.add(new THREE.Mesh(cache.ionHyperRailsGold, mats.resBrushedGold));
        trapGroup.add(new THREE.Mesh(cache.ionHyperRailsGlass, specSolid));
        trapGroup.add(new THREE.Mesh(cache.ionUpperHaloGold, mats.resBrushedGold));
        trapGroup.add(new THREE.Mesh(cache.ionAxisFilament, mats.resCyanGlass));
        const beadsMesh = new THREE.Mesh(cache.ionBeadsMerged, lumIonChain);
        beadsMesh.renderOrder = 2;
        trapGroup.add(beadsMesh);

        root.add(trapGroup);
      } else if (motif === 'spacetime-quanta') {
        // 9. Relativity & Quantum Compatibility — Curved Spacetime Well + Suspended Dual Spheres
        addResearchDiscPlinth(root, cache, mats);

        const throatPed = new THREE.Mesh(cache.stThroatPedestal, mats.resOxfordNavy);
        throatPed.position.y = -0.314;
        root.add(throatPed);

        const wellGroup = new THREE.Group();
        wellGroup.position.y = 0.0;
        wellGroup.add(new THREE.Mesh(cache.stWellSurface, specDouble));
        wellGroup.add(new THREE.Mesh(cache.stGoldMeridianGrid, mats.resBrushedGold));

        const rimGlass = new THREE.Mesh(cache.stWellRimGlass, mats.resClearGlass);
        rimGlass.position.y = 0.055;
        wellGroup.add(rimGlass);

        const rimGold = new THREE.Mesh(cache.stWellRimGold, mats.resBrushedGold);
        rimGold.position.y = 0.055;
        wellGroup.add(rimGold);

        const macroGroup = new THREE.Group();
        macroGroup.position.set(-0.078, 0.168, 0.025);
        macroGroup.add(new THREE.Mesh(cache.stMacroCore, lumCore));
        macroGroup.add(new THREE.Mesh(cache.stMacroShell, mats.resClearGlass));
        const macroRing = new THREE.Mesh(cache.stMacroRing, mats.resBrushedGold);
        macroRing.rotation.set(0.55, 0.25, -0.35);
        macroGroup.add(macroRing);
        wellGroup.add(macroGroup);

        const quantumGroup = new THREE.Group();
        quantumGroup.position.set(0.102, 0.232, -0.028);
        quantumGroup.add(new THREE.Mesh(cache.stQuantumCore, lumCore));
        quantumGroup.add(new THREE.Mesh(cache.stQuantumOuter, mats.resVioletGlass));
        const qCollar = new THREE.Mesh(cache.stQuantumCollar, mats.resFrostAlabaster);
        qCollar.rotation.set(-0.48, 0.35, 0.42);
        quantumGroup.add(qCollar);
        wellGroup.add(quantumGroup);

        root.add(wellGroup);
      } else if (motif === 'command-directive-prism') {
        // Fun Motif H: Command Directive Prism (Command Centre) — Fanned Translucent Glass Folios
        addResearchDiscPlinth(root, cache, mats);

        const cradleCollar = new THREE.Mesh(cache.cdpCradleCollar, mats.resOxfordNavy);
        cradleCollar.position.y = -0.330;
        root.add(cradleCollar);

        const folioGroup = new THREE.Group();
        folioGroup.position.y = -0.025;
        folioGroup.rotation.set(-0.04, 0.22, 0);

        const addFolioWing = (geo, rimGeo, mat, pos, rot, withDirectiveRules = false) => {
          const wing = new THREE.Group();
          wing.position.set(pos[0], pos[1], pos[2]);
          wing.rotation.set(rot[0], rot[1], rot[2]);
          wing.add(new THREE.Mesh(geo, mat));
          wing.add(new THREE.Mesh(rimGeo, mats.resBrushedGold));
          if (withDirectiveRules) {
            [0.145, 0.088].forEach((ry) => {
              const rule = new THREE.Mesh(cache.cdpFolioRule, mats.resBrushedGold);
              rule.position.set(0, ry, 0.043);
              wing.add(rule);
            });
          }
          folioGroup.add(wing);
        };

        // Back-left lavender-violet folio, center royal-indigo peak folio, front-right sapphire-cyan folio
        addFolioWing(cache.cdpFolioWing, cache.cdpFolioWingRim, funFolioV, [-0.100, -0.030, -0.042], [-0.04, 0.50, 0.11]);
        addFolioWing(cache.cdpFolioCenter, cache.cdpFolioCenterRim, funFolioI, [0.0, 0.005, -0.015], [-0.02, 0.04, 0.01], true);
        addFolioWing(cache.cdpFolioWing, cache.cdpFolioWingRim, funFolioC, [0.095, -0.025, 0.035], [0.03, -0.46, -0.10]);

        const orbGroup = new THREE.Group();
        orbGroup.position.set(0.018, 0.055, 0.108);
        const orbCore = new THREE.Mesh(cache.cdpDirectiveOrb, funAmbCore);
        orbCore.renderOrder = 2;
        orbGroup.add(orbCore);
        orbGroup.add(new THREE.Mesh(cache.cdpDirectiveShell, funWarmGlass));
        const orbGimbal = new THREE.Mesh(cache.cdpDirectiveGimbal, mats.resBrushedGold);
        orbGimbal.rotation.set(0.55, 0.30, -0.25);
        orbGroup.add(orbGimbal);
        folioGroup.add(orbGroup);

        root.add(folioGroup);
      } else if (motif === 'wardrobe-lens-lattice') {
        // Fun Motif I: Wardrobe Lens Lattice (Wardrobe Scout) — Abstract Tailored Blazer / Sculpted Glass Lapel Shell
        addResearchDiscPlinth(root, cache, mats);

        const plinthHalo = new THREE.Mesh(cache.wllPlinthHalo, mats.resBrushedGold);
        plinthHalo.position.y = -0.346;
        root.add(plinthHalo);

        const blazerGroup = new THREE.Group();
        blazerGroup.position.y = -0.025;
        blazerGroup.rotation.y = -1.16;

        blazerGroup.add(new THREE.Mesh(cache.wllBackShell, funSilk));
        blazerGroup.add(new THREE.Mesh(cache.wllFrontPanelL, funSilk));
        blazerGroup.add(new THREE.Mesh(cache.wllFrontPanelR, funSilk));

        const lapelL = new THREE.Mesh(cache.wllLapelL, funLapel);
        lapelL.renderOrder = 1;
        blazerGroup.add(lapelL);

        const lapelR = new THREE.Mesh(cache.wllLapelR, funLapel);
        lapelR.renderOrder = 1;
        blazerGroup.add(lapelR);

        blazerGroup.add(new THREE.Mesh(cache.wllGoldPiping, mats.resBrushedGold));

        // Minimal luminous amber-pearl tailored clasp & shimmer aura
        const claspGroup = new THREE.Group();
        claspGroup.position.set(0, -0.064, 0.106);
        const claspOrb = new THREE.Mesh(cache.wllClaspOrb, funAmbCore);
        claspOrb.renderOrder = 2;
        claspGroup.add(claspOrb);
        claspGroup.add(new THREE.Mesh(cache.wllClaspBezel, mats.resBrushedGold));
        claspGroup.add(new THREE.Mesh(cache.wllClaspAura, funWarmGlass));
        blazerGroup.add(claspGroup);

        root.add(blazerGroup);
      } else if (motif === 'finance-ledger-vault') {
        // Fun Motif J: Finance Ledger Vault (Finance Hub) — Ascending Crystal Prism Cascade
        addResearchDiscPlinth(root, cache, mats);

        const datumRing = new THREE.Mesh(cache.flvDatumRing, mats.resBrushedGold);
        datumRing.position.y = -0.344;
        root.add(datumRing);

        const cascadeGroup = new THREE.Group();
        cascadeGroup.position.y = 0.0;
        cascadeGroup.rotation.y = 0.22;

        const colPositions = [
          [-0.138, 0.024],
          [-0.046, -0.014],
          [0.046, -0.014],
          [0.138, 0.024],
        ];
        const colSpecs = [
          { shellMat: mats.funEmeraldGlass, coreMat: funMintCore },
          { shellMat: mats.resCyanGlass, coreMat: funEmCyan },
          { shellMat: mats.resIndigoGlass, coreMat: fresGlass },
          { shellMat: mats.resVioletGlass, coreMat: funEmCyan },
        ];
        const colBaseY = -0.342;
        colSpecs.forEach((spec, idx) => {
          const [cx, cz] = colPositions[idx];
          const h = cache.flvColumnHeights[idx];

          const colShell = new THREE.Mesh(cache.flvColumnGeos[idx], spec.shellMat);
          colShell.position.set(cx, colBaseY, cz);
          cascadeGroup.add(colShell);

          const colCore = new THREE.Mesh(cache.flvColumnCoreGeos[idx], spec.coreMat);
          colCore.position.set(cx, colBaseY, cz);
          cascadeGroup.add(colCore);

          const cap = new THREE.Mesh(cache.flvColumnCap, mats.resBrushedGold);
          cap.position.set(cx, colBaseY + h + 0.0045, cz);
          cascadeGroup.add(cap);

          const capLip = new THREE.Mesh(cache.flvColumnCapLip, mats.resBrushedGold);
          capLip.position.set(cx, colBaseY + h + 0.011, cz);
          cascadeGroup.add(capLip);
        });

        const balanceRingGroup = new THREE.Group();
        balanceRingGroup.position.y = -0.035;
        balanceRingGroup.rotation.set(0.66, 0.24, -0.36);
        balanceRingGroup.add(new THREE.Mesh(cache.flvBalanceRingGold, mats.resBrushedGold));
        balanceRingGroup.add(new THREE.Mesh(cache.flvBalanceRingGlass, fresGlass));
        const counterBead = new THREE.Mesh(cache.flvCounterBead, mats.resBrushedGold);
        counterBead.position.set(-0.278, 0, 0);
        balanceRingGroup.add(counterBead);
        cascadeGroup.add(balanceRingGroup);

        const poiseGroup = new THREE.Group();
        poiseGroup.position.set(0.138, colBaseY + cache.flvColumnHeights[3] + 0.072, 0.024);
        const poiseCore = new THREE.Mesh(cache.flvPoiseNode, funAmbCore);
        poiseCore.renderOrder = 2;
        poiseGroup.add(poiseCore);
        poiseGroup.add(new THREE.Mesh(cache.flvPoiseShell, funWarmGlass));
        cascadeGroup.add(poiseGroup);

        root.add(cascadeGroup);
      } else if (motif === 'interactive-mechanism-rig') {
        // Fun Motif K: Interactive Mechanism Rig (Interactive Mechanisms) — Exploded Holographic Mechatronic Core
        addResearchDiscPlinth(root, cache, mats);

        const emitterBase = new THREE.Mesh(cache.imrEmitterBase, mats.resOxfordNavy);
        emitterBase.position.y = -0.336;
        root.add(emitterBase);

        const emitterRim = new THREE.Mesh(cache.imrEmitterRim, mats.resBrushedGold);
        emitterRim.position.y = -0.324;
        root.add(emitterRim);

        const explodedGroup = new THREE.Group();
        explodedGroup.position.y = 0.045;
        explodedGroup.rotation.set(0.30, 0.34, -0.24);

        // Coaxial & orthogonal brushed-gold calibration hairlines linking the exploded layers
        explodedGroup.add(new THREE.Mesh(cache.imrCalibHairlines, mats.resBrushedGold));
        [-0.198, 0.198].forEach((az) => {
          const node = new THREE.Mesh(cache.imrAxisNode, mats.resBrushedGold);
          node.position.set(0, 0, az);
          explodedGroup.add(node);
        });

        // Central luminous pearl/cyan core sphere
        const coreOrb = new THREE.Mesh(cache.imrCoreOrb, funMintCore);
        coreOrb.renderOrder = 2;
        explodedGroup.add(coreOrb);
        explodedGroup.add(new THREE.Mesh(cache.imrCoreShell, fresGlass));
        const coreMeridian = new THREE.Mesh(cache.imrCoreMeridian, mats.resBrushedGold);
        coreMeridian.rotation.set(0.55, 0.28, 0);
        explodedGroup.add(coreMeridian);

        // Layer 1 (rear coaxial): 2 opposing Oxford-indigo bevelled arcs + fine gold ring
        const layerBackGroup = new THREE.Group();
        layerBackGroup.position.z = -0.150;
        [0, Math.PI].forEach((ang) => {
          const arc = new THREE.Mesh(cache.imrLayerBackArc, funFolioI);
          arc.rotation.z = ang;
          layerBackGroup.add(arc);
        });
        layerBackGroup.add(new THREE.Mesh(cache.imrLayerBackRing, mats.resBrushedGold));
        explodedGroup.add(layerBackGroup);

        // Layer 2 (mid coaxial): 3 symmetric 120-deg emerald-teal -> cyan cutaway plates + radial caliper ticks
        const layerMidGroup = new THREE.Group();
        layerMidGroup.position.z = 0;
        for (let k = 0; k < 3; k += 1) {
          const arc = new THREE.Mesh(cache.imrLayerMidArc, funEmCyan);
          arc.rotation.z = (k * Math.PI * 2) / 3;
          layerMidGroup.add(arc);
        }
        layerMidGroup.add(new THREE.Mesh(cache.imrLayerMidTicks, mats.resBrushedGold));
        explodedGroup.add(layerMidGroup);

        // Layer 3 (front coaxial): 2 opposing luminous cyan inspection lens arcs + gold reticle
        const layerFrontGroup = new THREE.Group();
        layerFrontGroup.position.z = 0.150;
        [Math.PI * 0.5, Math.PI * 1.5].forEach((ang) => {
          const arc = new THREE.Mesh(cache.imrLayerFrontArc, funFolioC);
          arc.rotation.z = ang;
          layerFrontGroup.add(arc);
        });
        layerFrontGroup.add(new THREE.Mesh(cache.imrLayerFrontReticle, mats.resBrushedGold));
        explodedGroup.add(layerFrontGroup);

        const rigParts = {
          layerBackGroup,
          layerMidGroup,
          layerFrontGroup,
          coreMeridian,
        };
        updateInteractiveMechanismRig(rigParts, 0.25);
        root.userData.mechanismRig = rigParts;
        root.add(explodedGroup);
      } else {
        // Fallback: luminous optical prism node
        addResearchDiscPlinth(root, cache, mats);
        const fallbackOrb = new THREE.Mesh(cache.ranCoreShell, mats.resClearGlass);
        fallbackOrb.position.y = 0.0;
        root.add(fallbackOrb);
      }

      if (isNormalizedWorkMotif(motif)) {
        root.scale.setScalar(1);
        root.position.set(0, 0, 0);
        root.updateMatrixWorld(true);
        const bbox = new THREE.Box3().setFromObject(root);
        const rawH = Math.max(bbox.max.y - bbox.min.y, 0.1);
        const rawSpanXZ = Math.max(bbox.max.x - bbox.min.x, bbox.max.z - bbox.min.z, 0.1);
        const RESEARCH_TARGET_HEIGHT = 0.94;
        const RESEARCH_MAX_SPAN_XZ = 1.04;
        const normScale = Math.min(RESEARCH_TARGET_HEIGHT / rawH, RESEARCH_MAX_SPAN_XZ / rawSpanXZ);
        root.scale.setScalar(normScale);
        root.position.y = -0.36 - bbox.min.y * normScale;
        root.userData.normHeight = Number((rawH * normScale).toFixed(4));
        root.userData.normMinY = Number((bbox.min.y * normScale + root.position.y).toFixed(4));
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

      const coasterGeo = track(new THREE.RingGeometry(0.268, 0.280, 44));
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

      const slotResMats = createSlotResearchMaterials(slotIdx);

      const motifNodes = {};
      MOTIF_KEYS.forEach((mKey) => {
        const node = buildWorkSculpture(mKey, mats, slotResMats);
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
        researchUniforms: slotResMats.uniforms,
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
        boundMode: null,
      };
    }

    function createTerraceLabelElement() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'work-terrace-label';

      const title = document.createElement('span');
      title.className = 'terrace-label-title';

      const category = document.createElement('span');
      category.className = 'terrace-label-category';
      category.hidden = true;

      const yr = document.createElement('span');
      yr.className = 'terrace-label-year';

      btn.append(title, category, yr);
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

    const WORK_SLUG_MOTIFS = {
      'tacit_collusion_control': 'collusion-audit-prism',
      'tacit-collusion-control': 'collusion-audit-prism',
      'multi_agent_compliance': 'compliance-gate-prism',
      'multi-agent-compliance': 'compliance-gate-prism',
      'mphys_thesis': 'aero-pde',
      'mphys-thesis-neural-operators': 'aero-pde',
      'ukqhack26': 'quantum-bifurcation',
      'uk-quantum-hackathon-2026': 'quantum-bifurcation',
      'universal-quantum': 'qec-lattice',
      'fault-tolerant-qec': 'qec-lattice',
      'tmms_quantum_dots_dbr': 'dbr-cavity',
      'tmms-quantum-dots-dbr': 'dbr-cavity',
      'quantum_entanglement': 'entangled-photons',
      'quantum-entanglement': 'entangled-photons',
      'nqcc': 'trapped-ions',
      'trapped-ions-hardware': 'trapped-ions',
      'epq': 'spacetime-quanta',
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
        if (WORK_SLUG_MOTIFS[key]) {
          return WORK_SLUG_MOTIFS[key];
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

      if (slot.placardEl && (slot.boundWorkId !== w.id || slot.boundMode !== currentWorksMode)) {
        slot.boundWorkId = w.id;
        slot.boundMode = currentWorksMode;
        const el = slot.placardEl;
        el.dataset.workId = w.id;
        const titleEl = el.querySelector('.terrace-label-title');
        const catEl = el.querySelector('.terrace-label-category');
        const yrEl = el.querySelector('.terrace-label-year');
        const titleText = w.shortTitle || w.title || '';
        const yearText = formatYearOnly(w.year, w.date);
        if (titleEl) titleEl.textContent = titleText;
        if (currentWorksMode === 'research') {
          const classificationText = String(
            w.categoryLabel || w.classification || w.placardLabel || ''
          ).trim();
          el.classList.add('work-terrace-label--classification');
          el.classList.remove('work-terrace-label--fun');
          el.setAttribute(
            'aria-label',
            classificationText
              ? `Open preview for ${w.title} — ${classificationText}${yearText ? ` (${yearText})` : ''}`
              : `Open preview for ${w.title}${yearText ? ` (${yearText})` : ''}`
          );
          if (catEl) {
            catEl.textContent = classificationText;
            catEl.hidden = !classificationText;
          }
          if (yrEl) {
            yrEl.textContent = yearText;
            yrEl.hidden = !yearText;
          }
        } else {
          el.classList.remove('work-terrace-label--classification');
          el.classList.add('work-terrace-label--fun');
          el.setAttribute('aria-label', `Open preview for ${w.title}`);
          if (catEl) {
            catEl.textContent = '';
            catEl.hidden = true;
          }
          if (yrEl) {
            yrEl.textContent = yearText;
            yrEl.hidden = !yearText;
          }
        }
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
      const ukqhackGadroonCurve = new THREE.CatmullRomCurve3(ukqhackGadroonPts);
      const ukqhackGadroonList = [];
      for (let i = 0; i < 18; i += 1) {
        const g = new THREE.TubeGeometry(ukqhackGadroonCurve, 16, 0.0095, 8, false);
        g.rotateY((i / 18) * Math.PI * 2);
        ukqhackGadroonList.push(g);
      }
      const ukqhackGadroonsMerged = createMergedBufferGeo(ukqhackGadroonList);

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

      const ukqhackStemRibCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.094, -0.140, 0),
        new THREE.Vector3(0.079, -0.092, 0),
        new THREE.Vector3(0.064, -0.032, 0),
        new THREE.Vector3(0.057, 0.016, 0),
        new THREE.Vector3(0.066, 0.040, 0),
      ]);
      const ukqhackStemRibList = [];
      for (let i = 0; i < 8; i += 1) {
        const ribG = new THREE.TubeGeometry(ukqhackStemRibCurve, 16, 0.0045, 7, false);
        ribG.rotateY((i / 8) * Math.PI * 2);
        ukqhackStemRibList.push(ribG);
      }
      const ukqhackStemRibsMerged = createMergedBufferGeo(ukqhackStemRibList);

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
      const ukqhackKnopGoldList = [];
      const ukqhackKnopPearlList = [];
      for (let i = 0; i < 16; i += 1) {
        const theta = (i / 16) * Math.PI * 2;
        const beadG = new THREE.SphereGeometry(0.014, 14, 12);
        beadG.translate(Math.cos(theta) * 0.074, 0.071, Math.sin(theta) * 0.074);
        if (i % 2 === 0) ukqhackKnopGoldList.push(beadG);
        else ukqhackKnopPearlList.push(beadG);
      }
      const ukqhackKnopGoldBeadsMerged = createMergedBufferGeo(ukqhackKnopGoldList);
      const ukqhackKnopPearlBeadsMerged = createMergedBufferGeo(ukqhackKnopPearlList);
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
      const fivesMeanderOuterList = [];
      const fivesMeanderInnerList = [];
      for (let i = 0; i < 28; i += 1) {
        const theta = (i / 28) * Math.PI * 2;
        const rM = 0.304;
        const cx = Math.cos(theta) * rM;
        const cy = Math.sin(theta) * rM;

        const outerBar = new THREE.BoxGeometry(0.024, 0.008, 0.009);
        outerBar.translate(0.004, 0, 0);
        outerBar.rotateZ(theta);
        outerBar.translate(cx, cy, 0.012);
        fivesMeanderOuterList.push(outerBar);

        const innerBar = new THREE.BoxGeometry(0.009, 0.018, 0.009);
        innerBar.translate(-0.005, 0, 0);
        innerBar.rotateZ(theta);
        innerBar.translate(cx, cy, 0.012);
        fivesMeanderInnerList.push(innerBar);
      }
      const fivesMeanderOuterMerged = createMergedBufferGeo(fivesMeanderOuterList);
      const fivesMeanderInnerMerged = createMergedBufferGeo(fivesMeanderInnerList);

      const fivesRimBeadList = [];
      for (let i = 0; i < 44; i += 1) {
        const theta = (i / 44) * Math.PI * 2;
        const beadG = new THREE.SphereGeometry(0.0072, 10, 8);
        beadG.translate(Math.cos(theta) * 0.270, Math.sin(theta) * 0.270, 0.014);
        fivesRimBeadList.push(beadG);
      }
      const fivesRimBeadsMerged = createMergedBufferGeo(fivesRimBeadList);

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
      const fivesMedallionRopeList = [];
      for (let i = 0; i < 24; i += 1) {
        const theta = (i / 24) * Math.PI * 2;
        const ropeG = new THREE.BoxGeometry(0.007, 0.016, 0.009);
        ropeG.rotateZ(theta + 0.48);
        ropeG.translate(Math.cos(theta) * 0.068, Math.sin(theta) * 0.068, 0.005);
        fivesMedallionRopeList.push(ropeG);
      }
      const fivesMedallionRopeMerged = createMergedBufferGeo(fivesMedallionRopeList);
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
      const mphysFrontSheenGeo = track(new THREE.PlaneGeometry(0.308, 0.430));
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

      // Chamfered pill/stadium plinth helper
      const makeStadiumShape = (w, d, r) => {
        const hw = w * 0.5;
        const hd = d * 0.5;
        const cr = Math.min(r, hw * 0.9, hd * 0.9);
        const s = new THREE.Shape();
        s.moveTo(-hw + cr, -hd);
        s.lineTo(hw - cr, -hd);
        s.quadraticCurveTo(hw, -hd, hw, -hd + cr);
        s.lineTo(hw, hd - cr);
        s.quadraticCurveTo(hw, hd, hw - cr, hd);
        s.lineTo(-hw + cr, hd);
        s.quadraticCurveTo(-hw, hd, -hw, hd - cr);
        s.lineTo(-hw, -hd + cr);
        s.quadraticCurveTo(-hw, -hd, -hw + cr, -hd);
        s.closePath();
        return s;
      };

      // Trophy 9: oxford-summit-emblem — Sleek Floating Crystal Medallion Halo
      // Slim chamfered optical-glass & champagne-gold circular base disc (y in [-0.360, -0.312])
      const summitBaseGlassDisc = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, -0.354),
        new THREE.Vector2(0.194, -0.354),
        new THREE.Vector2(0.194, -0.340),
        new THREE.Vector2(0.184, -0.320),
        new THREE.Vector2(0.174, -0.312),
        new THREE.Vector2(0.001, -0.312),
      ], 48));
      summitBaseGlassDisc.computeVertexNormals();

      const summitBasePearlCore = track(new THREE.CylinderGeometry(0.146, 0.156, 0.024, 40));
      summitBasePearlCore.translate(0, -0.333, 0);

      const summitBaseTrimList = [];
      const sbBot = new THREE.TorusGeometry(0.194, 0.0065, 14, 48);
      sbBot.rotateX(Math.PI * 0.5);
      sbBot.translate(0, -0.3535, 0);
      summitBaseTrimList.push(sbBot);

      const sbTop = new THREE.TorusGeometry(0.174, 0.0050, 12, 48);
      sbTop.rotateX(Math.PI * 0.5);
      sbTop.translate(0, -0.313, 0);
      summitBaseTrimList.push(sbTop);

      // Minimalist curved champagne-gold cradle saddle at 6 o'clock seating the outer halo cleanly onto the base disc
      const saddleCurvePts = [];
      for (let i = 0; i <= 14; i += 1) {
        const ang = -Math.PI * 0.5 - 0.30 + (0.60 * i) / 14;
        saddleCurvePts.push(new THREE.Vector3(Math.cos(ang) * 0.298, 0.012 + Math.sin(ang) * 0.298, 0));
      }
      summitBaseTrimList.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(saddleCurvePts), 20, 0.0062, 10, false));
      const saddleFoot = new THREE.CylinderGeometry(0.028, 0.044, 0.028, 20);
      saddleFoot.translate(0, -0.299, 0);
      summitBaseTrimList.push(saddleFoot);
      const summitBaseGoldTrimMerged = createMergedBufferGeo(summitBaseTrimList);

      // Prominent circular Oxford Physics Summit crest + beveled optical-glass medallion surround (centered y = +0.012)
      const summitCrestBack = track(new THREE.CylinderGeometry(0.172, 0.172, 0.018, 56));
      summitCrestBack.rotateX(Math.PI * 0.5);
      const summitCrestFace = track(new THREE.CircleGeometry(0.168, 56));
      const summitCrestBezel = track(new THREE.TorusGeometry(0.172, 0.0072, 14, 56));

      const summitGlassMedallion = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.170, -0.014),
        new THREE.Vector2(0.179, -0.022),
        new THREE.Vector2(0.220, -0.022),
        new THREE.Vector2(0.236, -0.010),
        new THREE.Vector2(0.236, 0.010),
        new THREE.Vector2(0.220, 0.022),
        new THREE.Vector2(0.179, 0.022),
        new THREE.Vector2(0.170, 0.014),
      ], 64));
      summitGlassMedallion.rotateX(Math.PI * 0.5);
      summitGlassMedallion.computeVertexNormals();

      const summitGlassCoverLens = track(new THREE.CircleGeometry(0.167, 48));

      // Slender smooth outer halo ring (r in [0.272, 0.296]) + delicate brushed-gold hairline hardware
      const summitOuterHaloRing = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.272, -0.007),
        new THREE.Vector2(0.278, -0.010),
        new THREE.Vector2(0.290, -0.010),
        new THREE.Vector2(0.296, -0.006),
        new THREE.Vector2(0.296, 0.006),
        new THREE.Vector2(0.290, 0.010),
        new THREE.Vector2(0.278, 0.010),
        new THREE.Vector2(0.272, 0.007),
      ], 72));
      summitOuterHaloRing.rotateX(Math.PI * 0.5);
      summitOuterHaloRing.computeVertexNormals();

      const haloHwList = [];
      haloHwList.push(new THREE.TorusGeometry(0.236, 0.0054, 12, 64));
      haloHwList.push(new THREE.TorusGeometry(0.272, 0.0032, 10, 64));
      haloHwList.push(new THREE.TorusGeometry(0.296, 0.0036, 10, 64));
      [-1, 1].forEach((sideSign) => {
        const pin = new THREE.CylinderGeometry(0.0034, 0.0034, 0.038, 10);
        pin.rotateZ(Math.PI * 0.5);
        pin.translate(sideSign * 0.2545, 0, 0);
        haloHwList.push(pin);
      });
      const summitHaloHardwareMerged = createMergedBufferGeo(haloHwList);

      // Trophy 10: oups-president-crest — Regal Interlocking Armillary Core
      const createBeveledArmillaryBandGeo = (radius, bandWidth, bandThickness, bevel = 0.0045, radialSegs = 72) => {
        const rIn = radius - bandThickness * 0.5;
        const rOut = radius + bandThickness * 0.5;
        const hw = bandWidth * 0.5;
        const b = Math.min(bevel, bandThickness * 0.38, bandWidth * 0.28);
        const profile = [
          new THREE.Vector2(rIn + b, -hw),
          new THREE.Vector2(rOut - b, -hw),
          new THREE.Vector2(rOut, -hw + b),
          new THREE.Vector2(rOut, hw - b),
          new THREE.Vector2(rOut - b, hw),
          new THREE.Vector2(rIn + b, hw),
          new THREE.Vector2(rIn, hw - b),
          new THREE.Vector2(rIn, -hw + b),
          new THREE.Vector2(rIn + b, -hw),
        ];
        const geo = new THREE.LatheGeometry(profile, radialSegs);
        geo.computeVertexNormals();
        return track(geo);
      };

      // Slim chamfered Oxford-navy & brushed-gold disc plinth (y in [-0.360, -0.294])
      const oupsPlinthDisc = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, -0.360),
        new THREE.Vector2(0.214, -0.360),
        new THREE.Vector2(0.214, -0.344),
        new THREE.Vector2(0.194, -0.314),
        new THREE.Vector2(0.176, -0.304),
        new THREE.Vector2(0.001, -0.304),
      ], 48));
      oupsPlinthDisc.computeVertexNormals();

      const oupsPlinthGoldBase = track(new THREE.TorusGeometry(0.212, 0.0072, 12, 48));
      oupsPlinthGoldBase.rotateX(Math.PI * 0.5);
      const oupsPlinthGoldTop = track(new THREE.TorusGeometry(0.178, 0.0058, 12, 48));
      oupsPlinthGoldTop.rotateX(Math.PI * 0.5);

      const oupsPedestalStem = track(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, -0.305),
        new THREE.Vector2(0.074, -0.305),
        new THREE.Vector2(0.056, -0.292),
        new THREE.Vector2(0.025, -0.268),
        new THREE.Vector2(0.028, -0.252),
        new THREE.Vector2(0.048, -0.238),
        new THREE.Vector2(0.048, -0.232),
        new THREE.Vector2(0.001, -0.232),
      ], 32));
      oupsPedestalStem.computeVertexNormals();

      // 4 Thick Beveled Interlocking Orbital Bands (centered at y = +0.048)
      const oupsBandMeridian = createBeveledArmillaryBandGeo(0.286, 0.040, 0.020, 0.0045, 76);
      const oupsBandEcliptic = createBeveledArmillaryBandGeo(0.258, 0.048, 0.018, 0.0045, 72);
      const oupsBandIndigo = createBeveledArmillaryBandGeo(0.230, 0.050, 0.019, 0.0045, 72);
      const oupsBandInner = createBeveledArmillaryBandGeo(0.194, 0.024, 0.012, 0.0032, 64);

      const oupsEclipticRimList = [];
      [-0.022, 0.022].forEach((ry) => {
        const rim = new THREE.TorusGeometry(0.267, 0.0036, 8, 64);
        rim.rotateX(Math.PI * 0.5);
        rim.translate(0, ry, 0);
        oupsEclipticRimList.push(rim);
      });
      const oupsEclipticGoldRims = createMergedBufferGeo(oupsEclipticRimList);

      const oupsMeridianNodesList = [];
      for (let i = 0; i < 8; i += 1) {
        const th = (i / 8) * Math.PI * 2;
        const pip = new THREE.SphereGeometry(0.0085, 10, 8);
        pip.translate(Math.cos(th) * 0.298, 0, Math.sin(th) * 0.298);
        oupsMeridianNodesList.push(pip);
      }
      const oupsMeridianNodesMerged = createMergedBufferGeo(oupsMeridianNodesList);

      const oupsInnerGoldList = [];
      [-0.011, 0.011].forEach((ry) => {
        const rim = new THREE.TorusGeometry(0.200, 0.0028, 8, 56);
        rim.rotateX(Math.PI * 0.5);
        rim.translate(0, ry, 0);
        oupsInnerGoldList.push(rim);
      });
      for (let i = 0; i < 4; i += 1) {
        const th = (i / 4) * Math.PI * 2;
        const bead = new THREE.SphereGeometry(0.0072, 10, 8);
        bead.translate(Math.cos(th) * 0.202, 0, Math.sin(th) * 0.202);
        oupsInnerGoldList.push(bead);
      }
      const oupsInnerRingGoldMerged = createMergedBufferGeo(oupsInnerGoldList);

      const oupsPolarFinial = track(new THREE.OctahedronGeometry(0.022, 0)).toNonIndexed();
      oupsPolarFinial.scale(0.75, 1.45, 0.75);
      oupsPolarFinial.computeVertexNormals();
      track(oupsPolarFinial);

      // Luminous Core Sphere + Outer Glass Shell + Ultra-fine Brushed-Gold Axial Filaments
      const oupsCoreSphere = track(new THREE.SphereGeometry(0.106, 36, 28));
      const oupsCoreShell = track(new THREE.SphereGeometry(0.122, 32, 24));

      const axialList = [];
      const polarAxis = new THREE.CylinderGeometry(0.0032, 0.0032, 0.556, 10);
      axialList.push(polarAxis);
      [-0.124, 0.124].forEach((cy) => {
        const col = new THREE.CylinderGeometry(0.009, 0.009, 0.008, 12);
        col.translate(0, cy, 0);
        axialList.push(col);
      });
      for (let i = 0; i < 4; i += 1) {
        const th = (i / 4) * Math.PI * 2;
        const tickRod = new THREE.CylinderGeometry(0.0022, 0.0022, 0.068, 8);
        tickRod.rotateZ(Math.PI * 0.5);
        tickRod.translate(0.154, 0, 0);
        tickRod.rotateY(th);
        axialList.push(tickRod);
        const tickBead = new THREE.SphereGeometry(0.0052, 8, 8);
        tickBead.translate(Math.cos(th) * 0.123, 0, Math.sin(th) * 0.123);
        axialList.push(tickBead);
      }
      const oupsAxialFilamentsMerged = createMergedBufferGeo(axialList);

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
        mphysFrontSheenGeo,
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
        summitBaseGlassDisc,
        summitBasePearlCore,
        summitBaseGoldTrimMerged,
        summitCrestBack,
        summitCrestFace,
        summitCrestBezel,
        summitGlassMedallion,
        summitGlassCoverLens,
        summitOuterHaloRing,
        summitHaloHardwareMerged,
        oupsPlinthDisc,
        oupsPlinthGoldBase,
        oupsPlinthGoldTop,
        oupsPedestalStem,
        oupsBandMeridian,
        oupsBandEcliptic,
        oupsBandIndigo,
        oupsBandInner,
        oupsEclipticGoldRims,
        oupsMeridianNodesMerged,
        oupsInnerRingGoldMerged,
        oupsPolarFinial,
        oupsCoreSphere,
        oupsCoreShell,
        oupsAxialFilamentsMerged,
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
        ukqhackGadroonsMerged,
        ukqhackStem,
        ukqhackStemRibsMerged,
        ukqhackMedallionBezel,
        ukqhackMedallionLip,
        ukqhackMedallionFace,
        ukqhackMedallionRing,
        ukqhackMedallionEmblemBlock,
        ukqhackMedallionEmblemBar,
        ukqhackKnopRing,
        ukqhackKnopCore,
        ukqhackKnopGoldBeadsMerged,
        ukqhackKnopPearlBeadsMerged,
        ukqhackCollar,
        ukqhackBowlOuter,
        ukqhackWaistRing,
        ukqhackInnerCup,
        ukqhackBowlRim,
        ukqhackCoreOrb,
        fivesRimOuter,
        fivesMeanderOuterMerged,
        fivesMeanderInnerMerged,
        fivesRimBeadsMerged,
        fivesConcaveBevel,
        fivesInnerLipRing,
        fivesDishCore,
        fivesDishGlaze,
        fivesBackShell,
        fivesBackRing,
        fivesMedallionBezel,
        fivesMedallionRopeMerged,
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

    function buildHonourSculpture(motif, hMats, slotShaders = null) {
      const cache = getHonourMotifGeoCache();
      const root = new THREE.Group();
      root.scale.setScalar(0.92);

      if (motif === 'ukqhack26-trophy') {
        // 1. Rectangular bevelled Oxford-navy plinth with front brushed-gold plaque
        root.add(new THREE.Mesh(cache.ukqhackPlinth, hMats.honourOxfordNavy));

        const plinthTrim = new THREE.Mesh(cache.ukqhackPlinthTrim, hMats.brushedChampagneGold);
        plinthTrim.position.y = -0.396;
        root.add(plinthTrim);

        const plaque = new THREE.Mesh(cache.ukqhackPlaque, hMats.brushedChampagneGold);
        plaque.position.set(0, -0.3475, 0.125);
        root.add(plaque);

        // 2. Circular stepped foot & bulbous diagonally-gadrooned lower base (merged gadroons)
        root.add(new THREE.Mesh(cache.ukqhackFoot, hMats.brushedChampagneGold));
        root.add(new THREE.Mesh(cache.ukqhackBelly, hMats.opticalFrostedSatin));
        root.add(new THREE.Mesh(cache.ukqhackGadroonsMerged, hMats.brushedChampagneGold));

        // 3. Tapered concave trumpet stem & merged vertical relief ribs
        root.add(new THREE.Mesh(cache.ukqhackStem, hMats.opticalFrostedSatin));
        root.add(new THREE.Mesh(cache.ukqhackStemRibsMerged, hMats.brushedChampagneGold));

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

        const embBlock = new THREE.Mesh(cache.ukqhackMedallionEmblemBlock, hMats.honourOxfordNavy);
        embBlock.position.set(-0.024, 0, 0.0155);
        medallion.add(embBlock);

        const embBarTop = new THREE.Mesh(cache.ukqhackMedallionEmblemBar, hMats.honourOxfordNavy);
        embBarTop.position.set(0.016, 0.007, 0.0155);
        medallion.add(embBarTop);

        const embBarBot = new THREE.Mesh(cache.ukqhackMedallionEmblemBar, hMats.honourOxfordNavy);
        embBarBot.position.set(0.016, -0.007, 0.0155);
        medallion.add(embBarBot);

        root.add(medallion);

        // 5. Ornate beaded upper knop & scalloped calyx collar (merged alternating beads)
        const knopBot = new THREE.Mesh(cache.ukqhackKnopRing, hMats.brushedChampagneGold);
        knopBot.position.y = 0.052;
        root.add(knopBot);

        const knopTop = new THREE.Mesh(cache.ukqhackKnopRing, hMats.brushedChampagneGold);
        knopTop.position.y = 0.090;
        knopTop.scale.setScalar(0.96);
        root.add(knopTop);

        const knopCore = new THREE.Mesh(cache.ukqhackKnopCore, hMats.honourOxfordNavy);
        knopCore.position.y = 0.071;
        root.add(knopCore);

        root.add(new THREE.Mesh(cache.ukqhackKnopGoldBeadsMerged, hMats.brushedChampagneGold));
        root.add(new THREE.Mesh(cache.ukqhackKnopPearlBeadsMerged, hMats.iridescentPearlCore));

        root.add(new THREE.Mesh(cache.ukqhackCollar, hMats.brushedChampagneGold));

        // 6. Stepped lower calyx sub-bowl & wide handleless hemispherical cup bowl
        root.add(new THREE.Mesh(cache.ukqhackBowlOuter, hMats.opticalClearCrystal));

        const waistRing = new THREE.Mesh(cache.ukqhackWaistRing, hMats.brushedChampagneGold);
        waistRing.position.y = 0.184;
        root.add(waistRing);

        root.add(new THREE.Mesh(cache.ukqhackInnerCup, hMats.luminousOpalGlass));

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

        // Stylized Greek-key meander cues & inner beaded pearl ring (merged)
        plateGroup.add(new THREE.Mesh(cache.fivesMeanderOuterMerged, hMats.brushedChampagneGold));
        plateGroup.add(new THREE.Mesh(cache.fivesMeanderInnerMerged, hMats.brushedSilverPearl));
        plateGroup.add(new THREE.Mesh(cache.fivesRimBeadsMerged, hMats.iridescentPearlCore));

        plateGroup.add(new THREE.Mesh(cache.fivesConcaveBevel, hMats.opticalClearCrystal));

        const innerLip = new THREE.Mesh(cache.fivesInnerLipRing, hMats.brushedSilverPearl);
        innerLip.position.z = 0.001;
        plateGroup.add(innerLip);

        const dishCore = new THREE.Mesh(cache.fivesDishCore, hMats.luminousOpalGlass);
        dishCore.position.z = -0.004;
        plateGroup.add(dishCore);

        const dishGlaze = new THREE.Mesh(cache.fivesDishGlaze, hMats.opticalClearCrystal);
        dishGlaze.position.z = 0.006;
        plateGroup.add(dishGlaze);

        const backShell = new THREE.Mesh(cache.fivesBackShell, hMats.luminousOpalGlass);
        backShell.position.z = -0.006;
        plateGroup.add(backShell);

        const backRing = new THREE.Mesh(cache.fivesBackRing, hMats.brushedChampagneGold);
        backRing.position.z = -0.024;
        plateGroup.add(backRing);

        // Upper-center braided medallion & Fleur-de-lis crest
        const medGroup = new THREE.Group();
        medGroup.position.set(0, 0.088, 0.010);
        plateGroup.add(medGroup);

        medGroup.add(new THREE.Mesh(cache.fivesMedallionBezel, hMats.brushedSilverPearl));
        medGroup.add(new THREE.Mesh(cache.fivesMedallionRopeMerged, hMats.brushedChampagneGold));

        const medDisc = new THREE.Mesh(cache.fivesMedallionDisc, hMats.honourOxfordNavy);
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

          if (slotShaders && slotShaders.certFrontSheen) {
            const frontSheen = new THREE.Mesh(cache.mphysFrontSheenGeo, slotShaders.certFrontSheen);
            frontSheen.position.z = 0.0252;
            frontSheen.renderOrder = 2;
            face.add(frontSheen);
          }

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
        root.add(new THREE.Mesh(cache.efaBasePlinth, hMats.honourOxfordNavy));

        const baseHairline = new THREE.Mesh(cache.efaBaseHairline, hMats.brushedChampagneGold);
        baseHairline.position.y = -0.352;
        root.add(baseHairline);

        const drum = new THREE.Mesh(cache.efaPlinthDrum, hMats.brushedSilverPearl);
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

        const knopPearl = new THREE.Mesh(cache.efaKnopPearlRing, hMats.brushedSilverPearl);
        knopPearl.position.y = -0.116;
        root.add(knopPearl);

        root.add(new THREE.Mesh(cache.efaBowlOuter, hMats.opticalClearCrystal));
        root.add(new THREE.Mesh(cache.efaInnerCup, hMats.luminousOpalGlass));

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
        // Sleek Floating Crystal Medallion Halo (flush chamfered champagne-gold & optical-glass base disc)
        root.add(new THREE.Mesh(cache.summitBaseGlassDisc, hMats.opticalClearCrystal));
        root.add(new THREE.Mesh(cache.summitBasePearlCore, hMats.luminousPearlGlow));
        root.add(new THREE.Mesh(cache.summitBaseGoldTrimMerged, hMats.brushedChampagneGold));

        // Beveled clear optical-glass medallion encasing the prominent Oxford Physics Summit crest + outer halo ring
        const medallionGroup = new THREE.Group();
        medallionGroup.position.set(0, 0.012, 0);
        root.add(medallionGroup);

        medallionGroup.add(new THREE.Mesh(cache.summitCrestBack, hMats.honourOxfordNavy));
        medallionGroup.add(new THREE.Mesh(cache.summitCrestBezel, hMats.brushedChampagneGold));
        medallionGroup.add(new THREE.Mesh(cache.summitGlassMedallion, hMats.opticalClearCrystal));

        const outerHalo = new THREE.Mesh(
          cache.summitOuterHaloRing,
          slotShaders ? slotShaders.medallionHaloSheen : hMats.luminousOpalGlass
        );
        outerHalo.renderOrder = 1;
        medallionGroup.add(outerHalo);
        medallionGroup.add(new THREE.Mesh(cache.summitHaloHardwareMerged, hMats.brushedChampagneGold));

        [1, -1].forEach((faceSign) => {
          const faceMesh = new THREE.Mesh(cache.summitCrestFace, hMats.summitCrestPlaque);
          faceMesh.position.z = faceSign * 0.0108;
          if (faceSign < 0) faceMesh.rotation.y = Math.PI;
          medallionGroup.add(faceMesh);

          if (slotShaders && slotShaders.medallionCrystalSheen) {
            const lensMesh = new THREE.Mesh(cache.summitGlassCoverLens, slotShaders.medallionCrystalSheen);
            lensMesh.position.z = faceSign * 0.0138;
            if (faceSign < 0) lensMesh.rotation.y = Math.PI;
            lensMesh.renderOrder = 2;
            medallionGroup.add(lensMesh);
          }
        });
      } else if (motif === 'oups-president-crest') {
        // Regal Interlocking Armillary Core (flush Oxford-navy & brushed-gold disc plinth)
        root.add(new THREE.Mesh(cache.oupsPlinthDisc, hMats.honourOxfordNavy));

        const baseGold = new THREE.Mesh(cache.oupsPlinthGoldBase, hMats.brushedChampagneGold);
        baseGold.position.y = -0.354;
        root.add(baseGold);

        const topGold = new THREE.Mesh(cache.oupsPlinthGoldTop, hMats.brushedChampagneGold);
        topGold.position.y = -0.304;
        root.add(topGold);

        root.add(new THREE.Mesh(cache.oupsPedestalStem, hMats.brushedChampagneGold));

        // Celestial Armillary assembly centered at y = +0.048
        const armillary = new THREE.Group();
        armillary.position.set(0, 0.048, 0);
        root.add(armillary);

        // 1. Outer Meridian Band (Brushed Champagne-Gold, near-vertical sweep anchored into cradle)
        const meridianGroup = new THREE.Group();
        meridianGroup.rotation.set(Math.PI * 0.5 - 0.14, 0.12, 0.08);
        armillary.add(meridianGroup);
        meridianGroup.add(new THREE.Mesh(cache.oupsBandMeridian, hMats.brushedChampagneGold));
        meridianGroup.add(new THREE.Mesh(cache.oupsMeridianNodesMerged, hMats.brushedChampagneGold));

        const polarFinial = new THREE.Mesh(cache.oupsPolarFinial, hMats.brushedChampagneGold);
        polarFinial.position.set(0, 0, -0.308);
        polarFinial.rotation.x = -Math.PI * 0.5;
        meridianGroup.add(polarFinial);

        // 2. Ecliptic Band (Deep Oxford Navy + twin brushed-gold bevel rims)
        const eclipticGroup = new THREE.Group();
        eclipticGroup.rotation.set(0.52, 0.22, -0.44);
        armillary.add(eclipticGroup);
        eclipticGroup.add(new THREE.Mesh(cache.oupsBandEcliptic, hMats.honourOxfordNavy));
        eclipticGroup.add(new THREE.Mesh(cache.oupsEclipticGoldRims, hMats.brushedChampagneGold));

        // 3. Royal-Indigo/Violet Optical Glass Band
        const indigoGroup = new THREE.Group();
        indigoGroup.rotation.set(-0.58, -0.34, 0.40);
        armillary.add(indigoGroup);
        indigoGroup.add(new THREE.Mesh(
          cache.oupsBandIndigo,
          slotShaders ? slotShaders.armillaryIndigoGlass : hMats.opticalSapphireCrystal
        ));

        // 4. Counter-Drifting Inner Delicate Optical-Glass & Gold Ring
        const innerParent = new THREE.Group();
        innerParent.rotation.set(0.84, 0.0, 0.54);
        armillary.add(innerParent);

        const innerDriftGroup = new THREE.Group();
        innerParent.add(innerDriftGroup);
        innerDriftGroup.add(new THREE.Mesh(
          cache.oupsBandInner,
          slotShaders ? slotShaders.armillaryIndigoGlass : hMats.opticalClearCrystal
        ));
        innerDriftGroup.add(new THREE.Mesh(cache.oupsInnerRingGoldMerged, hMats.brushedChampagneGold));
        root.userData.armillaryInnerRing = innerDriftGroup;

        // 5. Inner Luminous Cyan -> Sapphire -> Royal-Violet Core + Outer Fresnel Shell + Axial Filaments
        armillary.add(new THREE.Mesh(
          cache.oupsCoreSphere,
          slotShaders ? slotShaders.armillaryCoreSphere : hMats.opticalSapphireCore
        ));
        const coreShell = new THREE.Mesh(
          cache.oupsCoreShell,
          slotShaders ? slotShaders.armillaryCoreGlassShell : hMats.opticalClearCrystal
        );
        coreShell.renderOrder = 2;
        armillary.add(coreShell);

        const axialGroup = new THREE.Group();
        axialGroup.rotation.set(0.18, 0.14, -0.30);
        axialGroup.add(new THREE.Mesh(cache.oupsAxialFilamentsMerged, hMats.brushedChampagneGold));
        armillary.add(axialGroup);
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
            isHost ? hMats.iridescentOpalescentGlass : (idx % 2 === 0 ? hMats.etherealIridescentCrystal : hMats.luminousOpalGlass)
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
        ringGroup.add(new THREE.Mesh(cache.osisSapphireInnerRing, hMats.luminousOpalGlass));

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

      // Uniform THREE.Box3 normalization pass across all Honours sculptures:
      // keeps #6 (oups-president-crest) unchanged at scale 0.92 while aligning every
      // honour to a consistent visual height and flush shelf contact plane (minY = -HONOUR_BASE_OFFSET).
      root.scale.setScalar(1);
      root.position.set(0, 0, 0);
      root.updateMatrixWorld(true);
      const bbox = new THREE.Box3().setFromObject(root);
      const rawH = Math.max(bbox.max.y - bbox.min.y, 0.1);
      const rawSpanXZ = Math.max(bbox.max.x - bbox.min.x, bbox.max.z - bbox.min.z, 0.1);
      const normScale = motif === 'oups-president-crest'
        ? 0.92
        : Math.min(HONOUR_TARGET_HEIGHT / rawH, HONOUR_MAX_SPAN_XZ / rawSpanXZ);
      root.scale.setScalar(normScale);
      root.position.y = -HONOUR_BASE_OFFSET - bbox.min.y * normScale;
      root.updateMatrixWorld(true);
      const postBox = new THREE.Box3().setFromObject(root);
      root.userData.normHeight = Number((postBox.max.y - postBox.min.y).toFixed(4));
      root.userData.normMinY = Number(postBox.min.y.toFixed(4));
      root.userData.normSpanXZ = Number(Math.max(postBox.max.x - postBox.min.x, postBox.max.z - postBox.min.z).toFixed(4));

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

      const slotHonourShaders = createHonoursSlotShaders(slotIdx);

      const motifNodes = {};
      HONOUR_MOTIF_KEYS.forEach((mKey) => {
        const node = buildHonourSculpture(mKey, hMats, slotHonourShaders);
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
        honourUniforms: slotHonourShaders.uniforms,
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

      const category = document.createElement('span');
      category.className = 'terrace-label-category';
      category.hidden = true;

      const yr = document.createElement('span');
      yr.className = 'terrace-label-year';

      btn.append(title, category, yr);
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
        const yearText = formatYearOnly(h.year, h.date);
        el.setAttribute(
          'aria-label',
          yearText ? `Open preview for ${h.title} (${yearText})` : `Open preview for ${h.title}`
        );
        const titleEl = el.querySelector('.terrace-label-title');
        const catEl = el.querySelector('.terrace-label-category');
        const yrEl = el.querySelector('.terrace-label-year');
        if (titleEl) titleEl.textContent = h.shortTitle || h.title || '';
        if (catEl) {
          catEl.textContent = '';
          catEl.hidden = true;
        }
        if (yrEl) {
          yrEl.textContent = yearText;
          yrEl.hidden = !yearText;
        }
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

      const goldKeyLight = new THREE.PointLight(0xFFE9BA, 1.05, 5.2, 1.6);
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
          target = new THREE.Vector3(center.x, center.y - 0.02, center.z);
          pos = new THREE.Vector3(
            center.x + WING_NX * worksDist,
            center.y + 0.18,
            center.z + WING_NZ * worksDist
          );
        } else {
          let worksDist = clamp((spanX + 2.55) / (2 * tanHalfFov * Math.max(aspect, 0.85)) + 0.50, 5.4, 6.4);
          const maxDistForWing = Math.max(4.4, Math.min(9.10 - centerS, centerS - 0.15) / Math.max(tanHalfFov * aspect, 0.2));
          worksDist = Math.min(worksDist, maxDistForWing);
          target = new THREE.Vector3(center.x, center.y + 0.06, center.z);
          pos = new THREE.Vector3(
            center.x + WING_NX * worksDist,
            center.y + 0.32,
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

        const rawY = pt.y + 5;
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
        const rawY = pt.y + 5;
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
          : (mobile ? 30 : 48);
        const padX = clamp(pt.x, edgeMargin, viewW - edgeMargin);
        const staggerY = isMobileChip ? (activeIdx % 2 === 0 ? 4 : 56) : 0;
        const padY = clamp(rawY + staggerY, 76, viewH - (isActive ? 92 : (isMobileChip ? 56 : 54)));

        const riseScale = isActive ? 1.015 : 1.0;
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
        const baseOffset = HONOUR_MOTIF_BASE_OFFSET[slot.activeMotif] || HONOUR_BASE_OFFSET;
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
        slot.tiltGroup.position.y = isNormalizedWorkMotif(slot.activeMotif) ? RESEARCH_SEAT_OFFSET_Y : 0;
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
        tmpWorkVec.tLabel.set(shiftedX, meta.yOffset - 0.11, 0.45);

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

        const discScale = slot.baseScale * (isNormalizedWorkMotif(slot.activeMotif) ? 1.14 : 1.0);
        const discVisible = slot.shadowFade > 0.02;
        slot.contactShadow.position.copy(slot.shelfPos);
        slot.contactShadow.position.y += 0.005;
        slot.contactShadow.scale.setScalar(discScale);
        slot.contactShadow.visible = discVisible;

        slot.causticDisc.position.copy(slot.shelfPos);
        slot.causticDisc.position.y += 0.009;
        slot.causticDisc.scale.setScalar(discScale);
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
        if (workPreviewState.activeWorkId) {
          workSlots.forEach((slot) => {
            if (slot.active) resetSlotRest(slot);
          });
          honourSlots.forEach((slot) => {
            if (slot.active) resetHonourSlotRest(slot);
          });
        }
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
      const focusDist = mobile ? 3.90 : 3.85;
      const upOffset = isHonour ? (mobile ? 0.285 : 0.255) : (mobile ? 0.345 : 0.335);
      const visH = 2 * focusDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));

      if (!workPreviewState.focusPos) workPreviewState.focusPos = new THREE.Vector3();
      workPreviewState.focusPos
        .copy(camera.position)
        .addScaledVector(camFwd, focusDist)
        .addScaledVector(camUp, upOffset * visH);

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
          slot.tiltGroup.position.y = (isNormalizedWorkMotif(slot.activeMotif) ? RESEARCH_SEAT_OFFSET_Y : 0) * (1 - e);
          slot.tiltGroup.rotation.x *= (1 - e);
          slot.tiltGroup.rotation.y *= (1 - e);
        }
        const restSc = slot.baseScale || 1.0;
        const isRes = isNormalizedWorkMotif(slot.activeMotif);
        const targetSc = mobile ? restSc * (isRes ? 0.64 : 0.72) : restSc * (isRes ? 0.60 : 0.68);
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
          ? Math.max(0.66 * previewMult, restSc * 0.96)
          : Math.max(0.88 * previewMult, restSc * 1.06);
        slot.root.scale.setScalar(THREE.MathUtils.lerp(restSc, targetSc, e));
      });

      if (workPreviewState.auraMesh && workPreviewState.auraUniforms) {
        const aura = workPreviewState.auraMesh;
        aura.visible = true;
        aura.position.copy(activeSlot.root.position).addScaledVector(camFwd, 0.48);
        aura.quaternion.copy(camera.quaternion);
        const auraSize = isHonour ? (mobile ? 1.65 : 2.05) : (mobile ? 1.38 : 1.68);
        aura.scale.set(auraSize, auraSize, 1);
        workPreviewState.auraUniforms.uIntensity.value = e;
      }

      if (previewPedestalGroup && previewPedestalUniforms) {
        previewPedestalGroup.visible = true;
        previewPedestalGroup.position
          .copy(camera.position)
          .addScaledVector(camFwd, focusDist + 0.15)
          .addScaledVector(camUp, (-0.35 + e * (upOffset + (isHonour ? 0.23 : 0.26))) * visH);
        previewPedestalGroup.quaternion.copy(camera.quaternion);
        const pScale = isHonour ? (mobile ? 0.72 : 0.90) : (mobile ? 0.62 : 0.76);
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

    let resDriftColors = null;

    function animateScene(dt, frameNow) {
      elapsedTime += dt;
      const reducedVal = isReduced() ? 1.0 : 0.0;

      for (let i = 0; i < shaderUniforms.length; i += 1) {
        shaderUniforms[i].uTime.value = elapsedTime;
        if (shaderUniforms[i].uReduced) {
          shaderUniforms[i].uReduced.value = reducedVal;
        }
      }

      // Lightweight ambient color/sheen drift across cyan <-> Oxford blue <-> royal indigo/violet for research glass
      if (sceneMats && sceneMats.resCyanGlass && currentWorksMode === 'research') {
        if (!resDriftColors && THREE) {
          resDriftColors = {
            cyan: new THREE.Color(0x0B4666),
            oxford: new THREE.Color(0x091F4E),
            indigo: new THREE.Color(0x1D2878),
            violet: new THREE.Color(0x3D1E80),
          };
        }
        if (resDriftColors) {
          if (isReduced()) {
            sceneMats.resCyanGlass.emissive.copy(resDriftColors.cyan);
            sceneMats.resCyanGlass.emissiveIntensity = 0.14;
            sceneMats.resIndigoGlass.emissive.copy(resDriftColors.indigo);
            sceneMats.resIndigoGlass.emissiveIntensity = 0.12;
            sceneMats.resVioletGlass.emissive.copy(resDriftColors.violet);
            sceneMats.resVioletGlass.emissiveIntensity = 0.14;
          } else {
            const w1 = Math.sin(elapsedTime * 0.42) * 0.5 + 0.5;
            const w2 = Math.cos(elapsedTime * 0.31) * 0.5 + 0.5;
            sceneMats.resCyanGlass.emissive.lerpColors(resDriftColors.cyan, resDriftColors.indigo, w1 * 0.65);
            sceneMats.resCyanGlass.emissiveIntensity = 0.13 + 0.06 * w1;
            sceneMats.resIndigoGlass.emissive.lerpColors(resDriftColors.oxford, resDriftColors.violet, w2 * 0.72);
            sceneMats.resIndigoGlass.emissiveIntensity = 0.11 + 0.06 * w2;
            sceneMats.resVioletGlass.emissive.lerpColors(resDriftColors.indigo, resDriftColors.violet, w1);
            sceneMats.resVioletGlass.emissiveIntensity = 0.13 + 0.07 * (1.0 - w2 * 0.5);
          }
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
        const isDirectWorkHover = currentStation === 'works' && hoveredKey === `work:${entry.work.id}`;
        const isHovered = isDirectWorkHover || (currentStation === 'overview' && hoveredKey === 'station:works');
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
            updateInteractiveMechanismRig(mechNode.userData.mechanismRig, 0.25 + elapsedTime * 0.42);
          }
        }

        const isResearchSlot = isNormalizedWorkMotif(slot.activeMotif);
        if (isResearchSlot) {
          const floatTarget = (isDirectWorkHover && !isDraggingThis && !isFocusedPreview && !isReduced()) ? 1 : 0;
          if (isReduced() || dt === 0) {
            entry.hoverFloatEnergy = 0;
          } else {
            entry.hoverFloatEnergy = (entry.hoverFloatEnergy || 0) + (floatTarget - (entry.hoverFloatEnergy || 0)) * Math.min(1, dt * 7.5);
            if (Math.abs(floatTarget - entry.hoverFloatEnergy) < 0.002) entry.hoverFloatEnergy = floatTarget;
          }

          if (slot.researchUniforms) {
            slot.researchUniforms.uTime.value = isReduced() ? 0 : elapsedTime;
            slot.researchUniforms.uReduced.value = reducedVal;
            slot.researchUniforms.uHoverGlow.value = isReduced() ? 0 : entry.hoverFloatEnergy;
            slot.researchUniforms.uHoverPulse.value = isReduced()
              ? 0
              : (0.5 + 0.5 * Math.sin(elapsedTime * 2.6 + entry.index * 0.9)) * entry.hoverFloatEnergy;
          }

          const researchHoverLift = entry.hoverEnergy * (currentStation === 'overview' ? 0.065 : 0.115);
          const researchHoverBob = isReduced()
            ? 0
            : Math.sin(elapsedTime * 2.15 + entry.index * 1.1) * 0.022 * (entry.hoverFloatEnergy || 0);
          const liftAboveSeat = researchHoverLift + researchHoverBob;
          if (slot.tiltGroup) {
            if (!isFocusedPreview) {
              slot.tiltGroup.position.y = RESEARCH_SEAT_OFFSET_Y + liftAboveSeat;
              slot.tiltGroup.rotation.set(0, 0, 0);
            } else {
              slot.tiltGroup.position.y = RESEARCH_SEAT_OFFSET_Y * (1 - workPreviewState.progress);
            }
          }
          if (slot.contactShadowMat) {
            const liftDamp = clamp01(1 - liftAboveSeat * 2.1);
            slot.contactShadowMat.opacity = clamp01(0.88 * shadowFadeAlpha * liftDamp);
          }
        } else {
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

        if (slot.honourUniforms) {
          const hoverVal = isReduced() ? 0 : Math.max(entry.hoverEnergy, slot.magnifyEnergy);
          slot.honourUniforms.uTime.value = isReduced() ? 0 : elapsedTime;
          slot.honourUniforms.uReduced.value = reducedVal;
          slot.honourUniforms.uHoverGlow.value = hoverVal;
          slot.honourUniforms.uHoverPulse.value = isReduced()
            ? 0
            : (0.5 + 0.5 * Math.sin(elapsedTime * 2.4 + entry.index * 0.85)) * hoverVal;
        }

        if (slot.activeMotif === 'oups-president-crest') {
          const oupsNode = slot.motifNodes['oups-president-crest'];
          if (oupsNode && oupsNode.userData && oupsNode.userData.armillaryInnerRing) {
            oupsNode.userData.armillaryInnerRing.rotation.y = isReduced() ? 0 : -elapsedTime * 0.22;
          }
        }

        const magBoost = getHonoursMagnifyBoost(activeHonourCount);
        const baseOffset = slot.baseOffset || HONOUR_MOTIF_BASE_OFFSET[slot.activeMotif] || HONOUR_BASE_OFFSET;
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
      const isHoveringWork =
        currentStation === 'works' &&
        workSlots.some((s) => s.active && s.entry && s.entry.hoverEnergy > 0.005);
      const isHoveringHonour =
        currentStation === 'honours' &&
        honourSlots.some((s) => s.active && s.entry && (s.entry.hoverEnergy > 0.005 || s.magnifyEnergy > 0.005));
      const minInterval = (
        workPreviewState.animating ||
        worksModeTransition.active ||
        isInspectingView ||
        isCyclingShelf ||
        isMagnifyingHonour ||
        isHoveringWork ||
        isHoveringHonour ||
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
        const radius = isMobile() ? 0.48 : 0.54;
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
              const activeNode = s.motifNodes && s.activeMotif ? s.motifNodes[s.activeMotif] : null;
              return {
                id: s.entry ? s.entry.work.id : '',
                motif: s.activeMotif,
                screenX: Number(((proj.x * 0.5 + 0.5) * viewW).toFixed(1)),
                screenY: Number(((-proj.y * 0.5 + 0.5) * viewH).toFixed(1)),
                normHeight: activeNode && activeNode.userData ? activeNode.userData.normHeight : null,
                normMinY: activeNode && activeNode.userData ? activeNode.userData.normMinY : null,
                hoverEnergy: Number((s.entry ? (s.entry.hoverEnergy || 0) : 0).toFixed(3)),
                hoverFloatEnergy: Number((s.entry ? (s.entry.hoverFloatEnergy || 0) : 0).toFixed(3)),
                tiltPosY: Number((s.tiltGroup ? s.tiltGroup.position.y : 0).toFixed(4)),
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
              const baseOffset = s.baseOffset || HONOUR_MOTIF_BASE_OFFSET[s.activeMotif] || HONOUR_BASE_OFFSET;
              const geomBottom = HONOUR_MOTIF_GEOM_BOTTOM[s.activeMotif] || baseOffset;
              const rootSc = s.root.scale.x || s.baseScale || 0.8;
              const tiltY = s.tiltGroup ? s.tiltGroup.position.y * rootSc : 0;
              const footBottomY = s.root.position.y + tiltY - geomBottom * rootSc;
              const hNode = s.motifNodes && s.activeMotif ? s.motifNodes[s.activeMotif] : null;
              const oupsNode = s.activeMotif === 'oups-president-crest' && s.motifNodes ? s.motifNodes['oups-president-crest'] : null;
              const armillaryInnerRotY = (oupsNode && oupsNode.userData && oupsNode.userData.armillaryInnerRing)
                ? Number(oupsNode.userData.armillaryInnerRing.rotation.y.toFixed(4))
                : null;
              return {
                id: s.entry ? s.entry.honour.id : '',
                normHeight: hNode && hNode.userData ? hNode.userData.normHeight : null,
                normMinY: hNode && hNode.userData ? hNode.userData.normMinY : null,
                normSpanXZ: hNode && hNode.userData ? hNode.userData.normSpanXZ : null,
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
                armillaryInnerRotY,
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
          honourElapsedTime: Number(elapsedTime.toFixed(4)),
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
          renderCalls: renderer && renderer.info ? renderer.info.render.calls : 0,
          renderTriangles: renderer && renderer.info ? renderer.info.render.triangles : 0,
        };
      },
    };
  };
})();
