(() => {
  'use strict';

  const STORAGE_KEY = 'ot-sap-manager:data';
  const SCHEMA_VERSION = 2;

  const TIPO_LABEL = { WORKBENCH: '🔧 Workbench', CUSTOMIZING: '⚙️ Customizing', COPIA: '📄 Copia' };
  const ESTADO_LABEL = {
    PENDIENTE: 'Pendiente', LIBERADA: 'Liberada', EN_QAS: 'En QAS',
    EN_PRD: 'En PRD', CANCELADA: 'Cancelada'
  };
  const PRIORIDAD_LABEL = { ALTA: 'Alta', MEDIA: 'Media', BAJA: 'Baja' };

  /** @type {Array<Object>} lista de proyectos, cada uno con su propio arreglo `ordenes` */
  let proyectos = [];
  let proyectoActivoId = null;
  let filtroTipo = 'TODOS';
  let pendingImport = null;

  // ---------- Elementos ----------
  const $ = (sel) => document.querySelector(sel);

  const vistaHome = $('#vistaHome');
  const vistaProyecto = $('#vistaProyecto');
  const listaProyectosEl = $('#listaProyectos');
  const vacioProyectosMsgEl = $('#vacioProyectosMsg');
  const buscarProyectoEl = $('#buscarProyecto');

  const proyectoNombreTitulo = $('#proyectoNombreTitulo');
  const proyectoDescTitulo = $('#proyectoDescTitulo');

  const listaEl = $('#listaOT');
  const vacioMsgEl = $('#vacioMsg');
  const contadorEl = $('#contador');
  const buscarEl = $('#buscar');
  const filtroEstadoEl = $('#filtroEstado');
  const toastEl = $('#toast');

  const modalProyectoOverlay = $('#modalProyectoOverlay');
  const formProyecto = $('#formProyecto');
  const modalProyectoTitulo = $('#modalProyectoTitulo');

  const modalOverlay = $('#modalOverlay');
  const formOT = $('#formOT');
  const modalTitulo = $('#modalTitulo');

  const modalImportOverlay = $('#modalImportOverlay');
  const inputImportar = $('#inputImportar');

  // ---------- Utilidades ----------
  function uid(prefix) {
    return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { toastEl.hidden = true; }, 2400);
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(proyectos));
    } catch (e) {
      console.error('No se pudo guardar en localStorage', e);
    }
  }

  function loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        // v1 guardaba un arreglo plano de OT (con "numero"); v2 guarda un arreglo de proyectos (con "ordenes").
        const esFormatoViejoDeOT = parsed.length > 0 && parsed.every((x) => x && typeof x === 'object' && 'numero' in x && !('ordenes' in x));
        if (esFormatoViejoDeOT) {
          return [normalizarProyecto({ nombre: 'Proyecto importado', ordenes: parsed })];
        }
        return parsed.map(normalizarProyecto);
      }
      // Compatibilidad con el formato viejo (v1): objeto envoltorio con un listado plano de OT.
      if (parsed && Array.isArray(parsed.ordenes)) {
        return [normalizarProyecto({ nombre: 'Proyecto importado', ordenes: parsed.ordenes })];
      }
      return [];
    } catch (e) {
      console.error('Datos corruptos en localStorage', e);
      return [];
    }
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function getProyectoActivo() {
    return proyectos.find((p) => p.id === proyectoActivoId) || null;
  }

  // ---------- Normalización ----------
  function normalizarOT(raw) {
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid('ot'),
      numero: String(raw.numero ?? '').trim(),
      tipo: ['WORKBENCH', 'CUSTOMIZING', 'COPIA'].includes(raw.tipo) ? raw.tipo : 'WORKBENCH',
      descripcion: String(raw.descripcion ?? ''),
      estado: ESTADO_LABEL[raw.estado] ? raw.estado : 'PENDIENTE',
      sistemaDestino: String(raw.sistemaDestino ?? ''),
      prioridad: PRIORIDAD_LABEL[raw.prioridad] ? raw.prioridad : 'MEDIA',
      createdAt: raw.createdAt || new Date().toISOString(),
    };
  }

  function normalizarProyecto(raw) {
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid('proy'),
      nombre: String(raw.nombre ?? 'Proyecto sin nombre').trim() || 'Proyecto sin nombre',
      descripcion: String(raw.descripcion ?? ''),
      createdAt: raw.createdAt || new Date().toISOString(),
      ordenes: Array.isArray(raw.ordenes) ? raw.ordenes.filter((o) => o && o.numero).map(normalizarOT) : [],
    };
  }

  // ---------- Navegación entre vistas ----------
  function irAHome() {
    proyectoActivoId = null;
    vistaProyecto.hidden = true;
    vistaHome.hidden = false;
    renderHome();
  }

  function abrirProyecto(id) {
    proyectoActivoId = id;
    vistaHome.hidden = true;
    vistaProyecto.hidden = false;
    filtroTipo = 'TODOS';
    document.querySelectorAll('[data-filter-tipo]').forEach((b) => b.classList.toggle('is-active', b.dataset.filterTipo === 'TODOS'));
    buscarEl.value = '';
    filtroEstadoEl.value = 'TODOS';
    renderProyecto();
  }

  // ---------- Render: Home ----------
  function contarPorTipo(ordenes) {
    return ordenes.reduce((acc, ot) => {
      acc[ot.tipo] = (acc[ot.tipo] || 0) + 1;
      return acc;
    }, {});
  }

  function renderHome() {
    const texto = buscarProyectoEl.value.trim().toLowerCase();
    const visibles = proyectos.filter((p) => !texto || p.nombre.toLowerCase().includes(texto));

    listaProyectosEl.innerHTML = visibles.map(proyectoCardTemplate).join('');
    vacioProyectosMsgEl.hidden = proyectos.length > 0;
    listaProyectosEl.hidden = proyectos.length === 0;
  }

  function proyectoCardTemplate(p) {
    const counts = contarPorTipo(p.ordenes);
    const statChip = (tipo, label) => counts[tipo]
      ? `<span class="proyecto-card__stat proyecto-card__stat--${tipo.toLowerCase()}">${label} ${counts[tipo]}</span>`
      : '';
    return `
      <li class="proyecto-card" data-id="${p.id}" data-action="abrir">
        <div class="proyecto-card__top">
          <h3 class="proyecto-card__nombre">${escapeHtml(p.nombre)}</h3>
          <div class="proyecto-card__actions">
            <button class="icon-btn" data-action="editar-proyecto" title="Editar">✎</button>
            <button class="icon-btn icon-btn--danger" data-action="eliminar-proyecto" title="Eliminar">✕</button>
          </div>
        </div>
        ${p.descripcion ? `<p class="proyecto-card__desc">${escapeHtml(p.descripcion)}</p>` : ''}
        <div class="proyecto-card__stats">
          <span class="proyecto-card__stat proyecto-card__stat--total">${p.ordenes.length} OT</span>
          ${statChip('WORKBENCH', '🔧')}
          ${statChip('CUSTOMIZING', '⚙️')}
          ${statChip('COPIA', '📄')}
        </div>
      </li>`;
  }

  // ---------- Filtro compartido (render y export usan el mismo criterio) ----------
  function ordenesFiltradas(proyecto) {
    const texto = buscarEl.value.trim().toLowerCase();
    const estadoSel = filtroEstadoEl.value;

    return proyecto.ordenes.filter((ot) => {
      if (filtroTipo !== 'TODOS' && ot.tipo !== filtroTipo) return false;
      if (estadoSel !== 'TODOS' && ot.estado !== estadoSel) return false;
      if (texto) {
        const hay = (ot.numero || '').toLowerCase().includes(texto) ||
                    (ot.descripcion || '').toLowerCase().includes(texto);
        if (!hay) return false;
      }
      return true;
    });
  }

  // ---------- Render: Proyecto (OT) ----------
  function renderProyecto() {
    const proyecto = getProyectoActivo();
    if (!proyecto) { irAHome(); return; }

    proyectoNombreTitulo.textContent = proyecto.nombre;
    proyectoDescTitulo.textContent = proyecto.descripcion || '';
    proyectoDescTitulo.hidden = !proyecto.descripcion;

    const visibles = ordenesFiltradas(proyecto);

    listaEl.innerHTML = visibles.map(rowTemplate).join('');
    vacioMsgEl.hidden = proyecto.ordenes.length > 0;
    listaEl.hidden = proyecto.ordenes.length === 0;

    const totalTxt = proyecto.ordenes.length === 1 ? '1 OT' : `${proyecto.ordenes.length} OT`;
    contadorEl.textContent = visibles.length === proyecto.ordenes.length
      ? totalTxt
      : `${visibles.length} de ${totalTxt}`;
  }

  function rowTemplate(ot) {
    const tipoClass = ot.tipo.toLowerCase();
    const estadoClass = ot.estado.toLowerCase();
    const prioridadClass = ot.prioridad.toLowerCase();
    return `
      <li class="ot-card" data-id="${ot.id}" data-tipo="${ot.tipo}">
        <span class="ot-card__handle" title="Arrastrar para reordenar">⠿</span>
        <div class="ot-card__body">
          <div class="ot-card__top">
            <span class="badge-tipo badge-tipo--${tipoClass}">${TIPO_LABEL[ot.tipo]}</span>
            <span class="ot-card__numero">${escapeHtml(ot.numero)}</span>
            <span class="badge-estado badge-estado--${estadoClass}">${ESTADO_LABEL[ot.estado]}</span>
            <span class="badge-prioridad badge-prioridad--${prioridadClass}">${PRIORIDAD_LABEL[ot.prioridad]}</span>
          </div>
          ${ot.descripcion ? `<p class="ot-card__desc">${escapeHtml(ot.descripcion)}</p>` : ''}
          ${ot.sistemaDestino ? `<div class="ot-card__meta"><span>🎯 ${escapeHtml(ot.sistemaDestino)}</span></div>` : ''}
        </div>
        <div class="ot-card__actions">
          <button class="icon-btn" data-action="duplicar" title="Duplicar">⎘</button>
          <button class="icon-btn" data-action="editar" title="Editar">✎</button>
          <button class="icon-btn icon-btn--danger" data-action="eliminar" title="Eliminar">✕</button>
        </div>
      </li>`;
  }

  // ---------- CRUD Proyectos ----------
  function abrirModalNuevoProyecto() {
    formProyecto.reset();
    $('#proyectoId').value = '';
    modalProyectoTitulo.textContent = 'Nuevo proyecto';
    modalProyectoOverlay.hidden = false;
    $('#proyectoNombre').focus();
  }

  function abrirModalEditarProyecto(id) {
    const p = proyectos.find((x) => x.id === id);
    if (!p) return;
    $('#proyectoId').value = p.id;
    $('#proyectoNombre').value = p.nombre;
    $('#proyectoDescripcion').value = p.descripcion || '';
    modalProyectoTitulo.textContent = 'Editar proyecto';
    modalProyectoOverlay.hidden = false;
    $('#proyectoNombre').focus();
  }

  function cerrarModalProyecto() {
    modalProyectoOverlay.hidden = true;
  }

  function guardarProyectoDesdeFormulario(e) {
    e.preventDefault();
    const id = $('#proyectoId').value;
    const nombre = $('#proyectoNombre').value.trim();
    if (!nombre) return;
    const descripcion = $('#proyectoDescripcion').value.trim();

    if (id) {
      const p = proyectos.find((x) => x.id === id);
      if (p) { p.nombre = nombre; p.descripcion = descripcion; }
      showToast('Proyecto actualizado');
    } else {
      proyectos.push({ id: uid('proy'), nombre, descripcion, createdAt: new Date().toISOString(), ordenes: [] });
      showToast('Proyecto creado');
    }

    persist();
    cerrarModalProyecto();
    if (proyectoActivoId) renderProyecto(); else renderHome();
  }

  function eliminarProyecto(id) {
    const p = proyectos.find((x) => x.id === id);
    if (!p) return;
    if (!confirm(`¿Eliminar el proyecto "${p.nombre}" y sus ${p.ordenes.length} OT? Esta acción no se puede deshacer aquí (pero puedes conservar tu respaldo JSON).`)) return;
    proyectos = proyectos.filter((x) => x.id !== id);
    persist();
    renderHome();
    showToast('Proyecto eliminado');
  }

  function vaciarOrdenesProyectoActivo() {
    const proyecto = getProyectoActivo();
    if (!proyecto || proyecto.ordenes.length === 0) return;
    if (!confirm(`Esto eliminará las ${proyecto.ordenes.length} OT del proyecto "${proyecto.nombre}" (no afecta ningún archivo JSON ya exportado). ¿Continuar?`)) return;
    proyecto.ordenes = [];
    persist();
    renderProyecto();
    showToast('OT del proyecto vaciadas');
  }

  // ---------- CRUD OT ----------
  function abrirModalNueva() {
    formOT.reset();
    $('#otId').value = '';
    modalTitulo.textContent = 'Nueva OT';
    modalOverlay.hidden = false;
    $('#otNumero').focus();
  }

  function abrirModalEditar(id) {
    const proyecto = getProyectoActivo();
    const ot = proyecto?.ordenes.find((o) => o.id === id);
    if (!ot) return;
    $('#otId').value = ot.id;
    $('#otNumero').value = ot.numero;
    $('#otTipo').value = ot.tipo;
    $('#otDescripcion').value = ot.descripcion || '';
    $('#otEstado').value = ot.estado;
    $('#otSistemaDestino').value = ot.sistemaDestino || '';
    $('#otPrioridad').value = ot.prioridad;
    modalTitulo.textContent = 'Editar OT';
    modalOverlay.hidden = false;
    $('#otNumero').focus();
  }

  function cerrarModal() {
    modalOverlay.hidden = true;
  }

  function guardarDesdeFormulario(e) {
    e.preventDefault();
    const proyecto = getProyectoActivo();
    if (!proyecto) return;

    const id = $('#otId').value;
    const numero = $('#otNumero').value.trim();
    if (!numero) return;

    const datos = {
      numero,
      tipo: $('#otTipo').value,
      descripcion: $('#otDescripcion').value.trim(),
      estado: $('#otEstado').value,
      sistemaDestino: $('#otSistemaDestino').value.trim(),
      prioridad: $('#otPrioridad').value,
    };

    if (id) {
      const ot = proyecto.ordenes.find((o) => o.id === id);
      if (ot) Object.assign(ot, datos);
      showToast('OT actualizada');
    } else {
      proyecto.ordenes.push({ id: uid('ot'), ...datos, createdAt: new Date().toISOString() });
      showToast('OT creada');
    }

    persist();
    renderProyecto();
    cerrarModal();
  }

  function eliminarOT(id) {
    const proyecto = getProyectoActivo();
    const ot = proyecto?.ordenes.find((o) => o.id === id);
    if (!ot) return;
    if (!confirm(`¿Eliminar la OT ${ot.numero}?`)) return;
    proyecto.ordenes = proyecto.ordenes.filter((o) => o.id !== id);
    persist();
    renderProyecto();
    showToast('OT eliminada');
  }

  function duplicarOT(id) {
    const proyecto = getProyectoActivo();
    const ot = proyecto?.ordenes.find((o) => o.id === id);
    if (!ot) return;
    const idx = proyecto.ordenes.indexOf(ot);
    const copia = { ...ot, id: uid('ot'), numero: ot.numero + ' (copia)', createdAt: new Date().toISOString() };
    proyecto.ordenes.splice(idx + 1, 0, copia);
    persist();
    renderProyecto();
    showToast('OT duplicada');
  }

  // ---------- Export a Excel (solo el proyecto activo, respeta filtros) ----------
  function exportarExcelProyecto() {
    const proyecto = getProyectoActivo();
    if (!proyecto) return;
    if (typeof XLSX === 'undefined') {
      alert('No se pudo cargar la librería de Excel. Revisa tu conexión a internet e intenta de nuevo.');
      return;
    }

    const filas = ordenesFiltradas(proyecto);
    if (filas.length === 0) {
      alert('No hay OT para exportar con los filtros actuales.');
      return;
    }

    const datos = [
      ['OT', 'TIPO', 'DESCRIPCION'],
      ...filas.map((ot) => [ot.numero, ot.tipo, ot.descripcion || '']),
    ];

    const hoja = XLSX.utils.aoa_to_sheet(datos);
    hoja['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 50 }];

    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'OT');

    const nombreArchivo = proyecto.nombre
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'proyecto';

    XLSX.writeFile(libro, `ot-${nombreArchivo}.xlsx`);
    showToast('Excel exportado');
  }

  // ---------- Export / Import (siempre a nivel de todos los proyectos) ----------
  function exportarJSON() {
    const payload = {
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      proyectos,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    a.href = url;
    a.download = `ot-sap-proyectos-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('JSON exportado');
  }

  function manejarArchivoImportado(e) {
    const file = e.target.files[0];
    inputImportar.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try {
        data = JSON.parse(reader.result);
      } catch (err) {
        alert('El archivo no es un JSON válido.');
        return;
      }

      let listaProyectos = null;
      if (Array.isArray(data)) {
        listaProyectos = data;
      } else if (Array.isArray(data.proyectos)) {
        listaProyectos = data.proyectos;
      } else if (Array.isArray(data.ordenes)) {
        // Compatibilidad con exportaciones viejas (v1): un solo listado plano de OT.
        listaProyectos = [{ nombre: file.name.replace(/\.json$/i, '') || 'Proyecto importado', ordenes: data.ordenes }];
      }

      if (!listaProyectos) {
        alert('El JSON no tiene el formato esperado (se espera un arreglo "proyectos").');
        return;
      }

      pendingImport = listaProyectos.map(normalizarProyecto);
      if (pendingImport.length === 0) {
        alert('No se encontraron proyectos válidos en el archivo.');
        return;
      }
      $('#importCantidad').textContent = pendingImport.length;
      modalImportOverlay.hidden = false;
    };
    reader.readAsText(file);
  }

  function confirmarImport(modo) {
    if (!pendingImport) return;
    if (modo === 'reemplazar') {
      proyectos = pendingImport;
    } else {
      // Combinar: mismo nombre de proyecto => fusiona sus OT (evitando duplicar número de OT).
      pendingImport.forEach((pImportado) => {
        const existente = proyectos.find((p) => p.nombre.toLowerCase() === pImportado.nombre.toLowerCase());
        if (existente) {
          const numerosExistentes = new Set(existente.ordenes.map((o) => o.numero));
          const nuevasOrdenes = pImportado.ordenes.filter((o) => !numerosExistentes.has(o.numero));
          existente.ordenes = existente.ordenes.concat(nuevasOrdenes);
        } else {
          proyectos.push(pImportado);
        }
      });
    }
    pendingImport = null;
    modalImportOverlay.hidden = true;
    persist();
    if (proyectoActivoId && getProyectoActivo()) renderProyecto(); else irAHome();
    showToast('Importación completada');
  }

  // ---------- Drag & drop ----------
  function initSortable() {
    if (typeof Sortable === 'undefined') return;
    Sortable.create(listaEl, {
      handle: '.ot-card__handle',
      animation: 150,
      onEnd: () => {
        const proyecto = getProyectoActivo();
        if (!proyecto) return;
        const idsEnOrden = [...listaEl.querySelectorAll('.ot-card')].map((li) => li.dataset.id);
        // Reordena `ordenes` según el nuevo orden visual, respetando los elementos
        // que quedaron fuera de un filtro activo (se mantienen en su posición relativa).
        const idxMap = new Map(idsEnOrden.map((id, i) => [id, i]));
        proyecto.ordenes.sort((a, b) => {
          const ai = idxMap.has(a.id) ? idxMap.get(a.id) : Infinity;
          const bi = idxMap.has(b.id) ? idxMap.get(b.id) : Infinity;
          return ai - bi;
        });
        persist();
      },
    });
  }

  // ---------- Eventos ----------
  function bindEvents() {
    // Home / proyectos
    $('#btnNuevoProyecto').addEventListener('click', abrirModalNuevoProyecto);
    $('#btnCancelarModalProyecto').addEventListener('click', cerrarModalProyecto);
    formProyecto.addEventListener('submit', guardarProyectoDesdeFormulario);
    modalProyectoOverlay.addEventListener('click', (e) => { if (e.target === modalProyectoOverlay) cerrarModalProyecto(); });
    buscarProyectoEl.addEventListener('input', renderHome);

    listaProyectosEl.addEventListener('click', (e) => {
      const card = e.target.closest('.proyecto-card');
      if (!card) return;
      const id = card.dataset.id;
      const btn = e.target.closest('[data-action]');
      const accion = btn ? btn.dataset.action : 'abrir';
      if (accion === 'abrir') abrirProyecto(id);
      if (accion === 'editar-proyecto') abrirModalEditarProyecto(id);
      if (accion === 'eliminar-proyecto') eliminarProyecto(id);
    });

    // Navegación proyecto
    $('#btnVolverHome').addEventListener('click', irAHome);
    $('#btnEditarProyecto').addEventListener('click', () => abrirModalEditarProyecto(proyectoActivoId));
    $('#btnVaciarProyecto').addEventListener('click', vaciarOrdenesProyectoActivo);

    // OT
    $('#btnNueva').addEventListener('click', abrirModalNueva);
    $('#btnExportarExcel').addEventListener('click', exportarExcelProyecto);
    $('#btnCancelarModal').addEventListener('click', cerrarModal);
    formOT.addEventListener('submit', guardarDesdeFormulario);
    modalOverlay.addEventListener('click', (e) => { if (e.target === modalOverlay) cerrarModal(); });

    buscarEl.addEventListener('input', renderProyecto);
    filtroEstadoEl.addEventListener('change', renderProyecto);

    document.querySelectorAll('[data-filter-tipo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filtroTipo = btn.dataset.filterTipo;
        document.querySelectorAll('[data-filter-tipo]').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderProyecto();
      });
    });

    listaEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.closest('.ot-card').dataset.id;
      const accion = btn.dataset.action;
      if (accion === 'editar') abrirModalEditar(id);
      if (accion === 'eliminar') eliminarOT(id);
      if (accion === 'duplicar') duplicarOT(id);
    });

    // Export / Import (global)
    $('#btnExportar').addEventListener('click', exportarJSON);
    $('#btnImportar').addEventListener('click', () => inputImportar.click());
    inputImportar.addEventListener('change', manejarArchivoImportado);
    $('#btnImportReemplazar').addEventListener('click', () => confirmarImport('reemplazar'));
    $('#btnImportMerge').addEventListener('click', () => confirmarImport('merge'));
    $('#btnImportCancelar').addEventListener('click', () => {
      pendingImport = null;
      modalImportOverlay.hidden = true;
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        cerrarModal();
        cerrarModalProyecto();
        modalImportOverlay.hidden = true;
      }
    });
  }

  // ---------- Init ----------
  function init() {
    proyectos = loadFromStorage();
    bindEvents();
    initSortable();
    irAHome();
  }

  init();
})();
