'use strict';

(() => {
  /**
   * Interactive dynamical-systems canvas supporting two regimes:
   *  - "attractor": Coupled nonlinear oscillator phase-space trajectories + quiver field
   *  - "wave": Fourier neural operator multi-mode wave-packet field
   * Refined to match the warm ivory, Oxford navy, champagne gold, and sky-cyan palette,
   * automatically pausing when scrolled offscreen or under prefers-reduced-motion.
   */
  window.createAttractorCanvas = function createAttractorCanvas(options) {
    const {
      canvas,
      readoutEl,
      regimeButtons = [],
      toggleBtn,
      prefersReducedMotion,
    } = options || {};

    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const DOMAIN = { qMin: -2.8, qMax: 2.8, pMin: -2.05, pMax: 2.05 };
    const SEEDS = [
      [-2.4, 1.35], [-1.95, -1.45], [2.35, -1.2], [1.75, 1.45],
      [-0.9, 1.68], [0.88, -1.68], [-2.55, -0.35], [2.48, 0.42],
      [0.32, 0.18], [-0.35, -0.22], [-1.35, 0.95], [1.35, -0.95],
    ];

    let regime = 'attractor';
    let trajectories = [];
    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let isPlaying = !(prefersReducedMotion && prefersReducedMotion.matches);
    let isTabVisible = true;
    let isInViewport = true;
    let rafId = null;
    let time = 0;
    let isPointerDown = false;
    let lastSeedTime = 0;

    const pointer = {
      active: false,
      targetQ: 0,
      targetP: 0,
      q: 0,
      p: 0,
      targetInfluence: 0,
      influence: 0,
      pulse: 0,
    };

    function toCanvas(q, p) {
      const plotHeight = Math.max(height - 36, 1);
      const x = ((q - DOMAIN.qMin) / (DOMAIN.qMax - DOMAIN.qMin)) * width;
      const y = plotHeight - ((p - DOMAIN.pMin) / (DOMAIN.pMax - DOMAIN.pMin)) * plotHeight;
      return [x, y];
    }

    function toPhase(x, y) {
      const plotHeight = Math.max(height - 36, 1);
      const q = DOMAIN.qMin + (x / Math.max(width, 1)) * (DOMAIN.qMax - DOMAIN.qMin);
      const p = DOMAIN.pMax - (y / plotHeight) * (DOMAIN.pMax - DOMAIN.pMin);
      return [q, p];
    }

    function oscillatorDeriv(q, p, withCursor = true) {
      let dq = p + 0.14 * Math.sin(0.9 * p) * Math.cos(0.7 * q);
      let dp = -1.18 * Math.sin(q) - 0.24 * p + 0.22 * Math.sin(1.4 * q);

      if (withCursor && pointer.influence > 0.005) {
        const dx = q - pointer.q;
        const dy = p - pointer.p;
        const distSq = dx * dx + dy * dy;
        const kernel = Math.exp(-distSq / 0.85) * pointer.influence;
        dq += (-dy * 1.45 + dx * 0.45) * kernel;
        dp += (dx * 1.45 + dy * 0.45) * kernel;
      }

      return [dq, dp];
    }

    function rk4Step(q, p, dt) {
      const [k1q, k1p] = oscillatorDeriv(q, p, true);
      const [k2q, k2p] = oscillatorDeriv(q + 0.5 * dt * k1q, p + 0.5 * dt * k1p, true);
      const [k3q, k3p] = oscillatorDeriv(q + 0.5 * dt * k2q, p + 0.5 * dt * k2p, true);
      const [k4q, k4p] = oscillatorDeriv(q + dt * k3q, p + dt * k3p, true);
      return [
        q + (dt / 6) * (k1q + 2 * k2q + 2 * k3q + k4q),
        p + (dt / 6) * (k1p + 2 * k2p + 2 * k3p + k4p),
      ];
    }

    function makeTrajectory(q, p, tone, prewarmSteps) {
      const pts = [[q, p]];
      let cq = q;
      let cp = p;
      for (let i = 0; i < prewarmSteps; i += 1) {
        [cq, cp] = rk4Step(cq, cp, 0.032);
        pts.push([cq, cp]);
      }
      return {
        points: pts,
        maxLen: 88,
        tone,
      };
    }

    function resetScene() {
      const reduced = prefersReducedMotion && prefersReducedMotion.matches;
      const prewarm = reduced ? 72 : 34;
      trajectories = SEEDS.map(([q, p], idx) => {
        const tone = idx % 3 === 0 ? 'gold' : idx % 4 === 1 ? 'sky' : 'navy';
        return makeTrajectory(q, p, tone, prewarm);
      });
      updateReadout(0, 0);
      draw();
    }

    function updateReadout(q, p) {
      if (!readoutEl) return;
      if (regime === 'attractor') {
        readoutEl.textContent = `(q, p) = (${q.toFixed(2)}, ${p.toFixed(2)})`;
      } else {
        const kMode = (1.5 + Math.abs(q) * 0.4).toFixed(2);
        readoutEl.textContent = `FNO (x, k) = (${q.toFixed(2)}, ${kMode})`;
      }
    }

    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }

    function drawAxes() {
      const [ox, oy] = toCanvas(0, 0);
      ctx.strokeStyle = 'rgba(11, 31, 58, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, oy);
      ctx.lineTo(width, oy);
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, height);
      ctx.stroke();
    }

    function drawAttractorRegime() {
      drawAxes();

      const cols = 15;
      const rows = 11;
      ctx.lineWidth = 1;

      for (let i = 1; i < cols; i += 1) {
        for (let j = 1; j < rows; j += 1) {
          const q = DOMAIN.qMin + (i / cols) * (DOMAIN.qMax - DOMAIN.qMin);
          const p = DOMAIN.pMin + (j / rows) * (DOMAIN.pMax - DOMAIN.pMin);
          const [dq, dp] = oscillatorDeriv(q, p, true);
          const mag = Math.hypot(dq, dp) || 1;
          const u = dq / mag;
          const v = -dp / mag;
          const [cx, cy] = toCanvas(q, p);

          let proximity = 0;
          if (pointer.influence > 0.01) {
            const distSq = (q - pointer.q) ** 2 + (p - pointer.p) ** 2;
            proximity = Math.exp(-distSq / 0.9) * pointer.influence;
          }

          const len = 6.5 + proximity * 3.5;
          const alpha = 0.13 + proximity * 0.34;
          ctx.strokeStyle = proximity > 0.15
            ? `rgba(179, 131, 54, ${alpha.toFixed(3)})`
            : `rgba(11, 31, 58, ${alpha.toFixed(3)})`;

          ctx.beginPath();
          ctx.moveTo(cx - u * 2.2, cy - v * 2.2);
          ctx.lineTo(cx + u * len, cy + v * len);
          ctx.stroke();
        }
      }

      trajectories.forEach(traj => {
        const pts = traj.points;
        if (pts.length < 2) return;

        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 1) {
          const [x, y] = toCanvas(pts[i][0], pts[i][1]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        if (traj.tone === 'gold') {
          ctx.strokeStyle = 'rgba(179, 131, 54, 0.84)';
          ctx.lineWidth = 1.55;
        } else if (traj.tone === 'sky') {
          ctx.strokeStyle = 'rgba(78, 146, 196, 0.72)';
          ctx.lineWidth = 1.3;
        } else {
          ctx.strokeStyle = 'rgba(11, 31, 58, 0.72)';
          ctx.lineWidth = 1.25;
        }
        ctx.stroke();

        const last = pts[pts.length - 1];
        const [lx, ly] = toCanvas(last[0], last[1]);
        ctx.beginPath();
        ctx.arc(lx, ly, traj.tone === 'gold' ? 2.5 : 2.1, 0, Math.PI * 2);
        ctx.fillStyle = traj.tone === 'gold' ? '#B38336' : traj.tone === 'sky' ? '#4E92C4' : '#0B1F3A';
        ctx.fill();
      });

      if (pointer.influence > 0.02) {
        const [px, py] = toCanvas(pointer.q, pointer.p);
        ctx.beginPath();
        ctx.arc(px, py, 14 * pointer.influence, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(179, 131, 54, ${(0.28 * pointer.influence).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    function drawWaveRegime() {
      drawAxes();

      const ribbons = 10;
      const samples = 78;

      for (let r = 0; r < ribbons; r += 1) {
        const normR = r / (ribbons - 1);
        const baseP = DOMAIN.pMin * 0.72 + normR * (DOMAIN.pMax - DOMAIN.pMin) * 0.72;
        const isGold = r % 3 === 1;
        const isSky = r % 4 === 2;
        const phaseShift = r * 0.55;

        ctx.beginPath();
        for (let s = 0; s <= samples; s += 1) {
          const u = s / samples;
          const q = DOMAIN.qMin + u * (DOMAIN.qMax - DOMAIN.qMin);

          const envelope = Math.exp(-0.14 * q * q);
          const mode1 = Math.sin(1.85 * q - time * 1.45 + phaseShift);
          const mode2 = 0.52 * Math.cos(3.3 * q + time * 1.1 - phaseShift * 0.7);
          const mode3 = 0.25 * Math.sin(5.1 * q - time * 2.0 + phaseShift * 1.2);
          let disp = (0.19 * mode1 + 0.11 * mode2 + 0.06 * mode3) * (0.45 + 0.65 * envelope);

          if (pointer.influence > 0.005 || pointer.pulse > 0.005) {
            const dq = q - pointer.q;
            const dp = baseP - pointer.p;
            const dist = Math.hypot(dq, dp);
            const gauss = Math.exp(-(dist * dist) / 0.72);
            const ripple = Math.sin(dist * 7.5 - time * 5.2);
            disp += gauss * (0.26 * pointer.influence + 0.34 * pointer.pulse) * ripple;
          }

          const [x, y] = toCanvas(q, baseP + disp);
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const alpha = isGold ? 0.74 : isSky ? 0.68 : 0.68 - Math.abs(normR - 0.5) * 0.25;
        ctx.strokeStyle = isGold
          ? `rgba(179, 131, 54, ${alpha.toFixed(3)})`
          : isSky
            ? `rgba(78, 146, 196, ${alpha.toFixed(3)})`
            : `rgba(11, 31, 58, ${alpha.toFixed(3)})`;
        ctx.lineWidth = isGold ? 1.45 : 1.2;
        ctx.stroke();

        if (r % 2 === 0) {
          const qNode = DOMAIN.qMin + (((time * 0.24 + normR * 0.85) % 1) * (DOMAIN.qMax - DOMAIN.qMin));
          const envNode = Math.exp(-0.14 * qNode * qNode);
          const dispNode =
            (0.19 * Math.sin(1.85 * qNode - time * 1.45 + phaseShift) +
              0.11 * Math.cos(3.3 * qNode + time * 1.1 - phaseShift * 0.7)) *
            (0.45 + 0.65 * envNode);
          const [nx, ny] = toCanvas(qNode, baseP + dispNode);
          ctx.beginPath();
          ctx.arc(nx, ny, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = isGold ? '#B38336' : isSky ? '#4E92C4' : '#0B1F3A';
          ctx.fill();
        }
      }
    }

    function draw() {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);

      if (regime === 'attractor') {
        drawAttractorRegime();
      } else {
        drawWaveRegime();
      }
    }

    function stepSimulation() {
      time += 0.022;

      pointer.q += (pointer.targetQ - pointer.q) * 0.16;
      pointer.p += (pointer.targetP - pointer.p) * 0.16;
      pointer.influence += (pointer.targetInfluence - pointer.influence) * 0.12;
      pointer.pulse *= 0.93;

      if (regime === 'attractor') {
        trajectories.forEach(traj => {
          const pts = traj.points;
          const [q, p] = pts[pts.length - 1];
          const [nq, np] = rk4Step(q, p, 0.028);

          if (Math.abs(nq) > 4.2 || Math.abs(np) > 3.6) {
            const seed = SEEDS[Math.floor(Math.random() * SEEDS.length)];
            traj.points = [[
              seed[0] + (Math.random() - 0.5) * 0.22,
              seed[1] + (Math.random() - 0.5) * 0.22,
            ]];
          } else {
            pts.push([nq, np]);
            if (pts.length > traj.maxLen) {
              pts.shift();
            }
          }
        });
      }
    }

    function tick() {
      if (!isPlaying || !isTabVisible || !isInViewport || document.hidden) {
        rafId = null;
        return;
      }
      stepSimulation();
      draw();
      rafId = requestAnimationFrame(tick);
    }

    function syncPlayback() {
      if (toggleBtn) {
        toggleBtn.textContent = isPlaying ? 'Pause' : 'Play';
        toggleBtn.setAttribute('aria-pressed', isPlaying ? 'false' : 'true');
        toggleBtn.setAttribute('aria-label', isPlaying ? 'Pause motion' : 'Play motion');
      }

      const shouldRun = isPlaying && isTabVisible && isInViewport && !document.hidden;
      if (shouldRun && rafId === null) {
        rafId = requestAnimationFrame(tick);
      } else if (!shouldRun && rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function seedFromEvent(e) {
      const rect = canvas.getBoundingClientRect();
      const [q, p] = toPhase(e.clientX - rect.left, e.clientY - rect.top);
      pointer.targetQ = q;
      pointer.targetP = p;
      pointer.targetInfluence = 1;
      updateReadout(q, p);

      const now = performance.now();
      if (e.type === 'pointermove' && now - lastSeedTime < 95) return;
      lastSeedTime = now;

      if (regime === 'attractor') {
        const prewarm = isPlaying ? 10 : 62;
        trajectories.push(makeTrajectory(q, p, 'gold', prewarm));
        if (trajectories.length > 16) {
          trajectories.shift();
        }
      } else {
        pointer.pulse = 1;
      }
      draw();
    }

    canvas.addEventListener('pointerdown', e => {
      isPointerDown = true;
      seedFromEvent(e);
    });

    canvas.addEventListener('pointermove', e => {
      const rect = canvas.getBoundingClientRect();
      const [q, p] = toPhase(e.clientX - rect.left, e.clientY - rect.top);
      pointer.active = true;
      pointer.targetQ = q;
      pointer.targetP = p;
      pointer.targetInfluence = 1;
      updateReadout(q, p);

      if (isPointerDown) {
        seedFromEvent(e);
      } else if (!isPlaying) {
        pointer.q = q;
        pointer.p = p;
        pointer.influence = 0.85;
        draw();
      }
    });

    canvas.addEventListener('pointerleave', () => {
      pointer.active = false;
      pointer.targetInfluence = 0;
      if (!isPlaying) {
        pointer.influence = 0;
        draw();
      }
    });

    window.addEventListener('pointerup', () => {
      isPointerDown = false;
    });

    regimeButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.regime;
        if (next !== 'attractor' && next !== 'wave') return;
        regime = next;
        regimeButtons.forEach(other => {
          other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
        });
        updateReadout(pointer.q, pointer.p);
        draw();
      });
    });

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        isPlaying = !isPlaying;
        syncPlayback();
      });
    }

    if (prefersReducedMotion && typeof prefersReducedMotion.addEventListener === 'function') {
      prefersReducedMotion.addEventListener('change', e => {
        if (e.matches) {
          isPlaying = false;
          syncPlayback();
        }
      });
    }

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          isInViewport = entry.isIntersecting;
          syncPlayback();
        });
      }, { threshold: 0.05 });
      io.observe(canvas);
    }

    document.addEventListener('visibilitychange', syncLoopFallback);

    function syncLoopFallback() {
      syncPlayback();
    }

    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(resizeCanvas);
      ro.observe(canvas);
    } else {
      window.addEventListener('resize', resizeCanvas);
    }

    resizeCanvas();
    resetScene();
    syncPlayback();

    return {
      setTabVisibility(visible) {
        isTabVisible = visible;
        if (visible) resizeCanvas();
        syncPlayback();
      },
    };
  };
})();
