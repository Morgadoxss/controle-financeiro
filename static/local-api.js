/* Controle Financeiro — API local para GitHub Pages (*.github.io).
 *
 * Intercepta fetch('/api/...') e o clique em #csvBtn SOMENTE quando rodando
 * em *.github.io ou quando o backend /api/health não está acessível.
 * Mantém o backend FastAPI + SQLite intacto para desenvolvimento local.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'controle_financeiro_pages_v1';
  var CATEGORIAS_RECEITA = ['Salário', 'Freelance', 'Outros'];
  var CATEGORIAS_DESPESA = [
    'Moradia', 'Mercado', 'Transporte', 'Contas', 'Lazer',
    'Saúde', 'Educação', 'Assinaturas', 'Outros',
  ];
  var FORMAS_PAGAMENTO = ['Pix', 'Cartão de crédito', 'Débito', 'Dinheiro', 'Boleto'];

  var isGitHubPages = /\.github\.io$/i.test(window.location.hostname);
  var useLocal = isGitHubPages;
  var probePromise = null;
  var memoryFallback = null;
  var originalFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function round1(n) {
    return Math.round((Number(n) + Number.EPSILON) * 10) / 10;
  }

  function createRng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randUniform(rng, min, max) {
    return round2(min + rng() * (max - min));
  }

  function randInt(rng, min, max) {
    var lo = Math.ceil(min);
    var hi = Math.floor(max);
    if (hi <= lo) return lo;
    return Math.floor(rng() * (hi - lo + 1)) + lo;
  }

  function randChoice(rng, list) {
    return list[Math.floor(rng() * list.length)];
  }

  function mesesAtras(ano, mes, quantidade) {
    var y = ano;
    var m = mes - quantidade;
    while (m <= 0) {
      m += 12;
      y -= 1;
    }
    return { year: y, month: m };
  }

  function formatMonth(year, month) {
    return year + '-' + pad2(month);
  }

  function generateSeed() {
    var rng = createRng(42);
    var hoje = new Date();
    var refYear = hoje.getFullYear();
    var refMonth = hoje.getMonth() + 1;
    var refDay = hoje.getDate();
    var rows = [];
    var nextId = 1;

    function push(type, description, amount, category, date, paymentMethod) {
      rows.push({
        id: nextId++,
        type: type,
        description: description,
        amount: round2(amount),
        category: category,
        date: date,
        payment_method: paymentMethod,
      });
    }

    var offsets = [5, 4, 3, 2, 1, 0];
    for (var i = 0; i < offsets.length; i++) {
      var offset = offsets[i];
      var inicio = mesesAtras(refYear, refMonth, offset);
      var ultimoDia = offset === 0 ? refDay : 28;
      var dia = function (d) {
        return inicio.year + '-' + pad2(inicio.month) + '-' + pad2(Math.min(d, ultimoDia));
      };

      push('receita', 'Salário mensal', 3600.00, 'Salário', dia(5), 'Pix');
      push('despesa', 'Aluguel', 1100.00, 'Moradia', dia(10), 'Boleto');
      push('despesa', 'Conta de luz', randUniform(rng, 95, 160), 'Contas', dia(15), 'Boleto');
      push('despesa', 'Internet fibra', 99.90, 'Contas', dia(12), 'Cartão de crédito');
      push('despesa', 'Celular', 54.90, 'Contas', dia(18), 'Cartão de crédito');
      push('despesa', 'Vale-transporte', 220.00, 'Transporte', dia(6), 'Débito');
      push('despesa', 'Streaming de vídeo', 39.90, 'Assinaturas', dia(8), 'Cartão de crédito');
      push('despesa', 'Streaming de música', 21.90, 'Assinaturas', dia(8), 'Cartão de crédito');
      push('despesa', 'Academia', 89.90, 'Saúde', dia(7), 'Cartão de crédito');
      push('despesa', 'Curso online', 49.90, 'Educação', dia(20), 'Cartão de crédito');

      for (var semana = 0; semana < 4; semana++) {
        push(
          'despesa',
          'Mercado da semana',
          randUniform(rng, 190, 290),
          'Mercado',
          dia(3 + semana * 7),
          'Débito'
        );
      }
      for (var l = 0; l < 3; l++) {
        push(
          'despesa',
          randChoice(rng, ['Cinema', 'Restaurante', 'Show', 'Jogo novo']),
          randUniform(rng, 45, 180),
          'Lazer',
          dia(randInt(rng, 1, ultimoDia)),
          'Pix'
        );
      }
      for (var t = 0; t < 2; t++) {
        push(
          'despesa',
          randChoice(rng, ['Combustível', 'Uber', 'Estacionamento']),
          randUniform(rng, 35, 150),
          'Transporte',
          dia(randInt(rng, 1, ultimoDia)),
          'Cartão de crédito'
        );
      }
      if (offset !== 1) {
        push(
          'receita',
          'Trabalho freelance',
          randUniform(rng, 400, 900),
          'Freelance',
          dia(randInt(rng, Math.min(10, ultimoDia), ultimoDia)),
          'Pix'
        );
      }
    }

    return {
      nextId: nextId,
      transactions: rows,
      monthly_goal: 800,
      demo: true,
    };
  }

  function loadStore() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.transactions)) {
          var store = {
            nextId: Number(parsed.nextId) > 0
              ? Number(parsed.nextId)
              : parsed.transactions.reduce(function (m, r) { return Math.max(m, Number(r.id) || 0); }, 0) + 1,
            transactions: parsed.transactions,
            monthly_goal: typeof parsed.monthly_goal === 'number' && parsed.monthly_goal >= 0
              ? parsed.monthly_goal
              : 500,
            demo: parsed.demo === true,
            cleared: parsed.cleared === true,
          };
          // Cópias antigas da demonstração (sem a flag) são reconhecidas
          // pelo salário de exemplo, para o selo aparecer também nelas.
          if (!store.demo && store.transactions.some(function (r) {
            return r && r.description === 'Salário mensal' && Number(r.amount) === 3200;
          })) {
            store.demo = true;
          }
          var mesAtual = new Date().toISOString().slice(0, 7);
          var temMesAtual = store.transactions.some(function (r) {
            return r && String(r.date).slice(0, 7) === mesAtual;
          });
          // Sem nenhum lançamento (e sem o usuário ter limpado de propósito)
          // ou demonstração antiga sem dados do mês atual: semeia de novo.
          // Dados reais salvos pelo usuário nunca são sobrescritos.
          if ((!store.transactions.length && !store.cleared) || (store.demo && !temMesAtual)) {
            var seeded = generateSeed();
            saveStore(seeded);
            return seeded;
          }
          return store;
        }
      }
    } catch (_) {
      if (memoryFallback) return memoryFallback;
    }

    var seeded = generateSeed();
    saveStore(seeded);
    return seeded;
  }

  function saveStore(store) {
    memoryFallback = store;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_) {
      // Sem localStorage disponível, mantém em memória nesta sessão
    }
  }

  function jsonResponse(data, status) {
    return new Response(JSON.stringify(data), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  function csvCell(value) {
    var s = String(value == null ? '' : value);
    if (/^[=+\-@\t\r]/.test(s)) {
      s = "'" + s;
    }
    if (/[;"\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function buildCsv(month, transactions) {
    var rows = transactions
      .filter(function (r) { return String(r.date).slice(0, 7) === month; })
      .slice()
      .sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return a.id - b.id;
      });

    var lines = [['Data', 'Tipo', 'Descrição', 'Categoria', 'Forma de pagamento', 'Valor (R$)'].map(csvCell).join(';')];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var parts = String(r.date).split('-');
      var dataBr = parts.length === 3 ? parts[2] + '/' + parts[1] + '/' + parts[0] : r.date;
      var valorBr = Number(r.amount).toFixed(2).replace('.', ',');
      lines.push([
        dataBr, r.type, r.description, r.category, r.payment_method, valorBr,
      ].map(csvCell).join(';'));
    }
    return '\ufeff' + lines.join('\r\n') + '\r\n';
  }

  function downloadCsv(month) {
    var store = loadStore();
    var csv = buildCsv(month, store.transactions);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'financeiro-' + month + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function validateTransactionPayload(payload) {
    if (!payload || typeof payload !== 'object') return null;
    var type = payload.type;
    var description = typeof payload.description === 'string' ? payload.description.trim() : '';
    var amount = Number(payload.amount);
    var category = typeof payload.category === 'string' ? payload.category.trim() : '';
    var date = typeof payload.date === 'string' ? payload.date : '';
    var paymentMethod = typeof payload.payment_method === 'string' && payload.payment_method
      ? payload.payment_method
      : 'Pix';

    if (type !== 'receita' && type !== 'despesa') return null;
    if (!description || description.length > 120) return null;
    if (!isFinite(amount) || amount <= 0) return null;
    if (!category || category.length > 60) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

    return {
      type: type,
      description: description,
      amount: round2(amount),
      category: category,
      date: date,
      payment_method: paymentMethod,
    };
  }

  async function readJsonBody(init, input) {
    if (init && init.body != null) {
      if (typeof init.body === 'string') return JSON.parse(init.body);
      if (typeof Blob !== 'undefined' && init.body instanceof Blob) {
        return JSON.parse(await init.body.text());
      }
      return init.body;
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      return await input.clone().json();
    }
    return null;
  }

  async function handleLocalApi(parsed, init, input) {
    var method = ((init && init.method) || (typeof Request !== 'undefined' && input instanceof Request && input.method) || 'GET').toUpperCase();
    var path = parsed.pathname;
    var store = loadStore();

    if (path === '/api/health' && method === 'GET') {
      return jsonResponse({ ok: true, transactions: store.transactions.length });
    }

    if (path === '/api/meta' && method === 'GET') {
      return jsonResponse({
        categorias_receita: CATEGORIAS_RECEITA,
        categorias_despesa: CATEGORIAS_DESPESA,
        formas_pagamento: FORMAS_PAGAMENTO,
        demo: store.demo === true,
      });
    }

    if (path === '/api/transactions' && method === 'GET') {
      var month = parsed.searchParams.get('month') || '';
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return jsonResponse({ detail: 'Mês inválido' }, 422);
      }
      var typeFilter = parsed.searchParams.get('type');
      var catFilter = parsed.searchParams.get('category');
      var filtered = store.transactions.filter(function (r) {
        if (String(r.date).slice(0, 7) !== month) return false;
        if (typeFilter && r.type !== typeFilter) return false;
        if (catFilter && r.category !== catFilter) return false;
        return true;
      });
      filtered.sort(function (a, b) {
        if (a.date !== b.date) return a.date > b.date ? -1 : 1;
        return b.id - a.id;
      });
      return jsonResponse(filtered);
    }

    if (path === '/api/transactions' && method === 'POST') {
      var createBody;
      try {
        createBody = await readJsonBody(init, input);
      } catch (_) {
        return jsonResponse({ detail: 'JSON inválido' }, 400);
      }
      var validNew = validateTransactionPayload(createBody);
      if (!validNew) return jsonResponse({ detail: 'Dados inválidos' }, 422);
      var created = {
        id: store.nextId++,
        type: validNew.type,
        description: validNew.description,
        amount: validNew.amount,
        category: validNew.category,
        date: validNew.date,
        payment_method: validNew.payment_method,
      };
      store.transactions.push(created);
      if (store.cleared) store.cleared = false;
      saveStore(store);
      return jsonResponse(created, 201);
    }

    var txMatch = path.match(/^\/api\/transactions\/(\d+)$/);
    if (txMatch) {
      var txId = Number(txMatch[1]);
      var idx = store.transactions.findIndex(function (r) { return r.id === txId; });

      if (method === 'PUT') {
        var updateBody;
        try {
          updateBody = await readJsonBody(init, input);
        } catch (_) {
          return jsonResponse({ detail: 'JSON inválido' }, 400);
        }
        var validUpd = validateTransactionPayload(updateBody);
        if (!validUpd) return jsonResponse({ detail: 'Dados inválidos' }, 422);
        if (idx === -1) return jsonResponse({ detail: 'Lançamento não encontrado' }, 404);
        var updated = {
          id: txId,
          type: validUpd.type,
          description: validUpd.description,
          amount: validUpd.amount,
          category: validUpd.category,
          date: validUpd.date,
          payment_method: validUpd.payment_method,
        };
        store.transactions[idx] = updated;
        saveStore(store);
        return jsonResponse(updated);
      }

      if (method === 'DELETE') {
        if (idx === -1) return jsonResponse({ detail: 'Lançamento não encontrado' }, 404);
        store.transactions.splice(idx, 1);
        if (!store.transactions.length) {
          store.demo = false;
          store.cleared = true;
        }
        saveStore(store);
        return jsonResponse({ ok: true });
      }
    }

    if (path === '/api/summary' && method === 'GET') {
      var sMonth = parsed.searchParams.get('month') || '';
      if (!/^\d{4}-\d{2}$/.test(sMonth)) {
        return jsonResponse({ detail: 'Mês inválido' }, 422);
      }
      var receitas = 0;
      var despesas = 0;
      var qtd = 0;
      var catTotals = Object.create(null);

      for (var i = 0; i < store.transactions.length; i++) {
        var row = store.transactions[i];
        if (String(row.date).slice(0, 7) !== sMonth) continue;
        qtd += 1;
        var val = Number(row.amount) || 0;
        if (row.type === 'receita') {
          receitas += val;
        } else {
          despesas += val;
          catTotals[row.category] = (catTotals[row.category] || 0) + val;
        }
      }

      var porCategoria = Object.keys(catTotals)
        .map(function (cat) { return { category: cat, total: round2(catTotals[cat]) }; })
        .sort(function (a, b) { return b.total - a.total; });

      var refY = Number(sMonth.slice(0, 4));
      var refM = Number(sMonth.slice(5, 7));
      var evolucao = [];
      for (var offset = 5; offset >= 0; offset--) {
        var d = mesesAtras(refY, refM, offset);
        var key = formatMonth(d.year, d.month);
        var rSum = 0;
        var dSum = 0;
        for (var j = 0; j < store.transactions.length; j++) {
          var tr = store.transactions[j];
          if (String(tr.date).slice(0, 7) !== key) continue;
          if (tr.type === 'receita') rSum += Number(tr.amount) || 0;
          else dSum += Number(tr.amount) || 0;
        }
        evolucao.push({
          month: key,
          receitas: round2(rSum),
          despesas: round2(dSum),
        });
      }

      var saldo = round2(receitas - despesas);
      var metaValor = Number(store.monthly_goal) || 0;
      return jsonResponse({
        month: sMonth,
        receitas: round2(receitas),
        despesas: round2(despesas),
        saldo: saldo,
        lancamentos: qtd,
        meta_mensal: metaValor,
        meta_progresso_pct: metaValor > 0 ? round1(Math.max(saldo, 0) / metaValor * 100) : 0,
        despesas_por_categoria: porCategoria,
        evolucao_6_meses: evolucao,
      });
    }

    if (path === '/api/goal' && method === 'PUT') {
      var goalBody;
      try {
        goalBody = await readJsonBody(init, input);
      } catch (_) {
        return jsonResponse({ detail: 'JSON inválido' }, 400);
      }
      var goalValue = Number(goalBody && goalBody.monthly_goal);
      if (!isFinite(goalValue) || goalValue < 0) {
        return jsonResponse({ detail: 'Meta inválida' }, 422);
      }
      store.monthly_goal = goalValue;
      saveStore(store);
      return jsonResponse({ ok: true, monthly_goal: goalValue });
    }

    if (path === '/api/export.csv' && method === 'GET') {
      var csvMonth = parsed.searchParams.get('month') || '';
      if (!/^\d{4}-\d{2}$/.test(csvMonth)) {
        return jsonResponse({ detail: 'Mês inválido' }, 422);
      }
      var csv = buildCsv(csvMonth, store.transactions);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="financeiro-' + csvMonth + '.csv"',
        },
      });
    }

    return jsonResponse({ detail: 'Endpoint não encontrado' }, 404);
  }

  async function shouldUseLocal() {
    if (useLocal) return true;
    if (!originalFetch) {
      useLocal = true;
      return true;
    }
    if (!probePromise) {
      probePromise = (async function () {
        try {
          var res = await originalFetch('/api/health', { cache: 'no-store' });
          if (!res.ok) return true;
          var ct = res.headers.get('content-type') || '';
          if (ct.indexOf('application/json') === -1) return true;
          var data = await res.json();
          return !(data && data.ok === true);
        } catch (_) {
          return true;
        }
      })();
    }
    var fallback = await probePromise;
    if (fallback) useLocal = true;
    return fallback;
  }

  window.fetch = function (input, init) {
    var rawUrl = typeof input === 'string'
      ? input
      : (typeof URL !== 'undefined' && input instanceof URL ? input.href : (input && input.url) || '');

    var parsed;
    try {
      parsed = new URL(rawUrl, window.location.href);
    } catch (_) {
      return originalFetch(input, init);
    }

    if (parsed.origin !== window.location.origin || parsed.pathname.indexOf('/api/') !== 0) {
      return originalFetch(input, init);
    }

    return shouldUseLocal().then(function (local) {
      if (local) return handleLocalApi(parsed, init, input);
      return originalFetch(input, init);
    });
  };

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('#csvBtn') : null;
    if (!btn || !useLocal) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    var monthInput = document.getElementById('month');
    var month = monthInput && monthInput.value
      ? monthInput.value
      : new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    downloadCsv(month);
  }, true);
})();
