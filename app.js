import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/12.12.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, getDocs, getDoc, setDoc, updateDoc, deleteDoc, doc, query, where, onSnapshot, arrayUnion, writeBatch
} from "https://www.gstatic.com/firebasejs/12.12.1/firebase-firestore.js";

/* =====================
CONFIG
===================== */

const firebaseConfig = {
  apiKey: "AIzaSyAX-WKQe_AvWQzNswGC1QIMRzz3RTMZB2o",
  authDomain: "almacen-web-2026.firebaseapp.com",
  projectId: "almacen-web-2026",
  storageBucket: "almacen-web-2026.firebasestorage.app",
  messagingSenderId: "777489188342",
  appId: "1:777489188342:web:992bdeeeaa8bd89409f3d7"
};

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const db = getFirestore(app);

/* =====================
CATEGORÍAS DE MATERIAL
===================== */

window.CATEGORIAS_MATERIAL = [
  "Consumible indirecto",
  "Material en SAP",
  "Material recibido de Taiwán sin registro en SAP",
  "Material en validación de Scrap",
  "Material en validación de envío a Tool Crib"
];

/* =====================
UTIL
===================== */

/* identifica esta pestaña/sesión: sirve para que la notificación diga "Tú"
   solo en quien hizo el movimiento y muestre el nombre en los demás */
const SESION_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

function getUser(){
  return window.currentUser?.email || "DESCONOCIDO";
}

/* Único admin del sistema: roberto.figueroa@gdl.fii-na.com (definido en auth-global.js).
   Cualquier otro usuario, sin importar lo que diga Firestore, es "user" común. */
function isAdmin(){
  return window.currentRole === "admin";
}

/* expuesto para el visor 3D (rack3d.js) */
window.isAdminUser = function(){
  return window.currentRole === "admin";
};

function bloquearSiNoAdmin(mensaje){
  if(!isAdmin()){
    alert(mensaje || "Solo el administrador (roberto.figueroa@gdl.fii-na.com) puede realizar esta acción.");
    return true;
  }
  return false;
}

function pad2(n){
  return String(n).padStart(2,"0");
}

function normCaja(c){
  c = String(c ?? "").trim();
  if(!c) return "";
  if(/^\d+$/.test(c)) return pad2(c);
  return c.toUpperCase().replace(/[\/\\]/g,"-");
}

function buildUbicacion(rack, nivel, slot, caja){
  return `${rack}-${pad2(nivel)}-${pad2(slot)}-${normCaja(caja)}`;
}

/* El número/etiqueta de una caja es único en TODO el almacén: no puede
   repetirse en otro rack, nivel o slot (ej. solo puede existir una "Caja 01"
   en total). */
function cajaNumeroDuplicado(cajaId, ubicacionAIgnorar){
  const norm = normCaja(cajaId);
  return cacheCajas.some(c =>
    normCaja(c.caja || "") === norm &&
    c.ubicacion !== ubicacionAIgnorar
  );
}

/* Si la etiqueta de la caja es puramente numérica, devuelve su valor; si no, null. */
function numeroDeCaja(cajaStr){
  const c = String(cajaStr ?? "").trim();
  if(/^\d+$/.test(c)) return parseInt(c, 10);
  return null;
}

/* Próximo número entero disponible = el entero más alto ya registrado + 1
   (solo considera cajas cuya etiqueta es un número). */
function siguienteNumeroCaja(){
  let max = 0;
  cacheCajas.forEach(c=>{
    const n = numeroDeCaja(c.caja || "");
    if(n !== null && n > max) max = n;
  });
  return pad2(max + 1);
}

/* =====================
CONFIGURACIÓN DEL ALMACÉN ACTIVO
-------------------------------------------------------
Solo el rack A está activo. Junto a él hay 4 tarimas:
  - Tarima 1 a la IZQUIERDA del rack (vista de frente)
  - Tarimas 2, 3 y 4 a la DERECHA del rack
y después de ellas queda el área de "pendientes de acomodar".
Cada tarima funciona como una ubicación de 1 nivel y 1 slot, así que se
registra, guarda y consulta igual que cualquier slot (ubicación T1-01-01-05).
No hay que crear nada en Firestore: las tarimas se agregan aquí en código.
===================== */
const RACKS_ACTIVOS_FIJOS = ["A","B"];
/* racks donde TODO lo registrado se ve en su posición (rack A). En los demás racks activos
   (rack B) las cajas viejas de migración siguen pendientes de acomodar y las cajas
   registradas/acomodadas después sí se ven dentro del rack. */
const RACKS_TODO_REGISTRADO = ["A"];
const TARIMAS_ALMACEN = ["T1","T2","T3","T4"];

/* =====================
RACK 2 = TOOL CRIB
-------------------------------------------------------
El Tool Crib es el rack B: está detrás de la barda (se ve al girar el 3D)
con un letrero que dice TOOL CRIB. Es el rack B que ya existe (solo hay A y B):
  - Todo lo que se envía a Tool Crib se guarda en el rack B.
  - Todo lo que hay en el rack B (o se mueva / registre ahí) cuenta
    automáticamente como material en Tool Crib.
===================== */
const RACK_TOOLCRIB = "B";
function esRackToolCrib(nombre){
  return String(nombre ?? "").toUpperCase() === RACK_TOOLCRIB;
}
window.esRackToolCrib = esRackToolCrib;
/* una caja cuenta como Tool Crib si está en el rack B y ya está acomodada
   (las cajas de migración pendientes todavía no están en el rack) */
function esEnToolCrib(c){
  return !!c && esRackToolCrib(c.rack) && !esCajaPendiente(c);
}
window.esEnToolCrib = esEnToolCrib;

function esRackTarima(nombre){
  return TARIMAS_ALMACEN.includes(String(nombre ?? "").toUpperCase());
}
function esRackActivoFijo(nombre){
  const n = String(nombre ?? "").toUpperCase();
  return RACKS_ACTIVOS_FIJOS.includes(n) || TARIMAS_ALMACEN.includes(n) || n === RACK_TOOLCRIB;
}
/* nombre para mostrar: "Tarima 1" / "Rack A" */
function nombreRack(nombre){
  const n = String(nombre ?? "").toUpperCase();
  if(n === RACK_TOOLCRIB) return "Tool Crib (Rack " + RACK_TOOLCRIB + ")";
  return esRackTarima(n) ? "Tarima " + n.slice(1) : "Rack " + nombre;
}
window.esRackTarima = esRackTarima;
window.nombreRack = nombreRack;

/* Aplica la configuración a la lista de racks leída de Firestore:
   solo el rack A queda activo y se agregan las tarimas (virtuales). */
function aplicarConfigRacks(lista){
  const reales = (lista || [])
    .filter(r => !esRackTarima(r.nombre))
    .map(r => RACKS_ACTIVOS_FIJOS.includes(String(r.nombre).toUpperCase())
      ? { ...r, status:"active", ...(esRackToolCrib(r.nombre) ? { toolcrib:true } : {}) }
      : { ...r, status:"inactive", fijoInactivo:true });
  const tarimas = TARIMAS_ALMACEN.map(t => ({
    idDoc: t, nombre: t, niveles: 1, slots: 1, status: "active", tarima: true
  }));
  return reales.concat(tarimas).sort((a,b) => String(a.nombre).localeCompare(String(b.nombre), undefined, {numeric:true}));
}

/* =====================
MATERIAL DE MIGRACIÓN (cajas pendientes de acomodar)
-------------------------------------------------------
Todas las cajas que ya existían antes de este cambio son material de
migración: todavía no se sabe en qué posición real del rack están, así que
se muestran aparte (a un lado de los racks) como "pendientes de acomodar".
  - Caja de migración pendiente: migracion !== false  y  acomodada !== true
    (las cajas viejas no tienen el campo `migracion`, por eso cuentan como
    migración sin tener que modificar ningún dato guardado).
  - Toda caja NUEVA se crea con migracion:false y se maneja como siempre.
  - Al acomodar una caja de migración se guarda con acomodada:true y deja de
    ser pendiente.
===================== */
function esCajaPendiente(c){
  if(!c) return false;
  /* REINICIO DE ACOMODO: todas las cajas son pendientes hasta que se acomodan
     (o se crean) con la marca acomodo2:true. Las cajas que ya existían antes de
     este reinicio no tienen la marca, por eso vuelven a pendientes sin tocar
     ningún dato guardado. */
  return c.acomodo2 !== true;
}
window.esCajaPendiente = esCajaPendiente;

/* varias cajas pueden vivir dentro del mismo slot
   (las pendientes de acomodar NO cuentan: todavía no están en ningún slot) */
function cajasDeSlot(rack, nivel, slot){
  return cacheCajas.filter(c =>
    !esCajaPendiente(c) &&
    c.rack === rack &&
    Number(c.nivel) === Number(nivel) &&
    Number(c.slot) === Number(slot)
  );
}

/* =====================
LOOPBACKS — nombre único
-------------------------------------------------------
Todos los loopbacks se llaman igual, sin importar cómo se capturaron antes:
   0.5 m  →  LOOPBACK NVIDIA 1600 Gbps 0.5 m
   1.1 m  →  LOOPBACK NVIDIA 1600 Gbps 1.1 m
Se reconocen por su número de parte (980-9IAL2-00X00A = 0.5 m,
980-9IAL2-00X01B y TEMP-S000239598 = 1.1 m) o por su nombre (LOOPBACK ... 1.1 M).
El administrador lo aplica (con previsualización y reversión) desde
Racks y Cajas → Lista de cajas.
===================== */

const LB_NOMBRE_05 = "LOOPBACK NVIDIA 1600 Gbps 0.5 m";
const LB_NOMBRE_11 = "LOOPBACK NVIDIA 1600 Gbps 1.1 m";
const LB_PN_05 = ["980-9IAL2-00X00A"];
const LB_PN_11 = ["980-9IAL2-00X01B", "TEMP-S000239598"];

function lbTxt(t){ return String(t ?? "").trim().replace(/\s+/g," ").toLowerCase(); }

/* devuelve el nombre oficial del loopback, o null si el material no es un loopback */
function nombreCanonLoopback(nombre, pn){
  const n = String(nombre ?? "").toUpperCase().replace(/\s+/g," ").trim();
  const p = String(pn ?? "").toUpperCase().trim();
  if(LB_PN_11.includes(p)) return LB_NOMBRE_11;
  if(LB_PN_05.includes(p)) return LB_NOMBRE_05;
  if(/LOOP\s*-?\s*BACK|NVIDIA\s+1600\s*GBPS/.test(n)){
    if(/(^|[^\d.,])1[.,]1\s*(M|MT|MTS|METROS?)?\b/.test(n)) return LB_NOMBRE_11;
    if(/(^|[^\d.,])0?[.,]5\s*(M|MT|MTS|METROS?)?\b/.test(n)) return LB_NOMBRE_05;
  }
  return null;
}
window.nombreCanonLoopback = nombreCanonLoopback;

/* arma el objeto de caja para el caché (el nombre oficial de loopbacks se aplica solo desde
   la previsualización de la actualización, nunca en silencio) */
function prepararCaja(id, data){
  return { idDoc: id, ...data };
}

/* escribe innerHTML solo si cambió (evita repintar y parpadear); devuelve true si cambió */
function setHtmlSiCambia(el, html){
  if(!el) return false;
  if(el.__htmlPrev === html && el.innerHTML !== "") return false;
  el.__htmlPrev = html;
  el.innerHTML = html;
  return true;
}

/* =====================
CACHE
===================== */

let cacheCajas = [];        // todas las cajas (con su arreglo de componentes)
let historialCache = [];
let cacheRacks = [];

/* =====================
CARGA DE CAJAS (CORE)
===================== */

async function loadCajas(force){
  if(!force && cacheCajas.length > 0) return cacheCajas;

  const snapshot = await getDocs(collection(db,"cajas"));
  cacheCajas = snapshot.docs.map(d => prepararCaja(d.id, d.data()));
  if(typeof recomponerToolCrib === "function") recomponerToolCrib();

  return cacheCajas;
}

/* devuelve todas las filas planas: una por componente dentro de cada caja */
function filasPlanas(){
  const filas = [];
  cacheCajas.forEach(c => {
    (c.componentes || []).forEach(comp => {
      filas.push({
        ubicacion: c.ubicacion,
        rack: c.rack,
        nivel: c.nivel,
        slot: c.slot,
        nombre: comp.nombre,
        pn: comp.pn,
        cantidad: comp.cantidad,
        responsable: comp.responsable,
        comentarios: comp.comentarios
      });
    });
  });
  return filas;
}

/* =====================
REGISTRAR ENTRADA
===================== */

window.registerEntry = async function(){

  const rack = document.getElementById("rackSelect")?.value;
  const nivel = document.getElementById("nivelSelect")?.value;
  const slot = document.getElementById("slotSelect")?.value;
  const ubicacion = document.getElementById("cajaSelect")?.value;

  let nombre = document.getElementById("nombre").value.trim().toUpperCase();
  let pn = document.getElementById("pn").value.trim().toUpperCase();
  let cantidad = parseInt(document.getElementById("cantidad").value);
  let comentarios = (document.getElementById("comentarios").value.trim() || "NO APLICA").toUpperCase();
  let categoria = document.getElementById("categoria")?.value || "";
  let medida = (document.getElementById("medida")?.value || "").trim().toUpperCase();

  if(!rack || !nivel || !slot || !ubicacion){
    alert("Selecciona rack, nivel, slot y caja");
    return;
  }

  if(!nombre || isNaN(cantidad) || cantidad <= 0){
    alert("Datos inválidos");
    return;
  }

  // Si no se escribió PN y el material ya existe en cualquier caja, hereda su PN
  if(!pn){
    const match = window.getMaterialesCatalogo().find(m => String(m.nombre).toLowerCase() === nombre.toLowerCase());
    pn = (match && match.pn && match.pn !== "NO APLICA") ? String(match.pn).toUpperCase() : "NO APLICA";
  }
  if(!medida){
    const mm = window.getMaterialesCatalogo().find(m => String(m.nombre).toLowerCase() === nombre.toLowerCase());
    medida = (mm && mm.medida) ? String(mm.medida).toUpperCase() : "";
  }

  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(!cajaSnap.exists()){
      alert("Esa caja ya no existe. Créala de nuevo en Racks y Cajas.");
      return;
    }

    let componentes = cajaSnap.data().componentes || [];

    const idx = componentes.findIndex(c => c.nombre.toLowerCase() === nombre.toLowerCase());

    if(idx >= 0){
      componentes[idx].nombre = nombre;
      componentes[idx].cantidad = (componentes[idx].cantidad || 0) + cantidad;
      componentes[idx].pn = pn || componentes[idx].pn;
      componentes[idx].comentarios = comentarios;
      componentes[idx].responsable = getUser();
      if(categoria) componentes[idx].categoria = categoria;
      if(medida) componentes[idx].medida = medida;
    } else {
      componentes.push({
        nombre, pn, cantidad, comentarios,
        responsable: getUser(),
        categoria: categoria || "",
        medida: medida || ""
      });
    }

    await updateDoc(cajaRef, { componentes });

    // 🔥 HISTORIAL
    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "ENTRADA",
      ubicacion,
      nombre,
      cantidad,
      responsable: getUser(),
      comentarios
    });

    alert("Entrada registrada en caja " + ubicacion);

    await loadCajas(true);
    if(typeof window.showStock === "function") await window.showStock(true);

    if(typeof window.resetCampos === "function") window.resetCampos();

  }catch(e){
    console.error(e);
    alert("Error en entrada");
  }

};

/* =====================
INVENTARIO (STOCK)
===================== */

/* Inventario agrupado por MATERIAL: si el mismo material está en varias
   cajas, se muestra en UNA sola fila con la cantidad total sumada y, en la
   columna de caja, el detalle de cuánto hay en cada una. */

function invClave(nombre){
  return String(nombre || "").trim().replace(/\s+/g," ").toUpperCase();
}

/* escapa un texto para usarlo dentro de onclick="fn('...')" */
function invJsq(t){
  return String(t ?? "").replace(/\\/g,"\\\\").replace(/'/g,"\\'").replace(/"/g,"&quot;");
}

/* filtro del Inventario: "todo" | "pasillo" (todo menos el rack B) | "toolcrib" (rack B) */
window.filtroInventario = window.filtroInventario || "todo";

function agruparInventario(){

  const grupos = new Map();
  const filtro = window.filtroInventario;

  cacheCajas.forEach(c => {
    if(filtro === "toolcrib" && !esEnToolCrib(c)) return;
    if(filtro === "pasillo" && esEnToolCrib(c)) return;
    (c.componentes || []).forEach(comp => {

      const clave = invClave(comp.nombre);
      if(!clave) return;

      if(!grupos.has(clave)){
        grupos.set(clave, { nombre: clave, total: 0, cajas: [], pns: new Set(), resp: new Set(), coms: new Set() });
      }

      const g = grupos.get(clave);
      const cant = Number(comp.cantidad) || 0;

      g.total += cant;
      g.cajas.push({ ubicacion: c.ubicacion, cantidad: cant, nombreOriginal: comp.nombre, pendiente: esCajaPendiente(c), caja: c.caja });

      const pn = String(comp.pn || "").trim().toUpperCase();
      if(pn && pn !== "NO APLICA") g.pns.add(pn);

      const r = String(comp.responsable || "").trim();
      if(r) g.resp.add(r);

      const com = String(comp.comentarios || "").trim().toUpperCase();
      if(com && com !== "NO APLICA") g.coms.add(com);
    });
  });

  const lista = Array.from(grupos.values());
  lista.forEach(g => g.cajas.sort((x,y) => String(x.ubicacion).localeCompare(String(y.ubicacion))));
  lista.sort((x,y) => x.nombre.localeCompare(y.nombre));
  return lista;
}

let cargandoStock = false;

window.showStock = async function(force){

  if(cargandoStock) return;
  cargandoStock = true;

  const tabla = document.getElementById("tabla");
  if(!tabla){
    cargandoStock = false;
    return;
  }

  try{

    await loadCajas(force);
    const grupos = agruparInventario();

    let html = "";

    grupos.forEach(g=>{

      /* las cajas de migración pendientes no tienen posición real todavía */
      const ubiTxt = x => x.pendiente ? `CAJA ${x.caja || x.ubicacion} · PENDIENTE DE ACOMODAR` : x.ubicacion;
      const cajaCorta = x => x.pendiente ? `CAJA ${x.caja || x.ubicacion}` : x.ubicacion;

      const cajasTd = g.cajas.map(x =>
        `<div>${trEscape(ubiTxt(x))} <span style="color:var(--ink-muted);font-weight:600;">× ${x.cantidad}</span></div>`
      ).join("");

      const accionesTd = isAdmin()
        ? g.cajas.map(x => `
<div style="display:flex;align-items:center;justify-content:center;gap:6px;margin:2px 0;">
<span style="font-size:0.72rem;color:var(--ink-muted);min-width:78px;text-align:right;">${trEscape(cajaCorta(x))}</span>
<button style="padding:4px 9px;font-size:0.75rem;" title="Editar en la caja ${trEscape(cajaCorta(x))}" onclick="editarMaterial('${invJsq(x.ubicacion)}','${invJsq(x.nombreOriginal)}')">✏</button>
<button class="btn-danger" style="padding:4px 9px;font-size:0.75rem;" title="Eliminar de la caja ${trEscape(cajaCorta(x))}" onclick="eliminarMaterial('${invJsq(x.ubicacion)}','${invJsq(x.nombreOriginal)}')">🗑</button>
</div>`).join("")
        : `<span style="color:var(--ink-soft);">—</span>`;

      const pn = g.pns.size ? Array.from(g.pns).map(trEscape).join("<br>") : "NO APLICA";
      const resp = Array.from(g.resp).map(trEscape).join("<br>");
      const coms = g.coms.size ? Array.from(g.coms).map(trEscape).join("<br>") : "NO APLICA";

      html += `
<tr>
<td>${cajasTd}</td>
<td>${trEscape(g.nombre)}</td>
<td>${pn}</td>
<td><b>${g.total}</b></td>
<td>${resp}</td>
<td>${coms}</td>
<td>${accionesTd}</td>
</tr>`;
    });

    tabla.innerHTML = html || `<tr><td colspan="7" style="color:var(--ink-soft);">Sin existencias registradas</td></tr>`;

  }catch(e){
    console.error("Error cargando inventario:", e);
  }

  cargandoStock = false;
};

/* =====================
BUSCADOR INVENTARIO (por caja o componente)
===================== */

window.cambiarFiltroInventario = async function(valor){
  window.filtroInventario = ["pasillo","toolcrib"].includes(valor) ? valor : "todo";
  await window.showStock(false);
  const b = document.getElementById("valor");
  if(b && b.value && typeof window.liveSearch === "function") window.liveSearch();
};

window.liveSearch = function(){

  const input = document.getElementById("valor").value.toLowerCase();
  const filas = document.querySelectorAll("#tabla tr");

  filas.forEach(fila => {
    const texto = fila.innerText.toLowerCase();
    fila.style.display = texto.includes(input) ? "" : "none";
  });

};

/* =====================
SALIDA
===================== */

window.registrarSalida = async function(){

  const ubicacion = document.getElementById("ubicacionSalida").value.trim();
  const nombre = document.getElementById("nombreSalida").value.trim();
  let cantidad = parseInt(document.getElementById("cantidadSalida").value);
  let comentarios = document.getElementById("comentariosSalida").value || "NO APLICA";

  if(!ubicacion || !nombre){
    alert("Busca y selecciona un componente/caja primero");
    return;
  }

  if(isNaN(cantidad) || cantidad <= 0){
    alert("Cantidad inválida");
    return;
  }

  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(!cajaSnap.exists()){
      alert("La caja no existe");
      return;
    }

    let data = cajaSnap.data();
    let componentes = data.componentes || [];

    const idx = componentes.findIndex(c => c.nombre.toLowerCase() === nombre.toLowerCase());

    if(idx < 0){
      alert("Ese componente no está en esa caja");
      return;
    }

    if(componentes[idx].cantidad < cantidad){
      alert("Sin stock suficiente. Disponible: " + componentes[idx].cantidad);
      return;
    }

    componentes[idx].cantidad -= cantidad;

    if(componentes[idx].cantidad <= 0){
      componentes.splice(idx,1);
    }

    await updateDoc(cajaRef, { componentes });

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "SALIDA",
      ubicacion,
      nombre,
      cantidad,
      responsable: getUser(),
      comentarios
    });

    alert("Salida registrada");

    await loadCajas(true);
    if(typeof window.resetSalidaForm === "function") window.resetSalidaForm();

  }catch(e){
    console.error(e);
    alert("Error en salida");
  }

};

/* =====================
BUSCADOR SALIDA — por número de caja o por componente
===================== */

window.suggestBoxOrProduct = async function(){

  const inputEl = document.getElementById("buscarSalida");
  const contenedor = document.getElementById("sugerenciasSalida");

  const input = inputEl.value.toLowerCase().trim();
  contenedor.innerHTML = "";

  if(!input) return;

  await loadCajas();

  const resultados = [];

  cacheCajas.forEach(c => {
    (c.componentes || []).forEach(comp => {
      const matchUbicacion = c.ubicacion.toLowerCase().includes(input);
      const matchNombre = comp.nombre?.toLowerCase().includes(input);
      const matchPn = comp.pn?.toLowerCase().includes(input);

      if(matchUbicacion || matchNombre || matchPn){
        resultados.push({ ubicacion: c.ubicacion, ...comp });
      }
    });
  });

  if(resultados.length === 0){
    contenedor.innerHTML = `<div class="suggestion" style="cursor:default;">Sin resultados</div>`;
    return;
  }

  resultados.slice(0,8).forEach(r=>{

    const item = document.createElement("div");
    item.className = "suggestion";
    item.innerHTML = `<b>${r.nombre}</b> — Caja ${r.ubicacion} · Disponible: ${r.cantidad}`;

    item.onclick = () => {
      document.getElementById("buscarSalida").value = `${r.nombre} (${r.ubicacion})`;
      document.getElementById("ubicacionSalida").value = r.ubicacion;
      document.getElementById("nombreSalida").value = r.nombre;
      document.getElementById("pnSalida").value = r.pn || "NO APLICA";
      document.getElementById("disponibleSalida").value = r.cantidad;
      contenedor.innerHTML = "";
    };

    contenedor.appendChild(item);
  });

};

window.resetSalidaForm = function(){
  const buscar = document.getElementById("buscarSalida");
  if(!buscar) return;

  buscar.value = "";
  document.getElementById("ubicacionSalida").value = "";
  document.getElementById("nombreSalida").value = "";
  document.getElementById("pnSalida").value = "";
  document.getElementById("disponibleSalida").value = "";
  document.getElementById("cantidadSalida").value = "";
  document.getElementById("comentariosSalida").value = "";
  document.getElementById("sugerenciasSalida").innerHTML = "";
};

/* =====================
HISTORIAL
===================== */

/* Orden del historial: movimiento más reciente primero (usa ts; si un registro
   viejo no lo tiene, se interpreta el texto de la fecha) */
function tsHistorial(d){
  if(typeof d.ts === "number") return d.ts;
  const f = String(d.fecha || "");
  const m = f.match(/(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?/i);
  if(m){
    let h = parseInt(m[4],10);
    if(m[7]){ const pm = m[7].toLowerCase()==="p"; if(pm && h<12) h+=12; if(!pm && h===12) h=0; }
    let dd = parseInt(m[1],10), mm = parseInt(m[2],10);
    if(mm > 12 && dd <= 12){ const t = dd; dd = mm; mm = t; }   // formato mes/día (en-US)
    return new Date(parseInt(m[3],10), mm-1, dd, h, parseInt(m[5],10), parseInt(m[6]||"0",10)).getTime();
  }
  const t = new Date(f).getTime();
  return isNaN(t) ? 0 : t;
}
function ordenarHistorial(arr){
  return arr.sort((a,b) => tsHistorial(b) - tsHistorial(a));
}

window.viewHistory = async function(){

  const tabla = document.getElementById("tablaHistorial");
  if(!tabla) return;

  const snapshot = await getDocs(collection(db,"historial"));

  historialCache = snapshot.docs.map(d => ({ idDoc: d.id, ...d.data() }));
  ordenarHistorial(historialCache);

  renderHistorial(historialCache);
};

/* =====================
BORRAR UN MOVIMIENTO DEL HISTORIAL — SOLO ADMIN
===================== */

window.eliminarMovimientoHistorial = async function(idDoc){

  if(bloquearSiNoAdmin("Solo el administrador puede borrar movimientos del historial.")) return;

  if(!confirm("¿Borrar este movimiento del historial? Esta acción no se puede deshacer.")) return;

  try{
    await deleteDoc(doc(db,"historial",idDoc));

    historialCache = historialCache.filter(d => d.idDoc !== idDoc);
    renderHistorial(historialCache);

  }catch(e){
    console.error(e);
    alert("Error borrando el movimiento del historial");
  }

};

/* =====================
RENDER HISTORIAL
===================== */

let renderizandoHistorial = false;

function renderHistorial(data){

  if(renderizandoHistorial) return;
  renderizandoHistorial = true;

  const tabla = document.getElementById("tablaHistorial");
  if(!tabla){
    renderizandoHistorial = false;
    return;
  }

  tabla.innerHTML = "";

  try{

    let html = "";

    data.forEach(d => {
      const accionesTd = (isAdmin() && d.idDoc)
        ? `<button class="btn-danger" style="padding:6px 10px;font-size:0.8rem;" title="Borrar del historial" onclick="eliminarMovimientoHistorial('${d.idDoc}')">🗑</button>`
        : `<span style="color:var(--ink-soft);">—</span>`;

      html += `
<tr>
<td>${d.fecha || ""}</td>
<td>${d.accion || ""}</td>
<td>${d.ubicacion || "-"}</td>
<td>${d.nombre || ""}</td>
<td>${d.cantidad || 0}</td>
<td>${d.responsable || ""}</td>
<td>${d.comentarios || ""}</td>
<td>${accionesTd}</td>
</tr>`;
    });

    tabla.innerHTML = html || `<tr><td colspan="8" style="color:var(--ink-soft);">Sin movimientos registrados</td></tr>`;

  }catch(e){
    console.error("Error renderizando historial:", e);
  }

  renderizandoHistorial = false;
}

/* =====================
BUSCAR + FILTRAR HISTORIAL
===================== */

window.filterHistory = function(){

  const texto = document.getElementById("valor").value.toLowerCase();
  const tipo = document.getElementById("tipoFiltro").value;

  const filtrado = historialCache.filter(item => {

    const matchTexto =
      item.nombre?.toLowerCase().includes(texto) ||
      item.ubicacion?.toLowerCase().includes(texto);

    const matchTipo =
      tipo === "todos" || item.accion === tipo;

    return matchTexto && matchTipo;
  });

  renderHistorial(filtrado);
};

/* =====================
EXPORTAR HISTORIAL
===================== */

window.exportHistory = function(){

  let csv = "Fecha,Movimiento,Ubicacion,Producto,Cantidad,Responsable,Comentarios\n";

  historialCache.forEach(d=>{
    csv += `${d.fecha},${d.accion},${d.ubicacion},${d.nombre},${d.cantidad},${d.responsable},${d.comentarios}\n`;
  });

  const blob = new Blob([csv], {type:"text/csv"});
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = "historial.csv";
  a.click();
};

/* =====================
AUTOCOMPLETE ENTRADA — sugiere productos ya existentes en cualquier caja
===================== */

window.suggestProducts = async function(){

  const input = document.getElementById("nombre").value.toLowerCase();
  const contenedor = document.getElementById("sugerencias");

  contenedor.innerHTML = "";
  if(!input) return;

  await loadCajas();

  // nombres únicos entre todas las cajas
  const vistos = new Set();
  const filtrados = [];

  cacheCajas.forEach(c=>{
    (c.componentes||[]).forEach(comp=>{
      const key = comp.nombre.toLowerCase();
      if(vistos.has(key)) return;

      if(key.includes(input) || comp.pn?.toLowerCase().includes(input)){
        vistos.add(key);
        filtrados.push(comp);
      }
    });
  });

  filtrados.slice(0,6).forEach(p => {

    const item = document.createElement("div");
    item.className = "suggestion";
    item.innerText = `${p.nombre || "Sin nombre"} ${p.pn && p.pn !== "NO APLICA" ? "· " + p.pn : ""}`;

    item.onclick = () => seleccionarProducto(p);

    contenedor.appendChild(item);
  });

};

function seleccionarProducto(p){

  document.getElementById("nombre").value = p.nombre || "";
  document.getElementById("pn").value = (p.pn && p.pn !== "NO APLICA") ? p.pn : "";
  const medidaInput = document.getElementById("medida");
  if(medidaInput) medidaInput.value = p.medida || "";

  document.getElementById("cantidad").value = "";
  document.getElementById("cantidad").focus();

  document.getElementById("sugerencias").innerHTML = "";
}

/* =====================
RACKS — administración
===================== */

async function loadRacks(force){
  if(!force && cacheRacks.length > 0) return cacheRacks;

  const snapshot = await getDocs(collection(db,"racks"));
  cacheRacks = aplicarConfigRacks(snapshot.docs.map(d => ({ idDoc:d.id, ...d.data() })));

  return cacheRacks;
}

window.crearRack = async function(){

  if(bloquearSiNoAdmin("Solo el administrador puede agregar racks.")) return;

  const nombre = document.getElementById("rackNombre").value.trim().toUpperCase();
  const niveles = parseInt(document.getElementById("rackNiveles").value);
  const slots = parseInt(document.getElementById("rackSlots").value);

  if(!nombre || isNaN(niveles) || niveles <= 0 || isNaN(slots) || slots <= 0){
    alert("Datos de rack inválidos");
    return;
  }

  try{

    const rackRef = doc(db,"racks",nombre);
    const rackSnap = await getDoc(rackRef);

    if(rackSnap.exists()){
      alert("Ya existe un rack con ese nombre");
      return;
    }

    await setDoc(rackRef, {
      nombre, niveles, slots, status:"active"
    });

    document.getElementById("rackNombre").value = "";
    document.getElementById("rackNiveles").value = "";
    document.getElementById("rackSlots").value = "";

    alert("Rack " + nombre + " creado. Agrega cajas a cada slot desde esta página.");

    await loadRacks(true);
    await loadCajas(true);
    window.renderRacksPage();

  }catch(e){
    console.error(e);
    alert("Error creando rack");
  }

};

window.toggleRackStatus = async function(nombre){

  try{
    const rack = cacheRacks.find(r => r.nombre === nombre);
    if(!rack) return;

    if(rack.tarima || rack.toolcrib || rack.fijoInactivo){
      alert(rack.toolcrib
        ? "El Tool Crib (rack " + RACK_TOOLCRIB + ") está siempre activo."
        : rack.tarima
        ? "Las tarimas están siempre activas."
        : "Los racks activos del almacén están fijos (A y B).");
      return;
    }

    const nuevoStatus = rack.status === "active" ? "inactive" : "active";

    await updateDoc(doc(db,"racks",nombre), { status: nuevoStatus });

    await loadRacks(true);
    window.renderRacksPage();

  }catch(e){
    console.error(e);
    alert("Error actualizando rack");
  }

};

window.eliminarRack = async function(nombre){

  if(bloquearSiNoAdmin("Solo el administrador puede eliminar racks.")) return;

  if(!confirm(`¿Eliminar el rack ${nombre} y todas sus cajas? Esta acción no se puede deshacer.`)) return;

  try{

    await deleteDoc(doc(db,"racks",nombre));

    const relacionadas = cacheCajas.filter(c => c.rack === nombre && !esCajaPendiente(c));   // las pendientes de acomodar no están en el rack: no se borran
    for(const c of relacionadas){
      await deleteDoc(doc(db,"cajas",c.ubicacion));
    }

    await loadRacks(true);
    await loadCajas(true);
    window.renderRacksPage();

  }catch(e){
    console.error(e);
    alert("Error eliminando rack");
  }

};

/* =====================
CAJAS DENTRO DE UN SLOT (número manual)
===================== */

window.crearCajaEnSlot = async function(rack, nivel, slot, opts){

  await loadCajas(true);

  opts = opts || {};
  let entrada = opts.caja;

  if(entrada === undefined){
    const sugerido = siguienteNumeroCaja();
    entrada = prompt(
      `Número o etiqueta de la nueva caja para ${rack}-${pad2(nivel)}-${pad2(slot)}:\n` +
      `(cada número de caja solo puede existir una vez en todo el almacén)`,
      sugerido
    );
    if(entrada === null) return null;
  }

  const cajaId = normCaja(entrada);

  if(!cajaId){
    alert("Número de caja inválido");
    return null;
  }

  if(cajaNumeroDuplicado(cajaId)){
    alert(`Ya existe una caja "${cajaId}" en el almacén (en otro rack o slot). Cada número de caja solo puede existir una vez en todo el sistema.`);
    return null;
  }

  const tamano = ["chica","mediana","grande"].includes(String(opts.tamano||"").toLowerCase())
    ? String(opts.tamano).toLowerCase() : null;
  const estado = ["vacia","bajo","medio","lleno"].includes(String(opts.estado||"").toLowerCase())
    ? String(opts.estado).toLowerCase() : null;

  const ubicacion = buildUbicacion(rack, nivel, slot, cajaId);

  window.mostrarCargando && window.mostrarCargando("Creando caja…");
  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(cajaSnap.exists()){
      alert("Ya existe una caja con esa ubicación exacta");
      return null;
    }

    await setDoc(cajaRef, {
      rack, nivel: parseInt(nivel), slot: parseInt(slot), caja: cajaId, ubicacion,
      componentes: [],
      migracion: false,     // caja nueva: no es material de migración
      acomodo2: true        // ya está en su posición real (no es pendiente)
    });
    // tamaño físico y estado (llena / poco contenido...) elegidos al crearla
    const extra = {};
    if(tamano) extra.tamano = tamano;
    if(estado) extra.estado = estado;
    if(Object.keys(extra).length) await updateDoc(cajaRef, extra);

    await loadCajas(true);
    if(typeof window.renderRacksPage === "function") window.renderRacksPage();

    return ubicacion;

  }catch(e){
    console.error(e);
    alert("Error creando caja");
    return null;
  }finally{
    window.ocultarCargando && window.ocultarCargando();
  }

};

