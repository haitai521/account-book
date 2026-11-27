/* ============================================================
 * main.js —— 入口：状态、事件绑定、串联
 * 只做流程串联，复杂计算交给 Model / Validate，绘制交给 Render
 * ============================================================ */
(function () {
  'use strict';

  var PAGE_SIZE = 50;

  var EMPTY_FILTER = {
    startDate: '', endDate: '', name: '', project: '', type: '', keyword: ''
  };

  // 唯一数据源
  var state = {
    records: [],
    filter: Object.assign({}, EMPTY_FILTER),
    editingId: null,
    // 默认按时间先后（早→晚）排，点表头可切换
    sort: { key: 'date', order: 'asc' },
    page: 1,
    tab: 'detail',
    // 明细里「日期 + 名字」合并行的展开状态：{ [groupKey]: true }
    expanded: {},
    meta: { names: [], projects: [], schemaVersion: 1 }
  };

  var dom = {};
  var submitting = false;
  var keywordTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  /* ---------------- 初始化 ---------------- */

  function init() {
    cacheDom();

    var loaded = Storage.load();
    state.records = loaded.records;
    state.meta = loaded.meta;

    if (!Storage.isPersistent() && dom.banner) {
      dom.banner.hidden = false;
    }

    Render.formState(dom.form, null, null); // 日期默认今天

    bindHeaderActions();
    bindFormSubmit();
    bindTableActions();
    bindPagination();
    bindFilters();
    bindTabs();
    bindSort();

    renderAll();
    applyTab();
  }

  function cacheDom() {
    dom.form = $('record-form');
    dom.submit = $('btn-submit');
    dom.cancel = $('btn-cancel');

    dom.tbody = $('tbody-detail');
    dom.thead = document.querySelector('#table-detail thead');
    dom.tableWrap = document.querySelector('#panel-detail .table-wrap');
    dom.emptyDetail = $('empty-detail');
    dom.pagination = $('pagination');

    dom.tbodyName = $('tbody-name');
    dom.tbodyProject = $('tbody-project');
    dom.tableWrapName = document.querySelector('#panel-name .table-wrap');
    dom.tableWrapProject = document.querySelector('#panel-project .table-wrap');
    dom.emptyName = $('empty-name');
    dom.emptyProject = $('empty-project');

    dom.panels = { detail: $('panel-detail'), name: $('panel-name'), project: $('panel-project') };
    dom.tabs = document.querySelectorAll('.tab');

    dom.filterStart = $('filter-start');
    dom.filterEnd = $('filter-end');
    dom.filterName = $('filter-name');
    dom.filterProject = $('filter-project');
    dom.filterType = $('filter-type');
    dom.filterKeyword = $('filter-keyword');
    dom.resetFilter = $('btn-reset-filter');

    dom.nameOptions = $('name-options');
    dom.projectOptions = $('project-options');

    dom.banner = $('storage-banner');
    dom.fileImport = $('file-import');
  }

  /* ---------------- 渲染 ---------------- */

  // 四个触发点：新增成功 / 编辑成功 / 删除成功 / 筛选条件变化
  function renderAll() {
    var filtered = Model.filter(state.records, state.filter);

    renderFilters();
    renderDetail(filtered);
    renderGroups(filtered);
  }

  /**
   * 明细：同一天同一个人合并成一行
   * 分页按「行」算，但底部同时显示笔数
   */
  function renderDetail(filtered) {
    var groups = Model.groupByDateName(filtered, state.sort);

    // 清掉已经不存在的展开状态
    var alive = {};
    groups.forEach(function (g) { alive[g.key] = true; });
    Object.keys(state.expanded).forEach(function (key) {
      if (!alive[key]) delete state.expanded[key];
    });

    var total = groups.length;
    var totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;

    var start = (state.page - 1) * PAGE_SIZE;
    var pageGroups = groups.slice(start, start + PAGE_SIZE);

    Render.detail(dom.tbody, pageGroups, {
      editingId: state.editingId,
      expanded: state.expanded
    });
    Render.sortHeaders(dom.thead, state.sort);

    Render.pagination(dom.pagination, {
      page: state.page,
      totalPages: totalPages,
      total: total,
      records: filtered.length,
      pageSize: PAGE_SIZE
    });

    var isEmpty = total === 0;
    if (dom.tableWrap) dom.tableWrap.hidden = isEmpty;
    if (isEmpty) {
      var msg = state.records.length === 0
        ? '还没有记录，先添加一笔'
        : '当前筛选条件下没有记录';
      Render.empty(dom.emptyDetail, msg, true);
    } else {
      Render.empty(dom.emptyDetail, '', false);
    }
  }

  function renderGroups(filtered) {
    var byName = Model.groupSummary(filtered, 'name');
    var byProject = Model.groupSummary(filtered, 'project');

    Render.nameSummary(dom.tbodyName, byName);
    Render.projectSummary(dom.tbodyProject, byProject);

    toggleEmpty(dom.tableWrapName, dom.emptyName, byName.length === 0);
    toggleEmpty(dom.tableWrapProject, dom.emptyProject, byProject.length === 0);
  }

  function toggleEmpty(wrap, emptyEl, isEmpty) {
    if (wrap) wrap.hidden = isEmpty;
    Render.empty(emptyEl, isEmpty ? '当前筛选条件下没有记录' : '', isEmpty);
  }

  function renderFilters() {
    var names = knownValues('name');
    var projects = knownValues('project');

    Render.options(dom.filterName, names);
    Render.options(dom.filterProject, projects);
    Render.datalist(dom.nameOptions, names);
    Render.datalist(dom.projectOptions, projects);

    // 下拉里已经不存在该项时，清掉对应筛选条件
    if (state.filter.name && names.indexOf(state.filter.name) === -1) state.filter.name = '';
    if (state.filter.project && projects.indexOf(state.filter.project) === -1) state.filter.project = '';

    dom.filterName.value = state.filter.name;
    dom.filterProject.value = state.filter.project;
    dom.filterStart.value = state.filter.startDate;
    dom.filterEnd.value = state.filter.endDate;
    dom.filterType.value = state.filter.type;
    if (document.activeElement !== dom.filterKeyword) {
      dom.filterKeyword.value = state.filter.keyword;
    }
  }

  /** 元数据缓存 + 已有记录里出现过的值，去重排序 */
  function knownValues(field) {
    var list = [];

    function add(v) {
      if (typeof v === 'string' && v !== '' && list.indexOf(v) === -1) list.push(v);
    }

    (state.meta[field] || []).forEach(add);
    state.records.forEach(function (r) { add(r[field]); });

    list.sort(function (a, b) {
      return String(a).localeCompare(String(b), 'zh-Hans-CN');
    });

    return list;
  }

  /* ---------------- 表单 ---------------- */

  function readForm() {
    var f = dom.form.elements;
    return {
      date: f.date.value,
      name: f.name.value,
      project: f.project.value,
      type: f.type.value,
      amount: f.amount.value,
      note: f.note.value
    };
  }

  function resetForm() {
    state.editingId = null;
    Render.formState(dom.form, null, null);
    Render.errors(dom.form, {});
  }

  function bindFormSubmit() {
    dom.form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (submitting) return;

      var result = Validate.record(readForm());
      Render.errors(dom.form, result.errors);

      if (!result.ok) {
        focusFirstError(result.errors);
        return;
      }

      submitting = true;
      dom.submit.disabled = true;
      dom.submit.textContent = state.editingId ? '保存中…' : '添加中…';

      try {
        if (state.editingId) {
          state.records = Model.update(state.records, state.editingId, result.data);
          Storage.saveRecords(state.records);
          rememberMeta(result.data);
          resetForm();
          Render.toast('已保存修改');
        } else {
          var record = Model.createRecord(result.data);
          state.records = Model.add(state.records, record);
          Storage.saveRecords(state.records);
          rememberMeta(result.data);
          resetForm();
          Render.toast('已添加一笔' + (result.data.type === 'income' ? '收入' : '支出'));
        }

        // 按时间先后排时新记录落在最末页，翻过去让用户马上看到
        state.page = (state.sort.key === 'date' && state.sort.order === 'asc')
          ? Number.MAX_SAFE_INTEGER
          : 1;
        renderAll();
      } finally {
        submitting = false;
        dom.submit.disabled = false;
        dom.submit.textContent = state.editingId ? '保存修改' : '添加记录';
      }
    });

    dom.cancel.addEventListener('click', function () {
      resetForm();
      renderAll();
    });

    // 金额里带 + / - 时，自动同步类型下拉，避免提交后类型不符预期
    dom.form.elements.amount.addEventListener('blur', function () {
      var parsed = Validate.parseAmount(this.value, dom.form.elements.type.value);
      if (parsed.ok && /^[+-]/.test(String(this.value).trim())) {
        dom.form.elements.type.value = parsed.type;
      }
    });
  }

  function focusFirstError(errors) {
    var order = ['date', 'name', 'project', 'type', 'amount', 'note'];
    for (var i = 0; i < order.length; i++) {
      if (errors[order[i]]) {
        dom.form.elements[order[i]].focus();
        return;
      }
    }
  }

  function rememberMeta(data) {
    var changed = false;

    if (state.meta.names.indexOf(data.name) === -1) {
      state.meta.names.push(data.name);
      changed = true;
    }
    if (state.meta.projects.indexOf(data.project) === -1) {
      state.meta.projects.push(data.project);
      changed = true;
    }

    if (!changed) return;

    // 只保留最近 200 个，避免无限增长
    state.meta.names = state.meta.names.slice(-200);
    state.meta.projects = state.meta.projects.slice(-200);
    Storage.saveMeta(state.meta);
  }

  /* ---------------- 表格操作 ---------------- */

  function findRecord(id) {
    for (var i = 0; i < state.records.length; i++) {
      if (state.records[i].id === id) return state.records[i];
    }
    return null;
  }

  function startEdit(id) {
    var record = findRecord(id);
    if (!record) return;

    if (state.editingId && state.editingId !== id) {
      if (!window.confirm('是否放弃当前编辑？')) return;
    }

    state.editingId = id;
    Render.formState(dom.form, id, record);
    Render.errors(dom.form, {});
    renderAll();

    dom.form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    dom.form.elements.name.focus();
  }

  function deleteRecord(id) {
    var record = findRecord(id);
    if (!record) return;

    var label = record.date + ' · ' + record.name + ' · ' + record.project + ' · ' +
      (record.type === 'income' ? '收入 ' : '支出 ') +
      Model.round2(record.amount).toFixed(2) + ' 元';

    if (!window.confirm('确定删除这条记录吗？\n' + label)) return;

    state.records = Model.remove(state.records, id);
    Storage.saveRecords(state.records);

    if (state.editingId === id) resetForm();

    renderAll();
    Render.toast('已删除');
  }

  function bindTableActions() {
    dom.tbody.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
      if (!btn) return;

      var action = btn.getAttribute('data-action');
      var id = btn.getAttribute('data-id');

      if (action === 'edit') startEdit(id);
      else if (action === 'delete') deleteRecord(id);
      else if (action === 'toggle') {
        var key = btn.getAttribute('data-key');
        if (state.expanded[key]) delete state.expanded[key];
        else state.expanded[key] = true;
        renderAll();
      }
    });
  }

  function bindPagination() {
    dom.pagination.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-page]') : null;
      if (!btn || btn.disabled) return;

      var dir = btn.getAttribute('data-page');
      state.page += dir === 'next' ? 1 : -1;
      renderAll();
    });
  }

  /* ---------------- 筛选 / 排序 / 选项卡 ---------------- */

  function syncFilter() {
    state.filter = {
      startDate: dom.filterStart.value,
      endDate: dom.filterEnd.value,
      name: dom.filterName.value,
      project: dom.filterProject.value,
      type: dom.filterType.value,
      keyword: dom.filterKeyword.value
    };
    state.page = 1;
    renderAll();
  }

  function bindFilters() {
    [dom.filterStart, dom.filterEnd, dom.filterName, dom.filterProject, dom.filterType]
      .forEach(function (el) {
        el.addEventListener('change', syncFilter);
      });

    dom.filterKeyword.addEventListener('input', function () {
      clearTimeout(keywordTimer);
      keywordTimer = setTimeout(syncFilter, 200);
    });

    dom.resetFilter.addEventListener('click', function () {
      state.filter = Object.assign({}, EMPTY_FILTER);
      state.page = 1;
      dom.filterKeyword.value = '';
      dom.filterStart.value = '';
      dom.filterEnd.value = '';
      dom.filterType.value = '';
      dom.filterName.value = '';
      dom.filterProject.value = '';
      renderAll();
    });
  }

  function bindSort() {
    dom.thead.addEventListener('click', function (e) {
      var th = e.target && e.target.closest ? e.target.closest('th.sortable') : null;
      if (!th) return;

      var key = th.getAttribute('data-sort');

      if (state.sort.key === key) {
        state.sort.order = state.sort.order === 'asc' ? 'desc' : 'asc';
      } else {
        state.sort.key = key;
        // 日期与名字默认升序（时间先后 / 拼音），金额默认从大到小
        state.sort.order = key === 'amount' ? 'desc' : 'asc';
      }

      state.page = 1;
      renderAll();
    });
  }

  function bindTabs() {
    Array.prototype.forEach.call(dom.tabs, function (tab) {
      tab.addEventListener('click', function () {
        state.tab = tab.getAttribute('data-tab');
        applyTab();
      });
    });
  }

  function applyTab() {
    Array.prototype.forEach.call(dom.tabs, function (tab) {
      var active = tab.getAttribute('data-tab') === state.tab;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    Object.keys(dom.panels).forEach(function (key) {
      dom.panels[key].hidden = key !== state.tab;
    });
  }

  /* ---------------- 顶部操作 ---------------- */

  function bindHeaderActions() {
    $('btn-export').addEventListener('click', function () {
      var result = CSV.export(state.records);
      Render.toast(result.message, result.ok ? '' : 'error');
    });

    $('btn-import').addEventListener('click', function () {
      dom.fileImport.click();
    });

    dom.fileImport.addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;

      CSV.import(file).then(function (res) {
        dom.fileImport.value = '';

        if (!res.ok) {
          Render.toast(res.messages[0] || '导入失败', 'error');
          return;
        }

        if (!res.records.length) {
          window.alert('没有可导入的记录。\n' + res.messages.slice(0, 5).join('\n'));
          return;
        }

        state.records = state.records.concat(res.records);
        Storage.saveRecords(state.records);
        res.records.forEach(rememberMeta);
        state.page = 1;
        renderAll();

        var msg = '导入完成：成功 ' + res.records.length + ' 条';
        if (res.skipped) msg += '，跳过 ' + res.skipped + ' 条';

        if (res.messages.length) {
          window.alert(msg + '\n\n' + res.messages.slice(0, 5).join('\n') +
            (res.messages.length > 5 ? '\n…' : ''));
        } else {
          Render.toast(msg);
        }
      });
    });

    $('btn-clear').addEventListener('click', function () {
      if (state.records.length === 0) {
        Render.toast('现在没有数据');
        return;
      }
      if (!window.confirm('确定清空全部 ' + state.records.length + ' 条记录吗？此操作不可恢复。')) return;

      Storage.clear();
      state.records = [];
      state.meta = { names: [], projects: [], schemaVersion: 1 };
      state.page = 1;
      state.filter = Object.assign({}, EMPTY_FILTER);
      dom.filterKeyword.value = '';
      dom.filterStart.value = '';
      dom.filterEnd.value = '';
      dom.filterType.value = '';
      resetForm();
      renderAll();
      Render.toast('已清空');
    });
  }

  /* ---------------- 启动 ---------------- */

  try {
    init();
  } catch (e) {
    console.error('[main] 初始化失败', e);
    if (window.alert) {
      window.alert('页面初始化失败：' + e.message);
    }
  }
})();
