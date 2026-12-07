// =====================================================================
// Sección Comidas (antes: repositorio si_chef)
// ---------------------------------------------------------------------
// Recetas, planificación semanal y lista de la compra, en la misma
// Google Sheet de siempre. Propiedad del script necesaria:
//   COMIDAS_SPREADSHEET_ID = ID de la hoja de Comidas
// Todo va dentro de una función para que sus utilidades no choquen con
// las de otras secciones.
// =====================================================================

const SECCION_COMIDAS = (function () {
  var DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

  // ---------- utilidades de hoja ----------

  function getSS_() {
    var id = PropertiesService.getScriptProperties().getProperty('COMIDAS_SPREADSHEET_ID');
    if (!id) {
      throw new Error('Falta la propiedad COMIDAS_SPREADSHEET_ID en las propiedades del script Casa.');
    }
    return SpreadsheetApp.openById(id);
  }

  function getSheet_(name, headers) {
    var ss = getSS_();
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.appendRow(headers);
      sh.setFrozenRows(1);
      if (headers[0] === 'weekId') {
        sh.getRange(2, 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
      }
    }
    return sh;
  }

  // rowFilter (opcional) recibe la fila cruda (array, antes de mapearla a
  // objeto) y decide si se conserva. Filtrar en este punto evita construir un
  // objeto por cada fila del histórico cuando solo hace falta un weekId.
  function sheetToObjects_(sh, rowFilter) {
    var values = sh.getDataRange().getValues();
    if (values.length < 2) return [];
    var headers = values[0];
    var rows = values.slice(1).filter(function (r) { return r.join('') !== ''; });
    if (rowFilter) rows = rows.filter(rowFilter);
    return rows.map(function (r) {
      var obj = {};
      headers.forEach(function (h, i) { obj[h] = r[i]; });
      return obj;
    });
  }

  // ---------- caché ----------
  // Caché compartida entre usuarios: recetas y datos semanales cambian poco
  // comparado con las veces que se leen, así que evitamos reabrir la Sheet y
  // releer la hoja entera en cada carga. Se invalida explícitamente en cada
  // escritura correspondiente, así que el TTL solo importa como red de
  // seguridad (máximo que permite Apps Script).
  // Mientras la web original (si_chef) siga en uso, escribe en la misma hoja
  // desde otro script con su propia caché; por eso aquí la caché dura poco.
  var CACHE_TTL_ = 300;

  function cacheGet_(key) {
    var v = CacheService.getScriptCache().get('comidas_' + key);
    return v ? JSON.parse(v) : null;
  }

  function cachePut_(key, value) {
    try {
      CacheService.getScriptCache().put('comidas_' + key, JSON.stringify(value), CACHE_TTL_);
    } catch (e) {
      // p.ej. valor por encima del límite de tamaño de la caché (100 KB):
      // mejor servir sin caché que romper la petición entera.
    }
  }

  function cacheRemove_(key) {
    CacheService.getScriptCache().remove('comidas_' + key);
  }

  function withLock_(fn) {
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      return fn();
    } finally {
      lock.releaseLock();
    }
  }

  // Google Sheets a veces convierte automáticamente un texto tipo "2026-07-06"
  // en una celda de tipo Fecha. Esta función deja el weekId siempre en el mismo
  // formato de texto (yyyy-MM-dd), venga la celda como texto o como Fecha.
  function normalizeWeekId_(value) {
    if (Object.prototype.toString.call(value) === '[object Date]') {
      return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    return String(value);
  }

  // ---------- RECETAS ----------
  // Hoja "Recetas": id | nombre | tipo | ingredientesJSON | elaboracion | enlace
  // (elaboracion es texto libre, un paso por línea; enlace es la URL del vídeo
  // o web de origen, opcional. En hojas creadas antes de añadir alguna de estas
  // columnas, hay que añadir la cabecera a mano en la celda correspondiente la
  // primera vez — este código no reescribe cabeceras existentes.)

  function getRecipes() {
    var cached = cacheGet_('recipes');
    if (cached) return cached;
    var sh = getSheet_('Recetas', ['id', 'nombre', 'tipo', 'ingredientesJSON', 'elaboracion', 'enlace']);
    var result = sheetToObjects_(sh).map(function (o) {
      var ingredients = [];
      try { ingredients = JSON.parse(o.ingredientesJSON || '[]'); } catch (e) {}
      return { id: String(o.id), name: o.nombre, meal: o.tipo, ingredients: ingredients, steps: o.elaboracion || '', link: o.enlace || '' };
    });
    cachePut_('recipes', result);
    return result;
  }

  function saveRecipe(recipe) {
    return withLock_(function () {
      var sh = getSheet_('Recetas', ['id', 'nombre', 'tipo', 'ingredientesJSON', 'elaboracion', 'enlace']);
      var data = sh.getDataRange().getValues();
      var rowIndex = -1;
      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(recipe.id)) { rowIndex = i + 1; break; }
      }
      var rowVals = [recipe.id, recipe.name, recipe.meal, JSON.stringify(recipe.ingredients || []), recipe.steps || '', recipe.link || ''];
      if (rowIndex > -1) {
        sh.getRange(rowIndex, 1, 1, 6).setValues([rowVals]);
      } else {
        sh.appendRow(rowVals);
      }
      cacheRemove_('recipes');
      return true;
    });
  }

  function deleteRecipeById(id) {
    return withLock_(function () {
      var sh = getSheet_('Recetas', ['id', 'nombre', 'tipo', 'ingredientesJSON', 'elaboracion', 'enlace']);
      var data = sh.getDataRange().getValues();
      for (var i = data.length - 1; i >= 1; i--) {
        if (String(data[i][0]) === String(id)) sh.deleteRow(i + 1);
      }
      cacheRemove_('recipes');
      return true;
    });
  }

  // Fuerza una relectura de la hoja "Recetas", ignorando la caché de 6h.
  // Necesario porque los edits manuales en la Sheet (fuera de la app) no
  // pasan por saveRecipe/deleteRecipeById, así que no la invalidan solos.
  function refreshRecipesCache() {
    cacheRemove_('recipes');
    return getRecipes();
  }

  // ---------- PLAN SEMANAL ----------
  // Hoja "PlanSemanal": weekId | dia | comidaId | cenaId

  function getWeekPlan(weekId) {
    var key = 'weekplan_' + weekId;
    var cached = cacheGet_(key);
    if (cached) return cached;
    var sh = getSheet_('PlanSemanal', ['weekId', 'dia', 'comidaId', 'cenaId']);
    var rows = sheetToObjects_(sh, function (r) { return normalizeWeekId_(r[0]) === String(weekId); });
    var plan = {};
    DIAS.forEach(function (d) { plan[d] = { comida: null, cena: null }; });
    rows.forEach(function (r) {
      if (plan[r.dia]) {
        plan[r.dia].comida = r.comidaId ? String(r.comidaId) : null;
        plan[r.dia].cena = r.cenaId ? String(r.cenaId) : null;
      }
    });
    cachePut_(key, plan);
    return plan;
  }

  function setWeekPlanCell(weekId, dia, meal, recipeId) {
    return withLock_(function () {
      var sh = getSheet_('PlanSemanal', ['weekId', 'dia', 'comidaId', 'cenaId']);
      var data = sh.getDataRange().getValues();
      var rowIndex = -1;
      for (var i = 1; i < data.length; i++) {
        if (normalizeWeekId_(data[i][0]) === String(weekId) && data[i][1] === dia) { rowIndex = i + 1; break; }
      }
      if (rowIndex === -1) {
        var newRow = [weekId, dia, meal === 'comida' ? (recipeId || '') : '', meal === 'cena' ? (recipeId || '') : ''];
        sh.appendRow(newRow);
      } else {
        var col = meal === 'comida' ? 3 : 4;
        sh.getRange(rowIndex, col).setValue(recipeId || '');
      }
      cacheRemove_('weekplan_' + weekId);
      return true;
    });
  }

  // Guarda el plan de una semana completa (7 días x comida/cena) en una sola
  // operación: un único bloqueo, una única lectura de la hoja y como mucho un
  // puñado de escrituras, en vez de 14 llamadas independientes a setWeekPlanCell.
  function setWeekPlan(weekId, plan) {
    return withLock_(function () {
      var sh = getSheet_('PlanSemanal', ['weekId', 'dia', 'comidaId', 'cenaId']);
      var data = sh.getDataRange().getValues();
      var rowIndexByDia = {};
      for (var i = 1; i < data.length; i++) {
        if (normalizeWeekId_(data[i][0]) === String(weekId)) {
          rowIndexByDia[data[i][1]] = i + 1;
        }
      }
      var newRows = [];
      DIAS.forEach(function (dia) {
        var entry = (plan && plan[dia]) || {};
        var comidaId = entry.comida || '';
        var cenaId = entry.cena || '';
        var rowIndex = rowIndexByDia[dia];
        if (rowIndex) {
          sh.getRange(rowIndex, 3, 1, 2).setValues([[comidaId, cenaId]]);
        } else {
          newRows.push([weekId, dia, comidaId, cenaId]);
        }
      });
      if (newRows.length) {
        sh.getRange(sh.getLastRow() + 1, 1, newRows.length, 4).setValues(newRows);
      }
      cacheRemove_('weekplan_' + weekId);
      return true;
    });
  }

  // ---------- LISTA: PRODUCTOS SUELTOS ----------
  // Hoja "ListaExtra": weekId | id | nombre | cantidad | unidad | categoria

  function getShoppingExtras(weekId) {
    var key = 'extras_' + weekId;
    var cached = cacheGet_(key);
    if (cached) return cached;
    var sh = getSheet_('ListaExtra', ['weekId', 'id', 'nombre', 'cantidad', 'unidad', 'categoria']);
    var result = sheetToObjects_(sh, function (r) { return normalizeWeekId_(r[0]) === String(weekId); })
      .map(function (o) { return { id: String(o.id), name: o.nombre, qty: o.cantidad, unit: o.unidad, cat: o.categoria }; });
    cachePut_(key, result);
    return result;
  }

  function addShoppingExtra(weekId, item) {
    return withLock_(function () {
      var sh = getSheet_('ListaExtra', ['weekId', 'id', 'nombre', 'cantidad', 'unidad', 'categoria']);
      sh.appendRow([weekId, item.id, item.name, item.qty || '', item.unit || '', item.cat || 'Otros']);
      cacheRemove_('extras_' + weekId);
      return true;
    });
  }

  function deleteShoppingExtra(weekId, extraId) {
    return withLock_(function () {
      var sh = getSheet_('ListaExtra', ['weekId', 'id', 'nombre', 'cantidad', 'unidad', 'categoria']);
      var data = sh.getDataRange().getValues();
      for (var i = data.length - 1; i >= 1; i--) {
        if (normalizeWeekId_(data[i][0]) === String(weekId) && String(data[i][1]) === String(extraId)) sh.deleteRow(i + 1);
      }
      cacheRemove_('extras_' + weekId);
      return true;
    });
  }

  // ---------- LISTA: MARCADOS ----------
  // Hoja "ListaMarcados": weekId | itemKey | marcado

  function getShoppingChecked(weekId) {
    var key = 'checked_' + weekId;
    var cached = cacheGet_(key);
    if (cached) return cached;
    var sh = getSheet_('ListaMarcados', ['weekId', 'itemKey', 'marcado']);
    var rows = sheetToObjects_(sh, function (r) { return normalizeWeekId_(r[0]) === String(weekId); });
    var map = {};
    rows.forEach(function (r) { map[r.itemKey] = (r.marcado === true || r.marcado === 'TRUE' || r.marcado === 'true'); });
    cachePut_(key, map);
    return map;
  }

  function setShoppingChecked(weekId, itemKey, value) {
    return withLock_(function () {
      var sh = getSheet_('ListaMarcados', ['weekId', 'itemKey', 'marcado']);
      var data = sh.getDataRange().getValues();
      var rowIndex = -1;
      for (var i = 1; i < data.length; i++) {
        if (normalizeWeekId_(data[i][0]) === String(weekId) && data[i][1] === itemKey) { rowIndex = i + 1; break; }
      }
      if (rowIndex === -1) {
        sh.appendRow([weekId, itemKey, value]);
      } else {
        sh.getRange(rowIndex, 3).setValue(value);
      }
      cacheRemove_('checked_' + weekId);
      return true;
    });
  }

  function clearShoppingChecked(weekId) {
    return withLock_(function () {
      var sh = getSheet_('ListaMarcados', ['weekId', 'itemKey', 'marcado']);
      var data = sh.getDataRange().getValues();
      for (var i = data.length - 1; i >= 1; i--) {
        if (normalizeWeekId_(data[i][0]) === String(weekId)) sh.deleteRow(i + 1);
      }
      cacheRemove_('checked_' + weekId);
      return true;
    });
  }

  // ---------- BATCH COOKING ----------
  // Gemini lee las recetas elegidas para la sesión y devuelve, para cada una, dónde se cocina,
  // cuánto tarda y cuánto aguanta, y las tareas que se hacen una sola vez para varias recetas.
  // La web dibuja con eso el plan (carriles, orden, táperes); si esto falla, usa sus propias reglas.
  var EQUIPOS_ = ['horno', 'fuego', 'sarten', 'frio'];

  function planBatch(p) {
    var recetas = (Array.isArray(p.recetas) ? p.recetas : []).slice(0, 20).map(function (r) {
      return {
        id: String(r.id || ''),
        nombre: String(r.nombre || '').slice(0, 120),
        raciones: Math.max(1, Math.min(14, Number(r.raciones) || 1)),
        ingredientes: (Array.isArray(r.ingredientes) ? r.ingredientes : []).slice(0, 40).map(function (i) {
          return [i.qty, i.unit, i.name].filter(function (x) { return x !== undefined && x !== null && String(x).trim(); }).join(' ').slice(0, 80);
        }),
        elaboracion: String(r.elaboracion || '').slice(0, 2500),
      };
    }).filter(function (r) { return r.id && r.nombre; });
    if (!recetas.length) throw new Error('No hay recetas para la sesión');
    var ids = recetas.map(function (r) { return r.id; });

    var prompt = [
      'Eres un cocinero que organiza sesiones de batch cooking en casa: cocinar de una vez varias recetas para varios días.',
      'Estas son las recetas de la sesión (raciones = cuántas comidas sale de cada una; las cantidades son de una vez):',
      JSON.stringify(recetas),
      '',
      'Devuelve SOLO un objeto JSON con esta forma:',
      '{',
      '  "recetas": [ { "id": "el id tal cual", "equipo": "horno, fuego, sarten o frio (donde pasa la mayor parte del tiempo)",',
      '    "minutos": "tiempo total de cocción en minutos (número entero)", "nevera": "días que aguanta en la nevera ya cocinada (entero)",',
      '    "congelar": "true si se puede congelar bien, false si no", "nota": "consejo breve para esta sesión o cadena vacía" } ],',
      '  "tareas": [ { "texto": "tarea en imperativo, máximo 90 caracteres, p. ej. «Pica 4 cebollas de una vez»", "recetas": ["ids de las recetas a las que sirve"] } ]',
      '}',
      'Reglas para "tareas": solo lo que de verdad se puede hacer una vez para dos o más recetas: ingredientes que pelar, lavar, picar o cortar a la vez (suma las cantidades multiplicando por las raciones), bases comunes como un sofrito o un caldo, cocer juntos arroz o pasta, o hornear a la vez lo que va a la misma temperatura. Ordénalas de más a menos útil. Como mucho 8.',
      'Escribe en castellano. Si un dato no se puede saber por la receta, usa un valor prudente. No inventes ingredientes.',
    ].join('\n');

    var r = geminiJson_(prompt, null);
    var porId = {};
    (Array.isArray(r.recetas) ? r.recetas : []).forEach(function (x) {
      var id = String(x && x.id || '');
      if (ids.indexOf(id) < 0) return;
      var min = Math.round(geminiNumero_(x.minutos) || 0);
      var nev = Math.round(geminiNumero_(x.nevera) || 0);
      porId[id] = {
        equipo: EQUIPOS_.indexOf(x.equipo) >= 0 ? x.equipo : 'fuego',
        minutos: Math.max(5, Math.min(480, min || 30)),
        nevera: Math.max(0, Math.min(7, nev || 3)),
        congelar: x.congelar === true || x.congelar === 'true',
        nota: geminiTextoCorto_(x.nota, 140) || '',
      };
    });
    var tareas = (Array.isArray(r.tareas) ? r.tareas : []).map(function (t) {
      return {
        texto: geminiTextoCorto_(t && t.texto, 120),
        recetas: (Array.isArray(t && t.recetas) ? t.recetas : []).map(String).filter(function (id) { return ids.indexOf(id) >= 0; }),
      };
    }).filter(function (t) { return t.texto; }).slice(0, 8);
    return { recetas: porId, tareas: tareas };
  }

  // ---------- RECETA DESDE UN ENLACE (Gemini) ----------
  // Lee una receta de un vídeo público de YouTube o de una web y devuelve los
  // campos del formulario para revisarlos. No guarda nada en la hoja.
  var TIPOS_ = ['comida', 'cena', 'ambas', 'reposteria'];
  var CATEGORIAS_ = ['Fruta y verdura', 'Carne y pescado', 'Lácteos y huevos', 'Pan y cereales', 'Despensa', 'Congelados', 'Otros'];

  function sinTildes_(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  }

  // Devuelve el enlace normal del vídeo (youtube.com/watch?v=…) o null si no es de YouTube.
  function enlaceYoutube_(url) {
    var m = url.match(/^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/i);
    return m ? 'https://www.youtube.com/watch?v=' + m[1] : null;
  }

  function decodificar_(s) {
    return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
      .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); });
  }

  // Busca el bloque de datos de receta (schema.org Recipe) que llevan casi todas las webs de recetas.
  function recetaEstructurada_(html) {
    var re = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi, m;
    function buscar(o) {
      if (!o || typeof o !== 'object') return null;
      if (Array.isArray(o)) {
        for (var i = 0; i < o.length; i++) { var r = buscar(o[i]); if (r) return r; }
        return null;
      }
      var t = o['@type'];
      if (t === 'Recipe' || (Array.isArray(t) && t.indexOf('Recipe') >= 0)) return o;
      return buscar(o['@graph']);
    }
    while ((m = re.exec(html))) {
      try {
        var r = buscar(JSON.parse(m[1].trim()));
        if (r) return JSON.stringify(r).slice(0, 15000);
      } catch (e) { /* bloque no válido: sigue buscando */ }
    }
    return '';
  }

  function textoDeWeb_(url) {
    var res;
    try {
      res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: { 'Accept-Language': 'es-ES,es;q=0.9' } });
    } catch (e) {
      throw error_('No se puede abrir esa web (' + e.message + ')', 'enlace');
    }
    if (res.getResponseCode() >= 300) throw error_('La web no deja leer la receta (error ' + res.getResponseCode() + ')', 'enlace');
    var html = res.getContentText();
    var datos = recetaEstructurada_(html);
    var texto = decodificar_(html
      .replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '))
      .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{2,}/g, '\n').trim().slice(0, 25000);
    if (!datos && texto.length < 200) throw error_('No he encontrado ninguna receta en esa web', 'enlace');
    return (datos ? 'Datos de receta de la página (schema.org):\n' + datos + '\n\n' : '') + 'Texto de la página:\n' + texto;
  }

  function recetaDesdeEnlace(p) {
    var url = String(p.enlace || '').trim();
    if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(url)) throw error_('Pega un enlace que empiece por https://', 'datos');
    var yt = enlaceYoutube_(url);
    var conocidos = (Array.isArray(p.ingredientes) ? p.ingredientes : []).map(function (x) { return String(x || '').trim().slice(0, 60); })
      .filter(Boolean).slice(0, 400);

    var prompt = [
      'Eres un extractor de recetas de cocina. Te paso ' + (yt ? 'un vídeo de YouTube' : 'el contenido de una web de recetas') + ' y tu única tarea es devolver los datos estructurados de esa receta.',
      '',
      'Devuelve SOLO este JSON, en español:',
      '{"nombre":"...","tipo":"comida|cena|ambas|reposteria","ingredientes":[{"name":"Cebolla","qty":"1","unit":"ud","cat":"Fruta y verdura"}],"pasos":["Pica la cebolla y sofríe","..."]}',
      '',
      '- nombre: nombre corto y claro del plato.',
      '- tipo: "comida" si es un plato típico de mediodía (guisos, arroces, pasta contundente...); "cena" si es un plato más ligero típico de noche (ensaladas, tortillas, cremas...); "ambas" si sirve igual para comida o cena (si no está claro y no es dulce, usa "ambas"); "reposteria" si es un postre, dulce, bizcocho, tarta, galletas, bollería, etc.',
      '- ingredientes: name es el nombre del ingrediente sin cantidades ni adjetivos (ej. "Cebolla", no "1 cebolla grande picada"); qty, la cantidad como texto (ej. "300", "2", "1/2", "al gusto"); unit, la unidad (ej. "g", "ml", "ud", "cucharadas", "diente", o "" si no aplica); cat, EXACTAMENTE una de estas: ' + CATEGORIAS_.join(', ') + '.',
      conocidos.length ? '- Estos son los ingredientes que ya uso en otras recetas. Si uno de la receta es el mismo, escribe el nombre exactamente igual que aquí: ' + conocidos.join(', ') + '.' : '',
      '- pasos: los pasos de preparación, esquematizados y breves. Cada paso es una frase corta y concreta (una acción por paso), en infinitivo o imperativo. No los numeres. Incluye tiempos y temperaturas si se mencionan (ej. "Hornea a 180°C 25 min"). Si no hay información suficiente sobre la elaboración, devuelve [] en vez de inventarla.',
      '',
      'Reglas importantes:',
      yt ? '- Usa la descripción, los subtítulos y lo que se dice y se muestra en el vídeo para identificar ingredientes, cantidades y pasos.' : '- Usa los datos de receta de la página si están; si no, el texto de la página. Ignora comentarios, anuncios y otras recetas que aparezcan.',
      '- Si faltan cantidades exactas, estima una cantidad razonable para 4 personas en vez de dejarlo vacío.',
      '- No añadas ingredientes que no aparezcan en la receta original, ni incluyas utensilios como ingredientes.',
      '- Los ingredientes opcionales inclúyelos igual.',
      '- Si no hay ninguna receta de cocina, devuelve {"nombre":"","tipo":"ambas","ingredientes":[],"pasos":[]}.',
    ].filter(function (l) { return l !== ''; }).join('\n');

    var r = yt ? geminiJson_(prompt, [{ uri: yt }]) : geminiJson_(prompt + '\n\n' + textoDeWeb_(url), null);
    r = r || {};

    var porNombre = {};
    conocidos.forEach(function (n) { porNombre[sinTildes_(n)] = n; });
    var ingredientes = (Array.isArray(r.ingredientes) ? r.ingredientes : []).map(function (i) {
      i = i || {};
      var name = geminiTextoCorto_(i.name, 60);
      if (!name) return null;
      return {
        name: porNombre[sinTildes_(name)] || name,
        qty: geminiTextoCorto_(i.qty, 20) || '',
        unit: geminiTextoCorto_(i.unit, 20) || '',
        cat: CATEGORIAS_.indexOf(i.cat) >= 0 ? i.cat : 'Otros',
      };
    }).filter(Boolean).slice(0, 60);
    var pasos = (Array.isArray(r.pasos) ? r.pasos : String(r.pasos || '').split(/\n|\\n/))
      .map(function (s) { return geminiTextoCorto_(s, 200); }).filter(Boolean).slice(0, 40);
    var nombre = geminiTextoCorto_(r.nombre, 120);
    if (!nombre && !ingredientes.length) throw error_('No he encontrado ninguna receta en ese enlace', 'enlace');

    return {
      name: nombre || '',
      meal: TIPOS_.indexOf(r.tipo) >= 0 ? r.tipo : 'ambas',
      ingredients: ingredientes,
      steps: pasos.join('\n'),
      link: url,
    };
  }

  // ---------- acciones ----------
  function ver(fn) { return { tipo: 'ver', fn: fn }; }
  function editar(fn) { return { tipo: 'editar', fn: fn }; }

  return {
    acciones: {
      getRecipes: ver(function () { return getRecipes(); }),
      refreshRecipesCache: ver(function () { return refreshRecipesCache(); }),
      getWeekPlan: ver(function (p) { return getWeekPlan(p.weekId); }),
      getShoppingExtras: ver(function (p) { return getShoppingExtras(p.weekId); }),
      getShoppingChecked: ver(function (p) { return getShoppingChecked(p.weekId); }),
      saveRecipe: editar(function (p) { return saveRecipe(p.recipe); }),
      deleteRecipeById: editar(function (p) { return deleteRecipeById(p.id); }),
      setWeekPlanCell: editar(function (p) { return setWeekPlanCell(p.weekId, p.dia, p.meal, p.recipeId); }),
      setWeekPlan: editar(function (p) { return setWeekPlan(p.weekId, p.plan); }),
      addShoppingExtra: editar(function (p) { return addShoppingExtra(p.weekId, p.item); }),
      deleteShoppingExtra: editar(function (p) { return deleteShoppingExtra(p.weekId, p.extraId); }),
      setShoppingChecked: editar(function (p) { return setShoppingChecked(p.weekId, p.itemKey, p.value); }),
      clearShoppingChecked: editar(function (p) { return clearShoppingChecked(p.weekId); }),
      // Usa Gemini: como en el resto de Casa, solo con permiso de editar (con "ver", la web usa su plan automático).
      planBatch: editar(function (p) { return planBatch(p); }),
      recetaDesdeEnlace: editar(function (p) { return recetaDesdeEnlace(p); }),
    },
  };
})();
