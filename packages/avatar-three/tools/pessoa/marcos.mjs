import { createRequire } from "node:module";

const { chromium } = createRequire("/home/claude/tf_libras/x.js")("playwright-core");

import { createReadStream, existsSync, writeFileSync } from "node:fs";
import http from "node:http";

const M = { html: "text/html", js: "text/javascript", wasm: "application/wasm" };
const s = http
  .createServer((q, r) => {
    const f = `/root/w/vrm${decodeURIComponent(q.url.split("?")[0])}`;
    if (!existsSync(f)) {
      r.writeHead(404);
      return r.end();
    }
    r.writeHead(200, { "content-type": M[f.split(".").pop()] || "application/octet-stream" });
    createReadStream(f).pipe(r);
  })
  .listen(9911);
const b = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const p = await b.newPage();
p.on("pageerror", (e) => console.log("E", e.message));
await p.goto("http://localhost:9911/npm/p.html");
const url = process.argv[2] || "/base.vrm",
  tag = process.argv[3] || "base";
const im = async (n, o) => {
  const d = await p.evaluate(([u, o]) => render(u, o), [url, o]);
  writeFileSync(n, Buffer.from(d.split(",")[1], "base64"));
};
const V = { w: 870, h: 1380, vw: 0.23, cy: 1.59 };
await im(`${tag}_careca.png`, { ...V, hide: ["Hair"] });
await im(`${tag}_cabelo.png`, { ...V, hide: [] });
await im(`${tag}_lado.png`, { ...V, hide: [], ang: 0.6, vw: 0.3 });
if (!process.argv[3]) {
  for (const f of ["foto.png", "base_careca.png"]) {
    const l = await p.evaluate(async (f) => {
      const i = new Image();
      i.src = `/${f}`;
      await i.decode();
      const m = new FaceMesh({ locateFile: (x) => `/npm/node_modules/@mediapipe/face_mesh/${x}` });
      m.setOptions({
        staticImageMode: true,
        maxNumFaces: 1,
        refineLandmarks: true,
        minDetectionConfidence: 0.2,
      });
      const pontos = new Promise((ok) => {
        m.onResults((r) => ok(r.multiFaceLandmarks[0]?.map((q) => [q.x, q.y, q.z])));
      });
      await m.send({ image: i });
      return await pontos;
    }, f);
    console.log(f, l?.length);
    writeFileSync(`${f}.json`, JSON.stringify(l));
  }
}
await b.close();
s.close();
process.exit();