/* Crear una caja nueva desde el formulario de Registrar Entrada (entrada.html).
   Usa el rack/nivel/slot ya elegidos ahí, respeta la unicidad global del
   número de caja y, al terminar, deja la caja nueva seleccionada en el
   formulario. */
window.siguienteNumeroCaja = function(){ return siguienteNumeroCaja(); };

window.crearCajaDesdeEntrada = async function(){

  const rackSelect = document.getElementById("rackSelect");
  const nivelSelect = document.getElementById("nivelSelect");
  const slotSelect = document.getElementById("slotSelect");
  const cajaSelect = document.getElementById("cajaSelect");

  const rack = rackSelect?.value;
  const nivel = nivelSelect?.value;
  const slot = slotSelect?.value;

  if(!rack || !nivel || !slot){
    alert("Selecciona rack, nivel y slot antes de crear una caja nueva");
    return;
  }

  const numero = document.getElementById("nuevaCajaNumero")?.value;
  const tamano = document.getElementById("nuevaCajaTamano")?.value || "mediana";
  const estado = document.getElementById("nuevaCajaEstado")?.value || "vacia";

  const ubicacion = await window.crearCajaEnSlot(rack, nivel, slot, { caja: numero, tamano, estado });
  if(!ubicacion) return;

  if(typeof window.cerrarPanelNuevaCaja === "function") window.cerrarPanelNuevaCaja();

  if(typeof window.initUbicacionSelectors === "function"){
    await window.initUbicacionSelectors();
  }

  if(rackSelect){
    rackSelect.value = rack;
    if(rackSelect.onchange) rackSelect.onchange();
  }
  if(nivelSelect) nivelSelect.value = nivel;
  if(slotSelect){
    slotSelect.value = slot;
    if(slotSelect.onchange) slotSelect.onchange();
  }
  if(cajaSelect){
    cajaSelect.value = ubicacion;
    if(cajaSelect.onchange) cajaSelect.onchange();
  }
};

window.eliminarCaja = async function(ubicacion){

  if(bloquearSiNoAdmin("Solo el administrador puede eliminar cajas.")) return;

  const caja = cacheCajas.find(c => c.ubicacion === ubicacion);
  const tieneContenido = caja && (caja.componentes||[]).length > 0;

  const confirmMsg = tieneContenido
    ? `La caja ${ubicacion} tiene componentes registrados. ¿Eliminarla de todas formas?`
    : `¿Eliminar la caja ${ubicacion}?`;

  if(!confirm(confirmMsg)) return;

  if(!caja){ return; }
  await borrarCajaRapido(caja, `CAJA ${caja.caja || ubicacion} ELIMINADA`, "CAJA ELIMINADA DESDE RACKS");

};

/* =====================
ELIMINAR MATERIAL (componente) DE UNA CAJA — SOLO ADMIN
===================== */

window.eliminarMaterial = async function(ubicacion, nombreMaterial){

  if(bloquearSiNoAdmin("Solo el administrador puede borrar materiales.")) return;

  if(!confirm(`¿Eliminar por completo el material "${nombreMaterial}" de la caja ${ubicacion}? Esta acción no se puede deshacer.`)) return;

  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(!cajaSnap.exists()){
      alert("La caja no existe");
      return;
    }

    let data = cajaSnap.data();
    let componentes = data.componentes || [];

    const idx = componentes.findIndex(c => c.nombre.toLowerCase() === nombreMaterial.toLowerCase());

    if(idx < 0){
      alert("Ese material ya no está en esta caja");
      return;
    }

    const cantidadEliminada = componentes[idx].cantidad || 0;
    componentes.splice(idx,1);

    await updateDoc(cajaRef, { componentes });

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "ELIMINACION MATERIAL",
      ubicacion,
      nombre: nombreMaterial,
      cantidad: cantidadEliminada,
      responsable: getUser(),
      comentarios: "Eliminado por administrador"
    });

    await loadCajas(true);
    if(typeof window.showStock === "function") window.showStock(true);
    if(typeof window.renderRacksPage === "function") window.renderRacksPage();

    alert("Material eliminado");

  }catch(e){
    console.error(e);
    alert("Error eliminando material");
  }

};

/* =====================
EDITAR MATERIAL YA REGISTRADO — SOLO ADMIN
Ventana de edición: permite corregir el NOMBRE (escribiéndolo o eligiendo uno
ya registrado para que ambos sean el mismo material), la cantidad, el Part
Number, la medida y los comentarios. Queda en Historial como "ACTUALIZACION".
===================== */

function emEstilos(){
  if(document.getElementById("emEstilos")) return;
  const st = document.createElement("style");
  st.id = "emEstilos";
  st.textContent = `
.em-overlay{ position:fixed; inset:0; background:rgba(10,12,16,.62); z-index:99999; display:flex; align-items:center; justify-content:center; padding:16px; }
.em-box{ background:#fff; width:min(560px,100%); max-height:92vh; overflow:auto; border-radius:12px; padding:22px 22px 18px; box-shadow:0 30px 70px -20px rgba(0,0,0,.55); border-top:4px solid var(--accent,#ff5a1f); }
.em-box h3{ margin:0 0 4px; font-family:var(--font-display,inherit); font-size:26px; letter-spacing:.5px; }
.em-box p.em-sub{ margin:0 0 12px; color:var(--ink-muted,#6b7280); font-size:12.5px; }
.em-box label{ display:block; margin:12px 0 4px; }
.em-grid{ display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; }
.em-sugs{ border:1px solid var(--line,#e1e5ea); border-radius:8px; margin-top:4px; max-height:190px; overflow:auto; display:none; background:#fff; }
.em-sug{ padding:9px 12px; cursor:pointer; font-size:13.5px; border-bottom:1px solid var(--line-soft,#eceff2); display:flex; justify-content:space-between; gap:10px; }
.em-sug:last-child{ border-bottom:0; }
.em-sug:hover{ background:#fff3ec; }
.em-sug small{ color:var(--ink-muted,#6b7280); white-space:nowrap; }
.em-estado{ font-size:12.5px; margin-top:6px; font-weight:600; }
.em-estado.ok{ color:#1f9d55; } .em-estado.nuevo{ color:#b45309; } .em-estado.igual{ color:var(--ink-muted,#6b7280); }
.em-chk{ display:flex; gap:9px; align-items:flex-start; margin-top:14px; font-size:13px; line-height:1.35; }
.em-chk input{ width:auto; margin-top:2px; }
.em-btns{ display:flex; gap:10px; justify-content:flex-end; margin-top:18px; }
.em-btns button{ margin:0 !important; }
@media(max-width:560px){ .em-grid{ grid-template-columns:1fr; } }
`;
  document.head.appendChild(st);
}

function modalEditarMaterial(actual, ubicacion){

  return new Promise(resolve => {

    emEstilos();

    const catalogo = window.getMaterialesCatalogo();
    const claveActual = invClave(actual.nombre);
    const otrasCajas = cacheCajas.filter(c =>
      (c.componentes || []).some(x => invClave(x.nombre) === claveActual)
    ).length;

    const ov = document.createElement("div");
    ov.className = "em-overlay";
    ov.innerHTML = `
<div class="em-box" role="dialog" aria-modal="true">
<h3>EDITAR MATERIAL</h3>
<p class="em-sub">Caja ${trEscape(ubicacion)} · escribe para corregir el nombre o elige uno ya registrado para hacerlos coincidir.</p>

<label>Nombre del producto</label>
<input id="emNombre" autocomplete="off" value="${trEscape(actual.nombre)}">
<div class="em-sugs" id="emSug"></div>
<div class="em-estado igual" id="emEstado">Nombre actual</div>

<div class="em-grid">
<div><label>Cantidad</label><input id="emCant" type="number" min="0" value="${Number(actual.cantidad) || 0}"></div>
<div><label>Part Number</label><input id="emPn" value="${trEscape(actual.pn || "NO APLICA")}"></div>
<div><label>Medida</label><input id="emMedida" placeholder="N/A" value="${trEscape(actual.medida || "")}"></div>
</div>

<label>Comentarios</label>
<input id="emCom" value="${trEscape(actual.comentarios || "")}">

<label class="em-chk"><input type="checkbox" id="emTodas" checked>
<span>Aplicar el cambio de <b>nombre, PN y medida</b> a <b>todas las cajas</b> donde está este material (${otrasCajas} ${otrasCajas === 1 ? "caja" : "cajas"}). La cantidad y los comentarios solo cambian en esta caja.</span></label>

<div class="em-btns">
<button type="button" id="emCancelar" style="background:#6b7280;">Cancelar</button>
<button type="button" id="emGuardar">Guardar cambios</button>
</div>
</div>`;

    document.body.appendChild(ov);

    const $ = id => ov.querySelector("#" + id);
    const inNombre = $("emNombre"), sug = $("emSug"), estado = $("emEstado");

    function norm(t){ return String(t || "").trim().replace(/\s+/g, " ").toUpperCase(); }

    function actualizarEstado(){
      const k = invClave(inNombre.value);
      if(!k){ estado.className = "em-estado nuevo"; estado.textContent = "Escribe un nombre"; return; }
      if(k === claveActual && norm(inNombre.value) === norm(actual.nombre)){
        estado.className = "em-estado igual"; estado.textContent = "Nombre actual"; return;
      }
      const existe = catalogo.find(m => invClave(m.nombre) === k && invClave(m.nombre) !== claveActual);
      if(existe){
        estado.className = "em-estado ok";
        estado.textContent = "✔ Coincide con un material ya registrado: se unificará con ese nombre";
      } else {
        estado.className = "em-estado nuevo";
        estado.textContent = "Nombre nuevo: se guardará como corrección del nombre";
      }
    }

    function pintarSugerencias(){
      const q = invClave(inNombre.value);
      const lista = catalogo
        .filter(m => invClave(m.nombre) !== claveActual)
        .filter(m => !q || invClave(m.nombre).includes(q) || String(m.pn || "").toUpperCase().includes(q))
        .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)))
        .slice(0, 8);

      if(!lista.length){ sug.style.display = "none"; sug.innerHTML = ""; return; }

      sug.innerHTML = "";
      lista.forEach(m => {
        const it = document.createElement("div");
        it.className = "em-sug";
        const pn = (m.pn && m.pn !== "NO APLICA") ? m.pn : "";
        it.innerHTML = `<span>${trEscape(m.nombre)}</span><small>${trEscape(pn)}</small>`;
        it.addEventListener("mousedown", ev => {
          ev.preventDefault();
          inNombre.value = String(m.nombre).toUpperCase();
          if(m.pn && m.pn !== "NO APLICA") $("emPn").value = String(m.pn).toUpperCase();
          if(m.medida) $("emMedida").value = String(m.medida).toUpperCase();
          sug.style.display = "none";
          actualizarEstado();
        });
        sug.appendChild(it);
      });
      sug.style.display = "block";
    }

    inNombre.addEventListener("input", () => { pintarSugerencias(); actualizarEstado(); });
    inNombre.addEventListener("focus", pintarSugerencias);
    inNombre.addEventListener("blur", () => setTimeout(() => { sug.style.display = "none"; }, 150));

    function cerrar(val){
      document.removeEventListener("keydown", onKey);
      ov.remove();
      resolve(val);
    }

    function onKey(e){ if(e.key === "Escape") cerrar(null); }
    document.addEventListener("keydown", onKey);

    $("emCancelar").onclick = () => cerrar(null);
    ov.addEventListener("mousedown", e => { if(e.target === ov) cerrar(null); });

    $("emGuardar").onclick = () => {
      const nombre = norm(inNombre.value);
      const cantidad = parseInt($("emCant").value);
      if(!nombre){ alert("El nombre no puede quedar vacío"); return; }
      if(isNaN(cantidad) || cantidad < 0){ alert("Cantidad inválida"); return; }
      cerrar({
        nombre,
        cantidad,
        pn: $("emPn").value,
        medida: $("emMedida").value,
        comentarios: $("emCom").value,
        todas: $("emTodas").checked
      });
    };

    inNombre.focus();
    inNombre.select();
  });
}

window.editarMaterial = async function(ubicacion, nombreMaterial){

  if(bloquearSiNoAdmin("Solo el administrador puede editar materiales del inventario.")) return;

  try{

    await loadCajas(true);

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(!cajaSnap.exists()){
      alert("La caja no existe");
      return;
    }

    const dataCaja = cajaSnap.data();
    let componentes = dataCaja.componentes || [];

    const idx = componentes.findIndex(c => String(c.nombre).toLowerCase() === String(nombreMaterial).toLowerCase());

    if(idx < 0){
      alert("Ese material ya no está en esta caja");
      return;
    }

    const actual = { ...componentes[idx] };

    const r = await modalEditarMaterial(actual, ubicacion);
    if(!r) return;

    const nombreViejo = String(actual.nombre);
    const nuevoNombre = r.nombre;
    const renombrar = nuevoNombre !== nombreViejo;

    const pnNuevo = (String(r.pn || "").trim() || "NO APLICA").toUpperCase();
    const medidaNueva = String(r.medida || "").trim().toUpperCase();
    const comNuevo = String(r.comentarios || "").toUpperCase();

    const pnCambio = pnNuevo !== String(actual.pn || "NO APLICA").toUpperCase();
    const medidaCambio = medidaNueva !== String(actual.medida || "").toUpperCase();

    const cambios = [];
    const cantAntes = Number(actual.cantidad) || 0;
    if(renombrar) cambios.push(`nombre "${nombreViejo}" → "${nuevoNombre}"`);
    if(r.cantidad !== cantAntes) cambios.push(`cantidad ${cantAntes} → ${r.cantidad}`);
    if(pnCambio) cambios.push(`PN "${actual.pn || ""}" → "${pnNuevo}"`);
    if(medidaCambio) cambios.push(`medida "${actual.medida || ""}" → "${medidaNueva}"`);
    if(comNuevo !== String(actual.comentarios || "").toUpperCase()) cambios.push("comentarios actualizados");

    if(!cambios.length){
      alert("No hiciste ningún cambio");
      return;
    }

    /* ---- esta caja ---- */
    const mergeCon = renombrar
      ? componentes.findIndex((c, i) => i !== idx && invClave(c.nombre) === invClave(nuevoNombre))
      : -1;

    if(mergeCon >= 0){
      componentes[mergeCon].cantidad = (Number(componentes[mergeCon].cantidad) || 0) + r.cantidad;
      componentes[mergeCon].nombre = nuevoNombre;
      if(pnNuevo !== "NO APLICA") componentes[mergeCon].pn = pnNuevo;
      if(medidaNueva) componentes[mergeCon].medida = medidaNueva;
      componentes[mergeCon].comentarios = comNuevo;
      componentes[mergeCon].responsable = getUser();
      componentes.splice(idx, 1);
      cambios.push(`unido al material "${nuevoNombre}" que ya estaba en la caja`);
    } else {
      componentes[idx].nombre = nuevoNombre;
      componentes[idx].cantidad = r.cantidad;
      componentes[idx].pn = pnNuevo;
      componentes[idx].medida = medidaNueva;
      componentes[idx].comentarios = comNuevo;
    }

    await updateDoc(cajaRef, { componentes });

    /* ---- demás cajas con el mismo material ---- */
    const otrasActualizadas = [];

    if(r.todas && (renombrar || pnCambio || medidaCambio)){

      const otras = cacheCajas.filter(c =>
        c.ubicacion !== ubicacion &&
        (c.componentes || []).some(x => invClave(x.nombre) === invClave(nombreViejo))
      );

      for(const c of otras){

        const ref = doc(db,"cajas",c.ubicacion);
        const sn = await getDoc(ref);
        if(!sn.exists()) continue;

        let comps = sn.data().componentes || [];
        const i = comps.findIndex(x => invClave(x.nombre) === invClave(nombreViejo));
        if(i < 0) continue;

        const m = renombrar
          ? comps.findIndex((x, j) => j !== i && invClave(x.nombre) === invClave(nuevoNombre))
          : -1;

        if(m >= 0){
          comps[m].cantidad = (Number(comps[m].cantidad) || 0) + (Number(comps[i].cantidad) || 0);
          comps[m].nombre = nuevoNombre;
          if(pnCambio) comps[m].pn = pnNuevo;
          if(medidaCambio) comps[m].medida = medidaNueva;
          comps.splice(i, 1);
        } else {
          if(renombrar) comps[i].nombre = nuevoNombre;
          if(pnCambio) comps[i].pn = pnNuevo;
          if(medidaCambio) comps[i].medida = medidaNueva;
        }

        await updateDoc(ref, { componentes: comps });
        otrasActualizadas.push(c);
      }
    }

    /* ---- etiquetas: el nombre cambió, la etiqueta física ya no coincide ---- */
    if(renombrar){
      await etqRenombrar(dataCaja.caja || ubicacion.split("-").pop(), nombreViejo, nuevoNombre);
      for(const c of otrasActualizadas){
        await etqRenombrar(c.caja || String(c.ubicacion).split("-").pop(), nombreViejo, nuevoNombre);
      }
    }

    /* ---- historial ---- */
    const delta = r.cantidad - cantAntes;

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "ACTUALIZACION",
      ubicacion,
      nombre: nuevoNombre,
      cantidad: r.cantidad,
      responsable: getUser(),
      comentarios: `Editado por administrador (${cambios.join("; ")})`,
      delta,
      sinFila: delta === 0
    });

    for(const c of otrasActualizadas){
      await addHist({
        ts: Date.now(),
        sid: SESION_ID,
        fecha: new Date().toLocaleString(),
        accion: "ACTUALIZACION",
        ubicacion: c.ubicacion,
        nombre: nuevoNombre,
        cantidad: 0,
        responsable: getUser(),
        comentarios: `Editado por administrador (${[renombrar ? `nombre "${nombreViejo}" → "${nuevoNombre}"` : "", pnCambio ? `PN → "${pnNuevo}"` : "", medidaCambio ? `medida → "${medidaNueva}"` : ""].filter(Boolean).join("; ")})`,
        sinFila: true
      });
    }

    await loadCajas(true);
    if(typeof window.showStock === "function") window.showStock(true);
    if(typeof window.renderRacksPage === "function") window.renderRacksPage();

    alert(otrasActualizadas.length
      ? `Material actualizado en esta caja y en ${otrasActualizadas.length} caja(s) más`
      : "Material actualizado");

  }catch(e){
    console.error(e);
    alert("Error editando material");
  }

};

/* Catálogo único de materiales (nombre + PN) usado por el autocompletado
   del formulario de Entrada y por las cajas del visor 3D */
window.getMaterialesCatalogo = function(){
  const vistos = new Map();
  cacheCajas.forEach(c=>{
    (c.componentes||[]).forEach(comp=>{
      if(!comp || !comp.nombre) return;
      const key = String(comp.nombre).toLowerCase().trim();
      const actual = vistos.get(key);
      const tienePn = comp.pn && comp.pn !== "NO APLICA";
      if(!actual || (tienePn && (!actual.pn || actual.pn === "NO APLICA"))){
        vistos.set(key, { nombre: comp.nombre, pn: comp.pn || "NO APLICA", medida: comp.medida || (actual && actual.medida) || "" });
      } else if(!actual.medida && comp.medida){
        actual.medida = comp.medida;
      }
    });
  });
  return Array.from(vistos.values());
};

/* =====================
CATEGORÍA DE MATERIALES — clasificar, listar y filtrar
===================== */

window.setCategoriaMaterial = async function(ubicacion, nombreMaterial, categoria){

  categoria = String(categoria || "");

  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);
    if(!cajaSnap.exists()){ alert("La caja ya no existe"); return false; }

    let componentes = cajaSnap.data().componentes || [];
    const idx = componentes.findIndex(c => String(c.nombre).toLowerCase() === String(nombreMaterial).toLowerCase());
    if(idx < 0){ alert("Ese material ya no está en esa caja"); return false; }

    componentes[idx].categoria = categoria;
    await updateDoc(cajaRef, { componentes });

    await loadCajas(true);
    if(typeof window.showStock === "function") await window.showStock(true);

    return true;

  }catch(e){
    console.error(e);
    alert("Error guardando la categoría");
    return false;
  }

};

/* Lista todas las ocurrencias de material (una fila por material por caja),
   filtrando opcionalmente por texto de búsqueda y/o categoría exacta.
   Usada por la sección "Categoría de materiales". */
window.listarOcurrenciasPorCategoria = async function(query, categoria){

  await loadCajas();

  query = String(query || "").toLowerCase().trim();
  categoria = String(categoria || "");

  const resultados = [];

  cacheCajas.forEach(c=>{
    (c.componentes||[]).forEach(comp=>{
      const nombre = String(comp.nombre || "");
      const pn = String(comp.pn || "");
      const cat = String(comp.categoria || "");

      if(categoria && categoria !== "__sin__" && cat !== categoria) return;
      if(categoria === "__sin__" && cat) return;

      if(query){
        const matchTexto =
          nombre.toLowerCase().includes(query) ||
          (pn && pn.toLowerCase() !== "no aplica" && pn.toLowerCase().includes(query)) ||
          String(c.ubicacion || "").toLowerCase().includes(query) ||
          cat.toLowerCase().includes(query);
        if(!matchTexto) return;
      }

      resultados.push({
        ubicacion: c.ubicacion, rack: c.rack, nivel: c.nivel, slot: c.slot, caja: c.caja || c.ubicacion,
        nombre: comp.nombre, pn: comp.pn || "NO APLICA", cantidad: comp.cantidad || 0,
        categoria: cat
      });
    });
  });

  resultados.sort((a,b) => String(a.nombre).localeCompare(String(b.nombre)));

  return resultados;
};

/* =====================================================
ENTRADAS / SALIDAS RÁPIDAS DESDE EL VISOR 3D
Usan exactamente la misma lógica y el mismo historial
que las páginas de Entrada y Salida.
===================================================== */

window.entradaRapida = async function(ubicacion, nombre, pn, cantidad, comentarios, categoria, medida){

  nombre = String(nombre || "").trim().toUpperCase();
  pn = String(pn || "").trim().toUpperCase();
  cantidad = parseInt(cantidad);
  comentarios = String(comentarios || "NO APLICA").toUpperCase();
  categoria = categoria || "";
  medida = String(medida || "").trim().toUpperCase();

  if(!ubicacion || !nombre || isNaN(cantidad) || cantidad <= 0){
    alert("Datos inválidos");
    return false;
  }

  // Si no se especificó PN, se busca coincidencia con un material ya
  // existente en cualquier caja del almacén para reconocerlo como el
  // mismo material (mismo nombre) y heredar su número de parte.
  if(!pn){
    const catalogo = window.getMaterialesCatalogo();
    const match = catalogo.find(m => m.nombre.toLowerCase() === nombre.toLowerCase());
    pn = (match && match.pn && match.pn !== "NO APLICA") ? String(match.pn).toUpperCase() : "NO APLICA";
  }
  if(!medida){
    const mm = window.getMaterialesCatalogo().find(m => String(m.nombre).toLowerCase() === nombre.toLowerCase());
    medida = (mm && mm.medida) ? String(mm.medida).toUpperCase() : "";
  }

  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(!cajaSnap.exists()){
      alert("Esa caja ya no existe.");
      return false;
    }

    let componentes = cajaSnap.data().componentes || [];
    const idx = componentes.findIndex(c => String(c.nombre).toLowerCase() === nombre.toLowerCase());

    if(idx >= 0){
      componentes[idx].nombre = nombre;
      componentes[idx].cantidad = (componentes[idx].cantidad || 0) + cantidad;
      componentes[idx].pn = (pn !== "NO APLICA") ? pn : componentes[idx].pn;
      componentes[idx].comentarios = comentarios;
      componentes[idx].responsable = getUser();
      if(categoria) componentes[idx].categoria = categoria;
      if(medida) componentes[idx].medida = medida;
    } else {
      componentes.push({ nombre, pn, cantidad, comentarios, responsable: getUser(), categoria, medida });
    }

    await updateDoc(cajaRef, { componentes });

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "ENTRADA",
      ubicacion,
      nombre,
      cantidad,
      responsable: getUser(),
      comentarios
    });

    await loadCajas(true);
    if(typeof window.showStock === "function") await window.showStock(true);

    return true;

  }catch(e){
    console.error(e);
    alert("Error registrando entrada");
    return false;
  }

};

window.salidaRapida = async function(ubicacion, nombre, cantidad, comentarios){

  nombre = String(nombre || "").trim();
  cantidad = parseInt(cantidad);
  comentarios = comentarios || "NO APLICA";

  if(!ubicacion || !nombre || isNaN(cantidad) || cantidad <= 0){
    alert("Datos inválidos");
    return false;
  }

  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(!cajaSnap.exists()){
      alert("La caja no existe");
      return false;
    }

    let componentes = cajaSnap.data().componentes || [];
    const idx = componentes.findIndex(c => String(c.nombre).toLowerCase() === nombre.toLowerCase());

    if(idx < 0){
      alert("Ese componente ya no está en esa caja");
      return false;
    }

    if((componentes[idx].cantidad || 0) < cantidad){
      alert("Sin stock suficiente. Disponible: " + componentes[idx].cantidad);
      return false;
    }

    componentes[idx].cantidad -= cantidad;
    if(componentes[idx].cantidad <= 0) componentes.splice(idx,1);

    await updateDoc(cajaRef, { componentes });

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "SALIDA",
      ubicacion,
      nombre,
      cantidad,
      responsable: getUser(),
      comentarios
    });

    await loadCajas(true);
    if(typeof window.showStock === "function") await window.showStock(true);

    return true;

  }catch(e){
    console.error(e);
    alert("Error registrando salida");
    return false;
  }

};

/* STATUS MANUAL DE UNA CAJA (poco contenido / medio / llena) */
window.setEstadoCaja = async function(ubicacion, estado){

  const validos = ["vacia","bajo","medio","lleno"];
  estado = String(estado || "").toLowerCase();

  if(!ubicacion || !validos.includes(estado)){
    alert("Status inválido");
    return false;
  }

  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(!cajaSnap.exists()){
      alert("La caja no existe");
      return false;
    }

    await updateDoc(cajaRef, { estado });
    await loadCajas(true);

    return true;

  }catch(e){
    console.error(e);
    alert("Error actualizando el status de la caja");
    return false;
  }

};

/* TAMAÑO FÍSICO DE UNA CAJA (chica / mediana / grande) — independiente del status */
window.setTamanoCaja = async function(ubicacion, tamano){

  const validos = ["chica","mediana","grande"];
  tamano = String(tamano || "").toLowerCase();

  if(!ubicacion || !validos.includes(tamano)){
    alert("Tamaño inválido");
    return false;
  }

  try{

    const cajaRef = doc(db,"cajas",ubicacion);
    const cajaSnap = await getDoc(cajaRef);

    if(!cajaSnap.exists()){
      alert("La caja no existe");
      return false;
    }

    await updateDoc(cajaRef, { tamano });
    await loadCajas(true);

    return true;

  }catch(e){
    console.error(e);
    alert("Error actualizando el tamaño de la caja");
    return false;
  }

};

/* datos en vivo para el visor 3D */
window.getDatosAlmacen = function(){
  return { racks: cacheRacks, cajas: cacheCajas };
};

/* =====================
   MATERIAL DE MIGRACIÓN — acomodo de cajas pendientes
   ===================== */

/* Lista de cajas pendientes de acomodar (ordenadas por número de caja). */
window.getCajasPendientes = function(){
  return cacheCajas
    .filter(esCajaPendiente)
    .sort((a,b) => String(a.caja || a.ubicacion).localeCompare(String(b.caja || b.ubicacion), undefined, { numeric:true }));
};

/* Consulta un número de caja y dice en qué situación está:
     "pendiente"  → es de migración y falta acomodarla (devuelve su contenido)
     "acomodada"  → era de migración y ya está en un rack
     "nueva"      → es material nuevo (no aplica el acomodo)
     "noexiste"   → no hay ninguna caja con ese número */
window.consultarCajaMigracion = function(numero){

  const n = normCaja(numero);
  if(!n) return { estado:"vacio" };

  const coincidencias = cacheCajas.filter(c => normCaja(c.caja || "") === n);
  if(coincidencias.length === 0) return { estado:"noexiste", numero:n };

  const pend = coincidencias.find(esCajaPendiente);
  if(pend){
    const comps = (pend.componentes || []).map(x => ({
      nombre: x.nombre, pn: x.pn, cantidad: Number(x.cantidad) || 0, categoria: x.categoria || ""
    }));
    return {
      estado:"pendiente", numero:n, ubicacionActual: pend.ubicacion, caja: pend.caja || n,
      componentes: comps,
      total: comps.reduce((t,x) => t + x.cantidad, 0)
    };
  }

  const c = coincidencias[0];
  /* si no es pendiente, ya está en su posición real */
  return { estado:"acomodada", numero:n, ubicacion:c.ubicacion };
};

/* Asigna una caja de migración a su posición real (rack / nivel / slot).
   Crea la caja en la nueva posición con TODO su contenido y datos (estado,
   tamaño, categorías...), la marca como acomodada y borra el registro
   pendiente — todo en una sola operación atómica. Desde ese momento
   desaparece del área de pendientes y aparece dentro del rack. */
window.acomodarCajaMigrada = async function(ubicacionActual, rack, nivel, slot){

  if(!ubicacionActual || !rack || !nivel || !slot){
    alert("Falta la posición de destino (rack, nivel y slot)");
    return false;
  }

  try{

    await loadRacks(true);
    const rackInfo = cacheRacks.find(r => r.nombre === rack);
    if(!rackInfo || rackInfo.status !== "active"){
      alert(`El rack ${rack} no existe o está inactivo`);
      return false;
    }
    if(Number(nivel) < 1 || Number(nivel) > Number(rackInfo.niveles) ||
       Number(slot)  < 1 || Number(slot)  > Number(rackInfo.slots)){
      alert("Esa posición no existe en el rack");
      return false;
    }

    const origenRef = doc(db,"cajas",ubicacionActual);
    const origenSnap = await getDoc(origenRef);

    if(!origenSnap.exists() || !esCajaPendiente(origenSnap.data())){
      alert("Esta caja ya fue acomodada (o ya no está pendiente). Se actualizará la vista.");
      await loadCajas(true);
      if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
      return false;
    }

    const datos = origenSnap.data();
    const cajaId = normCaja(datos.caja || datos.ubicacion);
    const ubicacionNueva = buildUbicacion(rack, nivel, slot, cajaId);

    const destinoRef = doc(db,"cajas",ubicacionNueva);

    if(ubicacionNueva !== ubicacionActual){
      const destinoSnap = await getDoc(destinoRef);
      if(destinoSnap.exists()){
        alert(`Ya existe un registro en ${ubicacionNueva}`);
        return false;
      }
    }

    const nuevaCaja = {
      ...datos,
      rack, nivel: parseInt(nivel), slot: parseInt(slot),
      caja: cajaId, ubicacion: ubicacionNueva,
      componentes: datos.componentes || [],
      migracion: true,
      acomodada: true,
      acomodo2: true,
      acomodadaPor: getUser(),
      acomodadaEn: Date.now()
    };

    const lote = writeBatch(db);
    lote.set(destinoRef, nuevaCaja);                         // si el id no cambia, solo se actualiza
    if(ubicacionNueva !== ubicacionActual) lote.delete(origenRef);
    await lote.commit();

    const totalPiezas = (datos.componentes || []).reduce((t,x) => t + (Number(x.cantidad)||0), 0);

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "ACOMODO CAJA",
      ubicacion: `CAJA ${cajaId} (PENDIENTE) → ${ubicacionNueva}`,
      nombre: "Caja de migración",
      cantidad: totalPiezas,
      responsable: getUser(),
      comentarios: "ACOMODO DE MATERIAL DE MIGRACION",
      sinFila: true
    });

    await loadCajas(true);
    if(typeof window.showStock === "function") await window.showStock(true);
    if(typeof window.renderRacksPage === "function") await window.renderRacksPage();

    return ubicacionNueva;

  }catch(e){
    console.error(e);
    alert("Error acomodando la caja");
    return false;
  }

};

/* =====================================================
   ACTUALIZACIÓN DE MIGRACIÓN (solo administrador)
   - Importar las cajas del Excel como PENDIENTES de acomodar
   - Nombre oficial de los loopbacks
   Todo se PREVISUALIZA y se puede editar antes de aplicar, y se puede REVERTIR.
   ===================================================== */

const CAJAS_EXCEL = [{"caja":"132","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"133","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"134","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"135","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"136","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"137","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"138","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"139","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"140","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"141","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"142","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"143","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"144","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"145","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"146","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"147","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"148","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"149","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"150","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":48,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"151","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"152","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"153","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"154","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"155","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"156","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"157","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"158","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":28,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"159","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":29,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"160","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"161","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"162","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":30,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"163","componentes":[{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":50,"proveedor":"Amphenol (Xiamen) High Speed Cable"}],"nota":""},{"caja":"164","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"TEMP-S000239598","cantidad":24,"proveedor":""}],"nota":""},{"caja":"165","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"TEMP-S000239598","cantidad":15,"proveedor":""}],"nota":""},{"caja":"166","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":23,"proveedor":""}],"nota":""},{"caja":"167","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":24,"proveedor":""}],"nota":""},{"caja":"168","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":24,"proveedor":""}],"nota":""},{"caja":"169","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":24,"proveedor":""}],"nota":""},{"caja":"170","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":30,"proveedor":""}],"nota":""},{"caja":"171","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":30,"proveedor":""}],"nota":""},{"caja":"172","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":29,"proveedor":""}],"nota":""},{"caja":"173","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":11,"proveedor":""},{"nombre":"NVIDIA 1600 Gbps 0.5 m","pn":"980-9IAL2-00X00A","cantidad":12,"proveedor":""}],"nota":"VIENEN 2 CABLES DIFERENTES EN LA MISMA CAJA"},{"caja":"174","componentes":[{"nombre":"NVIDIA 1600 Gbps 1.1 m","pn":"980-9IAL2-00X01B","cantidad":30,"proveedor":""}],"nota":""}];

