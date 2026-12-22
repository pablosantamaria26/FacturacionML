/* Pendientes de FacturacionML con una sola consulta liviana (plan de consumo, ítem 1.3 · 22/12/2026).
     node docs/pendientes-navegador.js
   Abre la app real de esta carpeta en un navegador sin cabeza. El servidor (Render) y todo lo externo se simulan
   con rutas del navegador: no sale nada a internet, no se toca ARCA ni Supabase. Servidor estático propio (8815). */
const { chromium } = require(process.env.APPDATA + "/npm/node_modules/@playwright/mcp/node_modules/playwright-core");
const path = require("path"), fs = require("fs"), http = require("http");
const PUERTO = 8815, B = "http://localhost:" + PUERTO, RAIZ = path.join(__dirname, "..");
let ok = 0, mal = 0;
const t = (n, c, d) => { c ? ok++ : mal++; console.log((c ? "  ✓ " : "  ✗ ") + n + (!c && d != null ? " — " + (typeof d === "string" ? d : JSON.stringify(d)) : "")); };
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };

const F = (nro, nombre, extra) => Object.assign({ fecha: "2026-12-10", comprobante: "FA-0004-0000000" + nro, tipoCbte: "FA", puntoVenta: 4, nroFactura: nro, nro,
  cae: "1", cuit: "30111111118", nombre, total: 1000 * nro, pdfUrl: "", emailTo: "a@b.c", emailStatus: "sent", anulado: false }, extra || {});
const MES_DIC = [F(1, "Falló dic", { emailStatus: "failed" }), F(2, "Salió bien"), F(3, "Anulada", { emailStatus: "failed", anulado: true }),
  F(4, "Nota de crédito", { emailStatus: "failed", tipoCbte: "NC", comprobante: "NC-0004-00000004" }), F(5, "Pendiente", { emailStatus: "pending" })];
const MES_NOV = [F(6, "Falló nov", { emailStatus: "failed", fecha: "2026-11-28" }), F(7, "Otra bien", { fecha: "2026-11-20" })];
const FALLIDAS = [MES_DIC[0], MES_NOV[0]];

