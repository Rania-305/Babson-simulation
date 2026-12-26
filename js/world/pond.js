// One shared view for all terrain tiles of a pond. Reproject between captures so
// camera movement stays responsive even though the mirror updates at most 15 Hz.
import * as THREE from 'three';

export function reflectPond(meshes, mat, level) {
  const target = new THREE.WebGLRenderTarget(384, 216, { type: THREE.HalfFloatType });
  const mirror = new THREE.PerspectiveCamera(), matrix = new THREE.Matrix4();
  const strength = { value: 0 };
  const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + ':pond';
  mat.onBeforeCompile = (s) => {
    compile(s);
    Object.assign(s.uniforms, { pondView: { value: target.texture }, pondProjection: { value: matrix }, pondStrength: strength });
    s.fragmentShader = `uniform sampler2D pondView; uniform mat4 pondProjection; uniform float pondStrength;
      ` + s.fragmentShader.replace('#include <opaque_fragment>', `
      if (pondStrength > 0.0) {
        vec3 pos = vec3(vMap.x, ${level.toFixed(5)}, -vMap.y);
        vec4 projected = pondProjection * vec4(pos, 1.0);
        vec2 uv = projected.xy / max(projected.w, 0.01) * 0.5 + 0.5;
        uv += vec2(warp - 0.75, ripple) * vec2(0.006, 0.009) * (0.3 + 0.7 * fine);
        vec2 edge = abs(uv - 0.5);
        float fade = 1.0 - smoothstep(0.45, 0.5, max(edge.x, edge.y));
        float grazing = 1.0 - abs(normalize(cameraPosition - pos).y);
        float fresnel = 0.12 + 0.56 * pow(grazing, 5.0);
        outgoingLight = mix(outgoingLight, texture2D(pondView, uv).rgb, pondStrength * fade * fresnel);
      }
      #include <opaque_fragment>`);
  };
  mat.addEventListener('dispose', () => target.dispose());

  const bounds = new THREE.Box3();
  for (const mesh of meshes) bounds.expandByObject(mesh);
  const direction = new THREE.Vector3(), plane = new THREE.Plane(), clip = new THREE.Vector4(), corner = new THREE.Vector4();
  let last = -Infinity;
  function capture(renderer, scene, camera) {
    const eye = camera.position, now = performance.now();
    strength.value = 1 - THREE.MathUtils.smoothstep(bounds.distanceToPoint(eye), 65, 100);
    if (eye.y <= level + 0.05 || !camera.isPerspectiveCamera) strength.value = 0;
    const rate = renderer.getRenderTarget()?.height <= 720 ? 8 : 15;
    if (!strength.value || now - last < 1000 / rate) return;

    mirror.position.copy(eye);
    mirror.position.y = 2 * level - eye.y;
    camera.getWorldDirection(direction);
    direction.y *= -1;
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirror.up.y *= -1;
    mirror.lookAt(direction.add(mirror.position));
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);

    // Replace the near plane with the water plane to clip the underwater terrain.
    plane.setComponents(0, 1, 0, -level).applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    corner.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(camera.projectionMatrixInverse);
    clip.multiplyScalar(2 / clip.dot(corner));
    const p = mirror.projectionMatrix.elements;
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    matrix.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);

    const previous = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
    // Reuse the main view's vegetation lists. Their driver meshes would otherwise
    // replace instance buffers in the middle of drawing the main view.
    const hidden = [];
    scene.traverseVisible((m) => { if (m.name.endsWith('-driver') || m.material === mat) hidden.push(m); });
    try {
      for (const m of hidden) m.visible = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, mirror);
      last = now;
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate = shadows;
      for (const m of hidden) m.visible = true;
    }
  }
  for (const mesh of meshes) mesh.onBeforeRender = capture;
}