function excelFaltantes(){
  const existentes = new Set(cacheCajas.map(c => normCaja(c.caja || "")));
  return CAJAS_EXCEL.filter(x => !existentes.has(normCaja(x.caja)));
}

/* loopbacks cuyo nombre guardado no es el oficial */
function lbPorRenombrar(){
  const items = [];
  cacheCajas.forEach(c => (c.componentes || []).forEach(comp => {
    if(!comp || comp.nombreOriginal || (comp.fusionados && comp.fusionados.length)) return;
    const canon = nombreCanonLoopback(comp.nombre, comp.pn);
    if(canon && lbTxt(comp.nombre) !== lbTxt(canon)){
      items.push({ ubic: c.ubicacion, caja: c.caja || c.ubicacion, actual: String(comp.nombre ?? ""), nuevo: canon,
                   pn: comp.pn || "", cantidad: Number(comp.cantidad) || 0, incluir: true });
    }
  }));
  return items;
}

/* cosas que se pueden revertir */
function cajasImportadas(){ return cacheCajas.filter(c => c.importadaExcel === true); }
function lbRevertibles(){
  const items = [];
  cacheCajas.forEach(c => (c.componentes || []).forEach(comp => {
    if(comp && (comp.nombreOriginal || (comp.fusionados && comp.fusionados.length))){
      items.push({ ubic: c.ubicacion, caja: c.caja || c.ubicacion, actual: comp.nombre, comp });
    }
  }));
  return items;
}

window.getResumenMigracion = function(){
  return {
    cajasPorImportar: excelFaltantes().length,
    cajasConLoopbackPorRenombrar: new Set(lbPorRenombrar().map(i => i.ubic)).size,
    importadas: cajasImportadas().length,
    renombradosRevertibles: lbRevertibles().length,
    loopbacksEnCajas: lbFilasNombres().length
  };
};

/* une componentes con el mismo nombre guardando de dónde vino cada uno (para poder revertir) */
function fusionarConRegistro(comps){
  const reg = c => ({ nombre: c.nombreOriginal || c.nombre, pn: c.pn || "", cantidad: Number(c.cantidad) || 0, comentarios: c.comentarios || "" });
  const salida = [];
  (comps || []).forEach(c => {
    const k = lbTxt(c && c.nombre);
    const ya = k ? salida.find(x => lbTxt(x.nombre) === k) : null;
    if(!ya){ salida.push({ ...c }); return; }
    if(!ya.fusionados) ya.fusionados = [reg(ya)];
    ya.fusionados.push(reg(c));
    ya.cantidad = (Number(ya.cantidad) || 0) + (Number(c.cantidad) || 0);
    if((!ya.pn || ya.pn === "NO APLICA") && c.pn) ya.pn = c.pn;
  });
  return salida;
}

function planEstilos(){
  lcEstilos();
  if(document.getElementById("planEstilos")) return;
  const st = document.createElement("style");
  st.id = "planEstilos";
  st.textContent = `
.pl-box{ width:min(1040px,100%) !important; }
.pl-scroll{ max-height:56vh; overflow:auto; border:1px solid #e1e5ea; border-radius:8px; padding:4px 10px 10px; margin-top:8px; }
.pl-caja{ border:1px solid #e1e5ea; border-radius:8px; padding:8px 10px; margin-top:10px; background:#fff; }
.pl-caja.off{ opacity:.45; }
.pl-head{ display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
.pl-head input[type=text]{ width:90px; }
.pl-tabla{ width:100%; border-collapse:collapse; margin-top:6px; }
.pl-tabla td, .pl-tabla th{ padding:4px 5px; font-size:13px; text-align:left; vertical-align:middle; }
.pl-tabla th{ font-size:11px; color:#6b7280; text-transform:uppercase; }
.pl-tabla input[type=text], .pl-tabla input[type=number]{ width:100%; padding:6px 8px; }
.pl-aviso{ font-size:12px; color:#b45309; font-weight:600; }
.pl-ok{ font-size:12px; color:#1f9d55; font-weight:600; }
.pl-h5{ margin:14px 0 0; font-size:14px; }
`;
  document.head.appendChild(st);
}

function plCerrar(){ document.getElementById("plOverlay")?.remove(); }

function plAbrirModal(titulo, sub, htmlCuerpo, textoAplicar, alAplicar){
  planEstilos();
  plCerrar();
  const ov = document.createElement("div");
  ov.className = "em-overlay"; ov.id = "plOverlay";
  ov.innerHTML = `<div class="em-box pl-box"><h3>${titulo}</h3><p class="em-sub">${sub}</p>
    <div class="pl-scroll" id="plCuerpo">${htmlCuerpo}</div>
    <div class="em-btns"><button type="button" id="plCancelar" style="background:#e5e7eb;color:#111;">Cancelar</button>
    <button type="button" id="plAplicar">${textoAplicar}</button></div></div>`;
  document.body.appendChild(ov);
  ov.addEventListener("mousedown", e => { if(e.target === ov) plCerrar(); });
  document.getElementById("plCancelar").onclick = plCerrar;
  document.getElementById("plAplicar").onclick = alAplicar;
  return ov;
}

/* ---------- 1) ACTUALIZAR: previsualizar, editar y aplicar ---------- */

window.aplicarActualizacionMigracion = async function(){

  if(bloquearSiNoAdmin("Solo el administrador puede aplicar esta actualización.")) return false;
  await loadCajas(true);

  const existentes = new Set(cacheCajas.map(c => normCaja(c.caja || "")));
  const planCajas = excelFaltantes().map(x => ({
    incluir: true, caja: normCaja(x.caja),
    comps: x.componentes.map(k => ({
      nombre: nombreCanonLoopback(k.nombre, k.pn) || k.nombre, pn: k.pn || "", cantidad: k.cantidad,
      comentarios: [k.proveedor ? String(k.proveedor).toUpperCase() : "", x.nota ? String(x.nota).toUpperCase() : ""].filter(Boolean).join(" · ")
    }))
  }));
  const yaEstaban = CAJAS_EXCEL.length - planCajas.length;
  const planLB = lbPorRenombrar();

  if(!planCajas.length && !planLB.length){
    alert("No hay nada por actualizar: las cajas del Excel ya están y todos los loopbacks ya tienen el nombre oficial.");
    return true;
  }

  const pintar = () => {
    let h = `<h4 class="pl-h5">A) Cajas del Excel que se agregarían como PENDIENTES de acomodar (${planCajas.filter(c => c.incluir).length} de ${planCajas.length})</h4>` +
      (yaEstaban ? `<div class="pl-aviso">${yaEstaban} cajas del Excel ya existen en el sistema y no se tocan.</div>` : "") +
      (planCajas.length ? "" : `<div class="pl-ok">No hay cajas por importar.</div>`);
    planCajas.forEach((b,bi) => {
      h += `<div class="pl-caja ${b.incluir ? "" : "off"}"><div class="pl-head">
        <label style="display:flex;gap:6px;align-items:center;margin:0;"><input type="checkbox" data-pc="inc" data-b="${bi}" ${b.incluir ? "checked" : ""}> Incluir</label>
        <b>Caja</b><input type="text" data-pc="caja" data-b="${bi}" value="${trEscape(b.caja)}">
        <span class="pl-aviso" id="plAv${bi}"></span></div>
        <table class="pl-tabla"><thead><tr><th style="width:34%">Material</th><th style="width:22%">PN</th><th style="width:10%">Cant.</th><th>Comentarios</th><th></th></tr></thead><tbody>` +
        b.comps.map((k,ki) => `<tr>
          <td><input type="text" data-pc="nombre" data-b="${bi}" data-k="${ki}" value="${trEscape(k.nombre)}"></td>
          <td><input type="text" data-pc="pn" data-b="${bi}" data-k="${ki}" value="${trEscape(k.pn)}"></td>
          <td><input type="number" min="1" data-pc="cantidad" data-b="${bi}" data-k="${ki}" value="${k.cantidad}"></td>
          <td><input type="text" data-pc="comentarios" data-b="${bi}" data-k="${ki}" value="${trEscape(k.comentarios)}"></td>
          <td><button type="button" class="btn-danger lc-btn" data-pc="quitar" data-b="${bi}" data-k="${ki}" title="Quitar este material">✕</button></td></tr>`).join("") +
        `</tbody></table></div>`;
    });
    h += `<h4 class="pl-h5">B) Loopbacks que cambiarían de nombre (${planLB.filter(i => i.incluir).length} de ${planLB.length})</h4>` +
      (planLB.length ? `<table class="pl-tabla"><thead><tr><th></th><th>Caja</th><th>Nombre actual</th><th>Nombre nuevo (editable)</th><th>Cant.</th></tr></thead><tbody>` +
        planLB.map((i,ii) => `<tr><td><input type="checkbox" data-pl="inc" data-i="${ii}" ${i.incluir ? "checked" : ""}></td>
          <td><b>${trEscape(i.caja)}</b></td><td>${trEscape(i.actual)}</td>
          <td><input type="text" data-pl="nuevo" data-i="${ii}" value="${trEscape(i.nuevo)}"></td><td>${i.cantidad}</td></tr>`).join("") + `</tbody></table>`
        : `<div class="pl-ok">Todos los loopbacks ya tienen el nombre oficial.</div>`);
    document.getElementById("plCuerpo").innerHTML = h;
  };

  const ov = plAbrirModal("Previsualizar actualización",
    "Revisa lo que se va a cambiar. Puedes editar números de caja, materiales, PN, cantidades y nombres, o desmarcar lo que no quieras. No se guarda nada hasta pulsar “Aplicar”.",
    "", "Aplicar actualización", async () => {

      const errores = [];
      const usados = new Set();
      const cajasOk = planCajas.filter(b => b.incluir);
      cajasOk.forEach(b => {
        const n = normCaja(b.caja);
        if(!n) errores.push("Hay una caja sin número.");
        else if(existentes.has(n)) errores.push(`La caja ${n} ya existe en el sistema.`);
        else if(usados.has(n)) errores.push(`La caja ${n} está repetida en la actualización.`);
        usados.add(n);
        if(!b.comps.length) errores.push(`La caja ${n} no tiene materiales (desmárcala o agrégale material).`);
        b.comps.forEach(k => {
          if(!String(k.nombre).trim()) errores.push(`Caja ${n}: hay un material sin nombre.`);
          if(!(parseInt(k.cantidad) > 0)) errores.push(`Caja ${n}: cantidad inválida en ${k.nombre || "un material"}.`);
        });
      });
      planLB.filter(i => i.incluir).forEach(i => { if(!String(i.nuevo).trim()) errores.push(`Loopback de la caja ${i.caja}: falta el nombre nuevo.`); });
      if(errores.length){ alert("Corrige esto antes de aplicar:\n\n• " + errores.slice(0,12).join("\n• ")); return; }

      const lbOk = planLB.filter(i => i.incluir);
      if(!cajasOk.length && !lbOk.length){ alert("No hay nada seleccionado."); return; }
      if(!confirm(`Se agregarán ${cajasOk.length} cajas pendientes y se renombrarán ${lbOk.length} materiales. ¿Aplicar?`)) return;

      const btn = document.getElementById("plAplicar"); btn.disabled = true;
      try{

        /* renombres */
        const porCaja = new Map();
        lbOk.forEach(i => { if(!porCaja.has(i.ubic)) porCaja.set(i.ubic, []); porCaja.get(i.ubic).push(i); });
        let lote = writeBatch(db), n = 0;
        for(const [ubic, items] of porCaja){
          const snap = await getDoc(doc(db,"cajas", ubic));
          if(!snap.exists()) continue;
          let comps = (snap.data().componentes || []).map(x => ({ ...x }));
          const usadosIdx = new Set();
          items.forEach(it => {
            const idx = comps.findIndex((x,ix) => !usadosIdx.has(ix) && lbTxt(x.nombre) === lbTxt(it.actual));
            if(idx < 0) return;
            usadosIdx.add(idx);
            comps[idx] = { ...comps[idx], nombreOriginal: comps[idx].nombreOriginal || comps[idx].nombre, nombre: String(it.nuevo).trim() };
          });
          lote.update(doc(db,"cajas", ubic), { componentes: fusionarConRegistro(comps) });
          if(++n % 400 === 0){ await lote.commit(); lote = writeBatch(db); }
        }
        await lote.commit();

        /* cajas del Excel */
        let piezas = 0;
        lote = writeBatch(db); n = 0;
        for(const b of cajasOk){
          const caja = normCaja(b.caja);
          const ubicacion = buildUbicacion("PEND", 1, 1, caja);
          const comps = b.comps.map(k => ({
            nombre: String(k.nombre).trim(), pn: String(k.pn).trim() || "NO APLICA", cantidad: parseInt(k.cantidad),
            comentarios: String(k.comentarios).trim() || "NO APLICA", responsable: getUser(), categoria: "", medida: ""
          }));
          const tot = comps.reduce((t,x) => t + x.cantidad, 0);
          piezas += tot;
          lote.set(doc(db,"cajas", ubicacion), {
            rack: "PEND", nivel: 1, slot: 1, caja, ubicacion, componentes: comps,
            migracion: true, importadaExcel: true, importPiezas: tot
          });
          if(++n % 400 === 0){ await lote.commit(); lote = writeBatch(db); }
        }
        await lote.commit();

        if(cajasOk.length) await addHist({ ts: Date.now(), sid: SESION_ID, fecha: new Date().toLocaleString(), accion: "ENTRADA",
          ubicacion: `IMPORTACION EXCEL · ${cajasOk.length} CAJAS PENDIENTES DE ACOMODAR`, nombre: "CAJAS DEL EXCEL (LOOPBACKS)",
          cantidad: piezas, responsable: getUser(), comentarios: "IMPORTACION DE CAJAS DESDE EXCEL", sinFila: true });
        if(lbOk.length) await addHist({ ts: Date.now(), sid: SESION_ID, fecha: new Date().toLocaleString(), accion: "ACTUALIZACION",
          ubicacion: `${porCaja.size} CAJAS`, nombre: "LOOPBACKS → NVIDIA 1600 Gbps", cantidad: 0,
          responsable: getUser(), comentarios: "NOMBRE OFICIAL DE LOOPBACKS", sinFila: true });

        plCerrar();
        await loadCajas(true);
        if(typeof window.showStock === "function") await window.showStock(true);
        if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
        alert("Actualización aplicada. Si algo no te convence, puedes usar “Revertir actualización”.");

      }catch(e){
        console.error(e);
        alert("Error aplicando la actualización: " + (e && e.message ? e.message : e));
        btn.disabled = false;
      }
    });

  pintar();

  /* edición en vivo del plan */
  const cuerpo = document.getElementById("plCuerpo");
  cuerpo.addEventListener("input", e => {
    const t = e.target, pc = t.dataset.pc, pl = t.dataset.pl;
    if(pc){
      const b = planCajas[Number(t.dataset.b)]; if(!b) return;
      if(pc === "caja"){
        b.caja = t.value;
        const n = normCaja(t.value), av = document.getElementById("plAv" + t.dataset.b);
        if(av) av.textContent = (n && existentes.has(n)) ? "Ya existe esa caja" : "";
      } else {
        const k = b.comps[Number(t.dataset.k)]; if(!k) return;
        k[pc] = t.value;
      }
    } else if(pl === "nuevo"){
      planLB[Number(t.dataset.i)].nuevo = t.value;
    }
  });
  cuerpo.addEventListener("change", e => {
    const t = e.target;
    if(t.dataset.pc === "inc"){ planCajas[Number(t.dataset.b)].incluir = t.checked; pintar(); }
    if(t.dataset.pl === "inc"){ planLB[Number(t.dataset.i)].incluir = t.checked; pintar(); }
  });
  cuerpo.addEventListener("click", e => {
    const t = e.target.closest("button[data-pc=quitar]");
    if(!t) return;
    planCajas[Number(t.dataset.b)].comps.splice(Number(t.dataset.k), 1);
    pintar();
  });
  return true;
};

/* ---------- 2) REVERTIR: previsualizar y confirmar ---------- */

window.revertirActualizacionMigracion = async function(){

  if(bloquearSiNoAdmin("Solo el administrador puede revertir la actualización.")) return false;
  await loadCajas(true);

  const cajas = cajasImportadas().map(c => {
    const tot = (c.componentes || []).reduce((t,x) => t + (Number(x.cantidad)||0), 0);
    const pend = esCajaPendiente(c);
    const cambio = typeof c.importPiezas === "number" && tot !== c.importPiezas;
    return { c, tot, pend, cambio, incluir: pend && !cambio };
  });
  const renombres = lbRevertibles().map(r => ({ ...r, incluir: true }));

  /* loopbacks que ya tienen el nombre oficial pero sin registro de cómo se llamaban
     (p. ej. renombrados con la versión anterior): el administrador escribe el nombre anterior */
  const idsImportadas = new Set(cajasImportadas().map(c => c.ubicacion));
  const manuales = [];
  const sugC = await lbSugerencias();
  cacheCajas.forEach(c => {
    if(idsImportadas.has(c.ubicacion)) return;
    (c.componentes || []).forEach(comp => {
      if(!comp || comp.nombreOriginal || (comp.fusionados && comp.fusionados.length)) return;
      const canon = nombreCanonLoopback(comp.nombre, comp.pn);
      if(canon){
        const sg = sugC(c, comp);
        manuales.push({ ubic: c.ubicacion, caja: c.caja || c.ubicacion, actual: comp.nombre, pn: comp.pn || "",
                        cantidad: Number(comp.cantidad) || 0, tipo: canon === LB_NOMBRE_11 ? "11" : "05",
                        anterior: sg ? sg.nombre : "", fuente: sg ? sg.fuente : "", incluir: !!(sg && sg.nombre) });
      }
    });
  });
  const bulk = { "11": "", "05": "" };

  if(!cajas.length && !renombres.length && !manuales.length){
    alert("No hay nada que revertir: no hay cajas importadas del Excel ni loopbacks renombrados con esta herramienta.");
    return false;
  }

  const textoOriginales = r => r.comp.fusionados && r.comp.fusionados.length
    ? r.comp.fusionados.map(f => `${f.nombre} × ${f.cantidad}`).join(" + ")
    : String(r.comp.nombreOriginal);

  const pintar = () => {
    let h = `<h4 class="pl-h5">A) Cajas importadas del Excel que se BORRARÍAN (${cajas.filter(x => x.incluir).length} de ${cajas.length})</h4>` +
      (cajas.length ? `<table class="pl-tabla"><thead><tr><th></th><th>Caja</th><th>Situación</th><th>Contenido</th></tr></thead><tbody>` +
        cajas.map((x,i) => `<tr><td><input type="checkbox" data-rc="${i}" ${x.incluir ? "checked" : ""}></td><td><b>${trEscape(x.c.caja)}</b></td>
          <td>${x.pend ? `<span class="pl-ok">Pendiente de acomodar</span>` : `<span class="pl-aviso">Ya acomodada en ${trEscape(x.c.ubicacion)}</span>`}${x.cambio ? `<br><span class="pl-aviso">Su cantidad cambió (${x.tot} pzs vs ${x.c.importPiezas} importadas)</span>` : ""}</td>
          <td>${(x.c.componentes||[]).map(k => `${trEscape(k.nombre)} × ${Number(k.cantidad)||0}`).join("<br>") || "vacía"}</td></tr>`).join("") + `</tbody></table>`
        : `<div class="pl-ok">No hay cajas importadas.</div>`);
    h += `<h4 class="pl-h5">B) Loopbacks que regresarían a su nombre anterior (${renombres.filter(x => x.incluir).length} de ${renombres.length})</h4>` +
      (renombres.length ? `<table class="pl-tabla"><thead><tr><th></th><th>Caja</th><th>Nombre actual</th><th>Volvería a</th></tr></thead><tbody>` +
        renombres.map((r,i) => `<tr><td><input type="checkbox" data-rr="${i}" ${r.incluir ? "checked" : ""}></td><td><b>${trEscape(r.caja)}</b></td>
          <td>${trEscape(r.actual)}</td><td>${trEscape(textoOriginales(r))}</td></tr>`).join("") + `</tbody></table>`
        : `<div class="pl-ok">No hay renombres por revertir.</div>`);
    h += `<h4 class="pl-h5">C) Loopbacks con nombre NVIDIA/LOOPBACK SIN registro de su nombre anterior (${manuales.filter(x => x.incluir).length} marcados de ${manuales.length})</h4>` +
      (manuales.length ? `<p class="em-sub" style="margin:4px 0;">Escribe cómo se llamaban antes. Lo que escribas arriba se copia a todos los de esa medida (y los marca); después puedes editar uno por uno.</p>
        <div class="pl-head" style="margin:6px 0;">
          <b>Todos los 1.1 m volverían a:</b><input type="text" style="width:240px" data-rb="11" value="${trEscape(bulk["11"])}" placeholder="Ej. LOOPBACK 1.1 M">
          <b>Todos los 0.5 m volverían a:</b><input type="text" style="width:240px" data-rb="05" value="${trEscape(bulk["05"])}" placeholder="Ej. LOOPBACK 0.5 M"></div>
        <table class="pl-tabla"><thead><tr><th></th><th>Caja</th><th>Nombre actual</th><th>Volvería a (editable)</th><th>Cant.</th></tr></thead><tbody>` +
        manuales.map((m,i) => `<tr><td><input type="checkbox" data-rm="${i}" ${m.incluir ? "checked" : ""}></td><td><b>${trEscape(m.caja)}</b></td>
          <td>${trEscape(m.actual)}</td><td><input type="text" data-rma="${i}" value="${trEscape(m.anterior)}">${m.fuente ? `<small class="pl-ok">sugerido (${m.fuente})</small>` : ""}</td><td>${m.cantidad}</td></tr>`).join("") + `</tbody></table>`
        : `<div class="pl-ok">No hay loopbacks de este tipo.</div>`);
    h += `<p class="pl-aviso" style="margin-top:10px;">Las cajas ya acomodadas o con cantidades distintas vienen desmarcadas: al borrarlas se perdería lo que se hizo con ellas.</p>`;
    document.getElementById("plCuerpo").innerHTML = h;
  };

  plAbrirModal("Revertir actualización",
    "Esto deshace la importación del Excel y el cambio de nombre de loopbacks (incluso los renombrados antes, escribiendo su nombre anterior en la sección C). Revisa y desmarca lo que quieras conservar.",
    "", "Revertir lo marcado", async () => {

      const borrar = cajas.filter(x => x.incluir), volver = renombres.filter(x => x.incluir);
      const manu = manuales.filter(x => x.incluir);
      if(manu.some(m => !String(m.anterior).trim())){ alert("En la sección C hay loopbacks marcados sin nombre anterior. Escríbelo o desmárcalos."); return; }
      if(!borrar.length && !volver.length && !manu.length){ alert("No hay nada seleccionado."); return; }
      if(!confirm(`Se borrarán ${borrar.length} cajas importadas y se restaurará el nombre de ${volver.length + manu.length} materiales. ¿Revertir?`)) return;

      const btn = document.getElementById("plAplicar"); btn.disabled = true;
      try{

        /* nombres: se leen otra vez de la base para no pisar cambios recientes */
        const porCaja = new Map();
        volver.forEach(r => { if(!porCaja.has(r.ubic)) porCaja.set(r.ubic, []); porCaja.get(r.ubic).push(r); });
        const manuPorCaja = new Map();
        manu.forEach(m => { if(!manuPorCaja.has(m.ubic)) manuPorCaja.set(m.ubic, []); manuPorCaja.get(m.ubic).push(m); if(!porCaja.has(m.ubic)) porCaja.set(m.ubic, []); });
        const sinCaja = new Set(borrar.map(x => x.c.ubicacion));
        let lote = writeBatch(db), n = 0;
        for(const [ubic] of porCaja){
          if(sinCaja.has(ubic)) continue;
          const snap = await getDoc(doc(db,"cajas", ubic));
          if(!snap.exists()) continue;
          const nuevos = [];
          const pendM = (manuPorCaja.get(ubic) || []).slice();
          (snap.data().componentes || []).forEach(x => {
            const { nombreOriginal, fusionados, ...resto } = x;
            if(!nombreOriginal && !(fusionados && fusionados.length)){
              const mi = pendM.findIndex(m => lbTxt(m.actual) === lbTxt(x.nombre));
              if(mi >= 0){ nuevos.push({ ...resto, nombre: String(pendM[mi].anterior).trim() }); pendM.splice(mi,1); return; }
            }
            if(fusionados && fusionados.length){
              const suma = fusionados.reduce((t,f) => t + (Number(f.cantidad)||0), 0);
              if(suma === (Number(x.cantidad)||0)){
                fusionados.forEach(f => nuevos.push({ ...resto, nombre: f.nombre, pn: f.pn || resto.pn, cantidad: Number(f.cantidad)||0, comentarios: f.comentarios || resto.comentarios }));
              } else {
                nuevos.push({ ...resto, nombre: fusionados[0].nombre });   // la cantidad cambió: queda junto con el primer nombre
              }
            } else if(nombreOriginal){
              nuevos.push({ ...resto, nombre: nombreOriginal });
            } else nuevos.push(x);
          });
          lote.update(doc(db,"cajas", ubic), { componentes: nuevos });
          if(++n % 400 === 0){ await lote.commit(); lote = writeBatch(db); }
        }
        await lote.commit();

        lote = writeBatch(db); n = 0;
        for(const x of borrar){
          lote.delete(doc(db,"cajas", x.c.ubicacion));
          if(++n % 400 === 0){ await lote.commit(); lote = writeBatch(db); }
        }
        await lote.commit();
        for(const x of borrar){ try{ await deleteDoc(doc(db,"etiquetas", etqId(etqNumCaja(x.c)))); }catch(e){ console.error(e); } }

        await addHist({ ts: Date.now(), sid: SESION_ID, fecha: new Date().toLocaleString(), accion: "ACTUALIZACION",
          ubicacion: `REVERSION · ${borrar.length} CAJAS BORRADAS · ${volver.length + manu.length} NOMBRES RESTAURADOS`,
          nombre: "REVERSION DE ACTUALIZACION", cantidad: 0, responsable: getUser(),
          comentarios: "REVERSION DE IMPORTACION EXCEL Y NOMBRES DE LOOPBACKS", sinFila: true });

        plCerrar();
        await loadCajas(true);
        if(typeof window.showStock === "function") await window.showStock(true);
        if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
        alert("Reversión aplicada. Puedes volver a usar “Previsualizar y actualizar” cuando quieras.");

      }catch(e){
        console.error(e);
        alert("Error revirtiendo: " + (e && e.message ? e.message : e));
        btn.disabled = false;
      }
    });

  pintar();
  document.getElementById("plCuerpo").addEventListener("input", e => {
    const t = e.target;
    if(t.dataset.rma !== undefined){ manuales[Number(t.dataset.rma)].anterior = t.value; }
  });
  document.getElementById("plCuerpo").addEventListener("change", e => {
    const t = e.target;
    if(t.dataset.rb !== undefined){
      const v = t.value.trim();
      bulk[t.dataset.rb] = t.value;
      manuales.filter(m => m.tipo === t.dataset.rb).forEach(m => { m.anterior = v; m.incluir = !!v; });
      pintar();
    }
    if(t.dataset.rm !== undefined){ manuales[Number(t.dataset.rm)].incluir = t.checked; pintar(); }
    if(t.dataset.rc !== undefined){ cajas[Number(t.dataset.rc)].incluir = t.checked; pintar(); }
    if(t.dataset.rr !== undefined){ renombres[Number(t.dataset.rr)].incluir = t.checked; pintar(); }
  });
  return true;
};

/* ---------- 3) REVERTIR SOLO EL CAMBIO DE NOMBRES DE LOOPBACKS ---------- */

/* Nombre que tenía un loopback antes de renombrarlo. Fuentes, en orden:
   1) el registro guardado al renombrar con esta herramienta, 2) Historial (ediciones "nombre X → Y"),
   3) la etiqueta de la caja (conserva el nombre con el que se creó). Si no hay nada, queda vacío. */
async function lbSugerencias(){
  const hist = new Map();                 // "nuevo nombre" -> nombre anterior (ediciones del Historial)
  const porUbic = new Map();              // ubicación -> [{ts, nombre, tipo}]
  const conteo = { "11": new Map(), "05": new Map() };   // nombres usados en el Historial por medida

  const esOficial = n => { const t = lbTxt(n); return t === lbTxt(LB_NOMBRE_11) || t === lbTxt(LB_NOMBRE_05) ||
                           t === "nvidia 1600 gbps 1.1 m" || t === "nvidia 1600 gbps 0.5 m"; };
  const tipoDe = n => { const c = nombreCanonLoopback(n, ""); return c === LB_NOMBRE_11 ? "11" : c === LB_NOMBRE_05 ? "05" : null; };

  try{
    const snap = await getDocs(collection(db,"historial"));
    const arr = [];
    snap.forEach(d => arr.push(d.data()));
    arr.sort((a,b) => (a.ts || 0) - (b.ts || 0));
    arr.forEach(h => {
      if(!h) return;
      if(h.accion === "ACTUALIZACION"){
        const m = /nombre "(.+?)" → "(.+?)"/.exec(h.comentarios || "");
        if(m) hist.set(lbTxt(m[2]), m[1]);
      }
      const nom = String(h.nombre || "");
      const t = tipoDe(nom);
      if(!t || esOficial(nom)) return;          // solo nombres ANTERIORES a la actualización
      conteo[t].set(nom, (conteo[t].get(nom) || 0) + 1);
      String(h.ubicacion || "").split("→").map(x => x.trim()).filter(Boolean).forEach(u => {
        if(!porUbic.has(u)) porUbic.set(u, []);
        porUbic.get(u).push({ ts: h.ts || 0, nombre: nom, tipo: t });
      });
    });
  }catch(e){ console.error("Sugerencias (historial):", e); }

  const masUsado = t => { let mejor = "", n = 0; conteo[t].forEach((v,k) => { if(v > n){ n = v; mejor = k; } }); return mejor; };

  return (c, comp) => {
    if(comp.nombreOriginal) return { nombre: String(comp.nombreOriginal), fuente: "guardado" };
    const h = hist.get(lbTxt(comp.nombre));
    if(h && lbTxt(h) !== lbTxt(comp.nombre)) return { nombre: h, fuente: "historial" };

    const tipoC = nombreCanonLoopback(comp.nombre, comp.pn);
    const t = tipoC === LB_NOMBRE_11 ? "11" : tipoC === LB_NOMBRE_05 ? "05" : null;

    /* movimientos anteriores de ESTA caja en el Historial (el más reciente) */
    const lst = (porUbic.get(c.ubicacion) || []).filter(x => x.tipo === t);
    if(lst.length) return { nombre: lst[lst.length - 1].nombre, fuente: "historial de la caja" };

    /* etiqueta de la caja (conserva el nombre con el que se creó) */
    const e = (typeof cacheEtiquetas !== "undefined" ? cacheEtiquetas : []).find(x => x.idDoc === etqId(etqNumCaja(c)));
    if(e){
      const nAct = etqNorm(comp.nombre), pAct = etqNorm(comp.pn);
      const mats = e.materiales || [];
      let m = (pAct && pAct !== "NO APLICA") ? mats.find(x => x.nombre !== nAct && !esOficial(x.nombre) && etqNorm(x.pn) === pAct) : null;
      if(!m && t) m = mats.find(x => x.nombre !== nAct && !esOficial(x.nombre) && tipoDe(x.nombre) === t);
      if(m) return { nombre: m.nombre, fuente: "etiqueta" };
      const f = t ? (e.filas || []).find(x => x.nom && x.nom !== nAct && !esOficial(x.nom) && tipoDe(x.nom) === t) : null;
      if(f) return { nombre: f.nom, fuente: "etiqueta" };
    }

    /* el nombre anterior más usado en el Historial para esa medida */
    const g = t ? masUsado(t) : "";
    return g ? { nombre: g, fuente: "más usado en el Historial" } : null;
  };
}

function lbFilasNombres(sug){
  const importadas = new Set(cajasImportadas().map(c => c.ubicacion));
  const filas = [];
  cacheCajas.forEach(c => {
    if(importadas.has(c.ubicacion)) return;
    (c.componentes || []).forEach(comp => {
      if(!comp) return;
      const canon = nombreCanonLoopback(comp.nombre, comp.pn);
      if(!canon) return;
      const reg = comp.fusionados && comp.fusionados.length;
      const s = (!reg && sug) ? sug(c, comp) : null;
      filas.push({
        ubic: c.ubicacion, caja: c.caja || c.ubicacion, actual: String(comp.nombre ?? ""), pn: comp.pn || "",
        cantidad: Number(comp.cantidad) || 0, tipo: canon === LB_NOMBRE_11 ? "11" : "05",
        registro: reg ? comp.fusionados.map(f => `${f.nombre} × ${f.cantidad}`).join(" + ") : (comp.nombreOriginal || ""),
        anterior: reg ? "" : String(comp.nombreOriginal || (s && s.nombre) || ""),
        fuente: (!reg && s && !comp.nombreOriginal) ? s.fuente : "",
        incluir: !!(reg || comp.nombreOriginal || (s && s.nombre))
      });
    });
  });
  return filas;
}

