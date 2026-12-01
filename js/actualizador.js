/* ═══════════════════════════════════════════════════════════════════
   ACTUALIZADOR DE LA APP (24/11/2026 · modal una sola vez por versión desde el 01/12/2026)

   Cada publicación cambia la versión del Service Worker (sw.js, CACHE_NAME). Este módulo:
     · registra el Service Worker y busca versión nueva al abrir, al volver a la app (pestaña visible / foco) y cada 10 min;
     · cuando una versión nueva toma el control, muestra UNA sola vez por versión un modal «Hay una versión nueva»
       con «Actualizar ahora» (recarga) y «Más tarde» (sigue con la actual; la nueva queda lista para la próxima vez que
       se abra la app). Pedido de Pablo (01/12/2026): ya no se recarga sola.
     · si estás en medio de algo (emitiendo, revisando un extracto, con una hoja abierta o datos cargados), el modal espera
       a que quedes libre: nunca te pisa la pantalla;
     · expone la versión que está corriendo (MLActualizador.version()) para mostrarla en el menú.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";
  if (!("serviceWorker" in navigator)) return;
  const habiaControlador = !!navigator.serviceWorker.controller;   // primera instalación: no hay nada que actualizar
  const CLAVE_OFRECIDA = "ml_actualizacion_ofrecida";               // última versión para la que ya se mostró el modal
  let reg = null, pendiente = false, version = "", versionNueva = "", espera = null;

  /* ¿Se ve de verdad? (hay indicadores de carga que viven en la página escondidos con opacidad, visibilidad o fuera de pantalla) */
  function seVe(el) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false;
    for (let x = el; x && x !== document.documentElement; x = x.parentElement) {
      const cs = getComputedStyle(x);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    }
    return true;
  }
  /* ¿Estás en medio de algo? Entonces el modal espera. */
  function ocupado() {
    if ([...document.querySelectorAll(".spinner")].some(seVe)) return true;                     // procesando / emitiendo
    const paso2 = document.getElementById("extStep2"); if (paso2 && paso2.classList.contains("active")) return true;   // revisando un extracto
    if ([...document.querySelectorAll(".sheet.active, .modal.active, .backdrop.active, .modal-backdrop.active")].some(seVe)) return true;  // hoja o modal abierto
    return [...document.querySelectorAll("main input:not([type=hidden]):not([type=file]):not([type=checkbox]), main textarea")]
      .some(x => seVe(x) && String(x.value || "").trim() !== "");                                // datos cargados a mano
  }

  function pedirVersion(sw) {
    return new Promise(res => {
      if (!sw) return res("");
      const ch = new MessageChannel(); const t = setTimeout(() => res(""), 4000);
      ch.port1.onmessage = e => { clearTimeout(t); res(String(e.data || "")); };
      try { sw.postMessage("version", [ch.port2]); } catch (e) { clearTimeout(t); res(""); }
    });
  }
  const corta = v => { const m = String(v || "").match(/v(\d+)$/); return m ? "v" + m[1] : ""; };
  async function leerVersion() {
    let v = await pedirVersion(navigator.serviceWorker.controller);
    if (!v) v = await pedirVersion(navigator.serviceWorker.controller);   // el Service Worker pudo estar dormido: un reintento
    version = corta(v);
    window.ML_VERSION = version;
  }
  const leerGuardada = () => { try { return localStorage.getItem(CLAVE_OFRECIDA) || ""; } catch (e) { return ""; } };
  const guardarOfrecida = v => { try { localStorage.setItem(CLAVE_OFRECIDA, v); } catch (e) {} };

  /* El modal: una sola vez por versión nueva. */
  function modal() {
    if (document.getElementById("mlActualizarModal")) return;
    guardarOfrecida(versionNueva || "nueva");
    const d = document.createElement("div");
    d.id = "mlActualizarModal"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Versión nueva de la app");
    d.style.cssText = "position:fixed;inset:0;z-index:10000;background:rgba(10,20,35,.55);display:flex;align-items:center;justify-content:center;padding:16px";
    d.innerHTML =
      '<div style="background:#fff;color:#1A2530;border-radius:18px;max-width:380px;width:100%;padding:22px 20px 18px;box-shadow:0 20px 50px rgba(0,0,0,.35);font:14px/1.45 inherit">' +
        '<div style="font-size:18px;font-weight:800;margin-bottom:6px;color:#142A47">Hay una versión nueva de la app' + (versionNueva ? " (" + versionNueva + ")" : "") + "</div>" +
        '<p style="margin:0 0 16px;color:#4A6A8A">Si actualizás ahora, la app se recarga en unos segundos. Si elegís «Más tarde», seguís con la actual y la nueva queda lista para la próxima vez que la abras. Este aviso se muestra una sola vez.</p>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">' +
          '<button type="button" data-ml="luego" style="background:#EEF2F7;color:#1E3A5F;border:0;border-radius:12px;padding:11px 16px;font:700 14px inherit;cursor:pointer">Más tarde</button>' +
          '<button type="button" data-ml="ahora" style="background:#C97A3A;color:#fff;border:0;border-radius:12px;padding:11px 16px;font:700 14px inherit;cursor:pointer">Actualizar ahora</button>' +
        "</div></div>";
    d.querySelector('[data-ml="ahora"]').onclick = () => {
      if (typeof window.showToast === "function") { try { showToast("Actualizando a la versión nueva…", "success"); } catch (e) {} }
      setTimeout(() => location.reload(), 600);
    };
    d.querySelector('[data-ml="luego"]').onclick = () => d.remove();
    document.body.appendChild(d);
    try { d.querySelector('[data-ml="ahora"]').focus(); } catch (e) {}
  }
  function ofrecerCuandoLibre() {
    clearInterval(espera);
    if (!ocupado()) return modal();
    espera = setInterval(() => { if (!ocupado()) { clearInterval(espera); modal(); } }, 5000);
  }
  async function aplicar() {
    if (!habiaControlador) { leerVersion(); return; }   // la app se acaba de instalar: ya es la última
    pendiente = true;
    versionNueva = corta(await pedirVersion(navigator.serviceWorker.controller)) || corta(await pedirVersion(navigator.serviceWorker.controller));
    if (versionNueva && leerGuardada() === versionNueva) return;   // ya se ofreció esta versión: no se insiste
    ofrecerCuandoLibre();
  }

  navigator.serviceWorker.addEventListener("controllerchange", aplicar);
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
    .then(r => { reg = r; r.update().catch(() => {}); return leerVersion(); })
    .catch(() => {});
  const revisar = () => { if (reg && document.visibilityState === "visible") reg.update().catch(() => {}); };
  document.addEventListener("visibilitychange", revisar);
  window.addEventListener("focus", revisar);
  setInterval(revisar, 10 * 60 * 1000);

  window.MLActualizador = { version: () => version, hayNueva: () => pendiente, versionNueva: () => versionNueva, revisar, ocupado, leerVersion: () => leerVersion().then(() => version) };
})();