(async () => {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]); if (p === "/") p = "/index.html";
    const f = path.join(RAIZ, p);
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("no"); }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" }); res.end(fs.readFileSync(f));
  });
  await new Promise(r => srv.listen(PUERTO, r));
  const nav = await chromium.launch({ channel: "chrome", headless: true });

  // modo: "nuevo" (servidor con la ruta), "caido" (500), "viejo" (404: servidor sin publicar)
  async function abrir(modo, antes) {
    const ctx = await nav.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 } });
    const pag = await ctx.newPage();
    const est = { modo, fallidos: 0, mes: 0, mesPend: 0, supabase: 0, otros: [], errores: [], lista: FALLIDAS };
    pag.on("pageerror", e => est.errores.push(String(e.message || e)));
    await pag.clock.install({ time: new Date("2026-12-22T15:00:00-03:00") });
    await ctx.route(u => !String(u).startsWith(B), async (ruta) => {
      const u = new URL(ruta.request().url());
      if (u.hostname.includes("supabase.co")) { est.supabase++; return ruta.fulfill({ status: 200, body: "" }); }
      if (u.pathname === "/admin/emails-fallidos") {
        est.fallidos++;
        if (est.modo === "viejo") return ruta.fulfill({ status: 404, contentType: "text/html", body: "Cannot GET" });
        if (est.modo === "caido") return ruta.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, message: "caída" }) });
        return ruta.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, anio: 2026, mes: 12, cantidad: est.lista.length, facturas: est.lista }) });
      }
      if (u.pathname === "/admin/facturas-mes") {
        est.mes++;
        const m = Number(u.searchParams.get("mes"));
        const fs_ = m === 12 ? MES_DIC : m === 11 ? MES_NOV : [];
        return ruta.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, anio: 2026, mes: m, cantidad: fs_.length, total: 0, facturas: fs_ }) });
      }
      if (u.hostname.includes("fonts.g")) return ruta.fulfill({ status: 200, contentType: "text/css", body: "" });
      est.otros.push(u.hostname + u.pathname);
      return ruta.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
    if (antes) await ctx.addInitScript({ content: antes });
    await pag.goto(B + "/index.html", { waitUntil: "load" });
    await pag.clock.runFor(1500);
    await pag.waitForFunction(() => window.UI && typeof window.UI.actualizarPendientes === "function", null, { timeout: 15000 });
    await pag.waitForTimeout(500);
    return { ctx, pag, est };
  }
  const insignia = pag => pag.evaluate(() => { const b = document.getElementById("pendBadge"); return b.hidden ? "" : b.textContent; });
  const quieto = async pag => { await pag.waitForTimeout(350); };

  try {
    console.log("1 · Servidor con la ruta nueva");
    let { ctx, pag, est } = await abrir("nuevo");
    const mesBase = est.mes;      // lo que piden los tableros del inicio, ajeno a Pendientes
    t("al abrir: una sola consulta de pendientes", est.fallidos === 1, est);
    t("la insignia muestra 2", (await insignia(pag)) === "2", await insignia(pag));
    t("no se despierta más a Supabase desde el navegador", est.supabase === 0, est.supabase);
    await pag.evaluate(() => window.UI.abrirPendientes()); await quieto(pag);
    const txt = await pag.evaluate(() => document.getElementById("pendLista").innerText);
    t("abrir Pendientes relee (2 en total) y lista las dos facturas", est.fallidos === 2 && /Falló dic/.test(txt) && /Falló nov/.test(txt), { n: est.fallidos, txt });
    t("no muestra la anulada, la NC ni la pendiente", !/Anulada|Nota de crédito|Pendiente ·/.test(txt), txt);
    t("el botón «Reenviar email» sigue estando", (await pag.locator("#pendLista .mini-btn", { hasText: "Reenviar email" }).count()) === 2);
    t("Pendientes ya no pide los dos meses enteros", est.mes === mesBase, { antes: mesBase, ahora: est.mes });
    await pag.evaluate(() => window.UI.cerrarPendientes());

    console.log("2 · Frecuencia");
    let n = est.fallidos;
    await pag.clock.runFor(6 * 60 * 1000); await quieto(pag);
    t("6 minutos con la app quieta: ninguna consulta (antes eran 2 pesadas cada 5 min)", est.fallidos === n, est.fallidos - n);
    await pag.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await quieto(pag);
    t("al volver a la app pasados 5 min: relee una vez", est.fallidos === n + 1, est.fallidos - n);
    n = est.fallidos;
    await pag.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await quieto(pag);
    t("volver otra vez enseguida: no relee", est.fallidos === n, est.fallidos - n);
    await pag.clock.runFor(31 * 60 * 1000); await quieto(pag);
    t("techo: a la media hora con la app a la vista relee sola", est.fallidos >= n + 1 && est.fallidos <= n + 2, est.fallidos - n);

    console.log("3 · El servidor falla: se conserva lo que había");
    est.modo = "caido"; n = est.fallidos;
    await pag.evaluate(() => window.UI.actualizarPendientes()); await quieto(pag);
    t("consultó y recibió error", est.fallidos === n + 1);
    t("la insignia sigue en 2 (no se vacía)", (await insignia(pag)) === "2", await insignia(pag));
    est.modo = "nuevo"; est.lista = [FALLIDAS[1]];
    await pag.evaluate(() => window.UI.actualizarPendientes()); await quieto(pag);
    t("cuando vuelve, toma la lista nueva (1)", (await insignia(pag)) === "1", await insignia(pag));
    est.lista = [];
    await pag.evaluate(() => window.UI.actualizarPendientes()); await quieto(pag);
    t("sin pendientes: la insignia se esconde", (await insignia(pag)) === "", await insignia(pag));
    t("sin errores de JavaScript", est.errores.length === 0, est.errores);
    await ctx.close();

    console.log("4 · Servidor todavía sin publicar (404): camino anterior");
    ({ ctx, pag, est } = await abrir("viejo"));
    t("probó la ruta nueva y cayó a los dos meses", est.fallidos === 1 && est.mes >= 2, est);
    t("la insignia muestra 2 igual", (await insignia(pag)) === "2", await insignia(pag));
    await pag.evaluate(() => window.UI.abrirPendientes()); await quieto(pag);
    const txtV = await pag.evaluate(() => document.getElementById("pendLista").innerText);
    t("la lista es la misma", /Falló dic/.test(txtV) && /Falló nov/.test(txtV) && !/Anulada|Nota de crédito/.test(txtV), txtV);
    t("sin errores de JavaScript", est.errores.length === 0, est.errores);
    await ctx.close();

    console.log("5 · Interruptor ml_pend_viejo = 1");
    ({ ctx, pag, est } = await abrir("nuevo", "try { localStorage.setItem(\"prueba__ml_pend_viejo\", \"1\"); } catch (e) {}"));
    t("no usa la ruta nueva", est.fallidos === 0, { n: est.fallidos, ls: await pag.evaluate(() => localStorage.getItem("ml_pend_viejo")) });
    t("usa los dos meses y muestra 2", est.mes >= 2 && (await insignia(pag)) === "2", { mes: est.mes, b: await insignia(pag) });
    await ctx.close();

    console.log("6 · Arranque con el servidor caído");
    ({ ctx, pag, est } = await abrir("caido"));
    t("la app abre igual, sin insignia y sin errores", (await insignia(pag)) === "" && est.errores.length === 0, est.errores);
    await ctx.close();
  } catch (e) { mal++; console.log("  ✗ excepción: " + (e && e.stack || e)); }
  await nav.close(); srv.close();
  console.log("\n" + ok + " bien, " + mal + " mal");
  process.exit(mal ? 1 : 0);
})();