window.revertirNombresLoopbacks = async function(){   // botón: "Regresar loopbacks a su nombre anterior"

  if(bloquearSiNoAdmin("Solo el administrador puede revertir el cambio de nombres.")) return false;
  await loadCajas(true);

  const filas = lbFilasNombres(await lbSugerencias());
  if(!filas.length){ alert("No hay loopbacks registrados en las cajas."); return false; }
  const bulk = { "11": "", "05": "" };

  const pintar = () => {
    document.getElementById("plCuerpo").innerHTML =
      `<p class="em-sub" style="margin:4px 0;">Estos son todos los loopbacks que hay en cajas. Cada uno trae por defecto el nombre que tenía antes (del registro, el Historial o la etiqueta de la caja) y viene marcado; edítalo si quieres. Si no se encontró, escribe a qué nombre debe volver (arriba puedes poner uno para todos los 1.1 m y otro para todos los 0.5 m).</p>
       <div class="pl-head" style="margin:6px 0;">
         <b>Todos los 1.1 m volverían a:</b><input type="text" style="width:240px" data-rb="11" value="${trEscape(bulk["11"])}" placeholder="Ej. LOOPBACK 1.1 M">
         <b>Todos los 0.5 m volverían a:</b><input type="text" style="width:240px" data-rb="05" value="${trEscape(bulk["05"])}" placeholder="Ej. LOOPBACK 0.5 M"></div>
       <h4 class="pl-h5">${filas.filter(f => f.incluir).length} marcados de ${filas.length}</h4>
       <table class="pl-tabla"><thead><tr><th></th><th>Caja</th><th>Nombre actual</th><th>Volvería a (editable)</th><th>Cant.</th></tr></thead><tbody>` +
      filas.map((f,i) => `<tr><td><input type="checkbox" data-rf="${i}" ${f.incluir ? "checked" : ""}></td><td><b>${trEscape(f.caja)}</b></td>
        <td>${trEscape(f.actual)}</td>
        <td>${f.registro && f.anterior === "" ? `<span class="pl-ok">${trEscape(f.registro)} (guardado)</span>` : `<input type="text" data-rfa="${i}" value="${trEscape(f.anterior)}">${f.fuente ? `<small class="pl-ok">sugerido (${f.fuente})</small>` : ""}`}</td>
        <td>${f.cantidad}</td></tr>`).join("") + `</tbody></table>`;
  };

  plAbrirModal("Regresar loopbacks a su nombre anterior",
    "Cada loopback vuelve al nombre que tenía antes de la actualización (se busca en el registro, el Historial y las etiquetas). Revisa y edita si algo no cuadra; no se guarda nada hasta pulsar “Regresar al nombre anterior”.",
    "", "Regresar al nombre anterior", async () => {

      const sel = filas.filter(f => f.incluir);
      if(!sel.length){ alert("No hay nada seleccionado."); return; }
      const tieneRegistroFusion = f => !!f.registro && f.anterior === "";   // se restaura con lo guardado
      if(sel.some(f => !tieneRegistroFusion(f) && !String(f.anterior).trim())){
        alert("Hay loopbacks marcados sin nombre anterior. Escríbelo o desmárcalos."); return;
      }
      if(!confirm(`Se restaurará el nombre de ${sel.length} loopbacks. ¿Continuar?`)) return;

      const btn = document.getElementById("plAplicar"); btn.disabled = true;
      try{
        const porCaja = new Map();
        sel.forEach(f => { if(!porCaja.has(f.ubic)) porCaja.set(f.ubic, []); porCaja.get(f.ubic).push(f); });
        let lote = writeBatch(db), n = 0;
        for(const [ubic, items] of porCaja){
          const snap = await getDoc(doc(db,"cajas", ubic));
          if(!snap.exists()) continue;
          const pend = items.slice();
          const nuevos = [];
          (snap.data().componentes || []).forEach(x => {
            const k = pend.findIndex(f => lbTxt(f.actual) === lbTxt(x.nombre));
            if(k < 0){ nuevos.push(x); return; }
            const f = pend.splice(k,1)[0];
            const { nombreOriginal, fusionados, ...resto } = x;
            if(fusionados && fusionados.length){
              const suma = fusionados.reduce((t,g) => t + (Number(g.cantidad)||0), 0);
              if(suma === (Number(x.cantidad)||0)){
                fusionados.forEach(g => nuevos.push({ ...resto, nombre: g.nombre, pn: g.pn || resto.pn, cantidad: Number(g.cantidad)||0, comentarios: g.comentarios || resto.comentarios }));
              } else nuevos.push({ ...resto, nombre: fusionados[0].nombre });
            } else {
              nuevos.push({ ...resto, nombre: String(f.anterior).trim() });
            }
          });
          lote.update(doc(db,"cajas", ubic), { componentes: nuevos });
          if(++n % 400 === 0){ await lote.commit(); lote = writeBatch(db); }
        }
        await lote.commit();
        await addHist({ ts: Date.now(), sid: SESION_ID, fecha: new Date().toLocaleString(), accion: "ACTUALIZACION",
          ubicacion: `${porCaja.size} CAJAS`, nombre: "REVERSION DE NOMBRES DE LOOPBACKS", cantidad: 0,
          responsable: getUser(), comentarios: "REVERSION DEL NOMBRE NVIDIA 1600 Gbps", sinFila: true });
        plCerrar();
        await loadCajas(true);
        if(typeof window.showStock === "function") await window.showStock(true);
        if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
        alert("Nombres restaurados.");
      }catch(e){
        console.error(e);
        alert("Error revirtiendo nombres: " + (e && e.message ? e.message : e));
        btn.disabled = false;
      }
    });

  pintar();
  const cuerpo = document.getElementById("plCuerpo");
  cuerpo.addEventListener("input", e => {
    const t = e.target;
    if(t.dataset.rfa !== undefined) filas[Number(t.dataset.rfa)].anterior = t.value;
  });
  cuerpo.addEventListener("change", e => {
    const t = e.target;
    if(t.dataset.rb !== undefined){
      const v = t.value.trim();
      bulk[t.dataset.rb] = t.value;
      filas.filter(f => f.tipo === t.dataset.rb && !(f.registro && f.anterior === "")).forEach(f => { f.anterior = v; f.incluir = !!v; });
      pintar();
    }
    if(t.dataset.rf !== undefined){ filas[Number(t.dataset.rf)].incluir = t.checked; pintar(); }
  });
  return true;
};

/* =====================================================
   ACOMODO MASIVO (solo administrador)
   Pega listas de cajas por rack / nivel / slot, revisa la previsualización y acomoda todo junto.
   - Cajas pendientes → se acomodan; cajas ya acomodadas → se mueven.
   - Cajas que aún no existen pero están en el Excel → se crean ya acomodadas.
   ===================================================== */


window.abrirAcomodoMasivo = async function(){

  if(bloquearSiNoAdmin("Solo el administrador puede hacer el acomodo masivo.")) return false;
  await loadCajas(true);
  await loadRacks(true);

  const racks = cacheRacks.filter(r => r.status === "active");
  if(!racks.length){ alert("No hay racks activos."); return false; }
  const rackDef = racks.find(r => r.nombre === "A") ? "A" : racks[0].nombre;

  /* arranca limpio: un solo grupo vacío para escribir una nueva orden de acomodo */
  const grupos = [{ rack: rackDef, nivel: 1, slot: 1, texto: "" }];
  const excelPorNumero = new Map(CAJAS_EXCEL.map(x => [normCaja(x.caja), x]));

  const parsear = t => {
    const vistos = new Set(), lista = [];
    String(t || "").split(/[\s,;]+/).forEach(x => { const n = normCaja(x); if(n && !vistos.has(n)){ vistos.add(n); lista.push(n); } });
    return lista;
  };

  const evaluar = () => {
    const porNumero = lcCajasPorNumero();
    const aparece = new Map();
    const filas = [];
    grupos.forEach((g,gi) => {
      const r = racks.find(x => x.nombre === g.rack);
      const posOk = !!r && g.nivel >= 1 && g.nivel <= Number(r.niveles) && g.slot >= 1 && g.slot <= Number(r.slots);
      parsear(g.texto).forEach(n => {
        if(!aparece.has(n)) aparece.set(n, []);
        aparece.get(n).push(gi);
        const c = porNumero.get(n);
        const destino = buildUbicacion(g.rack, g.nivel, g.slot, n);
        const f = { gi, n, c, destino, posOk, accion: "", error: "" };
        if(!posOk) f.error = "La posición no existe en ese rack";
        else if(c){
          if(c.ubicacion === destino) f.accion = "ya";
          else {
            f.accion = esCajaPendiente(c) ? "acomodar" : "mover";
            if(cacheCajas.some(x => x.ubicacion === destino)) f.error = "Ya existe un registro en el destino";
          }
        } else if(excelPorNumero.has(n)){
          f.accion = "excel";
          if(cacheCajas.some(x => x.ubicacion === destino)) f.error = "Ya existe un registro en el destino";
        } else f.accion = "noexiste";
        filas.push(f);
      });
    });
    filas.forEach(f => { if(aparece.get(f.n).length > 1) f.error = f.error || `Está en ${aparece.get(f.n).length} grupos a la vez: déjala solo en uno`; });
    return filas;
  };

  const ETQ = { acomodar:"Pendiente → se acomoda", mover:"Ya acomodada → se mueve", excel:"No existe: se crea desde el Excel", ya:"Ya está en esa posición", noexiste:"No existe (se omite)" };

  const pintarPrev = () => {
    const filas = evaluar();
    const cuenta = k => filas.filter(f => f.accion === k && !f.error).length;
    const errores = filas.filter(f => f.error).length;
    document.getElementById("amPrev").innerHTML =
      `<div class="lc-chips"><span class="lc-chip"><b>${cuenta("acomodar")}</b> a acomodar</span><span class="lc-chip"><b>${cuenta("mover")}</b> a mover</span>` +
      `<span class="lc-chip"><b>${cuenta("excel")}</b> a crear desde el Excel</span><span class="lc-chip"><b>${cuenta("ya")}</b> ya en su lugar</span>` +
      `<span class="lc-chip"><b>${filas.filter(f => f.accion === "noexiste").length}</b> inexistentes (se omiten)</span>` +
      (errores ? `<span class="lc-chip" style="background:#fde8e8;color:#b42318"><b>${errores}</b> con error</span>` : "") + `</div>` +
      `<table class="pl-tabla"><thead><tr><th>Caja</th><th>Situación</th><th>Destino</th><th>Revisión</th></tr></thead><tbody>` +
      filas.map(f => `<tr><td><b>${trEscape(f.n)}</b></td>
        <td>${f.c ? (esCajaPendiente(f.c) ? "Pendiente" : "Acomodada en " + trEscape(f.c.ubicacion)) : "—"}</td>
        <td>${trEscape(nombreRack(grupos[f.gi].rack))} · N${pad2(grupos[f.gi].nivel)} · S${pad2(grupos[f.gi].slot)}</td>
        <td>${f.error ? `<span class="pl-aviso">${trEscape(f.error)}</span>` : `<span class="${f.accion === "noexiste" ? "pl-aviso" : "pl-ok"}">${ETQ[f.accion]}</span>`}</td></tr>`).join("") + `</tbody></table>`;
  };

  const opcionesNum = n => Array.from({length:n}, (_,i) => `<option value="${i+1}">${pad2(i+1)}</option>`).join("");

  const pintarGrupos = () => {
    document.getElementById("amGrupos").innerHTML = grupos.map((g,i) => {
      const r = racks.find(x => x.nombre === g.rack);
      return `<div class="pl-caja"><div class="pl-head">
        <b>Grupo ${i+1}</b>
        <select data-am="rack" data-g="${i}">${racks.map(x => `<option value="${trEscape(x.nombre)}" ${x.nombre === g.rack ? "selected" : ""}>${trEscape(nombreRack(x.nombre))}</option>`).join("")}</select>
        <label style="margin:0">Nivel</label><select data-am="nivel" data-g="${i}">${opcionesNum(r ? Number(r.niveles) : 1)}</select>
        <label style="margin:0">Slot</label><select data-am="slot" data-g="${i}">${opcionesNum(r ? Number(r.slots) : 1)}</select>
        <button type="button" class="btn-danger lc-btn" data-am="quitar" data-g="${i}" title="Quitar grupo">✕</button></div>
        <textarea data-am="texto" data-g="${i}" rows="3" style="width:100%;margin-top:6px;" placeholder="Números de caja separados por espacio, coma o renglón">${trEscape(g.texto)}</textarea></div>`;
    }).join("") +
    `<div style="margin-top:8px;"><button type="button" class="lc-btn" id="amMas">+ Agregar grupo</button></div>`;
    grupos.forEach((g,i) => {
      const n = document.querySelector(`select[data-am="nivel"][data-g="${i}"]`), s2 = document.querySelector(`select[data-am="slot"][data-g="${i}"]`);
      if(n) n.value = String(g.nivel); if(s2) s2.value = String(g.slot);
    });
    document.getElementById("amMas").onclick = () => { grupos.push({ rack: rackDef, nivel: 1, slot: 1, texto: "" }); pintarGrupos(); pintarPrev(); };
  };

  plAbrirModal("Acomodo masivo de cajas",
    "Pega o edita las listas de cajas de cada rack / nivel / slot. Abajo ves qué pasaría con cada caja. No se guarda nada hasta pulsar “Acomodar todo”.",
    `<div id="amGrupos"></div><h4 class="pl-h5">Previsualización</h4><div id="amPrev"></div>`, "Acomodar todo", async () => {

      const filas = evaluar();
      if(filas.some(f => f.error)){ alert("Hay cajas con error. Corrige los grupos (revisa la columna Revisión) antes de acomodar."); return; }
      const hacer = filas.filter(f => ["acomodar","mover","excel"].includes(f.accion));
      if(!hacer.length){ alert("No hay cajas por acomodar."); return; }
      if(!confirm(`Se acomodarán ${hacer.length} cajas (${filas.filter(f => f.accion === "noexiste").length} inexistentes se omiten). ¿Continuar?`)) return;

      const btn = document.getElementById("plAplicar"); btn.disabled = true;
      try{
        let piezas = 0, lote = writeBatch(db), ops = 0;
        for(const f of hacer){
          const g = grupos[f.gi];
          const base = { rack: g.rack, nivel: Number(g.nivel), slot: Number(g.slot), caja: f.n, ubicacion: f.destino,
                         acomodo2: true, acomodada: true, acomodadaPor: getUser(), acomodadaEn: Date.now() };
          let datos;
          if(f.accion === "excel"){
            const x = excelPorNumero.get(f.n);
            datos = { ...base, migracion: true, importadaExcel: true,
              componentes: x.componentes.map(k => ({
                nombre: nombreCanonLoopback(k.nombre, k.pn) || k.nombre, pn: k.pn || "NO APLICA", cantidad: k.cantidad,
                comentarios: [k.proveedor ? String(k.proveedor).toUpperCase() : "", x.nota ? String(x.nota).toUpperCase() : ""].filter(Boolean).join(" · ") || "NO APLICA",
                responsable: getUser(), categoria: "", medida: "" })) };
          } else {
            const { idDoc, ...resto } = f.c;
            datos = { ...resto, ...base, migracion: resto.migracion === undefined ? true : resto.migracion };
            lote.delete(doc(db,"cajas", f.c.ubicacion)); ops++;
          }
          piezas += (datos.componentes || []).reduce((t,x) => t + (Number(x.cantidad)||0), 0);
          lote.set(doc(db,"cajas", f.destino), datos); ops++;
          if(ops >= 380){ await lote.commit(); lote = writeBatch(db); ops = 0; }
        }
        await lote.commit();

        await addHist({ ts: Date.now(), sid: SESION_ID, fecha: new Date().toLocaleString(), accion: "ACOMODO CAJA",
          ubicacion: `ACOMODO MASIVO · ${hacer.length} CAJAS`, nombre: "Acomodo masivo", cantidad: piezas,
          responsable: getUser(), comentarios: "ACOMODO MASIVO DE CAJAS", sinFila: true });

        plCerrar();
        await loadCajas(true);
        if(typeof window.showStock === "function") await window.showStock(true);
        if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
        alert(`Listo: ${hacer.length} cajas acomodadas.`);
      }catch(e){
        console.error(e);
        alert("Error en el acomodo masivo: " + (e && e.message ? e.message : e));
        btn.disabled = false;
      }
    });

  pintarGrupos();
  pintarPrev();

  const cuerpo = document.getElementById("plCuerpo");
  cuerpo.addEventListener("input", e => {
    const t = e.target;
    if(t.dataset.am === "texto"){ grupos[Number(t.dataset.g)].texto = t.value; pintarPrev(); }
  });
  cuerpo.addEventListener("change", e => {
    const t = e.target, i = Number(t.dataset.g);
    if(t.dataset.am === "rack"){ grupos[i].rack = t.value; const r = racks.find(x => x.nombre === t.value);
      grupos[i].nivel = Math.min(grupos[i].nivel, Number(r.niveles)); grupos[i].slot = Math.min(grupos[i].slot, Number(r.slots)); pintarGrupos(); pintarPrev(); }
    if(t.dataset.am === "nivel"){ grupos[i].nivel = Number(t.value); pintarPrev(); }
    if(t.dataset.am === "slot"){ grupos[i].slot = Number(t.value); pintarPrev(); }
  });
  cuerpo.addEventListener("click", e => {
    const t = e.target.closest("button[data-am=quitar]");
    if(t){ grupos.splice(Number(t.dataset.g), 1); pintarGrupos(); pintarPrev(); }
  });
  return true;
};

/* =====================================================
   ACTUALIZACIÓN DEL RACK A DESDE EXCEL (bbu.xlsx) — solo administrador
   - Todo lo que hoy está acomodado en el rack A se manda a PENDIENTES.
   - Luego se acomoda EXACTAMENTE lo que dice el Excel (nivel / slot).
   - Cajas con material descrito en el Excel: se borra el material anterior y se pone el nuevo.
   - Cajas de "CAJA DESTRUIDA": se retira todo su material y se destruyen (salvo que estén en el acomodo nuevo).
   - Los nombres de material se adaptan a los ya registrados (se puede corregir en la previsualización).
   - Rack B (Tool Crib), tarimas y nivel 4 no se tocan.
   ===================================================== */

const PLAN_RACK_A = {"rack":"A","destruir":["162","149","64","154","157","60","163","148","138","51","186"],"posiciones":[{"nivel":2,"slot":1,"cajas":[{"n":"16"},{"n":"200"},{"n":"140","comps":[{"nombre":"PEN CHEMTRONICS CW8400","cantidad":10},{"nombre":"ADAPTADOR DEL","cantidad":2},{"nombre":"MANERAL VERDE","cantidad":3},{"nombre":"DESTORNILLADOR T6","cantidad":8},{"nombre":"PINZA","cantidad":1},{"nombre":"DESTORNILLADOR DE CAJA","cantidad":1},{"nombre":"LIQUIDO LIMPIADOR STICKLERS","cantidad":1},{"nombre":"JUEGO DE DESARMADOR URREA","cantidad":2},{"nombre":"ADAPTADOR DE TRANSCEIVER MELLANOX","cantidad":20,"nota":"INCLUYE BOLSA DE MELLANOX"},{"nombre":"MP3 POWER EVIL","cantidad":2},{"nombre":"FINISAR LC","cantidad":22,"nota":"BUENOS"},{"nombre":"FINISAR LC POR VALIDAR","cantidad":6,"nota":"POR VALIDAR"},{"nombre":"TRANSCEIVER EOPTOLINK OSFP 2X400G DUAL LC","cantidad":2},{"nombre":"INNOLIGHT 800G OSFP 2XFR4","cantidad":3}]},{"n":"101"},{"n":"29"},{"n":"30"},{"n":"31"},{"n":"32"},{"n":"110"},{"n":"80","comps":[{"nombre":"EQUIPO FUNDIDOR HAKKO","cantidad":1},{"nombre":"PINZA PELA CABLE","cantidad":1},{"nombre":"ESTANO","cantidad":1}]},{"n":"300","comps":[{"nombre":"IBC CLEANER LC","cantidad":30},{"nombre":"IBC CLEANER MMC","cantidad":72},{"nombre":"CASETTE LIMPIADOR LIBRA","cantidad":13},{"nombre":"FIBER CONNECTOR CLEANER 1.25 MM","cantidad":9},{"nombre":"FIBER OPTIC CLEANER 2.5 MM","cantidad":40},{"nombre":"PUNTA MICROSCOPIO VIAR1 MMC","cantidad":4},{"nombre":"REPUESTO DE CASETE LIMPIADOR","cantidad":7}]},{"n":"2"},{"n":"21"},{"n":"122"},{"n":"91"},{"n":"20"},{"n":"1"},{"n":"72","comps":[{"nombre":"CARETA ANTIGLICOL","cantidad":4}]}]},{"nivel":2,"slot":2,"cajas":[{"n":"77"},{"n":"125","comps":[{"lb":"LB11","cantidad":30}]},{"n":"36"},{"n":"129"},{"n":"126"},{"n":"62"},{"n":"63"},{"n":"161"},{"n":"67"},{"n":"70"},{"n":"74"},{"n":"127"},{"n":"28"},{"n":"27"},{"n":"135","comps":[{"nombre":"CABLE RJ45 LARGO","cantidad":21},{"nombre":"CABLE RJ45 CORTO","cantidad":61},{"nombre":"CABLE FIBRA 20 M","cantidad":2},{"nombre":"CABLE OSFP A 4 PUERTOS OSFP","cantidad":1}]},{"n":"79"},{"n":"143","comps":[{"lb":"LB11","cantidad":47}]},{"n":"149","comps":[{"lb":"LB05","cantidad":52}]}]},{"nivel":2,"slot":3,"cajas":[{"n":"132","comps":[{"lb":"LB05","cantidad":30}]},{"n":"137","comps":[{"lb":"LB05","cantidad":30}]},{"n":"136","comps":[{"lb":"LB05","cantidad":30}]},{"n":"134","comps":[{"lb":"LB05","cantidad":30}]},{"n":"153"},{"n":"142","comps":[{"lb":"LB05","cantidad":30}]},{"n":"152","comps":[{"lb":"LB05","cantidad":30}]},{"n":"177","comps":[{"lb":"LB05","cantidad":40}]},{"n":"150"},{"n":"136"},{"n":"139","comps":[{"lb":"LB05","cantidad":30}]},{"n":"148","comps":[{"lb":"LB05","cantidad":30}]},{"n":"133"},{"n":"156"},{"n":"159"},{"n":"158"},{"n":"151"},{"n":"160"}]},{"nivel":3,"slot":1,"cajas":[{"n":"121","comps":[{"nombre":"ARNES PARA AC WIP","cantidad":75,"nota":"3 BOLSAS DE 25 PZAS CADA BOLSA"}]},{"n":"97","comps":[{"nombre":"PDU","cantidad":8}]},{"n":"94","comps":[{"nombre":"PDU C19-C20","cantidad":10}]},{"n":"96","comps":[{"nombre":"PDU C13-C19","cantidad":10}]},{"n":"98","comps":[{"nombre":"PDU C13-C19","cantidad":10}]},{"n":"95","comps":[{"nombre":"PDU C13-C19","cantidad":10}]},{"n":"93","comps":[{"nombre":"PDU C19-C20","cantidad":9}]},{"n":"206","comps":[{"nombre":"EXTENSION POWER CORD C20A-C19","cantidad":18}]},{"n":"207","comps":[{"nombre":"EXTENSION POWER CORD C20A-C19","cantidad":24}]},{"n":"208","comps":[{"nombre":"EXTENSION POWER CORD C20A-C19","cantidad":21}]},{"n":"114","comps":[{"nombre":"TORQUE","cantidad":11}]},{"n":"150","comps":[{"nombre":"CABLE RJ-45 DE 10 M","cantidad":2},{"nombre":"ADAPTADOR HEMBRA RJ-45","cantidad":2},{"nombre":"ENTRADA RJ-45","cantidad":1}]},{"n":"117","comps":[{"nombre":"CABLE AC-WIP CORTO","cantidad":3}]},{"n":"33","comps":[{"nombre":"LIMPIADOR CLEANER","cantidad":30,"nota":"30 CAJAS"}]}]},{"nivel":3,"slot":2,"cajas":[{"n":"306","comps":[{"nombre":"BATERIA DE TORQUE","cantidad":6},{"nombre":"CARGADOR DE TORQUE","cantidad":1},{"nombre":"LIMPIADOR STICKLERS PRO 360","cantidad":12},{"nombre":"PDU CARA CHINA","cantidad":1},{"nombre":"OVEROL DERMA CARE","cantidad":1}]},{"n":"307","comps":[{"nombre":"CABLE OSFP A OSFP 1.5 M","cantidad":6},{"nombre":"CABLE 2 OSFP A 1 X 2 M","cantidad":2},{"nombre":"CABLE 2 OSFP A 1 X 1.5 M","cantidad":2},{"nombre":"CABLE 2 OSFP A 1 X 2.2 M","cantidad":5},{"nombre":"CABLE 2 OSFP A 1 X 1.1 M","cantidad":2},{"nombre":"CABLE 2 OSFP A 1 X 1.7 M","cantidad":1}]},{"n":"144"}]},{"nivel":3,"slot":3,"cajas":[{"n":"43"},{"n":"50"},{"n":"45"},{"n":"4"},{"n":"5"},{"n":"53"},{"n":"44"},{"n":"57"},{"n":"37"},{"n":"39"},{"n":"48"},{"n":"47"},{"n":"185"},{"n":"56"},{"n":"18"},{"n":"52"},{"n":"40"},{"n":"8"}]}]};

function raNorm(t){
  return String(t ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[^A-Z0-9.]+/g," ").replace(/\.+(?=\s|$)/g,"").trim();
}
const RA_SIN = { TRANSERVER:"TRANSCEIVER", TRANSIVER:"TRANSCEIVER", TRANSEIVER:"TRANSCEIVER", TRANSCEIVERS:"TRANSCEIVER",
  EXTENCION:"EXTENSION", EXTENSIONES:"EXTENSION", ESTANO:"ESTANO", BATERIAS:"BATERIA", TORQUES:"TORQUE" };
function raTokens(t){
  return raNorm(t).split(" ").filter(Boolean).map(w => {
    w = RA_SIN[w] || w;
    if(/\d/.test(w) || w.length <= 3) return w;
    if(w.endsWith("ORES")) return w.slice(0,-2);
    if(w.endsWith("S")) return w.slice(0,-1);
    return w;
  });
}
function raJaccard(a, b){
  let inter = 0; a.forEach(x => { if(b.has(x)) inter++; });
  const uni = a.size + b.size - inter;
  return uni ? inter / uni : 0;
}

