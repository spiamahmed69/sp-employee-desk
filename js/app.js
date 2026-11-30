/* SP Employee Desk — app wiring (DOM). All data in localStorage; nothing is uploaded. */
(function () {
  'use strict';
  var L = window.SPDeskLogic;

  // Active nav link on every page.
  var here = (location.pathname.split('/').pop() || 'index.html');
  document.querySelectorAll('.main-nav a').forEach(function (a) {
    if (a.getAttribute('href') === here) a.classList.add('active');
  });

  // Only the index page has the app.
  if (!document.getElementById('empForm')) return;

  var KEY = 'sp-employee-desk-v1';
  var state = load();

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && Array.isArray(d.employees)) {
          return {
            employees: d.employees,
            attendance: d.attendance && typeof d.attendance === 'object' ? d.attendance : {},
            leaves: Array.isArray(d.leaves) ? d.leaves : [],
            settings: d.settings && typeof d.settings === 'object'
              ? { company: d.settings.company || '', annualLeave: Number(d.settings.annualLeave) || 20 }
              : { company: '', annualLeave: 20 }
          };
        }
      }
    } catch (e) { /* corrupted storage: start empty */ }
    return { employees: [], attendance: {}, leaves: [], settings: { company: '', annualLeave: 20 } };
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); }

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid() { return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  var editingId = null;

  var notice = $('notice');
  function showNotice(msg, isError) {
    notice.textContent = msg;
    notice.classList.toggle('error', !!isError);
    notice.hidden = false;
    clearTimeout(showNotice._t);
    showNotice._t = setTimeout(function () { notice.hidden = true; }, 6000);
  }

  function download(filename, text, type) {
    var blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ---------- tabs ---------- */
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (t) {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      });
      document.querySelectorAll('.tab-panel').forEach(function (p) {
        p.hidden = p.id !== 'tab-' + tab.dataset.tab;
      });
    });
  });

  /* ---------- renderers ---------- */
  function renderAll() {
    renderHero(); renderStats(); renderEmployees(); renderAttendance(); renderLeave(); renderSalary(); renderSettings();
  }

  function renderHero() {
    $('heroCount').textContent = state.employees.length + (state.employees.length === 1 ? ' employee' : ' employees');
    $('heroSalary').textContent = 'Monthly salary total: ' + L.formatTaka(L.salaryTotal(state.employees));
    var today = state.attendance[L.todayStr()] || {};
    var marked = Object.keys(today).length;
    $('heroToday').textContent = marked
      ? 'Today: ' + marked + ' of ' + state.employees.length + ' attendance records marked'
      : 'Today: no attendance marked yet';
  }

  function renderStats() {
    var today = state.attendance[L.todayStr()] || {};
    var c = L.attendanceCounts(Object.values(today));
    $('statEmployees').textContent = state.employees.length;
    $('statPresent').textContent = c.present;
    $('statAbsent').textContent = c.absent;
    $('statLeave').textContent = c.leave;
    $('statPending').textContent = state.leaves.filter(function (l) { return l.status === 'pending'; }).length;
    $('statSalary').textContent = L.formatTaka(L.salaryTotal(state.employees));
  }

  function filteredEmployees() {
    var q = $('empSearch').value.trim().toLowerCase();
    var dept = $('empDeptFilter').value;
    var list = state.employees.filter(function (e) {
      if (dept && e.department !== dept) return false;
      if (q && !(e.name.toLowerCase().includes(q) || e.code.toLowerCase().includes(q))) return false;
      return true;
    });
    return L.sortEmployees(list, $('empSort').value);
  }

  function renderEmployees() {
    var list = filteredEmployees();
    $('empEmpty').hidden = state.employees.length > 0;
    $('empTableBody').innerHTML = list.map(function (e) {
      return '<tr><td>' + esc(e.name) + (e.sample ? ' <span class="badge badge-sample">Sample</span>' : '') + '</td>' +
        '<td>' + esc(e.code) + '</td><td>' + esc(e.department) + '</td><td>' + esc(e.designation) + '</td>' +
        '<td>' + esc(e.phone || '—') + '</td><td>' + esc(e.joinDate) + '</td>' +
        '<td>' + L.formatTaka(e.salary) + '</td>' +
        '<td><button class="btn btn-small btn-ghost" data-edit="' + e.id + '" type="button">Edit</button> ' +
        '<button class="btn btn-small btn-danger" data-del="' + e.id + '" type="button">Delete</button></td></tr>';
    }).join('');
    // leave employee picker
    var sel = $('leaveEmp');
    var current = sel.value;
    sel.innerHTML = state.employees.length
      ? state.employees.map(function (e) { return '<option value="' + e.id + '">' + esc(e.name) + ' (' + esc(e.code) + ')</option>'; }).join('')
      : '<option value="">Add an employee first</option>';
    if (current) sel.value = current;
  }

  function renderAttendance() {
    var date = $('attDate').value || L.todayStr();
    $('attDate').value = date;
    var day = state.attendance[date] || {};
    $('attEmpty').hidden = state.employees.length > 0;
    $('attTableBody').innerHTML = state.employees.map(function (e) {
      var cur = day[e.id] || '';
      var btns = ['present', 'absent', 'leave', 'half'].map(function (s) {
        var label = s === 'present' ? 'Present' : s === 'absent' ? 'Absent' : s === 'leave' ? 'Leave' : 'Half Day';
        return '<button class="status-btn' + (cur === s ? ' on-' + s : '') + '" data-att="' + e.id + '" data-status="' + s + '" type="button">' + label + '</button>';
      }).join(' ');
      var badge = cur ? '<span class="badge badge-' + cur + '">' + (cur === 'half' ? 'Half Day' : cur.charAt(0).toUpperCase() + cur.slice(1)) + '</span>' : '—';
      return '<tr><td>' + esc(e.name) + '</td><td colspan="4">' + btns + '</td><td>' + badge + '</td></tr>';
    }).join('');
    // monthly table
    var month = $('attMonth').value || L.monthStr(new Date());
    $('attMonth').value = month;
    $('attMonthBody').innerHTML = state.employees.map(function (e) {
      var recs = [];
      Object.keys(state.attendance).forEach(function (d) {
        if (d.slice(0, 7) === month && state.attendance[d][e.id]) recs.push(state.attendance[d][e.id]);
      });
      var c = L.attendanceCounts(recs);
      var pct = L.attendancePct(recs);
      return '<tr><td>' + esc(e.name) + '</td><td>' + c.present + '</td><td>' + c.absent + '</td><td>' + c.leave + '</td><td>' + c.half + '</td><td>' + recs.length + '</td><td>' + (pct === null ? '—' : pct + '%') + '</td></tr>';
    }).join('');
  }

  function renderLeave() {
    var year = new Date().getFullYear();
    $('leaveBalanceBody').innerHTML = state.employees.map(function (e) {
      var b = L.leaveBalance(state.settings.annualLeave, state.leaves.filter(function (l) { return l.employeeId === e.id; }), year);
      return '<tr><td>' + esc(e.name) + '</td><td>' + b.allowance + '</td><td>' + b.taken + '</td><td><strong>' + b.balance + '</strong></td><td>' + b.sick + '</td><td>' + b.casual + '</td><td>' + b.unpaid + '</td></tr>';
    }).join('');
    $('leaveEmpty').hidden = state.leaves.length > 0;
    $('leaveTableBody').innerHTML = state.leaves.slice().sort(function (a, b) { return String(b.from).localeCompare(String(a.from)); }).map(function (l) {
      var emp = state.employees.find(function (e) { return e.id === l.employeeId; });
      var name = emp ? emp.name : '(employee removed)';
      var actions = l.status === 'pending'
        ? '<button class="btn btn-small" data-approve="' + l.id + '" type="button">Approve</button> <button class="btn btn-small btn-danger" data-reject="' + l.id + '" type="button">Reject</button> '
        : '';
      return '<tr><td>' + esc(name) + '</td><td>' + esc(l.type) + '</td><td>' + esc(l.from) + '</td><td>' + esc(l.to) + '</td><td>' + L.leaveDays(l.from, l.to) + '</td><td>' + esc(l.reason || '—') + '</td>' +
        '<td><span class="badge badge-' + l.status + '">' + l.status.charAt(0).toUpperCase() + l.status.slice(1) + '</span></td>' +
        '<td>' + actions + '<button class="btn btn-small btn-ghost" data-lvdel="' + l.id + '" type="button">Delete</button></td></tr>';
    }).join('');
  }

  function renderSalary() {
    $('salaryEmpty').hidden = state.employees.length > 0;
    $('salaryTotal').textContent = L.formatTaka(L.salaryTotal(state.employees));
    $('salaryTableBody').innerHTML = state.employees.map(function (e) {
      var net = L.netPay(e.salary, e.bonus || 0, e.deduction || 0);
      return '<tr><td>' + esc(e.name) + '</td><td>' + L.formatTaka(e.salary) + '</td>' +
        '<td><input type="number" min="0" step="1" value="' + (e.bonus || 0) + '" data-bonus="' + e.id + '" aria-label="Bonus for ' + esc(e.name) + '"></td>' +
        '<td><input type="number" min="0" step="1" value="' + (e.deduction || 0) + '" data-deduct="' + e.id + '" aria-label="Deduction for ' + esc(e.name) + '"></td>' +
        '<td><strong>' + L.formatTaka(net) + '</strong></td>' +
        '<td><button class="btn btn-small" data-payslip="' + e.id + '" type="button">Payslip</button></td></tr>';
    }).join('');
  }

  function renderSettings() {
    $('setCompany').value = state.settings.company || '';
    $('setLeave').value = state.settings.annualLeave;
  }

  /* ---------- employee form ---------- */
  $('empSave').addEventListener('click', function () {
    var e = {
      name: $('empName').value.trim(), code: $('empCode').value.trim(),
      department: $('empDept').value, designation: $('empDesig').value.trim(),
      phone: $('empPhone').value.trim(), email: $('empEmail').value.trim(),
      joinDate: $('empJoin').value, salary: Number($('empSalary').value)
    };
    var err = L.validateEmployee(e, state.employees, editingId);
    if (err) { var el = $('empError'); el.textContent = err; el.hidden = false; return; }
    $('empError').hidden = true;
    if (editingId) {
      var old = state.employees.find(function (x) { return x.id === editingId; });
      Object.assign(old, e, { bonus: old.bonus || 0, deduction: old.deduction || 0 });
      showNotice('Employee updated.');
    } else {
      state.employees.push(Object.assign({ id: uid(), bonus: 0, deduction: 0 }, e));
      showNotice('Employee added.');
    }
    editingId = null;
    $('empSave').textContent = 'Add employee';
    $('empCancel').hidden = true;
    $('empForm').querySelectorAll('input, select').forEach(function (i) { i.value = ''; });
    save(); renderAll();
  });
  $('empCancel').addEventListener('click', function () {
    editingId = null;
    $('empSave').textContent = 'Add employee';
    $('empCancel').hidden = true;
    $('empError').hidden = true;
    $('empForm').querySelectorAll('input, select').forEach(function (i) { i.value = ''; });
  });
  $('empTableBody').addEventListener('click', function (ev) {
    var t = ev.target;
    if (t.dataset.edit) {
      var e = state.employees.find(function (x) { return x.id === t.dataset.edit; });
      if (!e) return;
      editingId = e.id;
      $('empName').value = e.name; $('empCode').value = e.code; $('empDept').value = e.department;
      $('empDesig').value = e.designation; $('empPhone').value = e.phone || ''; $('empEmail').value = e.email || '';
      $('empJoin').value = e.joinDate; $('empSalary').value = e.salary;
      $('empSave').textContent = 'Save changes';
      $('empCancel').hidden = false;
      $('empName').focus();
      window.scrollTo({ top: $('empForm').offsetTop - 80, behavior: 'smooth' });
    }
    if (t.dataset.del) {
      var del = state.employees.find(function (x) { return x.id === t.dataset.del; });
      if (!del) return;
      if (!confirm('Delete ' + del.name + ' (' + del.code + ')? Their attendance and leave records will be removed too.')) return;
      state.employees = state.employees.filter(function (x) { return x.id !== del.id; });
      Object.keys(state.attendance).forEach(function (d) { delete state.attendance[d][del.id]; });
      state.leaves = state.leaves.filter(function (l) { return l.employeeId !== del.id; });
      save(); renderAll(); showNotice('Employee deleted.');
    }
  });
  ['empSearch', 'empDeptFilter', 'empSort'].forEach(function (id) {
    $(id).addEventListener('input', renderEmployees);
    $(id).addEventListener('change', renderEmployees);
  });

  /* ---------- attendance ---------- */
  $('attDate').addEventListener('change', renderAttendance);
  $('attMonth').addEventListener('change', renderAttendance);
  $('attAllPresent').addEventListener('click', function () {
    var date = $('attDate').value || L.todayStr();
    state.attendance[date] = state.attendance[date] || {};
    state.employees.forEach(function (e) { state.attendance[date][e.id] = 'present'; });
    save(); renderAll(); showNotice('Everyone marked present for ' + date + '.');
  });
  $('attTableBody').addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t.dataset.att) return;
    var date = $('attDate').value || L.todayStr();
    state.attendance[date] = state.attendance[date] || {};
    state.attendance[date][t.dataset.att] = t.dataset.status;
    save(); renderAll();
  });

  /* ---------- leave ---------- */
  $('leaveSave').addEventListener('click', function () {
    var l = {
      id: uid(), employeeId: $('leaveEmp').value, type: $('leaveType').value,
      from: $('leaveFrom').value, to: $('leaveTo').value,
      reason: $('leaveReason').value.trim(), status: 'pending'
    };
    var err = L.validateLeave(l, state.leaves);
    if (err) { var el = $('leaveError'); el.textContent = err; el.hidden = false; return; }
    $('leaveError').hidden = true;
    state.leaves.push(l);
    $('leaveReason').value = '';
    save(); renderAll(); showNotice('Leave request recorded as Pending.');
  });
  $('leaveTableBody').addEventListener('click', function (ev) {
    var t = ev.target;
    var l = state.leaves.find(function (x) { return x.id === (t.dataset.approve || t.dataset.reject || t.dataset.lvdel); });
    if (!l) return;
    if (t.dataset.approve) { l.status = 'approved'; showNotice('Leave request approved.'); }
    else if (t.dataset.reject) { l.status = 'rejected'; showNotice('Leave request rejected.'); }
    else if (t.dataset.lvdel) {
      if (!confirm('Delete this leave request?')) return;
      state.leaves = state.leaves.filter(function (x) { return x.id !== l.id; });
      showNotice('Leave request deleted.');
    }
    save(); renderAll();
  });

  /* ---------- salary ---------- */
  $('salaryTableBody').addEventListener('change', function (ev) {
    var t = ev.target;
    var e = state.employees.find(function (x) { return x.id === (t.dataset.bonus || t.dataset.deduct); });
    if (!e) return;
    var v = Math.max(0, Number(t.value) || 0);
    if (t.dataset.bonus) e.bonus = v; else e.deduction = v;
    save(); renderAll();
  });
  $('salaryTableBody').addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t.dataset.payslip) return;
    var e = state.employees.find(function (x) { return x.id === t.dataset.payslip; });
    if (!e) return;
    var net = L.netPay(e.salary, e.bonus || 0, e.deduction || 0);
    var month = new Date().toLocaleString('en', { month: 'long', year: 'numeric' });
    $('payslipPrint').innerHTML =
      '<h3>' + esc(state.settings.company || 'Your Business') + '</h3>' +
      '<p>Salary payslip — ' + esc(month) + '</p>' +
      '<p><strong>' + esc(e.name) + '</strong> · ' + esc(e.code) + ' · ' + esc(e.designation) + ', ' + esc(e.department) + '</p>' +
      '<table><tbody>' +
      '<tr><td>Basic salary</td><td>' + L.formatTaka(e.salary) + '</td></tr>' +
      '<tr><td>Bonus</td><td>' + L.formatTaka(e.bonus || 0) + '</td></tr>' +
      '<tr><td>Deduction</td><td>− ' + L.formatTaka(e.deduction || 0) + '</td></tr>' +
      '<tr><td><strong>Net pay</strong></td><td><strong>' + L.formatTaka(net) + '</strong></td></tr>' +
      '</tbody></table>' +
      '<p class="sub">Net pay = basic salary + bonus − deduction. No other allowances are included.</p>';
    $('payslipArea').hidden = false;
    $('payslipArea').scrollIntoView({ behavior: 'smooth' });
  });
  $('printPayslip').addEventListener('click', function () { window.print(); });
  $('closePayslip').addEventListener('click', function () { $('payslipArea').hidden = true; });

  /* ---------- settings ---------- */
  $('settingsSave').addEventListener('click', function () {
    var v = Number($('setLeave').value);
    if (isNaN(v) || v < 0 || v > 60) { showNotice('Annual leave allowance must be between 0 and 60 days.', true); return; }
    state.settings.company = $('setCompany').value.trim();
    state.settings.annualLeave = v;
    save(); renderAll(); showNotice('Settings saved.');
  });

  /* ---------- data tools ---------- */
  $('loadSample').addEventListener('click', function () {
    if (state.employees.length && !confirm('This adds 4 sample employees to your current list. Continue?')) return;
    var base = [
      ['Sample Rahim', 'EMP-001', 'Sales', 'Sales Executive', '25000', '2024-01-15'],
      ['Sample Karima', 'EMP-002', 'Accounts', 'Accountant', '32000', '2023-06-01'],
      ['Sample Tanvir', 'EMP-003', 'Production', 'Machine Operator', '20000', '2024-03-10'],
      ['Sample Nusrat', 'EMP-004', 'Support', 'Customer Support Officer', '22000', '2025-01-05']
    ];
    base.forEach(function (s) {
      if (state.employees.some(function (e) { return e.code === s[1]; })) return;
      state.employees.push({ id: uid(), name: s[0], code: s[1], department: s[2], designation: s[3], phone: '', email: '', joinDate: s[5], salary: Number(s[4]), bonus: 0, deduction: 0, sample: true });
    });
    save(); renderAll(); showNotice('Sample team loaded. Sample members are marked “Sample” — delete them any time.');
  });
  $('exportJson').addEventListener('click', function () {
    download('sp-employee-desk-backup.json', JSON.stringify(state, null, 2), 'application/json');
  });
  $('exportEmpCsv').addEventListener('click', function () {
    download('employees.csv', L.employeesCsv(state.employees), 'text/csv;charset=utf-8');
  });
  $('exportAttCsv').addEventListener('click', function () {
    var month = $('attMonth').value || L.monthStr(new Date());
    download('attendance-' + month + '.csv', L.attendanceCsv(state.employees, state.attendance, month), 'text/csv;charset=utf-8');
  });
  $('importJson').addEventListener('change', function (ev) {
    var file = ev.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        var err = L.validateImport(data);
        if (err) { showNotice('Import failed: ' + err, true); return; }
        state = {
          employees: data.employees,
          attendance: data.attendance || {},
          leaves: data.leaves || [],
          settings: data.settings && typeof data.settings === 'object'
            ? { company: data.settings.company || '', annualLeave: Number(data.settings.annualLeave) || 20 }
            : { company: '', annualLeave: 20 }
        };
        save(); renderAll(); showNotice('Data imported (' + state.employees.length + ' employees).');
      } catch (e) { showNotice('Import failed: that file is not valid JSON.', true); }
    };
    reader.readAsText(file);
    ev.target.value = '';
  });
  $('clearAll').addEventListener('click', function () {
    if (!confirm('Delete ALL employees, attendance and leave records? Export a JSON backup first if you need the data.')) return;
    state = { employees: [], attendance: {}, leaves: [], settings: { company: '', annualLeave: 20 } };
    editingId = null;
    save(); renderAll(); showNotice('All data deleted.');
  });

  // Init
  $('attDate').value = L.todayStr();
  $('attMonth').value = L.monthStr(new Date());
  renderAll();
})();
