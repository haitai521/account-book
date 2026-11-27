/* ============================================================
 * render.js —— 渲染层
 * 职责：把数据画成 DOM，只读数据、不改数据
 * 约定：每个函数只接收数据 + 自己那块容器，不读全局 state
 * ============================================================ */
(function (global) {
  'use strict';

  var nf = new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function escapeHTML(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) v = 0;
    return nf.format(v);
  }

  function signedMoney(n, type) {
    var prefix = type === 'expense' ? '−' : '+';
    return prefix + money(Math.abs(Number(n) || 0));
  }

  function statusClass(status) {
    if (status === '盈利') return 'tag-status-profit';
    if (status === '亏损') return 'tag-status-loss';
    return 'tag-status-flat';
  }

  /** 净额：正数加 +、负数加 −、零就写 0.00 */
  function netMoney(n) {
    var v = Math.round(Number(n) * 100) / 100;
    if (!isFinite(v) || v === 0) return { text: money(0), cls: 'amount-flat' };
    return {
      text: signedMoney(Math.abs(v), v > 0 ? 'income' : 'expense'),
      cls: v > 0 ? 'amount-income' : 'amount-expense'
    };
  }

  function typeLabel(type) {
    return type === 'expense' ? '支出' : '收入';
  }

  /** 一行里的一条内容（可点击编辑） */
  function chip(r) {
    var title = typeLabel(r.type) + ' ' + signedMoney(r.amount, r.type) +
      (r.note ? ' · ' + r.note : '');
    return '<button type="button" class="chip ' + (r.type === 'income' ? 'chip-income' : 'chip-expense') + '"' +
      ' data-action="edit" data-id="' + escapeHTML(r.id) + '"' +
      ' title="' + escapeHTML(title) + '">' +
      '<span class="chip-name">' + escapeHTML(r.project) + '</span>' +
      '<span class="chip-amt">' + signedMoney(r.amount, r.type) + '</span>' +
      '</button>';
  }

  /**
   * 明细表：同一天同一个人的多笔合并成一行
   * @param {HTMLElement} tbody
   * @param {Array} groups Model.groupByDateName 的结果
   * @param {{editingId?:string, expanded?:Object}} options
   */
  function detail(tbody, groups, options) {
    if (!tbody) return;
    var opts = options || {};
    var editingId = opts.editingId || null;
    var expanded = opts.expanded || {};

    if (!groups.length) {
      tbody.innerHTML = '';
      return;
    }

    tbody.innerHTML = groups.map(function (g) {
      var isOpen = !!expanded[g.key];
      var isEditing = g.records.some(function (r) { return r.id === editingId; });
      var net = netMoney(g.balance);

      var notes = g.notes.join('；');
      var noteAttr = notes ? ' title="' + escapeHTML(notes) + '"' : '';

      var amountTitle = '收入 ' + money(g.income) + ' · 支出 ' + money(g.expense);

      var html = '' +
        '<tr class="row-group' + (isEditing ? ' row-editing' : '') + '" data-key="' + escapeHTML(g.key) + '">' +
        '<td class="cell-date">' + escapeHTML(g.date) + '</td>' +
        '<td class="cell-name">' + escapeHTML(g.name) + '</td>' +
        '<td><div class="chips">' + g.records.map(chip).join('') + '</div></td>' +
        '<td class="num">' +
        '<span class="amount ' + net.cls + '" title="' + escapeHTML(amountTitle) + '">' + net.text + '</span>' +
        (g.count > 1 ? '<span class="amount-sub">' + g.count + ' 笔</span>' : '') +
        '</td>' +
        '<td class="cell-note-td"><div class="cell-note"' + noteAttr + '>' + escapeHTML(notes || '—') + '</div></td>' +
        '<td class="ops">';

      if (g.count === 1) {
        var id = escapeHTML(g.records[0].id);
        html += '<button type="button" class="btn-link" data-action="edit" data-id="' + id + '">编辑</button>' +
          '<button type="button" class="btn-link danger" data-action="delete" data-id="' + id + '">删除</button>';
      } else {
        html += '<button type="button" class="btn-link btn-toggle" data-action="toggle" data-key="' +
          escapeHTML(g.key) + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '">' +
          (isOpen ? '收起' : '展开') + '<span class="caret">' + (isOpen ? '▲' : '▼') + '</span></button>';
      }

      html += '</td></tr>';

      if (isOpen && g.count > 1) {
        html += g.records.map(function (r) {
          return '' +
            '<tr class="row-sub" data-key="' + escapeHTML(g.key) + '">' +
            '<td colspan="2" class="sub-indent"></td>' +
            '<td><span class="sub-name">' + escapeHTML(r.project) + '</span>' +
            '<span class="tag ' + (r.type === 'income' ? 'tag-income' : 'tag-expense') + '">' +
            typeLabel(r.type) + '</span></td>' +
            '<td class="num"><span class="amount ' +
            (r.type === 'income' ? 'amount-income' : 'amount-expense') + '">' +
            signedMoney(r.amount, r.type) + '</span></td>' +
            '<td class="cell-note-td"><div class="cell-note">' + escapeHTML(r.note || '—') + '</div></td>' +
            '<td class="ops">' +
            '<button type="button" class="btn-link" data-action="edit" data-id="' + escapeHTML(r.id) + '">编辑</button>' +
            '<button type="button" class="btn-link danger" data-action="delete" data-id="' + escapeHTML(r.id) + '">删除</button>' +
            '</td>' +
            '</tr>';
        }).join('');
      }

      return html;
    }).join('');
  }

  /** 按名字 / 按内容 汇总表 */
  function groupTable(tbody, groups, keyLabel) {
    if (!tbody) return;

    if (!groups.length) {
      tbody.innerHTML = '';
      return;
    }

    tbody.innerHTML = groups.map(function (g) {
      return '' +
        '<tr>' +
        '<td>' + escapeHTML(g.key) + '</td>' +
        '<td class="num">' + g.count + '</td>' +
        '<td class="num"><span class="amount amount-income">' + money(g.income) + '</span></td>' +
        '<td class="num"><span class="amount amount-expense">' + money(g.expense) + '</span></td>' +
        '<td class="num"><span class="amount">' + money(g.balance) + '</span></td>' +
        '<td><span class="tag ' + statusClass(g.status) + '">' + escapeHTML(g.status) + '</span></td>' +
        '</tr>';
    }).join('');
  }

  function nameSummary(tbody, groups) {
    groupTable(tbody, groups, '名字');
  }

  function projectSummary(tbody, groups) {
    groupTable(tbody, groups, '内容');
  }

  /** 分页条 */
  function pagination(root, info) {
    if (!root) return;

    var totalPages = info.totalPages || 1;
    var page = info.page || 1;

    if (info.total <= 0) {
      root.innerHTML = '';
      return;
    }

    root.innerHTML = '' +
      '<span class="page-info">第 ' + page + ' / ' + totalPages + ' 页 · 共 ' + info.total + ' 行' +
      (info.records != null && info.records !== info.total ? ' / ' + info.records + ' 笔' : '') +
      '</span>' +
      '<button type="button" class="btn" data-page="prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      '<button type="button" class="btn" data-page="next"' + (page >= totalPages ? ' disabled' : '') + '>下一页</button>';
  }

  /** 空态 */
  function empty(el, message, show) {
    if (!el) return;
    if (typeof show === 'boolean') {
      el.hidden = !show;
    }
    if (message) el.textContent = message;
  }

  /** 表单错误提示 */
  function errors(form, errs) {
    if (!form) return;

    var nodes = form.querySelectorAll('[data-err]');
    for (var i = 0; i < nodes.length; i++) {
      var field = nodes[i].getAttribute('data-err');
      nodes[i].textContent = errs[field] || '';
    }

    var inputs = form.querySelectorAll('input, select');
    for (var j = 0; j < inputs.length; j++) {
      var name = inputs[j].name;
      if (!name) continue;
      if (errs[name]) inputs[j].setAttribute('aria-invalid', 'true');
      else inputs[j].removeAttribute('aria-invalid');
    }
  }

  /** 编辑态 / 新增态切换 */
  function formState(form, editingId, record) {
    if (!form) return;

    var submit = form.querySelector('#btn-submit');
    var cancel = form.querySelector('#btn-cancel');

    if (editingId && record) {
      form.elements.date.value = record.date;
      form.elements.name.value = record.name;
      form.elements.project.value = record.project;
      form.elements.type.value = record.type;
      form.elements.amount.value = String(record.amount);
      form.elements.note.value = record.note || '';

      if (submit) submit.textContent = '保存修改';
      if (cancel) cancel.hidden = false;
    } else {
      reset(form);
      if (submit) submit.textContent = '添加记录';
      if (cancel) cancel.hidden = true;
    }
  }

  function reset(form) {
    if (!form) return;
    form.reset();
    form.elements.date.value = today();
    form.elements.type.value = 'income';
  }

  function today() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  /** 下拉/候选列表 */
  function options(select, list) {
    if (!select) return;
    var current = select.value;
    var html = '<option value="">全部</option>' + list.map(function (v) {
      return '<option value="' + escapeHTML(v) + '">' + escapeHTML(v) + '</option>';
    }).join('');
    select.innerHTML = html;
    if (current && list.indexOf(current) !== -1) select.value = current;
  }

  function datalist(list, values) {
    if (!list) return;
    list.innerHTML = values.map(function (v) {
      return '<option value="' + escapeHTML(v) + '"></option>';
    }).join('');
  }

  /** 排序表头指示 */
  function sortHeaders(thead, sort) {
    if (!thead) return;
    var ths = thead.querySelectorAll('th.sortable');
    for (var i = 0; i < ths.length; i++) {
      var key = ths[i].getAttribute('data-sort');
      var active = key === sort.key;
      ths[i].classList.toggle('is-sorted', active);
      if (active) ths[i].setAttribute('data-order', sort.order);
      else ths[i].removeAttribute('data-order');
    }
  }

  /** 轻提示 */
  var toastTimer = null;
  function toast(message, type) {
    var box = document.getElementById('toast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toast';
      box.className = 'toast';
      document.body.appendChild(box);
    }

    box.textContent = message;
    box.className = 'toast is-show' + (type === 'error' ? ' is-error' : '');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.className = 'toast';
    }, 2400);
  }

  global.Render = {
    escapeHTML: escapeHTML,
    money: money,
    signedMoney: signedMoney,
    netMoney: netMoney,
    detail: detail,
    nameSummary: nameSummary,
    projectSummary: projectSummary,
    pagination: pagination,
    empty: empty,
    errors: errors,
    formState: formState,
    reset: reset,
    today: today,
    options: options,
    datalist: datalist,
    sortHeaders: sortHeaders,
    toast: toast
  };
})(typeof window !== 'undefined' ? window : this);