function raMostrarReporte(R){
  const cs = l => (l || []).map(x => `${x.nombre} × ${x.cantidad}`).join(", ") || "vacía";
  const sec = [
    ["ELIMINADAS (destruidas con todo su material)", R.eliminadas.map(x => `Caja ${x.caja}: ${cs(x.comps)}`)],
    [`PASARON A PENDIENTES (ya no están en el rack ${R.rack})`, R.pendientes.map(x => `Caja ${x.caja} (estaba en ${x.ubic}): ${cs(x.comps)}`)],
    ["NUEVAS (no existían, se registraron)", R.nuevas.map(x => `Caja ${x.caja} → ${x.a}: ${x.comps.length ? cs(x.comps) : "vacía (el Excel solo trae el número)"}`)],
    ["MATERIAL REEMPLAZADO", R.reemplazos.map(x => `Caja ${x.caja}\n      Antes: ${cs(x.antes)}\n      Ahora: ${cs(x.ahora)}`)],
    ["ACOMODADAS DESDE PENDIENTES", R.acomodadas.map(x => `Caja ${x.caja} → ${x.a}`)],
    ["CAMBIARON DE POSICIÓN", R.movidas.map(x => `Caja ${x.caja}: ${x.de} → ${x.a}`)],
    ["SIN CAMBIO DE POSICIÓN", R.sinCambioPos.length ? [R.sinCambioPos.join(", ")] : []],
    ["CONSERVAN SU MATERIAL ORIGINAL", R.conservan.length ? [R.conservan.join(", ")] : []],
    ["NO SE ACOMODARON (conflicto en el Excel, quedan pendientes)", R.conflictos],
    ["EN “CAJA DESTRUIDA” PERO NO SE DESTRUYERON (están en el acomodo nuevo)", R.destruirSalvadas],
    ["EN “CAJA DESTRUIDA” QUE NO EXISTÍAN", R.destruirNoExiste],
    ["NOMBRES ADAPTADOS", R.nombres]
  ];
  const txt = `REPORTE · ACTUALIZACIÓN DEL RACK ${R.rack} DESDE EXCEL\n${R.fecha} · ${R.usuario}\n\n` +
    sec.map(([t, l]) => `== ${t} (${l.length}) ==\n` + (l.length ? l.map(x => "  - " + x).join("\n") : "  Ninguna")).join("\n\n");
  const html = sec.map(([t, l]) => `<h4 class="pl-h5">${trEscape(t)} (${l.length})</h4>` +
    (l.length ? `<ul style="margin:4px 0 10px 18px;">${l.map(x => `<li style="margin:2px 0;white-space:pre-wrap">${trEscape(x)}</li>`).join("")}</ul>` : `<p>Ninguna.</p>`)).join("");
  plAbrirModal(`Reporte final · rack ${R.rack}`, "La actualización ya se aplicó. Descarga el reporte para guardarlo.", html, "Descargar reporte", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([txt], { type: "text/plain;charset=utf-8" }));
    a.download = `reporte_actualizacion_rack_${R.rack}_${new Date().toISOString().slice(0,10)}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
  });
}

window.abrirActualizacionRackA = async function(){

  if(bloquearSiNoAdmin("Solo el administrador puede actualizar el rack desde el Excel.")) return false;
  await loadCajas(true);
  await loadRacks(true);
  if(typeof lcEstilos === "function") lcEstilos();

  const RACK = PLAN_RACK_A.rack;
  const rackInfo = cacheRacks.find(r => r.nombre === RACK);
  if(!rackInfo){ alert(`No existe el rack ${RACK}.`); return false; }

  const porNumero = lcCajasPorNumero();

  /* ---------- nombres ya registrados ---------- */
  const registro = new Map();   // nombre → { pn, categoria, medida }
  cacheCajas.forEach(c => (c.componentes || []).forEach(x => {
    if(x && x.nombre && !registro.has(x.nombre)) registro.set(x.nombre, { pn: x.pn, categoria: x.categoria || "", medida: x.medida || "" });
  }));
  const nombresReg = [...registro.keys()].sort((a,b) => a.localeCompare(b));
  const regTok = nombresReg.map(n => ({ n, t: new Set(raTokens(n)) }));

  const sugerir = nombre => {
    const t = new Set(raTokens(nombre));
    let mejor = null, puntaje = 0;
    regTok.forEach(r => { const s = raJaccard(t, r.t); if(s > puntaje){ puntaje = s; mejor = r.n; } });
    return puntaje >= 0.6 ? { nombre: mejor, puntaje } : { nombre: "", puntaje };
  };

  /* ---------- plan: une repetidos y detecta conflictos ---------- */
  const entradas = new Map();   // caja → [entradas]
  PLAN_RACK_A.posiciones.forEach(p => p.cajas.forEach(e => {
    const n = normCaja(e.n);
    if(!entradas.has(n)) entradas.set(n, []);
    entradas.get(n).push({ n, nivel: p.nivel, slot: p.slot, comps: e.comps || null });
  }));
  const colocar = [], conflictos = [], repetidasMismoSlot = [];
  entradas.forEach((lst, n) => {
    const posiciones = new Set(lst.map(x => `${x.nivel}-${x.slot}`));
    if(posiciones.size > 1){ conflictos.push({ n, posiciones: [...posiciones].map(p => { const [a,b] = p.split("-"); return `N${a} S${b}`; }) }); return; }
    if(lst.length > 1) repetidasMismoSlot.push(n);
    colocar.push({ n, nivel: lst[0].nivel, slot: lst[0].slot, comps: (lst.find(x => x.comps) || {}).comps || null });
  });
  const aparecen = new Set(entradas.keys());
  const destruirNums = PLAN_RACK_A.destruir.map(normCaja);
  const aDestruir = [], destruirSalvadas = [], destruirNoExiste = [];
  destruirNums.forEach(n => {
    if(aparecen.has(n)){ destruirSalvadas.push(n); return; }
    const c = porNumero.get(n);
    if(c) aDestruir.push(c); else destruirNoExiste.push(n);
  });
  const nivelesRack = Number(rackInfo.niveles), slotsRack = Number(rackInfo.slots);

  /* ---------- nombres a adaptar (editable) ---------- */
  const nombresNuevos = [];
  colocar.forEach(f => (f.comps || []).forEach(k => { if(!k.lb && !nombresNuevos.includes(k.nombre)) nombresNuevos.push(k.nombre); }));
  const adapt = new Map();   // nombre del Excel → nombre registrado ("" = nombre nuevo)
  nombresNuevos.forEach(n => adapt.set(n, sugerir(n).nombre));

  const LB_INFO = {
    LB05: { nombre: LB_NOMBRE_05, pn: LB_PN_05[0], dice: "LP / LP CORTO" },
    LB11: { nombre: LB_NOMBRE_11, pn: LB_PN_11[0], dice: "LP LARGO / 1.1 M" }
  };

  const compFinal = k => {
    if(k.lb){
      const i = LB_INFO[k.lb];
      return { nombre: i.nombre, pn: i.pn, cantidad: k.cantidad, comentarios: "NO APLICA", responsable: getUser(), categoria: "", medida: "" };
    }
    const reg = adapt.get(k.nombre);
    const info = reg ? registro.get(reg) : null;
    return {
      nombre: String(reg || k.nombre).toUpperCase(),
      pn: (info && info.pn) || "NO APLICA",
      cantidad: k.cantidad,
      comentarios: String(k.nota || "NO APLICA").toUpperCase(),
      responsable: getUser(),
      categoria: (info && info.categoria) || "",
      medida: (info && info.medida) || ""
    };
  };
  const resumenComps = comps => (comps || []).map(x => `${x.nombre} × ${Number(x.cantidad) || 0}`).join("<br>") || `<span style="color:var(--ink-soft)">vacía</span>`;
  const firma = comps => (comps || []).map(x => `${raNorm(x.nombre)}|${Number(x.cantidad) || 0}`).sort().join(";");

  /* ---------- evaluación ---------- */
  const evaluar = () => {
    const filas = [];
    const colocadas = new Set(colocar.map(f => f.n));
    colocar.forEach(f => {
      const c = porNumero.get(f.n);
      const destino = buildUbicacion(RACK, f.nivel, f.slot, f.n);
      const posOk = f.nivel >= 1 && f.nivel <= nivelesRack && f.slot >= 1 && f.slot <= slotsRack;
      const r = { ...f, c, destino, error: "", accion: "", reemplaza: false, nuevos: null };
      if(!posOk) r.error = `La posición N${f.nivel} S${f.slot} no existe en el rack ${RACK}`;
      if(f.comps) r.nuevos = f.comps.map(compFinal);
      if(c){
        r.accion = (!esCajaPendiente(c) && c.ubicacion === destino) ? "ya" : (esCajaPendiente(c) ? "acomodar" : "mover");
        if(c.ubicacion !== destino && cacheCajas.some(x => x.ubicacion === destino)) r.error = r.error || "Ya existe un registro en el destino";
        if(r.nuevos) r.reemplaza = firma(r.nuevos) !== firma(c.componentes);
      } else {
        r.accion = "crear";   // no existía: se registra como caja nueva (con el material del Excel, o vacía si solo trae el número)
        if(cacheCajas.some(x => x.ubicacion === destino)) r.error = r.error || "Ya existe un registro en el destino";
      }
      filas.push(r);
    });
    const destruirIds = new Set(aDestruir.map(c => c.ubicacion));
    const aPendientes = cacheCajas.filter(c => c.rack === RACK && !esCajaPendiente(c) && !colocadas.has(normCaja(c.caja || "")) && !destruirIds.has(c.ubicacion));
    return { filas, aPendientes };
  };

  const ETQ = { ya:"Ya está en su lugar", acomodar:"Pendiente → se acomoda", mover:"Ya acomodada → se mueve", crear:"No existía: se registra como caja nueva" };

  const pintar = () => {
    const { filas, aPendientes } = evaluar();
    const n = k => filas.filter(f => f.accion === k && !f.error).length;
    const errores = filas.filter(f => f.error).length;
    const reemplazos = filas.filter(f => f.reemplaza && !f.error).length;
    const posTxt = f => `N${pad2(f.nivel)} · S${pad2(f.slot)}`;

    let h = `<div class="lc-chips">` +
      `<span class="lc-chip"><b>${aPendientes.length}</b> cajas del rack A → pendientes</span>` +
      `<span class="lc-chip"><b>${n("acomodar") + n("mover") + n("ya")}</b> cajas existentes en el nuevo acomodo</span>` +
      `<span class="lc-chip"><b>${n("crear")}</b> cajas a crear</span>` +
      `<span class="lc-chip"><b>${reemplazos}</b> con material reemplazado</span>` +
      `<span class="lc-chip"><b>${aDestruir.length}</b> cajas a destruir</span>` +
      (errores ? `<span class="lc-chip" style="background:#fde8e8;color:#b42318"><b>${errores}</b> con error</span>` : "") + `</div>`;

    /* avisos */
    const av = [];
    av.push(`El nivel 1 (N1) del Excel viene vacío: no se acomoda ninguna caja en el nivel 1 y el nivel 4 se ignora.`);
    conflictos.forEach(x => av.push(`La caja <b>${trEscape(x.n)}</b> aparece en varias posiciones (${x.posiciones.join(" y ")}): NO se acomoda y queda pendiente. Corrígela en el Excel.`));
    repetidasMismoSlot.forEach(n2 => av.push(`La caja <b>${trEscape(n2)}</b> aparece dos veces en el mismo slot: se acomoda una sola vez.`));
    destruirSalvadas.forEach(n2 => av.push(`La caja <b>${trEscape(n2)}</b> estaba en “caja destruida” pero también está en el acomodo nuevo: NO se destruye.`));
    destruirNoExiste.forEach(n2 => av.push(`La caja <b>${trEscape(n2)}</b> (caja destruida) no existe en el registro: se omite.`));
    filas.filter(f => f.accion === "crear" && !f.nuevos).forEach(f => av.push(`La caja <b>${trEscape(f.n)}</b> (${posTxt(f)}) no existía y el Excel solo trae el número: se crea como caja nueva VACÍA.`));
    filas.filter(f => f.c && esRackToolCrib(f.c.rack) && !esCajaPendiente(f.c)).forEach(f => av.push(`La caja <b>${trEscape(f.n)}</b> hoy está en el Tool Crib (rack B) y se movería al rack ${RACK}.`));
    h += `<h4 class="pl-h5">Avisos</h4><ul style="margin:6px 0 12px 18px;">${av.map(x => `<li class="pl-aviso" style="margin:2px 0">${x}</li>`).join("")}</ul>`;

    /* nombres */
    h += `<h4 class="pl-h5">Nombres adaptados (Excel → como quedan en el registro)</h4>` +
      `<table class="pl-tabla"><thead><tr><th>El Excel dice</th><th>Se registra como</th><th>Resultado</th></tr></thead><tbody>` +
      Object.values(LB_INFO).map(i => `<tr><td>${trEscape(i.dice)}</td><td>${trEscape(i.nombre)}</td><td><span class="pl-ok">Loopback</span></td></tr>`).join("") +
      nombresNuevos.map((nm, i) => {
        const sel = adapt.get(nm) || "";
        return `<tr><td>${trEscape(nm)}</td><td><select data-ra="nom" data-i="${i}" style="max-width:340px">` +
          `<option value="">— nombre nuevo: ${trEscape(nm)} —</option>` +
          nombresReg.map(r => `<option value="${trEscape(r)}" ${r === sel ? "selected" : ""}>${trEscape(r)}</option>`).join("") +
          `</select></td><td>${sel ? (raNorm(sel) === raNorm(nm) ? `<span class="pl-ok">Igual al registro</span>` : `<span class="pl-ok">Adaptado a “${trEscape(sel)}”</span>`) : `<span class="pl-aviso">Sin coincidencia: se crea nombre nuevo</span>`}</td></tr>`;
      }).join("") + `</tbody></table>` +
      `<div style="margin:8px 0"><button type="button" class="lc-btn" data-ra="copiar">Copiar lista de nombres adaptados</button></div>`;

    /* acomodo */
    h += `<h4 class="pl-h5">Acomodo en el rack ${RACK}</h4><table class="pl-tabla"><thead><tr><th>Posición</th><th>Caja</th><th>Situación hoy</th><th>Material</th><th>Revisión</th></tr></thead><tbody>` +
      filas.map(f => `<tr><td>${posTxt(f)}</td><td><b>${trEscape(f.n)}</b></td>` +
        `<td>${f.c ? (esCajaPendiente(f.c) ? "Pendiente" : "Acomodada en " + trEscape(f.c.ubicacion)) : "—"}</td>` +
        `<td>${f.nuevos ? (f.reemplaza || !f.c ? `<span class="pl-aviso">${f.c ? "SE REEMPLAZA" : "NUEVO"}:</span><br>${resumenComps(f.nuevos)}` + (f.c ? `<br><small>Antes: ${resumenComps(f.c.componentes)}</small>` : "") : `<span class="pl-ok">Igual al registro</span>`) : (f.c ? `<span class="pl-ok">Se conserva</span>` : `<span class="pl-aviso">CAJA NUEVA (vacía)</span>`)}</td>` +
        `<td>${f.error ? `<span class="pl-aviso">${trEscape(f.error)}</span>` : `<span class="${f.accion === "noexiste" ? "pl-aviso" : "pl-ok"}">${ETQ[f.accion]}</span>`}</td></tr>`).join("") + `</tbody></table>`;

    h += `<h4 class="pl-h5">Cajas que hoy están en el rack ${RACK} y pasan a pendientes (${aPendientes.length})</h4>` +
      (aPendientes.length ? `<p>${aPendientes.map(c => trEscape(c.caja || c.ubicacion)).sort((a,b) => a.localeCompare(b, undefined, {numeric:true})).join(", ")}</p>` : `<p>Ninguna.</p>`);

    h += `<h4 class="pl-h5">Cajas a destruir (${aDestruir.length}) — se retira TODO su material</h4>` +
      (aDestruir.length ? `<table class="pl-tabla"><thead><tr><th>Caja</th><th>Material que se retira</th></tr></thead><tbody>` +
        aDestruir.map(c => `<tr><td><b>${trEscape(c.caja || c.ubicacion)}</b></td><td>${resumenComps(c.componentes)}</td></tr>`).join("") + `</tbody></table>` : `<p>Ninguna.</p>`);

    document.getElementById("raPrev").innerHTML = h;
    return { filas, aPendientes };
  };

  plAbrirModal(`Actualizar rack ${RACK} desde el Excel`,
    "Revisa qué pasaría con cada caja y cada nombre de material. No se guarda nada hasta pulsar “Aplicar actualización”. Antes de guardar se descarga un respaldo en JSON.",
    `<div id="raPrev"></div>`, "Aplicar actualización", async () => {

      const { filas, aPendientes } = evaluar();
      if(filas.some(f => f.error)){ alert("Hay cajas con error. Revisa la columna Revisión antes de aplicar."); return; }
      const hacer = filas.filter(f => ["acomodar","mover","ya","crear"].includes(f.accion));
      if(!confirm(`Se mandarán ${aPendientes.length} cajas del rack ${RACK} a pendientes, se acomodarán ${hacer.length} cajas y se DESTRUIRÁN ${aDestruir.length} cajas (se retira todo su material). La destrucción no se puede deshacer. ¿Continuar?`)) return;

      const btn = document.getElementById("plAplicar"); btn.disabled = true;
      try{
        /* respaldo descargable de todo lo que se va a tocar */
        const tocadas = new Map();
        [...aPendientes, ...aDestruir, ...hacer.map(f => f.c).filter(Boolean)].forEach(c => tocadas.set(c.ubicacion, c));
        const blob = new Blob([JSON.stringify([...tocadas.values()], null, 1)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `respaldo_cajas_antes_rack_${RACK}_${new Date().toISOString().slice(0,10)}.json`;
        document.body.appendChild(a); a.click(); a.remove();

        const lc2 = l => (l || []).map(x => ({ nombre: x.nombre, cantidad: Number(x.cantidad) || 0 }));
        const reporte = {
          rack: RACK, fecha: new Date().toLocaleString(), usuario: getUser(),
          eliminadas: aDestruir.map(c => ({ caja: c.caja || c.ubicacion, comps: lc2(c.componentes) })),
          pendientes: aPendientes.map(c => ({ caja: c.caja || c.ubicacion, ubic: c.ubicacion, comps: lc2(c.componentes) })),
          acomodadas: filas.filter(f => f.c && f.accion === "acomodar").map(f => ({ caja: f.n, a: f.destino })),
          movidas: filas.filter(f => f.c && f.accion === "mover").map(f => ({ caja: f.n, de: f.c.ubicacion, a: f.destino })),
          sinCambioPos: filas.filter(f => f.accion === "ya").map(f => f.n),
          reemplazos: filas.filter(f => f.reemplaza).map(f => ({ caja: f.n, antes: lc2(f.c.componentes), ahora: lc2(f.nuevos) })),
          conservan: filas.filter(f => f.c && !f.nuevos).map(f => f.n),
          nuevas: filas.filter(f => f.accion === "crear").map(f => ({ caja: f.n, a: f.destino, comps: lc2(f.nuevos) })),
          conflictos: conflictos.map(x => `${x.n} (${x.posiciones.join(" y ")})`),
          destruirSalvadas: [...destruirSalvadas], destruirNoExiste: [...destruirNoExiste],
          nombres: Object.values(LB_INFO).map(i => `${i.dice} → ${i.nombre}`).concat(nombresNuevos.map(nm => `${nm} → ${adapt.get(nm) || "(NOMBRE NUEVO)"}`))
        };

        let lote = writeBatch(db), ops = 0;
        const op = async fn => { fn(lote); ops++; if(ops >= 380){ await lote.commit(); lote = writeBatch(db); ops = 0; } };
        const reimprimir = [];
        let piezas = 0;

        /* 1) lo que estaba en el rack y ya no aparece → pendientes */
        for(const c of aPendientes) await op(l => l.update(doc(db,"cajas", c.ubicacion), { acomodo2: false, acomodada: false }));

        /* 2) acomodo nuevo */
        for(const f of hacer){
          const base = { rack: RACK, nivel: f.nivel, slot: f.slot, caja: f.n, ubicacion: f.destino,
                         acomodo2: true, acomodada: true, acomodadaPor: getUser(), acomodadaEn: Date.now() };
          let datos;
          if(f.c){
            const { idDoc, ...resto } = f.c;
            datos = { ...resto, ...base, migracion: resto.migracion === undefined ? true : resto.migracion,
                      componentes: f.nuevos ? f.nuevos : (resto.componentes || []) };
            if(f.c.ubicacion !== f.destino) await op(l => l.delete(doc(db,"cajas", f.c.ubicacion)));
          } else {
            datos = { ...base, migracion: true, creadaDesdeRackA: true, componentes: f.nuevos || [] };
          }
          piezas += (datos.componentes || []).reduce((t,x) => t + (Number(x.cantidad)||0), 0);
          await op(l => l.set(doc(db,"cajas", f.destino), datos));
          if(f.c && f.reemplaza) reimprimir.push({ f, datos });
        }

        /* 3) cajas destruidas (salvo las que aparecen en el acomodo nuevo) */
        for(const c of aDestruir){
          await op(l => l.delete(doc(db,"cajas", c.ubicacion)));
          await op(l => l.delete(doc(db,"etiquetas", etqId(etqNumCaja(c)))));
        }
        if(ops) await lote.commit();

        /* 4) historial */
        const base = n => ({ sid: SESION_ID, responsable: getUser(), sinFila: true, ts: Date.now(), fecha: new Date().toLocaleString(), ...n });
        for(const c of aDestruir){
          for(const x of (c.componentes || [])){
            await addHist(base({ accion: "SALIDA", ubicacion: c.ubicacion, nombre: x.nombre, cantidad: Number(x.cantidad) || 0, comentarios: "USADO/RETIRADO - CAJA DESTRUIDA (ACTUALIZACION RACK A)" }));
          }
          await addHist(base({ accion: "ELIMINACION MATERIAL", ubicacion: c.ubicacion, nombre: `CAJA ${c.caja || c.ubicacion} DESTRUIDA (ACTUALIZACION RACK A)`, cantidad: 0, comentarios: "MATERIAL RETIRADO Y CAJA DESTRUIDA" }));
        }
        for(const { f, datos } of reimprimir){
          const antes = (f.c.componentes || []).map(x => `${x.nombre} × ${Number(x.cantidad)||0}`).join(", ") || "VACIA";
          const ahora = (datos.componentes || []).map(x => `${x.nombre} × ${Number(x.cantidad)||0}`).join(", ");
          await addHist(base({ accion: "ACTUALIZACION", ubicacion: f.destino, nombre: `CAJA ${f.n} MATERIAL REEMPLAZADO`, cantidad: 0,
            comentarios: `SEGUN EXCEL. ANTES: ${antes}. AHORA: ${ahora}` }));
          /* la etiqueta física quedó desactualizada: que parpadee hasta confirmarla */
          try{
            const ref = doc(db,"etiquetas", etqId(etqNumCaja(datos)));
            if((await getDoc(ref)).exists()) await updateDoc(ref, { reimprimir: true });
          }catch(e){ console.error(e); }
        }
        await addHist(base({ accion: "ACOMODO CAJA", ubicacion: `ACTUALIZACION RACK ${RACK} DESDE EXCEL · ${hacer.length} CAJAS`, nombre: "Actualización de rack desde Excel", cantidad: piezas,
          comentarios: `${aPendientes.length} A PENDIENTES · ${hacer.length} ACOMODADAS · ${aDestruir.length} DESTRUIDAS` }));

        plCerrar();
        await loadCajas(true);
        if(typeof window.renderListaCajas === "function") window.renderListaCajas();
        if(typeof window.showStock === "function") await window.showStock(true);
        if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
        raMostrarReporte(reporte);
      }catch(e){
        console.error(e);
        alert("Error en la actualización: " + (e && e.message ? e.message : e) + "\nSe descargó un respaldo antes de guardar. Revisa el estado y vuelve a intentar.");
        btn.disabled = false;
      }
    });

  pintar();

  const cuerpo = document.getElementById("plCuerpo");
  cuerpo.addEventListener("change", e => {
    const t = e.target;
    if(t.dataset.ra === "nom"){ adapt.set(nombresNuevos[Number(t.dataset.i)], t.value); pintar(); }
  });
  cuerpo.addEventListener("click", e => {
    if(e.target.dataset && e.target.dataset.ra === "copiar"){
      const txt = Object.values(LB_INFO).map(i => `${i.dice}\t→\t${i.nombre}`).join("\n") + "\n" +
        nombresNuevos.map(nm => `${nm}\t→\t${adapt.get(nm) || "(NOMBRE NUEVO)"}`).join("\n");
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => alert("Lista copiada."), () => prompt("Copia la lista:", txt));
    }
  });
  return true;
};

/* =====================================================
   LISTA DE CAJAS (1 → última) — existentes e inexistentes
   Clic en una caja: ver contenido, quitar material y acomodarla/moverla.
   ===================================================== */

let lcAbierta = null;     // ubicación de la caja abierta en la ventana

function lcEstilos(){
  if(document.getElementById("lcEstilos")) return;
  emEstilos();
  const st = document.createElement("style");
  st.id = "lcEstilos";
  st.textContent = `
.lc-grid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(132px,1fr)); gap:10px; margin-top:12px; }
.lc-tile{ border:1px solid var(--line,#e1e5ea); border-left:4px solid #1f9d55; border-radius:8px; background:#fff !important; color:#151920 !important; padding:9px 10px; cursor:pointer; text-align:left; font:inherit; color:inherit; min-height:74px; display:block; width:100%; }
.lc-tile:hover{ box-shadow:0 8px 18px -10px rgba(15,20,30,.4); transform:translateY(-1px); }
.lc-tile b{ font-family:var(--font-mono,monospace); font-size:15px; display:block; }
.lc-tile small{ display:block; color:#6b7280 !important; font-size:11.5px; line-height:1.35; margin-top:2px; }
.lc-tile.pend{ border-left-color:#facc15; }
.lc-tile.vacia{ border-left-color:#f87171; }
.lc-tile.no{ border-style:dashed; border-left:4px dashed #c4c9d4; background:#f4f5f7 !important; color:#6b7280 !important; }
.lc-tile.no:hover{ background:#fff3ec !important; }
.lc-tile.no small{ color:#9aa1ad !important; font-weight:700; letter-spacing:.6px; }
.lc-tile b, .lc-tile small{ text-transform:none; }
.lc-tile.no .lc-nueva{ color:#ff5a1f !important; font-weight:600; letter-spacing:0; }
.lc-chips{ display:flex; flex-wrap:wrap; gap:8px; margin:8px 0 0; }
.lc-chip{ border-radius:99px; padding:5px 12px; font-size:12.5px; background:#eef1f4; color:#374151; }
.lc-chip b{ font-family:var(--font-mono,monospace); }
.lc-tools{ display:flex; flex-wrap:wrap; gap:10px; margin-top:12px; }
.lc-tools input{ flex:1 1 240px; }
.lc-tools select{ flex:0 0 auto; }
.lc-admin{ margin-top:12px; padding:12px 14px; border-radius:8px; background:#fff8e6; border:1px solid #fde1a1; font-size:13px; display:flex; gap:12px; align-items:center; justify-content:space-between; flex-wrap:wrap; }
.lc-tabla{ width:100%; border-collapse:collapse; margin-top:8px; font-size:13.5px; }
.lc-tabla th{ text-align:left; font-size:11.5px; color:#6b7280; text-transform:uppercase; letter-spacing:.5px; padding:6px 8px; border-bottom:1px solid #e1e5ea; }
.lc-tabla td{ padding:8px; border-bottom:1px solid #eceff2; vertical-align:middle; }
.lc-tabla td.num{ font-family:var(--font-mono,monospace); text-align:right; white-space:nowrap; }
.lc-sec{ margin-top:16px; padding-top:12px; border-top:1px solid #e1e5ea; }
.lc-sec h4{ margin:0 0 6px; font-size:14px; }
.lc-acomodo{ display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; }
.lc-acomodo label{ margin:0 0 3px; }
.lc-btn{ padding:7px 12px !important; }
`;
  document.head.appendChild(st);
}

function lcCajasPorNumero(){
  const mapa = new Map();
  cacheCajas.forEach(c => {
    const k = normCaja(c.caja || "");
    if(k && !mapa.has(k)) mapa.set(k, c);
  });
  return mapa;
}

window.renderListaCajas = function(){

  const cont = document.getElementById("listaCajasCont");
  if(!cont) return;
  lcEstilos();

  const mapa = lcCajasPorNumero();
  let max = 0;
  const otras = [];
  mapa.forEach((c,k) => {
    const n = numeroDeCaja(k);
    if(n !== null){ if(n > max) max = n; } else otras.push(c);
  });

  const txt = (document.getElementById("lcBuscar")?.value || "").trim().toLowerCase();
  const filtro = document.getElementById("lcFiltro")?.value || "todas";

  let existentes = 0, inexistentes = 0, pendientes = 0;
  const tiles = [];

  const resumenCaja = c => {
    const comps = c.componentes || [];
    const pzs = comps.reduce((t,x) => t + (Number(x.cantidad)||0), 0);
    return { comps, pzs };
  };

  for(let n = 1; n <= max; n++){
    const k = normCaja(String(n));
    const c = mapa.get(k);
    if(!c){
      inexistentes++;
      tiles.push({ tipo:"no", k, n, c:null });
    } else {
      existentes++;
      if(esCajaPendiente(c)) pendientes++;
      tiles.push({ tipo:"si", k, n, c });
    }
  }
  otras.sort((a,b) => String(a.caja).localeCompare(String(b.caja), undefined, {numeric:true}))
       .forEach(c => { existentes++; if(esCajaPendiente(c)) pendientes++; tiles.push({ tipo:"si", k:normCaja(c.caja), n:null, c }); });

  const visibles = tiles.filter(t => {
    if(filtro === "existentes" && t.tipo !== "si") return false;
    if(filtro === "inexistentes" && t.tipo !== "no") return false;
    if(filtro === "pendientes" && !(t.c && esCajaPendiente(t.c))) return false;
    if(filtro === "acomodadas" && !(t.c && !esCajaPendiente(t.c))) return false;
    if(!txt) return true;
    if(t.tipo === "no") return ("caja " + t.k).toLowerCase().includes(txt) || String(t.n) === txt;
    const comps = t.c.componentes || [];
    return ("caja " + t.k + " " + (t.c.ubicacion||"")).toLowerCase().includes(txt) ||
      comps.some(x => String(x.nombre||"").toLowerCase().includes(txt) || String(x.pn||"").toLowerCase().includes(txt));
  });

  const resumen = document.getElementById("lcResumen");
  if(resumen){
    setHtmlSiCambia(resumen,
      `<span class="lc-chip"><b>${existentes}</b> existentes</span>` +
      `<span class="lc-chip"><b>${pendientes}</b> pendientes de acomodar</span>` +
      `<span class="lc-chip"><b>${existentes - pendientes}</b> acomodadas</span>` +
      `<span class="lc-chip"><b>${inexistentes}</b> inexistentes (de la 1 a la ${max})</span>`);
  }

  /* panel de actualización (solo admin) */
  const adm = document.getElementById("lcAdmin");
  if(adm){
    if(isAdmin()){
      const r = window.getResumenMigracion();
      adm.innerHTML = `<div class="lc-admin"><div><b>Actualización de migración</b> (solo administrador)<br>` +
        `${r.cajasPorImportar} cajas del Excel por importar · ${r.cajasConLoopbackPorRenombrar} cajas con loopbacks por renombrar · ` +
        `${r.importadas} cajas importadas · ${r.loopbacksEnCajas} loopbacks con nombre NVIDIA en cajas.</div>` +
        `<div style="display:flex;gap:8px;flex-wrap:wrap;"><button type="button" onclick="aplicarActualizacionMigracion()">Previsualizar y actualizar</button><button type="button" onclick="abrirAcomodoMasivo()">Acomodo masivo</button><button type="button" onclick="abrirActualizacionRackA()">Actualizar rack A desde Excel</button><button type="button" class="btn-danger" onclick="bajaCajasEnLote()">Retirar material y destruir cajas (lote)</button>` +
        `<button type="button" class="btn-danger" onclick="revertirNombresLoopbacks()">Regresar loopbacks al nombre anterior</button><button type="button" class="btn-danger" onclick="revertirActualizacionMigracion()">Revertir importación Excel</button></div></div>`;
    } else adm.innerHTML = "";
  }

  if(!visibles.length){
    setHtmlSiCambia(cont, `<p style="color:var(--ink-soft);margin-top:12px;">No hay cajas con ese filtro.</p>`);
  } else {
    const cambioGrid = setHtmlSiCambia(cont, `<div class="lc-grid">` + visibles.map(t => {
      if(t.tipo === "no"){
        return `<div class="lc-tile no" role="button" tabindex="0" data-nueva="${trEscape(t.k)}"><b>CAJA ${trEscape(t.k)}</b><small>INEXISTENTE</small><small class="lc-nueva">+ Agregar caja</small></div>`;
      }
      const c = t.c, { comps, pzs } = resumenCaja(c);
      const pend = esCajaPendiente(c);
      const clase = pend ? "pend" : (comps.length ? "" : "vacia");
      const lugar = pend ? "PENDIENTE DE ACOMODAR" : (c.ubicacion || "");
      return `<div role="button" tabindex="0" class="lc-tile ${clase}" data-ubic="${trEscape(c.ubicacion)}">` +
        `<b>CAJA ${trEscape(c.caja || c.ubicacion)}</b>` +
        `<small>${trEscape(lugar)}</small>` +
        `<small>${comps.length ? `${comps.length} ${comps.length === 1 ? "material" : "materiales"} · ${pzs} pzs` : "vacía"}</small></div>`;
    }).join("") + `</div>`);
    if(cambioGrid){
      cont.querySelectorAll(".lc-tile[data-ubic]").forEach(b =>
        b.addEventListener("click", () => lcAbrir(b.dataset.ubic)));
      cont.querySelectorAll(".lc-tile[data-nueva]").forEach(b =>
        b.addEventListener("click", () => lcCrearCaja(b.dataset.nueva)));
    }
  }

  if(lcAbierta) lcPintarContenido();
  if(typeof window.renderToolRecuperar === "function") window.renderToolRecuperar();
};

function lcCerrar(){
  lcAbierta = null;
  document.getElementById("lcOverlay")?.remove();
}

function lcAbrir(ubicacion){

  const c = cacheCajas.find(x => x.ubicacion === ubicacion);
  if(!c) return;
  lcEstilos();
  lcCerrar();
  lcAbierta = ubicacion;

  const racks = cacheRacks.filter(r => r.status === "active");

  const ov = document.createElement("div");
  ov.className = "em-overlay";
  ov.id = "lcOverlay";
  ov.innerHTML = `
<div class="em-box" style="width:min(680px,100%);">
  <h3 id="lcTitulo"></h3>
  <p class="em-sub" id="lcSub"></p>
  <div id="lcContenido"></div>
  <div class="lc-sec">
    <h4 id="lcAcomodoTitulo"></h4>
    <div class="lc-acomodo">
      <div><label>Rack / Tarima</label><select id="lcRack">${racks.map(r => `<option value="${trEscape(r.nombre)}">${trEscape(nombreRack(r.nombre))}</option>`).join("")}</select></div>
      <div><label>Nivel</label><select id="lcNivel"></select></div>
      <div><label>Slot</label><select id="lcSlot"></select></div>
    </div>
    <div class="em-btns">
      <button type="button" id="lcCerrarBtn" style="background:#e5e7eb;color:#111;">Cerrar</button>
      <button type="button" id="lcAcomodarBtn">Acomodar aquí</button>
    </div>
  </div>
</div>`;
  document.body.appendChild(ov);

  ov.addEventListener("click", e => { if(e.target === ov) lcCerrar(); });
  document.getElementById("lcCerrarBtn").onclick = lcCerrar;

  const selRack = document.getElementById("lcRack");
  const selNivel = document.getElementById("lcNivel");
  const selSlot = document.getElementById("lcSlot");
  const opciones = n => Array.from({length:n}, (_,i) => `<option value="${i+1}">${pad2(i+1)}</option>`).join("");
  const alCambiarRack = () => {
    const r = racks.find(x => x.nombre === selRack.value);
    selNivel.innerHTML = opciones(r ? Number(r.niveles) : 1);
    selSlot.innerHTML = opciones(r ? Number(r.slots) : 1);
  };
  selRack.onchange = alCambiarRack;
  alCambiarRack();
  /* si ya está acomodada, preselecciona su posición actual */
  if(!esCajaPendiente(c) && racks.some(r => r.nombre === c.rack)){
    selRack.value = c.rack; alCambiarRack();
    selNivel.value = String(c.nivel); selSlot.value = String(c.slot);
  }

  document.getElementById("lcAcomodarBtn").onclick = lcAcomodar;
  lcPintarContenido();
}

function lcPintarContenido(){

  const c = cacheCajas.find(x => x.ubicacion === lcAbierta);
  if(!c){ lcCerrar(); return; }

  const pend = esCajaPendiente(c);
  const comps = c.componentes || [];
  const pzs = comps.reduce((t,x) => t + (Number(x.cantidad)||0), 0);

  document.getElementById("lcTitulo").textContent = `Caja ${c.caja || c.ubicacion}`;
  document.getElementById("lcSub").textContent = pend
    ? `Pendiente de acomodar · ${comps.length} materiales · ${pzs} piezas`
    : `Acomodada en ${c.ubicacion} · ${comps.length} materiales · ${pzs} piezas`;
  document.getElementById("lcAcomodoTitulo").textContent = pend ? "Acomodar en una posición" : "Reacomodar (mover a otra posición)";
  document.getElementById("lcAcomodarBtn").textContent = pend ? "Acomodar aquí" : "Mover aquí";

  const cont = document.getElementById("lcContenido");

  const tabla = comps.length
    ? `<table class="lc-tabla"><thead><tr><th>Material</th><th>PN</th><th style="text-align:right">Cant.</th><th>Quitar</th></tr></thead><tbody>` +
      comps.map((x,i) => `<tr><td>${trEscape(x.nombre)}${x.comentarios && x.comentarios !== "NO APLICA" ? `<br><small style="color:#6b7280">${trEscape(x.comentarios)}</small>` : ""}</td>` +
        `<td>${trEscape(x.pn || "NO APLICA")}</td><td class="num">${Number(x.cantidad)||0}</td>` +
        `<td style="white-space:nowrap"><input type="number" min="1" max="${Number(x.cantidad)||0}" placeholder="cant." class="lc-q" data-i="${i}" style="width:74px;padding:6px 8px;">` +
        ` <button type="button" class="lc-btn" data-parcial="${i}">Quitar</button>` +
        ` <button type="button" class="btn-danger" data-todo="${i}">Todo</button></td></tr>`).join("") +
      `</tbody></table>`
    : `<p style="color:#6b7280;">Esta caja está vacía.</p>`;

  const destruir = comps.length ? "" :
    `<div class="lc-sec"><h4>Caja vacía</h4><button type="button" class="btn-danger" id="lcDestruirBtn">Destruir caja</button></div>`;

  const agregar = `<div class="lc-sec"><h4>Agregar material a esta caja</h4>
    <div class="lc-acomodo" style="grid-template-columns:2fr 1.4fr 1fr;">
      <div><label>Material</label><input id="lcAddNombre" list="lcCatalogo" placeholder="Nombre del material" autocomplete="off"></div>
      <div><label>PN (opcional)</label><input id="lcAddPn" placeholder="Número de parte" autocomplete="off"></div>
      <div><label>Cantidad</label><input id="lcAddCant" type="number" min="1" placeholder="0"></div>
    </div>
    <datalist id="lcCatalogo">${(window.getMaterialesCatalogo ? window.getMaterialesCatalogo() : []).map(m => `<option value="${trEscape(m.nombre)}"></option>`).join("")}</datalist>
    <div class="em-btns"><button type="button" id="lcAddBtn">+ Agregar material</button></div></div>`;

  /* conserva lo que se está escribiendo en el formulario de agregar al refrescar */
  const previo = { n: document.getElementById("lcAddNombre")?.value || "", p: document.getElementById("lcAddPn")?.value || "", c: document.getElementById("lcAddCant")?.value || "" };
  cont.innerHTML = tabla + destruir + agregar;
  document.getElementById("lcAddNombre").value = previo.n;
  document.getElementById("lcAddPn").value = previo.p;
  document.getElementById("lcAddCant").value = previo.c;

  cont.querySelectorAll("button[data-parcial]").forEach(b => b.onclick = () => {
    const i = Number(b.dataset.parcial);
    const inp = cont.querySelector(`.lc-q[data-i="${i}"]`);
    const n = parseInt(inp && inp.value);
    if(isNaN(n) || n <= 0){ alert("Escribe cuántas piezas quitar en el campo 'cant.'"); return; }
    lcQuitar(i, n);
  });
  cont.querySelectorAll("button[data-todo]").forEach(b => b.onclick = () => lcQuitar(Number(b.dataset.todo), null));
  const bd = document.getElementById("lcDestruirBtn");
  if(bd) bd.onclick = lcDestruir;
  document.getElementById("lcAddBtn").onclick = lcAgregarMaterial;
}

async function lcQuitar(i, cantidad){

  const c = cacheCajas.find(x => x.ubicacion === lcAbierta);
  const comp = c && (c.componentes || [])[i];
  if(!comp) return;

  const disp = Number(comp.cantidad) || 0;
  let cant = cantidad;
  if(cant === null || cant === undefined){
    if(!confirm(`¿Quitar TODO el material "${comp.nombre}" (${disp} pzs) de la caja ${c.caja || c.ubicacion}?`)) return;
    cant = disp;
  } else if(cant > disp){
    alert(`Solo hay ${disp} piezas de este material en la caja.`);
    return;
  }

  const ok = await window.salidaRapida(lcAbierta, comp.nombre, cant, "QUITADO DESDE LISTA DE CAJAS");
  if(ok){
    window.renderListaCajas();
    if(typeof window.renderRacksPage === "function") window.renderRacksPage();
  }
}

async function lcAgregarMaterial(){

  const nombre = document.getElementById("lcAddNombre").value.trim();
  const pn = document.getElementById("lcAddPn").value.trim();
  const cant = parseInt(document.getElementById("lcAddCant").value);
  if(!nombre || isNaN(cant) || cant <= 0){ alert("Escribe el material y una cantidad mayor a 0"); return; }

  const ok = await window.entradaRapida(lcAbierta, nombre, pn, cant, "AGREGADO DESDE LISTA DE CAJAS", "", "");
  if(ok){
    ["lcAddNombre","lcAddPn","lcAddCant"].forEach(id => { document.getElementById(id).value = ""; });
    window.renderListaCajas();
    if(typeof window.renderRacksPage === "function") window.renderRacksPage();
  }
}

async function lcDestruir(){

  const c = cacheCajas.find(x => x.ubicacion === lcAbierta);
  if(!c) return;
  if((c.componentes || []).length){ alert("Solo se puede destruir una caja vacía. Quita primero su material."); return; }
  if(!confirm(`¿Destruir la caja ${c.caja || c.ubicacion}? Su número quedará como INEXISTENTE.`)) return;

  lcCerrar();
  await borrarCajaRapido(c, `CAJA ${c.caja || c.ubicacion} DESTRUIDA (VACÍA)`, "CAJA VACIA DESTRUIDA DESDE LISTA DE CAJAS");
}

/* Borrado ágil: la pantalla se actualiza al instante (se quita la caja del caché local) y
   los borrados en Firestore (caja, etiqueta, historial) corren EN PARALELO en segundo plano,
   sin volver a descargar toda la colección. Si algo falla, se restaura el caché. */
async function borrarCajaRapido(c, nombreHist, comentarioHist){

  const respaldo = cacheCajas;
  cacheCajas = cacheCajas.filter(x => x.ubicacion !== c.ubicacion);
  if(typeof recomponerToolCrib === "function") recomponerToolCrib();
  window.renderListaCajas();
  if(typeof window.renderRacksPage === "function") window.renderRacksPage();

  try{
    await Promise.all([
      deleteDoc(doc(db,"cajas", c.ubicacion)),
      deleteDoc(doc(db,"etiquetas", etqId(etqNumCaja(c)))).catch(e => console.error(e)),
      addHist({
        ts: Date.now(), sid: SESION_ID, fecha: new Date().toLocaleString(),
        accion: "ELIMINACION MATERIAL", ubicacion: c.ubicacion, nombre: nombreHist,
        cantidad: 0, responsable: getUser(), comentarios: comentarioHist, sinFila: true
      }).catch(e => console.error(e))
    ]);
    return true;
  }catch(e){
    console.error(e);
    alert("Error destruyendo la caja; se restauró la lista.");
    cacheCajas = respaldo;
    window.renderListaCajas();
    if(typeof window.renderRacksPage === "function") window.renderRacksPage();
    return false;
  }
}

/* =====================================================
   BAJA EN LOTE (solo administrador): retira TODO el material de las cajas indicadas
   como SALIDA (material usado/retirado) y después destruye las cajas.
   ===================================================== */
window.bajaCajasEnLote = async function(){

  if(bloquearSiNoAdmin("Solo el administrador puede destruir cajas.")) return;
  await loadCajas();

  const sugeridas = "163, 64, 135, 154, 55, 22, 11, 23, 102, 15, 118, 112, 205, 92, 26, 19";
  const entrada = prompt("Números de caja a vaciar (material como USADO/RETIRADO) y DESTRUIR, separados por coma:", sugeridas);
  if(entrada === null) return;

  const numeros = [...new Set(entrada.split(/[\s,;]+/).map(x => normCaja(x)).filter(Boolean))];
  if(!numeros.length) return;

  const objetivo = [], noExisten = [];
  numeros.forEach(n => {
    const cs = cacheCajas.filter(c => normCaja(c.caja || "") === n);
    if(cs.length) objetivo.push(...cs); else noExisten.push(n);
  });
  if(!objetivo.length){ alert("Ninguna de esas cajas existe: " + noExisten.join(", ")); return; }

  const lineas = objetivo.map(c => {
    const comps = c.componentes || [];
    const pzs = comps.reduce((t,x) => t + (Number(x.cantidad)||0), 0);
    return `• Caja ${c.caja}: ${comps.length} materiales, ${pzs} pzs`;
  });
  const totComp = objetivo.reduce((t,c) => t + (c.componentes||[]).length, 0);
  if(!confirm(
    `Se retirará TODO el material (como SALIDA/USADO) y se DESTRUIRÁN ${objetivo.length} cajas:\n\n` +
    lineas.join("\n") +
    (noExisten.length ? `\n\nNo existen (se omiten): ${noExisten.join(", ")}` : "") +
    `\n\nSalidas a registrar: ${totComp}. Esta acción no se puede deshacer. ¿Continuar?`)) return;

  const respaldo = cacheCajas;
  const ubicaciones = new Set(objetivo.map(c => c.ubicacion));
  cacheCajas = cacheCajas.filter(c => !ubicaciones.has(c.ubicacion));
  if(typeof recomponerToolCrib === "function") recomponerToolCrib();
  window.renderListaCajas();
  if(typeof window.renderRacksPage === "function") window.renderRacksPage();

  const fallas = [];
  await Promise.all(objetivo.map(async c => {
    try{
      const base = { sid: SESION_ID, responsable: getUser(), ubicacion: c.ubicacion, sinFila: true };
      /* 1) salida de cada material */
      await Promise.all((c.componentes || []).map(x => addHist({
        ...base, ts: Date.now(), fecha: new Date().toLocaleString(), accion: "SALIDA",
        nombre: x.nombre, cantidad: Number(x.cantidad) || 0,
        comentarios: "USADO/RETIRADO - BAJA DE CAJA EN LOTE"
      })));
      /* 2) destruir la caja y su etiqueta */
      await Promise.all([
        deleteDoc(doc(db,"cajas", c.ubicacion)),
        deleteDoc(doc(db,"etiquetas", etqId(etqNumCaja(c)))).catch(e => console.error(e)),
        addHist({
          ...base, ts: Date.now(), fecha: new Date().toLocaleString(), accion: "ELIMINACION MATERIAL",
          nombre: `CAJA ${c.caja || c.ubicacion} DESTRUIDA (BAJA EN LOTE)`, cantidad: 0,
          comentarios: "MATERIAL RETIRADO Y CAJA DESTRUIDA EN LOTE"
        })
      ]);
    }catch(e){
      console.error(e);
      fallas.push(c.caja || c.ubicacion);
    }
  }));

  if(fallas.length){
    alert(`Hubo error en las cajas: ${fallas.join(", ")}. Se recargará la lista desde la base.`);
    cacheCajas = respaldo;
    await loadCajas(true);
  } else {
    alert(`Listo: ${objetivo.length} cajas vaciadas y destruidas.`);
  }
  window.renderListaCajas();
  if(typeof window.renderRacksPage === "function") window.renderRacksPage();
  if(typeof window.showStock === "function") window.showStock(true);
};

/* número inexistente → crea la caja (queda PENDIENTE de acomodar) y la abre para agregarle material */
async function lcCrearCaja(numero){

  const caja = normCaja(numero);
  if(cajaNumeroDuplicado(caja)){ alert(`La caja ${caja} ya existe.`); return; }
  if(!confirm(`¿Agregar la caja ${caja}? Se crea vacía y queda como pendiente de acomodar; luego le puedes agregar material.`)) return;

  const ubicacion = buildUbicacion("PEND", 1, 1, caja);
  try{
    const ref = doc(db,"cajas", ubicacion);
    if((await getDoc(ref)).exists()){ alert("Ya existe un registro con ese número."); return; }
    await setDoc(ref, { rack:"PEND", nivel:1, slot:1, caja, ubicacion, componentes:[], migracion:true, creadaDesdeLista:true });
    await loadCajas(true);
    window.renderListaCajas();
    if(typeof window.renderRacksPage === "function") window.renderRacksPage();
    lcAbrir(ubicacion);
  }catch(e){
    console.error(e);
    alert("Error creando la caja");
  }
}

/* =====================================================
   RECUPERAR TOOL CRIB (solo administrador)
   Las cajas que estaban en el rack B (Tool Crib) antes del reinicio de
   pendientes conservan su rack/nivel/slot originales en la base: recuperarlas
   solo les devuelve la marca de "acomodada", y vuelven exactamente a donde estaban.
   ===================================================== */
function cajasToolAntes(){
  return cacheCajas.filter(c => esCajaPendiente(c) && esRackToolCrib(c.rack))
    .sort((a,b) => String(a.caja).localeCompare(String(b.caja), undefined, {numeric:true}));
}

window.renderToolRecuperar = function(){

  const cont = document.getElementById("toolRecuperarCont");
  const card = document.getElementById("seccionToolRecuperar");
  if(!cont || !card) return;

  if(!isAdmin()){ card.style.display = "none"; return; }
  card.style.display = "";
  lcEstilos();

  const lista = cajasToolAntes();
  const piezas = lista.reduce((t,c) => t + (c.componentes||[]).reduce((a,x) => a + (Number(x.cantidad)||0), 0), 0);

  if(!lista.length){
    cont.innerHTML = `<p style="color:var(--ink-soft);">No hay cajas del Tool Crib por recuperar (ya fueron recuperadas o reacomodadas).</p>`;
    return;
  }

  cont.innerHTML =
    `<div class="lc-chips"><span class="lc-chip"><b>${lista.length}</b> cajas</span><span class="lc-chip"><b>${piezas}</b> piezas</span></div>` +
    `<div style="margin:12px 0;"><button type="button" id="toolRecTodo">Recuperar todo el Tool Crib</button></div>` +
    `<div class="table-wrap"><table><thead><tr><th>Caja</th><th>Posición anterior</th><th>Material</th><th></th></tr></thead><tbody>` +
    lista.map(c => `<tr><td><b>${trEscape(c.caja || c.ubicacion)}</b></td><td>${trEscape(c.ubicacion)}</td>` +
      `<td>${(c.componentes||[]).length ? (c.componentes||[]).map(x => `${trEscape(x.nombre)} × ${Number(x.cantidad)||0}`).join("<br>") : `<span style="color:var(--ink-soft)">vacía</span>`}</td>` +
      `<td><button type="button" data-rec="${trEscape(c.ubicacion)}">Recuperar</button></td></tr>`).join("") +
    `</tbody></table></div>`;

  document.getElementById("toolRecTodo").onclick = () => recuperarToolCrib(null);
  cont.querySelectorAll("button[data-rec]").forEach(b => b.onclick = () => recuperarToolCrib(b.dataset.rec));
};

async function recuperarToolCrib(ubicacion){

  if(bloquearSiNoAdmin("Solo el administrador puede recuperar el Tool Crib.")) return;

  const lista = ubicacion ? cajasToolAntes().filter(c => c.ubicacion === ubicacion) : cajasToolAntes();
  if(!lista.length){ alert("No hay cajas por recuperar."); return; }
  if(!confirm(`¿Recuperar ${lista.length} ${lista.length === 1 ? "caja" : "cajas"} del Tool Crib y regresarlas a su posición anterior en el rack B?`)) return;

  try{
    for(let i = 0; i < lista.length; i += 400){
      const lote = writeBatch(db);
      lista.slice(i, i + 400).forEach(c => {
        lote.update(doc(db,"cajas", c.idDoc || c.ubicacion), {
          acomodo2: true, acomodada: true, acomodadaPor: getUser(), acomodadaEn: Date.now(), recuperadaToolCrib: true
        });
      });
      await lote.commit();
    }
    await addHist({
      ts: Date.now(), sid: SESION_ID, fecha: new Date().toLocaleString(),
      accion: "ACOMODO CAJA",
      ubicacion: `TOOL CRIB · ${lista.length} CAJAS RECUPERADAS`,
      nombre: "Recuperación de Tool Crib",
      cantidad: lista.reduce((t,c) => t + (c.componentes||[]).reduce((a,x) => a + (Number(x.cantidad)||0), 0), 0),
      responsable: getUser(), comentarios: "RECUPERACION DE TOOL CRIB A SU POSICION ANTERIOR", sinFila: true
    });
    await loadCajas(true);
    if(typeof window.showStock === "function") await window.showStock(true);
    if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
    alert("Tool Crib recuperado.");
  }catch(e){
    console.error(e);
    alert("Error recuperando el Tool Crib");
  }
}

async function lcAcomodar(){

  const c = cacheCajas.find(x => x.ubicacion === lcAbierta);
  if(!c) return;

  const rack = document.getElementById("lcRack").value;
  const nivel = document.getElementById("lcNivel").value;
  const slot = document.getElementById("lcSlot").value;
  if(!rack){ alert("Elige el rack o tarima de destino"); return; }

  const destino = `${nombreRack(rack)} · nivel ${pad2(nivel)} · slot ${pad2(slot)}`;
  const pend = esCajaPendiente(c);
  if(!confirm(`${pend ? "Acomodar" : "Mover"} la caja ${c.caja || c.ubicacion} en ${destino}?`)) return;

  let ok;
  if(pend) ok = await window.acomodarCajaMigrada(c.ubicacion, rack, nivel, slot);
  else ok = await window.moverCajaUbicacion(c.ubicacion, rack, nivel, slot, null, "REACOMODO DESDE LISTA DE CAJAS");

  if(ok){
    lcCerrar();
    await loadCajas(true);
    window.renderListaCajas();
    if(typeof window.renderRacksPage === "function") window.renderRacksPage();
  }
}


/* =====================
RENDER PÁGINA RACKS & CAJAS
===================== */

window.renderRacksPage = async function(){

  const tablaRacks = document.getElementById("tablaRacks");
  const contBoxes = document.getElementById("cajasPorUbicacion");
  const contadorRacks = document.getElementById("contadorRacks");

  if(!tablaRacks) return;

  await loadRacks();
  await loadCajas();

  const racksTabla = cacheRacks.filter(r => !r.tarima);   // las tarimas no son racks administrables
  if(contadorRacks) contadorRacks.innerText = racksTabla.length;

  // ---- tabla de racks ----
  let html = "";

  racksTabla.forEach(r=>{

    const cajasDelRack = cacheCajas.filter(c => c.rack === r.nombre && !esCajaPendiente(c));
    const totalCajas = cajasDelRack.length;
    const conContenido = cajasDelRack.filter(c => (c.componentes||[]).length > 0).length;

    const badge = r.status === "active"
      ? `<span class="badge badge-active">Active</span>`
      : `<span class="badge badge-inactive">Inactive</span>`;

    html += `
<tr>
<td><b>${r.nombre}</b></td>
<td>${r.niveles}</td>
<td>${r.slots}</td>
<td>${totalCajas}</td>
<td>${conContenido}/${totalCajas}</td>
<td>${badge}</td>
<td>
${r.fijoInactivo ? `<span style="color:var(--ink-soft);font-size:12px;">Material en pendientes</span>` : `<span style="color:var(--ink-soft);font-size:12px;">Activo</span>`}
${isAdmin() ? `<button class="btn-danger" onclick="eliminarRack('${r.nombre}')">🗑</button>` : ""}
</td>
</tr>`;
  });

  setHtmlSiCambia(tablaRacks, html || `<tr><td colspan="7" style="color:var(--ink-soft);">Aún no hay racks registrados</td></tr>`);

  if(typeof window.renderListaCajas === "function") window.renderListaCajas();

  // ---- grid de cajas por ubicación (solo racks activos) ----
  if(contBoxes){

    let gridHtml = "";

    cacheRacks.filter(r => r.status === "active").forEach(r=>{

      gridHtml += `<div class="rack-block">
<div class="rack-block-head">📦 ${nombreRack(r.nombre)} <span>${r.tarima ? "ubicación de tarima" : `${r.niveles} niveles × ${r.slots} slots`}</span></div>`;

      for(let n=1; n<=r.niveles; n++){

        gridHtml += `<div class="level-label">Nivel ${pad2(n)}</div><div class="slot-grid">`;

        for(let s=1; s<=r.slots; s++){

          const slotLabel = `${r.nombre}-${pad2(n)}-${pad2(s)}`;
          const cajas = cajasDeSlot(r.nombre, n, s)
            .sort((a,b) => String(a.caja || a.ubicacion).localeCompare(String(b.caja || b.ubicacion)));

          gridHtml += `
<div class="slot-card">
<div class="slot-card-top">
<b>Slot ${slotLabel}</b>
<button class="slot-add" title="Agregar caja" onclick="crearCajaEnSlot('${r.nombre}',${n},${s})">+</button>
</div>`;

          if(cajas.length === 0){
            gridHtml += `<div class="slot-content"><span class="slot-empty">Sin cajas</span></div>`;
          } else {

            gridHtml += `<div class="caja-list">`;

            cajas.forEach(c=>{

              const cajaLabel = c.caja || c.ubicacion;
              const componentes = c.componentes || [];

              const contenido = componentes.length
                ? componentes.map(comp => `${comp.nombre} ×${comp.cantidad}`).join(", ")
                : `<span class="slot-empty">vacía</span>`;

              gridHtml += `
<div class="caja-item">
<div class="caja-item-top">
<b>Caja ${cajaLabel}</b>
<span class="caja-actions">
<button class="slot-add" title="Agregar componente" onclick="irAEntrada('${c.ubicacion}')">+</button>
${isAdmin() ? `<button class="slot-add slot-del" title="Eliminar caja" onclick="eliminarCaja('${c.ubicacion}')">×</button>` : ""}
</span>
</div>
<div class="slot-content">${contenido}</div>
</div>`;

            });

            gridHtml += `</div>`;
          }

          gridHtml += `</div>`;
        }

        gridHtml += `</div>`;
      }

      gridHtml += `</div>`;
    });

    setHtmlSiCambia(contBoxes, gridHtml || `<p style="color:var(--ink-soft);">No hay racks activos para mostrar.</p>`);
  }

  // ---- VISOR 3D (misma información, en tiempo real) ----
  if(window.Rack3D && typeof window.Rack3D.rebuild === "function"){
    const activos = cacheRacks.filter(r => r.status === "active");
    const firma3D = JSON.stringify([
      activos.map(r => [r.nombre, r.niveles, r.slots, r.status]),
      cacheCajas.map(c => [c.ubicacion, c.caja, c.estado || "", c.tamano || "", c.acomodo2 === true,
        (c.componentes || []).map(x => [x && x.nombre, x && x.cantidad, x && x.pn, x && x.categoria || ""])])
    ]);
    if(firma3D !== window.__firma3D){
      window.__firma3D = firma3D;
      window.Rack3D.rebuild(activos, cacheCajas, true);
    }

    const infoCajas = document.getElementById("contadorCajas3D");
    if(infoCajas){
      const pendientes = cacheCajas.filter(esCajaPendiente);
      const cajasEnRacks = cacheCajas.filter(c => !esCajaPendiente(c) && activos.some(r => r.nombre === c.rack));
      const cajasDelArea = cajasEnRacks.concat(pendientes);   // el material pendiente también está físicamente en el área
      const totalCajas = cajasEnRacks.length;

      const materialesArea = new Set();
      cajasDelArea.forEach(c => (c.componentes||[]).forEach(x => {
        if(x && x.nombre) materialesArea.add(String(x.nombre).toLowerCase().trim());
      }));

      await loadToolCrib();
      const materialesToolCrib = cacheToolCrib.length;

      const plural = (n, uno, varios) => n === 1 ? uno : varios;
      setHtmlSiCambia(infoCajas,
        `<span class="stat-chip"><i class="dot dot-cajas"></i><b>${totalCajas}</b><em>${plural(totalCajas, "caja", "cajas")}</em></span>` +
        (pendientes.length ? `<span class="stat-chip"><i class="dot dot-pend"></i><b>${pendientes.length}</b><em>${plural(pendientes.length, "caja pendiente", "cajas pendientes")} de acomodar</em></span>` : "") +
        `<span class="stat-chip"><i class="dot dot-area"></i><b>${materialesArea.size}</b><em>${plural(materialesArea.size, "material distinto", "materiales distintos")} en el área</em></span>` +
        `<span class="stat-chip"><i class="dot dot-tool"></i><b>${materialesToolCrib}</b><em>${plural(materialesToolCrib, "material distinto", "materiales distintos")} en Tool Crib</em></span>`);
    }
  }

};

window.irAEntrada = function(ubicacion){

  const caja = cacheCajas.find(c => c.ubicacion === ubicacion);

  if(!caja){
    window.location.href = "entrada.html";
    return;
  }

  window.location.href = `entrada.html?rack=${encodeURIComponent(caja.rack)}&nivel=${caja.nivel}&slot=${caja.slot}&caja=${encodeURIComponent(caja.caja || "")}`;
};

/* =====================
IMPRIMIR ETIQUETAS
===================== */

window.printLabels = async function(){

  await loadRacks();
  await loadCajas();

  const activos = cacheRacks.filter(r => r.status === "active");

  if(activos.length === 0){
    alert("No hay racks activos para imprimir etiquetas");
    return;
  }

  const nombresActivos = new Set(activos.map(r => r.nombre));

  const cajasActivas = cacheCajas
    .filter(c => !esCajaPendiente(c) && nombresActivos.has(c.rack))
    .sort((a,b) => a.ubicacion.localeCompare(b.ubicacion));

  if(cajasActivas.length === 0){
    alert("Todavía no hay cajas creadas. Agrégalas primero desde esta página.");
    return;
  }

  let etiquetas = "";

  cajasActivas.forEach(c=>{
    etiquetas += `<div class="etiqueta">${c.ubicacion}</div>`;
  });

  const ventana = window.open("", "_blank");
  ventana.document.write(`
<html><head><title>Etiquetas L10 ALMACEN</title>
<style>
body{ font-family:'Courier New',monospace; margin:20px; }
.etiqueta{
  display:inline-block; width:150px; height:80px; border:2px solid #000;
  border-radius:6px; margin:6px; text-align:center; line-height:80px;
  font-size:22px; font-weight:700;
}
@media print{ .etiqueta{ page-break-inside:avoid; } }
</style></head>
<body>${etiquetas}</body></html>
`);

  ventana.document.close();
  ventana.focus();
  ventana.print();
};

/* =====================
SELECTORES RACK / NIVEL / SLOT (entrada.html)
===================== */

window.initUbicacionSelectors = async function(){

  const rackSelect = document.getElementById("rackSelect");
  const nivelSelect = document.getElementById("nivelSelect");
  const slotSelect = document.getElementById("slotSelect");
  const cajaSelect = document.getElementById("cajaSelect");
  const cajaDisplay = document.getElementById("cajaDisplay");

  if(!rackSelect) return;

  await loadRacks();
  await loadCajas();

  const activos = cacheRacks.filter(r => r.status === "active");

  rackSelect.innerHTML = `<option value="">Seleccionar rack</option>` +
    activos.map(r => `<option value="${r.nombre}">${nombreRack(r.nombre)}</option>`).join("");

  function actualizarCajas(){

    cajaSelect.innerHTML = `<option value="">Caja</option>`;
    cajaDisplay.value = "";

    if(!rackSelect.value || !nivelSelect.value || !slotSelect.value) return;

    const cajas = cajasDeSlot(rackSelect.value, nivelSelect.value, slotSelect.value)
      .sort((a,b) => String(a.caja || a.ubicacion).localeCompare(String(b.caja || b.ubicacion)));

    if(cajas.length === 0){
      cajaSelect.innerHTML = `<option value="">Sin cajas — créala en Racks y Cajas</option>`;
      return;
    }

    cajas.forEach(c=>{
      cajaSelect.innerHTML += `<option value="${c.ubicacion}">Caja ${c.caja || c.ubicacion}</option>`;
    });
  }

  function actualizarDisplay(){
    if(!cajaSelect.value){ cajaDisplay.value = ""; return; }
    const c = cacheCajas.find(x => x.ubicacion === cajaSelect.value);
    cajaDisplay.value = c ? `${c.ubicacion} (caja ${c.caja || c.ubicacion})` : cajaSelect.value;
  }

  rackSelect.onchange = () => {
    const rack = activos.find(r => r.nombre === rackSelect.value);

    nivelSelect.innerHTML = `<option value="">Nivel</option>`;
    slotSelect.innerHTML = `<option value="">Slot</option>`;

    if(rack){
      for(let n=1; n<=rack.niveles; n++){
        nivelSelect.innerHTML += `<option value="${n}">Nivel ${pad2(n)}</option>`;
      }
      for(let s=1; s<=rack.slots; s++){
        slotSelect.innerHTML += `<option value="${s}">Slot ${pad2(s)}</option>`;
      }
      /* una tarima tiene 1 nivel y 1 slot: se seleccionan solos */
      if(Number(rack.niveles) === 1) nivelSelect.value = "1";
      if(Number(rack.slots) === 1) slotSelect.value = "1";
    }

    actualizarCajas();
  };

  nivelSelect.onchange = actualizarCajas;
  slotSelect.onchange = actualizarCajas;
  cajaSelect.onchange = actualizarDisplay;

  // 🔥 precargar desde parámetros de URL (llegando desde racks.html)
  const params = new URLSearchParams(window.location.search);
  const rackParam = params.get("rack");
  const nivelParam = params.get("nivel");
  const slotParam = params.get("slot");
  const cajaParam = params.get("caja");

  if(rackParam){
    rackSelect.value = rackParam;
    rackSelect.onchange();

    if(nivelParam) nivelSelect.value = nivelParam;
    if(slotParam) slotSelect.value = slotParam;

    actualizarCajas();

    if(cajaParam){
      const match = cajasDeSlot(rackParam, nivelParam, slotParam)
        .find(c => String(c.caja || c.ubicacion) === String(cajaParam));
      if(match) cajaSelect.value = match.ubicacion;
    }

    actualizarDisplay();
  }

};

/* =========================================================
   MOVIMIENTOS — sección nueva (movimientos.html)
   -----------------------------------------------------------
   Tres capacidades, todas sobre las mismas colecciones reales:
     1) Mover un material de una caja a otra ("cambiar de caja").
     2) Enviar un material al Tool Crib (colección aparte,
        agregada por material, no por caja).
     3) Mover una caja completa de rack/nivel/slot a otro.
   ========================================================= */

/* Selector genérico de Rack → Nivel → Slot (→ Caja opcional).
   Se puede instanciar varias veces en la misma página con distintos
   ids (origen/destino) sin que se pisen entre sí. */
window.initSelectorGrupo = async function(ids){

  const rackSelect = document.getElementById(ids.rack);
  const nivelSelect = document.getElementById(ids.nivel);
  const slotSelect = document.getElementById(ids.slot);
  const cajaSelect = ids.caja ? document.getElementById(ids.caja) : null;

  if(!rackSelect || !nivelSelect || !slotSelect) return;

  await loadRacks();
  await loadCajas();

  const activos = cacheRacks.filter(r => r.status === "active");

  rackSelect.innerHTML = `<option value="">Rack</option>` +
    activos.map(r => `<option value="${r.nombre}">${nombreRack(r.nombre)}</option>`).join("");

  function actualizarNivelesSlots(){
    const rack = activos.find(r => r.nombre === rackSelect.value);

    nivelSelect.innerHTML = `<option value="">Nivel</option>`;
    slotSelect.innerHTML = `<option value="">Slot</option>`;
    if(cajaSelect) cajaSelect.innerHTML = `<option value="">Caja</option>`;

    if(rack){
      for(let n=1; n<=rack.niveles; n++){
        nivelSelect.innerHTML += `<option value="${n}">Nivel ${pad2(n)}</option>`;
      }
      for(let s=1; s<=rack.slots; s++){
        slotSelect.innerHTML += `<option value="${s}">Slot ${pad2(s)}</option>`;
      }
      /* una tarima tiene 1 nivel y 1 slot: se seleccionan solos */
      if(Number(rack.niveles) === 1) nivelSelect.value = "1";
      if(Number(rack.slots) === 1) slotSelect.value = "1";
    }
  }

  function actualizarCajas(){
    if(!cajaSelect) return;
    cajaSelect.innerHTML = `<option value="">Caja</option>`;
    if(!rackSelect.value || !nivelSelect.value || !slotSelect.value) return;

    const cajas = cajasDeSlot(rackSelect.value, nivelSelect.value, slotSelect.value)
      .sort((a,b) => String(a.caja || a.ubicacion).localeCompare(String(b.caja || b.ubicacion), undefined, {numeric:true}));

    if(cajas.length === 0){
      cajaSelect.innerHTML = `<option value="">Sin cajas en este slot</option>`;
      return;
    }

    cajas.forEach(c=>{
      cajaSelect.innerHTML += `<option value="${c.ubicacion}">Caja ${c.caja || c.ubicacion}</option>`;
    });
  }

  rackSelect.onchange = () => { actualizarNivelesSlots(); actualizarCajas(); };
  nivelSelect.onchange = actualizarCajas;
  slotSelect.onchange = actualizarCajas;
};

/* Devuelve la ubicación armada a partir de un grupo rack/nivel/slot
   (sin caja): usado para el destino al mover una caja completa. */
window.leerRackNivelSlot = function(ids){
  const rack = document.getElementById(ids.rack)?.value || "";
  const nivel = document.getElementById(ids.nivel)?.value || "";
  const slot = document.getElementById(ids.slot)?.value || "";
  return { rack, nivel, slot };
};

/* =====================
   1) BUSCADOR GLOBAL DE MATERIALES (por nombre, PN o número de caja)
   Usado tanto por "Movimiento entre cajas" como por "Tool Crib".
   ===================== */
window.buscarOcurrenciasMaterial = async function(query, soloMaterial){

  await loadCajas();

  query = String(query || "").toLowerCase().trim();
  if(!query) return [];

  const resultados = [];

  cacheCajas.forEach(c=>{
    (c.componentes || []).forEach(comp=>{
      const nombre = String(comp.nombre || "");
      const pn = String(comp.pn || "");
      const matchNombre = nombre.toLowerCase().includes(query) ||
        (pn && pn.toLowerCase() !== "no aplica" && pn.toLowerCase().includes(query));
      const numCaja = parseConsultaCaja(query);
      const matchCaja = soloMaterial === true ? false : numCaja !== null
        ? normEtiquetaCajaBusqueda(c.caja || "") === numCaja
        : (String(c.ubicacion || "").toLowerCase().includes(query) ||
           String(c.caja || "").toLowerCase().includes(query));

      if(matchNombre || matchCaja){
        resultados.push({
          ubicacion: c.ubicacion,
          rack: c.rack, nivel: c.nivel, slot: c.slot, caja: c.caja || c.ubicacion,
          nombre: comp.nombre, pn: comp.pn, cantidad: comp.cantidad
        });
      }
    });
  });

  return resultados.slice(0, 30);
};

/* =====================
   2) MOVER MATERIAL DE UNA CAJA A OTRA
   Descuenta (o borra) el material en la caja de origen y lo suma
   (o crea) en la caja de destino. Cambia por completo su registro
   de ubicación. Queda registrado en Historial.
   ===================== */
window.moverMaterialEntreCajas = async function(ubicacionOrigen, nombreMaterial, ubicacionDestino, cantidad, comentarios){

  nombreMaterial = String(nombreMaterial || "").trim();
  cantidad = parseInt(cantidad);
  comentarios = comentarios || "NO APLICA";

  if(!ubicacionOrigen || !ubicacionDestino || !nombreMaterial || isNaN(cantidad) || cantidad <= 0){
    alert("Selecciona material, cantidad y destino válidos");
    return false;
  }

  if(ubicacionOrigen === ubicacionDestino){
    alert("El origen y el destino son la misma caja");
    return false;
  }

  try{

    const origenRef = doc(db,"cajas",ubicacionOrigen);
    const origenSnap = await getDoc(origenRef);
    if(!origenSnap.exists()){ alert("La caja de origen ya no existe"); return false; }

    const destinoRef = doc(db,"cajas",ubicacionDestino);
    const destinoSnap = await getDoc(destinoRef);
    if(!destinoSnap.exists()){ alert("La caja de destino ya no existe"); return false; }

    let compOrigen = origenSnap.data().componentes || [];
    const idxOrigen = compOrigen.findIndex(c => String(c.nombre).toLowerCase() === nombreMaterial.toLowerCase());

    if(idxOrigen < 0){ alert("Ese material ya no está en la caja de origen"); return false; }
    if((compOrigen[idxOrigen].cantidad || 0) < cantidad){
      alert("Sin stock suficiente en el origen. Disponible: " + compOrigen[idxOrigen].cantidad);
      return false;
    }

    const pnMaterial = compOrigen[idxOrigen].pn || "NO APLICA";
    const medidaMaterial = compOrigen[idxOrigen].medida || "";

    compOrigen[idxOrigen].cantidad -= cantidad;
    if(compOrigen[idxOrigen].cantidad <= 0) compOrigen.splice(idxOrigen,1);

    let compDestino = destinoSnap.data().componentes || [];
    const idxDestino = compDestino.findIndex(c => String(c.nombre).toLowerCase() === nombreMaterial.toLowerCase());

    if(idxDestino >= 0){
      compDestino[idxDestino].cantidad = (compDestino[idxDestino].cantidad || 0) + cantidad;
      compDestino[idxDestino].responsable = getUser();
    } else {
      compDestino.push({
        nombre: nombreMaterial, pn: pnMaterial, cantidad,
        comentarios, responsable: getUser(), medida: medidaMaterial
      });
    }

    await updateDoc(origenRef, { componentes: compOrigen });
    await updateDoc(destinoRef, { componentes: compDestino });

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "MOVIMIENTO MATERIAL",
      ubicacion: `${ubicacionOrigen} → ${ubicacionDestino}`,
      nombre: nombreMaterial,
      cantidad,
      responsable: getUser(),
      comentarios
    });

    await loadCajas(true);
    if(typeof window.showStock === "function") await window.showStock(true);
    if(typeof window.renderRacksPage === "function") await window.renderRacksPage();

    alert(`Material movido de ${ubicacionOrigen} a ${ubicacionDestino}`);
    return true;

  }catch(e){
    console.error(e);
    alert("Error moviendo el material");
    return false;
  }

};

/* =====================
   3) TOOL CRIB — envío de materiales
   Colección aparte ("toolcrib"), un documento por material
   (agregado, no por caja). Descuenta del origen igual que una salida.
   ===================== */

let cacheToolCrib = [];
let cacheScrap = [];

function claveMaterial(nombre){
  return String(nombre || "").toLowerCase().trim().replace(/[\/\\]/g,"-");
}

/* Tool Crib = lo que hay en las cajas del RACK 2 (automático) + los materiales
   que ya estaban registrados en la colección "toolcrib" (antes del rack B).
   Los dos se suman por material. */
let cacheToolCribLegacy = [];

function cajasToolCrib(){
  return cacheCajas.filter(c => esEnToolCrib(c));
}

function recomponerToolCrib(){
  const mapa = new Map();

  cacheToolCribLegacy.forEach(m => {
    mapa.set(claveMaterial(m.nombre), {
      idDoc: m.idDoc, nombre: m.nombre, pn: m.pn || "NO APLICA",
      cantidad: Number(m.cantidad) || 0, cantLegacy: Number(m.cantidad) || 0, cantRack: 0,
      ultimaUbicacion: m.ultimaUbicacion || "", responsable: m.responsable || "",
      comentarios: m.comentarios || "", fecha: m.fecha || ""
    });
  });

  cajasToolCrib().forEach(c => {
    (c.componentes || []).forEach(x => {
      const cant = Number(x.cantidad) || 0;
      if(cant <= 0) return;
      const key = claveMaterial(x.nombre);
      const ub = `CAJA ${c.caja || c.ubicacion} · ${c.ubicacion}`;
      let e = mapa.get(key);
      if(!e){
        e = { idDoc:key, nombre:x.nombre, pn:"NO APLICA", cantidad:0, cantLegacy:0, cantRack:0,
              ultimaUbicacion:"", responsable:"", comentarios:"", fecha:"" };
        mapa.set(key, e);
      }
      e.cantidad += cant;
      e.cantRack += cant;
      if(x.pn && x.pn !== "NO APLICA") e.pn = x.pn;
      e.ultimaUbicacion = e.ultimaUbicacion && e.ultimaUbicacion.includes(ub) ? e.ultimaUbicacion
        : (e.cantRack === cant ? ub : e.ultimaUbicacion + " | " + ub);
      if(x.responsable) e.responsable = x.responsable;
      if(x.comentarios && x.comentarios !== "NO APLICA") e.comentarios = x.comentarios;
    });
  });

  cacheToolCrib = [...mapa.values()].sort((a,b) => String(a.nombre).localeCompare(String(b.nombre)));
  return cacheToolCrib;
}

async function loadToolCrib(force){
  if(!force && cacheToolCrib.length > 0) return cacheToolCrib;
  const snapshot = await getDocs(collection(db,"toolcrib"));
  cacheToolCribLegacy = snapshot.docs.map(d => ({ idDoc:d.id, ...d.data() }));
  return recomponerToolCrib();
}

async function loadScrap(force){
  if(!force && cacheScrap.length > 0) return cacheScrap;
  const snapshot = await getDocs(collection(db,"scrap"));
  cacheScrap = snapshot.docs.map(d => ({ idDoc:d.id, ...d.data() }));
  cacheScrap.sort((a,b) => String(a.nombre).localeCompare(String(b.nombre)));
  return cacheScrap;
}

/* Intenta liberar (borrar) una caja que se quedó vacía después de mover su
   material. Si le queda otro material, ofrece moverlo a otra caja para
   poder liberar esta. Devuelve true si la caja terminó libre/borrada. */
async function intentarLiberarCaja(ubicacion){

  const ref = doc(db,"cajas",ubicacion);
  const snap = await getDoc(ref);
  if(!snap.exists()) return true;

  let componentes = snap.data().componentes || [];

  if(componentes.length === 0){
    await deleteDoc(ref);
    return true;
  }

  const otros = componentes.map(c => `${c.nombre} (${c.cantidad})`).join(", ");
  const mover = confirm(
    `La caja ${ubicacion} todavía tiene otro material: ${otros}.\n` +
    `No puedes llevarte la caja vacía si sigue teniendo material.\n\n` +
    `¿Quieres mover ese material restante a otra caja para poder liberar esta?`
  );
  if(!mover) return false;

  const destino = prompt("¿A qué caja quieres mover el material restante? (formato RACK-NIVEL-SLOT-CAJA)");
  if(!destino || !destino.trim()) return false;

  const destinoUb = destino.trim().toUpperCase();
  if(destinoUb === ubicacion){ alert("Elige una caja distinta a la de origen"); return false; }

  for(const c of [...componentes]){
    await window.moverMaterialEntreCajas(ubicacion, c.nombre, destinoUb, c.cantidad, "Reubicado para liberar la caja de origen");
  }

  const freshSnap = await getDoc(ref);
  if(freshSnap.exists() && (freshSnap.data().componentes||[]).length === 0){
    await deleteDoc(ref);
    return true;
  }

  return false;
}

/* ---------- helpers del RACK 2 (Tool Crib) ---------- */

/* Caja del rack B donde cae el material suelto (sin caja). Si el rack B está
   vacío se crea una caja nueva en 2-01-01. */
async function cajaSueltaToolCrib(){
  await loadCajas(true);
  const lista = cajasToolCrib().sort((a,b) =>
    String(a.caja || a.ubicacion).localeCompare(String(b.caja || b.ubicacion), undefined, { numeric:true }));
  if(lista.length) return lista[0].ubicacion;

  const numero = siguienteNumeroCaja();
  const ubic = buildUbicacion(RACK_TOOLCRIB, 1, 1, numero);
  await setDoc(doc(db,"cajas",ubic), {
    rack: RACK_TOOLCRIB, nivel: 1, slot: 1, caja: numero, ubicacion: ubic,
    componentes: [], migracion: false, acomodo2: true
  });
  return ubic;
}

/* Slot del rack B con menos cajas (para las cajas que llegan completas) */
function slotToolCribLibre(){
  const cuenta = {};
  cajasToolCrib().forEach(c => { const k = c.nivel + "-" + c.slot; cuenta[k] = (cuenta[k] || 0) + 1; });
  const rk = cacheRacks.find(r => esRackToolCrib(r.nombre));
  const nN = parseInt(rk && rk.niveles) || 1;
  const nS = parseInt(rk && rk.slots) || 1;
  let mejor = { nivel:1, slot:1, n: Infinity };
  for(let nivel = 1; nivel <= nN; nivel++){
    for(let slot = 1; slot <= nS; slot++){
      const n = cuenta[nivel + "-" + slot] || 0;
      if(n < mejor.n) mejor = { nivel, slot, n };
    }
  }
  return mejor;
}

/* suma material a una lista de componentes (por nombre) */
function sumarAComponentes(comps, nuevos){
  nuevos.forEach(m => {
    const i = comps.findIndex(x => String(x.nombre).toLowerCase() === String(m.nombre).toLowerCase());
    if(i >= 0){
      comps[i].cantidad = (Number(comps[i].cantidad) || 0) + m.cantidad;
      if(m.pn && m.pn !== "NO APLICA") comps[i].pn = m.pn;
      comps[i].responsable = getUser();
    } else {
      comps.push({ nombre: m.nombre, pn: m.pn || "NO APLICA", cantidad: m.cantidad,
                   comentarios: m.comentarios || "NO APLICA", responsable: getUser() });
    }
  });
  return comps;
}

/* Descuenta material del Tool Crib: primero de las cajas del rack B y, si
   falta, del registro anterior (colección "toolcrib"). */
async function descontarDeToolCrib(nombre, cantidad){
  let falta = cantidad;
  const key = claveMaterial(nombre);

  for(const c of cajasToolCrib()){
    if(falta <= 0) break;
    const ref = doc(db,"cajas",c.ubicacion);
    const snap = await getDoc(ref);
    if(!snap.exists()) continue;
    const comps = snap.data().componentes || [];
    const idx = comps.findIndex(x => claveMaterial(x.nombre) === key);
    if(idx < 0) continue;
    const q = Math.min(falta, Number(comps[idx].cantidad) || 0);
    if(q <= 0) continue;
    comps[idx].cantidad = (Number(comps[idx].cantidad) || 0) - q;
    if(comps[idx].cantidad <= 0) comps.splice(idx,1);
    await updateDoc(ref, { componentes: comps });
    falta -= q;
  }

  if(falta > 0){
    const cribRef = doc(db,"toolcrib",key);
    const cribSnap = await getDoc(cribRef);
    if(cribSnap.exists()){
      const rest = (Number(cribSnap.data().cantidad) || 0) - falta;
      if(rest <= 0) await deleteDoc(cribRef);
      else await updateDoc(cribRef, { cantidad: rest });
    }
  }
  return true;
}

/* =====================
   ENVÍO A TOOL CRIB (el material se guarda en el RACK 2)
   conservarCaja = true  → la caja se queda en el rack (aunque quede vacía).
   conservarCaja = false → se intenta liberar/borrar la caja del rack; si
   tiene otro material, se ofrece reubicarlo primero (ver intentarLiberarCaja).
   ===================== */
window.enviarATooCrib = async function(ubicacionOrigen, nombreMaterial, cantidad, comentarios, conservarCaja){

  nombreMaterial = String(nombreMaterial || "").trim();
  cantidad = parseInt(cantidad);
  comentarios = comentarios || "NO APLICA";
  conservarCaja = (conservarCaja === false) ? false : true;

  if(!ubicacionOrigen || !nombreMaterial || isNaN(cantidad) || cantidad <= 0){
    alert("Selecciona material y cantidad válidos");
    return false;
  }

  try{

    const origenRef = doc(db,"cajas",ubicacionOrigen);
    const origenSnap = await getDoc(origenRef);
    if(!origenSnap.exists()){ alert("La caja de origen ya no existe"); return false; }
    if(esEnToolCrib(origenSnap.data())){ alert("Ese material ya está en Tool Crib (rack B)"); return false; }

    let componentes = origenSnap.data().componentes || [];
    const idx = componentes.findIndex(c => String(c.nombre).toLowerCase() === nombreMaterial.toLowerCase());

    if(idx < 0){ alert("Ese material ya no está en esa caja"); return false; }
    if((componentes[idx].cantidad || 0) < cantidad){
      alert("Sin stock suficiente. Disponible: " + componentes[idx].cantidad);
      return false;
    }

    const pnMaterial = componentes[idx].pn || "NO APLICA";

    // caja del rack B que lo recibe
    const ubicacionToolCrib = await cajaSueltaToolCrib();
    const destRef = doc(db,"cajas",ubicacionToolCrib);
    const destSnap = await getDoc(destRef);
    const compsDest = sumarAComponentes(destSnap.exists() ? (destSnap.data().componentes || []) : [],
      [{ nombre: nombreMaterial, pn: pnMaterial, cantidad, comentarios }]);

    componentes[idx].cantidad -= cantidad;
    if(componentes[idx].cantidad <= 0) componentes.splice(idx,1);

    const loteEnvio = writeBatch(db);
    loteEnvio.update(origenRef, { componentes });
    loteEnvio.update(destRef, { componentes: compsDest });
    await loteEnvio.commit();

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "ENVIO TOOL CRIB",
      ubicacion: ubicacionOrigen,
      nombre: nombreMaterial,
      cantidad,
      responsable: getUser(),
      comentarios
    });

    let cajaLiberada = false;
    if(!conservarCaja){
      cajaLiberada = await intentarLiberarCaja(ubicacionOrigen);
    }

    await loadCajas(true);
    await loadToolCrib(true);
    if(typeof window.showStock === "function") await window.showStock(true);
    if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
    if(typeof window.renderToolCrib === "function") await window.renderToolCrib(true);

    alert(`${cantidad} × ${nombreMaterial} enviado(s) a Tool Crib (rack B, caja ${ubicacionToolCrib})` +
      (conservarCaja ? "" : (cajaLiberada ? ". La caja quedó liberada del rack." : ". La caja se conservó porque aún tiene material.")));
    return true;

  }catch(e){
    console.error(e);
    alert("Error enviando material a Tool Crib");
    return false;
  }

};

/* =====================
   TOOL CRIB POR CAJA
   -------------------------------------------------------
   Permite buscar una caja, ver su material y enviar TODO o solo una parte
   (material y cantidad) al Tool Crib, con o sin la caja.
   ===================== */

/* Consulta tipo "CAJA 20" / "caja20" / "cj 20" / "caja #20": devuelve el número de caja
   normalizado ("20", "05", "A-5") o null si el texto no tiene esa forma. */
function parseConsultaCaja(q){
  const m = String(q || "").trim().match(/^(?:caja|cj|box)\s*#?\s*([^\s]+)$/i);
  return m ? normEtiquetaCajaBusqueda(m[1]) : null;
}
function normEtiquetaCajaBusqueda(t){
  t = String(t ?? "").trim().toUpperCase().replace(/[\/\\]/g,"-");
  return /^\d+$/.test(t) ? String(parseInt(t,10)).padStart(2,"0") : t;
}

/* Busca cajas por número de caja o ubicación (también las pendientes de acomodar). */
window.buscarCajasToolCrib = async function(query, listarTodas){

  await loadCajas();

  query = String(query || "").toLowerCase().trim();
  if(!query && listarTodas !== true) return [];

  const numCaja = parseConsultaCaja(query);   // "CAJA 20" → solo la caja 20

  return cacheCajas
    .filter(c => !esEnToolCrib(c))   // lo del rack B ya está en Tool Crib
    .filter(c => !query ? true : numCaja !== null
      ? normEtiquetaCajaBusqueda(c.caja || "") === numCaja
      : (String(c.ubicacion || "").toLowerCase().includes(query) ||
         String(c.caja || "").toLowerCase().includes(query)))
    .sort((a,b) => String(a.caja || a.ubicacion).localeCompare(String(b.caja || b.ubicacion), undefined, {numeric:true}))
    .slice(0, query ? 30 : 300)
    .map(c => ({
      ubicacion: c.ubicacion,
      caja: c.caja || c.ubicacion,
      pendiente: esCajaPendiente(c),
      materiales: (c.componentes || []).length,
      piezas: (c.componentes || []).reduce((t,x) => t + (Number(x.cantidad)||0), 0)
    }));
};

/* Contenido actual (fresco) de una caja, para confirmar qué material tiene. */
window.getDetalleCaja = async function(ubicacion){

  await loadCajas(true);

  const c = cacheCajas.find(x => x.ubicacion === ubicacion);
  if(!c) return null;

  return {
    ubicacion: c.ubicacion,
    caja: c.caja || c.ubicacion,
    pendiente: esCajaPendiente(c),
    componentes: (c.componentes || []).map(x => ({
      nombre: x.nombre,
      pn: x.pn || "NO APLICA",
      cantidad: Number(x.cantidad) || 0
    }))
  };
};

/* Cajas a las que se puede reasignar material (cajas ya acomodadas, distintas de la de origen). */
window.getCajasParaReasignar = async function(ubicacionExcluida){

  await loadCajas(true);

  return cacheCajas
    .filter(c => !esCajaPendiente(c) && c.ubicacion !== ubicacionExcluida)
    .sort((a,b) => String(a.ubicacion).localeCompare(String(b.ubicacion), undefined, {numeric:true}))
    .map(c => ({
      ubicacion: c.ubicacion,
      caja: c.caja || c.ubicacion,
      materiales: (c.componentes || []).length
    }));
};

/* Envía material de una caja al Tool Crib en una sola operación atómica.
     seleccion          → [{ nombre, cantidad }] lo que se envía
     conCaja            → true: la caja también se va al Tool Crib (se borra del rack)
     ubicacionReasignar → caja destino del material que NO se envía cuando conCaja=true
                          (ese material queda sin caja y debe reasignarse) */
window.enviarCajaToolCrib = async function(ubicacionOrigen, seleccion, conCaja, ubicacionReasignar, comentarios){

  comentarios = (comentarios || "").trim() || "NO APLICA";
  conCaja = conCaja === true;

  if(!ubicacionOrigen || !Array.isArray(seleccion) || seleccion.length === 0){
    alert("Selecciona al menos un material para enviar");
    return false;
  }

  try{

    const origenRef = doc(db,"cajas",ubicacionOrigen);
    const origenSnap = await getDoc(origenRef);
    if(!origenSnap.exists()){ alert("La caja de origen ya no existe"); return false; }

    const dataOrigen = origenSnap.data();
    if(esEnToolCrib(dataOrigen)){ alert("Esa caja ya está en Tool Crib (rack B)"); return false; }
    const compsOrigen = dataOrigen.componentes || [];

    const pedido = new Map();
    for(const s of seleccion){
      const q = parseInt(s.cantidad);
      if(isNaN(q) || q <= 0){ alert(`Cantidad inválida para ${s.nombre}`); return false; }
      pedido.set(String(s.nombre).toLowerCase(), q);
    }

    const enviados = [];
    const restantes = [];

    for(const c of compsOrigen){
      const disp = Number(c.cantidad) || 0;
      const q = pedido.get(String(c.nombre).toLowerCase()) || 0;
      if(q > disp){ alert(`Sin stock suficiente de ${c.nombre}. Disponible: ${disp}`); return false; }
      if(q > 0) enviados.push({ comp:c, cantidad:q });
      if(disp - q > 0) restantes.push({ ...c, cantidad: disp - q });
    }

    if(enviados.length !== pedido.size){
      alert("Alguno de los materiales ya no está en la caja. Vuelve a seleccionar la caja.");
      return false;
    }

    const debeReasignar = conCaja && restantes.length > 0;
    let destRef = null, destSnap = null;

    if(debeReasignar){
      if(!ubicacionReasignar || ubicacionReasignar === ubicacionOrigen){
        alert("Indica a qué otra caja se reasignará el material que queda sin caja");
        return false;
      }
      destRef = doc(db,"cajas",ubicacionReasignar);
      destSnap = await getDoc(destRef);
      if(!destSnap.exists()){ alert("La caja de reasignación ya no existe"); return false; }
    }

    const lote = writeBatch(db);
    const fecha = new Date().toLocaleString();

    // --- Tool Crib = rack B ---
    let ubicacionToolCrib;

    if(conCaja){
      // la caja se va completa al rack B (con el material enviado)
      const { nivel, slot } = slotToolCribLibre();
      const etiquetaCaja = normCaja(dataOrigen.caja || ubicacionOrigen);
      ubicacionToolCrib = buildUbicacion(RACK_TOOLCRIB, nivel, slot, etiquetaCaja);
      const cribCajaRef = doc(db,"cajas",ubicacionToolCrib);
      const yaExiste = await getDoc(cribCajaRef);
      if(yaExiste.exists()){ alert("Ya existe esa caja en el rack B"); return false; }

      lote.set(cribCajaRef, {
        rack: RACK_TOOLCRIB, nivel, slot, caja: etiquetaCaja, ubicacion: ubicacionToolCrib,
        componentes: enviados.map(e => ({
          ...e.comp, cantidad: e.cantidad, responsable: getUser(), comentarios
        })),
        estado: dataOrigen.estado || null,
        tamano: dataOrigen.tamano || null,
        capacidad: (typeof dataOrigen.capacidad === "number") ? dataOrigen.capacidad : null,
        migracion: false,
        acomodada: true,
        acomodo2: true
      });
      lote.delete(origenRef);
    } else {
      // material suelto: entra a una caja del rack B; la caja de origen se queda en su lugar
      ubicacionToolCrib = await cajaSueltaToolCrib();
      const sueltaRef = doc(db,"cajas",ubicacionToolCrib);
      const sueltaSnap = await getDoc(sueltaRef);
      const compsSuelta = sumarAComponentes(sueltaSnap.exists() ? (sueltaSnap.data().componentes || []) : [],
        enviados.map(e => ({ nombre: e.comp.nombre, pn: e.comp.pn || "NO APLICA", cantidad: e.cantidad, comentarios })));
      lote.update(sueltaRef, { componentes: compsSuelta });
      lote.update(origenRef, { componentes: restantes });
    }

    // --- material que queda sin caja → reasignado a otra caja ---
    if(debeReasignar){
      const compsDest = destSnap.data().componentes || [];
      restantes.forEach(r => {
        const i = compsDest.findIndex(x => String(x.nombre).toLowerCase() === String(r.nombre).toLowerCase());
        if(i >= 0){
          compsDest[i].cantidad = (Number(compsDest[i].cantidad)||0) + r.cantidad;
          compsDest[i].responsable = getUser();
        } else {
          compsDest.push({ ...r, responsable: getUser() });
        }
      });
      lote.update(destRef, { componentes: compsDest });
    }

    await lote.commit();

    // --- historial ---
    const cajaCompleta = conCaja && restantes.length === 0;
    for(const e of enviados){
      await addHist({
        ts: Date.now(), sid: SESION_ID, fecha,
        accion: "ENVIO TOOL CRIB",
        ubicacion: ubicacionOrigen,
        nombre: e.comp.nombre,
        cantidad: e.cantidad,
        responsable: getUser(),
        comentarios: comentarios + (conCaja ? " · ENVIADO CON CAJA" : "") + (cajaCompleta ? " (CAJA COMPLETA)" : "")
      });
    }
    if(debeReasignar){
      for(const r of restantes){
        await addHist({
          ts: Date.now(), sid: SESION_ID, fecha,
          accion: "MOVIMIENTO MATERIAL",
          ubicacion: `${ubicacionOrigen} → ${ubicacionReasignar}`,
          nombre: r.nombre,
          cantidad: r.cantidad,
          responsable: getUser(),
          comentarios: "Reasignado: la caja de origen se envió a Tool Crib"
        });
      }
    }

    await loadCajas(true);
    await loadToolCrib(true);
    if(typeof window.showStock === "function") await window.showStock(true);
    if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
    if(typeof window.renderToolCrib === "function") await window.renderToolCrib(true);

    const piezas = enviados.reduce((t,e) => t + e.cantidad, 0);
    alert(
      (cajaCompleta
        ? `La caja ${ubicacionOrigen} se envió a Tool Crib (rack B: ${ubicacionToolCrib}) con todo su material (${piezas} pzs).`
        : `${piezas} pzs enviadas a Tool Crib (rack B: ${ubicacionToolCrib}) desde ${ubicacionOrigen}` +
          (conCaja ? ` junto con la caja.` : `. La caja se conservó en su lugar.`)) +
      (debeReasignar ? `\nEl material restante se reasignó a ${ubicacionReasignar}.` : "")
    );
    return true;

  }catch(e){
    console.error(e);
    alert("Error enviando la caja a Tool Crib");
    return false;
  }

};

/* Regresar material del Tool Crib al almacén — total o parcial — hacia
   una caja ya existente o hacia una caja nueva (rack/nivel/slot elegidos). */
window.regresarDeToolCrib = async function(nombreMaterial, cantidad, destino){

  nombreMaterial = String(nombreMaterial || "").trim();
  cantidad = parseInt(cantidad);

  if(!nombreMaterial || isNaN(cantidad) || cantidad <= 0 || !destino){
    alert("Selecciona material, cantidad y destino válidos");
    return false;
  }

  try{

    await loadCajas(true);
    await loadToolCrib(true);
    const cribData = cacheToolCrib.find(m => claveMaterial(m.nombre) === claveMaterial(nombreMaterial));

    if(!cribData){ alert("Ese material ya no está en Tool Crib"); return false; }

    if((cribData.cantidad || 0) < cantidad){
      alert("Sin stock suficiente en Tool Crib. Disponible: " + cribData.cantidad);
      return false;
    }

    let ubicacionDestino;

    if(destino.nueva){
      const { rack, nivel, slot, caja } = destino.nueva;
      if(!rack || !nivel || !slot || !caja){
        alert("Completa rack, nivel, slot y número de caja del destino nuevo");
        return false;
      }
      ubicacionDestino = buildUbicacion(rack, nivel, slot, normCaja(caja));
      const destSnap = await getDoc(doc(db,"cajas",ubicacionDestino));
      if(destSnap.exists()){ alert("Ya existe una caja con ese número en ese slot"); return false; }

      await setDoc(doc(db,"cajas",ubicacionDestino), {
        rack, nivel: parseInt(nivel), slot: parseInt(slot), caja: normCaja(caja), ubicacion: ubicacionDestino,
        migracion: false,
        acomodo2: true,
        componentes: [{
          nombre: nombreMaterial, pn: cribData.pn || "NO APLICA", cantidad,
          comentarios: "Regresado de Tool Crib", responsable: getUser()
        }]
      });

    } else if(destino.existente){
      ubicacionDestino = destino.existente;
      const destRef = doc(db,"cajas",ubicacionDestino);
      const destSnap = await getDoc(destRef);
      if(!destSnap.exists()){ alert("La caja de destino ya no existe"); return false; }

      let componentes = destSnap.data().componentes || [];
      const idx = componentes.findIndex(c => String(c.nombre).toLowerCase() === nombreMaterial.toLowerCase());

      if(idx >= 0){
        componentes[idx].cantidad = (componentes[idx].cantidad || 0) + cantidad;
        componentes[idx].responsable = getUser();
      } else {
        componentes.push({
          nombre: nombreMaterial, pn: cribData.pn || "NO APLICA", cantidad,
          comentarios: "Regresado de Tool Crib", responsable: getUser()
        });
      }

      await updateDoc(destRef, { componentes });

    } else {
      alert("Indica si el destino es una caja existente o una caja nueva");
      return false;
    }

    await descontarDeToolCrib(nombreMaterial, cantidad);

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "REGRESO TOOL CRIB",
      ubicacion: ubicacionDestino,
      nombre: nombreMaterial,
      cantidad,
      responsable: getUser(),
      comentarios: "Regreso desde Tool Crib"
    });

    await loadCajas(true);
    await loadToolCrib(true);
    if(typeof window.showStock === "function") await window.showStock(true);
    if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
    if(typeof window.renderToolCrib === "function") await window.renderToolCrib(true);

    alert(`${cantidad} × ${nombreMaterial} regresado(s) al almacén, caja ${ubicacionDestino}`);
    return true;

  }catch(e){
    console.error(e);
    alert("Error regresando material del Tool Crib");
    return false;
  }

};

/* Tabla del Tool Crib — por MATERIAL, no por caja */
window.renderToolCrib = async function(force){

  const tabla = document.getElementById("tablaToolCrib");
  if(!tabla) return;

  await loadToolCrib(force);

  let html = "";

  cacheToolCrib.forEach(m=>{
    html += `
<tr>
<td>${m.nombre || ""}</td>
<td>${(m.pn && m.pn !== "NO APLICA") ? m.pn : "—"}</td>
<td>${m.cantidad || 0}</td>
<td>${m.ultimaUbicacion || ""}</td>
<td>${m.responsable || ""}</td>
<td>${m.comentarios || ""}</td>
<td>${m.fecha || ""}</td>
</tr>`;
  });

  tabla.innerHTML = html || `<tr><td colspan="7" style="color:var(--ink-soft);">Sin materiales en Tool Crib</td></tr>`;

};

window.getToolCribCatalogo = async function(force){
  await loadToolCrib(force);
  return cacheToolCrib;
};

/* =====================
   SCRAP — envío definitivo de material (desde una caja o desde Tool Crib)
   ===================== */
window.enviarAScrap = async function(origenTipo, origenId, nombreMaterial, cantidad, comentarios){

  nombreMaterial = String(nombreMaterial || "").trim();
  cantidad = parseInt(cantidad);
  comentarios = comentarios || "NO APLICA";

  if(!origenTipo || !origenId || !nombreMaterial || isNaN(cantidad) || cantidad <= 0){
    alert("Selecciona material y cantidad válidos");
    return false;
  }

  try{

    let pnMaterial = "NO APLICA";
    let ubicacionTexto = origenId;

    if(origenTipo === "caja"){

      const origenRef = doc(db,"cajas",origenId);
      const origenSnap = await getDoc(origenRef);
      if(!origenSnap.exists()){ alert("La caja de origen ya no existe"); return false; }

      let componentes = origenSnap.data().componentes || [];
      const idx = componentes.findIndex(c => String(c.nombre).toLowerCase() === nombreMaterial.toLowerCase());

      if(idx < 0){ alert("Ese material ya no está en esa caja"); return false; }
      if((componentes[idx].cantidad || 0) < cantidad){
        alert("Sin stock suficiente. Disponible: " + componentes[idx].cantidad);
        return false;
      }

      pnMaterial = componentes[idx].pn || "NO APLICA";
      componentes[idx].cantidad -= cantidad;
      if(componentes[idx].cantidad <= 0) componentes.splice(idx,1);

      await updateDoc(origenRef, { componentes });

    } else if(origenTipo === "toolcrib"){

      await loadCajas(true);
      await loadToolCrib(true);
      const cribData = cacheToolCrib.find(m => claveMaterial(m.nombre) === claveMaterial(nombreMaterial));
      if(!cribData){ alert("Ese material ya no está en Tool Crib"); return false; }

      if((cribData.cantidad || 0) < cantidad){
        alert("Sin stock suficiente en Tool Crib. Disponible: " + cribData.cantidad);
        return false;
      }

      pnMaterial = cribData.pn || "NO APLICA";
      ubicacionTexto = "Tool Crib";
      await descontarDeToolCrib(nombreMaterial, cantidad);

    } else {
      alert("Origen inválido");
      return false;
    }

    const key = claveMaterial(nombreMaterial);
    const scrapRef = doc(db,"scrap",key);
    const scrapSnap = await getDoc(scrapRef);

    if(scrapSnap.exists()){
      await updateDoc(scrapRef, {
        cantidad: (scrapSnap.data().cantidad || 0) + cantidad,
        pn: (pnMaterial && pnMaterial !== "NO APLICA") ? pnMaterial : (scrapSnap.data().pn || "NO APLICA"),
        ultimaUbicacion: ubicacionTexto,
        responsable: getUser(),
        comentarios,
        fecha: new Date().toLocaleString()
      });
    } else {
      await setDoc(scrapRef, {
        nombre: nombreMaterial, pn: pnMaterial, cantidad,
        ultimaUbicacion: ubicacionTexto,
        responsable: getUser(),
        comentarios,
        fecha: new Date().toLocaleString()
      });
    }

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "ENVIO SCRAP",
      ubicacion: ubicacionTexto,
      nombre: nombreMaterial,
      cantidad,
      responsable: getUser(),
      comentarios
    });

    await loadCajas(true);
    await loadToolCrib(true);
    await loadScrap(true);
    if(typeof window.showStock === "function") await window.showStock(true);
    if(typeof window.renderRacksPage === "function") await window.renderRacksPage();
    if(typeof window.renderToolCrib === "function") await window.renderToolCrib(true);
    if(typeof window.renderScrap === "function") await window.renderScrap(true);

    alert(`${cantidad} × ${nombreMaterial} enviado(s) a Scrap`);
    return true;

  }catch(e){
    console.error(e);
    alert("Error enviando material a Scrap");
    return false;
  }

};

window.renderScrap = async function(force){

  const tabla = document.getElementById("tablaScrap");
  if(!tabla) return;

  await loadScrap(force);

  let html = "";

  cacheScrap.forEach(m=>{
    html += `
<tr>
<td>${m.nombre || ""}</td>
<td>${(m.pn && m.pn !== "NO APLICA") ? m.pn : "—"}</td>
<td>${m.cantidad || 0}</td>
<td>${m.ultimaUbicacion || ""}</td>
<td>${m.responsable || ""}</td>
<td>${m.comentarios || ""}</td>
<td>${m.fecha || ""}</td>
</tr>`;
  });

  tabla.innerHTML = html || `<tr><td colspan="7" style="color:var(--ink-soft);">Sin materiales en Scrap</td></tr>`;

};

/* =====================
   4) MOVER UNA CAJA COMPLETA de rack/nivel/slot a otro
   Conserva el número/etiqueta de caja (o usa uno nuevo si se indica)
   y todo su contenido; cambia únicamente su ubicación.
   ===================== */
window.moverCajaUbicacion = async function(ubicacionOrigen, rackDestino, nivelDestino, slotDestino, cajaDestinoLabel, comentarios){

  comentarios = comentarios || "NO APLICA";

  if(!ubicacionOrigen || !rackDestino || !nivelDestino || !slotDestino){
    alert("Selecciona la caja de origen y el rack/nivel/slot de destino");
    return false;
  }

  try{

    const origenRef = doc(db,"cajas",ubicacionOrigen);
    const origenSnap = await getDoc(origenRef);
    if(!origenSnap.exists()){ alert("La caja de origen ya no existe"); return false; }

    const dataOrigen = origenSnap.data();

    if(esCajaPendiente(dataOrigen)){
      alert("Esta caja es material de migración pendiente de acomodar. Acomódala desde Racks y Cajas: abre la rejilla (slot) donde va y escribe su número.");
      return false;
    }

    const etiqueta = normCaja(cajaDestinoLabel || dataOrigen.caja || dataOrigen.ubicacion);

    if(!etiqueta){ alert("Número de caja de destino inválido"); return false; }

    const ubicacionDestino = buildUbicacion(rackDestino, nivelDestino, slotDestino, etiqueta);

    if(ubicacionDestino === ubicacionOrigen){
      alert("El destino es igual al origen");
      return false;
    }

    const destinoRef = doc(db,"cajas",ubicacionDestino);
    const destinoSnap = await getDoc(destinoRef);
    if(destinoSnap.exists()){
      alert("Ya existe una caja con ese número en el slot de destino");
      return false;
    }

    await setDoc(destinoRef, {
      rack: rackDestino,
      nivel: parseInt(nivelDestino),
      slot: parseInt(slotDestino),
      caja: etiqueta,
      ubicacion: ubicacionDestino,
      componentes: dataOrigen.componentes || [],
      estado: dataOrigen.estado || null,
      tamano: dataOrigen.tamano || null,
      capacidad: (typeof dataOrigen.capacidad === "number") ? dataOrigen.capacidad : null,
      // conserva si venía de la migración (ya acomodada) o si es caja nueva
      migracion: dataOrigen.migracion === true ? true : false,
      ...(dataOrigen.acomodada === true ? { acomodada: true } : {}),
      acomodo2: true          // una caja que se puede mover ya está acomodada
    });

    await deleteDoc(origenRef);

    const totalPiezas = (dataOrigen.componentes || []).reduce((s,x)=> s + (Number(x.cantidad)||0), 0);

    await addHist({
      ts: Date.now(),
      sid: SESION_ID,
      fecha: new Date().toLocaleString(),
      accion: "MOVIMIENTO CAJA",
      ubicacion: `${ubicacionOrigen} → ${ubicacionDestino}`,
      nombre: "Caja completa",
      cantidad: totalPiezas,
      responsable: getUser(),
      comentarios
    });

    await loadCajas(true);
    if(typeof window.renderRacksPage === "function") await window.renderRacksPage();

    alert(`Caja movida de ${ubicacionOrigen} a ${ubicacionDestino}`);
    return true;

  }catch(e){
    console.error(e);
    alert("Error moviendo la caja");
    return false;
  }

};


/* =====================================================
   ETIQUETAS DE CAJA — control físico ↔ digital
   -----------------------------------------------------
   - Cada caja tiene una etiqueta (colección "etiquetas", un documento
     por número de caja). Se crea sola para las cajas nuevas y para las
     que ya estaban registradas.
   - Cada entrada / salida / movimiento de material en una caja agrega un
     renglón a la tabla de su etiqueta (fecha, material #, cantidad,
     total restante, firma).
   - Si a una caja se le mete un material que no está en su etiqueta física
     (o cambia su nombre / PN / medida), la etiqueta queda "pendiente" y
     parpadea hasta que alguien confirme que ya se cambió la física.
   ===================================================== */

let cacheEtiquetas = [];
let etqListo = false;
let etqSincronizando = false;

const ETQ_NA = "N/A";

function etqNorm(t){ return String(t ?? "").trim().replace(/\s+/g," ").toUpperCase(); }

function etqVal(t){
  const v = String(t ?? "").trim();
  if(!v || /^(NO APLICA|N\/A|NA)$/i.test(v)) return ETQ_NA;
  return v.toUpperCase();
}

/* número/etiqueta de la caja: "53", "A-01"… (único en todo el almacén) */
function etqNumCaja(c){
  return normCaja((c && c.caja) || String((c && c.ubicacion) || "").split("-").pop());
}
function etqId(caja){ return normCaja(caja) || "SIN-NUMERO"; }

function etqMatsDeCaja(c){
  return (c.componentes || [])
    .filter(x => x && x.nombre)
    .map(x => ({
      nombre: etqNorm(x.nombre),
      pn: etqVal(x.pn),
      medida: etqVal(x.medida),
      cant: Number(x.cantidad) || 0
    }));
}

/* Lo que debe mostrar la etiqueta de una caja ahora mismo */
function etqVista(c){

  const id = etqId(etqNumCaja(c));
  const d = cacheEtiquetas.find(e => e.idDoc === id);
  const actuales = etqMatsDeCaja(c);
  const impresos = (d && d.materiales) || [];

  const lista = [];
  const motivos = [];

  impresos.forEach(m => {
    const act = actuales.find(a => a.nombre === m.nombre);
    lista.push({
      nombre: m.nombre,
      pn: etqVal(m.pn),
      medida: etqVal(m.medida),
      cant0: Number(m.cant0) || 0,
      actual: act ? act.cant : 0
    });
  });

  actuales.forEach(a => {
    const ya = lista.find(m => m.nombre === a.nombre);
    if(!ya){
      lista.push({ nombre: a.nombre, pn: a.pn, medida: a.medida, cant0: a.cant, actual: a.cant, nuevo: true });
      if(d) motivos.push(`Material nuevo en la caja: ${a.nombre}`);
    } else if(d && (ya.pn !== a.pn || ya.medida !== a.medida)){
      ya.pn = a.pn;
      ya.medida = a.medida;
      motivos.push(`Cambió el PN o la medida de: ${a.nombre}`);
    }
  });

  if(d && d.reimprimir) motivos.push("Se corrigió el nombre de un material");

  /* con más de 3 materiales la etiqueta es genérica ("MÁS DE 3 MATERIALES EN ESTA CAJA"):
     si ya era así, agregar o renombrar materiales no obliga a cambiarla */
  if(impresos.length > 3 && lista.length > 3) motivos.length = 0;

  const filas = ((d && d.filas) || []).slice().sort((x, y) => (x.ts || 0) - (y.ts || 0));

  return {
    caja: id,
    cajaTxt: String(c.caja || id),
    ubicacion: c.ubicacion,
    materiales: lista,
    filas,
    pendiente: motivos.length > 0,
    motivos,
    tieneDoc: !!d
  };
}

function etqCompararCajas(a, b){
  return String(a.cajaTxt).localeCompare(String(b.cajaTxt), undefined, { numeric: true });
}

window.getEtiquetas = function(){
  return cacheCajas.map(etqVista).sort(etqCompararCajas);
};

window.prepararEtiquetas = async function(){
  await loadCajas(false);
  if(!etqListo){
    try{
      const s = await getDocs(collection(db,"etiquetas"));
      cacheEtiquetas = s.docs.map(d => ({ idDoc: d.id, ...d.data() }));
      etqListo = true;
    }catch(e){
      console.error("Etiquetas (lectura):", e);
    }
  }
  etqSincronizar();
};

/* Crea la etiqueta de toda caja que todavía no tiene (incluye las ya registradas) */
async function etqSincronizar(){

  etqPintarAviso();

  if(!etqListo || etqSincronizando || !cacheCajas.length) return;

  const faltan = cacheCajas.filter(c => !cacheEtiquetas.some(e => e.idDoc === etqId(etqNumCaja(c))));
  if(!faltan.length) return;

  etqSincronizando = true;

  try{
    for(const c of faltan){
      const id = etqId(etqNumCaja(c));
      const ref = doc(db,"etiquetas",id);
      const s = await getDoc(ref);
      if(s.exists()) continue;
      await setDoc(ref, {
        caja: String(c.caja || id),
        materiales: etqMatsDeCaja(c).map(m => ({ nombre: m.nombre, pn: m.pn, medida: m.medida, cant0: m.cant })),
        filas: [],
        filasAnt: [],
        reimprimir: false,
        creada: Date.now()
      });
    }
  }catch(e){
    console.error("Etiquetas (sincronizar):", e);
  }

  etqSincronizando = false;
}

/* Cada movimiento del historial pasa por aquí: se guarda y, si afecta una
   caja, se agrega su renglón a la tabla de la etiqueta. */
async function addHist(mov){
  const ref = await addDoc(collection(db,"historial"), mov);
  try{
    await etqRegistrarMov(mov);
  }catch(e){
    console.error("Etiquetas (movimiento):", e);
  }
  return ref;
}

function etqFechaCorta(ts){
  const d = new Date(ts || Date.now());
  const p = n => String(n).padStart(2,"0");
  return `${p(d.getDate())}/${p(d.getMonth()+1)}/${String(d.getFullYear()).slice(-2)}`;
}

async function etqRegistrarMov(mov){

  if(!mov || mov.sinFila) return;

  const A = String(mov.accion || "");
  const nombre = etqNorm(mov.nombre);
  const cant = Math.abs(Number(mov.cantidad) || 0);
  if(!nombre) return;

  let efectos = [];

  if(A === "ENTRADA" || A === "REGRESO TOOL CRIB"){
    efectos = [{ ubic: mov.ubicacion, signo: +1, cant }];
  } else if(A === "SALIDA" || A === "ENVIO TOOL CRIB" || A === "ENVIO SCRAP" || A === "ELIMINACION MATERIAL"){
    efectos = [{ ubic: mov.ubicacion, signo: -1, cant }];
  } else if(A === "MOVIMIENTO MATERIAL"){
    const partes = String(mov.ubicacion || "").split("→").map(x => x.trim());
    if(partes.length === 2) efectos = [
      { ubic: partes[0], signo: -1, cant },
      { ubic: partes[1], signo: +1, cant }
    ];
  } else if(A === "ACTUALIZACION"){
    const dl = Number(mov.delta) || 0;
    if(dl !== 0) efectos = [{ ubic: mov.ubicacion, signo: dl > 0 ? +1 : -1, cant: Math.abs(dl) }];
  }

  for(const ef of efectos){

    if(!ef.ubic || ef.cant <= 0) continue;

    const cajaSnap = await getDoc(doc(db,"cajas", ef.ubic));
    if(!cajaSnap.exists()) continue;           // p. ej. "Tool Crib" o caja ya liberada

    const dc = cajaSnap.data();
    const id = etqId(etqNumCaja(dc));
    const comp = (dc.componentes || []).find(x => etqNorm(x.nombre) === nombre);
    const total = comp ? (Number(comp.cantidad) || 0) : 0;

    const ref = doc(db,"etiquetas", id);
    const eSnap = await getDoc(ref);

    if(!eSnap.exists()){
      // etiqueta aún no creada: se arma con lo que había ANTES de este movimiento
      const mats = etqMatsDeCaja(dc).map(m => ({ nombre: m.nombre, pn: m.pn, medida: m.medida, cant0: m.cant }));
      const antes = total - ef.signo * ef.cant;
      const m0 = mats.find(m => m.nombre === nombre);
      if(m0) m0.cant0 = Math.max(0, antes);
      else if(antes > 0) mats.push({ nombre, pn: ETQ_NA, medida: ETQ_NA, cant0: antes });
      await setDoc(ref, { caja: String(dc.caja || id), materiales: mats, filas: [], filasAnt: [], reimprimir: false, creada: Date.now() });
    }

    const fila = {
      id: Math.random().toString(36).slice(2, 8),
      ts: mov.ts || Date.now(),
      fecha: etqFechaCorta(mov.ts),
      nom: nombre,
      tipo: ef.signo > 0 ? "+" : "-",
      cant: ef.cant,
      total,
      firma: trNombreBonito(mov.responsable || getUser())
    };

    await updateDoc(ref, { filas: arrayUnion(fila) });
  }
}

/* El material se renombró: la etiqueta física quedó desactualizada */
async function etqRenombrar(cajaNum, viejo, nuevo){

  try{

    const ref = doc(db,"etiquetas", etqId(cajaNum));
    const s = await getDoc(ref);
    if(!s.exists()) return;

    const d = s.data();
    const vk = etqNorm(viejo), nk = etqNorm(nuevo);

    const mats = (d.materiales || []).map(m => ({ ...m }));
    const iv = mats.findIndex(m => m.nombre === vk);

    if(iv >= 0){
      const inn = mats.findIndex((m, j) => j !== iv && m.nombre === nk);
      if(inn >= 0){
        mats[inn].cant0 = (Number(mats[inn].cant0) || 0) + (Number(mats[iv].cant0) || 0);
        mats.splice(iv, 1);
      } else {
        mats[iv].nombre = nk;
      }
    }

    const filas = (d.filas || []).map(f => f.nom === vk ? { ...f, nom: nk } : f);

    await updateDoc(ref, { materiales: mats, filas, reimprimir: true });

  }catch(e){
    console.error("Etiquetas (renombrar):", e);
  }
}

/* Confirmar que la etiqueta FÍSICA ya se reemplazó por la nueva:
   la etiqueta nueva queda como base y su tabla empieza vacía. */
window.confirmarEtiquetaFisica = async function(cajaId){

  try{

    const c = cacheCajas.find(x => etqId(etqNumCaja(x)) === cajaId);
    if(!c){ alert("La caja ya no existe"); return false; }

    const v = etqVista(c);
    const actuales = etqMatsDeCaja(c);

    const orden = v.materiales.filter(m => actuales.some(a => a.nombre === m.nombre)).map(m => m.nombre);
    actuales.forEach(a => { if(!orden.includes(a.nombre)) orden.push(a.nombre); });

    const materiales = orden.map(n => {
      const a = actuales.find(x => x.nombre === n);
      return { nombre: n, pn: a.pn, medida: a.medida, cant0: a.cant };
    });

    const ref = doc(db,"etiquetas", cajaId);
    const prev = await getDoc(ref);
    const pd = prev.exists() ? prev.data() : {};

    await setDoc(ref, {
      caja: String(c.caja || cajaId),
      materiales,
      filas: [],
      filasAnt: (pd.filasAnt || []).concat(pd.filas || []).slice(-200),
      reimprimir: false,
      confirmada: Date.now(),
      confirmadaPor: getUser()
    }, { merge: true });

    return true;

  }catch(e){
    console.error(e);
    alert("No se pudo confirmar el cambio de etiqueta");
    return false;
  }
};

/* Parpadeo en el menú lateral cuando hay etiquetas por cambiar */
function etqPintarAviso(){

  if(!document.getElementById("etqEstilos")){
    const st = document.createElement("style");
    st.id = "etqEstilos";
    st.textContent = `
@keyframes etqBlink{ 0%,100%{ background:rgba(255,90,31,0); } 50%{ background:rgba(255,90,31,.6); } }
.sidebar a.etq-parpadeo{ animation:etqBlink 1s ease-in-out infinite; }
.etq-badge{ margin-left:auto; background:#ff5a1f; color:#fff; border-radius:99px; font-size:11px; font-weight:700; padding:2px 8px; line-height:1.4; }
`;
    document.head.appendChild(st);
  }

  const n = cacheCajas.filter(c => etqVista(c).pendiente).length;
  window.etqPendientes = n;

  document.querySelectorAll('.sidebar a[href="etiquetas.html"]').forEach(a => {
    a.classList.toggle("etq-parpadeo", n > 0);
    let b = a.querySelector(".etq-badge");
    if(n > 0){
      if(!b){ b = document.createElement("span"); b.className = "etq-badge"; a.appendChild(b); }
      b.textContent = n;
      b.title = n + " etiqueta(s) por cambiar físicamente";
    } else if(b){
      b.remove();
    }
  });
}

document.addEventListener("DOMContentLoaded", () => setTimeout(etqPintarAviso, 600));


/* =====================================================
   TIEMPO REAL + NOTIFICACIONES FLOTANTES
   -----------------------------------------------------
   - Escucha en vivo (onSnapshot) cajas, racks, Tool Crib y Scrap:
     cualquier cambio de cualquier usuario se refleja al instante
     en la pantalla de todos, sin recargar.
   - Cada movimiento nuevo del historial muestra una notificación
     discreta a la derecha: quién lo hizo y qué hizo.
   ===================================================== */

const TR_TOAST_MS = 6500;      // cuánto dura cada aviso en pantalla
const TR_TOAST_MAX = 4;        // máximo de avisos apilados a la vez
const TR_VENTANA_MS = 60000;   // tolerancia de reloj entre equipos

const TR_ACCIONES = {
  "ENTRADA":             { icono:"⬇️", verbo:"registró una entrada", tu:"registraste una entrada", color:"#1f9d55" },
  "SALIDA":              { icono:"⬆️", verbo:"registró una salida", tu:"registraste una salida", color:"#ff5a1f" },
  "MOVIMIENTO MATERIAL": { icono:"🔀", verbo:"movió material", tu:"moviste material", color:"#3b82f6" },
  "MOVIMIENTO CAJA":     { icono:"📦", verbo:"movió una caja completa", tu:"moviste una caja completa", color:"#3b82f6" },
  "ACOMODO CAJA":        { icono:"📍", verbo:"acomodó una caja de migración", tu:"acomodaste una caja de migración", color:"#0ea5e9" },
  "ENVIO TOOL CRIB":     { icono:"🧰", verbo:"envió a Tool Crib", tu:"enviaste a Tool Crib", color:"#a855f7" },
  "REGRESO TOOL CRIB":   { icono:"↩️", verbo:"regresó de Tool Crib", tu:"regresaste de Tool Crib", color:"#a855f7" },
  "ENVIO SCRAP":         { icono:"🗑️", verbo:"envió a Scrap", tu:"enviaste a Scrap", color:"#e5484d" },
  "ELIMINACION MATERIAL":{ icono:"❌", verbo:"eliminó material", tu:"eliminaste material", color:"#e5484d" },
  "ACTUALIZACION":       { icono:"✏️", verbo:"actualizó un material", tu:"actualizaste un material", color:"#ffb703" }
};

function trEscape(t){
  return String(t ?? "").replace(/[&<>"']/g, ch => (
    { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]
  ));
}

/* roberto.figueroa@empresa.com -> "Roberto Figueroa" */
function trNombreBonito(email){
  const base = String(email || "").split("@")[0] || "Alguien";
  return base.split(/[._-]+/).filter(Boolean)
    .map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(" ") || "Alguien";
}

function trInyectarEstilos(){
  if(document.getElementById("trEstilos")) return;
  const st = document.createElement("style");
  st.id = "trEstilos";
  st.textContent = `
#trToasts{position:fixed;right:16px;bottom:16px;z-index:100000;display:flex;flex-direction:column;
  gap:8px;width:300px;max-width:calc(100vw - 32px);pointer-events:none;}
.tr-toast{pointer-events:auto;cursor:pointer;display:flex;gap:10px;align-items:flex-start;
  background:rgba(18,21,27,.94);color:#f3f4f6;border:1px solid #2a3140;border-left:4px solid var(--c,#ff5a1f);
  border-radius:10px;padding:9px 12px;box-shadow:0 6px 20px rgba(0,0,0,.28);
  font:12.5px/1.35 var(--font-body,'Inter',-apple-system,Segoe UI,sans-serif);
  animation:trIn .28s ease-out both;backdrop-filter:blur(4px);}
.tr-toast.saliendo{animation:trOut .25s ease-in both;}
.tr-toast .tr-ico{font-size:16px;line-height:1.2;flex:none;}
.tr-toast .tr-quien{font-weight:700;color:#fff;}
.tr-toast .tr-det{color:#c9ced8;word-break:break-word;}
.tr-toast .tr-det b{color:#fff;font-weight:600;}
.tr-toast .tr-ubi{display:block;margin-top:2px;color:#9aa1ad;font-size:11px;
  font-family:var(--font-mono,'JetBrains Mono',Consolas,monospace);}
@keyframes trIn{from{opacity:0;transform:translateX(24px);}to{opacity:1;transform:none;}}
@keyframes trOut{from{opacity:1;transform:none;}to{opacity:0;transform:translateX(24px);}}
@media (prefers-reduced-motion:reduce){.tr-toast,.tr-toast.saliendo{animation:none;}}
@media (max-width:600px){#trToasts{right:8px;bottom:8px;}}
`;
  document.head.appendChild(st);
}

function trContenedor(){
  let c = document.getElementById("trToasts");
  if(!c){
    trInyectarEstilos();
    c = document.createElement("div");
    c.id = "trToasts";
    c.setAttribute("aria-live","polite");
    document.body.appendChild(c);
  }
  return c;
}

function trCerrarToast(el){
  if(!el || el.classList.contains("saliendo")) return;
  el.classList.add("saliendo");
  setTimeout(() => el.remove(), 260);
}

function trMostrarToast(mov){

  if(!document.body) return;

  const cfg = TR_ACCIONES[mov.accion] || { icono:"🔔", verbo:"hizo un movimiento", tu:"hiciste un movimiento", color:"#ff5a1f" };
  const esMio = mov.sid && mov.sid === SESION_ID;
  const quien = esMio ? "Tú" : trNombreBonito(mov.responsable);

  const cant = (mov.cantidad !== undefined && mov.cantidad !== null && mov.cantidad !== "")
    ? `<b>${trEscape(mov.cantidad)}</b> × ` : "";
  const detalle = (mov.accion === "MOVIMIENTO CAJA" || mov.accion === "ACOMODO CAJA")
    ? `${cant}pzs en total`
    : `${cant}<b>${trEscape(mov.nombre || "")}</b>`;

  const el = document.createElement("div");
  el.className = "tr-toast";
  el.style.setProperty("--c", cfg.color);
  el.title = "Clic para cerrar";
  el.innerHTML = `
<span class="tr-ico">${cfg.icono}</span>
<div>
  <div><span class="tr-quien">${trEscape(quien)}</span> ${esMio ? (cfg.tu || cfg.verbo) : cfg.verbo}</div>
  <div class="tr-det">${detalle}</div>
  ${mov.ubicacion ? `<span class="tr-ubi">${trEscape(mov.ubicacion)}</span>` : ""}
</div>`;

  const cont = trContenedor();
  cont.appendChild(el);

  // limita cuántos se apilan
  const activos = cont.querySelectorAll(".tr-toast:not(.saliendo)");
  if(activos.length > TR_TOAST_MAX) trCerrarToast(activos[0]);

  el.addEventListener("click", () => trCerrarToast(el));
  setTimeout(() => trCerrarToast(el), TR_TOAST_MS);
}

/* ---------- refresco de las vistas abiertas ---------- */

let trTimer = null;
let trTimerRacks = null;

function trEditando(){
  const a = document.activeElement;
  return !!a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName);
}

function trProgramarRefresco(){
  clearTimeout(trTimer);
  trTimer = setTimeout(trRefrescarVistas, 250);
}

async function trRefrescarVistas(){

  try{

    // Inventario
    if(document.getElementById("tabla") && typeof window.showStock === "function"
       && /stock\.html$/i.test(location.pathname)){
      await window.showStock(false);
      const buscador = document.getElementById("valor");
      if(buscador && buscador.value && typeof window.liveSearch === "function") window.liveSearch();
    }

    // Tool Crib / Scrap (tablas y listas desplegables de Movimientos)
    if(typeof window.renderToolCrib === "function") await window.renderToolCrib(false);
    if(typeof window.renderScrap === "function") await window.renderScrap(false);
    if(typeof window.cargarSelectRegreso === "function" && document.getElementById("regresoMaterial")){
      await window.cargarSelectRegreso();
    }
    if(typeof window.cargarSelectScrapTool === "function" && document.getElementById("scrapToolMaterial")){
      await window.cargarSelectScrapTool();
    }

    // Categorías
    if(typeof window.filtrarCategorias === "function" && document.getElementById("catBuscar")){
      await window.filtrarCategorias();
    }

    // Etiquetas
    if(typeof window.renderEtiquetas === "function" && document.getElementById("etqGrid")){
      window.renderEtiquetas();
    }

    // Racks y visor 3D
    trRefrescarRacks();

  }catch(e){
    console.error("Error refrescando vistas en tiempo real:", e);
  }
}

/* El visor 3D se reconstruye, así que si alguien está escribiendo en una
   tarjeta (cantidad, comentarios…) espera a que termine para no borrarle
   lo que escribe. */
function trRefrescarRacks(){

  if(!document.getElementById("tablaRacks") || typeof window.renderRacksPage !== "function") return;

  clearTimeout(trTimerRacks);

  if(trEditando()){
    trTimerRacks = setTimeout(trRefrescarRacks, 1500);
    return;
  }

  window.renderRacksPage();
}

/* ---------- listeners en vivo ---------- */

let trIniciado = false;

function trEscuchar(nombre, alRecibir){
  let primera = true;
  return onSnapshot(collection(db, nombre), snap => {
    alRecibir(snap);
    if(primera){ primera = false; return; }   // la carga inicial ya la pinta cada página
    trProgramarRefresco();
  }, err => console.error("Tiempo real (" + nombre + "):", err));
}

function trIniciar(){

  if(trIniciado) return;
  trIniciado = true;

  trEscuchar("cajas", snap => {
    cacheCajas = snap.docs.map(d => prepararCaja(d.id, d.data()));
    recomponerToolCrib();
    etqSincronizar();
  });

  trEscuchar("etiquetas", snap => {
    cacheEtiquetas = snap.docs.map(d => ({ idDoc:d.id, ...d.data() }));
    etqListo = true;
    etqSincronizar();
    if(typeof window.renderEtiquetas === "function") window.renderEtiquetas();
  });

  trEscuchar("racks", snap => {
    cacheRacks = aplicarConfigRacks(snap.docs.map(d => ({ idDoc:d.id, ...d.data() })));
  });

  trEscuchar("toolcrib", snap => {
    cacheToolCribLegacy = snap.docs.map(d => ({ idDoc:d.id, ...d.data() }));
    recomponerToolCrib();
  });

  trEscuchar("scrap", snap => {
    cacheScrap = snap.docs.map(d => ({ idDoc:d.id, ...d.data() }));
    cacheScrap.sort((a,b) => String(a.nombre).localeCompare(String(b.nombre)));
  });

  /* Avisos: solo movimientos recientes (no baja todo el historial).
     La primera respuesta se ignora: son movimientos que ya existían. */
  let primeraAvisos = true;
  const desde = Date.now() - TR_VENTANA_MS;

  onSnapshot(query(collection(db,"historial"), where("ts", ">=", desde)), snap => {

    if(primeraAvisos){ primeraAvisos = false; return; }

    snap.docChanges().forEach(ch => {
      if(ch.type !== "added") return;
      const mov = ch.doc.data();
      if(!mov || !mov.accion) return;
      trMostrarToast(mov);
    });

  }, err => console.error("Tiempo real (avisos):", err));

  /* Página de Historial: la tabla se actualiza sola */
  if(document.getElementById("tablaHistorial")){
    onSnapshot(collection(db,"historial"), snap => {
      historialCache = snap.docs.map(d => ({ idDoc:d.id, ...d.data() }));
      ordenarHistorial(historialCache);

      if(document.getElementById("valor") && document.getElementById("tipoFiltro")
         && typeof window.filterHistory === "function"){
        window.filterHistory();
      } else {
        renderHistorial(historialCache);
      }
    }, err => console.error("Tiempo real (historial):", err));
  }
}

/* arranca en cuanto hay sesión (auth-global.js publica window.currentUser) */
(function esperarSesionTR(){
  if(window.currentUser){ trIniciar(); return; }
  const t = setInterval(() => {
    if(window.currentUser){ clearInterval(t); trIniciar(); }
  }, 200);
})();

/* =====================================================
   CHAT INTERNO + PRESENCIA (verde = conectado, rojo = no)
   -----------------------------------------------------
   - "presencia/<correo>": cada usuario con sesión abierta escribe un
     latido cada 30 s. Se considera ACTIVO si el último latido es de
     hace menos de 2.5 min.
   - "mensajes": { de, para, texto, ts, leido }. Cada mensaje solo lo
     pueden leer quien lo envía y quien lo recibe (ver reglas de Firestore
     en CAMBIOS.md).
   - Al llegar un mensaje nuevo aparece un aviso flotante; al pulsarlo se
     abre el chat con esa persona. El menú muestra el contador de no leídos.
   ===================================================== */

const CHAT_LATIDO_MS = 30000;
const CHAT_ACTIVO_MS = 150000;

let cachePresencia = [];
let cacheMsgRecibidos = [];
let cacheMsgEnviados = [];
let chatIniciado = false;
let chatPrimeraCarga = true;

function chatYo(){
  return String((window.currentUser && window.currentUser.email) || "").trim().toLowerCase();
}

function chatEstaActivo(p){
  return !!p && !!p.lastSeen && p.online !== false && (Date.now() - p.lastSeen) < CHAT_ACTIVO_MS;
}

/* ---------- presencia ---------- */
async function chatLatido(online){
  const yo = chatYo();
  if(!yo) return;
  try{
    await setDoc(doc(db, "presencia", yo), {
      email: yo,
      nombre: trNombreBonito(yo),
      lastSeen: Date.now(),
      online: online !== false
    }, { merge: true });
  }catch(e){
    console.error("Chat (presencia):", e);
  }
}

/* usuarios conocidos: los que han entrado al sistema + los de la colección "usuarios" */
window.getChatUsuarios = function(){
  const yo = chatYo();
  const mapa = new Map();

  cachePresencia.forEach(p => {
    const em = String(p.idDoc || p.email || "").toLowerCase();
    if(!em || em === yo) return;
    mapa.set(em, { email: em, nombre: p.nombre || trNombreBonito(em), activo: chatEstaActivo(p), lastSeen: p.lastSeen || 0 });
  });

  cacheMsgRecibidos.forEach(m => { const em = String(m.de || "").toLowerCase(); if(em && em !== yo && !mapa.has(em)) mapa.set(em, { email: em, nombre: trNombreBonito(em), activo: false, lastSeen: 0 }); });
  cacheMsgEnviados.forEach(m => { const em = String(m.para || "").toLowerCase(); if(em && em !== yo && !mapa.has(em)) mapa.set(em, { email: em, nombre: trNombreBonito(em), activo: false, lastSeen: 0 }); });

  (window.chatUsuariosExtra || []).forEach(em => {
    em = String(em || "").toLowerCase();
    if(!em || em === yo || mapa.has(em)) return;
    mapa.set(em, { email: em, nombre: trNombreBonito(em), activo: false, lastSeen: 0 });
  });

  return Array.from(mapa.values()).sort((a, b) =>
    (Number(b.activo) - Number(a.activo)) || a.nombre.localeCompare(b.nombre));
};

/* ---------- mensajes ---------- */
function chatConversacion(con){
  con = String(con || "").toLowerCase();
  return cacheMsgRecibidos.filter(m => String(m.de).toLowerCase() === con)
    .concat(cacheMsgEnviados.filter(m => String(m.para).toLowerCase() === con))
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
}
window.getChatConversacion = chatConversacion;

window.getChatNoLeidos = function(){
  const r = {};
  cacheMsgRecibidos.forEach(m => {
    if(m.leido) return;
    const de = String(m.de).toLowerCase();
    r[de] = (r[de] || 0) + 1;
  });
  return r;
};

window.enviarMensajeChat = async function(para, texto){
  const yo = chatYo();
  para = String(para || "").trim().toLowerCase();
  texto = String(texto || "").trim();
  if(!yo || !para || !texto) return false;
  if(texto.length > 1000) texto = texto.slice(0, 1000);
  try{
    await addDoc(collection(db, "mensajes"), {
      de: yo,
      para,
      texto,
      ts: Date.now(),
      leido: false
    });
    return true;
  }catch(e){
    console.error(e);
    alert("No se pudo enviar el mensaje");
    return false;
  }
};

window.marcarChatLeidos = async function(con){
  con = String(con || "").toLowerCase();
  const pend = cacheMsgRecibidos.filter(m => !m.leido && String(m.de).toLowerCase() === con);
  for(const m of pend){
    try{ await updateDoc(doc(db, "mensajes", m.idDoc), { leido: true }); }catch(e){ console.error(e); }
  }
};

/* ---------- aviso flotante + contador en el menú ---------- */
function chatToast(m){

  trInyectarEstilos();

  const el = document.createElement("div");
  el.className = "tr-toast";
  el.style.setProperty("--c", "#2563eb");
  el.title = "Clic para abrir el chat";
  el.innerHTML = `
<span class="tr-ico">💬</span>
<div>
  <div><span class="tr-quien">${trEscape(trNombreBonito(m.de))}</span> te envió un mensaje</div>
  <div class="tr-det">${trEscape(String(m.texto || "").slice(0, 90))}</div>
</div>`;

  const cont = trContenedor();
  cont.appendChild(el);

  const activos = cont.querySelectorAll(".tr-toast:not(.saliendo)");
  if(activos.length > TR_TOAST_MAX) trCerrarToast(activos[0]);

  el.addEventListener("click", () => {
    window.location.href = "chat.html?con=" + encodeURIComponent(m.de);
  });
  setTimeout(() => trCerrarToast(el), 9000);
}

function chatPintarAviso(){

  if(!document.getElementById("chatEstilos")){
    const st = document.createElement("style");
    st.id = "chatEstilos";
    st.textContent = `
.chat-badge{ margin-left:auto; background:#2563eb; color:#fff; border-radius:99px; font-size:11px; font-weight:700; padding:2px 8px; line-height:1.4; }
@keyframes chatBlink{ 0%,100%{ background:rgba(37,99,235,0); } 50%{ background:rgba(37,99,235,.45); } }
.sidebar a.chat-nuevo{ animation:chatBlink 1.2s ease-in-out infinite; }
`;
    document.head.appendChild(st);
  }

  const total = cacheMsgRecibidos.filter(m => !m.leido).length;
  window.chatNoLeidosTotal = total;

  document.querySelectorAll('.sidebar a[href="chat.html"]').forEach(a => {
    a.classList.toggle("chat-nuevo", total > 0);
    let b = a.querySelector(".chat-badge");
    if(total > 0){
      if(!b){ b = document.createElement("span"); b.className = "chat-badge"; a.appendChild(b); }
      b.textContent = total;
    } else if(b){
      b.remove();
    }
  });
}

function chatIniciar(){

  if(chatIniciado) return;
  const yo = chatYo();
  if(!yo) return;
  chatIniciado = true;

  /* latido de presencia */
  chatLatido(true);
  setInterval(() => chatLatido(true), CHAT_LATIDO_MS);
  document.addEventListener("visibilitychange", () => { if(!document.hidden) chatLatido(true); });
  window.addEventListener("pagehide", () => {
    try{ setDoc(doc(db, "presencia", yo), { lastSeen: Date.now(), online: false }, { merge: true }); }catch(e){}
  });

  /* usuarios ya registrados en el sistema (si hay permiso para leerlos) */
  getDocs(collection(db, "usuarios")).then(s => {
    window.chatUsuariosExtra = s.docs.map(d => d.id);
    if(typeof window.renderChat === "function") window.renderChat();
  }).catch(() => {});

  onSnapshot(collection(db, "presencia"), snap => {
    cachePresencia = snap.docs.map(d => ({ idDoc: d.id, ...d.data() }));
    if(typeof window.renderChat === "function") window.renderChat();
  }, err => console.error("Chat (presencia):", err));

  /* el estado verde/rojo se recalcula solo con el paso del tiempo */
  setInterval(() => { if(typeof window.renderChat === "function") window.renderChat(); }, 20000);

  /* mensajes que me enviaron */
  onSnapshot(query(collection(db, "mensajes"), where("para", "==", yo)), snap => {

    cacheMsgRecibidos = snap.docs.map(d => ({ idDoc: d.id, ...d.data() }));

    if(chatPrimeraCarga){
      chatPrimeraCarga = false;
      const n = cacheMsgRecibidos.filter(m => !m.leido).length;
      if(n > 0 && !/chat\.html$/i.test(location.pathname)){
        chatToast({ de: cacheMsgRecibidos.filter(m => !m.leido).sort((a, b) => b.ts - a.ts)[0].de,
                    texto: n === 1 ? "Tienes 1 mensaje sin leer" : "Tienes " + n + " mensajes sin leer" });
      }
    } else {
      snap.docChanges().forEach(ch => {
        if(ch.type !== "added") return;
        const m = ch.doc.data();
        if(!m || m.leido) return;
        const abierto = /chat\.html$/i.test(location.pathname)
          && window.chatConversacionAbierta === String(m.de).toLowerCase() && !document.hidden;
        if(!abierto) chatToast(m);
      });
    }

    chatPintarAviso();
    if(typeof window.renderChat === "function") window.renderChat();

  }, err => console.error("Chat (recibidos):", err));

  /* mensajes que yo envié (para ver la conversación completa) */
  onSnapshot(query(collection(db, "mensajes"), where("de", "==", yo)), snap => {
    cacheMsgEnviados = snap.docs.map(d => ({ idDoc: d.id, ...d.data() }));
    if(typeof window.renderChat === "function") window.renderChat();
  }, err => console.error("Chat (enviados):", err));
}

(function esperarSesionChat(){
  if(window.currentUser){ chatIniciar(); return; }
  const t = setInterval(() => {
    if(window.currentUser){ clearInterval(t); chatIniciar(); }
  }, 250);
})();

document.addEventListener("DOMContentLoaded", () => setTimeout(chatPintarAviso, 700));


/* =====================================================
   SOLO MAYÚSCULAS AL ESCRIBIR (en todas las secciones)
   -----------------------------------------------------
   Todo campo de texto y comentarios se convierte a mayúsculas
   mientras se escribe. No afecta correo, contraseña, números,
   fechas ni campos de solo lectura. Un campo puede quedar
   excluido agregándole el atributo data-no-upper.
   ===================================================== */

(function soloMayusculas(){

  const TIPOS_TEXTO = ["", "text", "search", "tel"];

  function aplica(el){
    if(!el || el.readOnly || el.disabled) return false;
    if(el.hasAttribute && el.hasAttribute("data-no-upper")) return false;
    if(el.tagName === "TEXTAREA") return true;
    if(el.tagName !== "INPUT") return false;
    return TIPOS_TEXTO.includes((el.getAttribute("type") || "").toLowerCase());
  }

  function forzar(el){
    const v = el.value;
    const up = v.toUpperCase();
    if(v === up) return;
    let ini = null, fin = null;
    try{ ini = el.selectionStart; fin = el.selectionEnd; }catch(e){}
    el.value = up;
    try{ if(ini !== null) el.setSelectionRange(ini, fin); }catch(e){}
  }

  // fase de captura: corre antes que los oninput/onkeyup de cada campo,
  // así los buscadores en vivo ya reciben el texto en mayúsculas
  document.addEventListener("input", e => {
    if(e.isComposing) return;
    if(aplica(e.target)) forzar(e.target);
  }, true);

  document.addEventListener("change", e => {
    if(aplica(e.target)) forzar(e.target);
  }, true);

  // aspecto visual (los textos de ayuda se quedan normales)
  const st = document.createElement("style");
  st.id = "estiloMayusculas";
  st.textContent = `
input:not([type]), input[type="text"], input[type="search"], input[type="tel"], textarea{ text-transform:uppercase; }
input::placeholder, textarea::placeholder{ text-transform:none; }
`;
  document.head.appendChild(st);

})();


/* =====================================================
   AVISO DE "PROCESANDO" — evita ver el parpadeo al guardar
   Mientras se guarda una acción (crear caja, entrada, salida, status, tamaño,
   categoría, acomodo, mover caja...) se muestra un aviso centrado con fondo
   opaco; se quita solo cuando la pantalla ya se actualizó.
   ===================================================== */
(function(){

  let usos = 0, timer = null, el = null;

  function crear(){
    if(el) return el;
    const st = document.createElement("style");
    st.textContent = `
.cg-overlay{ position:fixed; inset:0; z-index:200000; display:flex; align-items:center; justify-content:center;
  background:rgba(12,14,18,.82); opacity:0; pointer-events:none; transition:opacity .12s ease; }
.cg-overlay.on{ opacity:1; pointer-events:auto; }
.cg-card{ display:flex; align-items:center; gap:14px; padding:18px 26px; border-radius:12px; background:#12151b;
  border:1px solid #2a3140; color:#fff; font:600 15px/1.2 'Inter',system-ui,sans-serif; letter-spacing:.3px; box-shadow:0 20px 50px -18px rgba(0,0,0,.7); }
.cg-spin{ width:22px; height:22px; border-radius:50%; border:3px solid #3a4152; border-top-color:#ff5a1f; animation:cgspin .8s linear infinite; }
@keyframes cgspin{ to{ transform:rotate(360deg); } }`;
    document.head.appendChild(st);
    el = document.createElement("div");
    el.className = "cg-overlay";
    el.innerHTML = `<div class="cg-card"><span class="cg-spin"></span><span class="cg-t">Procesando acción…</span></div>`;
    document.body.appendChild(el);
    return el;
  }

  window.mostrarCargando = function(texto){
    if(!document.body) return;
    usos++;
    clearTimeout(timer);
    const e = crear();
    e.querySelector(".cg-t").textContent = texto || "Procesando acción…";
    e.classList.add("on");
  };

  window.ocultarCargando = function(){
    usos = Math.max(0, usos - 1);
    if(usos > 0) return;
    clearTimeout(timer);
    /* un momento extra para que termine el refresco en vivo y no se vea el repintado */
    timer = setTimeout(() => { if(el && usos === 0) el.classList.remove("on"); }, 700);
  };

  ["entradaRapida","salidaRapida","setEstadoCaja","setTamanoCaja","setCategoriaMaterial",
   "acomodarCajaMigrada","moverCajaUbicacion","moverMaterialEntreCajas"].forEach(nombre => {
    const original = window[nombre];
    if(typeof original !== "function") return;
    const textos = { entradaRapida:"Registrando entrada…", salidaRapida:"Registrando salida…", acomodarCajaMigrada:"Acomodando caja…", moverCajaUbicacion:"Moviendo caja…" };
    window[nombre] = async function(...args){
      window.mostrarCargando(textos[nombre] || "Procesando acción…");
      try{ return await original.apply(this, args); }
      finally{ window.ocultarCargando(); }
    };
  });

})();
