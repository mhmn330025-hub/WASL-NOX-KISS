import { useEffect, useRef, useState, type FC } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface NoxBottle3DProps {
  angleDeg: number;
  isSpinning: boolean;
  compact?: boolean;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const NoxBottle3D: FC<NoxBottle3DProps> = ({
  angleDeg,
  isSpinning,
  compact = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const targetPropsRef = useRef({ angleDeg, isSpinning });
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    targetPropsRef.current = { angleDeg, isSpinning };
  }, [angleDeg, isSpinning]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    const width = Math.max(container.clientWidth || 140, 96);
    const height = Math.max(container.clientHeight || 140, 96);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Clean daylight studio environment for crisp emerald glass reflections over wood
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    camera.position.set(0, 0, 5.55);
    camera.lookAt(0, 0, 0);

    // Bright natural warm-daylight lighting matching the oak tabletop
    const hemiLight = new THREE.HemisphereLight(0xfefefe, 0x8d6e4c, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(-2.4, 3.8, 4.6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xa7f3d0, 1.5);
    rimLight.position.set(2.8, -1.6, 2.5);
    scene.add(rimLight);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    // Spin rig rotates around Z so +Y bottle neck points cleanly at selected seat
    const spinRig = new THREE.Group();
    scene.add(spinRig);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.x = -0.04;
    spinRig.add(tiltGroup);

    const bottleAxisGroup = new THREE.Group();
    tiltGroup.add(bottleAxisGroup);

    // Iconic smooth emerald-green glass bottle silhouette (matching classic Kiss Me bottle)
    const bottleProfile = [
      new THREE.Vector2(0.0, -1.16),
      new THREE.Vector2(0.36, -1.16),
      new THREE.Vector2(0.47, -1.07),
      new THREE.Vector2(0.51, -0.82),
      new THREE.Vector2(0.52, -0.34),
      new THREE.Vector2(0.48, 0.08),
      new THREE.Vector2(0.36, 0.44),
      new THREE.Vector2(0.22, 0.78),
      new THREE.Vector2(0.17, 1.05),
      new THREE.Vector2(0.21, 1.13),
      new THREE.Vector2(0.19, 1.19),
      new THREE.Vector2(0.14, 1.19),
      new THREE.Vector2(0.13, 1.08),
      new THREE.Vector2(0.0, 1.08),
    ];
    const glassGeo = new THREE.LatheGeometry(bottleProfile, 44);
    geometries.push(glassGeo);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ec25b,
      emissive: 0x025e29,
      emissiveIntensity: 0.16,
      metalness: 0.02,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      ior: 1.52,
      thickness: 1.35,
      attenuationColor: new THREE.Color(0x047835),
      attenuationDistance: 1.1,
      transmission: isSoftwareGl ? 0 : 0.76,
      transparent: true,
      opacity: isSoftwareGl ? 0.78 : 0.94,
      depthWrite: false,
      envMapIntensity: 1.4,
    });
    materials.push(glassMat);

    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.renderOrder = 3;
    bottleAxisGroup.add(glassMesh);

    // Inner bright translucent emerald core for rich depth and thick-base realism
    const coreProfile = [
      new THREE.Vector2(0.0, -1.06),
      new THREE.Vector2(0.33, -1.06),
      new THREE.Vector2(0.42, -0.96),
      new THREE.Vector2(0.44, -0.34),
      new THREE.Vector2(0.40, 0.06),
      new THREE.Vector2(0.28, 0.42),
      new THREE.Vector2(0.16, 0.74),
      new THREE.Vector2(0.12, 1.06),
      new THREE.Vector2(0.0, 1.06),
    ];
    const coreGeo = new THREE.LatheGeometry(coreProfile, 32);
    geometries.push(coreGeo);

    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x22e36e,
      emissive: 0x058c3c,
      emissiveIntensity: 0.25,
      roughness: 0.16,
      metalness: 0.0,
      transparent: true,
      opacity: 0.52,
      clearcoat: 0.8,
      depthWrite: false,
    });
    materials.push(coreMat);

    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.renderOrder = 2;
    bottleAxisGroup.add(coreMesh);

    // Thick dark-emerald glass base punt (bottom ring refraction)
    const puntGeo = new THREE.TorusGeometry(0.31, 0.075, 16, 36);
    geometries.push(puntGeo);
    const puntMat = new THREE.MeshPhysicalMaterial({
      color: 0x036b30,
      roughness: 0.1,
      metalness: 0.04,
      transparent: true,
      opacity: 0.72,
      clearcoat: 1.0,
    });
    materials.push(puntMat);
    const puntMesh = new THREE.Mesh(puntGeo, puntMat);
    puntMesh.rotation.x = Math.PI / 2;
    puntMesh.position.y = -1.03;
    puntMesh.renderOrder = 2;
    bottleAxisGroup.add(puntMesh);

    // Glossy green lip rim at the bottle mouth
    const rimGeo = new THREE.TorusGeometry(0.175, 0.036, 14, 32);
    geometries.push(rimGeo);
    const rimMesh = new THREE.Mesh(rimGeo, puntMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.y = 1.15;
    rimMesh.renderOrder = 4;
    bottleAxisGroup.add(rimMesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(entry.contentRect.width, 48);
        const h = Math.max(entry.contentRect.height, 48);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const clock = new THREE.Clock();
    let currentAngleDeg = targetPropsRef.current.angleDeg || 0;
    let spinAnim = {
      active: false,
      startAngle: currentAngleDeg,
      endAngle: currentAngleDeg,
      elapsed: 0,
      duration: 1.78,
    };
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } catch {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      const t = clock.getElapsedTime();
      const { angleDeg: targetDeg, isSpinning: spinning } = targetPropsRef.current;

      if (Math.abs(targetDeg - spinAnim.endAngle) > 25) {
        spinAnim = {
          active: true,
          startAngle: currentAngleDeg,
          endAngle: targetDeg,
          elapsed: 0,
          duration: 1.78,
        };
      }

      if (spinAnim.active) {
        spinAnim.elapsed += dt;
        const progress = Math.min(1, spinAnim.elapsed / spinAnim.duration);
        const eased = 1 - Math.pow(1 - progress, 4);
        const settleBounce =
          progress > 0.88 ? Math.sin(((progress - 0.88) / 0.12) * Math.PI) * 2.2 : 0;
        currentAngleDeg =
          spinAnim.startAngle + (spinAnim.endAngle - spinAnim.startAngle) * eased + settleBounce;
        if (progress >= 1) {
          spinAnim.active = false;
          currentAngleDeg = spinAnim.endAngle;
        }
      } else {
        currentAngleDeg = THREE.MathUtils.damp(currentAngleDeg, targetDeg, 8, dt);
      }

      spinRig.rotation.z = -THREE.MathUtils.degToRad(currentAngleDeg);

      const spinVelocityFactor = spinAnim.active
        ? Math.max(0.15, 1 - spinAnim.elapsed / spinAnim.duration)
        : spinning
        ? 0.85
        : 0;
      bottleAxisGroup.rotation.y += dt * (0.45 + spinVelocityFactor * 8.5);
      tiltGroup.rotation.x = -0.04 - spinVelocityFactor * 0.05 + Math.sin(t * 1.4) * 0.015;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const sizeClass = compact
    ? 'w-24 h-24 sm:w-28 sm:h-28'
    : 'w-[132px] h-[132px] sm:w-[172px] sm:h-[172px]';

  if (webglFailed) {
    return (
      <div className={`relative flex items-center justify-center ${sizeClass} select-none pointer-events-none shrink-0`}>
        <div
          className="relative z-10 w-full h-full flex items-center justify-center transition-transform duration-[1800ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{ transform: `rotate(${angleDeg}deg)` }}
        >
          <svg viewBox="0 0 80 160" className="h-[78%] w-auto drop-shadow-[0_6px_12px_rgba(0,0,0,0.38)]" aria-hidden="true">
            <defs>
              <linearGradient id="emeraldBottleBody" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#057033" />
                <stop offset="18%" stopColor="#12ba57" />
                <stop offset="46%" stopColor="#34ef7d" />
                <stop offset="72%" stopColor="#0ca84c" />
                <stop offset="100%" stopColor="#035426" />
              </linearGradient>
              <linearGradient id="emeraldBottleRim" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#066830" />
                <stop offset="50%" stopColor="#4bf28d" />
                <stop offset="100%" stopColor="#045225" />
              </linearGradient>
              <linearGradient id="emeraldBottleHighlight" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
                <stop offset="65%" stopColor="#d1fae5" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            {/* Outer Bottle Body */}
            <path
              d="M31 12 L49 12 L50 22 C54 38 64 56 64 88 L64 134 C64 146 56 152 40 152 C24 152 16 146 16 134 L16 88 C16 56 26 38 30 22 Z"
              fill="url(#emeraldBottleBody)"
              stroke="#035e29"
              strokeWidth="1.5"
            />
            {/* Thick bottom punt reflection */}
            <ellipse cx="40" cy="143" rx="19" ry="5.5" fill="#024d22" opacity="0.65" />
            <ellipse cx="40" cy="141" rx="14" ry="3.2" fill="#46f589" opacity="0.55" />
            {/* Lip Rim */}
            <rect x="29" y="8" width="22" height="6" rx="3" fill="url(#emeraldBottleRim)" stroke="#035e29" strokeWidth="1" />
            <ellipse cx="40" cy="9" rx="9" ry="2.2" fill="#054f25" opacity="0.85" />
            {/* Crisp Glossy Glass Reflections */}
            <path d="M27 38 C22 58 21 76 22 128" fill="none" stroke="url(#emeraldBottleHighlight)" strokeWidth="4.2" strokeLinecap="round" />
            <path d="M52 42 C56 62 57 82 56 124" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      aria-label="زجاجة اللعب ثلاثية الأبعاد"
      className={`relative ${sizeClass} select-none pointer-events-none shrink-0 overflow-visible drop-shadow-[0_8px_12px_rgba(0,0,0,0.34)]`}
    />
  );
};
