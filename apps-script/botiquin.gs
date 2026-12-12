// =====================================================================
// Sección Botiquín (antes: repositorio MediHome)
// ---------------------------------------------------------------------
// Medicamentos (pestaña Medicaments) y tratamientos con avisos en Google
// Calendar (pestañas Pautas y Tomas, que el script crea solas).
// Propiedades del script:
//   BOTIQUIN_SPREADSHEET_ID = ID de la hoja del botiquín
//   BOTIQUIN_CALENDARIO_ID  = calendario de los avisos. Lo pone el script al
//                             crear el primer tratamiento.
//   BOTIQUIN_TOMAS_CONFIG   = nombres de los niños y de los adultos. Desde la web.
// Las pestañas antiguas Tractaments y Dosis ya no se usan y no se tocan.
// Todo va dentro de una función para que sus utilidades no choquen con
// las de otras secciones.
// =====================================================================

const SECCION_BOTIQUIN = (function () {
  function getSpreadsheet() {
    const id = PropertiesService.getScriptProperties().getProperty('BOTIQUIN_SPREADSHEET_ID');
    if (!id) throw new Error('Falta la propiedad BOTIQUIN_SPREADSHEET_ID en las propiedades del script Casa.');
    return SpreadsheetApp.openById(id);
  }

  // ── CONFIGURACIÓ PER ENTITAT ──────────────────────────────────
  const CFG = {
    medicaments: {
      SHEET_NAME: 'Medicaments',
      COLS: {
        ID: 1, NOM: 2, LAB: 3, QUANTITAT: 4, UNITAT: 5, STOCK_MINIM: 6,
        CADUCITAT: 7, UBICACIO: 8, CATEGORIA: 9, MASCOTA: 10, NOTES: 11,
        SIGRE: 12, DATA_SIGRE: 13, DATA_CREACIO: 14, ESTAT: 15,
      },
      TOTAL_COLS: 15,
      HEADERS: ['ID','Nom','PrincipioActivo','Quantitat','Unitat','StockMinim','Caducitat',
                'Ubicacio','Categoria','Mascota','Notes','SIGRE','DataSIGRE','DataCreacio','Estat'],
    },
  };

  // ── crear ─────────────────────────────────────────────────────
  function crear(sheet, p, entitat, cfg) {
    const id  = p.id || Utilities.getUuid();
    const ara = new Date().toISOString().split('T')[0];
    const C   = cfg.COLS;
    const fila = new Array(cfg.TOTAL_COLS).fill('');

    if (entitat === 'medicaments') {
      fila[C.ID - 1]           = id;
      fila[C.NOM - 1]          = p.name          || '';
      fila[C.LAB - 1]          = p.lab           || '';
      fila[C.QUANTITAT - 1]    = p.quantity       !== undefined ? Number(p.quantity) : 0;
      fila[C.UNITAT - 1]       = p.unit           || 'unitats';
      fila[C.STOCK_MINIM - 1]  = p.minStock       !== undefined ? Number(p.minStock) : 0;
      fila[C.CADUCITAT - 1]    = p.expiryDate     || '';
      fila[C.UBICACIO - 1]     = p.location       || '';
      fila[C.CATEGORIA - 1]    = p.category       || '';
      fila[C.MASCOTA - 1]      = p.pet            || '';
      fila[C.NOTES - 1]        = p.notes          || '';
      fila[C.SIGRE - 1]        = p.forSIGRE       ? 'si' : 'no';
      fila[C.DATA_SIGRE - 1]   = p.sigreDate      || '';
      fila[C.DATA_CREACIO - 1] = p.createdAt      || ara;
      fila[C.ESTAT - 1]        = 'actiu';

    } else {
      throw new Error('Entitat no suportada: ' + entitat);
    }

    sheet.appendRow(fila);
    return { registre: rowToObj(fila, entitat, cfg) };
  }

  // ── editar ────────────────────────────────────────────────────
  function editar(sheet, p, entitat, cfg) {
    const trobat = trobaFila(sheet, p.id, cfg);
    if (!trobat) throw new Error('Registre no trobat');
    const { row } = trobat;
    const C = cfg.COLS;

    if (entitat === 'medicaments') {
      if (p.name       !== undefined) sheet.getRange(row, C.NOM).setValue(p.name);
      if (p.lab        !== undefined) sheet.getRange(row, C.LAB).setValue(p.lab || '');
      if (p.quantity   !== undefined) sheet.getRange(row, C.QUANTITAT).setValue(Number(p.quantity));
      if (p.unit       !== undefined) sheet.getRange(row, C.UNITAT).setValue(p.unit);
      if (p.minStock   !== undefined) sheet.getRange(row, C.STOCK_MINIM).setValue(Number(p.minStock));
      if (p.expiryDate !== undefined) sheet.getRange(row, C.CADUCITAT).setValue(p.expiryDate || '');
      if (p.location   !== undefined) sheet.getRange(row, C.UBICACIO).setValue(p.location || '');
      if (p.category   !== undefined) sheet.getRange(row, C.CATEGORIA).setValue(p.category || '');
      if (p.pet        !== undefined) sheet.getRange(row, C.MASCOTA).setValue(p.pet || '');
      if (p.notes      !== undefined) sheet.getRange(row, C.NOTES).setValue(p.notes || '');
      if (p.forSIGRE   !== undefined) sheet.getRange(row, C.SIGRE).setValue(p.forSIGRE ? 'si' : 'no');
      if (p.sigreDate  !== undefined) sheet.getRange(row, C.DATA_SIGRE).setValue(p.sigreDate || '');
    }

    return {};
  }

  // ── eliminar ──────────────────────────────────────────────────
  function eliminar(sheet, p, entitat, cfg) {
    const trobat = trobaFila(sheet, p.id, cfg);
    if (!trobat) throw new Error('Registre no trobat');
    const { row } = trobat;
    if (cfg.COLS.ESTAT) {
      sheet.getRange(row, cfg.COLS.ESTAT).setValue('inactiu');
    } else {
      sheet.deleteRow(row);
    }
    return {};
  }

  // ── trobaFila ─────────────────────────────────────────────────
  function trobaFila(sheet, id, cfg) {
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][cfg.COLS.ID - 1]) === String(id)) {
        return { row: i + 1, values: data[i] };
      }
    }
    return null;
  }

  // ── dateToYYYYMM ──────────────────────────────────────────────
  // Normalizes any date value from Sheets to YYYY-MM string.
  // Handles: Date objects, "DD/MM/YYYY", "YYYY-MM-DD", "YYYY-MM".
  function dateToYYYYMM(v) {
    if (!v) return '';
    if (v instanceof Date) {
      const y = v.getFullYear();
      const mo = String(v.getMonth() + 1).padStart(2, '0');
      return `${y}-${mo}`;
    }
    const s = String(v).trim();
    if (!s) return '';
    const ddmm = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (ddmm) return `${ddmm[3]}-${ddmm[2].padStart(2, '0')}`;
    const iso = s.match(/^(\d{4})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}`;
    return s;
  }

  // ── rowToObj ──────────────────────────────────────────────────
  function rowToObj(r, entitat, cfg) {
    const C = (cfg || CFG[entitat]).COLS;

    if (entitat === 'medicaments') {
      return {
        id:         String(r[C.ID - 1]           || ''),
        name:       String(r[C.NOM - 1]          || ''),
        lab:        String(r[C.LAB - 1]          || ''),
        quantity:   parseFloat(r[C.QUANTITAT - 1])    || 0,
        unit:       String(r[C.UNITAT - 1]       || 'unitats'),
        minStock:   parseFloat(r[C.STOCK_MINIM - 1]) || 0,
        expiryDate: dateToYYYYMM(r[C.CADUCITAT - 1]) || null,
        location:   String(r[C.UBICACIO - 1]     || ''),
        category:   String(r[C.CATEGORIA - 1]    || ''),
        pet:        String(r[C.MASCOTA - 1]      || ''),
        notes:      String(r[C.NOTES - 1]        || ''),
        forSIGRE:   String(r[C.SIGRE - 1]).toLowerCase() === 'si',
        sigreDate:  String(r[C.DATA_SIGRE - 1]   || '') || null,
        createdAt:  String(r[C.DATA_CREACIO - 1] || '') || new Date().toISOString(),
      };
    }

    return {};
  }


  // Hoja de una entidad (medicaments).
  function hoja(entitat) {
    const cfg = CFG[String(entitat || '').toLowerCase()];
    if (!cfg) throw new Error('Entitat desconeguda: ' + entitat);
    const sheet = getSpreadsheet().getSheetByName(cfg.SHEET_NAME);
    if (!sheet) throw new Error('Full no trobat: ' + cfg.SHEET_NAME);
    return { sheet: sheet, cfg: cfg, entitat: String(entitat).toLowerCase() };
  }

  // Lectura (antes doGet): filtre 'actiu' (por defecto) o 'tots'.
  function llistar(p) {
    const h = hoja(p.entitat || 'medicaments');
    const filtre = String(p.filtre || 'actiu').toLowerCase();
    const data = h.sheet.getDataRange().getValues();
    const registres = [];
    for (let i = 1; i < data.length; i++) {
      const r = data[i];
      if (filtre !== 'tots' && String(r[h.cfg.COLS.ESTAT - 1]).toLowerCase() !== 'actiu') continue;
      const obj = rowToObj(r, h.entitat, h.cfg);
      if (obj.id) registres.push(obj);
    }
    return { registres: registres };
  }

  // Escrituras (antes doPost): mismo cuerpo que enviaba la web (entitat, id, campos…).
  function escritura(fn) {
    return {
      tipo: 'editar',
      fn: function (p) {
        const h = hoja(p.entitat);
        return withLock_(function () { return fn(h.sheet, p, h.entitat, h.cfg); });
      },
    };
  }

  // =====================================================================
  // TRATAMIENTOS CON AVISOS EN GOOGLE CALENDAR
  // ---------------------------------------------------------------------
  //   Pautas · un tratamiento: para quién, medicamento, dosis, cada cuántas
  //            horas, cuántos días y la primera toma.
  //   Tomas  · una fila por toma prevista, con su evento del calendario,
  //            si está dada o saltada, cuándo y quién la marcó.
  // Las horas se guardan en milisegundos (columnas Inicio, Prevista, Dada) y,
  // al lado, en texto para leerlas en la hoja.
  // Quién marca cada toma lo sabe el script por la clave: 'admin' o 'pareja'.
  // =====================================================================
  const TZ = 'Europe/Madrid';
  const MIN = 60000;
  const MAX_TOMAS = 150;
  const URL_WEB = 'https://katwolo.github.io/casa/botiquin/';
  const PROP_CAL = 'BOTIQUIN_CALENDARIO_ID';
  const PROP_CFG = 'BOTIQUIN_TOMAS_CONFIG';
  const TABLAS = {
    pautas: { hoja: 'Pautas', cab: ['ID', 'Para', 'Medicamento', 'MedicamentoID', 'Dosis', 'Unidad', 'CadaHoras', 'Dias',
      'Inicio', 'InicioTexto', 'AvisoMin', 'Nota', 'Fin', 'Creada', 'CreadaPor', 'Estado'] },
    tomas: { hoja: 'Tomas', cab: ['ID', 'PautaID', 'Indice', 'Prevista', 'PrevistaTexto', 'Estado', 'Dada', 'DadaTexto',
      'Quien', 'EventoID', 'Descontado'] },
  };
  Object.keys(TABLAS).forEach(function (k) {
    const t = TABLAS[k];
    t.i = {};
    t.cab.forEach(function (h, n) { t.i[h] = n; });
  });

  // Lee una pestaña entera (y la crea con sus cabeceras si no existe).
  function tabla_(clave) {
    const t = TABLAS[clave];
    const ss = getSpreadsheet();
    let sheet = ss.getSheetByName(t.hoja);
    if (!sheet) {
      sheet = ss.insertSheet(t.hoja);
      sheet.getRange(1, 1, 1, t.cab.length).setValues([t.cab])
        .setBackground('#1E293B').setFontColor('#FFFFFF').setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
    const n = sheet.getLastRow();
    const filas = n > 1 ? sheet.getRange(2, 1, n - 1, t.cab.length).getValues() : [];
    return { sheet: sheet, filas: filas, i: t.i, ancho: t.cab.length };
  }

  function guardarFila_(tabla, k) {
    tabla.sheet.getRange(k + 2, 1, 1, tabla.ancho).setValues([tabla.filas[k]]);
  }
  function guardarTodo_(tabla) {
    if (tabla.filas.length) tabla.sheet.getRange(2, 1, tabla.filas.length, tabla.ancho).setValues(tabla.filas);
  }

  const texto_ = function (ms) { return Utilities.formatDate(new Date(ms), TZ, 'dd/MM/yyyy HH:mm'); };
  const hora_ = function (ms) { return Utilities.formatDate(new Date(ms), TZ, 'HH:mm'); };
  const num_ = function (n) { return String(Math.round(Number(n) * 100) / 100).replace('.', ','); };

  const MASCOTAS_INICIALES = [{ nombre: 'Gato 1', tipo: 'gato' }, { nombre: 'Gato 2', tipo: 'gato' }, { nombre: 'Perra', tipo: 'perro' }];
  function config_() {
    let c = {};
    try { c = JSON.parse(PropertiesService.getScriptProperties().getProperty(PROP_CFG) || '{}') || {}; } catch (e) {}
    const nombres = c.nombres || {};
    return {
      ninos: Array.isArray(c.ninos) ? c.ninos : ['Bebé', 'Mayor'],
      // Mascotas: [{ nombre, tipo: 'gato' | 'perro' }]
      mascotas: Array.isArray(c.mascotas) ? c.mascotas : MASCOTAS_INICIALES,
      nombres: { admin: nombres.admin || 'Iván', pareja: nombres.pareja || 'Pareja' },
      calendario: c.calendario || 'Medicación casa',
    };
  }
  function nombre_(rol, cfg) { return (cfg.nombres && cfg.nombres[rol]) || rol || ''; }

  // Calendario de los avisos. Con crear = true, lo crea la primera vez.
  function calendario_(crear) {
    const props = PropertiesService.getScriptProperties();
    const id = props.getProperty(PROP_CAL);
    let cal = id ? CalendarApp.getCalendarById(id) : null;
    if (!cal && crear) {
      cal = CalendarApp.createCalendar(config_().calendario, {
        timeZone: TZ,
        color: CalendarApp.Color.RED,
        summary: 'Avisos de medicación creados desde Casa › Botiquín › Tratamientos.',
      });
      props.setProperty(PROP_CAL, cal.getId());
    }
    return cal;
  }

  function pautaObj_(f) {
    const I = TABLAS.pautas.i;
    return {
      id: String(f[I.ID] || ''), para: String(f[I.Para] || ''), medicamento: String(f[I.Medicamento] || ''),
      medicamentoId: String(f[I.MedicamentoID] || ''), dosis: Number(f[I.Dosis]) || 0, unidad: String(f[I.Unidad] || ''),
      cada: Number(f[I.CadaHoras]) || 0, dias: Number(f[I.Dias]) || 0, inicio: Number(f[I.Inicio]) || 0,
      aviso: Number(f[I.AvisoMin]) || 0, nota: String(f[I.Nota] || ''), fin: Number(f[I.Fin]) || null,
      creada: Number(f[I.Creada]) || 0, estado: String(f[I.Estado] || 'activa'),
    };
  }
  function tomaObj_(f) {
    const I = TABLAS.tomas.i;
    return {
      id: String(f[I.ID] || ''), pautaId: String(f[I.PautaID] || ''), indice: Number(f[I.Indice]) || 0,
      prevista: Number(f[I.Prevista]) || 0, estado: String(f[I.Estado] || 'pendiente'),
      dada: Number(f[I.Dada]) || null, quien: String(f[I.Quien] || ''),
    };
  }

  function tituloEvento_(p, toma, cfg) {
    const base = p.medicamento + ' ' + num_(p.dosis) + ' ' + p.unidad + ' · ' + p.para;
    if (toma.estado === 'dada') return '✓ ' + base + ' (dada por ' + nombre_(toma.quien, cfg) + ' a las ' + hora_(toma.dada) + ')';
    if (toma.estado === 'saltada') return '✗ ' + base + ' (saltada)';
    return '💊 ' + base;
  }

  function crearEvento_(cal, p, k, n, prevista, cfg) {
    const ev = cal.createEvent(tituloEvento_(p, { estado: 'pendiente' }, cfg), new Date(prevista), new Date(prevista + 15 * MIN), {
      description: 'Toma ' + (k + 1) + ' de ' + n + '.' + (p.nota ? '\n' + p.nota : '') +
        '\n\nMárcala como dada en Casa › Botiquín › Tratamientos:\n' + URL_WEB,
    });
    ev.removeAllReminders();
    ev.addPopupReminder(p.aviso);
    return ev.getId();
  }

  // Lo que ve la web: ajustes, pautas sin borrar (menos las que acabaron hace
  // más de 30 días) y sus tomas.
  function estado_() {
    const cfg = config_();
    const limite = Date.now() - 30 * 24 * 60 * MIN;
    const pautas = tabla_('pautas').filas.map(pautaObj_).filter(function (p) { return p.id && p.estado !== 'borrada'; });
    const porId = {};
    pautas.forEach(function (p) { porId[p.id] = p; });
    const tomas = tabla_('tomas').filas.map(tomaObj_).filter(function (t) { return t.id && porId[t.pautaId]; });
    const ultima = {};
    tomas.forEach(function (t) { ultima[t.pautaId] = Math.max(ultima[t.pautaId] || 0, t.prevista); });
    const vivas = {};
    pautas.forEach(function (p) { if ((ultima[p.id] || p.inicio) >= limite) vivas[p.id] = true; });
    return {
      config: cfg,
      pautas: pautas.filter(function (p) { return vivas[p.id]; }),
      tomas: tomas.filter(function (t) { return vivas[t.pautaId]; }),
      calendario: Boolean(PropertiesService.getScriptProperties().getProperty(PROP_CAL)),
    };
  }

  // Lee y comprueba los datos de un tratamiento que llegan de la web.
  function leerPauta_(d) {
    const txt = function (v, max) { return String(v == null ? '' : v).trim().slice(0, max); };
    const p = {
      para: txt(d.para, 40), medicamento: txt(d.medicamento, 80), medicamentoId: txt(d.medicamentoId, 80),
      dosis: Number(d.dosis), unidad: txt(d.unidad, 20) || 'ml', cada: Number(d.cada), dias: Number(d.dias),
      inicio: Number(d.inicio), aviso: Number(d.aviso) || 0, nota: txt(d.nota, 200),
    };
    if (!p.para) throw error_('Indica para quién es el tratamiento', 'datos');
    if (!p.medicamento) throw error_('Indica el medicamento', 'datos');
    if (!(p.dosis > 0)) throw error_('La dosis tiene que ser mayor que 0', 'datos');
    if (!(p.cada >= 0.5 && p.cada <= 168)) throw error_('Cada cuántas horas: entre 0,5 y 168', 'datos');
    if (!(p.dias >= 1 && p.dias <= 60)) throw error_('Durante cuántos días: entre 1 y 60', 'datos');
    if (!(p.inicio > 0)) throw error_('Falta la hora de la primera toma', 'datos');
    if ([0, 5, 10, 15, 30].indexOf(p.aviso) < 0) p.aviso = 0;
    return p;
  }

  // Pone en la fila de la pauta los datos del tratamiento.
  function rellenarPauta_(fp, p) {
    const P = TABLAS.pautas.i;
    fp[P.Para] = p.para; fp[P.Medicamento] = p.medicamento; fp[P.MedicamentoID] = p.medicamentoId;
    fp[P.Dosis] = p.dosis; fp[P.Unidad] = p.unidad; fp[P.CadaHoras] = p.cada; fp[P.Dias] = p.dias;
    fp[P.Inicio] = p.inicio; fp[P.InicioTexto] = texto_(p.inicio); fp[P.AvisoMin] = p.aviso; fp[P.Nota] = p.nota;
  }

  // Añade las tomas pendientes (horas en `previstas`) con su evento en el calendario.
  // La primera lleva el número `desde` y el tratamiento tiene `total` tomas en total.
  function crearTomas_(p, previstas, desde, total, cfg) {
    const tt = tabla_('tomas'), J = tt.i;
    // Al editar, las tomas canceladas siguen en la hoja: los ids nuevos llevan un sufijo para no repetirse.
    const yaTiene = tt.filas.some(function (f) { return String(f[J.PautaID]) === p.id; });
    const sufijo = yaTiene ? '_' + Utilities.getUuid().slice(0, 6) : '';
    let cal = null, aviso = '';
    try { cal = calendario_(true); } catch (e) { aviso = 'Tratamiento guardado, pero no se ha podido abrir el calendario (' + e.message + ').'; }
    const filas = previstas.map(function (prevista, j) {
      const k = desde + j;
      const f = new Array(tt.ancho).fill('');
      f[J.ID] = p.id + '_' + k + sufijo; f[J.PautaID] = p.id; f[J.Indice] = k; f[J.Prevista] = prevista;
      f[J.PrevistaTexto] = texto_(prevista); f[J.Estado] = 'pendiente';
      if (cal && !aviso) {
        try {
          f[J.EventoID] = crearEvento_(cal, p, k, total, prevista, cfg);
          if (j % 10 === 9) Utilities.sleep(250); // Calendar frena si se crean muchos eventos seguidos
        } catch (e) {
          aviso = 'Tratamiento guardado, pero solo se han creado ' + j + ' de ' + previstas.length + ' avisos en el calendario (' + e.message + ').';
        }
      }
      return f;
    });
    if (filas.length) tt.sheet.getRange(tt.sheet.getLastRow() + 1, 1, filas.length, tt.ancho).setValues(filas);
    return aviso;
  }

  // Horas de las tomas desde `desde`, cada `p.cada` horas, hasta que acaban los
  // días del tratamiento (contados desde su primera toma, `p.inicio`).
  function horasTomas_(p, desde) {
    const fin = p.inicio + p.dias * 24 * 60 * MIN, paso = p.cada * 60 * MIN, r = [];
    for (let t = desde; t < fin - 1000 && r.length <= MAX_TOMAS; t += paso) r.push(t);
    return r;
  }

  // Nuevo tratamiento: guarda la pauta, una fila por toma y un evento por toma.
  function crearPauta(d, usuario) {
    const cfg = config_();
    const p = leerPauta_(d);
    p.id = Utilities.getUuid();
    const previstas = horasTomas_(p, p.inicio);
    const n = previstas.length;
    if (n > MAX_TOMAS) throw error_('Salen demasiadas tomas: el máximo es ' + MAX_TOMAS + '. Acorta los días o divide el tratamiento en dos.', 'datos');

    return withLock_(function () {
      const tp = tabla_('pautas');
      const P = tp.i;
      const fp = new Array(tp.ancho).fill('');
      fp[P.ID] = p.id;
      rellenarPauta_(fp, p);
      fp[P.Creada] = Date.now(); fp[P.CreadaPor] = nombre_(usuario.rol, cfg); fp[P.Estado] = 'activa';
      tp.sheet.appendRow(fp);
      const aviso = crearTomas_(p, previstas, 0, n, cfg);
      return Object.assign(estado_(), { creadas: n, aviso: aviso });
    });
  }

  // Editar un tratamiento en curso. Las tomas ya dadas o saltadas se quedan como
  // están (con su evento). Las pendientes se cancelan, se quitan sus avisos y se
  // crean de nuevo con la pauta nueva a partir de `inicio`, que aquí es la
  // siguiente toma. Si aún no se ha marcado ninguna, es la primera toma y los
  // días se cuentan desde ella; si no, se cuentan desde la primera toma de siempre.
  function editarPauta(d) {
    const cfg = config_();
    const nuevo = leerPauta_(d);
    return withLock_(function () {
      const tp = tabla_('pautas');
      const k = filaPauta_(tp, d.id);
      const antes = pautaObj_(tp.filas[k]);
      if (antes.estado === 'borrada') throw error_('Ese tratamiento está borrado. Actualiza la página.', 'datos');
      if (antes.fin) throw error_('Ese tratamiento ya está finalizado: crea uno nuevo.', 'datos');
      const J = TABLAS.tomas.i;
      const marcadas = tabla_('tomas').filas.filter(function (f) {
        const e = String(f[J.Estado] || 'pendiente');
        return String(f[J.PautaID]) === antes.id && (e === 'dada' || e === 'saltada');
      }).length;

      const p = Object.assign({}, nuevo, { id: antes.id, inicio: marcadas ? antes.inicio : nuevo.inicio });
      const previstas = horasTomas_(p, nuevo.inicio);
      if (!previstas.length) throw error_('Con esos días no queda ninguna toma a partir de esa hora. Alarga los días o usa Finalizar.', 'datos');
      if (marcadas + previstas.length > MAX_TOMAS) throw error_('Salen demasiadas tomas: el máximo es ' + MAX_TOMAS + '. Acorta los días.', 'datos');

      rellenarPauta_(tp.filas[k], p);
      guardarFila_(tp, k);
      const aviso1 = quitarTomas_(antes.id, function (e) { return e === 'pendiente'; }, 'cancelada');
      const aviso2 = crearTomas_(p, previstas, marcadas, marcadas + previstas.length, cfg);
      return Object.assign(estado_(), { creadas: previstas.length, aviso: aviso2 || aviso1 });
    });
  }

  // Suma (o resta, con delta negativo) unidades al stock de un medicamento.
  function moverStock_(medId, delta) {
    const h = hoja('medicaments');
    const t = trobaFila(h.sheet, medId, h.cfg);
    if (!t) return null;
    const col = h.cfg.COLS.QUANTITAT;
    const antes = parseFloat(t.values[col - 1]) || 0;
    const ahora = Math.max(0, Math.round((antes + delta) * 100) / 100);
    h.sheet.getRange(t.row, col).setValue(ahora);
    return { cambio: Math.round(Math.abs(antes - ahora) * 100) / 100, med: { id: medId, quantity: ahora } };
  }

  // Marca una toma como dada, saltada o pendiente (deshacer).
  function marcar(d, usuario) {
    const estado = String(d.estado || '');
    if (['dada', 'saltada', 'pendiente'].indexOf(estado) < 0) throw error_('Estado no válido', 'datos');
    const cfg = config_();
    return withLock_(function () {
      const tt = tabla_('tomas'), J = tt.i;
      const k = tt.filas.findIndex(function (f) { return String(f[J.ID]) === String(d.id); });
      if (k < 0) throw error_('No se encuentra esa toma. Actualiza la página.', 'datos');
      const f = tt.filas[k];
      const antes = String(f[J.Estado] || 'pendiente');
      if (antes === 'cancelada') throw error_('Esa toma ya no forma parte del tratamiento', 'datos');
      // Si el otro adulto ya la ha marcado, no se pisa: se avisa de quién y cuándo.
      if (estado !== 'pendiente' && antes !== 'pendiente') {
        return Object.assign(estado_(), {
          aviso: antes === 'dada'
            ? 'Ya la había dado ' + nombre_(String(f[J.Quien]), cfg) + ' a las ' + hora_(Number(f[J.Dada])) + '.'
            : 'Esa toma ya estaba marcada como saltada.',
        });
      }
      if (estado === antes) return estado_();

      const tp = tabla_('pautas');
      const fp = tp.filas.find(function (r) { return String(r[tp.i.ID]) === String(f[J.PautaID]); });
      const p = fp ? pautaObj_(fp) : null;
      const ahora = Date.now();
      f[J.Estado] = estado;
      f[J.Dada] = estado === 'pendiente' ? '' : ahora;
      f[J.DadaTexto] = estado === 'pendiente' ? '' : texto_(ahora);
      f[J.Quien] = estado === 'pendiente' ? '' : usuario.rol;

      // Stock del botiquín: se descuenta al darla y se devuelve al deshacer.
      let medicamento = null;
      if (p && p.medicamentoId) {
        if (estado === 'dada') {
          const r = moverStock_(p.medicamentoId, -p.dosis);
          if (r) { f[J.Descontado] = r.cambio; medicamento = r.med; }
        } else if (antes === 'dada' && Number(f[J.Descontado]) > 0) {
          const r = moverStock_(p.medicamentoId, Number(f[J.Descontado]));
          f[J.Descontado] = '';
          if (r) medicamento = r.med;
        }
      }
      guardarFila_(tt, k);

      // Evento: título con ✓ y quién, y sin aviso para que no suene si ya está dada.
      let aviso = '';
      if (p && f[J.EventoID]) {
        try {
          const cal = calendario_(false);
          const ev = cal && cal.getEventById(String(f[J.EventoID]));
          if (ev) {
            ev.setTitle(tituloEvento_(p, { estado: estado, quien: usuario.rol, dada: ahora }, cfg));
            ev.removeAllReminders();
            if (estado === 'pendiente') ev.addPopupReminder(p.aviso);
          }
        } catch (e) {
          aviso = 'Guardado, pero no se ha podido cambiar el aviso del calendario (' + e.message + ').';
        }
      }
      return Object.assign(estado_(), { medicamento: medicamento, aviso: aviso });
    });
  }

  // Borra del calendario los eventos de las tomas de una pauta que cumplan
  // `cual(estado)` y, si se indica, les pone el estado `nuevo`.
  function quitarTomas_(pautaId, cual, nuevo) {
    const tt = tabla_('tomas'), J = tt.i;
    let cal = null, aviso = '', cambios = false;
    try { cal = calendario_(false); } catch (e) { aviso = 'No se ha podido abrir el calendario para quitar los avisos.'; }
    tt.filas.forEach(function (f) {
      if (String(f[J.PautaID]) !== pautaId || !cual(String(f[J.Estado] || 'pendiente'))) return;
      if (cal && f[J.EventoID]) {
        try {
          const ev = cal.getEventById(String(f[J.EventoID]));
          if (ev) ev.deleteEvent();
          f[J.EventoID] = '';
        } catch (e) {
          aviso = 'Algunos avisos no se han podido quitar del calendario.';
        }
      }
      if (nuevo) f[J.Estado] = nuevo;
      cambios = true;
    });
    if (cambios) guardarTodo_(tt);
    return aviso;
  }

  function filaPauta_(tp, id) {
    const k = tp.filas.findIndex(function (r) { return String(r[tp.i.ID]) === String(id); });
    if (k < 0) throw error_('No se encuentra ese tratamiento. Actualiza la página.', 'datos');
    return k;
  }

  // Finalizar: las tomas pendientes se cancelan y sus avisos se quitan.
  function finalizar(d) {
    return withLock_(function () {
      const tp = tabla_('pautas');
      const k = filaPauta_(tp, d.id);
      tp.filas[k][tp.i.Fin] = Date.now();
      guardarFila_(tp, k);
      const aviso = quitarTomas_(String(d.id), function (e) { return e === 'pendiente'; }, 'cancelada');
      return Object.assign(estado_(), { aviso: aviso });
    });
  }

  // Borrar: desaparece de la web y se quitan todos sus eventos. La fila queda
  // en la hoja marcada como «borrada».
  function borrar(d) {
    return withLock_(function () {
      const tp = tabla_('pautas');
      const k = filaPauta_(tp, d.id);
      tp.filas[k][tp.i.Estado] = 'borrada';
      guardarFila_(tp, k);
      const aviso = quitarTomas_(String(d.id), function () { return true; }, null);
      return Object.assign(estado_(), { aviso: aviso });
    });
  }

  // Nombres de los niños, de las mascotas, de los adultos y del calendario. Un
  // tratamiento puede ser para cualquiera de ellos.
  function guardarConfig(d) {
    const antes = config_();
    const limpia = function (v) { return String(v || '').trim().slice(0, 30); };
    // Llegan por posición (con huecos) para saber qué nombre ha cambiado.
    const crudos = (Array.isArray(d.ninos) ? d.ninos : []).map(limpia).slice(0, 4);
    const ninos = crudos.filter(Boolean);
    const nombres = d.nombres || {};
    // Mascotas: también por posición (con huecos) para cambiar el nombre en sus tratamientos.
    const mascotasCrudas = (Array.isArray(d.mascotas) ? d.mascotas : antes.mascotas).slice(0, 6).map(function (m) {
      return { nombre: limpia(m && m.nombre), tipo: m && m.tipo === 'perro' ? 'perro' : 'gato' };
    });
    const nuevo = {
      ninos: ninos,
      mascotas: mascotasCrudas.filter(function (m) { return m.nombre; }),
      nombres: { admin: limpia(nombres.admin) || antes.nombres.admin, pareja: limpia(nombres.pareja) || antes.nombres.pareja },
      calendario: limpia(d.calendario) || antes.calendario,
    };
    return withLock_(function () {
      // Si cambia el nombre de alguien, se cambia también en sus tratamientos.
      const cambios = {};
      antes.ninos.forEach(function (n, k) { if (crudos[k] && crudos[k] !== n) cambios[n] = crudos[k]; });
      if (Array.isArray(d.mascotas)) {
        antes.mascotas.forEach(function (m, k) {
          const n = mascotasCrudas[k] && mascotasCrudas[k].nombre;
          if (n && n !== m.nombre) cambios[m.nombre] = n;
        });
      }
      ['admin', 'pareja'].forEach(function (r) {
        if (nuevo.nombres[r] !== antes.nombres[r]) cambios[antes.nombres[r]] = nuevo.nombres[r];
      });
      if (Object.keys(cambios).length) {
        const tp = tabla_('pautas'), P = tp.i;
        let tocado = false;
        tp.filas.forEach(function (f) {
          const c = cambios[String(f[P.Para])];
          if (c) { f[P.Para] = c; tocado = true; }
        });
        if (tocado) guardarTodo_(tp);
        // Y en los medicamentos de esa mascota (columna Mascota del botiquín).
        try {
          const h = hoja('medicaments'), col = h.cfg.COLS.MASCOTA, n = h.sheet.getLastRow();
          if (n > 1) {
            const r = h.sheet.getRange(2, col, n - 1, 1), vals = r.getValues();
            let cambiado = false;
            vals.forEach(function (v) { const c = cambios[String(v[0])]; if (c) { v[0] = c; cambiado = true; } });
            if (cambiado) r.setValues(vals);
          }
        } catch (e) { /* sin hoja de medicamentos: nada que cambiar */ }
      }
      PropertiesService.getScriptProperties().setProperty(PROP_CFG, JSON.stringify(nuevo));
      if (nuevo.calendario !== antes.calendario) {
        try { const cal = calendario_(false); if (cal) cal.setName(nuevo.calendario); } catch (e) {}
      }
      return estado_();
    });
  }

  return {
    acciones: {
      llistar: { tipo: 'ver', fn: llistar },
      crear: escritura(crear),
      editar: escritura(editar),
      eliminar: escritura(eliminar),
      tomasListar: { tipo: 'ver', fn: function () { return estado_(); } },
      tomasCrear: { tipo: 'editar', fn: crearPauta },
      tomasMarcar: { tipo: 'editar', fn: marcar },
      tomasEditar: { tipo: 'editar', fn: editarPauta },
      tomasFinalizar: { tipo: 'editar', fn: finalizar },
      tomasBorrar: { tipo: 'editar', fn: borrar },
      tomasConfig: { tipo: 'editar', fn: guardarConfig },
    },
  };
})();
