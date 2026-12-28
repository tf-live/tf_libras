import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

window.render = async (url, o) => {
  const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
  r.setSize(o.w, o.h);
  document.body.append(r.domElement);
  const s = new T.Scene();
  s.add(new T.HemisphereLight(0xffffff, 0x888888, 2.2));
  const d = new T.DirectionalLight(0xffffff, 1.6);
  d.position.set(0.6, 1.5, 2);
  s.add(d);
  const g = await new GLTFLoader().loadAsync(url);
  s.add(g.scene);
  g.scene.traverse((m) => {
    if (m.isMesh && o.hide.includes(m.material.name)) m.visible = false;
    m.frustumCulled = false;
    if (m.morphTargetDictionary)
      for (const k in o.morph || {})
        m.morphTargetInfluences[m.morphTargetDictionary[k]] = o.morph[k];
  });
  const hw = o.vw / 2,
    hh = (o.vw * o.h) / o.w / 2;
  const c = new T.OrthographicCamera(-hw, hw, hh, -hh, 0.01, 10);
  const a = o.ang || 0;
  c.position.set(Math.sin(a) * 3, o.cy, Math.cos(a) * 3);
  c.lookAt(0, o.cy, 0);
  s.background = new T.Color(o.bg || "#c0c0c4");
  r.render(s, c);
  return r.domElement.toDataURL("image/png");
};
